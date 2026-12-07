import { Injectable, NotFoundException } from '@nestjs/common';
import {
  AllergenConfirmInput,
  AllergenExtractionSchema,
  CreateMenuDishInput,
  VisionImageUploadInput,
  matchEuAllergensFr,
} from '@portfolio/contracts';
import { computeBase64Sha256, extractStructuredVision } from '../../lib/vision';
import { prisma } from '../../lib/prisma';
import { LEGACY_WORKSPACE_ID } from '../../lib/workspace';

export const SYNTHETIC_LABEL_FIXTURES = {
  'brioche-beurre': {
    id: 'brioche-beurre',
    label: 'Brioche Artisanale (Lait + Oeufs + Gluten + Traces Fruits à coque)',
    productName: 'Brioche Pur Beurre Tranchée 500g',
    imageSha256: '4b227777d4dd1fc61c6f884f48641d02b4d121d3fd328cb08b5531fcacdabf8a',
    ingredientsTextFr:
      'Farine de froment (blé), beurre concentré (lait) 22%, oeufs frais, sucre, levain, sel.',
    precautionaryTextFr: 'Peut contenir des traces de noisettes, amandes et soja.',
    dateType: 'DDM' as const,
    expiryIsoDate: '2026-12-18',
  },
  'sauce-cesar': {
    id: 'sauce-cesar',
    label: 'Sauce César Traiteur (Poisson + Oeufs + Moutarde + Sulfites)',
    productName: 'Sauce César Conditionnée 1L',
    imageSha256: 'e7f6c011776e8db7cd330b54174fd76f7d0216b612387a5ffcfb81e6f0919683',
    ingredientsTextFr:
      'Huile de colza, eau, jaune d’oeuf, fromage affiné (lait), anchois (poisson), moutarde de Dijon (sulfites E220).',
    precautionaryTextFr: null,
    dateType: 'DLC' as const,
    expiryIsoDate: '2026-12-05',
  },
  'etiquette-floue': {
    id: 'etiquette-floue',
    label: 'Étiquette Humide / Date Illisible (Revue opérateur requise)',
    productName: 'Préparation Boulangère Mixte (Lecture partielle)',
    imageSha256: '7902699be42c8a8e46fbbb4501726517e86b22c56a189f7625a6da49081b2451',
    ingredientsTextFr: 'Farine de blé, lactosérum en poudre, lécithine de soja.',
    precautionaryTextFr: 'Traces éventuelles de sésame [texte partiellement illisible].',
    dateType: 'UNKNOWN' as const,
    expiryIsoDate: null,
  },
} as const;

@Injectable()
export class AllergenScanService {
  getFixtures() {
    return Object.values(SYNTHETIC_LABEL_FIXTURES).map((f) => ({
      id: f.id,
      label: f.label,
      productName: f.productName,
      dateType: f.dateType,
      expiryIsoDate: f.expiryIsoDate,
    }));
  }

  async listScans() {
    return prisma.allergenScan.findMany({
      where: { workspaceId: LEGACY_WORKSPACE_ID },
      orderBy: { createdAt: 'desc' },
      take: 10,
    });
  }

  async runFixtureScan(fixtureId: keyof typeof SYNTHETIC_LABEL_FIXTURES) {
    const fixture = SYNTHETIC_LABEL_FIXTURES[fixtureId];
    if (!fixture) {
      throw new NotFoundException(`Unknown fixture ${fixtureId}`);
    }

    const matched = matchEuAllergensFr(
      fixture.ingredientsTextFr,
      fixture.precautionaryTextFr,
    );

    const uniqueAllergens = Array.from(
      new Set([
        ...matched.ingredientMatches.map((m) => m.allergen),
        ...matched.precautionaryMatches.map((m) => m.allergen),
      ]),
    );

    const scan = await prisma.allergenScan.create({
      data: {
        workspaceId: LEGACY_WORKSPACE_ID,
        productName: fixture.productName,
        imageSha256: fixture.imageSha256,
        ingredientsTextFr: fixture.ingredientsTextFr,
        precautionaryTextFr: fixture.precautionaryTextFr,
        matchedAllergens: uniqueAllergens,
        dateType: fixture.dateType,
        expiryIsoDate: fixture.expiryIsoDate,
        reviewStatus: matched.reviewStatus, // Always REVIEW_REQUIRED until operator sign-off
      },
    });

    return {
      scan,
      ingredientMatches: matched.ingredientMatches,
      precautionaryMatches: matched.precautionaryMatches,
    };
  }

