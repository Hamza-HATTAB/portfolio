import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import sharp from 'sharp';
import type { INestApplicationContext } from '@nestjs/common';

const issuer = 'urn:portfolio:rayon-test';
const secret = randomBytes(32).toString('hex');
const ean13 = '3017620422003';
const oilEan = '3228857000128';
const capturedAt = '2026-12-07T10:00:00.000Z';
const start = '2026-12-01T00:00:00.000Z';
const end = '2027-01-01T00:00:00.000Z';

function bearer(subject: string) {
  const header = Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url');
  const claims = Buffer.from(JSON.stringify({
    iss: issuer, aud: 'portfolio-api', sub: subject, exp: Math.floor(Date.now() / 1000) + 600,
  })).toString('base64url');
  const signed = `${header}.${claims}`;
  return `Bearer ${signed}.${createHmac('sha256', secret).update(signed).digest('base64url')}`;
}

test('RayonPulse workspace capture, reviews, and accountable tasks', { timeout: 60_000 }, async (t) => {
  const databaseUrl = process.env.RAYON_TEST_DATABASE_URL;
  const redisUrl = process.env.RAYON_TEST_REDIS_URL;
  assert.ok(databaseUrl, 'Set RAYON_TEST_DATABASE_URL to a migrated test database');
  assert.ok(redisUrl, 'Set RAYON_TEST_REDIS_URL to an isolated test Redis database');
  const directory = await mkdtemp(join(tmpdir(), 'rayon-test-'));
  Object.assign(process.env, {
    DATABASE_URL: databaseUrl, REDIS_URL: redisUrl, AUTH_JWT_ISSUER: issuer, AUTH_JWT_SECRET: secret,
    AUTH_JWT_AUDIENCE: 'portfolio-api', NODE_ENV: 'production', RUN_EMBEDDED_WORKER: 'false',
    EVIDENCE_STORAGE_DIR: directory,
  });

  const { createApiApp } = await import('../src/api-app');
  const { prisma, pgPool } = await import('../src/lib/prisma');
  const { startWorker } = await import('../src/worker');
  const { SHELF_EXTRACTION_JOB, ShelfExtractionProcessor } = await import('../src/modules/rayonpulse/shelf-extraction.processor');
  const vision = await import('../src/lib/vision');
  const { SHELF_REVIEW_EVENT } = await import('../src/modules/rayonpulse/shelf-review.service');

  const workspace = randomUUID();
  const foreign = randomUUID();
  const denied = randomUUID();
  const workspaceIds = [workspace, foreign, denied];
  const ownerSubject = randomUUID();
  const operatorSubject = randomUUID();
  const foreignSubject = randomUUID();
  const app = await createApiApp();
  let worker: INestApplicationContext | undefined;
  t.after(async () => {
    try {
      await worker?.close();
      await app.close();
      const where = { workspaceId: { in: workspaceIds } };
      await prisma.$transaction([
        prisma.shelfAudit.deleteMany({ where }),
        prisma.bayAssortment.deleteMany({ where }),
        prisma.storePrice.deleteMany({ where }),
        prisma.promotion.deleteMany({ where }),
        prisma.bay.deleteMany({ where }),
        prisma.store.deleteMany({ where }),
        prisma.catalogSku.deleteMany({ where }),
        prisma.auditEvent.deleteMany({ where }),
        prisma.evidenceAsset.deleteMany({ where }),
        prisma.workspace.deleteMany({ where: { id: { in: workspaceIds } } }),
        prisma.user.deleteMany({ where: { issuer, subject: { in: [ownerSubject, operatorSubject, foreignSubject] } } }),
      ]);
    } finally {
      await prisma.$disconnect();
      await pgPool.end();
      await rm(directory, { recursive: true, force: true });
    }
  });

  const owner = await prisma.user.create({ data: { issuer, subject: ownerSubject, displayName: 'Owner' } });
  const operator = await prisma.user.create({ data: { issuer, subject: operatorSubject, displayName: '\t=1+1' } });
  const outsider = await prisma.user.create({ data: { issuer, subject: foreignSubject, displayName: 'Outsider' } });
  await prisma.workspace.createMany({ data: workspaceIds.map((id) => ({ id, name: 'Rayon E2E' })) });
  await prisma.membership.createMany({ data: [
    { workspaceId: workspace, userId: owner.id, role: 'OWNER' },
    { workspaceId: foreign, userId: owner.id, role: 'OWNER' },
    { workspaceId: workspace, userId: operator.id, role: 'OPERATOR' },
    { workspaceId: foreign, userId: outsider.id, role: 'OWNER' },
  ] });
  await app.listen(0, '127.0.0.1');
  const base = await app.getUrl();
  const root = `/v1/workspaces/${workspace}`;
  const rayon = `${root}/rayon`;
  const otherRayon = `/v1/workspaces/${foreign}/rayon`;
  const ownerAuth = bearer(ownerSubject);
  const operatorAuth = bearer(operatorSubject);

  type Request = { method?: string; body?: unknown; auth?: string | null; key?: string; version?: string; cursor?: string };
  const request = async (path: string, options: Request = {}) => {
    const auth = options.auth === undefined ? ownerAuth : options.auth;
    const raw = Buffer.isBuffer(options.body);
    const response = await fetch(base + path, {
      method: options.method,
      headers: {
        ...(auth && { Authorization: auth }),
        ...(options.body !== undefined && { 'Content-Type': raw ? 'image/png' : 'application/json' }),
        ...(options.key && { 'Idempotency-Key': options.key }),
        ...(options.version && { 'If-Match': options.version }),
        ...(options.cursor && { 'Last-Event-ID': options.cursor }),
      },
      body: raw ? Uint8Array.from(options.body as Buffer) : options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: AbortSignal.timeout(15_000),
    });
    const body = await response.text();
    return {
      status: response.status, headers: response.headers,
      body: body && response.headers.get('content-type')?.includes('application/json') ? JSON.parse(body) : body,
    };
  };
  const api = async (path: string, expected = 200, options?: Request) => {
    const result = await request(path, options);
    assert.equal(result.status, expected, JSON.stringify(result.body));
    return result.body;
  };
  const post = (path: string, body: unknown, expected = 201) => api(path, expected, { method: 'POST', body });

  await api(`${rayon}/stores`, 401, { auth: null });
  await api(`/v1/workspaces/${denied}/rayon/stores`, 403);
  await api('/rayonpulse/audits/upload', 410, { method: 'POST' });
  assert.deepEqual(await api('/rayonpulse/audits'), []);
  const catalog = { ean13, productName: 'Café Moulu', packQuantity: '100', packUnit: 'g' };
  await post(`${rayon}/skus`, { ...catalog, ean13: '3017620422004' }, 400);
  const sku = await post(`${rayon}/skus`, catalog);
  const oil = await post(`${rayon}/skus`, { ean13: oilEan, productName: 'Huile olive', packQuantity: 75, packUnit: 'cl' });
  const foreignSku = await post(`${otherRayon}/skus`, catalog);
  assert.notEqual(foreignSku.id, sku.id);
  await post(`${rayon}/skus`, catalog, 409);

  const storeBody = { code: '=SUM(1,2)', name: 'Centre', timeZone: 'Europe/Paris' };
  await api(`${rayon}/stores`, 403, { auth: operatorAuth, method: 'POST', body: storeBody });
  const store = await post(`${rayon}/stores`, storeBody);
  const branch = await post(`${rayon}/stores`, { ...storeBody, code: 'SUD' });
  assert.equal((await api(`${rayon}/stores`)).length, 2);
  const bayInput = { code: 'A, "1"', name: 'Café et huile' };
  const bay = await post(`${rayon}/stores/${store.id}/bays`, bayInput);
  const otherBay = await post(`${rayon}/stores/${branch.id}/bays`, bayInput);
  assert.equal((await api(`${rayon}/stores/${store.id}/bays`))[0].id, bay.id);
  await api(`${otherRayon}/stores/${store.id}/bays`, 404);
  assert.equal((await api(`${rayon}/skus`)).length, 2);
  const assortment = (id: string, ...skuIds: string[]) => api(`${rayon}/bays/${id}/assortment`, 200, {
    method: 'PUT', body: { items: skuIds.map((skuId) => ({ skuId, minFacings: 2, validFrom: start })) },
  });
  await assortment(bay.id, sku.id, oil.id);
  await assortment(otherBay.id, sku.id);
  await api(`${rayon}/bays/${bay.id}/assortment`, 404, {
    method: 'PUT', body: { items: [{ skuId: foreignSku.id, minFacings: 2, validFrom: start }] },
  });
  await api(`${rayon}/bays/${bay.id}/assortment`, 409, {
    method: 'PUT', body: { items: [{ skuId: sku.id, minFacings: 2, validFrom: capturedAt }] },
  });
  const price = (storeId: string, skuId: string, baseCents: number, validFrom = start, expected = 201) =>
    post(`${rayon}/stores/${storeId}/prices`, { skuId, baseCents, validFrom }, expected);
  await price(store.id, sku.id, 349);
  await price(store.id, oil.id, 890);
  await price(branch.id, sku.id, 399);
  await price(store.id, sku.id, 400, start, 409);
  await price(store.id, sku.id, 0, capturedAt, 400);
  await assert.rejects(prisma.storePrice.create({
    data: { workspaceId: workspace, storeId: store.id, skuId: sku.id, baseCents: 1, validFrom: new Date(capturedAt) },
  }), /StorePrice_no_overlap/);
  await assert.rejects(prisma.bay.create({
    data: { workspaceId: foreign, storeId: store.id, code: 'FOREIGN', name: 'Foreign' },
  }), /Bay_storeId_workspaceId_fkey/);

  const promoPath = `${rayon}/stores/${store.id}/promotions`;
  const promotion = { skuId: oil.id, kind: 'LOYALTY', priceCents: 750, startsAt: start, endsAt: end, conditionText: 'Carte fidélité' };
  await post(promoPath, promotion);
  await post(promoPath, { ...promotion, endsAt: start }, 400);
  assert.equal((await api(promoPath)).length, 1);

  const png = (width: number, height: number, background: string) =>
    sharp({ create: { width, height, channels: 3, background } }).png().toBuffer();
  const image = await png(2, 2, '#ff0000');
  const loyaltyImage = await png(2, 2, '#0000ff');
  const timedOutImage = await png(2, 2, '#ffff00');
  const oversized = await png(4100, 4100, '#ffffff');
  const reserve = (workspaceRoot: string) => post(`${workspaceRoot}/assets`, {
    product: 'rayonpulse', mime: 'image/png', byteLength: image.length,
  });
  const asset = await reserve(root);
  const pending = await reserve(root);
  const loyaltyAsset = await post(`${root}/assets`, {
    product: 'rayonpulse', mime: 'image/png', byteLength: loyaltyImage.length,
  });
  const foreignAsset = await reserve(`/v1/workspaces/${foreign}`);
  const timedOutAsset = await post(`${root}/assets`, {
    product: 'rayonpulse', mime: 'image/png', byteLength: timedOutImage.length,
  });
  const oversizedAsset = await post(`${root}/assets`, {
    product: 'rayonpulse', mime: 'image/png', byteLength: oversized.length,
  });
  await api(pending.uploadUrl, 422, { method: 'PUT', body: Buffer.alloc(image.length) });
  await api(oversizedAsset.uploadUrl, 422, { method: 'PUT', body: oversized });
  await api(timedOutAsset.uploadUrl, 200, { method: 'PUT', body: timedOutImage });
  await api(asset.uploadUrl, 200, { method: 'PUT', body: image });
  await api(loyaltyAsset.uploadUrl, 200, { method: 'PUT', body: loyaltyImage });

  const observed = { rawText: 'Café Moulu', ean13, packText: '100g', shelfCents: 399, facings: 2 };
  const extract = t.mock.method(vision, 'extractStructuredVision', async (parameters: Parameters<typeof vision.extractStructuredVision>[0]) => {
    assert.equal(parameters.mimeType, 'image/png');
    if (parameters.imageBase64 === timedOutImage.toString('base64')) {
      throw new DOMException('Fixture provider timed out', 'TimeoutError');
    }
    const loyalty = parameters.imageBase64 === loyaltyImage.toString('base64');
    if (!loyalty) assert.equal(parameters.imageBase64, image.toString('base64'));
    const items = loyalty ? [{
      rawText: 'Huile olive', ean13: oilEan, packText: '750ml', shelfCents: 750, promoText: 'Pour tous',
    }] : [observed];
    return { source: 'gemini_vision', data: parameters.schema.parse({ items }) };
  });
  const capture = { assetId: asset.id, capturedAt, coverage: 'PARTIAL' };
  const submit = (bayId: string, body: unknown, key = randomUUID(), expected = 202) =>
    api(`${rayon}/bays/${bayId}/audits`, expected, { method: 'POST', key, body });
  await api(`${rayon}/bays/${bay.id}/audits`, 400, { method: 'POST', body: capture });
  await submit(bay.id, { ...capture, assetId: pending.id }, randomUUID(), 409);
  await submit(bay.id, { ...capture, assetId: foreignAsset.id }, randomUUID(), 404);
  await submit(bay.id, { ...capture, assetId: randomUUID() }, randomUUID(), 404);
  await submit(bay.id, { ...capture, assetId: oversizedAsset.id }, randomUUID(), 409);
  assert.equal(await prisma.shelfAudit.count({ where: { workspaceId: workspace } }), 0);
  assert.equal(await prisma.shelfFinding.count({ where: { workspaceId: workspace } }), 0);
  const captureKey = randomUUID();
  const partial = await submit(bay.id, capture, captureKey);
  assert.equal(partial.status, 'QUEUED');
  assert.deepEqual(await submit(bay.id, capture, captureKey), partial);
  await submit(bay.id, { ...capture, coverage: 'FULL_BAY' }, captureKey, 409);
  const south = await submit(otherBay.id, capture);
  const full = await submit(bay.id, { ...capture, coverage: 'FULL_BAY' });
  const loyalty = await submit(bay.id, { ...capture, assetId: loyaltyAsset.id });
  assert.equal(await prisma.outboxEvent.count({ where: { workspaceId: workspace, type: SHELF_EXTRACTION_JOB } }), 4);

  // An edit effective at capture time must not change an already queued audit.
  await price(store.id, sku.id, 399, capturedAt);
  await assert.rejects(prisma.shelfAudit.update({
    where: { id: partial.id }, data: { comparisonSnapshot: {} },
  }), /capture and comparison snapshot are immutable/);

  const stream = api(partial.eventsUrl);
  worker = await startWorker();
  const eventTypes = (sse: string) => Array.from(sse.matchAll(/^event: (.+)$/gm), ([, type]) => type);
  assert.deepEqual(eventTypes(await stream), ['queued', 'started', 'progress', 'completed']);
  assert.deepEqual(eventTypes(await api(partial.eventsUrl, 200, { cursor: '1' })), ['started', 'progress', 'completed']);
  assert.match(await api(south.eventsUrl), /^event: completed$/m);
  assert.match(await api(full.eventsUrl), /^event: completed$/m);
  assert.match(await api(loyalty.eventsUrl), /^event: completed$/m);
  const loyaltyAudit = await api(loyalty.statusUrl);
  assert.deepEqual(loyaltyAudit.findings.map(({ issue, expectedCents, actualCents }: Record<string, unknown>) =>
    [issue, expectedCents, actualCents]), [['PROMO_MISMATCH', 890, 750]]);
  const extractionOutbox = await prisma.outboxEvent.findFirstOrThrow({
    where: { workspaceId: workspace, aggregateId: partial.id, type: SHELF_EXTRACTION_JOB },
  });
  const payload = extractionOutbox.payload as { inputHash: string; input: unknown };
  await worker.get(ShelfExtractionProcessor).run({ ...payload, workspaceId: workspace, operationId: partial.id });
  assert.equal(extract.mock.callCount(), 4);
  const failed = await submit(bay.id, { ...capture, assetId: timedOutAsset.id, coverage: 'FULL_BAY' });
  assert.deepEqual(eventTypes(await api(failed.eventsUrl)), ['queued', 'started', 'failed']);
  const failure = await api(failed.statusUrl);
  assert.equal(failure.extractionStatus, 'FAILED');
  assert.equal(failure.reviewStatus, 'UNAVAILABLE');
  assert.deepEqual(failure.findings, []);
  assert.deepEqual(failure.observations, []);
  assert.deepEqual(await api(`${rayon}/tasks`), []);

  const partialResponse = await request(partial.statusUrl);
  assert.equal(partialResponse.headers.get('etag'), '"1"');
  const partialAudit = partialResponse.body;
  assert.equal(partialAudit.comparisonSnapshot.catalog.find((item: { ean13: string }) => item.ean13 === ean13).expectedPriceCents, 349);
  assert.equal(partialAudit.observations[0].packText, '100g');
  assert.equal(partialAudit.findings.length, 1);
  const [finding] = partialAudit.findings;
  assert.equal(finding.issue, 'PRICE_MISMATCH');
  assert.equal(finding.expectedCents, 349);
  assert.equal(finding.actualCents, 399);
  assert.equal(finding.observationId, partialAudit.observations[0].id);
  const southAudit = await api(south.statusUrl);
  assert.equal(southAudit.reviewStatus, 'CLEAR');
  assert.equal(southAudit.findings[0].expectedCents, 399);
  const fullAudit = await api(full.statusUrl);
  assert.equal(fullAudit.findings.filter((item: { issue: string }) => item.issue === 'NOT_OBSERVED').length, 1);
  await api(partial.statusUrl.replace(workspace, foreign), 404);
  await api(partial.eventsUrl.replace(workspace, foreign), 404);
  assert.equal((await api(`${rayon}/audits`)).length, 5);

  const reviewPath = `${partial.statusUrl}/reviews`;
  const confirm = { decisions: [{ findingId: finding.id, outcome: 'CONFIRMED', action: 'FIX_PRICE' }] };
  await api(reviewPath, 428, { method: 'POST', key: randomUUID(), body: confirm });
  await api(reviewPath, 400, { method: 'POST', version: '"1"', body: confirm });
  await api(reviewPath, 403, { method: 'POST', auth: bearer(foreignSubject), key: randomUUID(), version: '"1"', body: confirm });
  await api(reviewPath, 400, {
    method: 'POST', key: randomUUID(), version: '"1"', body: { decisions: [...confirm.decisions, ...confirm.decisions] },
  });

  const keyA = randomUUID();
  const keyB = randomUUID();
  const review = (key: string, version = '"1"', body = confirm) =>
    request(reviewPath, { method: 'POST', key, version, body });
  const alternate = { decisions: [{ ...confirm.decisions[0], reason: 'Verified against the photographed tag' }] };
  const [first, second] = await Promise.all([review(keyA), review(keyB, '"1"', alternate)]);
  assert.deepEqual([first.status, second.status].sort(), [200, 412]);
  const winner = first.status === 200 ? first : second;
  const winnerKey = first.status === 200 ? keyA : keyB;
  assert.equal(winner.headers.get('etag'), '"2"');
  const winnerBody = first.status === 200 ? confirm : alternate;
  assert.deepEqual((await review(winnerKey, '"1"', winnerBody)).body, winner.body);
  assert.equal((await review(winnerKey, '"2"', winnerBody)).status, 409);
  assert.equal((await review(randomUUID(), '"2"')).status, 409);
  const [task] = await api(`${rayon}/tasks`);
  assert.equal(task.status, 'OPEN');
  assert.equal(task.kind, 'FIX_PRICE');
  assert.equal(await prisma.restockTask.count({ where: { workspaceId: workspace, findingId: finding.id } }), 1);
  const updated = await api(partial.statusUrl);
  assert.equal(updated.reviewedById, owner.id);
  assert.equal(updated.findings[0].decidedById, owner.id);
  assert.ok(updated.findings[0].decidedAt);
  assert.equal(updated.findings[0].decisionReason ?? null, winnerBody === alternate ? alternate.decisions[0].reason : null);
  const auditLog = await prisma.auditEvent.findFirstOrThrow({
    where: { workspaceId: workspace, entityId: partial.id, action: 'rayon.audit.review' },
  });
  assert.equal(auditLog.entityVersion, 2);
  assert.equal(auditLog.actorId, owner.id);
  assert.equal(await prisma.outboxEvent.count({ where: { workspaceId: workspace, aggregateId: partial.id, type: SHELF_REVIEW_EVENT } }), 1);
  const notification = { workspaceId: workspace, operationId: partial.id, type: 'reviewed' };
  for (let attempt = 0; attempt < 25 && !await prisma.operationEvent.count({ where: notification }); attempt++) {
    await wait(200);
  }
  assert.deepEqual(eventTypes(await api(partial.eventsUrl, 200, { cursor: '4' })), ['reviewed']);

  const fullReview = `${full.statusUrl}/reviews`;
  const missing = fullAudit.findings.find((item: { issue: string }) => item.issue === 'NOT_OBSERVED');
  const priceFinding = fullAudit.findings.find((item: { issue: string }) => item.issue === 'PRICE_MISMATCH');
  const decisions = [
    { findingId: missing.id, outcome: 'CONFIRMED', action: 'CHECK_STOCK' },
    { findingId: priceFinding.id, outcome: 'DISMISSED', reason: 'Tag replaced on site' },
  ];
  const reviewFull = (entries: unknown[], expected: number) => api(fullReview, expected, {
    method: 'POST', auth: operatorAuth, key: randomUUID(), version: '"1"', body: { decisions: entries },
  });
  await reviewFull(decisions.slice(0, 1), 400);
  await reviewFull([{ ...decisions[0], action: 'RESTOCK' }, decisions[1]], 400);
  assert.equal((await api(full.statusUrl)).version, 1);
  const fullReviewed = await reviewFull(decisions, 200);
  assert.equal(fullReviewed.reviewedById, operator.id);
  assert.deepEqual(fullReviewed.tasks.map(({ kind }: { kind: string }) => kind), ['CHECK_STOCK']);

  const taskPath = `${rayon}/tasks/${task.id}`;
  const patch = (body: unknown, expected: number, auth = ownerAuth) => api(taskPath, expected, { method: 'PATCH', body, auth });
  await patch({ status: 'DONE', resolution: 'Fixed' }, 409);
  await patch({ status: 'ASSIGNED', assigneeId: outsider.id }, 404);
  await patch({ status: 'ASSIGNED', assigneeId: owner.id }, 403, operatorAuth);
  const assigned = await patch({ status: 'ASSIGNED', assigneeId: operator.id }, 200, operatorAuth);
  assert.equal(assigned.assigneeId, operator.id);
  const resolved = await patch({ status: 'DONE', resolution: 'Reprinted the shelf label' }, 200, operatorAuth);
  assert.equal(resolved.status, 'DONE');
  assert.ok(resolved.resolvedAt);
  await patch({ status: 'OPEN' }, 409);
  assert.equal(await prisma.auditEvent.count({ where: { workspaceId: workspace, entityId: task.id, actorId: operator.id } }), 2);
  assert.deepEqual(await api(`${otherRayon}/tasks`), []);

  const header = 'storeCode,bayCode,auditId,taskId,ean13,kind,status,assignee,expectedCents,observedCents,createdAt,resolvedAt,source';
  const csv = await request(`${rayon}/tasks/export?format=csv`);
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-type') ?? '', /^text\/csv/);
  assert.equal(csv.body.split('\r\n')[0], header);
  assert.ok(csv.body.includes(`"'=SUM(1,2)","A, ""1"""`));
  assert.ok(csv.body.includes(`"'\t=1+1"`));
  const rows = await api(`${rayon}/tasks/export?format=json`);
  const row = rows.find(({ taskId }: { taskId: string }) => taskId === task.id);
  assert.deepEqual(Object.keys(row), header.split(','));
  assert.equal(row.assignee, '\t=1+1');
  assert.equal(row.expectedCents, 349);
  assert.equal(row.observedCents, 399);
  await api(`${rayon}/tasks/export?format=pdf`, 400);
  const outsiderAuth = bearer(foreignSubject);
  for (const path of [partial.statusUrl, partial.eventsUrl, `${rayon}/audits`, `${rayon}/tasks/export?format=json`,
    `${root}/assets/${asset.id}/view`]) {
    await api(path, 403, { auth: outsiderAuth });
  }
  await api(taskPath, 403, { auth: outsiderAuth, method: 'PATCH', body: { status: 'OPEN' } });
  assert.deepEqual(await api(`${otherRayon}/tasks/export?format=json`, 200, { auth: outsiderAuth }), []);
  await prisma.membership.update({
    where: { workspaceId_userId: { workspaceId: workspace, userId: operator.id } },
    data: { revokedAt: new Date() },
  });
  await api(partial.statusUrl, 403, { auth: operatorAuth });
  await api(partial.eventsUrl, 403, { auth: operatorAuth });
});
