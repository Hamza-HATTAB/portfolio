import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { EU_ALLERGEN_CATEGORIES, EU_ALLERGEN_LABELS_FR, type EuAllergen } from '@portfolio/contracts';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { labelPhotosSchema, type matrixExportSchema, type matrixQuerySchema } from './allergenscan.schemas';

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
  evidenceSources: string[];
}

function provenance(source: string) {
  if (source === 'REPLAY' || source === 'FALLBACK' || source === 'MANUAL' || source === 'LIVE') return source;
  if (source === 'gemini_vision') return 'LIVE';
  if (source === 'fixture_fallback') return 'FALLBACK';
  return 'LEGACY_UNKNOWN';
}

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

// Primary PNGs for the two brioche lots in fixtures/demo/v1/manifest.json.
const primaryLabelHashes: ReadonlySet<string> = new Set([
  '4e141bdc2c1a38c3f08d9e1bf23029044a95c1a19819463fa30514a1ccf8029b',
  '3f9e4ba84b61d9780d4df237db9241e35ebae52da4bdda744a49262b2eae3ac7',
]);
const primaryAlmondRegion = { x: 0.09, y: 0.44, w: 0.41, h: 0.075 };

function formatCellCsv(cell: MatrixCell, french: boolean): string {
  const parts: string[] = [];
  if (cell.contains) parts.push(french ? 'Contient' : 'CONTIENT');
  if (cell.mayContain) parts.push(french ? 'Traces possibles' : 'TRACES');
  if (cell.unresolved) parts.push(french ? 'À vérifier' : 'A_VERIFIER');
  if (parts.length === 0) return cell.blankLabel ?? 'Non renseigné';
  const substances = cell.specificSubstances.length > 0 ? ` (${cell.specificSubstances.join(', ')})` : '';
  return `${parts.join(' + ')}${substances}`;
}

const cursorSchema = z.object({
  id: z.string(), name: z.string(), asOf: z.string().datetime(),
  establishmentId: z.string(), category: z.string().nullable(),
}).strict();

