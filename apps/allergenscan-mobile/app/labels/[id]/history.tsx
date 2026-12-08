import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Button, Copy, Feedback, Page, Panel, Stamp, Status, pathId, useResource, useWorkspace } from '@portfolio/mobile';
import { localKey } from '@/src/lib/platformStorage';
import { labelStates, sections, type Affected, type Evidence, type Revision, type ScanDetail } from '@/src/lib/types';
import { LabelIdentity, LabelText } from '@/src/screens/label';

type HistoricalRevision = Revision & { signer?: { displayName: string }; evidence: Evidence[] };

export default function HistoryRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <History key={id} id={id} />;
}

function History({ id }: { id: string }) {
  const { client, session } = useWorkspace();
  const load = useCallback(async (signal: AbortSignal) => {
    const [scan, revisions] = await Promise.all([
      client.get<ScanDetail>(`/allergen/scans/${pathId(id)}`, signal),
      client.get<HistoricalRevision[]>(`/allergen/scans/${pathId(id)}/revisions`, signal),
    ]);
    return { scan: scan.data.scan, revisions: revisions.data, activeSignedRevisionId: scan.data.activeSignedRevisionId };
  }, [client, id]);
  const { data, error, loading, refresh } = useResource(load, undefined, localKey(session, 'label-history', id));
  const [open, setOpen] = useState<string>();
  return <Page title="Historique de l’étiquette">
    <Feedback error={error} loading={loading} retry={refresh} />
    {data && <>
      <LabelIdentity scan={data.scan} />
      <Button label="Ouvrir la revue" onPress={() => router.push({ pathname: '/labels/[id]/review', params: { id } })} />
      {data.revisions.length === 0 && <Copy>Aucune révision enregistrée.</Copy>}
      {data.revisions.map((revision) => <Panel key={revision.id} title={`Révision ${revision.number}`}>
        <Status state={revision.status}>{revision.id === data.activeSignedRevisionId ? 'Signature active' : labelStates[revision.status]}</Status>
        <Stamp value={revision.signedAt ?? revision.createdAt} zone={data.scan.deliveryLine.delivery.establishment.timeZone} />
        {revision.signer && <Copy>Signée par {revision.signer.displayName}</Copy>}
        {revision.reason && <Copy>{revision.reason}</Copy>}
        <Button label={open === revision.id ? 'Masquer la révision' : `Voir la révision ${revision.number}`}
          selected={open === revision.id} onPress={() => setOpen(open === revision.id ? undefined : revision.id)} />
        {open === revision.id && <>
          <LabelText value={revision.correctedSections} />
          {revision.dateWording && <Copy selectable>{revision.dateWording}</Copy>}
          {revision.dateReason && <Copy>{revision.dateReason}</Copy>}
          {revision.evidence.map((item) => <Panel key={item.id} title={item.substanceFr}>
            <Copy muted>{sections[item.section]}</Copy>
            <Copy selectable>« {item.originalQuote} »</Copy>
            <Status state={item.decision}>
              {{ CONFIRMED: 'Confirmé', DISMISSED: 'Écarté', UNRESOLVED: 'Incertain', PENDING: 'À vérifier' }[item.decision]}
            </Status>
            {item.reason && <Copy>{item.reason}</Copy>}
          </Panel>)}
          <AffectedDishes key={revision.id} id={revision.id} />
        </>}
      </Panel>)}
    </>}
  </Page>;
}

function AffectedDishes({ id }: { id: string }) {
  const { client } = useWorkspace();
  const load = useCallback(async (signal: AbortSignal) =>
    (await client.get<Affected>(`/allergen/label-revisions/${pathId(id)}/affected-dishes`, signal)).data, [client, id]);
  const { data, error, loading, refresh } = useResource(load);
  return <Panel title="Plats liés à cette étiquette">
    <Feedback error={error} loading={loading} retry={refresh} />
    {data?.affectedDishRevisions.length === 0 && <Copy muted>Aucun plat lié.</Copy>}
    {data?.affectedDishRevisions.map((item) => <Copy key={item.id}>
      {item.dish.name} · Révision {item.number} · {labelStates[item.status] ?? item.status}
    </Copy>)}
  </Panel>;
}
