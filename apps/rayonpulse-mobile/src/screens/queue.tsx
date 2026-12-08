import { router } from 'expo-router';
import { useCallback } from 'react';
import { Button, Copy, Feedback, Page, Panel, Stamp, Status, useResource, useWorkspace } from '@portfolio/mobile';
import { localKey } from '../lib/platformStorage';
import { actions, outcomes, type Task, type Audit } from '../lib/types';

export function RayonQueue({ history }: { history: boolean }) {
  const { client, session } = useWorkspace();
  const load = useCallback(async (signal: AbortSignal) => Promise.all([
    client.get<Audit[]>('/rayon/audits', signal), client.get<Task[]>('/rayon/tasks', signal),
  ]), [client]);
  const { data, loading, error, refresh } = useResource(load, undefined, localKey(session, 'queue'));
  const audits = data?.[0].data.filter((audit) => history || ['REVIEW_REQUIRED', 'PENDING'].includes(audit.reviewStatus));
  const tasks = data?.[1].data.filter((task) => history === ['DONE', 'DISMISSED'].includes(task.status));
  return <Page title={history ? 'Historique' : 'À traiter'}>
    <Feedback error={error} loading={loading} retry={refresh} />
    <Panel title={history ? 'Audits du rayon' : 'Audits à vérifier'}>
      {audits?.length === 0 && <Copy muted>Aucun audit à afficher.</Copy>}
      {audits?.map((audit) => <Panel key={audit.id} title={audit.bayCode}>
        <Stamp value={audit.capturedAt ?? audit.createdAt} zone={audit.bay?.store?.timeZone} />
        <Status state={audit.extractionStatus === 'COMPLETE' ? audit.reviewStatus : audit.extractionStatus}>
          {outcomes[audit.extractionStatus === 'COMPLETE' ? audit.reviewStatus : audit.extractionStatus] ?? 'Statut inconnu'}
        </Status>
        <Button label={`Ouvrir l’audit ${audit.bayCode}`} onPress={() => router.push({ pathname: '/audits/[id]', params: { id: audit.id } })} />
      </Panel>)}
    </Panel>
    <Panel title={history ? 'Tâches clôturées' : 'Tâches du rayon'}>
      {tasks?.length === 0 && <Copy muted>Aucune tâche à afficher.</Copy>}
      {tasks?.map((task) => <Panel key={task.id} title={task.detectedLabel || actions[task.kind] || 'Tâche'}>
        <Copy>{[task.store?.code, task.bay?.code, actions[task.kind]].filter(Boolean).join(' · ')}</Copy>
        <Status state={task.status}>{outcomes[task.status]}</Status>
        <Button label={`Ouvrir la tâche ${task.detectedLabel || actions[task.kind]}`} onPress={() => router.push({
          pathname: '/tasks/[id]', params: { id: task.id },
        })} />
      </Panel>)}
    </Panel>
  </Page>;
}
