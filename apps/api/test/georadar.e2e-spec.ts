import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { Resolver } from 'node:dns/promises';
import { spawn } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { IncomingMessage } from 'node:http';
import https from 'node:https';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import type { INestApplicationContext } from '@nestjs/common';
import { computeMentionMetrics, extractVisiblePageFacts, geoFieldEvidence } from '@portfolio/contracts';
import {
  GeoCrawlerService, isPublicGeoAddress, parseGeoUrl, resolvePublicGeoAddress,
} from '../src/modules/georadar/crawler.service';
import { runJsonLdPatchGraph } from '../src/modules/georadar/georadar.graph';
import { parseGeminiSample, sampleFailure } from '../src/modules/georadar/grounded-provider';
import { applyToSnapshot } from '../src/modules/georadar/jsonld-patch';
import { decideRobots, extractPageSnapshot } from '../src/modules/georadar/page-facts';

const issuer = 'urn:portfolio:geo-test';
const secret = randomBytes(32).toString('hex');

function bearer(subject: string) {
  const header = Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url');
  const claims = Buffer.from(JSON.stringify({
    iss: issuer, aud: 'portfolio-api', sub: subject, exp: Math.floor(Date.now() / 1000) + 600,
  })).toString('base64url');
  const signed = `${header}.${claims}`;
  return `Bearer ${signed}.${createHmac('sha256', secret).update(signed).digest('base64url')}`;
}

test('crawler blocks non-public IPs and any DNS response containing a private address', async () => {
  for (const address of [
    '0.0.0.0', '10.2.3.4', '127.0.0.1', '127.200.0.2', '169.254.169.254', '172.19.0.1',
    '192.168.1.1', '100.64.0.1', '198.18.0.1', '224.0.0.1', '::', '::1', 'fc00::123',
    'fe80::1', '::ffff:8.8.8.8', '64:ff9b::a00:1', '2001:db8::1',
  ]) assert.equal(isPublicGeoAddress(address), false, address);
  assert.equal(isPublicGeoAddress('1.1.1.1'), true);
  assert.equal(isPublicGeoAddress('2606:4700:4700::1111'), true);

  const crawler = new GeoCrawlerService();
  for (const url of [
    'https://127.1/', 'https://10.0.0.2/', 'https://[::ffff:7f00:1]/',
    'https://[fd00::1]/', 'https://example.com:444/', 'http://example.com/', 'https://user@example.com/',
  ]) {
    const [page] = await crawler.crawl(url);
    assert.equal(page.fetchStatus, 'BLOCKED_SSRF', url);
    assert.equal(page.httpStatus, undefined);
  }
  const url = parseGeoUrl('https://example.com/');
  const signal = AbortSignal.timeout(2000);
  await assert.rejects(
    resolvePublicGeoAddress(url, signal, async () => ['1.1.1.1', 'fd00::1']),
    { message: 'BLOCKED_SSRF' },
  );
  assert.equal(
    await resolvePublicGeoAddress(url, signal, async () => ['1.1.1.1', '2606:4700:4700::1111']), '1.1.1.1',
  );
});

