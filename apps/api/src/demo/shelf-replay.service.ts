import { NotFoundException } from '@nestjs/common';
import { fixtureJson } from './demo-manifest';
import { matchesFixture, requireLocalReplay } from './fixture-registry';

export function shelfFixture() {
  return fixtureJson('rayonpulse/observations.json');
}

export function replayShelf(workspaceId: string, imageBase64: string) {
  requireLocalReplay(workspaceId);
  if (!matchesFixture([imageBase64], ['shelf'])) throw new NotFoundException('Shelf image is not registered for replay');
  return shelfFixture();
}
