import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { z } from 'zod';
import type { AuthorizedWorkspaceRequest } from '../../auth/decorators';
import type { Prisma } from '../../generated/prisma/client';
import { prisma } from '../../lib/prisma';
import { allergenTransaction, auditAllergen } from './allergenscan.persistence';
import type { productPatchSchema, productSchema, supplierPatchSchema, supplierSchema } from './allergenscan.schemas';

export async function requireSupplier(tx: Prisma.TransactionClient, workspaceId: string, id: string, active = false) {
  const supplier = await tx.supplier.findUnique({ where: { workspaceId, id } });
  if (!supplier) throw new NotFoundException('Supplier was not found');
  if (active && supplier.archivedAt) throw new ConflictException('The supplier is archived');
  return supplier;
}

@Injectable()
export class SupplierService {
  list(workspaceId: string) {
    return prisma.supplier.findMany({ where: { workspaceId }, orderBy: { code: 'asc' } });
  }

  create(ctx: AuthorizedWorkspaceRequest, input: z.infer<typeof supplierSchema>) {
    return allergenTransaction(async (tx) => {
      const supplier = await tx.supplier.create({ data: { workspaceId: ctx.workspace.id, ...input } });
      await auditAllergen(tx, ctx, 'Supplier', supplier.id, 'allergen.supplier.created', 1, input);
      return supplier;
    });
  }

  patch(ctx: AuthorizedWorkspaceRequest, id: string, { archived, ...input }: z.infer<typeof supplierPatchSchema>) {
    return allergenTransaction(async (tx) => {
      const workspaceId = ctx.workspace.id;
      const previous = await requireSupplier(tx, workspaceId, id);
      const archivedAt = archived === undefined ? undefined : archived ? previous.archivedAt ?? new Date() : null;
      const supplier = await tx.supplier.update({ where: { id, workspaceId }, data: { ...input, archivedAt } });
      await auditAllergen(tx, ctx, 'Supplier', id, 'allergen.supplier.updated', 1, {
        code: supplier.code, name: supplier.name, archivedAt: supplier.archivedAt?.toISOString() ?? null,
      });
      return supplier;
    });
  }

  async listProducts(workspaceId: string, supplierId: string) {
    await requireSupplier(prisma, workspaceId, supplierId);
    return prisma.supplierProduct.findMany({ where: { workspaceId, supplierId }, orderBy: { supplierRef: 'asc' } });
  }

  createProduct(ctx: AuthorizedWorkspaceRequest, supplierId: string, input: z.infer<typeof productSchema>) {
    return allergenTransaction(async (tx) => {
      const workspaceId = ctx.workspace.id;
      await requireSupplier(tx, workspaceId, supplierId, true);
      const product = await tx.supplierProduct.create({ data: { workspaceId, supplierId, ...input } });
      await auditAllergen(tx, ctx, 'SupplierProduct', product.id, 'allergen.supplier_product.created', 1, { supplierId, ...input });
      return product;
    });
  }

  patchProduct(
    ctx: AuthorizedWorkspaceRequest, supplierId: string, id: string, { archived, ...input }: z.infer<typeof productPatchSchema>,
  ) {
    return allergenTransaction(async (tx) => {
      const workspaceId = ctx.workspace.id;
      const where = { id, workspaceId, supplierId };
      const previous = await tx.supplierProduct.findUnique({ where });
      if (!previous) throw new NotFoundException('Supplier product was not found');
      const archivedAt = archived === undefined ? undefined : archived ? previous.archivedAt ?? new Date() : null;
      const product = await tx.supplierProduct.update({ where, data: { ...input, archivedAt } });
      await auditAllergen(tx, ctx, 'SupplierProduct', id, 'allergen.supplier_product.updated', 1, {
        supplierId, supplierRef: product.supplierRef, name: product.name, archivedAt: product.archivedAt?.toISOString() ?? null,
      });
      return product;
    });
  }
}
