import type { Prisma } from '../../generated/prisma/client';
import { prisma } from '../../lib/prisma';

export const taskSelection = {
  id: true, shelfAuditId: true, findingId: true, kind: true, status: true, assigneeId: true,
  storeId: true, bayId: true, ean13: true, detectedLabel: true, expectedPriceCents: true,
  shelfPriceCents: true, createdAt: true, resolvedAt: true, resolution: true, version: true,
  store: { select: { code: true } }, bay: { select: { code: true } }, assignee: { select: { displayName: true } },
} satisfies Prisma.RestockTaskSelect;

export function listTasks(workspaceId: string) {
  return prisma.restockTask.findMany({
    where: { workspaceId, findingId: { not: null } },
    select: taskSelection,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
}

const columns = [
  'storeCode', 'bayCode', 'auditId', 'taskId', 'ean13', 'kind', 'status', 'assignee',
  'expectedCents', 'observedCents', 'createdAt', 'resolvedAt',
] as const;

export function exportRows(tasks: Awaited<ReturnType<typeof listTasks>>) {
  return tasks.map((task) => ({
    storeCode: task.store?.code ?? null,
    bayCode: task.bay?.code ?? null,
    auditId: task.shelfAuditId,
    taskId: task.id,
    ean13: task.ean13,
    kind: task.kind,
    status: task.status,
    assignee: task.assignee?.displayName ?? null,
    expectedCents: task.expectedPriceCents,
    observedCents: task.shelfPriceCents,
    createdAt: task.createdAt.toISOString(),
    resolvedAt: task.resolvedAt?.toISOString() ?? null,
  }));
}

function csvCell(value: string | number | null) {
  if (value === null) return '';
  if (typeof value === 'number') return String(value);
  const formula = /^[\t\r\n]|^[\s\p{Cc}\p{Cf}]*[=+@-]/u.test(value.normalize('NFKC'));
  return `"${formula ? "'" : ''}${value.replace(/"/g, '""')}"`;
}

export function taskCsv(rows: ReturnType<typeof exportRows>) {
  return [columns.join(','), ...rows.map((row) => columns.map((column) => csvCell(row[column])).join(','))].join('\r\n');
}
