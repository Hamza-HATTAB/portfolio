import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Button, Copy, Feedback, Field, Page, Panel, Row, Status, messageFor, pathId, useRequest, useResource, useWorkspace } from '@portfolio/mobile';
import { actions, outcomes, type Task } from '@/src/lib/types';

export default function TaskRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <TaskScreen key={id} id={id} />;
}

function TaskScreen({ id }: { id: string }) {
  const { client, session } = useWorkspace();
  const load = useCallback(async (signal: AbortSignal) => {
    const { data } = await client.get<Task[]>('/rayon/tasks', signal);
    return data.find((task) => task.id === id) ?? null;
  }, [client, id]);
  const { data: task, error, loading, refresh } = useResource(load);
  const request = useRequest();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [resolution, setResolution] = useState('');
  const saving = useRef(false);
  const manager = ['OWNER', 'MANAGER'].includes(session.role);
  const assignedToMe = task?.assigneeId === session.userId;

  async function patch(status: 'OPEN' | 'ASSIGNED' | 'DONE' | 'DISMISSED') {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setFailure('');
    const signal = request.start();
    try {
      await client.send(`/rayon/tasks/${pathId(id)}`, 'PATCH', { status,
        ...(status === 'ASSIGNED' && { assigneeId: session.userId }),
        ...(['DONE', 'DISMISSED'].includes(status) && { resolution: resolution.trim() }),
      }, undefined, signal);
      if (!signal.aborted) refresh();
    } catch (problem) {
      if (!signal.aborted) setFailure(messageFor(problem));
    } finally { saving.current = false; setBusy(false); }
  }

  return <Page title={task ? actions[task.kind] : 'Tâche du rayon'}>
    <Feedback error={failure || error} loading={loading || busy} retry={refresh} />
    {task === null && <Copy>Tâche introuvable.</Copy>}
    {task && <Panel title={task.detectedLabel || 'Détail de la tâche'}>
      <Status state={task.status}>{outcomes[task.status]}</Status>
      <Copy>{[task.store?.code, task.bay?.code, task.ean13].filter(Boolean).join(' · ')}</Copy>
      {task.assignee && <Copy>Attribuée à {task.assignee.displayName}</Copy>}
      {task.resolution && <Copy>{task.resolution}</Copy>}
      {task.status === 'OPEN' && (manager || session.role === 'OPERATOR') && <Button label="Me l’attribuer" primary
        disabled={busy || loading} onPress={() => void patch('ASSIGNED')} />}
      {task.status === 'ASSIGNED' && (manager || assignedToMe) && <Button label="Libérer la tâche"
        disabled={busy || loading} onPress={() => void patch('OPEN')} />}
      {(task.status === 'ASSIGNED' && (manager || assignedToMe) || task.status === 'OPEN' && manager) && <>
        <Field label="Compte rendu de l’action" multiline maxLength={1000} value={resolution} onChangeText={setResolution} />
        <Row>
          {task.status === 'ASSIGNED' && <Button label="Marquer comme terminée" primary disabled={busy || loading || !resolution.trim()}
            onPress={() => void patch('DONE')} />}
          <Button label="Écarter la tâche" disabled={busy || loading || !resolution.trim()} onPress={() => void patch('DISMISSED')} />
        </Row>
      </>}
      <Button label="Consulter l’audit source" onPress={() => router.push({ pathname: '/audits/[id]', params: { id: task.shelfAuditId } })} />
    </Panel>}
  </Page>;
}
