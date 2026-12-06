/**
 * Sync the anime catalog from Bangumi. Non-destructive: upserts only, never deletes
 * user data (records, reviews, comments, polls stay intact).
 *
 *   npm run catalog:sync                    # production image (compiled)
 *   npm run catalog:sync:dev -- --calendar  # local, from source
 *
 * Flags (default = everything, see DEFAULT_FULL_SYNC):
 *   --calendar          current season from Bangumi 每日放送
 *   --rank=N            Bangumi ranking top N
 *   --seasons=N         back-fill the previous N seasons
 *   --season=2026-spring  back-fill one specific season
 *   --characters=N      main cast for N subjects that don't have it yet
 *   --subject=ID[,ID]   (re)import specific subjects incl. cast
 *   --interval-ms=MS    min gap between Bangumi requests (default 1000)
 */
import 'reflect-metadata';
import { PrismaService } from '../common/prisma.service';
import { RedisService } from '../common/redis.service';
import { CatalogService, DEFAULT_FULL_SYNC, currentSeason, parseSeasonId, shiftSeason } from '../modules/catalog/catalog.service';

// Dependencies are wired by hand (like the worker): tsx doesn't emit decorator metadata for Nest DI,
// and the sync needs none of the API's auth/JWT configuration. In containers the env is already set.
for (const file of ['.env', '../.env']) {
  try { process.loadEnvFile(file); } catch {}
}

function flag(name: string): string | undefined {
  const hit = process.argv.slice(2).find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!hit) return undefined;
  return hit.includes('=') ? hit.slice(hit.indexOf('=') + 1) : 'true';
}

function num(name: string, fallback: number): number {
  const n = Number(flag(name));
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

async function main() {
  const cfg = {
    REDIS_URL: process.env.REDIS_URL ?? 'redis://localhost:6379',
    BANGUMI_USER_AGENT: process.env.BANGUMI_USER_AGENT ?? 'Anilist/0.1 (https://itsmygo.net)',
    CATALOG_AUTO_SYNC: 'false',
  };
  const prisma = new PrismaService();
  const redis = new RedisService(cfg);
  redis.onModuleInit();
  await prisma.$connect();
  const catalog = new CatalogService(prisma, redis, cfg);
  catalog.intervalMs = num('interval-ms', 1000);
  const log = (m: string) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${m}`);
  const started = Date.now();

  try {
    const explicit = ['calendar', 'rank', 'seasons', 'season', 'characters', 'subject'].some((f) => flag(f) !== undefined);
    if (!explicit) {
      log(`full sync ${JSON.stringify(DEFAULT_FULL_SYNC)}`);
      await catalog.syncAll(DEFAULT_FULL_SYNC, log);
    } else {
      if (flag('subject')) {
        for (const id of flag('subject')!.split(',').map(Number).filter(Number.isInteger)) {
          const r = await catalog.importSubject(id);
          log(`subject ${id}: ${r}`);
          if (r === 'imported') log(`  cast: ${await catalog.importSubjectCharacters(id)}`);
        }
      }
      if (flag('calendar')) await catalog.syncCalendar(log);
      if (flag('rank')) await catalog.syncRanked(num('rank', DEFAULT_FULL_SYNC.rank), log);
      if (flag('season')) {
        const s = parseSeasonId(flag('season')!);
        if (!s) throw new Error('--season must look like 2026-spring');
        await catalog.syncSeason(s, log);
      }
      if (flag('seasons')) {
        const n = num('seasons', DEFAULT_FULL_SYNC.seasons);
        for (let i = 1; i <= n; i++) await catalog.syncSeason(shiftSeason(currentSeason(), -i), log);
      }
      if (flag('characters')) await catalog.syncCharacters(num('characters', DEFAULT_FULL_SYNC.characters), log);
    }
    log(`done in ${Math.round((Date.now() - started) / 1000)}s`);
  } finally {
    await prisma.$disconnect();
    await redis.onModuleDestroy();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
