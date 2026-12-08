import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import {
  Button, Copy, Feedback, Field, Page, Panel, Row, ServerPhoto, Stamp, Status, messageFor, newOperationKey,
  pathId, useDraft, useRequest, useResource, useWorkspace,
} from '@portfolio/mobile';
import { decisionsFor, type FindingDecision } from '@/src/lib/capture';
import { localKey } from '@/src/lib/platformStorage';
import { actions, findingAction, findingLabels, outcomes, type Audit } from '@/src/lib/types';

const euros = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const cents = (value?: number | null) => value == null ? 'Non renseigné' : euros.format(value / 100);
const stillReading = ({ data }: { data: Audit }) => ['QUEUED', 'RUNNING'].includes(data.extractionStatus);

export default function AuditRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <AuditScreen key={id} id={id} />;
}

function AuditScreen({ id }: { id: string }) {
  const { client, session } = useWorkspace();
  const load = useCallback((signal: AbortSignal) => client.get<Audit>(`/rayon/audits/${pathId(id)}`, signal), [client, id]);
  const { data, loading, error, refresh } = useResource(load, stillReading, localKey(session, 'audit', id));
  const audit = data?.data;
  return <Page title={audit ? `Audit · ${audit.bayCode}` : 'Audit du rayon'}>
    <Feedback loading={loading} error={error} retry={refresh} />
    {audit && <>
      <Status state={audit.extractionStatus === 'COMPLETE' ? audit.reviewStatus : audit.extractionStatus}>
        {outcomes[audit.extractionStatus === 'COMPLETE' ? audit.reviewStatus : audit.extractionStatus] ?? 'Statut inconnu'}
      </Status>
      <Stamp value={audit.capturedAt ?? audit.createdAt} zone={audit.bay?.store?.timeZone} />
      {audit.extractionStatus === 'FAILED' && <Copy>La lecture a échoué. Reprenez une photo du rayon.</Copy>}
      <Review key={`${audit.id}:${audit.version}`} audit={audit} etag={data?.etag} refresh={refresh} />
      {audit.tasks?.map((task) => <Button key={task.id} label={actions[task.kind] ?? 'Ouvrir la tâche'}
        onPress={() => router.push({ pathname: '/tasks/[id]', params: { id: task.id } })} />)}
    </>}
  </Page>;
}

function Review({ audit, etag, refresh }: { audit: Audit; etag?: string | null; refresh: () => void }) {
  const { session, client } = useWorkspace();
  const draft = useDraft<{ choices: Record<string, FindingDecision>; key?: string }>(
    localKey(session, 'decisions', audit.id, String(audit.version)), { choices: {} },
  );
  const [selected, setSelected] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const saving = useRef(false);
  const request = useRequest();
  const findings = audit.findings ?? [];
  const choices = draft.state.choices;
  const decisions = decisionsFor(findings, choices);
  const box = audit.observations?.find(({ id }) => id === selected)?.box;
  const canReview = audit.reviewStatus === 'REVIEW_REQUIRED'
    && ['OWNER', 'MANAGER', 'OPERATOR', 'REVIEWER'].includes(session.role);

  function decide(id: string, outcome: FindingDecision['outcome'], reason?: string) {
    void draft.update((previous) => ({ choices: { ...previous.choices, [id]: { outcome, reason } } })).catch(() => undefined);
  }

  async function finalize() {
    if (!etag || !decisions || saving.current) return;
    saving.current = true;
    setError('');
    setBusy(true);
    const signal = request.start();
    try {
      const key = draft.state.key ?? newOperationKey();
      await draft.update((previous) => ({ ...previous, key }));
      await client.send(`/rayon/audits/${pathId(audit.id)}/reviews`, 'POST', { decisions },
        { 'If-Match': etag, 'Idempotency-Key': key }, signal);
      if (!signal.aborted) refresh();
    } catch (problem) {
      if (!signal.aborted) setError(messageFor(problem));
    } finally { saving.current = false; setBusy(false); }
  }

  return <>
    {audit.assetId && <Panel title="Photo vérifiée">
      <ServerPhoto id={audit.assetId} label="Photo du rayon envoyée pour l’audit" region={box} />
      {box && <Copy muted>Le zoom est centré sur l’étiquette sélectionnée.</Copy>}
    </Panel>}
    {findings.map((finding) => {
      const observation = audit.observations?.find(({ id }) => id === finding.observationId);
      const choice = choices[finding.id];
      const action = findingAction[finding.issue];
      return <Panel key={finding.id} title={findingLabels[finding.issue] ?? finding.issue}>
        {observation?.rawText && <Copy selectable>{observation.rawText}</Copy>}
        {observation?.ean13 && <Copy muted>EAN {observation.ean13}</Copy>}
        <Copy>{finding.reason}</Copy>
        {(finding.actualCents != null || finding.expectedCents != null) && <Copy>
          Relevé {cents(finding.actualCents)} · Attendu {cents(finding.expectedCents)}
        </Copy>}
        {observation?.box && <Button label="Centrer le zoom sur cette étiquette" selected={selected === observation.id}
          onPress={() => setSelected(observation.id)} />}
        {finding.decision && <Status state={finding.decision}>{outcomes[finding.decision]}</Status>}
        {finding.decisionReason && <Copy>{finding.decisionReason}</Copy>}
        {canReview && !finding.decision && finding.issue !== 'OK' && <>
          <Row>
            <Button label={action ? `Confirmer · ${actions[action]}` : 'Confirmer cet écart'} selected={choice?.outcome === 'CONFIRMED'}
              disabled={busy || !draft.ready} onPress={() => decide(finding.id, 'CONFIRMED', choice?.reason)} />
            <Button label="Écarter cet écart" selected={choice?.outcome === 'DISMISSED'} disabled={busy || !draft.ready}
              onPress={() => decide(finding.id, 'DISMISSED', choice?.reason)} />
          </Row>
          {choice && <Field label="Motif de la décision (facultatif)" multiline maxLength={1000}
            editable={!busy} value={choice.reason ?? ''} onChangeText={(reason) => decide(finding.id, choice.outcome, reason)} />}
        </>}
      </Panel>;
    })}
    {canReview && <Panel title="Finaliser la revue">
      <Copy muted>Décidez de chaque écart. Les tâches sont créées après validation par le serveur.</Copy>
      <Button label="Enregistrer les décisions" primary disabled={!etag || !decisions || busy || !draft.ready}
        onPress={() => void finalize()} />
      <Feedback error={draft.storageError || error} loading={busy} retry={refresh} />
    </Panel>}
  </>;
}