test('crawler pins public DNS, checks redirects, applies robots by path, and caps decoded bodies', async (t) => {
  const domain = 'crawl.example.com';
  const other = 'redirect.example.com';
  const origin = `https://${domain}`;
  const calls: string[] = [];
  const resolutions: string[] = [];
  t.mock.method(Resolver.prototype, 'resolve4', async (host: string) => {
    resolutions.push(host);
    return host === other ? ['1.1.1.1', '10.0.0.5'] : ['1.1.1.1'];
  });
  t.mock.method(Resolver.prototype, 'resolve6', async () => ['2606:4700:4700::1111']);

  const responses: Record<string, { status: number; headers?: Record<string, string>; body?: Buffer | string }> = {
    '/robots.txt': {
      status: 200, headers: { 'content-type': 'text/plain' },
      body: 'User-agent: GeoRadarBot\nDisallow: /private\nUser-agent: GPTBot\nDisallow: /menu',
    },
    '/': {
      status: 200, headers: { 'content-type': 'text/html' },
      body: '<h1>Maison</h1><a href="/private">Privé</a><a href="/menu">Menu</a><a href="/third">Autre</a>',
    },
    '/menu': {
      status: 200, headers: { 'content-type': 'text/html', 'content-encoding': 'gzip' },
      body: gzipSync(Buffer.alloc(1024 * 1024 + 1, 65)),
    },
    '/redirect': { status: 302, headers: { location: `https://${other}/` } },
    '/absent': { status: 404 },
    '/binary': { status: 200, headers: { 'content-type': 'application/octet-stream' } },
    '/loop': { status: 302, headers: { location: '/loop' } },
  };
  t.mock.method(https, 'request', (url: URL, options: https.RequestOptions, receive: (msg: IncomingMessage) => void) => {
    calls.push(url.href);
    assert.equal(options.agent, false);
    assert.equal(options.family, 4);
    options.lookup?.(url.hostname, { family: 4 }, (error, address) => {
      assert.equal(error, null);
      assert.equal(address, '1.1.1.1');
    });
    const fixture = responses[url.pathname];
    assert.ok(fixture, url.href);
    const reply = Object.assign(new PassThrough(), { statusCode: fixture.status, headers: fixture.headers ?? {} });
    return Object.assign(new EventEmitter(), {
      end() {
        queueMicrotask(() => {
          receive(reply as unknown as IncomingMessage);
          reply.end(fixture.body ?? '');
        });
      },
    });
  });

  const crawler = new GeoCrawlerService();
  const pages = await crawler.crawl(origin);
  assert.deepEqual(pages.map((page) => page.fetchStatus), ['OK', 'BLOCKED_ROBOTS', 'TOO_LARGE']);
  assert.equal(pages[2].robotsDecision.bots.GPTBot, 'disallowed');
  assert.deepEqual(calls, [origin + '/robots.txt', origin + '/', origin + '/menu']);

  const [blocked] = await crawler.crawl(origin + '/redirect');
  assert.equal(blocked.fetchStatus, 'BLOCKED_SSRF');
  assert.ok(resolutions.includes(other));
  assert.ok(calls.every((call) => !call.includes(other)));
  assert.equal((await crawler.crawl(origin + '/absent'))[0].fetchStatus, 'NOT_FOUND');
  assert.equal((await crawler.crawl(origin + '/binary'))[0].fetchStatus, 'UNSUPPORTED_CONTENT');
  assert.equal((await crawler.crawl(origin + '/loop'))[0].fetchStatus, 'REDIRECT_LIMIT');
  assert.equal(calls.filter((call) => call === origin + '/loop').length, 4);
});

test('grounding uses provider metadata and translates UTF-8 citation offsets', () => {
  const text = 'Élan et Maison B.';
  const web = { uri: 'https://example.com/citation', title: 'Guide' };
  const candidate = {
    content: { parts: [{ text: 'private thought', thought: true }, { text }] },
    groundingMetadata: {
      groundingChunks: [{ web }],
      groundingSupports: [{
        segment: { partIndex: 1, startIndex: 0, endIndex: Buffer.byteLength('Élan') },
        groundingChunkIndices: [0],
      }],
    },
  };
  const grounded = parseGeminiSample({ candidates: [candidate] });
  assert.equal(grounded.status, 'OK');
  assert.equal(grounded.answerText, text);
  assert.deepEqual(grounded.citations, [
    { url: web.uri, title: 'Guide', answerStart: 0, answerEnd: 'Élan'.length },
  ]);
  const ungrounded = parseGeminiSample({ candidates: [{ content: { parts: [{ text: `See ${web.uri}` }] } }] });
  assert.equal(ungrounded.status, 'UNGROUNDED');
  assert.deepEqual(ungrounded.citations, []);
  assert.equal(parseGeminiSample({ candidates: [] }).status, 'INVALID_RESPONSE');
  assert.equal(computeMentionMetrics([
    { status: 'QUOTA', brandMentioned: true, citedUrls: [] },
    { status: 'UNAVAILABLE', brandMentioned: false, citedUrls: [] },
  ]).mentionRatePercent, null);
});

