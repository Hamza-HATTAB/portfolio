import { Injectable, NotFoundException } from '@nestjs/common';
import {
  CatalogSkuRecord,
  ObservedShelfTag,
  ShelfAuditConfirmInput,
  ShelfAuditExtractionSchema,
  UpsertCatalogSkuInput,
  VisionImageUploadInput,
  compareShelfBayDeterministically,
} from '@portfolio/contracts';
import { computeBase64Sha256, extractStructuredVision } from '../../lib/vision';
import { prisma } from '../../lib/prisma';
import { LEGACY_WORKSPACE_ID } from '../../lib/workspace';

const SEEDED_SKUS: Array<Omit<CatalogSkuRecord, 'id'>> = [
  {
    ean13: '3228857000123',
    productName: 'Huile d’Olive Vierge Extra Bio 75cl',
    packSizeLabel: '75cl',
    expectedPriceCents: 890,
    promoPriceCents: 750,
    promoCondition: 'Carte Fidélité -15%',
    minFacings: 3,
  },
  {
    ean13: '3017620422003',
    productName: 'Pâte à Tartiner Noisette 400g',
    packSizeLabel: '400g',
    expectedPriceCents: 349,
    promoPriceCents: null,
    promoCondition: null,
    minFacings: 4,
  },
  {
    ean13: '3560070123456',
    productName: 'Café Moulu Arabica Pur 250g',
    packSizeLabel: '250g',
    expectedPriceCents: 420,
    promoPriceCents: null,
    promoCondition: null,
    minFacings: 2,
  },
];

export const SYNTHETIC_BAY_FIXTURES: Record<
  'bay-price-error' | 'bay-clean',
  {
    bayCode: string;
    label: string;
    imageSha256: string;
    observed: ObservedShelfTag[];
  }
> = {
  'bay-price-error': {
    bayCode: 'RAYON-A04',
    label: 'Bay A04 — Épicerie (1 confirmed price error + 1 NOT_OBSERVED)',
    imageSha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    observed: [
      {
        detectedLabel: 'Pâte à Tartiner Noisette 400g',
        packSizeLabel: '400g',
        ean13: '3017620422003',
        shelfPriceCents: 399, // +50c price mismatch vs 349c catalog
        promoTagPresent: false,
        observationStatus: 'OBSERVED',
      },
      {
        detectedLabel: 'Huile d’Olive Vierge Extra Bio 75cl',
        packSizeLabel: '75cl',
        ean13: '3228857000123',
        shelfPriceCents: 750,
        promoTagPresent: true,
        observationStatus: 'OBSERVED',
      },
    ],
  },
  'bay-clean': {
    bayCode: 'RAYON-A04',
    label: 'Bay A04 — Épicerie (All SKUs verified)',
    imageSha256: '8f434346648f6b96df89dda901c5176b10a6d83961dd3c1ac88b59b2dc327aa4',
    observed: [
      {
        detectedLabel: 'Huile d’Olive Vierge Extra Bio 75cl',
        packSizeLabel: '75cl',
        ean13: '3228857000123',
        shelfPriceCents: 890,
        promoTagPresent: false,
        observationStatus: 'OBSERVED',
      },
      {
        detectedLabel: 'Pâte à Tartiner Noisette 400g',
        packSizeLabel: '400g',
        ean13: '3017620422003',
        shelfPriceCents: 349,
        promoTagPresent: false,
        observationStatus: 'OBSERVED',
      },
      {
        detectedLabel: 'Café Moulu Arabica Pur 250g',
        packSizeLabel: '250g',
        ean13: '3560070123456',
        shelfPriceCents: 420,
        promoTagPresent: false,
        observationStatus: 'OBSERVED',
      },
    ],
  },
};

@Injectable()
export class RayonPulseService {
  private catalogSeed?: Promise<void>;

  private ensureCatalog() {
    this.catalogSeed ??= this.seedCatalog().catch((error) => {
      this.catalogSeed = undefined;
      throw error;
    });
    return this.catalogSeed;
  }

