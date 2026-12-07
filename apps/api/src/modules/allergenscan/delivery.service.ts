import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import type { AuthorizedWorkspaceRequest } from '../../auth/decorators';
import { allergenTransaction, auditAllergen, requireEstablishment } from './allergenscan.persistence';
import type { deliverySchema } from './allergenscan.schemas';
import { requireSupplier } from './supplier.service';

@Injectable()
export class DeliveryService {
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
