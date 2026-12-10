import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  computeMentionMetrics, CreateGeoScanSchema, extractVisiblePageFacts, type CreateGeoScanInput,
} from '@portfolio/contracts';
import type { Prisma } from '../generated/prisma/client';
import { prisma } from '../lib/prisma';
import { ALLOWLISTED_BRAND, BUNDLED_PAGE_HTML, DATED_REPLAY_SAMPLES } from '../modules/georadar/demo/replay-fixture';
import { BudgetService } from './budget.service';
import { hashJson, IdempotencyService } from './idempotency.service';
import { lockOperation, OperationEventsService } from './operation-events.service';
import type { OperationJob } from './outbox-dispatcher.service';

export const GEO_SCAN_JOB = 'georadar.scan';
const step = 'scan';
const reservationMicroEur = 1000n;

@Injectable()
export class OperationsService {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly budget: BudgetService,
    private readonly events: OperationEventsService,
  ) {}

  async detail(workspaceId: string, operationId: string) {
    const scan = await prisma.scanRun.findUnique({
      where: { id: operationId, workspaceId, source: 'REPLAY' },
      select: { id: true, status: true, startedAt: true, finishedAt: true, failureCode: true, mentionRatePercent: true },
    });
    if (!scan) throw new NotFoundException('Operation was not found');
    return scan;
  }

  async submit(workspaceId: string, principalId: string, key: string, input: CreateGeoScanInput) {
    const inputHash = hashJson(input);
    let notifyAfterCommit: (() => Promise<void>) | undefined;
    const result = await this.idempotency.executeIdempotent({
      workspaceId, principalId, key, requestHash: inputHash, operation: GEO_SCAN_JOB,
    }, async (tx) => {
      const domain = new URL(input.domainUrl);
      if (!['http:', 'https:'].includes(domain.protocol) ||
          domain.hostname.replace(/^www\./, '') !== new URL(ALLOWLISTED_BRAND.domainUrl).hostname) {
        throw new BadRequestException('The domain is outside the GeoRadar demo allowlist');
      }

      const canonicalHost = new URL(ALLOWLISTED_BRAND.domainUrl).hostname;
      const [brand] = await tx.$queryRaw<Array<{ id: string }>>`
        INSERT INTO "Brand" ("id", "workspaceId", "name", "domainUrl", "homeUrl", "canonicalHost", "verticalFr", "aliases", "createdAt")
        VALUES (gen_random_uuid()::text, ${workspaceId}, ${ALLOWLISTED_BRAND.name}, ${ALLOWLISTED_BRAND.domainUrl}, ${ALLOWLISTED_BRAND.domainUrl}, ${canonicalHost}, ${ALLOWLISTED_BRAND.verticalFr}, ARRAY[]::text[], NOW())
        ON CONFLICT ("workspaceId", "canonicalHost")
        DO UPDATE SET "canonicalHost" = EXCLUDED."canonicalHost"
        RETURNING "id"
      `;
      const scan = await tx.scanRun.create({
        data: {
          workspaceId, brandId: brand.id, status: 'QUEUED', source: 'REPLAY',
          comparisonSnapshot: {
            primary: { ...ALLOWLISTED_BRAND, id: brand.id, canonicalHost, homeUrl: ALLOWLISTED_BRAND.domainUrl, aliases: [] },
            competitors: [],
          },
        },
      });
      const attempt = await this.budget.reserveBudget(tx, {
        workspaceId,
        period: new Date().toISOString().slice(0, 7),
        operationId: scan.id,
        step,
        ordinal: 1,
        provider: 'fixture',
        model: 'dated-replay',
        reservedMicroEur: reservationMicroEur,
      });
      await tx.jobStep.create({ data: { workspaceId, operationId: scan.id, step, inputHash } });
      await tx.outboxEvent.create({
        data: {
          workspaceId, type: GEO_SCAN_JOB, aggregateId: scan.id, aggregateVersion: 1,
          payload: { inputHash, input },
        },
      });
      const response = {
        operationId: scan.id, status: scan.status, reservedMicroEur: attempt.reservedMicroEur.toString(),
      };
      const queued = await this.events.appendEvent(tx, workspaceId, scan.id, 'queued', response);
      notifyAfterCommit = queued.publishAfterCommit;
      return { statusCode: 202, response };
    });

    await notifyAfterCommit?.();
    return result;
  }

  async run({ workspaceId, operationId, inputHash, input }: OperationJob) {
    const { promptsFr } = CreateGeoScanSchema.parse(input);
    const terminalEvent = await prisma.$transaction(async (tx) => {
      const operation = await lockOperation(tx, workspaceId, operationId);
      if (operation.status !== 'QUEUED') return;
      await tx.scanRun.findUniqueOrThrow({
        where: { id: operationId, workspaceId, source: 'REPLAY' }, select: { id: true },
      });
      const where = { workspaceId_operationId_step_inputHash: { workspaceId, operationId, step, inputHash } };
      const jobStep = await tx.jobStep.findUniqueOrThrow({ where });
      if (jobStep.state !== 'PENDING') return;

      await this.events.appendEvent(tx, workspaceId, operationId, 'started', { status: 'RUNNING' });
      const facts = extractVisiblePageFacts(BUNDLED_PAGE_HTML, ALLOWLISTED_BRAND.domainUrl);
      const samples = promptsFr.map((promptFr, index) => ({
        ...DATED_REPLAY_SAMPLES[index % DATED_REPLAY_SAMPLES.length], promptFr,
      }));
      const metrics = computeMentionMetrics(samples);

      await tx.scanRun.update({
        where: { id: operationId, workspaceId },
        data: {
          status: 'COMPLETE',
          startedAt: new Date(),
          finishedAt: new Date(),
          mentionRatePercent: metrics.mentionRatePercent,
          mentions: {
            create: samples.map((sample) => ({
              promptFr: sample.promptFr,
              promptText: sample.promptFr,
              requestedModel: sample.model,
              groundingStatus: sample.status === 'ok' && sample.groundedSearch ? 'GROUNDED' : 'MISSING',
              engine: sample.engine,
              model: sample.model,
              groundedSearch: sample.groundedSearch,
              brandMentioned: sample.brandMentioned,
              citedUrls: sample.citedUrls,
              status: sample.status,
              sampledAt: new Date(sample.sampledAtIso),
            })),
          },
          siteAudits: {
            create: { hasJsonLd: facts.existingJsonLd.length > 0, hasLlmsTxt: false },
          },
        },
      });
      await tx.jobStep.update({
        where, data: { state: 'COMPLETED', resultRef: operationId, attempts: { increment: 1 } },
      });
      await this.closeFixtureAttempt(tx, workspaceId, operationId);
      return this.events.appendEvent(tx, workspaceId, operationId, 'completed', {
        status: 'COMPLETE', actualMicroEur: '0', mentionRatePercent: metrics.mentionRatePercent,
      });
    });
    await terminalEvent?.publishAfterCommit();
  }

  async fail({ workspaceId, operationId, inputHash }: OperationJob, attempts: number) {
    const terminalEvent = await prisma.$transaction(async (tx) => {
      const operation = await lockOperation(tx, workspaceId, operationId);
      if (operation.status !== 'QUEUED') return;
      await tx.jobStep.update({
        where: { workspaceId_operationId_step_inputHash: { workspaceId, operationId, step, inputHash } },
        data: { state: 'FAILED', attempts },
      });
      await tx.scanRun.update({ where: { id: operationId, workspaceId, source: 'REPLAY' }, data: { status: 'FAILED', finishedAt: new Date(), failureCode: 'WORKER_ERROR' } });
      await this.closeFixtureAttempt(tx, workspaceId, operationId);
      return this.events.appendEvent(tx, workspaceId, operationId, 'failed', { status: 'FAILED' });
    });
    await terminalEvent?.publishAfterCommit();
  }

  private async closeFixtureAttempt(tx: Prisma.TransactionClient, workspaceId: string, operationId: string) {
    const attempt = await tx.providerAttempt.findUniqueOrThrow({
      where: { workspaceId_operationId_step_ordinal: { workspaceId, operationId, step, ordinal: 1 } },
      select: { id: true },
    });
    await this.budget.settleBudget(tx, workspaceId, attempt.id, { actualMicroEur: 0n });
  }
}
