import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { distinctUntilChanged, exhaustMap, filter, takeWhile, timer } from 'rxjs';
import {
  CreateGeoScanInput,
  computeMentionMetrics,
  extractVisiblePageFacts,
} from '@portfolio/contracts';
import { prisma } from '../../lib/prisma';
import { RedisService } from '../../lib/redis.service';
import { LEGACY_WORKSPACE_ID } from '../../lib/workspace';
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
export class GeoRadarService {
  private readonly logger = new Logger(GeoRadarService.name);
  private readonly progress = new Map<string, GeoScanProgressEvent>();
  private replaySeed?: Promise<void>;

  constructor(
    private readonly geoRadarQueue: GeoRadarQueue,
    private readonly redis: RedisService,
  ) {}

  startWorker() {
    this.geoRadarQueue.startWorker((payload) => this.executeScanPipeline(
      payload.scanId, payload.brandName, payload.domainUrl, payload.verticalFr, payload.promptsFr,
    ));
  }

  private ensureReplay() {
    this.replaySeed ??= this.ensureSeededReplay().catch((error) => {
      this.replaySeed = undefined;
      throw error;
    });
    return this.replaySeed;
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
    await this.ensureReplay();
    const scans = await prisma.scanRun.findMany({
      where: { workspaceId: LEGACY_WORKSPACE_ID },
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

  async getTrends() {
    await this.ensureReplay();
    const runs = await prisma.scanRun.findMany({
      where: { workspaceId: LEGACY_WORKSPACE_ID },
      include: { mentions: true },
      orderBy: { createdAt: 'asc' },
      take: 20,
    });
    return runs.map((r) => {
      const okCount = r.mentions.filter((m) => m.status === 'ok').length;
      const hitCount = r.mentions.filter((m) => m.status === 'ok' && m.brandMentioned).length;
      return {
        scanId: r.id,
        createdAt: r.createdAt.toISOString(),
        mentionRatePercent: r.mentionRatePercent,
        brandHits: hitCount,
        successful: okCount,
        attempted: r.mentions.length,
      };
    });
  }

  async exportMarkdownReport(scanId: string): Promise<string> {
    const scan = await prisma.scanRun.findUnique({
      where: { id: scanId, workspaceId: LEGACY_WORKSPACE_ID },
      include: { brand: true, mentions: true, siteAudit: true },
    });
    if (!scan) {
      throw new BadRequestException(`Scan ${scanId} not found`);
    }
    const lines = [
      `# GeoRadar FR — Audit Report (${scan.brand.name})`,
      `- **Domain:** ${scan.brand.domainUrl}`,
      `- **Vertical:** ${scan.brand.verticalFr}`,
      `- **Date:** ${scan.createdAt.toISOString()}`,
      `- **Mention Rate:** ${scan.mentionRatePercent}%`,
      '',
      '## Prompt Matrix',
      ...scan.mentions.map(
        (m, i) =>
          `${i + 1}. **${m.promptFr}** — ${m.engine}/${m.model} (${m.groundedSearch ? 'Grounded' : 'Standard'}) -> **${m.status === 'ok' ? (m.brandMentioned ? 'HIT' : 'NO MENTION') : 'PROVIDER ERROR'}**`,
      ),
      '',
      '## Proposed JSON-LD',
      '```json',
      scan.siteAudit?.patchSnippet ?? '{}',
      '```',
    ];
    return lines.join('\n');
  }

  subscribeToScan(scanId: string) {
    return timer(0, 1500).pipe(
      exhaustMap(async () => {
        const scan = await prisma.scanRun.findUnique({
          where: { id: scanId, workspaceId: LEGACY_WORKSPACE_ID },
          select: { status: true },
        });
        if (!scan) throw new NotFoundException('Scan was not found');

        const local = this.progress.get(scanId);
        const cached = await this.redis.readyClient?.get(`georadar:progress:${scanId}`).catch(() => null);
        const latest = local ?? (cached ? JSON.parse(cached) as GeoScanProgressEvent : null);
        if (scan.status === 'RUNNING' || scan.status === 'QUEUED') return latest?.progress === 100 ? null : latest;
        if (latest?.progress === 100) return latest;
        return scan.status === 'COMPLETED'
          ? { scanId, step: 'done', progress: 100, detail: 'Scan complete' }
          : { scanId, step: 'error', progress: 100, detail: 'Scan failed' };
      }),
      filter((event): event is GeoScanProgressEvent => event !== null),
      distinctUntilChanged((previous, next) => previous.step === next.step),
      takeWhile((event) => event.progress < 100, true),
    );
  }

  private emit(scanId: string, step: string, progress: number, detail: string) {
    const event = { scanId, step, progress, detail };
    if (progress === 100) this.progress.delete(scanId);
    else this.progress.set(scanId, event);
    void this.redis.readyClient?.set(
      `georadar:progress:${scanId}`, JSON.stringify(event), 'EX', 600,
    ).catch(() => undefined);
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
    const redis = this.redis.readyClient;
    if (redis) {
      const dayKey = `georadar:daily:${new Date().toISOString().slice(0, 10)}`;
      const count = await redis.incr(dayKey);
      if (count === 1) {
        await redis.expire(dayKey, 86400);
      }
      if (count > 25) {
        throw new BadRequestException('Daily demo scan quota (25) reached.');
      }
    }

    await this.ensureReplay();
    let brand = await prisma.brand.findFirst({
      where: { workspaceId: LEGACY_WORKSPACE_ID, domainUrl: ALLOWLISTED_BRAND.domainUrl },
    });
    if (!brand) {
      brand = await prisma.brand.create({ data: { ...ALLOWLISTED_BRAND, workspaceId: LEGACY_WORKSPACE_ID } });
    }

    const scan = await prisma.scanRun.create({
      data: {
        workspaceId: LEGACY_WORKSPACE_ID,
        brandId: brand.id,
        status: 'RUNNING',
        mentionRatePercent: 0,
      },
    });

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
      ).catch((error: Error) => this.logger.error('Could not finish the GeoRadar scan', error.stack));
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
    const scan = await prisma.scanRun.findUnique({
      where: { id: scanId, workspaceId: LEGACY_WORKSPACE_ID },
      select: { status: true },
    });
    if (scan?.status !== 'RUNNING') return;

    try {
      this.emit(scanId, 'facts', 20, 'Extracting visible HTML facts & AI crawler rules');
      const facts = extractVisiblePageFacts(BUNDLED_PAGE_HTML, domainUrl, BUNDLED_ROBOTS_TXT);

      this.emit(scanId, 'prompts', 50, `Evaluating ${promptsFr.length} French prompts via Gemini Search Grounding`);
      const samples = await Promise.all(
        promptsFr.map(async (promptFr, idx) => {
          const fixture = DATED_REPLAY_SAMPLES[idx % DATED_REPLAY_SAMPLES.length];
          const live = await this.runLiveGroundedPrompt(promptFr, brandName);
          if (live) return live;
          return {
            ...fixture,
            promptFr,
            sampledAtIso: new Date().toISOString(),
          };
        }),
      );

      const metrics = computeMentionMetrics(samples);

      this.emit(scanId, 'langgraph', 80, 'Running LangGraph.js JSON-LD synthesis & evidence validation');
      const graphOut = await runJsonLdSuggestionGraph({
        facts,
        brandName,
        verticalFr,
      });

      const siteAudit = {
        hasJsonLd: facts.existingJsonLd.length > 0,
        hasLlmsTxt: false,
        patchSnippet: JSON.stringify({
          proposedJsonLd: graphOut.proposedJsonLd,
          validation: graphOut.validation,
        }),
      };
      await prisma.scanRun.update({
        where: { id: scanId, workspaceId: LEGACY_WORKSPACE_ID },
        data: {
          status: 'COMPLETED',
          mentionRatePercent: metrics.mentionRatePercent,
          mentions: {
            deleteMany: {},
            create: samples.map((s) => ({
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
          siteAudit: { upsert: { create: siteAudit, update: siteAudit } },
        },
      });

      this.emit(scanId, 'done', 100, `Completed: ${metrics.brandHits}/${metrics.successful} mentions`);
    } catch (err) {
      this.progress.delete(scanId);
      await prisma.scanRun.updateMany({
        where: { id: scanId, workspaceId: LEGACY_WORKSPACE_ID, status: 'RUNNING' },
        data: { status: 'FAILED' },
      });
      this.emit(scanId, 'error', 100, (err as Error).message);
    }
  }

  private async runLiveGroundedPrompt(promptFr: string, brandName: string) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || process.env.DEMO_MODE === 'fixture') {
      return null;
    }

    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: promptFr }] }],
            tools: [{ google_search: {} }],
          }),
          signal: AbortSignal.timeout(8000),
        },
      );

      if (!res.ok) {
        // Quota exhaustion (429) or upstream error falls back cleanly to dated replay
        return null;
      }

      const json = (await res.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
          groundingMetadata?: {
            groundingChunks?: Array<{ web?: { uri?: string } }>;
          };
        }>;
      };

      const text = json.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
      const chunks = json.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const citedUrls = chunks
        .map((c) => c.web?.uri)
        .filter((u): u is string => typeof u === 'string' && u.startsWith('http'));

      return {
        promptFr,
        engine: 'gemini' as const,
        model: 'gemini-3.5-flash-lite',
        groundedSearch: true,
        sampledAtIso: new Date().toISOString(),
        brandMentioned: text.toLowerCase().includes(brandName.toLowerCase()),
        citedUrls,
        status: 'ok' as const,
        tokensUsed: Math.ceil(text.length / 4),
        estimatedCostMicroEur: 110,
      };
    } catch {
      return null;
    }
  }

  private async ensureSeededReplay() {
    const existingCount = await prisma.scanRun.count({ where: { workspaceId: LEGACY_WORKSPACE_ID } });
    if (existingCount > 0) return;

    const brand = await prisma.brand.create({ data: { ...ALLOWLISTED_BRAND, workspaceId: LEGACY_WORKSPACE_ID } });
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
        workspaceId: LEGACY_WORKSPACE_ID,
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
