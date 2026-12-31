import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { z } from 'zod';
import type { AuthorizedWorkspaceRequest } from '../../auth/decorators';
import { prisma } from '../../lib/prisma';
import { allergenTransaction, auditAllergen, requireEstablishment } from './allergenscan.persistence';
import type { establishmentPatchSchema, establishmentSchema, scanQuerySchema } from './allergenscan.schemas';

const scanPageSize = 50;
const lineInclude = { supplierProduct: true, delivery: { include: { establishment: true, supplier: true } } } as const;

@Injectable()
export class AllergenScanService {
  listEstablishments(workspaceId: string) {
    return prisma.establishment.findMany({ where: { workspaceId }, orderBy: { code: 'asc' } });
  }

  createEstablishment(ctx: AuthorizedWorkspaceRequest, input: z.infer<typeof establishmentSchema>) {
    return allergenTransaction(async (tx) => {
      const establishment = await tx.establishment.create({ data: { workspaceId: ctx.workspace.id, ...input } });
      await auditAllergen(tx, ctx, 'Establishment', establishment.id, 'allergen.establishment.created', 1, input);
      return establishment;
    });
  }

  patchEstablishment(
    ctx: AuthorizedWorkspaceRequest, id: string, { archived, ...input }: z.infer<typeof establishmentPatchSchema>,
  ) {
    return allergenTransaction(async (tx) => {
      const workspaceId = ctx.workspace.id;
      const previous = await requireEstablishment(tx, workspaceId, id);
      const archivedAt = archived === undefined ? undefined : archived ? previous.archivedAt ?? new Date() : null;
      const establishment = await tx.establishment.update({ where: { workspaceId, id }, data: { ...input, archivedAt } });
      await auditAllergen(tx, ctx, 'Establishment', id, 'allergen.establishment.updated', 1, {
        code: establishment.code, name: establishment.name, timeZone: establishment.timeZone,
        archivedAt: establishment.archivedAt?.toISOString() ?? null,
      });
      return establishment;
    });
  }

  async listScans(workspaceId: string, filters: z.infer<typeof scanQuerySchema>) {
    const { establishmentId, supplierId, lotCode, status, from, to, cursor } = filters;
    const after = cursor
      ? await prisma.allergenScan.findUnique({ where: { id: cursor, workspaceId }, select: { id: true, createdAt: true } })
      : null;
    if (cursor && !after) throw new BadRequestException('Invalid scan cursor');
    const scans = await prisma.allergenScan.findMany({
      where: {
        workspaceId, establishmentId, extractionStatus: status,
        deliveryLine: { supplierId, lotCode },
        createdAt: { gte: from ? new Date(from) : undefined, lte: to ? new Date(to) : undefined },
        OR: after ? [{ createdAt: { lt: after.createdAt } }, { createdAt: after.createdAt, id: { lt: after.id } }] : undefined,
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: scanPageSize + 1,
      include: { deliveryLine: { include: lineInclude }, revisions: {
        take: 1, orderBy: { number: 'desc' }, select: { id: true, number: true, status: true, version: true },
      } },
    });
    const items = scans.slice(0, scanPageSize);
    return { items, nextCursor: scans.length > scanPageSize ? items[items.length - 1].id : null };
  }

  async getScan(workspaceId: string, id: string) {
    const result = await prisma.$transaction(async (tx) => {
      const record = await tx.allergenScan.findUnique({
        where: { workspaceId, id },
        include: { deliveryLine: { include: lineInclude }, operationEvents: { take: 1, select: { seq: true } } },
      });
      if (!record) throw new NotFoundException('Allergen scan was not found');
      const { operationEvents, ...scan } = record;
      const revision = await tx.labelRevision.findFirst({
        where: { workspaceId, scanId: id }, orderBy: { number: 'desc' },
        include: { evidence: { orderBy: [{ sourceField: 'asc' }, { startOffset: 'asc' }, { id: 'asc' }] } },
      });
      const activeSigned = revision?.status === 'DRAFT'
        ? await tx.labelRevision.findFirst({
          where: { workspaceId, scanId: id, status: 'SIGNED' }, orderBy: { number: 'desc' }, select: { id: true },
        })
        : revision;
      const { evidence = [], ...currentRevision } = revision ?? {};
      return { scan, hasOperationEvents: operationEvents.length > 0, currentRevision: revision ? currentRevision : null, evidence, activeSignedRevisionId: activeSigned?.id ?? null };
    }, { isolationLevel: 'RepeatableRead' });
    return result;
  }

  async getRevisions(workspaceId: string, scanId: string) {
    const scan = await prisma.allergenScan.findUnique({ where: { workspaceId, id: scanId }, select: { id: true } });
    if (!scan) throw new NotFoundException('Allergen scan was not found');
    return prisma.labelRevision.findMany({
      where: { workspaceId, scanId }, orderBy: { number: 'desc' },
      include: { signer: { select: { displayName: true } }, evidence: {
        orderBy: [{ sourceField: 'asc' }, { startOffset: 'asc' }, { id: 'asc' }],
      } },
    });
  }

  async extractionStatus(workspaceId: string, id: string) {
    const scan = await prisma.allergenScan.findUnique({ where: { workspaceId, id }, select: { extractionStatus: true } });
    if (!scan) throw new NotFoundException('Allergen scan was not found');
    return scan.extractionStatus;
  }
}
