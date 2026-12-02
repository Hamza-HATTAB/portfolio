import { BadRequestException, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import Redis from 'ioredis';
import { Subject } from 'rxjs';
import {
  CreateGeoScanInput,
  computeMentionMetrics,
  extractVisiblePageFacts,
} from '@portfolio/contracts';
import { prisma } from '../../lib/prisma';
import {
  ALLOWLISTED_BRAND,
  BUNDLED_PAGE_HTML,
  BUNDLED_ROBOTS_TXT,
  DATED_REPLAY_SAMPLES,
  FIXED_PROMPTS_FR,
} from './georadar.fixtures';
import { runJsonLdSuggestionGraph } from './georadar.graph';
import { GeoRadarQueue } from './georadar.queue';

export interface GeoScanProgressEvent {
  scanId: string;
  step: string;
  progress: number;
  detail: string;
}

@Injectable()
export class GeoRadarService implements OnModuleInit, OnModuleDestroy {
  private redis: Redis | null = null;
  private readonly streams = new Map<string, Subject<GeoScanProgressEvent>>();

  constructor(private readonly geoRadarQueue: GeoRadarQueue) {}

  async onModuleInit() {
    this.geoRadarQueue.registerProcessor(async (payload) => {
      await this.executeScanPipeline(
        payload.scanId,
        payload.brandName,
        payload.domainUrl,
        payload.verticalFr,
        payload.promptsFr,
      );
    });
    if (process.env.REDIS_URL) {
      this.redis = new Redis(process.env.REDIS_URL, {
        maxRetriesPerRequest: 2,
        lazyConnect: true,
      });
      await this.redis.connect().catch(() => {
        this.redis = null;
      });
    }
    await this.ensureSeededReplay();
  }

  async onModuleDestroy() {
    if (this.redis) {
      await this.redis.quit().catch(() => undefined);
    }
  }

  getFixtureOverview() {
    const facts = extractVisiblePageFacts(
      BUNDLED_PAGE_HTML,
      ALLOWLISTED_BRAND.domainUrl,
      BUNDLED_ROBOTS_TXT,
    );
    return {
      allowlistedBrand: ALLOWLISTED_BRAND,
      fixedPromptsFr: FIXED_PROMPTS_FR,
      visiblePageFacts: facts,
    };
  }

  async listScans() {
    const scans = await prisma.scanRun.findMany({
      include: {
        brand: true,
        mentions: true,
        siteAudit: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 10,
    });

    return scans.map((scan) => {
      const metrics = computeMentionMetrics(
        scan.mentions.map((m) => ({
          status: m.status === 'ok' ? 'ok' : 'provider_error',
          brandMentioned: m.brandMentioned,
          citedUrls: m.citedUrls,
        })),
      );
      return {
        ...scan,
        metrics,
        visiblePageFacts: extractVisiblePageFacts(
          BUNDLED_PAGE_HTML,
          scan.brand.domainUrl,
          BUNDLED_ROBOTS_TXT,
        ),
      };
    });
  }

  subscribeToScan(scanId: string) {
    let subject = this.streams.get(scanId);
    if (!subject) {
      subject = new Subject<GeoScanProgressEvent>();
      this.streams.set(scanId, subject);
    }
    return subject.asObservable();
  }

  private emit(scanId: string, step: string, progress: number, detail: string) {
    const subject = this.streams.get(scanId);
    if (subject) {
      subject.next({ scanId, step, progress, detail });
      if (progress >= 100) {
        subject.complete();
        this.streams.delete(scanId);
      }
    }
  }

  async createAndRunScan(input: CreateGeoScanInput) {
    // Allowlist check: prevent arbitrary outbound SSRF/unbounded scraping
    const normalizedInputHost = new URL(input.domainUrl).hostname.replace(/^www\./, '');
    const allowlistedHost = new URL(ALLOWLISTED_BRAND.domainUrl).hostname.replace(/^www\./, '');
    if (normalizedInputHost !== allowlistedHost) {
      throw new BadRequestException(
        `Domain not in demo allowlist. Only ${ALLOWLISTED_BRAND.domainUrl} is permitted.`,
      );
    }

    // Daily Redis scan cap (protects free-tier LLM & Neon quotas)
    if (this.redis) {
      const dayKey = `georadar:daily:${new Date().toISOString().slice(0, 10)}`;
      const count = await this.redis.incr(dayKey);
      if (count === 1) {
        await this.redis.expire(dayKey, 86400);
      }
      if (count > 25) {
        throw new BadRequestException('Daily demo scan quota (25) reached.');
      }
    }

    let brand = await prisma.brand.findFirst({
      where: { domainUrl: ALLOWLISTED_BRAND.domainUrl },
    });
    if (!brand) {
      brand = await prisma.brand.create({ data: ALLOWLISTED_BRAND });
    }

    const scan = await prisma.scanRun.create({
      data: {
        brandId: brand.id,
        status: 'RUNNING',
        mentionRatePercent: 0,
      },
    });

    this.streams.set(scan.id, new Subject<GeoScanProgressEvent>());
    const enqueued = await this.geoRadarQueue.enqueueScan({
      scanId: scan.id,
      brandName: brand.name,
      domainUrl: brand.domainUrl,
      verticalFr: brand.verticalFr,
      promptsFr: input.promptsFr,
    });
    if (!enqueued) {
      // Fallback to in-process execution if Redis queue is unavailable
      void this.executeScanPipeline(
        scan.id,
        brand.name,
        brand.domainUrl,
        brand.verticalFr,
        input.promptsFr,
      );
    }

    return { scanId: scan.id, status: 'RUNNING' };
  }

  private async executeScanPipeline(
    scanId: string,
    brandName: string,
    domainUrl: string,
    verticalFr: string,
    promptsFr: string[],
  ) {
    try {
      this.emit(scanId, 'facts', 20, 'Extracting visible HTML facts & AI crawler rules');
      const facts = extractVisiblePageFacts(BUNDLED_PAGE_HTML, domainUrl, BUNDLED_ROBOTS_TXT);

      this.emit(scanId, 'prompts', 50, `Evaluating ${promptsFr.length} French prompts (saved/live grounded mode)`);
      const samples = promptsFr.map((promptFr, idx) => {
        const fixture = DATED_REPLAY_SAMPLES[idx % DATED_REPLAY_SAMPLES.length];
        return {
          ...fixture,
          promptFr,
          sampledAtIso: new Date().toISOString(),
        };
      });

      const metrics = computeMentionMetrics(samples);

      this.emit(scanId, 'langgraph', 80, 'Running LangGraph.js JSON-LD synthesis & evidence validation');
      const graphOut = await runJsonLdSuggestionGraph({
        facts,
        brandName,
        verticalFr,
      });

      await prisma.engineMention.createMany({
        data: samples.map((s) => ({
          scanRunId: scanId,
          promptFr: s.promptFr,
          engine: s.engine,
          model: s.model,
          groundedSearch: s.groundedSearch,
          brandMentioned: s.brandMentioned,
          citedUrls: s.citedUrls,
          status: s.status,
          sampledAt: new Date(s.sampledAtIso),
        })),
      });

      await prisma.siteAudit.create({
        data: {
          scanRunId: scanId,
          hasJsonLd: facts.existingJsonLd.length > 0,
          hasLlmsTxt: false,
          patchSnippet: JSON.stringify({
            proposedJsonLd: graphOut.proposedJsonLd,
            validation: graphOut.validation,
          }),
        },
      });

      await prisma.scanRun.update({
        where: { id: scanId },
        data: {
          status: 'COMPLETED',
          mentionRatePercent: metrics.mentionRatePercent,
        },
      });

      this.emit(scanId, 'done', 100, `Completed: ${metrics.brandHits}/${metrics.successful} mentions`);
    } catch (err) {
      await prisma.scanRun.update({
        where: { id: scanId },
        data: { status: 'FAILED' },
      });
      this.emit(scanId, 'error', 100, (err as Error).message);
    }
  }

  private async ensureSeededReplay() {
    const existingCount = await prisma.scanRun.count();
    if (existingCount > 0) return;

    const brand = await prisma.brand.create({ data: ALLOWLISTED_BRAND });
    const facts = extractVisiblePageFacts(
      BUNDLED_PAGE_HTML,
      brand.domainUrl,
      BUNDLED_ROBOTS_TXT,
    );
    const metrics = computeMentionMetrics(DATED_REPLAY_SAMPLES);
    const graphOut = await runJsonLdSuggestionGraph({
      facts,
      brandName: brand.name,
      verticalFr: brand.verticalFr,
    });

    await prisma.scanRun.create({
      data: {
        brandId: brand.id,
        status: 'COMPLETED',
        mentionRatePercent: metrics.mentionRatePercent,
        mentions: {
          create: DATED_REPLAY_SAMPLES.map((s) => ({
            promptFr: s.promptFr,
            engine: s.engine,
            model: s.model,
            groundedSearch: s.groundedSearch,
            brandMentioned: s.brandMentioned,
            citedUrls: s.citedUrls,
            status: s.status,
            sampledAt: new Date(s.sampledAtIso),
          })),
        },
        siteAudit: {
          create: {
            hasJsonLd: facts.existingJsonLd.length > 0,
            hasLlmsTxt: false,
            patchSnippet: JSON.stringify({
              proposedJsonLd: graphOut.proposedJsonLd,
              validation: graphOut.validation,
            }),
          },
        },
      },
    });
  }
}
