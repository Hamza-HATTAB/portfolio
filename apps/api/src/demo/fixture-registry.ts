import { createHash } from 'node:crypto';
import { NotFoundException } from '@nestjs/common';
import { localDemoEnabled } from './demo-config';
import { demoManifest, demoWorkspace } from './demo-manifest';

export const fixtureSha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

export function requireLocalReplay(workspaceId: string) {
  if (workspaceId !== demoWorkspace || !localDemoEnabled()) throw new NotFoundException('Local demonstration replay is unavailable');
}

export function matchesFixture(images: string[], keys: Array<'shelf' | 'label' | 'precautionary'>) {
  if (images.length !== keys.length) return false;
  const { assets } = demoManifest();
  return images.every((bytes, index) => assets.find(asset => asset.key === keys[index])?.sha256
    === fixtureSha256(Buffer.from(bytes, 'base64')));
}
