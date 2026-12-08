import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { Button, Copy, Feedback, Page, Panel, Row, Stamp, Status, pathId, useResource, useWorkspace } from '@portfolio/mobile';
import { localKey } from '../lib/platformStorage';
import { labelStates, type List, type Scan } from '../lib/types';

export function LabelQueue({ history }: { history: boolean }) {
  const { client, session } = useWorkspace();
  const [cursors, setCursors] = useState<string[]>([]);
  const cursor = cursors.at(-1);
  const load = useCallback(async (signal: AbortSignal) => (
    await client.get<List<Scan>>(`/allergen/scans${cursor ? `?cursor=${pathId(cursor)}` : ''}`, signal)
  ).data, [client, cursor]);
  const { data, loading, error, refresh } = useResource(load, undefined, localKey(session, 'scans', cursor ?? 'first'));
  const rows = data?.items.filter((scan) => history || scan.revisions?.[0]?.status !== 'SIGNED');
  return <Page title={history ? 'Historique' : 'À vérifier'}>
    <Feedback error={error} loading={loading} retry={refresh} />
    {rows?.length === 0 && <Copy>Aucune étiquette à afficher sur cette page.</Copy>}
    {rows?.map((scan) => {
      const { deliveryLine: { lotCode, supplierProduct, delivery } } = scan;
      const state = scan.revisions?.[0]?.status ?? scan.extractionStatus;
      return <Panel key={scan.id} title={supplierProduct.name}>
        <Copy>{delivery.supplier.name} · Lot {lotCode}</Copy>
        <Stamp value={delivery.receivedAt} zone={delivery.establishment.timeZone} />
        <Status state={state}>{labelStates[state]}</Status>
        <Button label={`${history ? 'Historique' : 'Ouvrir la revue'} · Lot ${lotCode}`}
          onPress={() => router.push({ pathname: history ? '/labels/[id]/history' : '/labels/[id]/review', params: { id: scan.id } })} />
      </Panel>;
    })}
    <Row>
      {cursors.length > 0 && <Button label="Page précédente" disabled={loading} onPress={() => setCursors(cursors.slice(0, -1))} />}
      {data?.nextCursor && <Button label="Page suivante" disabled={loading} onPress={() => setCursors([...cursors, data.nextCursor!])} />}
    </Row>
  </Page>;
}
