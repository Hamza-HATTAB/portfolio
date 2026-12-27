import type { Prisma } from '../../generated/prisma/client';
import {
  BadRequestException, ConflictException, ForbiddenException, Injectable,
  NotFoundException, PreconditionFailedException,
} from '@nestjs/common';
import type { z } from 'zod';
import type { AuthorizedWorkspaceRequest } from '../../auth/decorators';
import { allergenTransaction, auditAllergen, requireEstablishment } from './allergenscan.persistence';
import type { dishRevisionSchema, dishSchema } from './allergenscan.schemas';
import { parseIfMatchVersion } from './label-review.service';

@Injectable()
export class DishRevisionService {
  createDish(ctx: AuthorizedWorkspaceRequest, establishmentId: string, input: z.infer<typeof dishSchema>) {
    return allergenTransaction(async (tx) => {
      const workspaceId = ctx.workspace.id;
      await requireEstablishment(tx, workspaceId, establishmentId, true);
      const dish = await tx.menuDish.create({
        data: { workspaceId, establishmentId, name: input.name, category: input.category },
      });
      await auditAllergen(tx, ctx, 'MenuDish', dish.id, 'allergen.dish.created', 1, input);
      return dish;
    });
  }

  createRevision(ctx: AuthorizedWorkspaceRequest, dishId: string, input: z.infer<typeof dishRevisionSchema>) {
    return allergenTransaction(async (tx) => {
      const workspaceId = ctx.workspace.id;
      const dish = await tx.menuDish.findUnique({ where: { id: dishId, workspaceId } });
      if (!dish) throw new NotFoundException('Menu dish was not found');
      if (dish.archivedAt) throw new ConflictException('Menu dish is archived');

      const labelIds = input.ingredients.map((i) => i.labelRevisionId);
      const labels = await tx.labelRevision.findMany({
        where: { id: { in: labelIds }, workspaceId },
        include: {
          scan: { select: { id: true } },
          successors: { select: { id: true, status: true } },
        },
      });
      if (labels.length !== labelIds.length) {
        throw new BadRequestException('One or more labelRevisionId references do not exist in this workspace');
      }

      for (const label of labels) {
        if (label.establishmentId !== dish.establishmentId) {
          throw new BadRequestException(`Label revision ${label.id} belongs to a different establishment`);
        }
        if (label.status !== 'SIGNED') {
          throw new BadRequestException(`Label revision ${label.id} is not signed`);
        }
        if (label.successors.length > 0) {
          throw new ConflictException(`Label revision ${label.id} has been superseded by a newer revision`);
        }
      }

      const latest = await tx.dishRevision.findFirst({
        where: { workspaceId, dishId },
        orderBy: { number: 'desc' },
        select: { number: true },
      });
      const nextNumber = (latest?.number ?? 0) + 1;

      const revision = await tx.dishRevision.create({
        data: {
          workspaceId,
          establishmentId: dish.establishmentId,
          dishId,
          number: nextNumber,
          recipeCompleteness: input.recipeCompleteness,
          ingredients: {
            createMany: {
              data: input.ingredients.map((item) => ({
                labelRevisionId: item.labelRevisionId,
                ingredientName: item.name,
              })),
            },
          },
        },
        include: { ingredients: true },
      });

      await auditAllergen(tx, ctx, 'DishRevision', revision.id, 'allergen.dish_revision.created', revision.version, {
        dishId, number: revision.number, recipeCompleteness: input.recipeCompleteness, labelIds,
      });
      return revision;
    });
  }

  publishRevision(ctx: AuthorizedWorkspaceRequest, dishRevisionId: string, ifMatchHeader: string | undefined) {
    if (ctx.principal.type !== 'USER') {
      throw new ForbiddenException('Dish publication requires an authenticated human user');
    }
    const expectedVersion = parseIfMatchVersion(ifMatchHeader);

    return allergenTransaction(tx => this.publishRevisionInTransaction(tx, ctx, dishRevisionId, expectedVersion, new Date()));
  }

  async publishRevisionInTransaction(tx: Prisma.TransactionClient, ctx: AuthorizedWorkspaceRequest, dishRevisionId: string, expectedVersion: number, publishedAt: Date) {
    const workspaceId = ctx.workspace.id;
    const revision = await tx.dishRevision.findUnique({
      where: { id: dishRevisionId, workspaceId },
      include: {
        ingredients: {
          include: {
            labelRevision: {
              include: { successors: { select: { id: true } } },
            },
          },
        },
      },
    });
    if (!revision) throw new NotFoundException('Dish revision was not found');
    if (revision.status === 'PUBLISHED') throw new ConflictException('Published dish revisions are immutable');
    if (revision.status !== 'DRAFT') throw new ConflictException(`Cannot publish dish revision in status ${revision.status}`);
    if (revision.recipeCompleteness !== 'COMPLETE') {
      throw new ConflictException('Cannot publish a dish revision with PARTIAL recipe completeness');
    }
    if (revision.version !== expectedVersion) {
      throw new PreconditionFailedException(`ETag mismatch: expected version ${revision.version}`);
    }

    for (const link of revision.ingredients) {
      if (link.labelRevision.status !== 'SIGNED' || link.labelRevision.successors.length > 0) {
        throw new ConflictException(`Source label revision ${link.labelRevisionId} is no longer active and signed`);
      }
    }

    const updated = await tx.dishRevision.updateMany({
      where: { id: dishRevisionId, workspaceId, status: 'DRAFT', version: expectedVersion },
      data: {
        status: 'PUBLISHED',
        reviewedById: ctx.principal.id,
        publishedAt,
        version: expectedVersion + 1,
      },
    });
    if (updated.count !== 1) {
      throw new PreconditionFailedException('Dish revision was modified concurrently');
    }

    await auditAllergen(tx, ctx, 'DishRevision', dishRevisionId, 'allergen.dish_revision.published', expectedVersion + 1, {
      dishId: revision.dishId, number: revision.number, publishedAt: publishedAt.toISOString(),
    }, undefined, publishedAt);

    return tx.dishRevision.findUniqueOrThrow({
      where: { id: dishRevisionId },
      include: { ingredients: true },
    });
  }
}
