import { Readable } from 'node:stream';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';

export class BlobEvidence {
  private token?: { value: string; expires: number };
  private refresh?: Promise<string>;

  constructor(private readonly container: string) {}

  private async loadToken() {
    const endpoint = process.env.IDENTITY_ENDPOINT;
    const identityHeader = process.env.IDENTITY_HEADER;
    if (!endpoint || !identityHeader) throw new Error('Container Apps managed identity is required for evidence storage');
    const url = new URL(endpoint);
    url.searchParams.set('api-version', '2019-08-01');
    url.searchParams.set('resource', 'https://storage.azure.com/');
    const clientId = process.env.AZURE_CLIENT_ID;
    if (clientId) url.searchParams.set('client_id', clientId);
    const response = await fetch(url, {
      headers: { 'X-IDENTITY-HEADER': identityHeader },
      redirect: 'error',
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`Managed identity returned HTTP ${response.status}`);
    }
    const { access_token, expires_on } = await response.json();
    if (typeof access_token !== 'string' || !Number.isFinite(Number(expires_on))) {
      throw new Error('Invalid managed identity response');
    }
    this.token = { value: access_token, expires: Number(expires_on) * 1000 };
    return access_token;
  }

  private authorize() {
    if (this.token && this.token.expires > Date.now() + 60_000) return Promise.resolve(this.token.value);
    this.refresh ??= this.loadToken().finally(() => { this.refresh = undefined; });
    return this.refresh;
  }

  private async request(key: string, init: RequestInit) {
    const response = await fetch(`${this.container.replace(/\/$/, '')}/${encodeURIComponent(key)}`, {
      ...init,
      headers: {
        'x-ms-version': '2023-11-03',
        Authorization: `Bearer ${await this.authorize()}`,
        ...init.headers,
      },
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    });
    if (response.ok || (response.status === 404 && init.method !== 'PUT')) return response;
    await response.body?.cancel();
    throw new Error(`Evidence blob ${init.method} returned HTTP ${response.status}`);
  }

  async write(key: string, content: Buffer, mime: string) {
    const response = await this.request(key, {
      method: 'PUT',
      headers: { 'x-ms-blob-type': 'BlockBlob', 'If-None-Match': '*', 'Content-Type': mime },
      body: new Uint8Array(content),
    });
    await response.body?.cancel();
  }

  async open(key: string) {
    const response = await this.request(key, { method: 'GET' });
    if (response.status === 404 || !response.body) {
      await response.body?.cancel();
      return null;
    }
    return Readable.fromWeb(response.body as unknown as NodeReadableStream<Uint8Array>);
  }

  async remove(key: string) {
    const response = await this.request(key, { method: 'DELETE' });
    await response.body?.cancel();
  }
}
