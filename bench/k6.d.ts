// The k6 APIs used by this harness, including the community SSE extension.
declare function open(path: string): string;
declare const __ENV: Record<string, string | undefined>;

declare module 'k6/execution' {
  const exec: { scenario: { iterationInTest: number; name: string }; vu: { idInTest: number } };
  export default exec;
}

declare module 'k6/http' {
  interface Params {
    headers?: Record<string, string>;
    tags?: Record<string, string>;
  }
  interface Response {
    status: number;
    json(selector: string): unknown;
  }
  const http: {
    get(url: string, params: Params): Response;
    post(url: string, body: string, params: Params): Response;
  };
  export default http;
}

declare module 'k6/metrics' {
  export class Rate {
    constructor(name: string);
    add(value: boolean): void;
  }
}

declare module 'k6/x/sse' {
  interface Client {
    on(event: 'event', handler: (event: { id: string; name: string; data: string }) => void): void;
  }
  const sse: {
    open(url: string, params: {
      headers: Record<string, string>;
      tags: Record<string, string>;
      timeout: string;
    }, setup: (client: Client) => void): { status: number } | null;
  };
  export default sse;
}
