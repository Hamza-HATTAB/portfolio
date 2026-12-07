import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { z } from 'zod';
import { Prisma } from '../../generated/prisma/client';
import { prisma } from '../../lib/prisma';
import type { baySchema, skuSchema, storeSchema } from './rayonpulse.schemas';

export async function activeStore(db: Prisma.TransactionClient, workspaceId: string, id: string) {
  const store = await db.store.findUnique({ where: { id, workspaceId, archivedAt: null } });
  if (!store) throw new NotFoundException('Store was not found');
  return store;
}

export async function activeBay(db: Prisma.TransactionClient, workspaceId: string, id: string) {
  const bay = await db.bay.findUnique({ where: { id, workspaceId, archivedAt: null, store: { archivedAt: null } } });
  if (!bay) throw new NotFoundException('Bay was not found');
  return bay;
}

export async function lockStore(tx: Prisma.TransactionClient, workspaceId: string, storeId: string) {
  const [store] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Store" WHERE id = ${storeId}
    AND "workspaceId" = ${workspaceId} AND "archivedAt" IS NULL FOR UPDATE
  `;
  if (!store) throw new NotFoundException('Store was not found');
}

export async function requireSkus(db: Prisma.TransactionClient, workspaceId: string, ids: string[]) {
  const unique = [...new Set(ids)];
  const count = await db.catalogSku.count({ where: { id: { in: unique }, workspaceId, archivedAt: null } });
  if (count !== unique.length) throw new NotFoundException('SKU was not found');
}

async function createUnique<T>(write: Promise<T>, message: string) {
  try {
    return await write;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new ConflictException(message);
    }
    throw error;
  }
}

@Injectable()
export class CatalogService {
  listStores(workspaceId: string) {
    return prisma.store.findMany({ where: { workspaceId, archivedAt: null }, orderBy: { code: 'asc' } });
  }

  createStore(workspaceId: string, input: z.infer<typeof storeSchema>) {
    return createUnique(prisma.store.create({ data: { ...input, workspaceId } }), 'Store code already exists');
  }

  async listBays(workspaceId: string, storeId: string) {
    await activeStore(prisma, workspaceId, storeId);
    return prisma.bay.findMany({ where: { workspaceId, storeId, archivedAt: null }, orderBy: { code: 'asc' } });
  }

  async createBay(workspaceId: string, storeId: string, input: z.infer<typeof baySchema>) {
    await activeStore(prisma, workspaceId, storeId);
    return createUnique(prisma.bay.create({ data: { ...input, workspaceId, storeId } }), 'Bay code already exists in this store');
  }

  listSkus(workspaceId: string) {
    return prisma.catalogSku.findMany({ where: { workspaceId, archivedAt: null }, orderBy: [{ productName: 'asc' }, { ean13: 'asc' }] });
  }

  createSku(workspaceId: string, input: z.infer<typeof skuSchema>) {
    return createUnique(prisma.catalogSku.create({ data: { ...input, workspaceId } }), 'EAN already exists in this workspace');
  }
}
