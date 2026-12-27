import { NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { visionLabelSchema } from '../modules/allergenscan/allergenscan.schemas';
import { fixtureJson } from './demo-manifest';
import { matchesFixture, requireLocalReplay } from './fixture-registry';

export function labelFixture() {
  return z.object({ original: visionLabelSchema, correctedPrecautionary: z.string() })
    .parse(fixtureJson('allergenscan/transcriptions.json'));
}

export function replayLabel(workspaceId: string, images: string[]) {
  requireLocalReplay(workspaceId);
  const fixture = labelFixture();
  if (matchesFixture(images, ['label'])) return fixture.original;
  if (matchesFixture(images, ['label', 'precautionary'])) {
    return { ...fixture.original, precautionaryTextFr: fixture.correctedPrecautionary };
  }
  throw new NotFoundException('Label images are not registered for replay');
}