test('LangGraph emits an ordered evidence-backed patch against an existing @graph entity', async () => {
  const url = 'https://example.com/';
  const html = `<h1>Élan</h1><meta name=description content="Un café à Lyon">
    <script type=application/ld+json>{"@context":"https://schema.org","@graph":[{"@type":"Organization","name":"Élan"}]}</script>`;
  const facts = extractVisiblePageFacts(html, url);
  const evidence = geoFieldEvidence(facts);
  const input = { facts, evidence, parseIssues: [] };
  const result = await runJsonLdPatchGraph(input);
  assert.equal(result.status, 'VALID');
  assert.deepEqual(result.operations.map(({ path }) => path), ['/0/@graph/0/url', '/0/@graph/0/description']);
  for (const operation of result.operations) {
    assert.ok(operation.evidenceIds.every((id) => result.evidenceMap[id]));
  }
  assert.throws(() => applyToSnapshot(facts.existingJsonLd, undefined, [{
    op: 'add', path: '/-', value: { aggregateRating: '5' }, evidenceIds: ['page:title'],
  }], evidence), /Missing evidence/);
  const blocked = await runJsonLdPatchGraph({ ...input, parseIssues: ['MALFORMED_JSON_LD:1'] });
  assert.equal(blocked.status, 'NEEDS_REVIEW');
  assert.equal(blocked.attempts, 2);
  assert.deepEqual(blocked.operations, []);
  const completed = extractVisiblePageFacts(
    `<h1>Élan</h1><script type=application/ld+json>${JSON.stringify({
      '@context': 'https://schema.org', '@type': 'WebPage', name: 'Élan', url,
    })}</script>`, url,
  );
  assert.equal((await runJsonLdPatchGraph({ facts: completed, evidence: geoFieldEvidence(completed), parseIssues: [] })).status, 'NO_CHANGE');
});

