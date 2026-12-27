import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { demoStack, eventually, expectJson } from './fixtures/demo-stack';

test('live quota stays visible and is separated from replay and immutable recipe evidence', { timeout: 90_000 }, async t => {
  const { api, prisma } = await demoStack(t, 'DEMO_PROVENANCE', true);
  const { GeoCrawlerService } = await import('../src/modules/georadar/crawler.service');
  // The only upstream response is an explicit 429. No external sockets are used.
  t.mock.method(GeoCrawlerService.prototype, 'crawl', async () => []);
  process.env.GEMINI_API_KEY = 'local-test';
  process.env.GEO_GEMINI_RESERVATION_MICRO_EUR = '2';
  process.env.GEO_GEMINI_PRICE_VERSION = 'test';
  const fetchOriginal = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (target: string | URL | Request, options?: RequestInit) => {
    if (String(target).startsWith('https://generativelanguage.googleapis.com/')) return new Response(null, { status: 429 });
    return fetchOriginal(target, options);
  });
  const fixture = await expectJson(await api('/demo/scenarios'));
  const brandPath = `/geo/brands/${fixture.scenarios.geo.brandId}`;
  const live = await expectJson(await api(`${brandPath}/scans`, {
    method: 'POST', headers: { 'Idempotency-Key': randomUUID() },
    body: JSON.stringify({ promptRevisionId: 'demo-v1-prompt-revision-1' }),
  }), 202);
  const result = await eventually(async () => expectJson(await api(`/geo/scans/${live.id}`)), row => row.status === 'FAILED');
  assert.equal(result.source, 'LIVE');
  const samples = await expectJson(await api(`/geo/scans/${live.id}/samples`));
  assert.ok(samples.length > 0);
  assert.ok(samples.every((sample: any) => sample.status === 'QUOTA' && sample.errorCode === 'PROVIDER_HTTP_429' && !sample.answerText));

  const liveSeries = await expectJson(await api(`${brandPath}/trends`));
  assert.equal(liveSeries.source, 'LIVE');
  assert.ok(liveSeries.series.flatMap((series: any) => series.points).every((point: any) => !point.scanId.startsWith('demo-v1-')));
  const replaySeries = await expectJson(await api(`${brandPath}/trends?source=REPLAY`));
  assert.equal(replaySeries.source, 'REPLAY');
  const points = replaySeries.series.flatMap((series: any) => series.points);
  assert.ok(points.length >= 14);
  assert.ok(points.every((point: any) => point.scanId !== live.id));
  assert.ok(new Set(points.flatMap((point: any) => point.metrics[0].mentionRatePercent)).size > 2);

  const matrixPath = '/allergen/establishments/demo-v1-lyon-kitchen/matrix';
  const before = await expectJson(await api(`${matrixPath}?asOf=2026-12-04T09:00:00Z`));
  const after = await expectJson(await api(`${matrixPath}?asOf=2026-12-06T09:00:00Z`));
  const dish = (matrix: any) => matrix.items.find((item: any) => item.dishName === 'Brioche au beurre');
  assert.equal(dish(before).status, 'PUBLISHED');
  assert.equal(dish(after).status, 'REVIEW_REQUIRED');
  assert.equal(dish(before).cells.length, 14);
  const evidence = await expectJson(await api(`/allergen/dish-revisions/${dish(after).dishRevisionId}/evidence?category=MILK`));
  assert.equal(evidence.items[0].revision.id, 'demo-v1-label-0-r1');
  assert.match(evidence.items[0].revision.signer.displayName, /fictive/);
  assert.equal(evidence.items[0].deliveryLine.lotCode, 'BR-261201');
  assert.ok(evidence.items[0].evidence[0].photo.region);
  assert.ok(evidence.items[0].evidence[0].originalQuote);
  const current = await expectJson(await api('/allergen/scans/demo-v1-label-scan-0'));
  assert.equal(current.currentRevision.number, 2);

  const category = randomUUID();
  const ids = Array.from({ length: 53 }, (_, index) => `${category}-${String(53 - index).padStart(2, '0')}`);
  const workspaceId = 'legacy-demo';
  const establishmentId = 'demo-v1-lyon-kitchen';
  const reviewer = await prisma.user.findFirstOrThrow({
    where: { memberships: { some: { workspaceId, revokedAt: null } } },
    select: { id: true },
  });
  try {
    await prisma.menuDish.createMany({ data: ids.map((id, index) => ({
      id, workspaceId, establishmentId, name: `Plat ${String(index).padStart(2, '0')}`, category,
    })) });
    await prisma.dishRevision.createMany({ data: ids.map(dishId => ({
      workspaceId, establishmentId, dishId, number: 1, recipeCompleteness: 'COMPLETE',
      reviewedById: reviewer.id, publishedAt: new Date('2026-12-06T09:00:00Z'), status: 'PUBLISHED',
    })) });
    const first = await expectJson(await api(`${matrixPath}?category=${category}`));
    const next = await expectJson(await api(`${matrixPath}?category=${category}&cursor=${encodeURIComponent(first.nextCursor)}`));
    assert.equal(first.asOf, next.asOf);
    assert.deepEqual([...first.items, ...next.items].map(item => item.dishId), ids);
  } finally {
    await prisma.menuDish.deleteMany({ where: { workspaceId, category } });
  }
});
