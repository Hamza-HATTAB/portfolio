import {
  BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable,
  NotFoundException, PreconditionFailedException,
} from '@nestjs/common';
import type { z } from 'zod';
import type { Principal, WorkspaceAccess } from '../../auth/decorators';
import type { Prisma, RestockTaskKind, ShelfFindingIssue } from '../../generated/prisma/client';
import { hashJson, IdempotencyService } from '../../jobs/idempotency.service';
import { lockShelfAudit, OperationEventsService } from '../../jobs/operation-events.service';
import type { OperationJob } from '../../jobs/outbox-dispatcher.service';
import { prisma } from '../../lib/prisma';
import type { reviewSchema, taskPatchSchema } from './rayonpulse.schemas';
import { taskSelection } from './task-export';

export const SHELF_REVIEW_EVENT = 'rayon.shelf.reviewed';

const actionForIssue: Partial<Record<ShelfFindingIssue, RestockTaskKind>> = {
  LOW_FACINGS: 'RESTOCK',
  NOT_OBSERVED: 'CHECK_STOCK',
  PRICE_MISMATCH: 'FIX_PRICE',
  PROMO_MISMATCH: 'FIX_PROMO',
};

export function requireReviewVersion(header?: string) {
  if (!header) throw new HttpException('If-Match is required', 428);
  const match = /^(?:"([1-9]\d{0,9})"|([1-9]\d{0,9}))$/.exec(header);
  const version = Number(match?.[1] ?? match?.[2]);
  if (!match || version > 2_147_483_647) throw new BadRequestException('If-Match must contain a single strong audit version');
  return version;
}

interface ActorContext {
  workspace: WorkspaceAccess;
  principal: Principal;
  id: string;
}

@Injectable()
export class ShelfReviewService {
  constructor(private readonly idempotency: IdempotencyService, private readonly events: OperationEventsService) {}