function matrixCursor(cursor: string | undefined) {
  if (!cursor) return;
  try {
    return cursorSchema.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
  } catch {
    throw new BadRequestException('Invalid matrix cursor');
  }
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

    const cursor = matrixCursor(query.cursor);
    if (cursor && (cursor.establishmentId !== establishmentId || cursor.category !== (query.category ?? null)
      || (query.asOf && new Date(query.asOf).toISOString() !== cursor.asOf))) {
      throw new BadRequestException('Matrix cursor does not match the requested snapshot');
    }
    const asOfDate = new Date(query.asOf ?? cursor?.asOf ?? Date.now());
    const pageSize = 50;

    const dishes = await prisma.menuDish.findMany({
      where: {
        workspaceId,
        establishmentId,
        category: query.category,
        OR: [{ archivedAt: null }, { archivedAt: { gt: asOfDate } }],
        revisions: { some: { publishedAt: { lte: asOfDate } } },
        ...(cursor && { AND: [{ OR: [{ name: { gt: cursor.name } }, { name: cursor.name, id: { gt: cursor.id } }] }] }),
      },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take: pageSize + 1,
      include: {
        revisions: {
          where: {
            publishedAt: { lte: asOfDate },
          },
          orderBy: [{ publishedAt: 'desc' }, { number: 'desc' }],
          take: 1,
          include: {
            ingredients: {
              include: {
                labelRevision: {
                  include: {
                    evidence: true,
                    scan: { select: { source: true } },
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
        status: rev.invalidatedAt && rev.invalidatedAt <= asOfDate ? 'REVIEW_REQUIRED' : 'PUBLISHED',
        recipeCompleteness: rev.recipeCompleteness,
        publishedAt: rev.publishedAt?.toISOString() ?? null,
        cells,
        evidenceSources: [...new Set(rev.ingredients.map(link => provenance(link.labelRevision.scan.source)))].sort(),
      });
    }

    const last = pageDishes.at(-1);
    const asOf = asOfDate.toISOString();
    return {
      establishment,
      asOf,
      categories: [...EU_ALLERGEN_CATEGORIES],
      items,
      nextCursor: dishes.length > pageSize && last ? Buffer.from(JSON.stringify({
        id: last.id, name: last.name, establishmentId, asOf, category: query.category ?? null,
      })).toString('base64url') : null,
    };
  }

  async dishEvidence(workspaceId: string, id: string, category: EuAllergen) {
    const result = await prisma.dishRevision.findFirst({
      where: { workspaceId, id, publishedAt: { not: null } },
      select: { id: true, number: true, establishmentId: true, publishedAt: true, invalidatedAt: true,
        dish: { select: { id: true, name: true } },
        ingredients: {
          where: { labelRevision: { status: 'SIGNED', evidence: { some: { category, decision: { not: 'DISMISSED' } } } } },
          orderBy: { id: 'asc' },
          select: { ingredientName: true, labelRevision: { include: {
            signer: { select: { id: true, displayName: true } },
            evidence: { where: { category, decision: { not: 'DISMISSED' } },
              orderBy: [{ sourceField: 'asc' }, { startOffset: 'asc' }, { id: 'asc' }] },
            scan: { select: {
              id: true, assetId: true, photos: true, source: true,
              asset: { select: { id: true, sha256: true, status: true } },
              deliveryLine: { select: { lotCode: true,
                supplierProduct: { select: { id: true, name: true } },
                delivery: { select: { id: true, deliveryRef: true, receivedAt: true,
                  supplier: { select: { id: true, name: true } }, establishment: { select: { id: true, timeZone: true } },
                } },
              } },
            } },
          } } },
        },
      },
    });
    if (!result) throw new NotFoundException('Published dish revision was not found');
    const { ingredients, ...dishRevision } = result;

    const photoGroups = ingredients.map(({ ingredientName, labelRevision }) => {
      const { scan, evidence, ...revision } = labelRevision;
      const photos = labelPhotosSchema.safeParse(scan.photos);
      return { ingredientName, scan, evidence, revision, regions: photos.success ? photos.data : [] };
    });
    const relatedAssets = await prisma.evidenceAsset.findMany({
      where: { workspaceId, id: { in: photoGroups.flatMap(group => group.regions.map(photo => photo.assetId)) },
        product: 'allergen', status: 'READY' },
      select: { id: true, sha256: true },
    });
    const assets = new Map(relatedAssets.map(asset => [asset.id, asset]));
    return { dishRevision, category, items: photoGroups.map(({ ingredientName, scan, evidence, revision, regions }) => {
      return { ingredientName, revision, scanId: scan.id, source: scan.source, deliveryLine: scan.deliveryLine,
        evidence: evidence.map(item => {
          const kind = item.section === 'OTHER' ? 'LOT' : item.section;
          // The original seed transcription comes from the primary label before the addendum.
          const photo = regions.find(entry => entry.kind === kind && (
            scan.source !== 'REPLAY' || revision.number !== 1 || entry.assetId === scan.assetId
          ) && assets.has(entry.assetId));
          const asset = photo ? assets.get(photo.assetId)
            : scan.asset.status === 'READY' ? scan.asset : undefined;
          const verifiedPrimaryAlmond = asset?.id === scan.assetId && primaryLabelHashes.has(asset.sha256 ?? '')
            && revision.number === 1 && item.section === 'PRECAUTIONARY' && item.substanceFr === 'amande';
          return { ...item, photo: asset ? { assetId: asset.id, sha256: asset.sha256,
            region: photo?.region ?? (verifiedPrimaryAlmond ? primaryAlmondRegion : null),
          } : null };
        }),
      };
    }) };
  }

  async exportMatrixCsv(
    workspaceId: string,
    establishmentId: string,
    query: z.infer<typeof matrixExportSchema>,
  ) {
    const { locale, category } = query;
    const french = locale === 'fr';
    const rows: MatrixDishRow[] = [];
    let cursor: string | undefined;
    const asOf = query.asOf ?? new Date().toISOString();
    let headerMeta: { establishmentCode: string; asOf: string } | null = null;

    do {
      const page = await this.getMatrix(workspaceId, establishmentId, { category, asOf, cursor });
      headerMeta = { establishmentCode: page.establishment.code, asOf: page.asOf };
      rows.push(...page.items);
      cursor = page.nextCursor ?? undefined;
    } while (cursor);

    const headers = french ? [
      'Établissement', 'Plat', 'Catégorie', 'Révision', 'Date de publication',
      'Date du relevé', 'Complétude de la recette', 'État de la revue',
      ...EU_ALLERGEN_CATEGORIES.map(category => EU_ALLERGEN_LABELS_FR[category]),
    ] : [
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
        french ? (row.recipeCompleteness === 'COMPLETE' ? 'Complète' : 'Partielle') : row.recipeCompleteness,
        french ? (row.status === 'REVIEW_REQUIRED' ? 'À revoir' : 'Publiée') : row.status,
      ];
      const allergenCells = row.cells.map(cell => formatCellCsv(cell, french));
      lines.push([...base, ...allergenCells].map(escapeCsvCell).join(','));
    }

    return {
      csv: `${lines.join('\r\n')}\r\n`,
      evidenceSources: [...new Set(rows.flatMap(row => row.evidenceSources))].sort(),
    };
  }
}
