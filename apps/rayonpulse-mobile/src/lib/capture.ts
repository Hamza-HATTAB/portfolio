import type { Photo, UploadState } from '@portfolio/mobile';

export type Coverage = 'FULL_BAY' | 'PARTIAL';
export type PendingCapture = {
  photo: Photo;
  key: string;
  capturedAt: string;
  coverage: Coverage;
  upload: UploadState;
  enqueuing?: boolean;
};

export type VerifiedCapture = {
  assetId: string;
  sha256: string;
  capturedAt: string;
  operationId?: string;
};

export type CaptureDraft = { pending?: PendingCapture; lastVerified?: VerifiedCapture; operationId?: string };

export function prepareCapture(photo: Photo, key: string, capturedAt: string, coverage: Coverage): PendingCapture {
  return { photo, key, capturedAt, coverage, upload: {} };
}

export function updateCapture(draft: CaptureDraft, key: string, update: (pending: PendingCapture) => CaptureDraft) {
  return draft.pending?.key === key ? update(draft.pending) : draft;
}

export function recordUpload(draft: CaptureDraft, key: string, upload: UploadState) {
  return updateCapture(draft, key, (pending) => ({
    ...draft, pending: { ...pending, upload },
    lastVerified: upload.verified ? {
      assetId: upload.verified.id, sha256: upload.verified.sha256, capturedAt: pending.capturedAt,
    } : draft.lastVerified,
  }));
}

export function recordOperation(draft: CaptureDraft, key: string, operationId: string) {
  return updateCapture(draft, key, () => ({
    operationId,
    lastVerified: draft.lastVerified && { ...draft.lastVerified, operationId },
  }));
}

export type FindingDecision = { outcome: 'CONFIRMED' | 'DISMISSED'; reason?: string };

export function decisionsFor(findings: { id: string; issue: string; decision?: string | null }[],
  choices: Record<string, FindingDecision>) {
  const unresolved = findings.filter(({ issue, decision }) => issue !== 'OK' && !decision);
  if (!unresolved.length || !unresolved.every(({ id }) => choices[id])) return null;
  return unresolved.map(({ id }) => ({
    findingId: id, outcome: choices[id].outcome, reason: choices[id].reason?.trim() || undefined,
  }));
}
