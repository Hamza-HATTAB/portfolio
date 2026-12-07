import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import Redis from 'ioredis';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private client?: Redis;

  get readyClient() {
    return this.client?.status === 'ready' ? this.client : undefined;
  }

  onModuleInit() {
    if (!process.env.REDIS_URL) return;
    this.client = new Redis(process.env.REDIS_URL, {
      lazyConnect: true,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 0,
      connectTimeout: 1500,
      commandTimeout: 1500,
    });
    this.client.on('error', () => {
      // ioredis reconnects in the background. Readiness reports outages.
    });
    void this.client.connect().catch(() => undefined);
  }

  onModuleDestroy() {
    this.client?.disconnect();
  }
}
