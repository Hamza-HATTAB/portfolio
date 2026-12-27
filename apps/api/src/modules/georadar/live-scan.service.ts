import { HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { requireLocalReplay } from '../../demo/fixture-registry';
import { GEO_REPLAY_HOST, GEO_REPLAY_MODEL, GeoReplayService } from '../../demo/geo-replay.service';
import { randomUUID } from 'node:crypto';
import { computeMentionMetrics } from '@portfolio/contracts';
import { type Prisma } from '../../generated/prisma/client';
import type { GeoScanStatus } from '../../generated/prisma/enums';
import { BudgetService } from '../../jobs/budget.service';
import { hashJson, IdempotencyService } from '../../jobs/idempotency.service';
import { lockOperation, OperationEventsService } from '../../jobs/operation-events.service';
import type { OperationJob } from '../../jobs/outbox-dispatcher.service';
import { prisma } from '../../lib/prisma';
import { GeoCrawlerService } from './crawler.service';
import { GEO_PATCH_GRAPH_VERSION, GEO_PATCH_METHOD, runJsonLdPatchGraph } from './georadar.graph';
import { comparisonSnapshotSchema, scanJobInputSchema, storedPromptsSchema, type StoredPrompt } from './georadar.schemas';
import { lockActiveBrand } from './georadar.service';
import { GEO_ENGINE, GroundedProvider, sampleFailure, type GroundedSample } from './grounded-provider';
import { matchSampleBrands, type ComparisonBrand } from './mention-metrics';

export const GEO_LIVE_SCAN_JOB = 'georadar.scan.live';
export const GEO_REPLAY_SCAN_JOB = 'georadar.scan.replay';
const step = 'scan';
const providerStep = 'grounded-sample';
const leaseMs = 4 * 60_000;
export class GeoScanBusy extends Error {
  constructor(readonly retryAt: number) { super('The scan already has an active worker'); }
}

const brandFields = {
  id: true, name: true, homeUrl: true, canonicalHost: true, verticalFr: true, aliases: true,
} as const;

function stepWhere({ workspaceId, operationId, inputHash }: OperationJob) {
  return { workspaceId_operationId_step_inputHash: { workspaceId, operationId, step, inputHash } };
}

@Injectable()
export class LiveGeoScanService {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly budget: BudgetService,
    private readonly events: OperationEventsService,
    private readonly crawler: GeoCrawlerService,
    private readonly provider: GroundedProvider,
    private readonly replay: GeoReplayService,
  ) {}

  async submit(workspaceId: string, principalId: string, key: string, brandId: string, promptRevisionId: string, source?: 'LIVE' | 'REPLAY') {
    const replay = source === 'REPLAY';
    if (replay) requireLocalReplay(workspaceId);
    const jobType = replay ? GEO_REPLAY_SCAN_JOB : GEO_LIVE_SCAN_JOB;
    const input = { brandId, promptRevisionId, ...(replay && { source }) };
    const inputHash = hashJson(input);
    let notify: (() => Promise<void>) | undefined;
    const result = await this.idempotency.executeIdempotent({
      workspaceId, principalId, key, requestHash: inputHash, operation: jobType,
    }, async (tx) => {
      await lockActiveBrand(tx, workspaceId, brandId);
      const revision = await tx.promptRevision.findFirst({
        where: { id: promptRevisionId, workspaceId, promptSet: { brandId, archivedAt: null } },
        select: { id: true },
      });
      if (!revision) throw new NotFoundException('Prompt revision was not found for this brand');
      const primary = await tx.brand.findUniqueOrThrow({ where: { id: brandId, workspaceId }, select: brandFields });
      const competitors = await tx.brand.findMany({
        where: { workspaceId, archivedAt: null, competitorOf: { some: { workspaceId, brandId } } },
        select: brandFields, orderBy: { id: 'asc' },
      });
      if (replay && (primary.canonicalHost !== GEO_REPLAY_HOST || !revision.id.startsWith('demo-v1-prompt-revision-'))) {
        throw new NotFoundException('No replay fixture is registered for this prompt revision');
      }
      const scan = await tx.scanRun.create({
        data: {
          brandId, workspaceId, promptRevisionId, source: replay ? 'REPLAY' : 'LIVE', status: 'QUEUED',
          comparisonSnapshot: { primary, competitors, requestedModel: replay ? GEO_REPLAY_MODEL : this.provider.requestedModel },
        },
      });
      await tx.jobStep.create({ data: { workspaceId, operationId: scan.id, step, inputHash } });
      await tx.outboxEvent.create({
        data: {
          workspaceId, type: jobType, aggregateId: scan.id, aggregateVersion: 1,
          payload: { inputHash, input },
        },
      });
      const statusUrl = `/v1/workspaces/${encodeURIComponent(workspaceId)}/geo/scans/${scan.id}`;
      const response = { id: scan.id, status: scan.status, statusUrl, eventsUrl: `${statusUrl}/events`, ...(replay && { source: scan.source }) };
      const event = await this.events.appendEvent(tx, workspaceId, scan.id, 'queued', response);
      notify = event.publishAfterCommit;
      return { statusCode: 202, response };
    });
    await notify?.();
    return result;
  }

  async run(job: OperationJob) {
    const { workspaceId, operationId } = job;
    const input = scanJobInputSchema.parse(job.input);
    if (hashJson(input) !== job.inputHash) throw new Error('Invalid scan input hash');
    const token = randomUUID();
    const claimed = await prisma.$transaction(async (tx) => {
      const { status } = await lockOperation(tx, workspaceId, operationId);
      if (status !== 'QUEUED' && status !== 'RUNNING') return;
      const where = stepWhere(job);
      const current = await tx.jobStep.findUniqueOrThrow({ where });
      if (current.state !== 'PENDING') return;
      if (current.leaseUntil && current.leaseUntil.getTime() > Date.now()) {
        throw new GeoScanBusy(current.leaseUntil.getTime());
      }
      const scan = await tx.scanRun.findUniqueOrThrow({
        where: { id: operationId, workspaceId, brandId: input.brandId, source: input.source ?? 'LIVE', promptRevisionId: input.promptRevisionId },
        select: { comparisonSnapshot: true, promptRevision: { select: { prompts: true } } },
      });
      const snapshot = comparisonSnapshotSchema.required({ requestedModel: true }).parse(scan.comparisonSnapshot);
      const prompts = storedPromptsSchema.parse(scan.promptRevision?.prompts);
      await tx.jobStep.update({
        where, data: { leaseToken: token, leaseUntil: new Date(Date.now() + leaseMs), attempts: { increment: 1 } },
      });
      let notify: (() => Promise<void>) | undefined;
      if (status === 'QUEUED') {
        await tx.scanRun.update({ where: { id: operationId, workspaceId }, data: { status: 'RUNNING', startedAt: new Date() } });
        notify = (await this.events.appendEvent(tx, workspaceId, operationId, 'started', { status: 'RUNNING' })).publishAfterCommit;
      }
      return { snapshot, prompts, notify };
    });
    if (!claimed) return;

    try {
      await claimed.notify?.();
      const { primary, competitors, requestedModel } = claimed.snapshot;
      if (input.source === 'REPLAY') {
        const event = await prisma.$transaction(async tx => {
          await this.lockClaim(tx, job, token);
          const output = await this.replay.persist(tx, {
            workspaceId, scanRunId: operationId, brands: [primary, ...competitors], prompts: claimed.prompts, at: new Date(), variant: 3,
          });
          await tx.scanRun.update({ where: { id: operationId, workspaceId }, data: { ...output, finishedAt: new Date() } });
          await tx.jobStep.update({ where: stepWhere(job), data: { state: 'COMPLETED', resultRef: operationId, leaseToken: null, leaseUntil: null } });
          await this.events.appendEvent(tx, workspaceId, operationId, 'progress', {
            stage: 'geo_replay_stored', source: 'REPLAY',
          });
          return this.events.appendEvent(tx, workspaceId, operationId, 'completed', { ...output, source: 'REPLAY' });
        });
        await event.publishAfterCommit();
        return;
      }
      await this.savePages(job, token, primary.homeUrl);
      for (const [index, prompt] of claimed.prompts.entries()) {
        await this.samplePrompt(job, token, prompt, index + 1, requestedModel, [primary, ...competitors]);
      }
      await this.finish(job, token);
    } catch (error) {
      await prisma.jobStep.updateMany({
        where: { workspaceId, operationId, step, inputHash: job.inputHash, leaseToken: token },
        data: { leaseToken: null, leaseUntil: null },
      });
      throw error;
    }
  }

  private async lockClaim(tx: Prisma.TransactionClient, job: OperationJob, token: string) {
    const { status } = await lockOperation(tx, job.workspaceId, job.operationId);
    const current = await tx.jobStep.findUniqueOrThrow({ where: stepWhere(job) });
    if (status !== 'RUNNING' || current.state !== 'PENDING' || current.leaseToken !== token) {
      throw new GeoScanBusy(Math.max(Date.now() + 1000, current.leaseUntil?.getTime() ?? 0));
    }
  }

  private async savePages(job: OperationJob, token: string, homeUrl: string) {
    const { workspaceId, operationId: scanRunId } = job;
    const where = { workspaceId, scanRunId };
    if (await prisma.pageSnapshot.count({ where })) return;
    const pages = await this.crawler.crawl(homeUrl);
    const audits = await Promise.all(pages.map(async (page) => {
      const snapshot = page.snapshot;
      const result = snapshot
        ? await runJsonLdPatchGraph({ facts: snapshot.facts, evidence: snapshot.facts.evidence, parseIssues: snapshot.parseIssues })
        : { status: 'FAILED' as const, operations: [], evidenceMap: {}, errors: [page.fetchStatus], attempts: 0,
          method: GEO_PATCH_METHOD, graphVersion: GEO_PATCH_GRAPH_VERSION };
      return {
        page, result,
        inputHash: hashJson({
          requestedUrl: page.requestedUrl, fetched: page.fetchStatus, sha256: snapshot?.contentSha256 ?? null,
          facts: (snapshot?.facts as Prisma.InputJsonValue | undefined) ?? null,
          parseIssues: snapshot?.parseIssues ?? [],
        }),
      };
    }));

    await prisma.$transaction(async (tx) => {
      await this.lockClaim(tx, job, token);
      for (const { page, result, inputHash } of audits) {
        const { snapshot, ...fetch } = page;
        const existingJsonLd = (snapshot?.facts.existingJsonLd ?? []) as Prisma.InputJsonValue;
        const stored = await tx.pageSnapshot.create({
          data: {
            ...where, ...fetch, robotsDecision: { ...fetch.robotsDecision },
            contentSha256: snapshot?.contentSha256,
            facts: snapshot ? {
              url: snapshot.facts.url, title: snapshot.facts.title, h1: snapshot.facts.h1,
              metaDescription: snapshot.facts.metaDescription,
              aiBotsStatus: snapshot.facts.aiBotsStatus, evidence: snapshot.facts.evidence.map((fact) => ({ ...fact })),
            } : {},
            existingJsonLd, parseIssues: snapshot?.parseIssues ?? [],
          },
        });
        await tx.siteAudit.create({
          data: {
            ...where, ...result, inputHash, pageSnapshotId: stored.id,
            hasJsonLd: !!snapshot?.facts.existingJsonLd.length, hasLlmsTxt: false,
            operations: result.status === 'VALID' ? result.operations.map((operation) => ({ ...operation })) : undefined,
            evidenceMap: result.status === 'VALID' ? { ...result.evidenceMap } : undefined,
          },
        });
      }
    });
  }

  private async samplePrompt(
    job: OperationJob, token: string, prompt: StoredPrompt, ordinal: number,
    requestedModel: string, brands: ComparisonBrand[],
  ) {
    const { workspaceId, operationId } = job;
    const identity = { workspaceId, scanRunId: operationId, promptId: prompt.id, engine: GEO_ENGINE, requestedModel };
    const quote = this.provider.quote(requestedModel);
    const decision = await prisma.$transaction(async (tx) => {
      await this.lockClaim(tx, job, token);
      if (await tx.engineMention.findFirst({ where: identity, select: { id: true } })) return;
      const prior = await tx.providerAttempt.findUnique({
        where: { workspaceId_operationId_step_ordinal: { workspaceId, operationId, step: providerStep, ordinal } },
      });
      if (prior) {
        return { call: false as const, attempt: prior, sample: sampleFailure('UNAVAILABLE', 'INTERRUPTED_PROVIDER_ATTEMPT') };
      }
      if (quote.status !== 'READY') {
        return { call: false as const, sample: sampleFailure(quote.status, quote.errorCode) };
      }

      try {
        const attempt = await this.budget.reserveBudget(tx, {
          workspaceId, operationId, step: providerStep, ordinal, provider: GEO_ENGINE, model: requestedModel,
          period: new Date().toISOString().slice(0, 7), reservedMicroEur: quote.reservationMicroEur,
          priceVersion: quote.priceVersion,
        });
        return { call: true as const, attempt };
      } catch (error) {
        if (!(error instanceof HttpException) || error.getStatus() !== 429) throw error;
        return { call: false as const, sample: sampleFailure('SKIPPED_BUDGET', 'BUDGET_EXHAUSTED') };
      }
    });
    if (!decision) return;

    // A committed attempt is never reissued after interruption, even if the answer was lost.
    const providerStarted = performance.now();
    const sample: GroundedSample = decision.call ? await this.provider.sample(prompt.text, requestedModel) : decision.sample;
    if (process.env.PORTFOLIO_TELEMETRY === 'true' && decision.call) {
      console.log(JSON.stringify({
        event: 'provider_result', workspaceId, operationId, operation: GEO_LIVE_SCAN_JOB,
        provider: GEO_ENGINE, providerStatus: sample.status, latencyMs: Math.round(performance.now() - providerStarted),
        inputTokens: sample.inputTokens, outputTokens: sample.outputTokens,
        estimatedMicroEur: decision.attempt.reservedMicroEur.toString(), priceVersion: decision.attempt.priceVersion,
      }));
    }
    const matches = matchSampleBrands(sample.answerText, brands);
    await prisma.$transaction(async (tx) => {
      await this.lockClaim(tx, job, token);
      const attempt = decision.attempt;
      const priceVersion = attempt?.priceVersion ?? (quote.status === 'READY' ? quote.priceVersion : undefined);
      const unbilled = sample.confirmedUnbilled || (!decision.call && !attempt);
      if (attempt) {
        if (sample.confirmedUnbilled) {
          await this.budget.settleBudget(tx, workspaceId, attempt.id, {
            actualMicroEur: 0n, providerRequestId: sample.providerRequestId,
          });
        } else {
          // Search billing and the final EUR amount are absent from this response.
          await this.budget.markUnknownAttempt(tx, workspaceId, attempt.id, sample.providerRequestId);
          await tx.providerAttempt.update({
            where: { id: attempt.id }, data: {
              usage: { inputTokens: sample.inputTokens ?? null, outputTokens: sample.outputTokens ?? null },
            },
          });
        }
      }
      const stored = await tx.engineMention.create({
        data: {
          ...identity, promptText: prompt.text, promptFr: prompt.text,
          model: sample.actualModel ?? requestedModel,
          groundingStatus: sample.status === 'OK' ? 'GROUNDED' : sample.status === 'UNGROUNDED' ? 'UNGROUNDED' : 'MISSING',
          status: sample.status, errorCode: sample.errorCode ?? (sample.status === 'UNGROUNDED' ? 'NO_GROUNDED_CITATIONS' : undefined),
          answerText: sample.answerText, inputTokens: sample.inputTokens, outputTokens: sample.outputTokens,
          costMicroEur: unbilled ? 0n : undefined, priceVersion,
          groundedSearch: sample.status === 'OK', brandMentioned: matches[0].mentioned,
          citedUrls: [...new Set(sample.citations.map(({ url }) => url))],
        },
      });
      if (sample.citations.length) {
        await tx.sampleCitation.createMany({
          data: sample.citations.map((citation, index) => ({ ...citation, workspaceId, sampleId: stored.id, ordinal: index + 1 })),
        });
      }
      await tx.sampleBrandMatch.createMany({
        data: matches.map((match) => ({ ...match, workspaceId, sampleId: stored.id })),
      });
    });
  }

  private async finish(job: OperationJob, token: string) {
    const { workspaceId, operationId } = job;
    const where = { scanRunId: operationId, workspaceId };
    const event = await prisma.$transaction(async (tx) => {
      await this.lockClaim(tx, job, token);
      const samples = await tx.engineMention.findMany({ where, select: { status: true, brandMentioned: true, citedUrls: true } });
      const pages = await tx.pageSnapshot.findMany({ where, select: { fetchStatus: true }, orderBy: { fetchedAt: 'asc' } });
      const auditIssues = await tx.siteAudit.count({ where: { ...where, status: { in: ['FAILED', 'NEEDS_REVIEW'] } } });
      const metrics = computeMentionMetrics(samples.map((sample) => ({
        ...sample, status: sample.status === 'OK' ? 'OK' : 'provider_error',
      })));
      const hasPage = pages.some((page) => page.fetchStatus === 'OK');
      const hasAnswers = metrics.successful > 0;
      const status: GeoScanStatus = !hasPage && !hasAnswers ? 'FAILED'
        : !hasPage || metrics.failedCount || auditIssues ? 'PARTIAL' : 'COMPLETE';
      const failureCode = !hasPage ? pages[0]?.fetchStatus ?? 'NO_PAGES' : !hasAnswers ? 'NO_USABLE_ANSWERS'
        : auditIssues ? 'PAGE_AUDIT_INCOMPLETE' : metrics.failedCount ? 'PROVIDER_INCOMPLETE' : null;
      await tx.scanRun.update({
        where: { id: operationId, workspaceId },
        data: { status, failureCode, finishedAt: new Date(), mentionRatePercent: metrics.mentionRatePercent },
      });
      await tx.jobStep.update({
        where: stepWhere(job), data: { state: 'COMPLETED', resultRef: operationId, leaseToken: null, leaseUntil: null },
      });
      return this.events.appendEvent(tx, workspaceId, operationId, status === 'FAILED' ? 'failed' : 'completed', {
        status, failureCode, mentionRatePercent: metrics.mentionRatePercent,
      });
    });
    await event.publishAfterCommit();
  }

  async fail(job: OperationJob, attempts: number) {
    const { operationId, workspaceId } = job;
    const failureCode = 'WORKER_ERROR';
    const event = await prisma.$transaction(async (tx) => {
      const { status } = await lockOperation(tx, workspaceId, operationId);
      if (!['QUEUED', 'RUNNING'].includes(status)) return;
      const current = await tx.jobStep.findUniqueOrThrow({ where: stepWhere(job) });
      if (current.leaseUntil && current.leaseUntil.getTime() > Date.now()) throw new GeoScanBusy(current.leaseUntil.getTime());
      await tx.providerAttempt.updateMany({
        where: { workspaceId, operationId, status: 'RESERVED' }, data: { status: 'UNKNOWN' },
      });
      await tx.jobStep.update({
        where: stepWhere(job), data: { state: 'FAILED', attempts, leaseToken: null, leaseUntil: null },
      });
      await tx.scanRun.update({
        where: { id: operationId, workspaceId }, data: { status: 'FAILED', finishedAt: new Date(), failureCode },
      });
      return this.events.appendEvent(tx, workspaceId, operationId, 'failed', { status: 'FAILED', failureCode });
    });
    await event?.publishAfterCommit();
  }
}
