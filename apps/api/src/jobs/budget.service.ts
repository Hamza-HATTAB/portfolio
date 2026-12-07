import { ConflictException, HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma, ProviderAttempt } from '../generated/prisma/client';

interface Reservation {
  workspaceId: string;
  period: string;
  operationId: string;
  step: string;
  ordinal: number;
  provider: string;
  model: string;
  reservedMicroEur: bigint;
  priceVersion?: string;
}

interface Settlement {
  actualMicroEur: bigint;
  providerRequestId?: string;
  usage?: Prisma.InputJsonValue;
}

const maxAmount = (1n << 63n) - 1n;

function budgetExhausted() {
  return new HttpException({
    code: 'BUDGET_EXHAUSTED',
    message: 'The workspace has insufficient spend budget for this operation',
  }, HttpStatus.TOO_MANY_REQUESTS);
}

@Injectable()
export class BudgetService {
  async reserveBudget(tx: Prisma.TransactionClient, { period, ...attempt }: Reservation) {
    const { workspaceId, reservedMicroEur: amount } = attempt;
    if (amount <= 0n || amount > maxAmount) throw new RangeError('Invalid reservation amount');

    const [bucket] = await tx.$queryRaw<{ id: string }[]>`
      UPDATE "SpendBucket" SET "reservedMicroEur" = "reservedMicroEur" + ${amount}
      WHERE "workspaceId" = ${workspaceId} AND "period" = ${period} AND "currency" = 'EUR'
        AND "reservedMicroEur"::numeric + "settledMicroEur" + ${amount} <= "capMicroEur"
      RETURNING "id"
    `;
    if (!bucket) throw budgetExhausted();

    return tx.providerAttempt.create({ data: { ...attempt, spendBucketId: bucket.id } });
  }

  async settleBudget(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    attemptId: string,
    settlement: Settlement,
  ) {
    const { actualMicroEur: amount } = settlement;
    if (amount < 0n || amount > maxAmount) throw new RangeError('Invalid settlement amount');

    const attempt = await this.lockAttempt(tx, workspaceId, attemptId);
    if (attempt.status === 'SETTLED') {
      if (attempt.actualMicroEur === amount) return attempt;
      throw new ConflictException('The provider attempt has already been settled');
    }

    // Use the original bucket even when settlement crosses a period boundary.
    const updated = await tx.$executeRaw`
      UPDATE "SpendBucket"
      SET "reservedMicroEur" = "reservedMicroEur" - ${attempt.reservedMicroEur},
          "settledMicroEur" = "settledMicroEur" + ${amount}
      WHERE "workspaceId" = ${workspaceId} AND "id" = ${attempt.spendBucketId}
        AND "reservedMicroEur" >= ${attempt.reservedMicroEur}
        AND "reservedMicroEur"::numeric - ${attempt.reservedMicroEur}
          + "settledMicroEur" + ${amount} <= "capMicroEur"
    `;
    if (!updated) throw budgetExhausted();

    return tx.providerAttempt.update({
      where: { id: attemptId },
      data: { ...settlement, status: 'SETTLED' },
    });
  }

  async markUnknownAttempt(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    attemptId: string,
    providerRequestId?: string,
  ) {
    const attempt = await this.lockAttempt(tx, workspaceId, attemptId);
    if (attempt.status !== 'RESERVED') return attempt;
    return tx.providerAttempt.update({
      where: { id: attemptId },
      data: { status: 'UNKNOWN', providerRequestId },
    });
  }

  private async lockAttempt(tx: Prisma.TransactionClient, workspaceId: string, attemptId: string) {
    const [attempt] = await tx.$queryRaw<ProviderAttempt[]>`
      SELECT * FROM "ProviderAttempt"
      WHERE "workspaceId" = ${workspaceId} AND "id" = ${attemptId} FOR UPDATE
    `;
    if (!attempt) throw new NotFoundException('Provider attempt was not found');
    return attempt;
  }
}
