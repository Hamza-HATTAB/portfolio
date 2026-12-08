import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import {
  Button, Copy, Feedback, LocalPhoto, Page, Panel, Row, Status, messageFor, newOperationKey, pathId, pickPhoto,
  removePhoto, uploadPhoto, useDraft, useRequest, useWorkspace, type Enqueued, type Photo, type UploadState,
} from '@portfolio/mobile';
import { localKey } from '@/src/lib/platformStorage';
import { photoLabels, wholeImage, type LabelPhoto, type PhotoKind } from '@/src/lib/review';

type Slot = { photo: Photo; upload: UploadState };
type LabelDraft = { photos: Partial<Record<PhotoKind, Slot>>; key?: string; operationId?: string; enqueuing?: boolean };
const kinds = Object.keys(photoLabels) as PhotoKind[];

export default function DeliveryCaptureRoute() {
  const { id, lot, product } = useLocalSearchParams<{ id: string; lot?: string; product?: string }>();
  return <Capture key={id} id={id} lot={lot} product={product} />;
}

function Capture({ id, lot, product }: { id: string; lot?: string; product?: string }) {
  const { session, client } = useWorkspace();
  const draft = useDraft<LabelDraft>(localKey(session, 'label-capture', id), { photos: {} });
  const { photos, operationId } = draft.state;
  const request = useRequest();
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const [error, setError] = useState('');

  async function pick(kind: PhotoKind, source: 'camera' | 'gallery') {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError('');
    const signal = request.start();
    const previous = photos[kind]?.photo;
    try {
      const photo = await pickPhoto(source);
      if (!photo) return;
      if (signal.aborted) { await removePhoto(photo); return; }
      if (Object.entries(photos).reduce((bytes, [slot, prior]) =>
        bytes + (slot === kind ? 0 : prior.photo.byteLength), photo.byteLength) > 14 * 1024 * 1024) {
        await removePhoto(photo);
        throw new Error('L’ensemble des photos doit tenir dans 14 Mo. Choisissez une image plus légère.');
      }
      await draft.update((state) => ({ ...state, photos: { ...state.photos, [kind]: { photo, upload: {} } } }));
      if (previous) void removePhoto(previous).catch(() => undefined);
    } catch (problem) {
      if (!signal.aborted) setError(messageFor(problem));
    } finally { working.current = false; setBusy(false); }
  }

  async function send() {
    if (working.current || !photos.INGREDIENT) return;
    working.current = true;
    setBusy(true);
    setError('');
    const signal = request.start();
    const key = draft.state.key ?? newOperationKey();
    try {
      await draft.update((state) => ({ ...state, key }));
      const sources: LabelPhoto[] = [];
      for (const kind of kinds) {
        const slot = photos[kind];
        if (!slot) continue;
        const verified = await uploadPhoto(client, 'allergen', slot.photo, slot.upload, async (upload) => {
          signal.throwIfAborted();
          await draft.update((state) => ({ ...state, photos: { ...state.photos, [kind]: { ...slot, upload } } }));
        }, signal);
        const { orientation, width, height } = slot.photo;
        sources.push({ assetId: verified.id, kind, orientation, width, height, region: wholeImage });
      }
      signal.throwIfAborted();
      await draft.update((state) => ({ ...state, enqueuing: true }));
      const { data } = await client.send<Enqueued>(`/allergen/delivery-lines/${pathId(id)}/scans`, 'POST', {
        assetId: sources[0].assetId, photos: sources,
      }, { 'Idempotency-Key': key }, signal);
      signal.throwIfAborted();
      await draft.update(() => ({ photos: {}, operationId: data.id }));
      for (const slot of Object.values(photos)) void removePhoto(slot.photo).catch(() => undefined);
    } catch (problem) {
      if (!signal.aborted) setError(messageFor(problem));
    } finally { working.current = false; setBusy(false); }
  }

  return <Page title={product ?? 'Photographier l’étiquette'}>
    {lot && <Status>Lot {lot}</Status>}
    <Copy>Cadrez chaque mention dans sa propre photo. Ajoutez les traces, le lot et la date lorsqu’ils figurent sur l’emballage.</Copy>
    <Feedback error={draft.storageError || error} loading={busy || !draft.ready && !draft.storageError} />
    {operationId && <Panel title="Dernière lecture envoyée">
      <Button label="Ouvrir la revue" onPress={() => router.push({ pathname: '/labels/[id]/review', params: { id: operationId } })} />
    </Panel>}
    {draft.ready && kinds.map((kind) => {
      const photo = photos[kind]?.photo;
      return <Panel key={kind} title={photoLabels[kind]}>
        {photo && <LocalPhoto key={photo.id} photo={photo} label={`Photo locale · ${photoLabels[kind]}`} />}
        {photos[kind]?.upload.verified && <Status state="READY">Photo vérifiée par le serveur</Status>}
        <Row>
          <Button label={`${photo ? 'Reprendre' : 'Photographier'} · ${photoLabels[kind]}`}
            disabled={busy || draft.state.enqueuing} onPress={() => void pick(kind, 'camera')} />
          <Button label={`Galerie · ${photoLabels[kind]}`} disabled={busy || draft.state.enqueuing}
            onPress={() => void pick(kind, 'gallery')} />
        </Row>
      </Panel>;
    })}
    {draft.ready && <Button label={busy ? 'Traitement en cours…' : 'Envoyer les photos pour lecture'} primary
      disabled={busy || !photos.INGREDIENT} onPress={() => void send()} />}
  </Page>;
}