  listAudits(workspaceId: string) {
    return prisma.shelfAudit.findMany({
      where: { workspaceId },
      select: {
        id: true, bayCode: true, bayId: true, assetId: true, capturedAt: true, coverage: true,
        extractionStatus: true, reviewStatus: true, version: true, createdAt: true, updatedAt: true,
        reviewedById: true, reviewedAt: true, _count: { select: { observations: true, findings: true, tasks: true } },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  }

  async getAudit(workspaceId: string, id: string) {
    const audit = await prisma.shelfAudit.findUnique({
      where: { workspaceId, id },
      include: {
        bay: { include: { store: true } },
        observations: { orderBy: { ordinal: 'asc' } },
        findings: { orderBy: [{ observation: { ordinal: 'asc' } }, { issue: 'asc' }, { id: 'asc' }] },
        tasks: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
      },
    });
    if (!audit) throw new NotFoundException('Shelf audit was not found');
    return audit;
  }

  async extractionStatus(workspaceId: string, id: string) {
    const audit = await prisma.shelfAudit.findUnique({
      where: { workspaceId, id }, select: { extractionStatus: true },
    });
    if (!audit) throw new NotFoundException('Shelf audit was not found');
    return audit.extractionStatus;
  }

  review(context: ActorContext, auditId: string, version: number, key: string, body: z.infer<typeof reviewSchema>) {
    const { workspace: { id: workspaceId }, principal, id: requestId } = context;
    if (principal.type !== 'USER') throw new ForbiddenException('A workspace user must submit a shelf review');
    const decisions = [...body.decisions].sort((a, b) => a.findingId < b.findingId ? -1 : a.findingId > b.findingId ? 1 : 0);
    return this.idempotency.executeIdempotent({
      workspaceId, principalId: principal.id, operation: `rayon.review:${auditId}`, key,
      requestHash: hashJson({ version, decisions }),
    }, async (tx) => {
      const current = await lockShelfAudit(tx, workspaceId, auditId);
      if (current.version !== version) throw new PreconditionFailedException('The audit version has changed');
      if (current.status !== 'COMPLETE') throw new ConflictException('The shelf extraction has not completed');
      const audit = await tx.shelfAudit.findUniqueOrThrow({
        where: { id: auditId, workspaceId },
        include: { bay: true, findings: {
          where: { decision: null, issue: { not: 'OK' } },
          include: { sku: { select: { ean13: true, productName: true } }, observation: { select: { rawText: true } } },
        } },
      });
      if (!audit.bay || audit.reviewStatus !== 'REVIEW_REQUIRED' || !audit.findings.length) {
        throw new ConflictException('The shelf audit has no unresolved findings');
      }
      const unresolved = new Map(audit.findings.map((finding) => [finding.id, finding]));
      const decisionIds = new Set(decisions.map(({ findingId }) => findingId));
      if (decisionIds.size !== decisions.length || decisions.length !== unresolved.size
        || decisions.some(({ findingId }) => !unresolved.has(findingId))) {
        throw new BadRequestException('Exactly one decision is required for every unresolved finding');
      }
      const reviewedAt = new Date();
      const taskData: Prisma.RestockTaskCreateManyInput[] = [];
      for (const decision of decisions) {
        const finding = unresolved.get(decision.findingId)!;
        const permitted = decision.outcome === 'CONFIRMED' ? actionForIssue[finding.issue] : undefined;
        if (decision.action !== undefined && decision.action !== permitted) {
          throw new BadRequestException('The action is incompatible with the finding or review outcome');
        }
        await tx.shelfFinding.update({
          where: { id: finding.id, auditId, workspaceId },
          data: { decision: decision.outcome, decisionReason: decision.reason, decidedById: principal.id, decidedAt: reviewedAt },
        });
        if (permitted) taskData.push({
          workspaceId, shelfAuditId: auditId, findingId: finding.id, bayId: audit.bay.id, storeId: audit.bay.storeId,
          kind: permitted, status: 'OPEN', ean13: finding.sku?.ean13, detectedLabel: finding.sku?.productName ?? finding.observation?.rawText ?? '',
          issueType: finding.issue, shelfPriceCents: finding.actualCents, expectedPriceCents: finding.expectedCents, confirmed: true,
        });
      }

      const tasks = await tx.restockTask.createManyAndReturn({ data: taskData, select: { id: true, findingId: true, kind: true } });
      const nextVersion = version + 1;
      const reviewed = { id: auditId, version: nextVersion, reviewStatus: 'REVIEWED', reviewedById: principal.id, reviewedAt: reviewedAt.toISOString() };
      await tx.shelfAudit.update({
        where: { id: auditId, workspaceId }, data: { version: nextVersion, reviewStatus: reviewed.reviewStatus, reviewedById: principal.id, reviewedAt },
      });
      const event = await tx.auditEvent.create({ data: {
        workspaceId, actorType: principal.type, actorId: principal.id, requestId,
        action: 'rayon.audit.review', entityType: 'ShelfAudit', entityId: auditId, entityVersion: nextVersion,
        before: { reviewStatus: audit.reviewStatus, version },
        after: { ...reviewed, decisions, tasks },
      } });
      const payload = { auditEventId: event.id, version: nextVersion };
      await tx.outboxEvent.create({ data: {
        workspaceId, type: SHELF_REVIEW_EVENT, aggregateId: auditId, aggregateVersion: nextVersion,
        payload: { inputHash: hashJson(payload), input: payload },
      } });
      return { statusCode: 200, response: { ...reviewed, decisions, tasks } };
    });
  }

  async run({ workspaceId, operationId, input }: OperationJob) {
    const { auditEventId, version } = input as { auditEventId: string; version: number };
    const notified = await prisma.$transaction(async (tx) => {
      await lockShelfAudit(tx, workspaceId, operationId);
      const prior = await tx.operationEvent.findFirst({ where: { workspaceId, operationId, type: 'reviewed' } });
      if (prior) return;
      await tx.auditEvent.findUniqueOrThrow({
        where: { id: auditEventId, workspaceId, entityId: operationId, entityVersion: version, action: 'rayon.audit.review' },
      });
      return this.events.appendEvent(tx, workspaceId, operationId, 'reviewed', { status: 'REVIEWED', version }, 'shelf');
    });
    await notified?.publishAfterCommit();
  }

  fail(job: OperationJob, attempt: number) {
    return prisma.outboxEvent.updateMany({
      where: { workspaceId: job.workspaceId, aggregateId: job.operationId, type: SHELF_REVIEW_EVENT },
      data: { lastError: `Review notification failed after ${attempt} attempts` },
    });
  }

  updateTask(context: ActorContext, taskId: string, patch: z.infer<typeof taskPatchSchema>) {
    const { workspace: { id: workspaceId, role }, principal, id: requestId } = context;
    if (principal.type !== 'USER') throw new ForbiddenException('A workspace user must update a restock task');

    return prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "RestockTask" WHERE "workspaceId" = ${workspaceId} AND id = ${taskId}
          AND "findingId" IS NOT NULL FOR UPDATE
      `;
      if (!locked) throw new NotFoundException('Task was not found');
      const current = await tx.restockTask.findUniqueOrThrow({ where: { id: taskId, workspaceId } });
      if (current.status === 'DONE' || current.status === 'DISMISSED') {
        throw new ConflictException('The task is already resolved');
      }

      const manager = role === 'OWNER' || role === 'MANAGER';
      let assigneeId = current.assigneeId;
      let resolution: string | null = null;
      if (patch.status === 'ASSIGNED') {
        if (!manager && (patch.assigneeId !== principal.id || (current.assigneeId && current.assigneeId !== principal.id))) {
          throw new ForbiddenException('Operators can only claim an open task for themselves');
        }
        const membership = await tx.membership.findUnique({
          where: {
            workspaceId_userId: { workspaceId, userId: patch.assigneeId },
            revokedAt: null, role: { in: ['OWNER', 'MANAGER', 'OPERATOR'] },
          },
        });
        if (!membership) throw new NotFoundException('Eligible workspace assignee was not found');
        assigneeId = patch.assigneeId;
      } else if (patch.status === 'OPEN') {
        if (!manager && current.assigneeId !== principal.id) throw new ForbiddenException('Only a manager or the assignee can release a task');
        assigneeId = null;
      } else {
        if (patch.status === 'DONE' && current.status !== 'ASSIGNED') {
          throw new ConflictException('Assign the task before marking it done');
        }
        if (!manager && current.assigneeId !== principal.id) throw new ForbiddenException('Only a manager or the assignee can resolve a task');
        resolution = patch.resolution;
      }

      const resolvedAt = resolution === null ? null : new Date();
      const task = await tx.restockTask.update({
        where: { id: taskId, workspaceId },
        data: { status: patch.status, assigneeId, resolution, resolvedAt, version: { increment: 1 } },
        select: taskSelection,
      });
      await tx.auditEvent.create({ data: {
        workspaceId, actorType: principal.type, actorId: principal.id, requestId, action: 'rayon.task.update',
        entityType: 'RestockTask', entityId: taskId, entityVersion: task.version,
        before: { status: current.status, assigneeId: current.assigneeId },
        after: { status: task.status, assigneeId, resolution, resolvedAt: resolvedAt?.toISOString() ?? null },
        reason: resolution,
      } });
      return task;
    });
  }
}
