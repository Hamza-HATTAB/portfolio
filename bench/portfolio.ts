import exec from 'k6/execution';
import http from 'k6/http';
import { Rate } from 'k6/metrics';
import sse from 'k6/x/sse';
import { request, type BenchmarkRun } from './fixture.ts';

const config = JSON.parse(open('./.run/config.json')) as BenchmarkRun;
const warmupSeconds = Number(__ENV.BENCH_WARMUP_SECONDS ?? 300);
const loadSeconds = Number(__ENV.BENCH_LOAD_SECONDS ?? 600);
if (![warmupSeconds, loadSeconds].every(seconds => Number.isInteger(seconds) && seconds > 0)
  || !config.endpoints.every(url => /^http:\/\/127\.0\.0\.1:\d+$/.test(url))
  || config.expiresAt * 1000 < Date.now() + (warmupSeconds + loadSeconds + 45) * 1000) {
  throw new Error('Run bench:prepare for a fresh loopback benchmark configuration');
}

const failures = new Rate('unexpected_http_errors');
const streamFailures = new Rate('sse_session_errors');
const burstFailures = new Rate('same_key_errors');
const arrival = { executor: 'constant-arrival-rate', exec: 'mixed', rate: 25, timeUnit: '1s', preAllocatedVUs: 25, maxVUs: 100 };

export const options = {
  scenarios: {
    warmup: { ...arrival, duration: `${warmupSeconds}s`, gracefulStop: '0s' },
    measured: { ...arrival, startTime: `${warmupSeconds}s`, duration: `${loadSeconds}s` },
    streams: { executor: 'constant-vus', exec: 'stream', vus: 100, startTime: `${warmupSeconds}s`, duration: `${loadSeconds}s` },
    same_key: { executor: 'per-vu-iterations', exec: 'sameKey', vus: 50, iterations: 1, startTime: `${warmupSeconds + Math.floor(loadSeconds / 2)}s`, maxDuration: '20s' },
  },
  thresholds: {
    'http_req_duration{kind:read,scenario:measured}': ['p(95)<300'],
    'http_req_duration{kind:enqueue,scenario:measured}': ['p(95)<500'],
    'unexpected_http_errors{scenario:measured}': ['rate<0.01'],
    'dropped_iterations{scenario:measured}': ['count==0'],
    sse_session_errors: ['rate<0.01'],
    same_key_errors: ['rate==0'],
  },
};

function target(sequence: number, workspaceIndex = sequence % config.workspaces.length) {
  const workspace = config.workspaces[workspaceIndex];
  const base = config.endpoints[Math.floor(sequence / config.workspaces.length) % config.endpoints.length];
  return { path: `${base}/v1/workspaces/${workspace.id}/operations`, ...workspace };
}

function enqueue(sequence: number, key: string, burst = false) {
  const { path, token } = target(sequence, burst ? 0 : undefined);
  const response = http.post(path, JSON.stringify(request), {
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'Idempotency-Key': key },
    tags: { kind: 'enqueue', name: 'POST operations' },
  });
  const invalid = response.status !== 202 || typeof response.json('operationId') !== 'string';
  failures.add(invalid);
  if (burst) burstFailures.add(invalid);
}

export function mixed() {
  const sequence = exec.scenario.iterationInTest;
  if (sequence % 5 === 0) {
    enqueue(sequence, `${config.runId}-${exec.scenario.name}-${sequence}`);
    return;
  }
  const { path, streamId, token } = target(sequence);
  const response = http.get(`${path}/${streamId}`, {
    headers: { Authorization: `Bearer ${token}` }, tags: { kind: 'read', name: 'GET operation' },
  });
  failures.add(response.status !== 200);
}

export function sameKey() {
  enqueue(exec.vu.idInTest - 1, `${config.runId}-burst`, true);
}

export function stream() {
  const { path, streamId, token } = target(exec.vu.idInTest - 1);
  const started = Date.now();
  const responseWait = Math.min(20_000, loadSeconds * 1000);
  let queued = 0;
  const response = sse.open(`${path}/${streamId}/events`, {
    headers: { Authorization: `Bearer ${token}` },
    tags: { kind: 'stream', name: 'GET operation events' },
    timeout: `${responseWait}ms`,
  }, client => {
    client.on('event', event => {
      if (event.id === '1' && event.name === 'queued') queued++;
    });
  });
  // The harness deliberately times out this fixture so concurrent streams stay open.
  streamFailures.add(response?.status !== 200 || queued !== 1 || Date.now() - started < responseWait - 500);
}
