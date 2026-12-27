import { ANNEX_II_RULESET_VERSION, parseLabelDateFr } from '@portfolio/contracts';
import type { AuthorizedWorkspaceRequest } from '../auth/decorators';
import type { Prisma } from '../generated/prisma/client';
import { DishRevisionService } from '../modules/allergenscan/dish-revision.service';
import { createLabelEvidence } from '../modules/allergenscan/label-evidence';
import { LabelReviewService } from '../modules/allergenscan/label-review.service';
import { demoWorkspace as workspaceId, fixtureId } from './demo-manifest';
import { labelFixture } from './label-replay.service';

export async function seedAllergenScan(tx: Prisma.TransactionClient, actorId: string) {
  const establishmentId = fixtureId('lyon-kitchen');
  const supplierId = fixtureId('ferme-des-monts');
  const supplierProductId = fixtureId('brioche-product');
  const scope = { workspaceId, establishmentId };
  const ctx = { id: fixtureId('seed'), workspace: { id: workspaceId, role: 'MANAGER' },
    principal: { type: 'USER', id: actorId } } as AuthorizedWorkspaceRequest;
  const labels = new LabelReviewService();
  const dishes = new DishRevisionService();
  const fixture = labelFixture();
  const at = (day: number) => new Date(Date.UTC(2026, 11, day, 9));

  await tx.establishment.createMany({ data: [{ id: establishmentId, workspaceId, code: 'DEMO-LYON',
    name: 'Cuisine des Canuts · Lyon', timeZone: 'Europe/Paris' }], skipDuplicates: true });
  await tx.supplier.createMany({ data: [
    { id: supplierId, code: 'DEMO-MONTS', name: 'Ferme des Monts' },
    { id: fixtureId('supplier-grains'), code: 'DEMO-GRAINS', name: 'Grains du Rhône' },
  ].map(supplier => ({ ...supplier, workspaceId })), skipDuplicates: true });
  await tx.supplierProduct.createMany({ data: [{
    id: supplierProductId, workspaceId, supplierId, supplierRef: 'BRIOCHE-01', name: 'Brioche au beurre',
  }], skipDuplicates: true });

  for (let index = 0; index < 2; index++) {
    const day = index + 1;
    const deliveryId = fixtureId(`delivery-${index}`);
    const deliveryLineId = fixtureId(`delivery-line-${index}`);
    const scanId = fixtureId(`label-scan-${index}`);
    if (await tx.allergenScan.findUnique({ where: { id: scanId, workspaceId } })) continue;
    const lotCode = `BR-26120${day}`;
    await tx.delivery.create({ data: {
      ...scope, id: deliveryId, supplierId, deliveryRef: `LYON-26120${day}`, receivedAt: at(day), receivedById: actorId,
    } });
    await tx.deliveryLine.create({ data: {
      ...scope, id: deliveryLineId, deliveryId, supplierId, supplierProductId, lotCode, quantity: 8, unit: 'pièce',
    } });
    const assetId = fixtureId(index ? 'label-second' : 'label');
    const photos = [
      { assetId, kind: 'INGREDIENT', orientation: 1, width: 1100, height: 660, region: { x: 0.09, y: 0.31, w: 0.83, h: 0.09 } },
      { assetId: fixtureId('precautionary'), kind: 'PRECAUTIONARY', orientation: 1, width: 1100, height: 400,
        region: { x: 0.09, y: 0.46, w: 0.82, h: 0.14 } },
    ];
    const { productName, dateWording, ...original } = fixture.original;
    const originalSections = { ...original, otherTextFr: `Lot ${lotCode} · Ferme des Monts` };
    const date = parseLabelDateFr(dateWording);
    await tx.allergenScan.create({ data: {
      ...scope, id: scanId, deliveryLineId, assetId, photos, source: 'REPLAY',
      extractionStatus: 'COMPLETE', createdAt: at(day), rulesetVersion: ANNEX_II_RULESET_VERSION, productName,
      rawSections: originalSections, ...date,
    } });

    async function makeRevision(number: number, sign: boolean, createdAt: Date) {
      const id = fixtureId(`label-${index}-r${number}`);
      const sections = number === 1 ? originalSections : { ...originalSections, precautionaryTextFr: fixture.correctedPrecautionary };
      await tx.labelRevision.create({ data: {
        ...scope, id, scanId, number, createdAt, correctedSections: sections, ...date,
        ...(number > 1 && { supersedesId: fixtureId(`label-${index}-r1`), reason: 'Mention complémentaire du fournisseur fictif' }),
      } });
      await createLabelEvidence(tx, workspaceId, id, sections, true);
      if (sign) {
        const evidence = await tx.allergenEvidence.findMany({ where: { workspaceId, revisionId: id }, orderBy: { id: 'asc' } });
        await labels.signRevisionInTransaction(tx, ctx, id, 1, {
          decisions: evidence.map(({ id: evidenceId }) => ({ evidenceId, decision: 'CONFIRMED' })),
          dateDecision: 'ACCEPTED',
        }, createdAt);
      }
      return id;
    }

    const labelRevisionId = await makeRevision(1, true, at(day));
    const menu = index === 0 ? ['Brioche au beurre', 'Pain perdu lyonnais'] : ['Brioche façon toast', 'Pudding brioché'];
    for (const [ordinal, name] of menu.entries()) {
      const dishId = fixtureId(`dish-${index}-${ordinal}`);
      const id = `${dishId}-r1`;
      await tx.menuDish.create({ data: { ...scope, id: dishId, name, category: 'Dessert', createdAt: at(3) } });
      await tx.dishRevision.create({ data: {
        ...scope, id, dishId, number: 1, recipeCompleteness: ordinal ? 'PARTIAL' : 'COMPLETE', createdAt: at(3),
        ingredients: { create: { id: `${id}-ingredient`, labelRevisionId, ingredientName: 'Brioche au beurre' } },
      } });
      if (ordinal === 0) await dishes.publishRevisionInTransaction(tx, ctx, id, 1, at(3));
    }

    await makeRevision(2, index === 0, at(5));
  }
}
