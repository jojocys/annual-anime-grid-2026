import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import Redis from 'ioredis';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  client!: Redis;
  pub!: Redis;
  sub!: Redis;

  constructor(@Inject('CONFIG') private readonly cfg: Record<string, string>) {}

  onModuleInit() {
    const url = this.cfg.REDIS_URL;
    this.client = new Redis(url, { lazyConnect: false, maxRetriesPerRequest: 3, enableReadyCheck: true });
    this.pub = new Redis(url);
    this.sub = new Redis(url);
  }

  async onModuleDestroy() {
    await Promise.all([this.client.quit(), this.pub.quit(), this.sub.quit()].map((p) => p.catch(() => null)));
  }

  // Convenience helpers
  async setJSON(key: string, value: unknown, ttlSec?: number) {
    const json = JSON.stringify(value);
    return ttlSec ? this.client.set(key, json, 'EX', ttlSec) : this.client.set(key, json);
  }
  async getJSON<T>(key: string): Promise<T | null> {
    const s = await this.client.get(key);
    return s ? (JSON.parse(s) as T) : null;
  }
  /**
   * Token-bucket-ish counter: returns true when limit exceeded.
   */
  async hit(key: string, ttlSec: number): Promise<number> {
    const c = await this.client.incr(key);
    if (c === 1) await this.client.expire(key, ttlSec);
    return c;
  }
}
