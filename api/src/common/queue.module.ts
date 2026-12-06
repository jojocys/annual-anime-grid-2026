import { Global, Inject, Module } from '@nestjs/common';
import { Queue } from 'bullmq';

export const QUEUE_NAMES = {
  bangumi: 'bangumi-sync',
  email: 'email',
  notification: 'notification',
  stats: 'stats',
} as const;

const queueProviders = Object.values(QUEUE_NAMES).map((name) => ({
  provide: `Q_${name}`,
  inject: ['CONFIG'],
  useFactory: (cfg: Record<string, string>) => {
    const url = new URL(cfg.REDIS_URL);
    return new Queue(name, {
      connection: { host: url.hostname, port: Number(url.port) || 6379, password: url.password || undefined },
      defaultJobOptions: { attempts: 5, backoff: { type: 'exponential', delay: 5_000 }, removeOnComplete: 1000, removeOnFail: 1000 },
    });
  },
}));

@Global()
@Module({
  providers: queueProviders,
  exports: queueProviders,
})
export class QueueModule {}
