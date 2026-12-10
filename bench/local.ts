import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

export const runDir = new URL('./.run/', import.meta.url);
export const apiDir = new URL('../apps/api/', import.meta.url);
export const dbUrl = 'postgresql://portfolio_test:portfolio_test@127.0.0.1:55432/portfolio_test';
export const redisUrl = 'redis://127.0.0.1:56379/15';
export const requireApi = createRequire(new URL('./package.json', apiDir));

export function loadRun<T>(name: string): T {
  return JSON.parse(readFileSync(new URL(name, runDir), 'utf8')) as T;
}
