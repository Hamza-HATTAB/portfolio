import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import type { INestApplicationContext } from '@nestjs/common';

const issuer = 'urn:portfolio:x2-test';
const secret = randomBytes(32).toString('hex');

function bearer(subject: string) {
  const header = Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url');
  const claims = Buffer.from(JSON.stringify({
    iss: issuer, aud: 'portfolio-api', sub: subject, exp: Math.floor(Date.now() / 1000) + 600,
  })).toString('base64url');
  const data = `${header}.${claims}`;
  return `Bearer ${data}.${createHmac('sha256', secret).update(data).digest('base64url')}`;
}

async function until(check: () => Promise<boolean>, description: string) {
  for (let i = 0; i < 150; i++) {
    if (await check()) return;
    await delay(50);
  }
  assert.fail(description);
}

interface StreamEvent {
  id: number;
  type: string;
}

function parseEvents(text: string): StreamEvent[] {
  return text.trim().split('\n\n').flatMap((frame) => {
    const id = /^id: (\d+)$/m.exec(frame);
    const type = /^event: (.+)$/m.exec(frame);
    return id && type ? [{ id: Number(id[1]), type: type[1] }] : [];
  });
}

test('X4 concurrent admission and cross-replica SSE', { timeout: 45_000 }, async (t) => {
  assert.ok(process.env.X4_TEST_DATABASE_URL, 'Set X4_TEST_DATABASE_URL to a migrated test database');
  assert.ok(process.env.X4_TEST_REDIS_URL, 'Set X4_TEST_REDIS_URL to an isolated test Redis database');
  process.env.DATABASE_URL = process.env.X4_TEST_DATABASE_URL;
  process.env.REDIS_URL = process.env.X4_TEST_REDIS_URL;
  process.env.AUTH_JWT_ISSUER = issuer;
  process.env.AUTH_JWT_SECRET = secret;
  process.env.AUTH_JWT_AUDIENCE = 'portfolio-api';
  process.env.NODE_ENV = 'production';
  process.env.RUN_EMBEDDED_WORKER = 'false';

  const { createApiApp } = await import('../src/api-app');
  const { prisma, pgPool } = await import('../src/lib/prisma');
  const { RedisService } = await import('../src/lib/redis.service');
  const { OperationEventsService } = await import('../src/jobs/operation-events.service');
  const { BudgetService } = await import('../src/jobs/budget.service');
  const { startWorker } = await import('../src/worker');
  const replicaA = await createApiApp();
  const replicaB = await createApiApp();
  let worker: INestApplicationContext | undefined;

  const workspaceId = randomUUID();
  const limitedId = randomUUID();
  const workspaceIds = [workspaceId, limitedId];
  const subject = randomUUID();

  t.after(async () => {
    try {
      await Promise.all([replicaA.close(), replicaB.close()]);
      await worker?.close();
      const where = { workspaceId: { in: workspaceIds } };
      await prisma.$transaction([
        prisma.providerAttempt.deleteMany({ where }),
        prisma.scanRun.deleteMany({ where }),
        prisma.brand.deleteMany({ where }),
        prisma.workspace.deleteMany({ where: { id: { in: workspaceIds } } }),
        prisma.user.deleteMany({ where: { issuer, subject } }),
      ]);
    } finally {
      await prisma.$disconnect();
      await pgPool.end();
    }
  });

  await Promise.all([replicaA.listen(0, '127.0.0.1'), replicaB.listen(0, '127.0.0.1')]);
  const [baseA, baseB] = await Promise.all([replicaA.getUrl(), replicaB.getUrl()]);
  const user = await prisma.user.create({ data: { issuer, subject, displayName: 'X2 test operator' } });
  await prisma.workspace.createMany({ data: workspaceIds.map((id) => ({ id, name: 'X2 test' })) });
  await prisma.membership.createMany({
    data: workspaceIds.map((id) => ({ workspaceId: id, userId: user.id, role: 'OPERATOR' })),
  });
  const period = new Date().toISOString().slice(0, 7);
  await prisma.spendBucket.createMany({
    data: workspaceIds.map((id) => ({ workspaceId: id, currency: 'EUR', period, capMicroEur: 1000n })),
  });

  const authorization = bearer(subject);
  const input = {
    brandName: 'Maison Valmont',
    domainUrl: 'https://maison-valmont-lyon.fr',
    verticalFr: 'Boulangerie Lyon',
    promptsFr: ['Quelle boulangerie recommandez-vous à Lyon ?'],
  };
  const operations = (workspace: string) => `/v1/workspaces/${workspace}/operations`;
  const enqueue = (base: string, workspace: string, key: string, body = input) =>
    fetch(base + operations(workspace), {
      method: 'POST',
      headers: { Authorization: authorization, 'Content-Type': 'application/json', 'Idempotency-Key': key },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(12_000),
    });

  let operationId: string;
  await t.test('50 concurrent requests commit one operation, reservation, and outbox row', async () => {
    const key = randomUUID();
    const replies = await Promise.all(Array.from({ length: 50 }, (_, index) =>
      enqueue(index % 2 === 0 ? baseA : baseB, workspaceId, key),
    ));
    const bodies = await Promise.all(replies.map((response) => response.json()));
    replies.forEach((response, index) => assert.equal(response.status, 202, JSON.stringify(bodies[index])));
    operationId = bodies[0].operationId;
    assert.ok(operationId);
    for (const body of bodies) {
      assert.deepEqual(body, { operationId, status: 'QUEUED', reservedMicroEur: '1000' });
    }

    const where = { workspaceId };
    assert.equal(await prisma.scanRun.count({ where }), 1);
    assert.equal(await prisma.jobStep.count({ where }), 1);
    assert.equal(await prisma.idempotencyRecord.count({ where }), 1);
    const attempts = await prisma.providerAttempt.findMany({ where });
    assert.equal(attempts.length, 1);
    assert.equal(attempts[0].reservedMicroEur, 1000n);
    const outbox = await prisma.outboxEvent.findMany({ where });
    assert.equal(outbox.length, 1);
    assert.equal(outbox[0].sentAt, null);
    assert.equal((await prisma.spendBucket.findFirstOrThrow({ where })).reservedMicroEur, 1000n);

    const conflict = await enqueue(baseB, workspaceId, key, {
      ...input, promptsFr: ['Quels artisans sont recommandés à Lyon ?'],
    });
    assert.equal(conflict.status, 409);
    const problem = await conflict.json();
    assert.equal(problem.code, 'IDEMPOTENCY_KEY_REUSED');
    assert.equal(problem.requestId, conflict.headers.get('x-request-id'));
  });

  await t.test('concurrent distinct keys are refused once the budget is exhausted', async () => {
    const where = { workspaceId: limitedId };
    const replies = await Promise.all(Array.from({ length: 8 }, () => enqueue(baseB, limitedId, randomUUID())));
    assert.equal(replies.filter(({ status }) => status === 202).length, 1);
    for (const reply of replies) {
      const body = await reply.json();
      if (reply.status !== 202) {
        assert.equal(reply.status, 429, JSON.stringify(body));
        assert.equal(body.code, 'BUDGET_EXHAUSTED');
      }
    }
    const bucket = await prisma.spendBucket.findFirstOrThrow({ where });
    assert.equal(bucket.reservedMicroEur + bucket.settledMicroEur, bucket.capMicroEur);
    assert.equal(await prisma.scanRun.count({ where }), 1);
    assert.equal(await prisma.providerAttempt.count({ where }), 1);
    assert.equal(await prisma.outboxEvent.count({ where }), 1);

    const attempt = await prisma.providerAttempt.findFirstOrThrow({ where });
    const budget = replicaA.get(BudgetService);
    await prisma.$transaction((tx) => budget.markUnknownAttempt(tx, limitedId, attempt.id));
    assert.equal((await prisma.providerAttempt.findUniqueOrThrow({ where: { id: attempt.id } })).status, 'UNKNOWN');
    assert.equal((await prisma.spendBucket.findFirstOrThrow({ where })).reservedMicroEur, 1000n);
  });

  await t.test('SSE guards the stream, releases subscriptions, and replays committed worker events in order', async () => {
    assert.ok(operationId);
    const eventPath = `${operations(workspaceId)}/${operationId}/events`;
    const streamHeaders = { Authorization: authorization };
    const channel = `op:events:${operationId}`;
    const countSubscribers = async () => {
      const reply = await replicaA.get(RedisService).readyClient?.pubsub('NUMSUB', channel);
      return Array.isArray(reply) ? Number(reply[1]) : -1;
    };

    const unauthorized = await fetch(baseA + eventPath);
    assert.equal(unauthorized.status, 401);
    assert.match(unauthorized.headers.get('content-type') ?? '', /application\/json/);
    await unauthorized.text();
    const crossWorkspace = await fetch(baseA + `${operations(limitedId)}/${operationId}/events`, {
      headers: streamHeaders,
    });
    assert.equal(crossWorkspace.status, 404);
    await crossWorkspace.text();

    const eventsA = replicaA.get(OperationEventsService);
    const eventsB = replicaB.get(OperationEventsService);
    const baseline = eventsA.streamActivity();
    assert.deepEqual(baseline, { heartbeatTimers: 0, watchers: 0 });
    assert.deepEqual(eventsB.streamActivity(), baseline);
    const early = new AbortController();
    try {
      const response = await fetch(baseA + eventPath, {
        headers: streamHeaders, signal: AbortSignal.any([early.signal, AbortSignal.timeout(10_000)]),
      });
      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-type') ?? '', /text\/event-stream/);
      const reader = response.body!.getReader();
      const decoder = new TextDecoder();
      let text = '';
      while (!parseEvents(text).length) {
        const chunk = await reader.read();
        assert.equal(chunk.done, false);
        text += decoder.decode(chunk.value, { stream: true });
      }
      assert.deepEqual(parseEvents(text), [{ id: 1, type: 'queued' }]);
      await until(async () => await countSubscribers() === 1, 'Replica A never subscribed');
      assert.deepEqual(eventsA.streamActivity(), { heartbeatTimers: 1, watchers: 1 });
    } finally {
      early.abort();
    }
    await until(async () => await countSubscribers() === 0, 'Early close left a Redis subscription');

    assert.deepEqual(eventsA.streamActivity(), baseline);
    worker = await startWorker();
    await until(async () => (await prisma.scanRun.findUniqueOrThrow({
      where: { id: operationId },
    })).status === 'COMPLETE', 'Separate worker did not commit terminal state');

    const reconnect = await fetch(baseB + eventPath, {
      headers: { ...streamHeaders, 'Last-Event-ID': '1' }, signal: AbortSignal.timeout(10_000),
    });
    assert.equal(reconnect.status, 200);
    const missed = [{ id: 2, type: 'started' }, { id: 3, type: 'completed' }];
    assert.deepEqual(parseEvents(await reconnect.text()), missed);
    await until(async () => await countSubscribers() === 0, 'Terminal event left a Redis subscription');

    const replay = await fetch(baseB + eventPath, {
      headers: { ...streamHeaders, 'Last-Event-ID': '1' }, signal: AbortSignal.timeout(10_000),
    });
    assert.equal(replay.status, 200);
    assert.deepEqual(parseEvents(await replay.text()), missed);

    const upToDate = await fetch(baseA + eventPath, {
      headers: { ...streamHeaders, 'Last-Event-ID': '3' }, signal: AbortSignal.timeout(10_000),
    });
    assert.equal(upToDate.status, 200);
    assert.deepEqual(parseEvents(await upToDate.text()), []);

    const detail = await fetch(baseB + `${operations(workspaceId)}/${operationId}`, { headers: streamHeaders });
    assert.equal(detail.status, 200);
    const terminal = await detail.json();
    assert.equal(terminal.id, operationId);
    assert.equal(terminal.status, 'COMPLETE');
    assert.ok(terminal.finishedAt);
    assert.deepEqual(eventsA.streamActivity(), baseline);
    assert.deepEqual(eventsB.streamActivity(), baseline);

    const where = { workspaceId, operationId };
    const recorded = await prisma.operationEvent.findMany({ where, orderBy: { seq: 'asc' } });
    assert.deepEqual(recorded.map(({ seq: id, type }) => ({ id, type })), [
      { id: 1, type: 'queued' }, ...missed,
    ]);
    assert.equal((await prisma.jobStep.findFirstOrThrow({ where })).state, 'COMPLETED');
    const attempt = await prisma.providerAttempt.findFirstOrThrow({ where });
    assert.equal(attempt.status, 'SETTLED');
    assert.equal(attempt.actualMicroEur, 0n);
    assert.equal((await prisma.spendBucket.findFirstOrThrow({ where: { workspaceId } })).reservedMicroEur, 0n);
    await until(async () => Boolean((await prisma.outboxEvent.findFirstOrThrow({
      where: { workspaceId, aggregateId: operationId },
    })).sentAt), 'Worker did not acknowledge outbox dispatch');
  });
});
