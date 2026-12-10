import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

declare global {
  namespace Express {
    interface Request {
      id: string;
    }
  }
}

export function attachRequestId(request: Request, response: Response, next: NextFunction) {
  request.id = randomUUID();
  response.setHeader('X-Request-Id', request.id);
  if (process.env.PORTFOLIO_TELEMETRY === 'true') {
    const started = performance.now();
    response.once('finish', () => {
      const route = request.route?.path;
      console.log(JSON.stringify({
        event: 'http_request', requestId: request.id,
        workspaceId: request.params?.wid, operation: typeof route === 'string' ? route : undefined,
        method: request.method, status: response.statusCode, elapsedMs: Math.round(performance.now() - started),
      }));
    });
  }
  next();
}
