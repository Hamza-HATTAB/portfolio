import {
  CanActivate, ExecutionContext, HttpException, HttpStatus, Injectable,
} from '@nestjs/common';
import type { Response } from 'express';
import type { AuthRequest } from '../auth/decorators';
import { RedisService } from './redis.service';

const LIMIT = 30;
const WINDOW_SECONDS = 60;
const MAX_FALLBACK_ENTRIES = 2000;
const INCREMENT = `
local count = redis.call('INCR', KEYS[1])
local ttl = redis.call('TTL', KEYS[1])
if count == 1 or ttl < 0 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return { count, ttl }
`;

@Injectable()
export class RateLimitGuard implements CanActivate {
  private static readonly fallback = new Map<string, { count: number; resetAt: number }>();

  constructor(private readonly redis: RedisService) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const response = context.switchToHttp().getResponse<Response>();
    const identity = request.principal
      ? [request.principal.type, request.principal.id, request.workspace?.id]
      : ['IP', request.ip ?? request.socket.remoteAddress ?? 'unknown'];
    const route = request.route?.path ?? `${context.getClass().name}.${context.getHandler().name}`;
    const key = `ratelimit:v1:${JSON.stringify([identity, request.method, route])}`;
    const [count, ttl] = await this.increment(key);

    response.setHeader('X-RateLimit-Limit', String(LIMIT));
    response.setHeader('X-RateLimit-Remaining', String(Math.max(0, LIMIT - count)));
    if (count > LIMIT) {
      response.setHeader('Retry-After', String(Math.max(1, ttl)));
      throw new HttpException('Rate limit exceeded', HttpStatus.TOO_MANY_REQUESTS);
    }
    return true;
  }

  private async increment(key: string): Promise<[number, number]> {
    const redis = this.redis.readyClient;
    if (redis) {
      try {
        return await redis.eval(INCREMENT, 1, key, WINDOW_SECONDS) as [number, number];
      } catch {
        // Keep enforcing a local limit while Redis is unavailable.
      }
    }

    const entries = RateLimitGuard.fallback;
    const now = Date.now();
    const previous = entries.get(key);
    const entry = previous && previous.resetAt > now
      ? { count: previous.count + 1, resetAt: previous.resetAt }
      : { count: 1, resetAt: now + WINDOW_SECONDS * 1000 };
    entries.delete(key);
    entries.set(key, entry);
    if (entries.size > MAX_FALLBACK_ENTRIES) {
      entries.delete(entries.keys().next().value!);
    }
    return [entry.count, Math.ceil((entry.resetAt - now) / 1000)];
  }
}
