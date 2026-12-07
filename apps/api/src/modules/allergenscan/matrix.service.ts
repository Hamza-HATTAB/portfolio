import { BadRequestException, Injectable } from '@nestjs/common';
import { EU_ALLERGEN_CATEGORIES, type EuAllergen } from '@portfolio/contracts';
import type { z } from 'zod';
import { prisma } from '../../lib/prisma';
import type { matrixExportSchema, matrixQuerySchema } from './allergenscan.schemas';

export interface MatrixCell {
  category: EuAllergen;
  contains: boolean;
  mayContain: boolean;
  unresolved: boolean;
  blankLabel: string | null;
  evidenceIds: string[];
  specificSubstances: string[];
}

export interface MatrixDishRow {
  dishId: string;
  dishName: string;
  dishCategory: string;
  dishRevisionId: string;
  dishRevisionNumber: number;
  status: string;
  recipeCompleteness: string;
  publishedAt: string | null;
  cells: MatrixCell[];
}

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

function formatCellCsv(cell: MatrixCell): string {
  const parts: string[] = [];
  if (cell.contains) parts.push('CONTIENT');
  if (cell.mayContain) parts.push('TRACES');
  if (cell.unresolved) parts.push('A_VERIFIER');
  if (parts.length === 0) return cell.blankLabel ?? 'Non renseigné';
  const substances = cell.specificSubstances.length > 0 ? ` (${cell.specificSubstances.join(', ')})` : '';
  return `${parts.join(' + ')}${substances}`;
}

@Injectable()
export class MatrixService {
  async getMatrix(
    workspaceId: string,
    establishmentId: string,
    query: z.infer<typeof matrixQuerySchema>,
  ) {
    const establishment = await prisma.establishment.findUnique({
      where: { id: establishmentId, workspaceId },
      select: { id: true, code: true, name: true, timeZone: true },
    });
    if (!establishment) throw new BadRequestException('Establishment was not found');

    const asOfDate = query.asOf ? new Date(query.asOf) : null;
    const pageSize = 50;

    const dishes = await prisma.menuDish.findMany({
      where: {
        workspaceId,
        establishmentId,
        archivedAt: null,
        category: query.category,
        id: query.cursor ? { gt: query.cursor } : undefined,
      },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take: pageSize + 1,
      include: {
        revisions: {
          where: {
            publishedAt: asOfDate ? { lte: asOfDate } : { not: null },
          },
          orderBy: [{ publishedAt: 'desc' }, { number: 'desc' }],
          take: 1,
          include: {
            ingredients: {
              include: {
                labelRevision: {
                  include: {
                    evidence: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    const pageDishes = dishes.slice(0, pageSize);
    const items: MatrixDishRow[] = [];

    for (const dish of pageDishes) {
      const rev = dish.revisions[0];
      if (!rev) continue;

      const cellMap = new Map<EuAllergen, {
        contains: boolean;
        mayContain: boolean;
        unresolved: boolean;
        evidenceIds: string[];
        substances: Set<string>;
      }>();
      for (const cat of EU_ALLERGEN_CATEGORIES) {
        cellMap.set(cat, { contains: false, mayContain: false, unresolved: false, evidenceIds: [], substances: new Set() });
      }

      for (const link of rev.ingredients) {
        for (const ev of link.labelRevision.evidence) {
          const cell = cellMap.get(ev.category as EuAllergen);
          if (!cell) continue;
          if (ev.decision === 'DISMISSED') continue;

          cell.evidenceIds.push(ev.id);
          cell.substances.add(ev.substanceFr);

          if (ev.decision === 'PENDING' || ev.decision === 'UNRESOLVED') {
            cell.unresolved = true;
          } else if (ev.decision === 'CONFIRMED') {
            if (ev.section === 'PRECAUTIONARY') {
              cell.mayContain = true;
            } else {
              cell.contains = true;
            }
          }
        }
      }

      const cells: MatrixCell[] = EU_ALLERGEN_CATEGORIES.map((category) => {
        const entry = cellMap.get(category)!;
        const isBlank = !entry.contains && !entry.mayContain && !entry.unresolved;
        return {
          category,
          contains: entry.contains,
          mayContain: entry.mayContain,
          unresolved: entry.unresolved,
          blankLabel: isBlank && rev.recipeCompleteness === 'COMPLETE' ? 'Aucune déclaration relevée' : null,
          evidenceIds: entry.evidenceIds,
          specificSubstances: [...entry.substances],
        };
      });

      items.push({
        dishId: dish.id,
        dishName: dish.name,
        dishCategory: dish.category,
        dishRevisionId: rev.id,
        dishRevisionNumber: rev.number,
        status: rev.status,
        recipeCompleteness: rev.recipeCompleteness,
        publishedAt: rev.publishedAt?.toISOString() ?? null,
        cells,
      });
    }

    return {
      establishment,
      asOf: (asOfDate ?? new Date()).toISOString(),
      categories: [...EU_ALLERGEN_CATEGORIES],
      items,
      nextCursor: dishes.length > pageSize ? pageDishes[pageDishes.length - 1].id : null,
    };
  }

  async exportMatrixCsv(
    workspaceId: string,
    establishmentId: string,
    query: z.infer<typeof matrixExportSchema>,
  ): Promise<string> {
    const rows: MatrixDishRow[] = [];
    let cursor: string | undefined;
    let headerMeta: { establishmentCode: string; asOf: string } | null = null;

    do {
      const page = await this.getMatrix(workspaceId, establishmentId, { ...query, cursor });
      headerMeta = { establishmentCode: page.establishment.code, asOf: page.asOf };
      rows.push(...page.items);
      cursor = page.nextCursor ?? undefined;
    } while (cursor);

    const headers = [
      'Establishment',
      'Dish',
      'Category',
      'DishRevision',
      'PublishedAt',
      'SnapshotAsOf',
      'RecipeCompleteness',
      'ReviewStatus',
      ...EU_ALLERGEN_CATEGORIES,
    ];
    const lines = [headers.map(escapeCsvCell).join(',')];

    for (const row of rows) {
      const base = [
        headerMeta?.establishmentCode ?? establishmentId,
        row.dishName,
        row.dishCategory,
        String(row.dishRevisionNumber),
        row.publishedAt ?? '',
        headerMeta?.asOf ?? '',
        row.recipeCompleteness,
        row.status,
      ];
      const allergenCells = row.cells.map(formatCellCsv);
      lines.push([...base, ...allergenCells].map(escapeCsvCell).join(','));
    }

    return `${lines.join('\r\n')}\r\n`;
  }
}
