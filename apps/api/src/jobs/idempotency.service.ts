import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Prisma } from '../generated/prisma/client';
import { prisma } from '../lib/prisma';

interface IdempotencyInput {
  workspaceId: string;
  principalId: string;
  operation: string;
  key: string;
  requestHash: string;
}

export interface StoredResponse {
  statusCode: number;
  response: Prisma.InputJsonValue;
}

export function requireIdempotencyKey(key: string | undefined) {
  if (!key || !/^[!-~]{1,128}$/.test(key) || key.includes(',')) {
    throw new BadRequestException('A valid Idempotency-Key header is required');
  }
  return key;
}

export function hashJson(value: Prisma.InputJsonValue) {
  const canonical = JSON.stringify(value, (_key, entry: unknown) => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return entry;
    return Object.fromEntries(Object.entries(entry).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
  });
  return createHash('sha256').update(canonical).digest('hex');
}

@Injectable()
export class IdempotencyService {
  async executeIdempotent(
    { requestHash, ...scope }: IdempotencyInput,
    execute: (tx: Prisma.TransactionClient) => Promise<StoredResponse>,
  ) {
    const lockKey = JSON.stringify([scope.workspaceId, scope.principalId, scope.operation, scope.key]);

    return prisma.$transaction(async (tx) => {
      // This also serializes the first request, when there is no record to lock.
      await tx.$queryRaw`
        SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))
      `;
      const where = { workspaceId_principalId_operation_key: scope };
      const record = await tx.idempotencyRecord.findUnique({ where });
      const now = Date.now();
      if (record && record.expiresAt.getTime() > now) {
        if (record.requestHash !== requestHash) {
          throw new ConflictException({
            code: 'IDEMPOTENCY_KEY_REUSED',
            message: 'The Idempotency-Key was already used with a different request',
          });
        }
        return { statusCode: record.statusCode, response: record.response };
      }

      const result = await execute(tx);
      const data = { ...scope, requestHash, ...result, expiresAt: new Date(now + 86_400_000) };
      if (record) {
        await tx.idempotencyRecord.update({ where, data: { ...data, createdAt: new Date(now) } });
      } else {
        await tx.idempotencyRecord.create({ data });
      }
      return result;
    }, { isolationLevel: 'ReadCommitted' });
  }
}