  async runUploadedLabelScan(input: VisionImageUploadInput) {
    const imageSha256 = computeBase64Sha256(input.imageBase64);
    const fallbackFixture = SYNTHETIC_LABEL_FIXTURES['brioche-beurre'];

    const extracted = await extractStructuredVision({
      imageBase64: input.imageBase64,
      mimeType: input.mimeType,
      prompt:
        'Extract French food label fields as JSON: { productName, ingredientsTextFr, precautionaryTextFr, dateType ("DLC"|"DDM"|"UNKNOWN"), expiryIsoDate ("YYYY-MM-DD"|null) }.',
      schema: AllergenExtractionSchema,
      fallback: () => ({
        productName: fallbackFixture.productName,
        ingredientsTextFr: fallbackFixture.ingredientsTextFr,
        precautionaryTextFr: fallbackFixture.precautionaryTextFr,
        dateType: fallbackFixture.dateType,
        expiryIsoDate: fallbackFixture.expiryIsoDate,
      }),
    });

    const matched = matchEuAllergensFr(
      extracted.data.ingredientsTextFr,
      extracted.data.precautionaryTextFr,
    );

    const uniqueAllergens = Array.from(
      new Set([
        ...matched.ingredientMatches.map((m) => m.allergen),
        ...matched.precautionaryMatches.map((m) => m.allergen),
      ]),
    );

    const scan = await prisma.allergenScan.create({
      data: {
        workspaceId: LEGACY_WORKSPACE_ID,
        productName: extracted.data.productName,
        imageSha256,
        ingredientsTextFr: extracted.data.ingredientsTextFr,
        precautionaryTextFr: extracted.data.precautionaryTextFr,
        matchedAllergens: uniqueAllergens,
        dateType: extracted.data.dateType,
        expiryIsoDate: extracted.data.expiryIsoDate,
        reviewStatus: matched.reviewStatus,
      },
    });

    return {
      scan,
      ingredientMatches: matched.ingredientMatches,
      precautionaryMatches: matched.precautionaryMatches,
      extractionSource: extracted.source,
    };
  }

  async confirmScan(scanId: string, body: AllergenConfirmInput) {
    const existing = await prisma.allergenScan.findUnique({ where: { id: scanId, workspaceId: LEGACY_WORKSPACE_ID } });
    if (!existing) {
      throw new NotFoundException(`Scan ${scanId} not found`);
    }

    return prisma.allergenScan.update({
      where: { id: scanId, workspaceId: LEGACY_WORKSPACE_ID },
      data: {
        matchedAllergens: body.confirmedAllergens,
        dateType: body.confirmedDateType,
        expiryIsoDate: body.confirmedExpiryIsoDate,
        reviewStatus: 'HUMAN_CONFIRMED',
        reviewerInitials: body.reviewerInitials,
      },
    });
  }

  async listDishes() {
    return prisma.menuDish.findMany({
      where: { workspaceId: LEGACY_WORKSPACE_ID },
      orderBy: { createdAt: 'desc' },
      take: 25,
    });
  }

  async createMenuDish(input: CreateMenuDishInput) {
    const scans = await prisma.allergenScan.findMany({
      where: { workspaceId: LEGACY_WORKSPACE_ID, id: { in: input.linkedScanIds } },
    });
    if (scans.length !== new Set(input.linkedScanIds).size) {
      throw new NotFoundException('A linked ingredient scan was not found');
    }
    const aggregatedAllergens = Array.from(
      new Set(scans.flatMap((s) => s.matchedAllergens)),
    ).sort();

    return prisma.menuDish.create({
      data: {
        workspaceId: LEGACY_WORKSPACE_ID,
        dishName: input.dishName,
        categoryFr: input.categoryFr,
        linkedScanIds: input.linkedScanIds,
        aggregatedAllergens,
      },
    });
  }

  async exportMenuMatrixCsv(): Promise<string> {
    const dishes = await prisma.menuDish.findMany({
      where: { workspaceId: LEGACY_WORKSPACE_ID },
      orderBy: { dishName: 'asc' },
    });
    const header = 'dishName,categoryFr,aggregatedAllergens,linkedIngredientsCount';
    const rows = dishes.map((d) =>
      [
        `"${d.dishName.replace(/"/g, '""')}"`,
        `"${d.categoryFr.replace(/"/g, '""')}"`,
        `"${d.aggregatedAllergens.join(' | ')}"`,
        d.linkedScanIds.length,
      ].join(','),
    );
    return [header, ...rows].join('\n');
  }
}
