import 'reflect-metadata';
import { readFile } from 'node:fs/promises';
import { PrismaService } from '../common/prisma.service';
import { RedisService } from '../common/redis.service';
import { AnnualAnimeGridService } from '../modules/annual-anime-grid/annual-anime-grid.service';
import corrections from '../modules/annual-anime-grid/yuc-2026-corrections.json';
import type { BgmSubject } from '../modules/catalog/bangumi-mapper';
import { CatalogService } from '../modules/catalog/catalog.service';

for (const file of ['.env', '../.env']) {
  try { process.loadEnvFile(file); } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

async function main() {
  const cfg = {
    REDIS_URL: process.env.REDIS_URL ?? 'redis://127.0.0.1:6379',
    BANGUMI_USER_AGENT: process.env.BANGUMI_USER_AGENT ?? 'Anilist/0.1 (annual anime grid)',
  };
  const prisma = new PrismaService();
  const redis = new RedisService(cfg);
  const catalog = new CatalogService(prisma, redis, cfg);
  const grids = new AnnualAnimeGridService(catalog, prisma, redis);
  const [snapshot] = process.argv.slice(2);
  // The optional input is a complete, previously downloaded Bangumi browse snapshot.
  const subjects = snapshot
    ? JSON.parse(await readFile(snapshot, 'utf8')) as BgmSubject[]
    : await catalog.listAnimeByYear(2026);
  if (!Array.isArray(subjects) || !subjects.length) throw new Error('Bangumi snapshot is empty');
  try {
    const report = await grids.syncCatalog(subjects, corrections.aliases, corrections.supplements);
    console.log(JSON.stringify(report));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