  private async seedCatalog() {
    const count = await prisma.catalogSku.count({ where: { workspaceId: LEGACY_WORKSPACE_ID } });
    if (count === 0) {
      await prisma.catalogSku.createMany({
        skipDuplicates: true,
        data: SEEDED_SKUS.map((s) => ({
          workspaceId: LEGACY_WORKSPACE_ID,
          ean13: s.ean13,
          productName: s.productName,
          expectedPriceCents: s.expectedPriceCents,
          promoPriceCents: s.promoPriceCents,
          minFacings: s.minFacings,
        })),
      });
    }
  }

  async getCatalog() {
    await this.ensureCatalog();
    return prisma.catalogSku.findMany({
      where: { workspaceId: LEGACY_WORKSPACE_ID },
      orderBy: { productName: 'asc' },
    });
  }

  async upsertCatalogSku(input: UpsertCatalogSkuInput) {
    await this.ensureCatalog();
    return prisma.catalogSku.upsert({
      where: { workspaceId_ean13: { workspaceId: LEGACY_WORKSPACE_ID, ean13: input.ean13 } },
      update: {
        productName: input.productName,
        expectedPriceCents: input.expectedPriceCents,
        promoPriceCents: input.promoPriceCents,
        minFacings: input.minFacings,
      },
      create: {
        workspaceId: LEGACY_WORKSPACE_ID,
        ean13: input.ean13,
        productName: input.productName,
        expectedPriceCents: input.expectedPriceCents,
        promoPriceCents: input.promoPriceCents,
        minFacings: input.minFacings,
      },
    });
  }

  async exportAuditCsv(auditId: string): Promise<string> {
    const audit = await prisma.shelfAudit.findUnique({
      where: { id: auditId, workspaceId: LEGACY_WORKSPACE_ID },
      include: { tasks: true },
    });
    if (!audit) {
      throw new NotFoundException(`Audit ${auditId} not found`);
    }
    const header = 'bayCode,ean13,detectedLabel,issueType,shelfPriceCents,expectedPriceCents,confirmed';
    const rows = audit.tasks.map((t) =>
      [
        audit.bayCode,
        t.ean13 ?? '',
        `"${t.detectedLabel.replace(/"/g, '""')}"`,
        t.issueType,
        t.shelfPriceCents ?? '',
        t.expectedPriceCents ?? '',
        t.confirmed,
      ].join(','),
    );
    return [header, ...rows].join('\n');
  }

  getFixtures() {
    return Object.entries(SYNTHETIC_BAY_FIXTURES).map(([id, f]) => ({
      id,
      bayCode: f.bayCode,
      label: f.label,
      imageSha256: f.imageSha256,
    }));
  }

  async listAudits() {
    return prisma.shelfAudit.findMany({
      where: { workspaceId: LEGACY_WORKSPACE_ID },
      include: { tasks: true },
      orderBy: { createdAt: 'desc' },
      take: 10,
    });
  }

  async runFixtureAudit(fixtureId: 'bay-price-error' | 'bay-clean') {
    const fixture = SYNTHETIC_BAY_FIXTURES[fixtureId];
    if (!fixture) {
      throw new NotFoundException(`Unknown fixture ${fixtureId}`);
    }

    const dbSkus = await this.getCatalog();
    const catalog: CatalogSkuRecord[] = dbSkus.map((s) => {
      const meta = SEEDED_SKUS.find((seed) => seed.ean13 === s.ean13);
      return {
        id: s.id,
        ean13: s.ean13,
        productName: s.productName,
        packSizeLabel: meta?.packSizeLabel ?? '',
        expectedPriceCents: s.expectedPriceCents,
        promoPriceCents: s.promoPriceCents,
        promoCondition: meta?.promoCondition ?? null,
        minFacings: s.minFacings,
      };
    });

    const diff = compareShelfBayDeterministically(fixture.observed, catalog);

    const audit = await prisma.shelfAudit.create({
      data: {
        workspaceId: LEGACY_WORKSPACE_ID,
        bayCode: fixture.bayCode,
        imageSha256: fixture.imageSha256,
        reviewStatus: diff.reviewStatus,
        tasks: {
          create: diff.findings.map((f) => ({
            ean13: f.ean13,
            detectedLabel: f.detectedLabel,
            issueType: f.issueType,
            shelfPriceCents: f.shelfPriceCents,
            expectedPriceCents: f.expectedPriceCents,
            confirmed: !f.requiresReview,
          })),
        },
      },
      include: { tasks: true },
    });

    return {
      audit,
      findings: diff.findings,
      errorCount: diff.errorCount,
    };
  }

