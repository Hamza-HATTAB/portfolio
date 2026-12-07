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
  next();
}
