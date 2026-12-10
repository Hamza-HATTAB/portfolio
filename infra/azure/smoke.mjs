import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const { STAGING_API_URL: api, STAGING_WEB_URL: web, STAGING_JWT_SECRET: secret } = process.env;
assert.ok(api?.startsWith('https://') && web?.startsWith('https://') && secret);
const workspaceId = 'staging-demo';
const workspacePath = `/v1/workspaces/${workspaceId}`;
const header = Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url');
const claims = Buffer.from(JSON.stringify({
  iss: 'urn:portfolio:staging', aud: 'portfolio-api', sub: 'staging-smoke', exp: Math.floor(Date.now() / 1000) + 300,
})).toString('base64url');
const message = `${header}.${claims}`;
const token = `${message}.${createHmac('sha256', secret).update(message).digest('base64url')}`;

async function request(origin, path, status, init = {}) {
  const response = await fetch(origin + path, { redirect: 'error', signal: AbortSignal.timeout(35_000), ...init });
  assert.equal(response.status, status, `${init.method ?? 'GET'} ${path}`);
  return response;
}

for (let attempt = 0; ; attempt++) {
  try {
    await (await request(api, '/health/ready', 200)).body?.cancel();
    await (await request(web, '/', 200)).body?.cancel();
    break;
  } catch (error) {
    if (attempt >= 11) throw error;
    await delay(5000);
  }
}

const session = await request(web, '/v1/auth/workspace-session', 200, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ area: 'geo', workspaceId, token }),
});
const cookie = session.headers.getSetCookie().find(value => value.startsWith('portfolio_web_access='));
assert.ok(cookie?.includes('HttpOnly'));
assert.ok(cookie?.includes('Secure'));
await session.body?.cancel();
const headers = { Cookie: cookie.split(';')[0] };
const operations = `${workspacePath}/operations`;
const admitted = await request(web, operations, 202, {
  method: 'POST',
  headers: { ...headers, 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() },
  body: JSON.stringify({
    brandName: 'Maison Valmont', domainUrl: 'https://maison-valmont-lyon.fr',
    verticalFr: 'Boulangerie Lyon', promptsFr: ['Quelle boulangerie recommandez-vous à Lyon ?'],
  }),
});
const { operationId } = await admitted.json();
assert.match(operationId, /^[\da-f-]{36}$/);
const eventPath = `${operations}/${operationId}/events`;
const started = Date.now();
const stream = await request(web, eventPath, 200, { headers, signal: AbortSignal.timeout(10_000) });
assert.match(stream.headers.get('content-type'), /text\/event-stream/);
const reader = stream.body.getReader();
const decoder = new TextDecoder();
let prefix = '';
try {
  while (!/^id: 1\r?$/m.test(prefix)) {
    const chunk = await reader.read();
    assert.equal(chunk.done, false, 'SSE closed before the queued event');
    prefix += decoder.decode(chunk.value, { stream: true });
  }
} finally {
  await reader.cancel();
}
const firstEventMs = Date.now() - started;
const resumed = await request(web, eventPath, 200, { headers: { ...headers, 'Last-Event-ID': '1' } });
assert.deepEqual(Array.from((await resumed.text()).matchAll(/^id: (\d+)\r?$/gm), match => Number(match[1])), [2, 3]);
const detail = await request(web, `${operations}/${operationId}`, 200, { headers });
assert.equal((await detail.json()).status, 'COMPLETE');

const content = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADklEQVQImWP4DwYMEAoAU7oL9W/sIDEAAAAASUVORK5CYII=', 'base64');
const reserved = await request(web, `${workspacePath}/assets`, 201, {
  method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
  body: JSON.stringify({ product: 'rayonpulse', mime: 'image/png', byteLength: content.length }),
});
const { id, uploadUrl } = await reserved.json();
await (await request(web, uploadUrl, 200, {
  method: 'PUT', headers: { ...headers, 'Content-Type': 'image/png' }, body: content,
})).body?.cancel();
const viewPath = `${workspacePath}/assets/${id}/view`;
const stored = await request(api, viewPath, 200, { headers: { Authorization: `Bearer ${token}` } });
assert.deepEqual(Buffer.from(await stored.arrayBuffer()), content);
await (await request(api, viewPath, 401)).body?.cancel();
console.log(JSON.stringify({ outcome: 'staging_smoke_passed', firstEventMs, operationId, evidenceAssetId: id }));
