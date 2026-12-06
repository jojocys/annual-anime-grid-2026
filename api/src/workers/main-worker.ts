/**
 * Standalone worker process. Runs BullMQ workers without the HTTP server.
 *
 *   tsx src/workers/main-worker.ts
 *
 * In production (K8s) this is deployed separately so HTTP latency is unaffected.
 */
import 'reflect-metadata';
import { PrismaClient } from '@prisma/client';
import { BangumiClient } from '../modules/bangumi/bangumi.client';
import { EncryptionService } from '../common/encryption.service';
import { RedisService } from '../common/redis.service';
import { createBangumiWorker } from './bangumi.worker';

async function main() {
  const cfg = process.env;
  const redisService = new RedisService({ REDIS_URL: cfg.REDIS_URL ?? 'redis://localhost:6379' } as any);
  redisService.onModuleInit();
  const prisma = new PrismaClient();
  await prisma.$connect();

  const enc = new EncryptionService({
    ENC_KEY_HEX: cfg.ENC_KEY_HEX ?? '0'.repeat(64),
  } as any);
  const bangumi = new BangumiClient({
    BANGUMI_CLIENT_ID: cfg.BANGUMI_CLIENT_ID ?? '',
    BANGUMI_CLIENT_SECRET: cfg.BANGUMI_CLIENT_SECRET ?? '',
    BANGUMI_REDIRECT_URI: cfg.BANGUMI_REDIRECT_URI ?? '',
    BANGUMI_USER_AGENT: cfg.BANGUMI_USER_AGENT ?? 'Anilist/0.1 (https://itsmygo.net)',
  } as any, redisService);

  const w = createBangumiWorker({
    redisUrl: cfg.REDIS_URL ?? 'redis://localhost:6379',
    prisma, bangumi, enc,
  });
  w.on('completed', (job) => console.log('✓', job.id));
  w.on('failed', (job, err) => console.error('✗', job?.id, err.message));
  console.log('Worker ready');
}

main().catch((e) => { console.error(e); process.exit(1); });