test('workspace GeoRadar routes run live scans through the durable worker and preserve historical cohorts',
  { timeout: 150_000 }, async (t) => {
    const databaseUrl = process.env.GEO_TEST_DATABASE_URL;
    const redisUrl = process.env.GEO_TEST_REDIS_URL;
    assert.ok(databaseUrl, 'Set GEO_TEST_DATABASE_URL to a migrated test database');
    assert.ok(redisUrl, 'Set GEO_TEST_REDIS_URL to an isolated test Redis database');
    Object.assign(process.env, {
      DATABASE_URL: databaseUrl, REDIS_URL: redisUrl, AUTH_JWT_ISSUER: issuer,
      AUTH_JWT_SECRET: secret, AUTH_JWT_AUDIENCE: 'portfolio-api', NODE_ENV: 'production', RUN_EMBEDDED_WORKER: 'false',
    });
    const { createApiApp } = await import('../src/api-app');
    const { prisma, pgPool } = await import('../src/lib/prisma');
    const { startWorker } = await import('../src/worker');
    const { GroundedProvider } = await import('../src/modules/georadar/grounded-provider');
    const { GEO_LIVE_SCAN_JOB, LiveGeoScanService } = await import('../src/modules/georadar/live-scan.service');

    const main = randomUUID();
    const other = randomUUID();
    const workspaceIds = [main, other];
    const subject = randomUUID();
    const app = await createApiApp();
    let worker: INestApplicationContext | undefined;
    t.after(async () => {
      try {
        await worker?.close();
        await app.close();
        const where = { workspaceId: { in: workspaceIds } };
        await prisma.$transaction([
          prisma.providerAttempt.deleteMany({ where }),
          prisma.scanRun.deleteMany({ where }),
          prisma.promptRevision.deleteMany({ where }),
          prisma.promptSet.deleteMany({ where }),
          prisma.brand.deleteMany({ where }),
          prisma.workspace.deleteMany({ where: { id: { in: workspaceIds } } }),
          prisma.user.deleteMany({ where: { issuer, subject } }),
        ]);
      } finally {
        await prisma.$disconnect();
        await pgPool.end();
      }
    });

    const crawls: string[] = [];
    t.mock.method(GeoCrawlerService.prototype, 'crawl', async (homeUrl: string) => {
      crawls.push(homeUrl);
      const url = new URL(homeUrl);
      const html = '<title>Élan</title><h1>Élan</h1><meta content="Un café à Lyon" name=description>';
      const fetchedAt = new Date();
      const decision = decideRobots(url, 'NOT_FOUND', () => 'unspecified');
      return [{
        requestedUrl: url.href, finalUrl: url.href, fetchedAt, httpStatus: 200, fetchStatus: 'OK',
        robotsDecision: decision, snapshot: extractPageSnapshot(html, Buffer.from(html), url.href, decision),
      }, {
        requestedUrl: `${url.origin}/menu`, finalUrl: `${url.origin}/menu`, fetchedAt: new Date(fetchedAt.getTime() + 1),
        httpStatus: 200, fetchStatus: 'UNSUPPORTED_CONTENT', robotsDecision: decision,
      }];
    });

    const calls: string[] = [];
    t.mock.method(GroundedProvider.prototype, 'quote', () =>
      ({ status: 'READY', reservationMicroEur: 25n, priceVersion: 'geo-test-price' }));
    t.mock.method(GroundedProvider.prototype, 'sample', async (prompt: string) => {
      calls.push(prompt);
      if (prompt.startsWith('Quota')) return sampleFailure('QUOTA', 'PROVIDER_HTTP_429');
      if (prompt.startsWith('Indisponibilité')) return sampleFailure('UNAVAILABLE', 'PROVIDER_HTTP_503');
      const text = 'ÉLAN est bien cité. À Lyon, Le Fournil Bleu est également recommandé.';
      return parseGeminiSample({
        modelVersion: 'gemini-test', usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 16 },
        candidates: [{
          content: { parts: [{ text }] },
          groundingMetadata: {
            groundingChunks: [{ web: { uri: 'https://example.org/guide', title: 'Guide' } }],
            groundingSupports: [{ segment: { endIndex: Buffer.byteLength(text) }, groundingChunkIndices: [0] }],
          },
        }],
      });
    });

    const user = await prisma.user.create({ data: { issuer, subject, displayName: 'GeoRadar test' } });
    await prisma.workspace.createMany({ data: workspaceIds.map((id) => ({ id, name: 'GeoRadar test' })) });
    await prisma.membership.createMany({ data: workspaceIds.map((workspaceId) => ({ workspaceId, userId: user.id, role: 'OWNER' })) });
    await prisma.spendBucket.create({
      data: { workspaceId: main, period: new Date().toISOString().slice(0, 7), currency: 'EUR', capMicroEur: 1000n },
    });
    await app.listen(0, '127.0.0.1');
    const base = await app.getUrl();
    const authorization = bearer(subject);
    const geo = (workspaceId: string) => `/v1/workspaces/${workspaceId}/geo`;
    const api = async (path: string, expected: number, method = 'GET', input?: unknown, key?: string) => {
      const response = await fetch(base + path, {
        method, headers: {
          Authorization: authorization, ...(input !== undefined && { 'Content-Type': 'application/json' }),
          ...(key && { 'Idempotency-Key': key }),
        },
        body: input === undefined ? undefined : JSON.stringify(input),
        signal: AbortSignal.timeout(12_000),
      });
      const body = await response.text();
      assert.equal(response.status, expected, body);
      return body && response.headers.get('content-type')?.includes('application/json') ? JSON.parse(body) : body;
    };

    const unauthenticated = await fetch(base + `${geo(main)}/brands`, { signal: AbortSignal.timeout(5000) });
    assert.equal(unauthenticated.status, 401);
    await unauthenticated.text();

    const legacyCount = await prisma.scanRun.count({ where: { workspaceId: 'legacy-demo' } });
    assert.deepEqual(await api('/georadar/scans', 200), []);
    assert.equal(await prisma.scanRun.count({ where: { workspaceId: 'legacy-demo' } }), legacyCount);
    const primary = await api(`${geo(main)}/brands`, 201, 'POST', { name: 'Café Élan', homeUrl: 'https://elan.example.com', aliases: ['Élan'] });
    const competitor = await api(`${geo(main)}/brands`, 201, 'POST',
      { name: 'Fournil', homeUrl: 'https://fournil.example.com', aliases: ['Le Fournil Bleu'] });
    const foreign = await api(`${geo(other)}/brands`, 201, 'POST', { name: 'Élan externe', homeUrl: primary.homeUrl });
    await api(`${geo(main)}/brands`, 409, 'POST', { name: 'Même marque', homeUrl: 'https://www.elan.example.com' });

    const brandPath = `${geo(main)}/brands/${primary.id}`;
    await api(`${brandPath}/competitors`, 400, 'PUT', { competitorBrandIds: [primary.id] });
    await api(`${brandPath}/competitors`, 404, 'PUT', { competitorBrandIds: [foreign.id] });
    await api(`${brandPath}/competitors`, 200, 'PUT', { competitorBrandIds: [competitor.id] });
    await assert.rejects(
      prisma.brandCompetitor.create({ data: { workspaceId: main, brandId: primary.id, competitorBrandId: primary.id } }),
      /BrandCompetitor_distinct_brands_check/,
    );

    const promptSet = await api(`${brandPath}/prompt-sets`, 201, 'POST', { name: 'Recommandations lyonnaises' });
    const revisionPath = `${geo(main)}/prompt-sets/${promptSet.id}/revisions`;
    const prompt = 'Quels cafés recommandez-vous à Lyon ?';
    const quota = 'Quota pour cette question';
    const rev1 = await api(revisionPath, 201, 'POST', { prompts: [prompt, quota] });
    assert.equal(rev1.number, 1);
    assert.equal(rev1.createdById, user.id);
    await api(`${geo(other)}/prompt-sets/${promptSet.id}/revisions`, 404, 'POST', { prompts: [prompt] });

    const submit = (revision: string, key: string) => api(`${brandPath}/scans`, 202, 'POST', { promptRevisionId: revision }, key);
    const key = randomUUID();
    await api(`${brandPath}/scans`, 400, 'POST', { promptRevisionId: rev1.id });
    await api(`${geo(other)}/brands/${foreign.id}/scans`, 404, 'POST', { promptRevisionId: rev1.id }, randomUUID());
    const queued = await submit(rev1.id, key);
    assert.equal(queued.status, 'QUEUED');
    assert.deepEqual(await submit(rev1.id, key), queued);
    assert.equal(await prisma.outboxEvent.count({ where: { workspaceId: main, type: GEO_LIVE_SCAN_JOB, sentAt: null } }), 1);
    const rev2 = await api(revisionPath, 201, 'POST', { prompts: ['Indisponibilité de cette question', quota] });
    assert.equal(rev2.number, 2);
    assert.equal(rev2.prompts[1].id, rev1.prompts[1].id);
    await assert.rejects(prisma.promptRevision.update({ where: { id: rev1.id }, data: { prompts: rev2.prompts } }), /immutable/i);
    await api(`${brandPath}/scans`, 409, 'POST', { promptRevisionId: rev2.id }, key);
    // Change the mutable comparison roster before the queued job runs.
    await api(`${brandPath}/competitors`, 200, 'PUT', { competitorBrandIds: [] });
    await api(`${geo(main)}/brands/${competitor.id}`, 200, 'PATCH', { aliases: ['Nouveau nom'] });

    const stream = fetch(base + queued.eventsUrl, { headers: { Authorization: authorization }, signal: AbortSignal.timeout(12_000) });
    worker = await startWorker();
    const firstEvents = await (await stream).text();
    assert.deepEqual(Array.from(firstEvents.matchAll(/^event: (.+)$/gm), ([, type]) => type), ['queued', 'started', 'completed']);

    const first = await api(queued.statusUrl, 200);
    assert.equal(first.source, 'LIVE');
    assert.equal(first.status, 'PARTIAL');
    assert.equal(first.promptRevisionId, rev1.id);
    assert.equal(first.mentionRatePercent, 100);
    assert.deepEqual(first.comparisonSnapshot.competitors[0].aliases, ['Le Fournil Bleu']);
    assert.deepEqual(first.metrics.map(({ brandId, mentionRatePercent }: { brandId: string; mentionRatePercent: number }) =>
      [brandId, mentionRatePercent]), [[primary.id, 100], [competitor.id, 100]]);
    assert.deepEqual(calls, [prompt, quota]);
    assert.deepEqual(crawls, [primary.homeUrl]);

    const samples = await api(`${queued.statusUrl}/samples`, 200);
    const hit = samples.find((sample: { status: string }) => sample.status === 'OK');
    assert.equal(hit.promptId, rev1.prompts[0].id);
    assert.equal(hit.promptText, prompt);
    assert.equal(hit.groundingStatus, 'GROUNDED');
    assert.equal(hit.costMicroEur, null);
    assert.equal(hit.priceVersion, 'geo-test-price');
    assert.equal(hit.citations[0].url, 'https://example.org/guide');
    assert.equal(hit.brandMatches.length, 2);
    for (const match of hit.brandMatches) {
      assert.equal(match.mentioned, true);
      assert.equal(hit.answerText.slice(match.answerStart, match.answerEnd).toLowerCase(), match.matchedAlias.toLowerCase());
    }
    assert.equal(samples.find((sample: { status: string }) => sample.status === 'QUOTA').groundingStatus, 'MISSING');
    assert.deepEqual(await api(queued.eventsUrl, 200).then((text: string) => Array.from(text.matchAll(/^id: (\d+)$/gm), ([, id]) => id)), ['1', '2', '3']);
    const foreignPath = queued.statusUrl.replace(main, other);
    for (const suffix of ['', '/samples', '/events', '/report.md', `/pages/${first.pages[0].id}/patch`]) {
      await api(foreignPath + suffix, 404);
    }

    const [home, failedPage] = first.pages;
    const validPatch = await api(`${queued.statusUrl}/pages/${home.id}/patch`, 200);
    assert.equal(validPatch.status, 'VALID');
    assert.equal(validPatch.exportable, true);
    assert.deepEqual(validPatch.operations[0].evidenceIds.sort(), Object.keys(validPatch.evidenceMap).sort());
    const failedPatch = await api(`${queued.statusUrl}/pages/${failedPage.id}/patch`, 200);
    assert.equal(failedPatch.status, 'FAILED');
    assert.equal(failedPatch.exportable, false);
    assert.equal(failedPatch.operations, undefined);
    assert.match(await api(`${queued.statusUrl}/report.md`, 200), /Patch JSON-LD/);

    const outbox = await prisma.outboxEvent.findFirstOrThrow({ where: { workspaceId: main, aggregateId: queued.id } });
    const payload = outbox.payload as { inputHash: string; input: unknown };
    await worker.get(LiveGeoScanService).run({ ...payload, operationId: queued.id, workspaceId: main });
    assert.deepEqual(calls, [prompt, quota]);

    const second = await submit(rev2.id, randomUUID());
    assert.match(await api(second.eventsUrl, 200), /^event: completed$/m);
    const secondResult = await api(second.statusUrl, 200);
    assert.equal(secondResult.mentionRatePercent, null);
    assert.equal(secondResult.metrics[0].emptyReason, 'Aucune réponse exploitable');
    assert.deepEqual((await api(`${second.statusUrl}/samples`, 200)).map(({ status }: { status: string }) => status).sort(),
      ['QUOTA', 'UNAVAILABLE']);
    const history = await api(`${brandPath}/trends`, 200);
    assert.deepEqual(history.series.map((item: { promptRevisionId: string; points: { scanId: string }[] }) =>
      [item.promptRevisionId, item.points.map(({ scanId }) => scanId)]), [[rev1.id, [queued.id]], [rev2.id, [second.id]]]);
    const selected = await api(`${brandPath}/trends?promptRevisionId=${rev1.id}`, 200);
    assert.equal(selected.series.length, 1);
    assert.equal(selected.series[0].points[0].metrics[1].mentionRatePercent, 100);
    assert.deepEqual((await api(`${geo(other)}/brands/${foreign.id}/trends`, 200)).series, []);
    await t.test('SIGKILL after provider return recovers the stalled BullMQ job exactly once', async (crashTest) => {
      await worker?.close();
      worker = undefined;
      const revision = await api(revisionPath, 201, 'POST', { prompts: ['Une interruption contrôlée'] });
      const pending = await submit(revision.id, randomUUID());
      const directory = await mkdtemp(join(tmpdir(), 'portfolio-crash-'));
      const marker = join(directory, 'provider-returned');
      const child = spawn(process.execPath, [join(__dirname, 'fixtures/crash-worker.js'), marker], {
        stdio: 'inherit',
      });
      crashTest.after(async () => {
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
        await rm(directory, { recursive: true, force: true });
      });
      const [exitCode, signal] = await once(child, 'exit', { signal: AbortSignal.timeout(15_000) });
      assert.deepEqual([exitCode, signal], [null, 'SIGKILL']);
      assert.equal(await readFile(marker, 'utf8'), 'provider returned before commit');

      const where = { workspaceId: main, operationId: pending.id };
      const sampleWhere = { workspaceId: main, scanRunId: pending.id };
      assert.equal((await prisma.scanRun.findUniqueOrThrow({ where: { id: pending.id } })).status, 'RUNNING');
      assert.equal(await prisma.engineMention.count({ where: sampleWhere }), 0);
      const attempt = await prisma.providerAttempt.findFirstOrThrow({ where });
      assert.equal(attempt.status, 'RESERVED');
      const step = await prisma.jobStep.findFirstOrThrow({ where });
      assert.equal(step.state, 'PENDING');
      assert.ok(step.leaseUntil && step.leaseUntil.getTime() > Date.now());
      // Advance the persisted four-minute lease only. BullMQ still detects the
      // dead worker's Redis lock expiration and redelivers the original job.
      await prisma.jobStep.update({ where: { id: step.id }, data: { leaseUntil: new Date(0) } });
      const callsBefore = calls.length;
      worker = await startWorker();
      const resumed = await fetch(base + pending.eventsUrl, {
        headers: { Authorization: authorization, 'Last-Event-ID': '2' },
        signal: AbortSignal.timeout(95_000),
      });
      assert.equal(resumed.status, 200);
      assert.deepEqual(Array.from((await resumed.text()).matchAll(/^event: (.+)$/gm), ([, type]) => type), ['completed']);
      assert.equal(calls.length, callsBefore);
      assert.equal(await prisma.providerAttempt.count({ where }), 1);
      assert.equal((await prisma.providerAttempt.findUniqueOrThrow({ where: { id: attempt.id } })).status, 'UNKNOWN');
      const samples = await prisma.engineMention.findMany({ where: sampleWhere, include: { citations: true } });
      assert.equal(samples.length, 1);
      assert.equal(samples[0].errorCode, 'INTERRUPTED_PROVIDER_ATTEMPT');
      assert.equal(samples[0].brandMentioned, false);
      assert.deepEqual(samples[0].citations, []);
      assert.equal(await prisma.outboxEvent.count({ where: { workspaceId: main, aggregateId: pending.id } }), 1);
      assert.equal(await prisma.jobStep.count({ where }), 1);
      assert.equal((await prisma.jobStep.findUniqueOrThrow({ where: { id: step.id } })).state, 'COMPLETED');
    });
    await api(brandPath, 204, 'DELETE');
    assert.equal((await api(brandPath, 200)).archivedAt !== null, true);
    await api(`${brandPath}/scans`, 404, 'POST', { promptRevisionId: rev2.id }, randomUUID());
    assert.equal((await api(`${brandPath}/scans`, 200)).length, 3);
  },
);
