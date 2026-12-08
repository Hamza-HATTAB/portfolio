import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import {
  ApiError, Button, Copy, Feedback, Field, Page, Panel, Row, Status,
  messageFor, pathId, useDraft, useRequest, useResource, useWorkspace,
} from '@portfolio/mobile';
import { localKey } from '@/src/lib/platformStorage';
import {
  isCurrentRevision, reclassify, sectionFields, signPayload, toFrenchSections,
  type DateDecision, type EvidenceDecision, type ReviewDraft, type Section,
} from '@/src/lib/review';
import { labelStates, sections, type ScanDetail } from '@/src/lib/types';
import { LabelIdentity, LabelPhotos, LabelText } from '@/src/screens/label';

const poll = ({ data }: { data: ScanDetail }) => ['QUEUED', 'RUNNING'].includes(data.scan.extractionStatus);
const sectionNames = Object.keys(sectionFields) as Section[];
const choices = {
  CONFIRMED: 'Confirmer', DISMISSED: 'Écarter', UNRESOLVED: 'Incertain',
} as const;
const dateDecisions = {
  ACCEPTED: 'Date vérifiée', NOT_APPLICABLE: 'Sans objet', UNRESOLVED: 'Date incertaine',
} as const;

export default function ReviewRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ReviewScreen key={id} id={id} />;
}

function ReviewScreen({ id }: { id: string }) {
  const { session, client } = useWorkspace();
  const load = useCallback((signal: AbortSignal) => client.get<ScanDetail>(`/allergen/scans/${pathId(id)}`, signal), [client, id]);
  const { data, error, loading, refresh } = useResource(load, poll, localKey(session, 'scan', id));
  return <Page title="Revue de l’étiquette">
    <Feedback error={error} loading={loading} retry={refresh} />
    {data && <>
      <LabelIdentity scan={data.data.scan} />
      <Row>
        <Button label="Historique des révisions" onPress={() => router.push({ pathname: '/labels/[id]/history', params: { id } })} />
        {data.data.scan.extractionStatus === 'FAILED' && <Button label="Reprendre les photos" onPress={() => router.push({
          pathname: '/deliveries/[id]/capture', params: { id: data.data.scan.deliveryLine.id, lot: data.data.scan.deliveryLine.lotCode },
        })} />}
      </Row>
      <LabelPhotos scan={data.data.scan} />
      <Panel title="Transcription d’origine"><LabelText value={data.data.scan.rawSections} />
        {data.data.scan.dateWording && <Copy selectable>{data.data.scan.dateWording}</Copy>}
      </Panel>
      {data.data.currentRevision && <RevisionForm key={`${data.data.currentRevision.id}:${data.data.currentRevision.version}`}
        detail={data.data} etag={data.etag} refresh={refresh} />}
    </>}
  </Page>;
}

