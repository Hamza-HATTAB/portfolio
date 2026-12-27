import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { demoStack, eventually, expectJson } from './fixtures/demo-stack';

test('provider-free replay uses HTTP, outbox, worker, domain findings, SSE and review', { timeout: 90_000 }, async t => {
  const { api, prisma } = await demoStack(t, 'DEMO_REPLAY', true);
  const run = async (scenario: string) => {
    const headers = { 'Idempotency-Key': randomUUID() };
    const path = `/demo/scenarios/${scenario}`;
    const accepted = await expectJson(await api(path, { method: 'POST', headers }), 202);
    const retry = await expectJson(await api(path, { method: 'POST', headers }), 202);
    assert.equal(retry.id, accepted.id);
    return accepted;
  };
  const status = ({ statusUrl }: { statusUrl: string }) => statusUrl.replace('/v1/workspaces/legacy-demo', '');
  const visibility = await run('visibility');
  const scan = await eventually(async () => expectJson(await api(status(visibility))), result => result.status === 'COMPLETE');
  assert.equal(scan.source, 'REPLAY');
  assert.ok(scan.metrics[0].successful > 0);
  const samples = await expectJson(await api(`${status(visibility)}/samples`));
  assert.ok(samples.every((sample: any) => sample.answerText && sample.citations.length && sample.costMicroEur === '0'));
  assert.ok(samples.every((sample: any) => sample.citations.every((citation: any) =>
    sample.answerText.slice(citation.answerStart, citation.answerEnd).trim().length > 0)));
  const patch = await expectJson(await api(`${status(visibility)}/pages/${scan.pages[0].id}/patch`));
  assert.ok(patch.exportable && patch.operations.length);
  assert.equal(await prisma.providerAttempt.count({ where: { operationId: visibility.id } }), 0);
  const events = await (await api(`${status(visibility)}/events`)).text();
  assert.match(events, /event:\s*completed/);
  assert.match(events, /"source":"REPLAY"/);

  const full = await run('shelf-full');
  const partial = await run('shelf-partial');
  const waitShelf = (operation: { statusUrl: string }) =>
    eventually(async () => expectJson(await api(status(operation))), result => result.extractionStatus === 'COMPLETE');
  const [fullAudit, partialAudit] = await Promise.all([waitShelf(full), waitShelf(partial)]);
  assert.equal(fullAudit.source, 'REPLAY');
  assert.equal(fullAudit.capturedAt, '2026-12-01T09:00:00.000Z');
  assert.ok(fullAudit.findings.some((finding: any) => finding.issue === 'NOT_OBSERVED'));
  assert.ok(!partialAudit.findings.some((finding: any) => finding.issue === 'NOT_OBSERVED'));
  const price = fullAudit.findings.find((finding: any) => finding.issue === 'PRICE_MISMATCH');
  assert.equal(price.expectedCents, 349);
  assert.equal(price.actualCents, 399);
  const review = await expectJson(await api(`${status(full)}/reviews`, {
    method: 'POST', headers: { 'Idempotency-Key': randomUUID(), 'If-Match': `"${fullAudit.version}"` },
    body: JSON.stringify({ decisions: fullAudit.findings.filter((finding: any) => finding.issue !== 'OK').map((finding: any) =>
      ({ findingId: finding.id, outcome: finding.id === price.id ? 'CONFIRMED' : 'DISMISSED' })) }),
  }));
  const path = `/rayon/tasks/${review.tasks[0].id}`;
  const patchTask = (body: object) => api(path, { method: 'PATCH', body: JSON.stringify(body) });
  await expectJson(await patchTask({ status: 'DONE', resolution: 'Étiquette changée' }), 409);
  const me = await expectJson(await api('/me'));
  assert.equal((await expectJson(await patchTask({ status: 'ASSIGNED', assigneeId: me.userId }))).status, 'ASSIGNED');
  assert.equal((await expectJson(await patchTask({ status: 'DONE', resolution: 'Étiquette changée' }))).status, 'DONE');

  await expectJson(await api('/rayon/bays/demo-v1-bay-a04/audits', {
    method: 'POST', headers: { 'Idempotency-Key': randomUUID() },
    body: JSON.stringify({ assetId: 'demo-v1-label', capturedAt: fullAudit.capturedAt, coverage: 'PARTIAL' }),
  }), 400);
  const brioche = await run('brioche');
  const label = await eventually(async () => expectJson(await api(status(brioche))), result => result.scan.extractionStatus === 'COMPLETE');
  assert.equal(label.scan.source, 'REPLAY');
  assert.ok(label.evidence.some((evidence: any) => evidence.category === 'MILK' && evidence.originalQuote));
  const signedLabel = await expectJson(await api(`/allergen/label-revisions/${label.currentRevision.id}/sign`, {
    method: 'POST', headers: { 'If-Match': `"${label.currentRevision.version}"` },
    body: JSON.stringify({
      decisions: label.evidence.map((e: any) => ({ evidenceId: e.id, decision: 'CONFIRMED' })),
      dateDecision: 'ACCEPTED',
    }),
  }));
  const correction = { correctedSections: signedLabel.correctedSections, reason: 'Vérification du lot',
    baseRevision: { id: signedLabel.id, version: signedLabel.version } };
  const correct = () => api(`${status(brioche)}/revisions`, { method: 'POST', body: JSON.stringify(correction) });
  const corrections = await Promise.all([correct(), correct()]);
  assert.deepEqual(corrections.map(response => response.status).sort(), [201, 412]);
  await eventually(async () => expectJson(await api('/overview/telemetry')), result => !!result.workerHeartbeat);
});
