import type { CatalogSkuRecord } from '@portfolio/contracts';
import type { Prisma } from '../../generated/prisma/client';
import { prisma } from '../../lib/prisma';
import { activeStore, lockStore, requireSkus } from './catalog.service';
import type { promotionSchema } from './rayonpulse.schemas';
import { Injectable } from '@nestjs/common';
import type { z } from 'zod';

export function capturedPromotions(
  tx: Prisma.TransactionClient, workspaceId: string, storeId: string, capturedAt: Date,
) {
  return tx.promotion.findMany({
    where: {
      workspaceId, storeId, startsAt: { lte: capturedAt }, endsAt: { gt: capturedAt },
      OR: [{ archivedAt: null }, { archivedAt: { gt: capturedAt } }],
    },
    orderBy: [{ priceCents: 'asc' }, { id: 'asc' }],
  });
}

export function promotionsForSku(rows: Awaited<ReturnType<typeof capturedPromotions>>): Map<string, NonNullable<CatalogSkuRecord['promotions']>> {
  const grouped = new Map<string, NonNullable<CatalogSkuRecord['promotions']>>();
  for (const { skuId, kind, priceCents, conditionText } of rows) {
    const offers = grouped.get(skuId) ?? [];
    offers.push({ kind, priceCents, conditionText });
    grouped.set(skuId, offers);
  }
  return grouped;
}

@Injectable()
export class PromotionService {
  async list(workspaceId: string, storeId: string) {
    await activeStore(prisma, workspaceId, storeId);
    return prisma.promotion.findMany({
      where: { workspaceId, storeId, archivedAt: null },
      orderBy: [{ startsAt: 'desc' }, { id: 'asc' }],
    });
  }

  create(workspaceId: string, storeId: string, input: z.infer<typeof promotionSchema>) {
    return prisma.$transaction(async (tx) => {
      await lockStore(tx, workspaceId, storeId);
      await requireSkus(tx, workspaceId, [input.skuId]);
      return tx.promotion.create({ data: {
        ...input, workspaceId, storeId, startsAt: new Date(input.startsAt), endsAt: new Date(input.endsAt),
      } });
    });
  }
}
