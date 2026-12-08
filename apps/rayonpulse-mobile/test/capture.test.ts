/// <reference types="node" />

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Photo } from '@portfolio/mobile';
import { decisionsFor, prepareCapture, recordOperation, recordUpload, type CaptureDraft } from '../src/lib/capture.ts';

const localPhoto: Photo = {
  id: 'local-photo', mime: 'image/jpeg', byteLength: 4000, width: 800, height: 600, orientation: 6,
};
const time = '2026-12-08T11:00:00.000Z';

test('offline draft resumes the same capture key, coverage and upload reservation after restart', () => {
  const draft: CaptureDraft = { pending: prepareCapture(localPhoto, 'stable-attempt', time, 'PARTIAL') };
  const checkpoint = recordUpload(draft, 'stable-attempt', { reservation: { id: 'asset' } });
  const restored: CaptureDraft = JSON.parse(JSON.stringify(checkpoint));
  assert.deepEqual(restored.pending, checkpoint.pending);
  assert.equal(restored.pending?.key, 'stable-attempt');
  assert.equal(restored.lastVerified, undefined);
  assert.equal(restored.operationId, undefined);
});

test('verified upload and accepted operation survive restart independently of the next photo', () => {
  const draft: CaptureDraft = { pending: prepareCapture(localPhoto, 'stable-attempt', time, 'PARTIAL') };
  const verified = recordUpload(draft, 'stable-attempt', { verified: { id: 'asset', sha256: 'a'.repeat(64) } });
  assert.equal(verified.pending?.photo.id, localPhoto.id);
  assert.equal(verified.lastVerified?.assetId, 'asset');
  const restored: CaptureDraft = JSON.parse(JSON.stringify(recordOperation(verified, 'stable-attempt', 'audit')));
  assert.equal(restored.pending, undefined);
  assert.equal(restored.operationId, 'audit');
  const next = { ...restored, pending: prepareCapture({ ...localPhoto, id: 'retake' }, 'fresh-key', time, 'FULL_BAY') };
  assert.equal(next.pending.photo.id, 'retake');
  assert.equal(next.lastVerified?.operationId, 'audit');
});

test('slow upload and audit responses cannot replace a newer capture', () => {
  const newer: CaptureDraft = { pending: prepareCapture(localPhoto, 'newer', time, 'FULL_BAY') };
  assert.equal(recordUpload(newer, 'superseded', { verified: { id: 'stale-asset', sha256: 'a'.repeat(64) } }), newer);
  assert.equal(recordOperation(newer, 'superseded', 'stale-audit'), newer);
});

test('review requires an explicit decision per unresolved finding and excludes unrelated choices', () => {
  const findings = [
    { id: 'price', issue: 'PRICE_MISMATCH' }, { id: 'tag', issue: 'UNREADABLE_TAG' },
    { id: 'ok', issue: 'OK' }, { id: 'resolved', issue: 'LOW_FACINGS', decision: 'CONFIRMED' },
  ];
  assert.equal(decisionsFor(findings, { price: { outcome: 'CONFIRMED' } }), null);
  assert.deepEqual(decisionsFor(findings, {
    price: { outcome: 'CONFIRMED' }, tag: { outcome: 'DISMISSED', reason: ' Photo floue. ' }, ok: { outcome: 'CONFIRMED' },
  }), [
    { findingId: 'price', outcome: 'CONFIRMED', reason: undefined },
    { findingId: 'tag', outcome: 'DISMISSED', reason: 'Photo floue.' },
  ]);
});
