/// <reference types="node" />

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { jpegOrientation } from '../../../packages/mobile/src/orientation.ts';
import { isCurrentRevision, reclassify, signPayload, toFrenchSections, wholeImage, type ReviewDraft } from '../src/lib/review.ts';

const evidence = [{ id: 'sesame', basis: 'LEXICAL_MATCH' }, { id: 'sulfites', basis: 'SULPHITE_THRESHOLD_UNRESOLVED' }];
const draft: ReviewDraft = {
  sections: toFrenchSections({ ingredientsTextFr: 'Sésame, émulsifiant.', precautionaryTextFr: 'Traces de soja.' }),
  correctionReason: '', dateWording: 'À consommer de préférence avant fin 09/2027',
  decisions: { sesame: { decision: 'CONFIRMED', reason: '' }, sulfites: { decision: 'DISMISSED', reason: 'Seuil vérifié.' } },
  dateDecision: 'ACCEPTED', dateReason: '',
};

test('reclassifying a selected occurrence preserves original French spelling and leaves the other occurrence intact', () => {
  const sections = toFrenchSections({ otherTextFr: 'Soja. Sésame. Soja.', precautionaryTextFr: 'Peut contenir du lait.' });
  assert.deepEqual(reclassify(sections, 'otherTextFr', 'PRECAUTIONARY', 'Soja', 14), {
    ingredientsTextFr: '', otherTextFr: 'Soja. Sésame. .', precautionaryTextFr: 'Peut contenir du lait.\nSoja',
  });
});

test('uncertain evidence or date stays in draft and cannot sign', () => {
  assert.equal(signPayload({ ...draft, decisions: { ...draft.decisions, sesame: { decision: 'UNRESOLVED', reason: 'Flou.' } } },
    evidence, 'DDM'), null);
  assert.equal(signPayload({ ...draft, dateDecision: 'UNRESOLVED' }, evidence, 'DDM'), null);
  assert.equal(signPayload(draft, evidence, 'UNREADABLE'), null);
});

test('evidence overrides, sulphite caveats and dates marked sans objet require reasons', () => {
  assert.equal(signPayload({ ...draft, decisions: { ...draft.decisions, sulfites: { decision: 'CONFIRMED', reason: '' } } },
    evidence, 'DDM'), null);
  assert.equal(signPayload({ ...draft, decisions: { ...draft.decisions, sesame: { decision: 'DISMISSED', reason: '' } } },
    evidence, 'DDM'), null);
  assert.equal(signPayload({ ...draft, dateDecision: 'NOT_APPLICABLE' }, evidence, 'UNREADABLE'), null);
});

test('offline signing intent can be restored and submitted only against the current revision and ETag', () => {
  const reference = { id: 'r1', version: 1, etag: '"1"' };
  const signIntent = signPayload(draft, evidence, 'DDM');
  assert.ok(signIntent);
  const restored = JSON.parse(JSON.stringify({ ...draft, signIntent }));
  assert.equal(restored.dateWording, draft.dateWording);
  assert.deepEqual(restored.signIntent.decisions[1], { evidenceId: 'sulfites', decision: 'DISMISSED', reason: 'Seuil vérifié.' });
  assert.equal('reviewerInitials' in restored.signIntent, false);
  assert.equal(isCurrentRevision(reference, null, null), false);
  assert.equal(isCurrentRevision(reference, { id: 'r2', version: 1 }, '"1"'), false);
  assert.equal(isCurrentRevision(reference, { id: 'r1', version: 2 }, '"2"'), false);
  assert.equal(isCurrentRevision(reference, reference, null), false);
  assert.equal(isCurrentRevision(reference, reference, '"1"'), true);
});

test('each dedicated photo identifies its displayed extent in normalized coordinates', () => {
  assert.deepEqual(wholeImage, { x: 0, y: 0, w: 1, h: 1 });
});

test('JPEG orientation retains a portrait rotation and tolerates truncated metadata', () => {
  const jpeg = Uint8Array.from(Buffer.from(
    'ffd8ffe1002245786966000049492a0008000000010012010300010000000600000000000000ffd9', 'hex',
  ));
  assert.equal(jpegOrientation(jpeg), 6);
  assert.equal(jpegOrientation(jpeg.slice(0, 20)), null);
});
