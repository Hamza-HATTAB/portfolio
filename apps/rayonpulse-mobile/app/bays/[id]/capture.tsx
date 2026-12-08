import { useLocalSearchParams, router } from 'expo-router';
import { useRef, useState } from 'react';
import {
  Button, Copy, Feedback, LocalPhoto, Page, Panel, Row, ServerPhoto, Stamp, Status, messageFor, newOperationKey, pathId,
  pickPhoto, removePhoto, uploadPhoto, useDraft, useRequest, useWorkspace, type Enqueued,
} from '@portfolio/mobile';
import { localKey } from '@/src/lib/platformStorage';
import { prepareCapture, recordOperation, recordUpload, updateCapture, type CaptureDraft, type Coverage } from '@/src/lib/capture';

export default function CaptureRoute() {
  const { id, bay, zone } = useLocalSearchParams<{ id: string; bay?: string; zone?: string }>();
  return <Capture key={id} id={id} bay={bay} zone={zone} />;
}

function Capture({ id, bay, zone }: { id: string; bay?: string; zone?: string }) {
  const { session, client } = useWorkspace();
  const draft = useDraft<CaptureDraft>(localKey(session, 'capture', id), {});
  const { pending, lastVerified } = draft.state;
  const request = useRequest();
  const [coverage, setCoverage] = useState<Coverage>('PARTIAL');
  const [phase, setPhase] = useState<'picking' | 'sending'>();
  const [verifiedPreview, setVerifiedPreview] = useState<string>();
  const [error, setError] = useState('');
  const picking = useRef(false);
  const submitting = useRef(false);

  async function pick(source: 'camera' | 'gallery') {
    if (picking.current) return;
    picking.current = true;
    const signal = request.start();
    setError('');
    setPhase('picking');
    try {
      const photo = await pickPhoto(source);
      if (!photo) return;
      if (signal.aborted) { await removePhoto(photo); return; }
      const next = prepareCapture(photo, newOperationKey(), new Date().toISOString(), pending?.coverage ?? coverage);
      await draft.update((previous) => ({ ...previous, pending: next }));
      if (pending) void removePhoto(pending.photo).catch(() => undefined);
    } catch (problem) {
      if (!signal.aborted) setError(messageFor(problem));
    } finally {
      picking.current = false;
      setPhase((value) => value === 'picking' ? undefined : value);
    }
  }

  async function send() {
    if (!pending || submitting.current) return;
    submitting.current = true;
    const signal = request.start();
    setPhase('sending');
    setError('');
    try {
      await draft.persist();
      const asset = await uploadPhoto(client, 'rayon', pending.photo, pending.upload, async (upload) => {
        signal.throwIfAborted();
        await draft.update((previous) => recordUpload(previous, pending.key, upload));
      }, signal);
      signal.throwIfAborted();
      await draft.update((previous) => updateCapture(previous, pending.key,
        (current) => ({ ...previous, pending: { ...current, enqueuing: true } })));
      const { data } = await client.send<Enqueued>(`/rayon/bays/${pathId(id)}/audits`, 'POST', {
        assetId: asset.id, capturedAt: pending.capturedAt, coverage: pending.coverage,
      }, { 'Idempotency-Key': pending.key }, signal);
      signal.throwIfAborted();
      await draft.update((previous) => recordOperation(previous, pending.key, data.id));
      void removePhoto(pending.photo).catch(() => undefined);
    } catch (problem) {
      if (!signal.aborted) setError(messageFor(problem));
    } finally {
      submitting.current = false;
      setPhase((value) => value === 'sending' ? undefined : value);
    }
  }

  function chooseCoverage(next: Coverage) {
    setCoverage(next);
    if (pending && !pending.enqueuing) void draft.update((previous) => updateCapture(previous, pending.key,
      (current) => ({ ...previous, pending: { ...current, coverage: next } }))).catch(() => undefined);
  }

  return <Page title={bay ?? 'Capture du rayon'}>
    <Feedback loading={!draft.ready && !draft.storageError} error={draft.storageError || error} />
    {draft.ready && <Panel title={pending ? 'Photo locale en attente' : 'Nouvelle photo'}>
      {pending && <LocalPhoto key={pending.photo.id} photo={pending.photo} label="Photo locale du rayon" />}
      <Row>
        <Button label={pending ? 'Reprendre la photo' : 'Appareil photo'} disabled={phase === 'picking'} onPress={() => void pick('camera')} />
        <Button label="Ouvrir la galerie" disabled={phase === 'picking'} onPress={() => void pick('gallery')} />
      </Row>
      <Copy>Partie du rayon visible sur la photo</Copy>
      <Row>
        <Button label="Rayon entier" selected={(pending?.coverage ?? coverage) === 'FULL_BAY'} disabled={!!phase || pending?.enqueuing}
          onPress={() => chooseCoverage('FULL_BAY')} />
        <Button label="Vue partielle" selected={(pending?.coverage ?? coverage) === 'PARTIAL'} disabled={!!phase || pending?.enqueuing}
          onPress={() => chooseCoverage('PARTIAL')} />
      </Row>
      {pending && <Button label={phase === 'sending' ? 'Envoi en cours…' : 'Envoyer pour analyse'}
        primary disabled={!!phase} onPress={() => void send()} />}
    </Panel>}
    <Panel title="Dernier envoi vérifié">
      {lastVerified ? <>
        <Status state="READY">Photo reçue par le serveur</Status>
        <Stamp value={lastVerified.capturedAt} zone={zone} />
        <Copy selectable muted>{lastVerified.sha256}</Copy>
        <Button label={verifiedPreview === lastVerified.assetId ? 'Masquer la photo vérifiée' : 'Afficher la photo vérifiée'}
          onPress={() => setVerifiedPreview(verifiedPreview === lastVerified.assetId ? undefined : lastVerified.assetId)} />
        {verifiedPreview === lastVerified.assetId &&
          <ServerPhoto id={lastVerified.assetId} label="Dernière photo vérifiée du rayon" />}
        {lastVerified.operationId && <Button label="Ouvrir l’audit" onPress={() => router.push({
          pathname: '/audits/[id]', params: { id: lastVerified.operationId! },
        })} />}
      </> : <Copy muted>Aucun envoi vérifié pour ce rayon.</Copy>}
    </Panel>
  </Page>;
}
