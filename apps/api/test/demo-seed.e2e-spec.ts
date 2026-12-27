import assert from 'node:assert/strict';
import { test } from 'node:test';
import { demoStack, expectJson } from './fixtures/demo-stack';

test('demo seed is repeatable and serves verified evidence and authenticated telemetry', { timeout: 90_000 }, async t => {
  const { prisma, seedDemo, api, origin } = await demoStack(t, 'DEMO_SEED');
  const { demoCounts, verifyDemo } = await import('../src/demo/demo-verify');
  const before = await demoCounts();
  await seedDemo();
  assert.deepEqual(await demoCounts(), before);
  assert.deepEqual(await verifyDemo(origin), before);

  const identity = await expectJson(await api('/me'));
  assert.equal(identity.role, 'MANAGER');
  assert.equal(identity.demo, true);
  assert.ok(identity.capabilities.replay);
  assert.equal(await prisma.membership.count({ where: { userId: identity.userId, workspaceId: { not: 'legacy-demo' } } }), 0);
  const managerLogin = await fetch(origin + '/v1/auth/dev-session', { method: 'POST', body: '{"role":"OWNER"}',
    headers: { 'Content-Type': 'application/json' } });
  assert.equal((await expectJson(managerLogin)).role, 'MANAGER');
  const operatorLogin = await fetch(origin + '/v1/auth/dev-session/operator', { method: 'POST' });
  assert.equal((await expectJson(operatorLogin)).role, 'OPERATOR');
  assert.equal(await prisma.auditEvent.count({ where: { workspaceId: 'legacy-demo', actorId: identity.userId, action: 'membership.grant' } }), 1);

  const { AuthService } = await import('../src/auth/auth.service');
  const cookie = managerLogin.headers.get('set-cookie')!.split(';')[0];
  const token = cookie.slice(cookie.indexOf('=') + 1);
  assert.equal((await new AuthService().session(token))?.id, identity.userId);
  await prisma.membership.update({
    where: { workspaceId_userId: { workspaceId: 'legacy-demo', userId: identity.userId } }, data: { revokedAt: new Date() },
  });
  try {
    await expectJson(await api('/me'), 403);
    await expectJson(await fetch(origin + '/v1/auth/dev-session', { method: 'POST' }), 403);
  } finally {
    await prisma.membership.update({
      where: { workspaceId_userId: { workspaceId: 'legacy-demo', userId: identity.userId } }, data: { revokedAt: null },
    });
  }

  const telemetry = await expectJson(await api('/overview/telemetry'));
  assert.ok(telemetry.evidenceFiles >= 4);
  assert.ok(telemetry.auditEvents > 0);
  const activity = await expectJson(await api('/overview/activity'));
  assert.ok(activity.items.some((event: { action: string }) => event.action.length > 0));
  assert.ok(activity.items.every((event: object) => !('after' in event) && !('requestId' in event)));
  const spend = await expectJson(await api('/overview/spend'));
  assert.equal(spend.product, 'geo');
  assert.equal(typeof spend.buckets[0].reservedMicroEur, 'string');
  assert.equal((await fetch(origin + '/v1/workspaces/legacy-demo/overview/telemetry')).status, 401);
});
