import type { AssetsService } from '../media/assets.service';
import { demoManifest, demoWorkspace, fixtureFile, fixtureId } from './demo-manifest';
import { fixtureSha256 } from './fixture-registry';

export async function seedFixtureAssets(assets: AssetsService, actorId: string) {
  for (const entry of demoManifest().assets) {
    const bytes = fixtureFile(entry.path);
    if (fixtureSha256(bytes) !== entry.sha256) throw new Error(`Fixture hash mismatch for ${entry.key}`);
    await assets.installDemoPng(fixtureId(entry.key), entry.product, bytes, {
      workspaceId: demoWorkspace, principal: { type: 'USER', id: actorId }, requestId: fixtureId('seed'),
    });
  }
}