  async runUploadedBayAudit(input: VisionImageUploadInput) {
    // Fingerprint in memory and discard raw image bytes immediately
    const imageSha256 = computeBase64Sha256(input.imageBase64);
    const bayCode = input.bayCode ?? 'RAYON-A04';

    const extracted = await extractStructuredVision({
      imageBase64: input.imageBase64,
      mimeType: input.mimeType,
      prompt:
        'Extract up to 8 visible shelf items as JSON matching { bayCode, items: [{ detectedLabel, ean13, shelfPriceCents, observationStatus }] }.',
      schema: ShelfAuditExtractionSchema,
      fallback: () => ({
        bayCode,
        items: SYNTHETIC_BAY_FIXTURES['bay-price-error'].observed.map((o) => ({
          detectedLabel: o.detectedLabel,
          ean13: o.ean13,
          shelfPriceCents: o.shelfPriceCents,
          observationStatus: o.observationStatus,
        })),
      }),
    });

    const dbSkus = await this.getCatalog();
    const catalog: CatalogSkuRecord[] = dbSkus.map((s) => {
      const meta = SEEDED_SKUS.find((seed) => seed.ean13 === s.ean13);
      return {
        id: s.id,
        ean13: s.ean13,
        productName: s.productName,
        packSizeLabel: meta?.packSizeLabel ?? '',
        expectedPriceCents: s.expectedPriceCents,
        promoPriceCents: s.promoPriceCents,
        promoCondition: meta?.promoCondition ?? null,
        minFacings: s.minFacings,
      };
    });

    const observed: ObservedShelfTag[] = extracted.data.items.map((item) => ({
      detectedLabel: item.detectedLabel,
      packSizeLabel: null,
      ean13: item.ean13,
      shelfPriceCents: item.shelfPriceCents,
      promoTagPresent: false,
      observationStatus: item.observationStatus,
    }));

    const diff = compareShelfBayDeterministically(observed, catalog);
    const audit = await prisma.shelfAudit.create({
      data: {
        workspaceId: LEGACY_WORKSPACE_ID,
        bayCode: extracted.data.bayCode || bayCode,
        imageSha256,
        reviewStatus: diff.reviewStatus,
        tasks: {
          create: diff.findings.map((f) => ({
            ean13: f.ean13,
            detectedLabel: f.detectedLabel,
            issueType: f.issueType,
            shelfPriceCents: f.shelfPriceCents,
            expectedPriceCents: f.expectedPriceCents,
            confirmed: !f.requiresReview,
          })),
        },
      },
      include: { tasks: true },
    });

    return {
      audit,
      findings: diff.findings,
      errorCount: diff.errorCount,
      extractionSource: extracted.source,
    };
  }

  async confirmAudit(auditId: string, body: ShelfAuditConfirmInput) {
    const audit = await prisma.shelfAudit.findUnique({
      where: { id: auditId, workspaceId: LEGACY_WORKSPACE_ID },
      include: { tasks: true },
    });
    if (!audit) {
      throw new NotFoundException(`Audit ${auditId} not found`);
    }

    await prisma.restockTask.updateMany({
      where: {
        shelfAuditId: auditId,
        shelfAudit: { workspaceId: LEGACY_WORKSPACE_ID },
        id: { in: body.confirmedSkuIds },
      },
      data: { confirmed: true },
    });

    return prisma.shelfAudit.update({
      where: { id: auditId, workspaceId: LEGACY_WORKSPACE_ID },
      data: {
        reviewStatus: 'HUMAN_CONFIRMED',
        reviewerInitials: body.reviewerInitials,
      },
      include: { tasks: true },
    });
  }
}
