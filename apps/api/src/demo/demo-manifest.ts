import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import { LEGACY_WORKSPACE_ID } from '../lib/workspace';

const directory = resolve(__dirname, '../../../fixtures/demo/v1');
export const fixtureFile = (path: string) => readFileSync(resolve(directory, path));
export const fixtureJson = (path: string): unknown => JSON.parse(fixtureFile(path).toString('utf8'));
export const fixtureId = (key: string) => `demo-v1-${key}`;
export const demoWorkspace = LEGACY_WORKSPACE_ID;

export function demoManifest() {
  return z.object({
    version: z.literal('v1'), workspaceId: z.literal(demoWorkspace),
    capturedAt: z.string().datetime(),
    assets: z.array(z.object({
      key: z.enum(['shelf', 'shelf-clear', 'shelf-ambiguous', 'label', 'label-second', 'precautionary']),
      product: z.enum(['rayon', 'allergen']),
      path: z.string(), sha256: z.string().regex(/^[0-9a-f]{64}$/),
    })),
  }).parse(fixtureJson('manifest.json'));
}
