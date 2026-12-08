import { Copy, Panel, ServerPhoto, Stamp, Status } from '@portfolio/mobile';
import { photoLabels, sectionFields as fields } from '../lib/review';
import { labelStates, sections, type Scan, type Sections } from '../lib/types';

export function LabelIdentity({ scan }: { scan: Scan }) {
  const { lotCode, supplierProduct, delivery } = scan.deliveryLine;
  return <Panel title={supplierProduct.name}>
    <Copy>{delivery.supplier.name} · Réception {delivery.deliveryRef}</Copy>
    <Status>Lot {lotCode}</Status>
    <Stamp value={delivery.receivedAt} zone={delivery.establishment.timeZone} />
    <Copy muted>{labelStates[scan.extractionStatus]}</Copy>
  </Panel>;
}

export function LabelPhotos({ scan }: { scan: Scan }) {
  if (scan.photos?.length) return <>{scan.photos.map(({ assetId, kind, region }) => <Panel key={assetId} title={photoLabels[kind]}>
    <ServerPhoto id={assetId} label={`Photo source · ${photoLabels[kind]}`} region={region} />
  </Panel>)}</>;
  return scan.assetId ? <Panel title="Photo source"><ServerPhoto id={scan.assetId} label="Photo source de l’étiquette" /></Panel> : null;
}

export function LabelText({ value }: { value: Sections }) {
  return <>{(Object.keys(fields) as (keyof typeof fields)[]).map((section) => (
    <Panel key={section} title={sections[section]}>
      <Copy selectable>{value[fields[section]] || 'Aucun texte relevé.'}</Copy>
    </Panel>
  ))}</>;
}
