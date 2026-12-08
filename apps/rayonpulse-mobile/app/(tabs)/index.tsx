import { router } from 'expo-router';
import { useCallback } from 'react';
import { Button, Copy, Feedback, Page, Panel, pathId, useResource, useWorkspace } from '@portfolio/mobile';
import { localKey } from '@/src/lib/platformStorage';
import type { Bay, Store } from '@/src/lib/types';

export default function Tournee() {
  const { client, session } = useWorkspace();
  const load = useCallback(async (signal: AbortSignal) => {
    const { data } = await client.get<(Store & { archivedAt?: string })[]>('/rayon/stores', signal);
    return Promise.all(data.filter((store) => !store.archivedAt).map(async (store) => {
      const { data: bays } = await client.get<(Bay & { archivedAt?: string })[]>(`/rayon/stores/${pathId(store.id)}/bays`, signal);
      return { ...store, bays: bays.filter((bay) => !bay.archivedAt) };
    }));
  }, [client]);
  const { data, error, loading, refresh } = useResource(load, undefined, localKey(session, 'stores'));
  return <Page title="Tournée">
    <Button label="Espace de travail" onPress={() => router.push('/espace')} />
    <Feedback error={error} loading={loading} retry={refresh} />
    {data?.length === 0 && <Copy>Aucun magasin actif dans cet espace.</Copy>}
    {data?.map((store) => <Panel key={store.id} title={store.name}>
      <Copy muted>{store.code}</Copy>
      {store.bays.length === 0 && <Copy muted>Aucun rayon actif.</Copy>}
      {store.bays.map((bay) => <Button key={bay.id} label={`${bay.code} · ${bay.name}`} onPress={() => router.push({
        pathname: '/bays/[id]/capture', params: { id: bay.id, bay: bay.name, zone: store.timeZone },
      })} />)}
    </Panel>)}
  </Page>;
}
