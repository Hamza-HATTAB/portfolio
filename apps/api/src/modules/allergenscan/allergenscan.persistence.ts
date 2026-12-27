import { ConflictException, NotFoundException } from '@nestjs/common';
import type { AuthorizedWorkspaceRequest } from '../../auth/decorators';
import { Prisma } from '../../generated/prisma/client';
import { prisma } from '../../lib/prisma';

export async function allergenTransaction<T>(execute: (tx: Prisma.TransactionClient) => Promise<T>, retryUniqueConflict = false): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await prisma.$transaction(execute, { isolationLevel: 'Serializable' });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError)) throw error;
      if (attempt < 3 && (error.code === 'P2034' || (retryUniqueConflict && error.code === 'P2002'))) continue;
      if (error.code === 'P2034') throw new ConflictException('Concurrent changes prevented the operation. Retry the request.');
      if (error.code === 'P2002') throw new ConflictException('A record with this reference already exists');
      throw error;
    }
  }
}

export async function requireEstablishment(tx: Prisma.TransactionClient, workspaceId: string, id: string, active = false) {
  const establishment = await tx.establishment.findUnique({ where: { id, workspaceId } });
  if (!establishment) throw new NotFoundException('Establishment was not found');
  if (active && establishment.archivedAt) throw new ConflictException('The establishment is archived');
  return establishment;
}

export function auditAllergen(
  tx: Prisma.TransactionClient, ctx: AuthorizedWorkspaceRequest, entityType: string, entityId: string,
  action: string, entityVersion: number, after: Prisma.InputJsonValue, before?: Prisma.InputJsonValue, occurredAt?: Date,
) {
  return tx.auditEvent.create({ data: {
    workspaceId: ctx.workspace.id, actorType: ctx.principal.type, actorId: ctx.principal.id, requestId: ctx.id,
    action, entityType, entityId, entityVersion, before, after, occurredAt,
  } });
}
