import assert from 'node:assert/strict';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import sharp from 'sharp';

const issuer = 'urn:portfolio:x1-test';
const secret = randomBytes(32);
const audience = 'portfolio-api';

function bearer(subject: string) {
  const header = Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url');
  const claims = Buffer.from(JSON.stringify({
    iss: issuer, aud: audience, sub: subject, name: 'X1 e2e user',
    exp: Math.floor(Date.now() / 1000) + 600,
  })).toString('base64url');
  const data = `${header}.${claims}`;
  const signature = createHmac('sha256', secret.toString('hex')).update(data).digest('base64url');
  return { Authorization: `Bearer ${data}.${signature}` };
}

async function assertError(response: Response, status: number, code?: string) {
  assert.equal(response.status, status, await response.clone().text());
  const error = await response.json();
  assert.equal(typeof error.code, 'string');
  if (code) assert.equal(error.code, code);
  assert.equal(typeof error.message, 'string');
  assert.equal(typeof error.requestId, 'string');
  assert.equal(error.requestId, response.headers.get('x-request-id'));
  return error;
}

test('Packet X1 workspace API', { timeout: 45_000 }, async (t) => {
  assert.ok(process.env.X1_TEST_DATABASE_URL, 'Set X1_TEST_DATABASE_URL to a migrated test database');
  assert.ok(process.env.X1_TEST_REDIS_URL, 'Set X1_TEST_REDIS_URL to a test Redis instance');
  process.env.DATABASE_URL = process.env.X1_TEST_DATABASE_URL;
  process.env.REDIS_URL = process.env.X1_TEST_REDIS_URL;
  process.env.AUTH_JWT_ISSUER = issuer;
  process.env.AUTH_JWT_SECRET = secret.toString('hex');
  process.env.AUTH_JWT_AUDIENCE = audience;
  process.env.NODE_ENV = 'production';
  process.env.ALLOW_DEMO_AUTH = 'false';
  process.env.AUTH_DEMO_SECRET = randomBytes(32).toString('hex');
  const directory = await mkdtemp(join(tmpdir(), 'portfolio-x1-evidence-'));
  process.env.EVIDENCE_STORAGE_DIR = directory;

  const { createApiApp } = await import('../src/api-app');
  const { pgPool, prisma } = await import('../src/lib/prisma');
  const app = await createApiApp();
  const workspaceA = randomUUID();
  const workspaceB = randomUUID();
  const subjectA = randomUUID();
  const subjectB = randomUUID();
  const workspaceIds = [workspaceA, workspaceB];
  let fixturesStarted = false;
  let demoUserId: string | undefined;

  t.after(async () => {
    try {
      if (demoUserId) {
        await prisma.$transaction([
          prisma.auditEvent.deleteMany({ where: { actorId: demoUserId, action: 'membership.grant' } }),
          prisma.user.deleteMany({ where: { id: demoUserId } }),
        ]);
      }
      if (fixturesStarted) await prisma.$transaction([
        prisma.auditEvent.deleteMany({ where: { workspaceId: { in: workspaceIds } } }),
        prisma.evidenceAsset.deleteMany({ where: { workspaceId: { in: workspaceIds } } }),
        prisma.workspace.deleteMany({ where: { id: { in: workspaceIds } } }),
        prisma.user.deleteMany({ where: { issuer, subject: { in: [subjectA, subjectB] } } }),
      ]);
    } finally {
      await app.close();
      await prisma.$disconnect();
      await pgPool.end();
      await rm(directory, { recursive: true, force: true });
    }
  });

  await app.listen(0, '127.0.0.1');
  const baseUrl = await app.getUrl();
  const workspacePath = (workspace: string) => `/v1/workspaces/${workspace}/assets`;
  const pathA = workspacePath(workspaceA);
  const pathB = workspacePath(workspaceB);
  const sessionA = bearer(subjectA);
  const sessionB = bearer(subjectB);
  fixturesStarted = true;
  const userA = await prisma.user.create({ data: { issuer, subject: subjectA, displayName: 'Operator A' } });
  const userB = await prisma.user.create({ data: { issuer, subject: subjectB, displayName: 'Viewer B' } });
  await prisma.workspace.createMany({
    data: [{ id: workspaceA, name: 'Workspace A' }, { id: workspaceB, name: 'Workspace B' }],
  });
  await prisma.membership.createMany({
    data: [
      { workspaceId: workspaceA, userId: userA.id, role: 'OPERATOR' },
      { workspaceId: workspaceB, userId: userB.id, role: 'VIEWER' },
    ],
  });

  const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#ffffff' } }).png().toBuffer();
  const reservationInput = { product: 'allergenscan', mime: 'image/png', byteLength: png.length };
  const reserve = (path: string, auth: Record<string, string>, input: object = reservationInput) =>
    fetch(baseUrl + path, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
  const upload = (path: string, auth: Record<string, string>, bytes: Buffer, mime = 'image/png') =>
    fetch(baseUrl + path, {
      method: 'PUT', headers: { ...auth, 'Content-Type': mime }, body: new Uint8Array(bytes),
    });

  await t.test('readiness checks both services and liveness is independent', async () => {
    let ready = await fetch(baseUrl + '/health/ready');
    for (let attempt = 0; ready.status === 503 && attempt < 20; attempt++) {
      await ready.text();
      await new Promise((resolve) => setTimeout(resolve, 100));
      ready = await fetch(baseUrl + '/health/ready');
    }
    assert.equal(ready.status, 200, await ready.clone().text());
    assert.deepEqual((await ready.json()).checks, { postgres: true, redis: true });

    const { RedisService } = await import('../src/lib/redis.service');
    const redis = app.get(RedisService);
    const unavailable = t.mock.getter(redis, 'readyClient', () => undefined);
    try {
      const error = await assertError(await fetch(baseUrl + '/health/ready'), 503, 'NOT_READY');
      assert.deepEqual(error.fields, { postgres: true, redis: false });
      assert.equal((await fetch(baseUrl + '/health/live')).status, 200);
      const health = await fetch(baseUrl + '/health');
      assert.equal(health.status, 200);
      assert.equal((await health.json()).modules.includes('shieldcache'), false);
    } finally {
      unavailable.mock.restore();
    }
  });

  let assetId: string;
  let uploadUrl: string;
  await t.test('credentials, membership, and scopes protect both workspace and asset IDs', async () => {
    await assertError(await reserve(pathA, {}), 401);
    await assertError(await reserve(pathA, sessionB), 403);
    await assertError(await reserve(pathB, sessionB), 403);
    await assertError(await fetch(baseUrl + '/v1/auth/dev-session', { method: 'POST' }), 404);
    const reservation = await reserve(pathA, sessionA);
    assert.equal(reservation.status, 201, await reservation.clone().text());
    ({ id: assetId, uploadUrl } = await reservation.json());

    await assertError(await fetch(`${baseUrl}${pathA}/${assetId}/view`, { headers: sessionB }), 403);
    await assertError(await fetch(`${baseUrl}${pathB}/${assetId}/view`, { headers: sessionB }), 404);
    await assertError(await upload(uploadUrl, sessionB, png), 403);
    const keySecret = randomBytes(32).toString('base64url');
    const key = await prisma.apiKey.create({
      data: {
        workspaceId: workspaceA, label: 'Read-only test key', prefix: 'test',
        keyHash: createHash('sha256').update(keySecret).digest('hex'), scopes: ['assets:read'],
      },
    });
    const keyHeaders = { 'x-api-key': `test.${keySecret}` };
    await assertError(await reserve(pathA, keyHeaders), 403);
    await assertError(await fetch(`${baseUrl}${pathB}/${assetId}/view`, { headers: keyHeaders }), 403);
    await assertError(await fetch(`${baseUrl}${pathA}/${assetId}/view`, { headers: keyHeaders }), 404);
    assert.ok((await prisma.apiKey.findUniqueOrThrow({ where: { id: key.id } })).lastUsedAt);

    await prisma.apiKey.update({ where: { id: key.id }, data: { revokedAt: new Date() } });
    await assertError(await reserve(pathA, keyHeaders), 401);
  });

  await t.test('demo login issues an explicit cookie scoped to the legacy workspace', async () => {
    const { DEMO_ISSUER, DEMO_SUBJECT } = await import('../src/auth/tokens');
    const where = { issuer_subject: { issuer: DEMO_ISSUER, subject: DEMO_SUBJECT } };
    const previous = await prisma.user.findUnique({ where });
    process.env.DEMO_MODE = 'fixture';
    await assertError(await fetch(baseUrl + '/v1/auth/dev-session', { method: 'POST' }), 404);
    process.env.ALLOW_DEMO_AUTH = 'true';
    try {
      const response = await fetch(baseUrl + '/v1/auth/dev-session', { method: 'POST' });
      if (!previous) demoUserId = (await prisma.user.findUnique({ where }))?.id;
      assert.equal(response.status, 200, await response.clone().text());
      const session = await response.json();
      assert.equal(session.workspaceId, 'legacy-demo');
      assert.equal(session.role, 'OPERATOR');
      const setCookie = response.headers.get('set-cookie');
      assert.ok(setCookie);
      for (const attribute of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/v1/workspaces']) {
        assert.ok(setCookie.includes(attribute));
      }
      const headers = { Cookie: setCookie.split(';')[0] };
      const identity = await fetch(`${baseUrl}/v1/workspaces/legacy-demo/me`, { headers });
      assert.equal(identity.status, 200);
      const user = await identity.json();
      assert.equal(user.role, 'OPERATOR');
      assert.equal(user.demo, true);
      assert.equal(user.capabilities.manage, false);
      assert.equal(user.capabilities.replay, false);
      await assertError(await fetch(`${baseUrl}${workspacePath('legacy-demo')}/${randomUUID()}/view`, { headers }), 404);
      await assertError(await fetch(`${baseUrl}${pathB}/${randomUUID()}/view`, { headers }), 403);
    } finally {
      process.env.ALLOW_DEMO_AUTH = 'false';
    }
  });

  await t.test('rejects invalid MIME and stores only verified bytes, with one custody commit', async () => {
    const badMime = await assertError(await reserve(pathA, sessionA, {
      ...reservationInput, mime: 'image/svg+xml',
    }), 422, 'INVALID_ASSET_INPUT');
    assert.ok(badMime.fields.mime);

    await assertError(await upload(uploadUrl, sessionA, png, 'image/jpeg'), 422);
    await assertError(await upload(uploadUrl, sessionA, Buffer.alloc(png.length, 65)), 422);
    await assertError(await upload(uploadUrl, sessionA, png.subarray(0, -1)), 422);
    const uploads = await Promise.all([upload(uploadUrl, sessionA, png), upload(uploadUrl, sessionA, png)]);
    assert.deepEqual(uploads.map((response) => response.status).sort(), [200, 409]);

    const stored = await fetch(`${baseUrl}${pathA}/${assetId}/view`, { headers: sessionA });
    assert.equal(stored.status, 200);
    assert.equal(stored.headers.get('content-type'), 'image/png');
    assert.equal(stored.headers.get('cache-control'), 'private, no-store');
    assert.deepEqual(Buffer.from(await stored.arrayBuffer()), png);
    const audit = await prisma.auditEvent.findMany({
      where: { workspaceId: workspaceA, entityId: assetId },
      orderBy: { entityVersion: 'asc' },
    });
    assert.deepEqual(audit.map((event) => event.action), ['evidence.reserve', 'evidence.store']);
    const sha256 = createHash('sha256').update(png).digest('hex');
    assert.deepEqual(audit[1].after, { status: 'READY', mime: 'image/png', byteLength: png.length, sha256 });

    await prisma.membership.update({
      where: { workspaceId_userId: { workspaceId: workspaceA, userId: userA.id } },
      data: { revokedAt: new Date() },
    });
    await assertError(await fetch(`${baseUrl}${pathA}/${assetId}/view`, { headers: sessionA }), 403);
  });

  await t.test('the fallback rate limit groups distinct asset IDs by route', async () => {
    const { RedisService } = await import('../src/lib/redis.service');
    const unavailable = t.mock.getter(app.get(RedisService), 'readyClient', () => undefined);
    try {
      for (let i = 0; i < 30; i++) {
        const response = await fetch(`${baseUrl}${pathB}/${randomUUID()}/view`, { headers: sessionB });
        await assertError(response, 404);
      }
      const throttled = await fetch(`${baseUrl}${pathB}/${randomUUID()}/view`, { headers: sessionB });
      await assertError(throttled, 429);
      assert.equal(throttled.headers.get('x-ratelimit-remaining'), '0');
      assert.ok(throttled.headers.get('retry-after'));
    } finally {
      unavailable.mock.restore();
    }
  });
});
