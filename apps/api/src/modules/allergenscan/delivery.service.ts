import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import type { AuthorizedWorkspaceRequest } from '../../auth/decorators';
import { prisma } from '../../lib/prisma';
import { allergenTransaction, auditAllergen, requireEstablishment } from './allergenscan.persistence';
import type { deliverySchema } from './allergenscan.schemas';
import { requireSupplier } from './supplier.service';

@Injectable()
export class DeliveryService {
  async list(workspaceId: string, cursor?: string, establishmentId?: string) {
    const pageSize = 30;
    const after = cursor ? await prisma.delivery.findFirst({
      where: { id: cursor, workspaceId, establishmentId }, select: { id: true, receivedAt: true },
    }) : null;
    if (cursor && !after) throw new BadRequestException('Invalid delivery cursor');
    const deliveries = await prisma.delivery.findMany({
      where: { workspaceId, establishmentId, OR: after ? [
        { receivedAt: { lt: after.receivedAt } }, { receivedAt: after.receivedAt, id: { lt: after.id } },
      ] : undefined },
      orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
      take: pageSize + 1,
      include: { supplier: true, establishment: true, lines: {
        orderBy: { id: 'asc' }, include: { supplierProduct: true, scans: {
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1,
          select: { id: true, extractionStatus: true },
        } },
      } },
    });
    const items = deliveries.slice(0, pageSize);
    return { items, nextCursor: deliveries.length > pageSize ? items.at(-1)!.id : null };
  }

  create(ctx: AuthorizedWorkspaceRequest, establishmentId: string, input: z.infer<typeof deliverySchema>) {
    return allergenTransaction(async (tx) => {
      const workspaceId = ctx.workspace.id;
      const { supplierId, deliveryRef, receivedAt, lines } = input;
      await requireEstablishment(tx, workspaceId, establishmentId, true);
      await requireSupplier(tx, workspaceId, supplierId, true);
      const productIds = [...new Set(lines.map(({ supplierProductId }) => supplierProductId))];
      const products = await tx.supplierProduct.findMany({ where: { id: { in: productIds }, workspaceId, supplierId } });
      if (products.length !== productIds.length) throw new BadRequestException('Every product must belong to the delivery supplier');
      if (products.some(({ archivedAt }) => archivedAt)) throw new ConflictException('A supplier product is archived');

      const delivery = await tx.delivery.create({
        data: {
          workspaceId, establishmentId, supplierId, deliveryRef, receivedAt: new Date(receivedAt), receivedById: ctx.principal.id,
          lines: { createMany: { data: lines } },
        },
        include: { lines: true },
      });
      await auditAllergen(tx, ctx, 'Delivery', delivery.id, 'allergen.delivery.received', 1, {
        establishmentId, supplierId, deliveryRef, receivedAt: delivery.receivedAt.toISOString(),
        lineIds: delivery.lines.map(({ id }) => id),
      });
      return delivery;
    });
  }
}