function RevisionForm({ detail: { scan, currentRevision, evidence }, etag, refresh }:
  { detail: ScanDetail; etag: string | null; refresh: () => void }) {
  const revision = currentRevision!;
  const { session, client } = useWorkspace();
  const baseline = toFrenchSections(revision.correctedSections);
  const draft = useDraft<ReviewDraft>(localKey(session, 'review', revision.id, String(revision.version)), {
    sections: baseline, dateWording: revision.dateWording ?? '', decisions: {}, correctionReason: '', dateReason: '',
  });
  const form = draft.state;
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [outdated, setOutdated] = useState(false);
  const working = useRef(false);
  const request = useRequest();
  const canCorrect = ['OWNER', 'MANAGER', 'OPERATOR', 'REVIEWER'].includes(session.role);
  const canSign = ['OWNER', 'MANAGER', 'REVIEWER'].includes(session.role) && revision.status === 'DRAFT';
  const changed = sectionNames.some((section) => form.sections[sectionFields[section]] !== baseline[sectionFields[section]])
    || form.dateWording !== (revision.dateWording ?? '');
  const payload = signPayload(form, evidence, revision.dateKind);

  function edit(update: (previous: ReviewDraft) => ReviewDraft) {
    void draft.update((previous) => ({ ...update(previous), signIntent: undefined })).catch(() => undefined);
  }

  async function submit(mode: 'correct' | 'sign') {
    if (!etag || working.current || (mode === 'sign' && !payload)) return;
    working.current = true;
    const signal = request.start();
    setBusy(true);
    setFailure('');
    try {
      if (mode === 'sign') await draft.update((previous) => ({ ...previous, signIntent: payload! }));
      else await draft.persist();
      const fresh = await client.get<ScanDetail>(`/allergen/scans/${pathId(scan.id)}`, signal);
      if (!isCurrentRevision({ id: revision.id, version: revision.version, etag }, fresh.data.currentRevision, fresh.etag)) {
        throw new ApiError(412, 'La révision a changé.');
      }
      if (mode === 'correct') {
        await client.send(`/allergen/scans/${pathId(scan.id)}/revisions`, 'POST', {
          correctedSections: form.sections, dateWording: form.dateWording || null, reason: form.correctionReason.trim(),
          baseRevision: { id: revision.id, version: revision.version },
        }, undefined, signal);
      } else {
        await client.send(`/allergen/label-revisions/${pathId(revision.id)}/sign`, 'POST', payload!,
          { 'If-Match': fresh.etag! }, signal);
        if (!signal.aborted) setConfirmed(true);
      }
      if (!signal.aborted) refresh();
    } catch (problem) {
      if (!signal.aborted) {
        setFailure(messageFor(problem));
        if (problem instanceof ApiError && problem.status === 412) setOutdated(true);
      }
    } finally { working.current = false; setBusy(false); }
  }

  return <>
    <Panel title={`Révision ${revision.number}`}>
      <Status state={confirmed ? 'SIGNED' : revision.status}>{confirmed ? 'Révision signée' : labelStates[revision.status]}</Status>
      {revision.reason && <Copy>{revision.reason}</Copy>}
      {canCorrect && draft.ready && <>
        {sectionNames.map((section) => <Field key={section} label={sections[section]} multiline maxLength={6000} editable={!busy}
          value={form.sections[sectionFields[section]]} onChangeText={(value) => edit((previous) => ({
            ...previous, sections: { ...previous.sections, [sectionFields[section]]: value },
          }))} />)}
        <Field label="Libellé exact de la date" value={form.dateWording} maxLength={500} editable={!busy}
          onChangeText={(dateWording) => edit((previous) => ({ ...previous, dateWording }))} />
        {changed && <>
          <Field label="Motif de la correction" value={form.correctionReason} multiline maxLength={1000} editable={!busy}
            onChangeText={(correctionReason) => edit((previous) => ({ ...previous, correctionReason }))} />
          <Button label="Enregistrer la révision corrigée" primary disabled={busy || outdated || !etag || !form.correctionReason.trim()}
            onPress={() => void submit('correct')} />
        </>}
      </>}
    </Panel>
    {evidence.map((item) => {
      const decision = form.decisions[item.id];
      return <Panel key={item.id} title={item.substanceFr}>
        <Copy muted>{sections[item.section]}</Copy>
        <Copy selectable>« {item.originalQuote} »</Copy>
        {item.caveat && <Copy>{item.caveat}</Copy>}
        {revision.status === 'SIGNED' && <Status state={item.decision}>{choices[item.decision as keyof typeof choices] ?? item.decision}</Status>}
        {item.reason && <Copy>{item.reason}</Copy>}
        {canCorrect && draft.ready && <Row>{sectionNames.map((section) => <Button key={section}
          label={sections[section]} selected={section === item.section} disabled={busy || section === item.section}
          onPress={() => {
            try {
              const corrected = reclassify(form.sections, item.sourceField, section, item.originalQuote, item.startOffset);
              edit((previous) => ({ ...previous, sections: corrected }));
              setFailure('');
            } catch (problem) { setFailure(messageFor(problem)); }
          }} />)}</Row>}
        {canSign && draft.ready && <Row>{(Object.keys(choices) as EvidenceDecision['decision'][]).map((option) =>
          <Button key={option} label={choices[option]} selected={decision?.decision === option} disabled={busy}
            onPress={() => edit((previous) => ({ ...previous, decisions: {
              ...previous.decisions, [item.id]: { decision: option, reason: decision?.reason ?? '' },
            } }))} />)}</Row>}
        {canSign && decision && <Field label={decision.decision === 'DISMISSED' ? 'Motif de l’écart' : 'Justification de la décision'}
          value={decision.reason} multiline maxLength={1000} editable={!busy}
          onChangeText={(reason) => edit((previous) => ({ ...previous, decisions: {
            ...previous.decisions, [item.id]: { ...decision, reason },
          } }))} />}
      </Panel>;
    })}
    {canSign && !confirmed && <Panel title="Signature">
      <Copy>{revision.dateWording || 'Aucune date lisible.'} · {revision.dateKind === 'UNREADABLE' ? 'Date à vérifier' : revision.dateKind}</Copy>
      <Row>{(Object.keys(dateDecisions) as DateDecision[]).map((option) => <Button key={option}
        label={dateDecisions[option]} selected={form.dateDecision === option}
        disabled={busy || !draft.ready || option === 'ACCEPTED' && revision.dateKind === 'UNREADABLE'}
        onPress={() => edit((previous) => ({ ...previous, dateDecision: option }))} />)}</Row>
      {form.dateDecision && <Field label="Motif de la décision sur la date" value={form.dateReason} maxLength={1000}
        editable={!busy} onChangeText={(dateReason) => edit((previous) => ({ ...previous, dateReason }))} />}
      {form.signIntent && <Status state="PENDING">Signature en attente · brouillon local</Status>}
      {changed && <Copy muted>Enregistrez la correction avant de vérifier et signer la nouvelle révision.</Copy>}
      <Button label={form.signIntent ? 'Réessayer la signature' : 'Signer cette révision'} primary
        disabled={busy || !draft.ready || !etag || !payload || changed || outdated} onPress={() => void submit('sign')} />
    </Panel>}
    <Feedback error={draft.storageError || failure} loading={busy || !draft.ready && !draft.storageError} retry={refresh} />
  </>;
}
