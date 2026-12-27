import type { Prisma } from '../../generated/prisma/client';
import {
  BadRequestException, ConflictException, ForbiddenException, Injectable,
  NotFoundException, PreconditionFailedException,
} from '@nestjs/common';
import { parseLabelDateFr } from '@portfolio/contracts';
import type { z } from 'zod';
import type { AuthorizedWorkspaceRequest } from '../../auth/decorators';
import { prisma } from '../../lib/prisma';
import { allergenTransaction, auditAllergen } from './allergenscan.persistence';
import type { correctionSchema, signSchema } from './allergenscan.schemas';
import { createLabelEvidence } from './label-evidence';

export function parseIfMatchVersion(header?: string): number {
  if (!header) throw new PreconditionFailedException('If-Match header is required');
  const cleaned = header.trim().replace(/^W\//i, '').replace(/^"|"$/g, '');
  if (!/^\d+$/.test(cleaned)) throw new PreconditionFailedException('Invalid If-Match ETag version');
  return Number(cleaned);
}

@Injectable()
export class LabelReviewService {
  createCorrection(ctx: AuthorizedWorkspaceRequest, scanId: string, input: z.infer<typeof correctionSchema>) {
    return allergenTransaction(async (tx) => {
      const workspaceId = ctx.workspace.id;
      const scan = await tx.allergenScan.findUnique({ where: { id: scanId, workspaceId } });
      if (!scan) throw new NotFoundException('Allergen scan was not found');
      const latest = await tx.labelRevision.findFirst({
        where: { workspaceId, scanId }, orderBy: { number: 'desc' },
      });
      if ((input.baseRevision === null && latest)
        || (input.baseRevision && (latest?.id !== input.baseRevision.id || latest.version !== input.baseRevision.version))) {
        throw new PreconditionFailedException('The current label revision has changed');
      }
      const dateWording = input.dateWording === undefined ? scan.dateWording : input.dateWording;
      const parsedDate = parseLabelDateFr(dateWording);
      const nextNumber = (latest?.number ?? 0) + 1;

      const revision = await tx.labelRevision.create({
        data: {
          workspaceId,
          scanId,
          establishmentId: scan.establishmentId,
          number: nextNumber,
          correctedSections: input.correctedSections,
          dateWording: parsedDate.dateWording,
          dateKind: parsedDate.dateKind,
          datePrecision: parsedDate.datePrecision,
          dateValue: parsedDate.dateValue,
          reason: input.reason,
          supersedesId: latest?.id ?? null,
        },
      });
      await createLabelEvidence(tx, workspaceId, revision.id, input.correctedSections);
      await auditAllergen(tx, ctx, 'LabelRevision', revision.id, 'allergen.label_revision.created', revision.version, {
        scanId, number: revision.number, reason: input.reason, supersedesId: latest?.id ?? null,
      });
      return tx.labelRevision.findUniqueOrThrow({
        where: { id: revision.id },
        include: { evidence: { orderBy: [{ sourceField: 'asc' }, { startOffset: 'asc' }, { id: 'asc' }] } },
      });
    }, input.baseRevision !== undefined);
  }

  signRevision(
    ctx: AuthorizedWorkspaceRequest,
    revisionId: string,
    ifMatchHeader: string | undefined,
    input: z.infer<typeof signSchema>,
  ) {
    if (ctx.principal.type !== 'USER') {
      throw new ForbiddenException('Label sign-off requires an authenticated human user');
    }
    const expectedVersion = parseIfMatchVersion(ifMatchHeader);

    return allergenTransaction(tx => this.signRevisionInTransaction(tx, ctx, revisionId, expectedVersion, input, new Date()));
  }

  async signRevisionInTransaction(tx: Prisma.TransactionClient, ctx: AuthorizedWorkspaceRequest, revisionId: string, expectedVersion: number, input: z.infer<typeof signSchema>, signedAt: Date) {
    const workspaceId = ctx.workspace.id;
    const revision = await tx.labelRevision.findUnique({
      where: { id: revisionId, workspaceId },
      include: { evidence: true },
    });
    if (!revision) throw new NotFoundException('Label revision was not found');
    const current = await tx.labelRevision.findFirst({
      where: { workspaceId, scanId: revision.scanId }, orderBy: { number: 'desc' }, select: { id: true },
    });
    if (current?.id !== revisionId) throw new PreconditionFailedException('The current label revision has changed');
    if (revision.status === 'SIGNED') throw new ConflictException('Signed label revisions are immutable');
    if (revision.version !== expectedVersion) {
      throw new PreconditionFailedException(`ETag mismatch: expected version ${revision.version}`);
    }

    const decisionById = new Map(input.decisions.map((item) => [item.evidenceId, item]));
    if (decisionById.size !== input.decisions.length) {
      throw new BadRequestException('Duplicate evidenceId in decisions');
    }
    for (const item of revision.evidence) {
      const supplied = decisionById.get(item.id);
      if (!supplied) throw new BadRequestException(`Missing decision for evidence ${item.id}`);
      if (supplied.decision === 'UNRESOLVED') {
        throw new BadRequestException(`Cannot sign label revision with UNRESOLVED evidence (${item.substanceFr})`);
      }
      if (item.basis === 'SULPHITE_THRESHOLD_UNRESOLVED' && !supplied.reason?.trim()) {
        throw new BadRequestException(`Reason is required to resolve sulphite caveat (${item.substanceFr})`);
      }
    }
    for (const suppliedId of decisionById.keys()) {
      if (!revision.evidence.some((e) => e.id === suppliedId)) {
        throw new BadRequestException(`Evidence ${suppliedId} does not belong to this label revision`);
      }
    }

    if (input.dateDecision === 'UNRESOLVED') {
      throw new BadRequestException('Cannot sign label revision with UNRESOLVED date decision');
    }
    if (revision.dateKind === 'UNREADABLE' && input.dateDecision === 'ACCEPTED') {
      throw new BadRequestException('Cannot ACCEPT an UNREADABLE date; create a corrected revision or retake');
    }
    if (input.dateDecision === 'NOT_APPLICABLE' && !input.reason?.trim()) {
      throw new BadRequestException('Reason is required when marking date NOT_APPLICABLE');
    }

    for (const item of input.decisions) {
      await tx.allergenEvidence.update({
        where: { id: item.evidenceId, workspaceId },
        data: { decision: item.decision, reason: item.reason ?? null },
      });
    }

    const updated = await tx.labelRevision.updateMany({
      where: { id: revisionId, workspaceId, status: 'DRAFT', version: expectedVersion },
      data: {
        status: 'SIGNED',
        dateDecision: input.dateDecision,
        dateReason: input.reason ?? null,
        signedById: ctx.principal.id,
        signedAt,
        version: expectedVersion + 1,
      },
    });
    if (updated.count !== 1) {
      throw new PreconditionFailedException('Label revision was modified concurrently');
    }

    // If this revision supersedes a prior revision, mark any current DishRevisions referencing
    // earlier revisions of the same scan as REVIEW_REQUIRED.
    const priorRevisions = await tx.labelRevision.findMany({
      where: { workspaceId, scanId: revision.scanId, id: { not: revision.id } },
      select: { id: true },
    });
    const priorIds = priorRevisions.map((r) => r.id);
    if (priorIds.length > 0) {
      await tx.dishRevision.updateMany({
        where: {
          workspaceId,
          status: 'PUBLISHED',
          invalidatedAt: null,
          ingredients: { some: { labelRevisionId: { in: priorIds } } },
        },
        data: { status: 'REVIEW_REQUIRED', invalidatedAt: signedAt, version: { increment: 1 } },
      });
    }

    await auditAllergen(tx, ctx, 'LabelRevision', revisionId, 'allergen.label_revision.signed', expectedVersion + 1, {
      scanId: revision.scanId, number: revision.number, dateDecision: input.dateDecision, signedById: ctx.principal.id, signedAt: signedAt.toISOString(),
    }, undefined, signedAt);

    return tx.labelRevision.findUniqueOrThrow({
      where: { id: revisionId },
      include: { evidence: { orderBy: [{ sourceField: 'asc' }, { startOffset: 'asc' }, { id: 'asc' }] } },
    });
  }

  async affectedDishes(workspaceId: string, labelRevisionId: string) {
    const revision = await prisma.labelRevision.findUnique({
      where: { id: labelRevisionId, workspaceId },
      select: { id: true, scanId: true, number: true, status: true },
    });
    if (!revision) throw new NotFoundException('Label revision was not found');

    const scanRevisions = await prisma.labelRevision.findMany({
      where: { workspaceId, scanId: revision.scanId },
      select: { id: true },
    });
    const revIds = scanRevisions.map((r) => r.id);

    const dishRevisions = await prisma.dishRevision.findMany({
      where: {
        workspaceId,
        ingredients: { some: { labelRevisionId: { in: revIds } } },
      },
      include: {
        dish: true,
        ingredients: {
          where: { labelRevisionId: { in: revIds } },
          select: { id: true, ingredientName: true, labelRevisionId: true },
        },
      },
      orderBy: [{ dishId: 'asc' }, { number: 'desc' }],
    });

    return {
      labelRevision: revision,
      affectedDishRevisions: dishRevisions,
    };
  }
}
