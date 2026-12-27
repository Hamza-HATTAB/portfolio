import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';

const database = new URL(process.env.PORTFOLIO_TEST_DATABASE_URL
  ?? 'postgresql://portfolio_test:portfolio_test@127.0.0.1:55432/portfolio_test');
const redis = new URL(process.env.PORTFOLIO_TEST_REDIS_URL ?? 'redis://127.0.0.1:56379');
if (![database, redis].every(url => ['127.0.0.1', 'localhost'].includes(url.hostname))
  || database.pathname !== '/portfolio_test') {
  throw new Error('E2E requires a dedicated loopback portfolio_test database and Redis service');
}

const env = {
  ...process.env,
  DATABASE_URL: database.href,
  DIRECT_URL: database.href,
  ALLOW_DEMO_AUTH: 'false',
  RUN_EMBEDDED_WORKER: 'false',
  EVIDENCE_BLOB_CONTAINER_URL: '',
};
for (const [index, suite] of ['X1', 'X4', 'GEO', 'RAYON', 'ALLERGEN', 'DEMO_SEED', 'DEMO_REPLAY', 'DEMO_PROVENANCE'].entries()) {
  redis.pathname = `/${index + 1}`;
  env[`${suite}_TEST_DATABASE_URL`] = database.href;
  env[`${suite}_TEST_REDIS_URL`] = redis.href;
}

function run(command, args) {
  const result = spawnSync(command, args, { env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run('pnpm', ['prisma:migrate']);
run('pnpm', ['exec', 'prisma', 'migrate', 'status']);
run('pnpm', ['build']);
const tests = readdirSync('dist/test').filter(name => name.endsWith('.e2e-spec.js'));
if (!tests.length) throw new Error('No compiled E2E specs were found');
// Workers poll the shared Postgres outbox while each suite owns a Redis database.
run(process.execPath, ['--test', '--test-concurrency=1', ...tests.map(name => `dist/test/${name}`)]);
