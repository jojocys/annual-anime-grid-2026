import { Worker, Job } from 'bullmq';
import { PrismaClient, WatchStatus } from '@prisma/client';
import { BangumiClient } from '../modules/bangumi/bangumi.client';
import { EncryptionService } from '../common/encryption.service';
import { RedisService } from '../common/redis.service';

interface ImportJobData {
  userId: string;
  jobId: string;
  mode: 'full' | 'incremental';
}

export function createBangumiWorker(deps: {
  redisUrl: string;
  prisma: PrismaClient;
  bangumi: BangumiClient;
  enc: EncryptionService;
}) {
  const { redisUrl, prisma, bangumi, enc } = deps;
  const url = new URL(redisUrl);
  const connection = { host: url.hostname, port: Number(url.port) || 6379, password: url.password || undefined };

  return new Worker<ImportJobData>(
    'bangumi-sync',
    async (job: Job<ImportJobData>) => {
      const { userId, jobId } = job.data;
      const dbJob = await prisma.importJob.update({
        where: { id: jobId },
        data: { status: 'running', started_at: new Date() },
      });

      const acct = await prisma.bangumiAccount.findUnique({ where: { user_id: userId } });
      if (!acct) throw new Error('account_unbound');

      const accessToken = await refreshIfNeeded(acct, prisma, bangumi, enc);

      let offset = 0;
      const limit = 50;
      let total = 0;
      let processed = 0;
      let errors = 0;

      try {
        while (true) {
          const page = await bangumi.listCollections(acct.bangumi_uid, { offset, limit, subject_type: 2 }, accessToken);
          if (offset === 0) total = page.total;
          for (const item of page.data ?? []) {
            try {
              const result = await upsertSubjectAndRecord(prisma, item, userId, bangumi);
              await prisma.importJobItem.create({
                data: {
                  job_id: jobId,
                  subject_id: item.subject_id,
                  ok: true,
                  message: result === 'skipped-mainland' ? 'skipped_mainland_production' : undefined,
                },
              });
              processed++;
            } catch (e: any) {
              errors++;
              await prisma.importJobItem.create({ data: { job_id: jobId, subject_id: item.subject_id, ok: false, message: e?.message?.slice(0, 200) } });
            }
            await prisma.importJob.update({ where: { id: jobId }, data: { processed, errors, total } });
          }
          if (page.data.length < limit) break;
          offset += limit;
        }
        await prisma.importJob.update({
          where: { id: jobId },
          data: { status: 'succeeded', finished_at: new Date(), total, processed, errors },
        });
        await prisma.bangumiAccount.update({ where: { user_id: userId }, data: { last_synced_at: new Date(), last_sync_error: null } });
        await prisma.notification.create({
          data: { user_id: userId, type: 'bangumi_sync', payload: { added: processed, errors, total, jobId } },
        });
      } catch (e: any) {
        await prisma.importJob.update({
          where: { id: jobId },
          data: { status: 'failed', finished_at: new Date(), error_log: { message: e?.message ?? 'unknown' } },
        });
        await prisma.bangumiAccount.update({ where: { user_id: userId }, data: { last_sync_error: e?.message?.slice(0, 200) } });
        throw e;
      }
    },
    { connection, concurrency: 2 },
  );
}

async function refreshIfNeeded(
  acct: { user_id: string; access_token_enc: Buffer; access_token_iv: Buffer; access_token_tag: Buffer; refresh_token_enc: Buffer; refresh_token_iv: Buffer; refresh_token_tag: Buffer; expires_at: Date },
  prisma: PrismaClient,
  bangumi: BangumiClient,
  enc: EncryptionService,
) {
  const now = new Date();
  let access = enc.decrypt(acct.access_token_enc, acct.access_token_iv, acct.access_token_tag);
  if (acct.expires_at <= new Date(now.getTime() + 60_000)) {
    const refresh = enc.decrypt(acct.refresh_token_enc, acct.refresh_token_iv, acct.refresh_token_tag);
    const next = await bangumi.refreshTokens(refresh);
    const ax = enc.encrypt(next.access_token);
    const rx = enc.encrypt(next.refresh_token);
    await prisma.bangumiAccount.update({
      where: { user_id: acct.user_id },
      data: {
        access_token_enc: ax.ciphertext, access_token_iv: ax.iv, access_token_tag: ax.tag,
        refresh_token_enc: rx.ciphertext, refresh_token_iv: rx.iv, refresh_token_tag: rx.tag,
        expires_at: new Date(Date.now() + next.expires_in * 1000),
      },
    });
    access = next.access_token;
  }
  return access;
}

const STUDIO_INFOBOX_KEYS = new Set([
  '动画制作',
  '動畫製作',
  'アニメーション制作',
  'animation production',
  'studio',
  '制作公司',
]);

const COUNTRY_REGION_INFOBOX_KEYS = [
  '制作国家',
  '制作国家/地区',
  '制作国家／地区',
  '制作国',
  '製作国',
  '製作國',
  '国家',
  '国家/地区',
  '国家／地区',
  '國家',
  '地区',
  '地區',
  '产地',
  '產地',
];

function flattenInfoboxValue(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap((item) => flattenInfoboxValue(item));
  if (value && typeof value === 'object' && 'v' in value && typeof value.v === 'string') return [value.v];
  return [];
}

function normalizeRegionText(input: string): string {
  return input
    .replace(/中國/g, '中国')
    .replace(/臺/g, '台')
    .replace(/澳門/g, '澳门')
    .replace(/\s+/g, '')
    .trim();
}

