import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { Button, Copy, Feedback, Page, Panel, Row, Stamp, Status, pathId, useResource, useWorkspace } from '@portfolio/mobile';
import { localKey } from '@/src/lib/platformStorage';
import { labelStates, type Delivery, type List } from '@/src/lib/types';

export default function Receptions() {
  const { client, session } = useWorkspace();
  const [cursors, setCursors] = useState<string[]>([]);
  const cursor = cursors.at(-1);
  const load = useCallback(async (signal: AbortSignal) => (
    await client.get<List<Delivery>>(`/allergen/deliveries${cursor ? `?cursor=${pathId(cursor)}` : ''}`, signal)
  ).data, [client, cursor]);
  const { data, error, loading, refresh } = useResource(load, undefined, localKey(session, 'deliveries', cursor ?? 'first'));
  return <Page title="Réceptions">
    <Button label="Espace de travail" onPress={() => router.push('/espace')} />
    <Feedback error={error} loading={loading} retry={refresh} />
    {data?.items.length === 0 && <Copy>Aucune réception enregistrée.</Copy>}
    {data?.items.map((delivery) => <Panel key={delivery.id} title={delivery.deliveryRef}>
      <Copy>{delivery.supplier.name} · {delivery.establishment.name}</Copy>
      <Stamp value={delivery.receivedAt} zone={delivery.establishment.timeZone} />
      {delivery.lines.map((line) => <Panel key={line.id} title={line.supplierProduct.name}>
        <Copy muted>Lot {line.lotCode}</Copy>
        {line.scans[0] && <Status>{labelStates[line.scans[0].extractionStatus]}</Status>}
        <Button label={`Photographier le lot ${line.lotCode}`} onPress={() => router.push({
          pathname: '/deliveries/[id]/capture', params: { id: line.id, lot: line.lotCode, product: line.supplierProduct.name },
        })} />
      </Panel>)}
    </Panel>)}
    <Row>
      {cursors.length > 0 && <Button label="Page précédente" disabled={loading} onPress={() => setCursors(cursors.slice(0, -1))} />}
      {data?.nextCursor && <Button label="Page suivante" disabled={loading} onPress={() => setCursors([...cursors, data.nextCursor!])} />}
    </Row>
  </Page>;
}
