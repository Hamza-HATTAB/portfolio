import assert from 'node:assert/strict';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { EU_ALLERGEN_CATEGORIES, EU_ALLERGEN_LABELS_FR } from '@portfolio/contracts';

const issuer = 'urn:portfolio:allergen-test';
const secret = randomBytes(32).toString('hex');

function bearer(subject: string) {
  const header = Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url');
  const claims = Buffer.from(JSON.stringify({
    iss: issuer, aud: 'portfolio-api', sub: subject, exp: Math.floor(Date.now() / 1000) + 600,
  })).toString('base64url');
  const signed = `${header}.${claims}`;
  return `Bearer ${signed}.${createHmac('sha256', secret).update(signed).digest('base64url')}`;
}

test('AllergenScan FR custody, label revisions, matrix asOf, and affected dishes', { timeout: 60_000 }, async (t) => {
  const databaseUrl = process.env.ALLERGEN_TEST_DATABASE_URL;
  const redisUrl = process.env.ALLERGEN_TEST_REDIS_URL;
  assert.ok(databaseUrl, 'Set ALLERGEN_TEST_DATABASE_URL to a migrated test database');
  assert.ok(redisUrl, 'Set ALLERGEN_TEST_REDIS_URL to an isolated test Redis database');
  const directory = await mkdtemp(join(tmpdir(), 'allergen-test-'));
  Object.assign(process.env, {
    DATABASE_URL: databaseUrl,
    REDIS_URL: redisUrl,
    AUTH_JWT_ISSUER: issuer,
    AUTH_JWT_SECRET: secret,
    AUTH_JWT_AUDIENCE: 'portfolio-api',
    NODE_ENV: 'production',
    RUN_EMBEDDED_WORKER: 'false',
    EVIDENCE_STORAGE_DIR: directory,
  });

  const { createApiApp } = await import('../src/api-app');
  const { prisma, pgPool } = await import('../src/lib/prisma');

  const workspace = randomUUID();
  const foreign = randomUUID();
  const workspaceIds = [workspace, foreign];
  const ownerSubject = randomUUID();
  const foreignSubject = randomUUID();

  const app = await createApiApp();
  t.after(async () => {
    await app.close();
    await prisma.auditEvent.deleteMany({ where: { workspaceId: { in: workspaceIds } } });
    await prisma.dishRevision.deleteMany({ where: { workspaceId: { in: workspaceIds } } });
    await prisma.menuDish.deleteMany({ where: { workspaceId: { in: workspaceIds } } });
    await prisma.allergenScan.deleteMany({ where: { workspaceId: { in: workspaceIds } } });
    await prisma.deliveryLine.deleteMany({ where: { workspaceId: { in: workspaceIds } } });
    await prisma.delivery.deleteMany({ where: { workspaceId: { in: workspaceIds } } });
    await prisma.supplierProduct.deleteMany({ where: { workspaceId: { in: workspaceIds } } });
    await prisma.supplier.deleteMany({ where: { workspaceId: { in: workspaceIds } } });
    await prisma.establishment.deleteMany({ where: { workspaceId: { in: workspaceIds } } });
    await prisma.evidenceAsset.deleteMany({ where: { workspaceId: { in: workspaceIds } } });
    await prisma.apiKey.deleteMany({ where: { workspaceId: { in: workspaceIds } } });
    await prisma.membership.deleteMany({ where: { workspaceId: { in: workspaceIds } } });
    await prisma.workspace.deleteMany({ where: { id: { in: workspaceIds } } });
    await prisma.user.deleteMany({ where: { subject: { in: [ownerSubject, foreignSubject] } } });
    await prisma.$disconnect();
    await pgPool.end();
    await rm(directory, { recursive: true, force: true });
  });

  const owner = await prisma.user.create({ data: { issuer, subject: ownerSubject, displayName: 'Chef Propriétaire' } });
  const foreignUser = await prisma.user.create({ data: { issuer, subject: foreignSubject, displayName: 'Autre Cuisine' } });
  await prisma.workspace.createMany({
    data: [
      { id: workspace, name: 'Boulangerie Lyon' },
      { id: foreign, name: 'Boulangerie Lille' },
    ],
  });
  await prisma.membership.createMany({
    data: [
      { workspaceId: workspace, userId: owner.id, role: 'OWNER' },
      { workspaceId: foreign, userId: foreignUser.id, role: 'OWNER' },
    ],
  });
  const apiKeyPrefix = `ag${randomBytes(3).toString('hex')}`;
  const apiKeySecret = randomBytes(32).toString('base64url');
  const apiKeyPlain = `${apiKeyPrefix}.${apiKeySecret}`;
  await prisma.apiKey.create({
    data: {
      workspaceId: workspace,
      label: 'Scanner CI',
      prefix: apiKeyPrefix,
      keyHash: createHash('sha256').update(apiKeySecret).digest('hex'),
      scopes: ['allergen:read', 'allergen:write'],
    },
  });

  await app.listen(0, '127.0.0.1');
  const address = app.getHttpServer().address();
  const base = `http://127.0.0.1:${typeof address === 'string' ? 0 : address!.port}/v1/workspaces/${workspace}`;
  const foreignBase = `http://127.0.0.1:${typeof address === 'string' ? 0 : address!.port}/v1/workspaces/${foreign}`;

  async function req(url: string, init: RequestInit = {}, auth: string | null = bearer(ownerSubject), apiKey?: string) {
    const res = await fetch(url, {
      ...init,
      headers: {
        ...(auth ? { Authorization: auth } : {}),
        ...(apiKey ? { 'x-api-key': apiKey } : {}),
        ...(init.body && typeof init.body === 'string' ? { 'Content-Type': 'application/json' } : {}),
        ...init.headers,
      },
    });
    const text = await res.text();
    const isJson = res.headers.get('content-type')?.includes('application/json');
    return { status: res.status, headers: res.headers, body: text && isJson ? JSON.parse(text) : null, raw: text };
  }

  // 1. Setup establishments, supplier, product, two brioche lots
  const estA = await req(`${base}/allergen/establishments`, {
    method: 'POST', body: JSON.stringify({ code: 'LYON-1', name: 'Bistrot Bellecour', timeZone: 'Europe/Paris' }),
  });
  assert.equal(estA.status, 201);
  const estB = await req(`${base}/allergen/establishments`, {
    method: 'POST', body: JSON.stringify({ code: 'LYON-2', name: 'Annexe Part-Dieu', timeZone: 'Europe/Paris' }),
  });
  assert.equal(estB.status, 201);

  const sup = await req(`${base}/allergen/suppliers`, {
    method: 'POST', body: JSON.stringify({ code: 'MOULIN-FR', name: 'Moulin du Rhône' }),
  });
  assert.equal(sup.status, 201);

  const prod = await req(`${base}/allergen/suppliers/${sup.body.id}/products`, {
    method: 'POST', body: JSON.stringify({ supplierRef: 'BRIOCHE-500', name: 'Brioche pur beurre 500g' }),
  });
  assert.equal(prod.status, 201);

  const deliv1 = await req(`${base}/allergen/establishments/${estA.body.id}/deliveries`, {
    method: 'POST',
    body: JSON.stringify({
      supplierId: sup.body.id,
      deliveryRef: 'BL-2026-001',
      receivedAt: '2026-12-07T08:00:00.000Z',
      lines: [{ supplierProductId: prod.body.id, lotCode: 'LOT-BRIOCHE-A', quantity: '10', unit: 'pcs' }],
    }),
  });
  assert.equal(deliv1.status, 201);

  const deliv2 = await req(`${base}/allergen/establishments/${estA.body.id}/deliveries`, {
    method: 'POST',
    body: JSON.stringify({
      supplierId: sup.body.id,
      deliveryRef: 'BL-2026-002',
      receivedAt: '2026-12-07T09:00:00.000Z',
      lines: [{ supplierProductId: prod.body.id, lotCode: 'LOT-BRIOCHE-B', quantity: '10', unit: 'pcs' }],
    }),
  });
  assert.equal(deliv2.status, 201);

  // Create two distinct assets & scans directly for deterministic test speed
  const asset = await prisma.evidenceAsset.create({
    data: {
      workspaceId: workspace, product: 'allergen', mime: 'image/png',
      objectKey: `test/brioche-${randomUUID()}.png`, sha256: 'a'.repeat(64), byteLength: 128,
      width: 400, height: 300, status: 'READY', createdById: owner.id,
    },
  });
  const scanA = await prisma.allergenScan.create({
    data: {
      workspaceId: workspace, establishmentId: estA.body.id, deliveryLineId: deliv1.body.lines[0].id,
      assetId: asset.id, source: 'MANUAL', extractionStatus: 'COMPLETE',
      rawSections: { ingredientsTextFr: 'Farine de blé, lait entier.', precautionaryTextFr: 'Traces éventuelles de soja.' },
      dateWording: 'DDM 09/2027', dateKind: 'DDM', datePrecision: 'MONTH', dateValue: '2027-09',
      rulesetVersion: 'annex-ii-fr-2026-12',
    },
  });
  const scanB = await prisma.allergenScan.create({
    data: {
      workspaceId: workspace, establishmentId: estA.body.id, deliveryLineId: deliv2.body.lines[0].id,
      assetId: asset.id, source: 'MANUAL', extractionStatus: 'COMPLETE',
      rawSections: { ingredientsTextFr: 'Farine de blé, beurre.', precautionaryTextFr: null },
      dateWording: 'DDM 10/2027', dateKind: 'DDM', datePrecision: 'MONTH', dateValue: '2027-10',
      rulesetVersion: 'annex-ii-fr-2026-12',
    },
  });
  assert.notEqual(scanA.id, scanB.id);

  // Create revision 1 for scanA
  const rev1 = await req(`${base}/allergen/scans/${scanA.id}/revisions`, {
    method: 'POST',
    body: JSON.stringify({
      correctedSections: {
        ingredientsTextFr: 'Farine de blé, lait entier.',
        precautionaryTextFr: 'Traces éventuelles de soja.',
        otherTextFr: null,
      },
      dateWording: 'DDM 09/2027',
      reason: 'Transcription initiale vérifiée',
    }),
  });
  assert.equal(rev1.status, 201);
  const rev1Etag = rev1.headers.get('etag');
  assert.ok(rev1Etag);

  // API key cannot sign
  const apiKeySign = await req(`${base}/allergen/label-revisions/${rev1.body.id}/sign`, {
    method: 'POST',
    headers: { 'If-Match': rev1Etag },
    body: JSON.stringify({
      decisions: rev1.body.evidence.map((e: { id: string }) => ({ evidenceId: e.id, decision: 'CONFIRMED' })),
      dateDecision: 'ACCEPTED',
    }),
  }, null, apiKeyPlain);
  assert.equal(apiKeySign.status, 403);

  // Wrong If-Match -> 412
  const badMatch = await req(`${base}/allergen/label-revisions/${rev1.body.id}/sign`, {
    method: 'POST',
    headers: { 'If-Match': '"999"' },
    body: JSON.stringify({
      decisions: rev1.body.evidence.map((e: { id: string }) => ({ evidenceId: e.id, decision: 'CONFIRMED' })),
      dateDecision: 'ACCEPTED',
    }),
  });
  assert.equal(badMatch.status, 412);

  // Sign rev1 properly
  const signedRev1 = await req(`${base}/allergen/label-revisions/${rev1.body.id}/sign`, {
    method: 'POST',
    headers: { 'If-Match': rev1Etag },
    body: JSON.stringify({
      decisions: rev1.body.evidence.map((e: { id: string }) => ({ evidenceId: e.id, decision: 'CONFIRMED' })),
      dateDecision: 'ACCEPTED',
    }),
  });
  assert.equal(signedRev1.status, 200);
  assert.equal(signedRev1.body.status, 'SIGNED');

  // Verify two lots distinguishable in scan list
  const scansList = await req(`${base}/allergen/scans?establishmentId=${estA.body.id}`);
  assert.equal(scansList.status, 200);
  const lotCodes = scansList.body.items.map((s: { deliveryLine: { lotCode: string } }) => s.deliveryLine.lotCode);
  assert.ok(lotCodes.includes('LOT-BRIOCHE-A'));
  assert.ok(lotCodes.includes('LOT-BRIOCHE-B'));

  // Create dish in estA and test reference validation rejections
  const dish = await req(`${base}/allergen/establishments/${estA.body.id}/dishes`, {
    method: 'POST', body: JSON.stringify({ name: 'Brioche perdue', category: 'Dessert' }),
  });
  assert.equal(dish.status, 201);

  // Missing labelRevisionId
  const missingRef = await req(`${base}/allergen/dishes/${dish.body.id}/revisions`, {
    method: 'POST',
    body: JSON.stringify({ ingredients: [{ name: 'Brioche', labelRevisionId: randomUUID() }], recipeCompleteness: 'COMPLETE' }),
  });
  assert.equal(missingRef.status, 400);

  // Duplicated labelRevisionId
  const dupRef = await req(`${base}/allergen/dishes/${dish.body.id}/revisions`, {
    method: 'POST',
    body: JSON.stringify({
      ingredients: [
        { name: 'Brioche 1', labelRevisionId: rev1.body.id },
        { name: 'Brioche 2', labelRevisionId: rev1.body.id },
      ],
      recipeCompleteness: 'COMPLETE',
    }),
  });
  assert.equal(dupRef.status, 400);

  // Unsigned revision on scanB
  const unsignedRevB = await req(`${base}/allergen/scans/${scanB.id}/revisions`, {
    method: 'POST',
    body: JSON.stringify({
      correctedSections: { ingredientsTextFr: 'Farine de blé, beurre.' },
      reason: 'Draft only',
    }),
  });
  const unsignedRef = await req(`${base}/allergen/dishes/${dish.body.id}/revisions`, {
    method: 'POST',
    body: JSON.stringify({
      ingredients: [{ name: 'Brioche', labelRevisionId: unsignedRevB.body.id }],
      recipeCompleteness: 'COMPLETE',
    }),
  });
  assert.equal(unsignedRef.status, 400);

  // Foreign-establishment dish cannot reference estA labelRevision
  const dishB = await req(`${base}/allergen/establishments/${estB.body.id}/dishes`, {
    method: 'POST', body: JSON.stringify({ name: 'Tartine', category: 'Dessert' }),
  });
  const crossEstRef = await req(`${base}/allergen/dishes/${dishB.body.id}/revisions`, {
    method: 'POST',
    body: JSON.stringify({
      ingredients: [{ name: 'Brioche', labelRevisionId: rev1.body.id }],
      recipeCompleteness: 'COMPLETE',
    }),
  });
  assert.equal(crossEstRef.status, 400);

  // Valid dish revision + publish
  const dishRev1 = await req(`${base}/allergen/dishes/${dish.body.id}/revisions`, {
    method: 'POST',
    body: JSON.stringify({
      ingredients: [{ name: 'Brioche', labelRevisionId: rev1.body.id }],
      recipeCompleteness: 'COMPLETE',
    }),
  });
  assert.equal(dishRev1.status, 201);
  const pub1 = await req(`${base}/allergen/dish-revisions/${dishRev1.body.id}/publish`, {
    method: 'POST',
    headers: { 'If-Match': dishRev1.headers.get('etag')! },
  });
  assert.equal(pub1.status, 200);
  const snapshotBeforeAmendment = pub1.body.publishedAt;

  // Matrix differentiates MILK (contains) from SOYBEANS (mayContain) and labels blanks
  const matrix1 = await req(`${base}/allergen/establishments/${estA.body.id}/matrix`);
  assert.equal(matrix1.status, 200);
  assert.deepEqual(matrix1.body.categories, [...EU_ALLERGEN_CATEGORIES]);
  const cells = matrix1.body.items[0].cells;
  const milkCell = cells.find((c: { category: string }) => c.category === 'MILK');
  const soyCell = cells.find((c: { category: string }) => c.category === 'SOYBEANS');
  const fishCell = cells.find((c: { category: string }) => c.category === 'FISH');
  assert.equal(milkCell.contains, true);
  assert.equal(milkCell.mayContain, false);
  assert.equal(soyCell.contains, false);
  assert.equal(soyCell.mayContain, true);
  assert.equal(fishCell.blankLabel, 'Aucune déclaration relevée');

  // Create & sign successor revision 2 on scanA (adds sesame) -> marks dish REVIEW_REQUIRED
  const rev2 = await req(`${base}/allergen/scans/${scanA.id}/revisions`, {
    method: 'POST',
    body: JSON.stringify({
      correctedSections: {
        ingredientsTextFr: 'Farine de blé, lait entier, graines de sésame.',
        precautionaryTextFr: 'Traces éventuelles de soja.',
      },
      dateWording: 'DDM 09/2027',
      reason: 'Nouvelle recette fournisseur avec sésame',
    }),
  });
  assert.equal(rev2.status, 201);
  const signedRev2 = await req(`${base}/allergen/label-revisions/${rev2.body.id}/sign`, {
    method: 'POST',
    headers: { 'If-Match': rev2.headers.get('etag')! },
    body: JSON.stringify({
      decisions: rev2.body.evidence.map((e: { id: string }) => ({ evidenceId: e.id, decision: 'CONFIRMED' })),
      dateDecision: 'ACCEPTED',
    }),
  });
  assert.equal(signedRev2.status, 200);

  // Superseded rev1 cannot be used in a new dish revision
  const supersededRef = await req(`${base}/allergen/dishes/${dish.body.id}/revisions`, {
    method: 'POST',
    body: JSON.stringify({
      ingredients: [{ name: 'Brioche', labelRevisionId: rev1.body.id }],
      recipeCompleteness: 'COMPLETE',
    }),
  });
  assert.equal(supersededRef.status, 409);

  // /affected-dishes lists the invalidated dish revision
  const affected = await req(`${base}/allergen/label-revisions/${rev2.body.id}/affected-dishes`);
  assert.equal(affected.status, 200);
  assert.equal(affected.body.affectedDishRevisions[0].status, 'REVIEW_REQUIRED');

  // Publish DishRevision 2 with rev2, then verify ?asOf= reproduces rev1 snapshot
  const dishRev2 = await req(`${base}/allergen/dishes/${dish.body.id}/revisions`, {
    method: 'POST',
    body: JSON.stringify({
      ingredients: [{ name: 'Brioche', labelRevisionId: rev2.body.id }],
      recipeCompleteness: 'COMPLETE',
    }),
  });
  assert.equal(dishRev2.status, 201);
  const pub2 = await req(`${base}/allergen/dish-revisions/${dishRev2.body.id}/publish`, {
    method: 'POST',
    headers: { 'If-Match': dishRev2.headers.get('etag')! },
  });
  assert.equal(pub2.status, 200);

  const asOfCsv = await req(
    `${base}/allergen/establishments/${estA.body.id}/matrix/export.csv?asOf=${encodeURIComponent(snapshotBeforeAmendment)}`,
  );
  assert.equal(asOfCsv.status, 200);
  assert.ok(asOfCsv.raw.includes('"GLUTEN","CRUSTACEANS","EGGS"'));
  assert.ok(asOfCsv.raw.includes('"1"'));
  assert.ok(!asOfCsv.raw.includes('sésame'));

  const frenchCsv = await req(
    `${base}/allergen/establishments/${estA.body.id}/matrix/export.csv?locale=fr&asOf=${encodeURIComponent(snapshotBeforeAmendment)}`,
  );
  assert.equal(frenchCsv.status, 200);
  assert.deepEqual(frenchCsv.raw.split('\r\n')[0].split(','), [
    'Établissement', 'Plat', 'Catégorie', 'Révision', 'Date de publication', 'Date du relevé',
    'Complétude de la recette', 'État de la revue', ...EU_ALLERGEN_CATEGORIES.map(category => EU_ALLERGEN_LABELS_FR[category]),
  ].map(label => `"${label}"`));
  assert.match(frenchCsv.raw, /"Complète","Publiée","Contient/);
  assert.ok(!frenchCsv.raw.includes('Contient (sésame)'));
  assert.equal(frenchCsv.headers.get('x-evidence-sources'), asOfCsv.headers.get('x-evidence-sources'));

  const receptionQueue = await req(`${base}/allergen/deliveries`);
  assert.equal(receptionQueue.status, 200);
  assert.deepEqual(receptionQueue.body.items.map((item: { lines: { lotCode: string }[] }) => item.lines[0].lotCode),
    ['LOT-BRIOCHE-B', 'LOT-BRIOCHE-A']);

  // Sign revB first, then another reviewer creates a successor revision; a stale ETag cannot sign the old revision.
  const signedRevB = await req(`${base}/allergen/label-revisions/${unsignedRevB.body.id}/sign`, {
    method: 'POST', headers: { 'If-Match': unsignedRevB.headers.get('etag')! },
    body: JSON.stringify({
      decisions: unsignedRevB.body.evidence.map(({ id }: { id: string }) => ({ evidenceId: id, decision: 'CONFIRMED' })),
      dateDecision: 'NOT_APPLICABLE',
      reason: 'Date imprimée sur le carton',
    }),
  });
  assert.equal(signedRevB.status, 200);
  const amendment = await req(`${base}/allergen/scans/${scanB.id}/revisions`, {
    method: 'POST',
    body: JSON.stringify({
      correctedSections: { ingredientsTextFr: 'Farine de blé, beurre.' },
      reason: 'Vérification du second lot',
      baseRevision: { id: signedRevB.body.id, version: signedRevB.body.version },
    }),
  });
  assert.equal(amendment.status, 201);
  const staleSign = await req(`${base}/allergen/label-revisions/${unsignedRevB.body.id}/sign`, {
    method: 'POST', headers: { 'If-Match': unsignedRevB.headers.get('etag')! },
    body: JSON.stringify({
      decisions: unsignedRevB.body.evidence.map(({ id }: { id: string }) => ({ evidenceId: id, decision: 'CONFIRMED' })),
      dateDecision: 'ACCEPTED',
    }),
  });
  assert.equal(staleSign.status, 412);
  const history = await req(`${base}/allergen/scans/${scanB.id}/revisions`);
  assert.equal(history.status, 200);
  assert.deepEqual(history.body.map(({ id }: { id: string }) => id), [amendment.body.id, unsignedRevB.body.id]);

  const tracePhoto = await prisma.evidenceAsset.create({ data: {
    workspaceId: workspace, product: 'allergen', mime: 'image/png', objectKey: randomUUID(),
    sha256: 'b'.repeat(64), byteLength: 128, status: 'READY', createdById: owner.id,
  } });
  const photos = [
    { assetId: asset.id, kind: 'INGREDIENT', orientation: 6, width: 300, height: 400, region: { x: 0, y: 0, w: 1, h: 1 } },
    { assetId: tracePhoto.id, kind: 'PRECAUTIONARY', orientation: 1, width: 400, height: 300, region: { x: 0, y: 0, w: 1, h: 1 } },
  ];
  const capturePath = `${base}/allergen/delivery-lines/${deliv1.body.lines[0].id}/scans`;
  const capture = await req(capturePath, {
    method: 'POST', headers: { 'Idempotency-Key': 'mobile-label-capture' },
    body: JSON.stringify({ assetId: asset.id, photos }),
  });
  assert.equal(capture.status, 202);
  const storedCapture = await req(`${base}/allergen/scans/${capture.body.id}`);
  assert.equal(storedCapture.status, 200);
  assert.deepEqual(storedCapture.body.scan.photos, photos);

  // Foreign workspace isolation check
  const crossWs = await req(`${foreignBase}/allergen/establishments`, {}, bearer(ownerSubject));
  assert.equal(crossWs.status, 403);
});