function isCountryOrRegionKey(key: string): boolean {
  const normalized = normalizeRegionText(key).toLowerCase();
  return COUNTRY_REGION_INFOBOX_KEYS.some((token) => normalized.includes(normalizeRegionText(token).toLowerCase()));
}

function hasMainlandSignal(text: string): boolean {
  const normalized = normalizeRegionText(text);
  if (!normalized) return false;
  if (/(中国大陆|大陆|中华人民共和国|国产动画|国产|国漫)/.test(normalized)) return true;

  const chunks = normalized.split(/[、,，;；/／|｜]+/).filter(Boolean);
  return chunks.some((chunk) => {
    if (!chunk.includes('中国')) return false;
    if (/(香港|台湾|澳门|日本|美国|韩国|英國|英国)/.test(chunk)) return false;
    return true;
  });
}

function isMainlandProduced(subject: any): boolean {
  const tags = Array.isArray(subject?.meta_tags) ? subject.meta_tags : [];
  if (tags.some((tag: string) => hasMainlandSignal(tag))) return true;

  const rows = Array.isArray(subject?.infobox) ? subject.infobox : [];
  return rows.some((row: any) => {
    if (!isCountryOrRegionKey(String(row?.key ?? ''))) return false;
    return hasMainlandSignal(flattenInfoboxValue(row.value).join(' / '));
  });
}

function extractStudios(subject: any): string[] {
  const rows = Array.isArray(subject?.infobox) ? subject.infobox : [];
  const studios = rows
    .filter((row: any) => STUDIO_INFOBOX_KEYS.has(String(row?.key ?? '').trim().toLowerCase()))
    .flatMap((row: any) => flattenInfoboxValue(row.value))
    .flatMap((value: string) => value.split(/[、,，;；/／\n]+/))
    .map((value: string) => value.trim().replace(/\s+/g, ' '))
    .filter((value: string) => value.length > 0 && value.length <= 80);

  return Array.from(new Set(studios));
}

async function replaceSubjectStudios(prisma: PrismaClient, subjectId: number, studios: string[]) {
  if (!studios.length) return;
  await prisma.$transaction([
    prisma.subjectStudio.deleteMany({ where: { subject_id: subjectId } }),
    prisma.subjectStudio.createMany({
      data: studios.map((studio) => ({ subject_id: subjectId, studio })),
      skipDuplicates: true,
    }),
  ]);
}

async function upsertSubjectAndRecord(prisma: PrismaClient, item: any, userId: string, bangumi: BangumiClient) {
  let s = item.subject;
  try {
    const detail = await bangumi.getSubject(item.subject_id);
    s = { ...s, ...detail };
  } catch {
    // Detail fetch improves metadata and curation, but a transient Bangumi
    // detail error should not block the user's whole collection sync.
  }
  if (isMainlandProduced(s)) return 'skipped-mainland';

  let studios = extractStudios(s);
  if (s && studios.length === 0) {
    const existingStudio = await prisma.subjectStudio.findFirst({
      where: { subject_id: item.subject_id },
      select: { id: true },
    });
    if (!existingStudio) {
      try {
        const detail = await bangumi.getSubject(item.subject_id);
        s = { ...s, ...detail };
        studios = extractStudios(detail);
      } catch {
        // Studio metadata is helpful but should not block collection import.
      }
    }
  }

  if (s) {
    await prisma.animeSubject.upsert({
      where: { id: item.subject_id },
      create: {
        id: item.subject_id, kind: 'TV',
        name: s.name, name_cn: s.name_cn ?? undefined,
        cover: s.images?.large ?? s.images?.common ?? undefined,
        air_date: s.date ? new Date(s.date) : undefined,
        air_weekday: s.air_weekday ?? undefined,
        episodes: s.total_episodes ?? undefined,
        bangumi_score: s.rating?.score ?? undefined,
        bangumi_voters: s.rating?.total ?? undefined,
        favorites: s.collection?.collect ?? undefined,
        cached_at: new Date(),
      },
      update: {
        name: s.name, name_cn: s.name_cn ?? undefined,
        cover: s.images?.large ?? s.images?.common ?? undefined,
        bangumi_score: s.rating?.score ?? undefined,
        bangumi_voters: s.rating?.total ?? undefined,
        favorites: s.collection?.collect ?? undefined,
        cached_at: new Date(),
      },
    });
    await replaceSubjectStudios(prisma, item.subject_id, studios);
  }

  const status = BangumiClient.collectionTypeToStatus(item.type);

  // Don't overwrite the user's site-side modifications: only insert if missing or source==='bangumi'.
  const existing = await prisma.userAnimeRecord.findUnique({ where: { user_id_subject_id: { user_id: userId, subject_id: item.subject_id } } });
  if (!existing) {
    await prisma.userAnimeRecord.create({
      data: {
        user_id: userId, subject_id: item.subject_id,
        status: status as WatchStatus,
        rating: item.rate || null,
        progress: item.ep_status ?? 0,
        tags: item.tags ?? [],
        visibility: 'public',
        source: 'bangumi',
      },
    });
  } else if (existing.source === 'bangumi') {
    await prisma.userAnimeRecord.update({
      where: { user_id_subject_id: { user_id: userId, subject_id: item.subject_id } },
      data: {
        status: status as WatchStatus,
        rating: item.rate || existing.rating,
        progress: item.ep_status ?? existing.progress,
        tags: item.tags ?? existing.tags,
        visibility: existing.visibility ?? 'public',
      },
    });
  }

  return 'imported';
}
