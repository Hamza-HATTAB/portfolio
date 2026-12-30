import assert from 'node:assert/strict';
import { prisma } from '../lib/prisma';
import { MatrixService } from '../modules/allergenscan/matrix.service';
import { demoReplayEnabled, hostedDemoEnabled, localDemoEnabled } from './demo-config';
import { demoManifest, demoWorkspace as workspaceId, fixtureId } from './demo-manifest';
import { fixtureSha256 } from './fixture-registry';

export async function demoCounts() {
  const owned = { workspaceId, id: { startsWith: fixtureId('') } };
  const [scans, samples, audits, tasks, labels, dishes, evidence, events] = await Promise.all([
    prisma.scanRun.count({ where: { ...owned, source: 'REPLAY' } }),
    prisma.engineMention.count({ where: owned }),
    prisma.shelfAudit.count({ where: { ...owned, source: 'REPLAY' } }),
    prisma.restockTask.count({ where: owned }),
    prisma.labelRevision.count({ where: owned }),
    prisma.dishRevision.count({ where: owned }),
    prisma.evidenceAsset.count({ where: { ...owned, status: 'READY' } }),
    prisma.auditEvent.count({ where: { workspaceId, requestId: fixtureId('seed') } }),
  ]);
  return { scans, samples, audits, tasks, labels, dishes, evidence, events };
}

export async function verifyDemo(baseUrl: string) {
  const base = new URL(baseUrl);
  assert.ok(
    hostedDemoEnabled() || ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname),
    'Verification requires a local API or ALLOW_HOSTED_DEMO=true',
  );
  assert.ok(demoReplayEnabled(), 'Demo replay is disabled');
  const request = (path: string, options?: RequestInit) => fetch(new URL(path, base), {
    ...options, redirect: 'error', signal: AbortSignal.timeout(8000),
  });
  const login = await request('/v1/auth/dev-session', { method: 'POST' });
  assert.equal(login.status, 200, 'Demo login failed. Check demo configuration.');
  const session = await login.json();
  assert.equal(session.workspaceId, workspaceId);
  assert.equal(session.role, localDemoEnabled() ? 'MANAGER' : 'OPERATOR');
  const cookie = login.headers.get('set-cookie')?.split(';')[0];
  assert.ok(cookie, 'Demo login did not provide a session');
  for (const entry of demoManifest().assets) {
    const response = await request(`/v1/workspaces/${workspaceId}/assets/${fixtureId(entry.key)}/view`, { headers: { Cookie: cookie } });
    assert.equal(response.status, 200, `Evidence could not be retrieved for ${entry.key}`);
    assert.equal(response.headers.get('content-type'), 'image/png');
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(fixtureSha256(bytes), entry.sha256);
    assert.equal(response.headers.get('x-evidence-sha256'), entry.sha256);
    const stored = await prisma.evidenceAsset.findUniqueOrThrow({ where: { workspaceId, id: fixtureId(entry.key) } });
    assert.equal(stored.byteLength, bytes.length);
    assert.equal(stored.product, entry.product);
    assert.ok(stored.width && stored.height);
  }
  const counts = await demoCounts();
  assert.equal(counts.scans, 14);
  assert.ok(counts.samples >= 70 && counts.tasks >= 12 && counts.labels >= 4 && counts.evidence >= 4 && counts.events >= 1);
  assert.ok(await prisma.siteAudit.count({ where: { workspaceId, id: { startsWith: fixtureId('scan-') }, status: 'VALID' } }) >= 8);
  const matrix = await new MatrixService().getMatrix(workspaceId, fixtureId('lyon-kitchen'), {});
  assert.equal(matrix.categories.length, 14);
  assert.ok(matrix.items.some(row => row.status === 'REVIEW_REQUIRED'));
  return counts;
}
