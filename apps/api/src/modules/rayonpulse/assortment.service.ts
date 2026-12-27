import { ConflictException, Injectable } from '@nestjs/common';
import { PackUnitSchema, type CatalogSkuRecord, type ShelfCoverage } from '@portfolio/contracts';
import type { z } from 'zod';
import type { Bay, Prisma } from '../../generated/prisma/client';
import { prisma } from '../../lib/prisma';
import { activeBay, lockStore, requireSkus } from './catalog.service';
import { capturedPromotions, promotionsForSku } from './promo-rules';
import type { assortmentSchema, priceSchema } from './rayonpulse.schemas';

function validity({ validFrom, validTo }: { validFrom: string; validTo?: string | null }) {
  return { validFrom: new Date(validFrom), validTo: validTo == null ? null : new Date(validTo) };
}

function activeAt(capturedAt: Date) {
  return { validFrom: { lte: capturedAt }, OR: [{ validTo: null }, { validTo: { gt: capturedAt } }] };
}

@Injectable()
export class AssortmentService {
  updateAssortment(workspaceId: string, bayId: string, { items }: z.infer<typeof assortmentSchema>) {
    return prisma.$transaction(async (tx) => {
      const bay = await activeBay(tx, workspaceId, bayId);
      await lockStore(tx, workspaceId, bay.storeId);
      await requireSkus(tx, workspaceId, items.map(({ skuId }) => skuId));
      const changes = items.map((input) => ({ ...input, ...validity(input) }));
      const saved = [];
      // Shorten existing intervals before inserting a later adjoining interval in the same PUT.
      changes.sort((a, b) => a.validFrom.getTime() - b.validFrom.getTime());
      for (const { skuId, minFacings, validFrom, validTo } of changes) {
        const key = { workspaceId, bayId, skuId, validFrom };
        const clash = await tx.bayAssortment.findFirst({
          where: {
            workspaceId, bayId, skuId, NOT: { validFrom },
            ...(validTo && { validFrom: { lt: validTo } }),
            OR: [{ validTo: null }, { validTo: { gt: validFrom } }],
          }, select: { id: true },
        });
        if (clash) throw new ConflictException('Assortment intervals cannot overlap');
        saved.push(await tx.bayAssortment.upsert({
          where: { workspaceId_bayId_skuId_validFrom: key },
          create: { ...key, validTo, minFacings }, update: { validTo, minFacings },
        }));
      }
      return saved;
    });
  }

  addPrice(workspaceId: string, storeId: string, input: z.infer<typeof priceSchema>) {
    return prisma.$transaction(async (tx) => {
      await lockStore(tx, workspaceId, storeId);
      const { skuId, baseCents } = input;
      await requireSkus(tx, workspaceId, [skuId]);

      const { validFrom, validTo } = validity(input);
      const scope = { workspaceId, storeId, skuId };
      // Posting a later price closes the preceding open-ended price at the same instant.
      await tx.storePrice.updateMany({
        where: { ...scope, validTo: null, validFrom: { lt: validFrom } }, data: { validTo: validFrom },
      });
      const clash = await tx.storePrice.findFirst({ where: {
        ...scope, ...(validTo && { validFrom: { lt: validTo } }),
        OR: [{ validTo: null }, { validTo: { gt: validFrom } }],
      }, select: { id: true } });
      if (clash) throw new ConflictException('Store price intervals cannot overlap');
      return tx.storePrice.create({ data: { ...scope, baseCents, validFrom, validTo } });
    });
  }

  async snapshot(tx: Prisma.TransactionClient, bay: Bay, capturedAt: Date, coverage: ShelfCoverage) {
    const { workspaceId, storeId, id: bayId } = bay;
    await lockStore(tx, workspaceId, storeId);
    const assortment = await tx.bayAssortment.findMany({
      where: {
        workspaceId, bayId, ...activeAt(capturedAt),
        sku: { OR: [{ archivedAt: null }, { archivedAt: { gt: capturedAt } }] },
      },
      include: { sku: true },
      orderBy: { skuId: 'asc' },
    });
    const prices = await tx.storePrice.findMany({ where: { workspaceId, storeId, ...activeAt(capturedAt) } });
    const offers = promotionsForSku(await capturedPromotions(tx, workspaceId, storeId, capturedAt));
    const priceBySku = new Map(prices.map(({ skuId, baseCents }) => [skuId, baseCents]));
    const catalog = assortment.map(({ sku, minFacings }): CatalogSkuRecord => {
      const unit = PackUnitSchema.safeParse(sku.packUnit);
      return {
        id: sku.id, ean13: sku.ean13, productName: sku.productName, minFacings,
        ...(unit.success && { packQuantity: sku.packQuantity.toFixed(), packUnit: unit.data, packCount: sku.packCount }),
        expectedPriceCents: priceBySku.get(sku.id) ?? null, promotions: offers.get(sku.id) ?? [],
      };
    });
    return { schemaVersion: 1 as const, storeId, bayId, capturedAt: capturedAt.toISOString(), coverage, catalog };
  }
}
