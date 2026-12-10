import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { pgPool } from './lib/prisma';
import { RedisService } from './lib/redis.service';

@Controller('health')
export class HealthController {
  constructor(private readonly redis: RedisService) {}

  @Get()
  check() {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
      modules: ['georadar', 'allergenscan', 'rayonpulse'],
    };
  }

  @Get('live')
  live() {
    return { status: 'ok' };
  }

  @Get('ready')
  async ready() {
    const started = performance.now();
    const query = { text: 'SELECT 1', query_timeout: 1500 };
    const [postgres, redis] = await Promise.allSettled([
      pgPool.query(query).finally(() => {
        if (process.env.PORTFOLIO_TELEMETRY === 'true') {
          console.log(JSON.stringify({ event: 'dependency_probe', dependency: 'postgres', latencyMs: Math.round(performance.now() - started) }));
        }
      }),
      this.redis.readyClient?.ping(),
    ]);
    const checks = {
      postgres: postgres.status === 'fulfilled',
      redis: redis.status === 'fulfilled' && redis.value === 'PONG',
    };
    if (!checks.postgres || !checks.redis) {
      throw new ServiceUnavailableException({
        code: 'NOT_READY',
        message: 'API dependencies are unavailable',
        fields: checks,
      });
    }
    return { status: 'ok', checks };
  }
}
