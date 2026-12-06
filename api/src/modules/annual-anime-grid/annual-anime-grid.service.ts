import { BadGatewayException, BadRequestException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { AnnualAnimeGridSubject, Prisma } from '@prisma/client';
import { request } from 'undici';
import { z } from 'zod';
import { PrismaService } from '../../common/prisma.service';
import { RedisService } from '../../common/redis.service';
import { ANIME_TYPE, type BgmSubject, extractAliases, flattenInfoboxValue, httpsUrl, inferKind } from '../catalog/bangumi-mapper';
import { BangumiUnavailableError, CatalogService } from '../catalog/catalog.service';

const YEAR = 2026;
const SLOT_COUNT = 9;
const MAX_SUBJECT_ID = 2_147_483_647;
const MAX_COVER_BYTES = 8 * 1024 * 1024;
const FORMATS = { TV: 'TV', Movie: 'MOVIE', OVA: 'OVA', WEB: 'ONA', Special: 'SPECIAL' } as const;
const PREMIERE_KEYS = new Set(['放送开始', '放送開始', '上映年度', '首播', '上映日期']);
const COVER_URL = /^https:\/\/lain\.bgm\.tv\/pic\/cover\/[a-z]\/[a-z0-9/_-]+\.(?:jpe?g|png|webp|gif|avif)$/i;
const COVER_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);

export interface CatalogSupplement {
  id: number;
  title: string;
  original?: string;
  premiere: string;
  format: string;
}

const text = (limit: number) => z.string().trim().refine((value) => (
  !value.includes('\0') && Array.from(value).length <= limit
));

const slotInput = z.object({
  animeId: z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).refine((id) => id <= MAX_SUBJECT_ID),
});

const gridInput = z.object({
  nickname: text(20),
  slots: z.array(slotInput.nullable()).length(SLOT_COUNT),
}).strict();

const searchInput = z.object({
  q: text(120).default(''),
  cursor: z.string().regex(/^\d{1,5}$/).transform(Number).default('0'),
  limit: z.string().regex(/^(?:[1-9]|[1-4]\d|50)$/).transform(Number).default('12'),
});

const idInput = z.string().uuid();

function gridId(id: string) {
  if (!idInput.safeParse(id).success) throw new NotFoundException('找不到这个九宫格');
  return id;
}

function exactDate(value: string | undefined | null): Date | null {
  if (!value || !/^2026-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null;
}

function toCatalogRow(subject: BgmSubject, annualBrowse = false): AnnualAnimeGridSubject | null {
  if (!subject || subject.type !== ANIME_TYPE || subject.nsfw || !subject.name) return null;
  if (!Number.isInteger(subject.id) || subject.id <= 0 || subject.id > MAX_SUBJECT_ID || subject.id === 184017) return null;
  let date = exactDate(subject.date);
  if (!date && (!annualBrowse || subject.date)) return null;
  let month: number | null = null;
  if (!date) {
    const hints = (subject.infobox ?? []).filter((x) => PREMIERE_KEYS.has(x.key)).flatMap((x) => flattenInfoboxValue(x.value));
    for (const hint of hints) {
      const match = /^2026(?:年|[-/.])\s*(0?[1-9]|1[0-2])(?:月|[-/.])(?:(\d{1,2})(?:日|\b))?/.exec(hint.trim());
      if (!match) continue;
      month = Number(match[1]);
      if (match[2]) date = exactDate(['2026', String(month).padStart(2, '0'), match[2].padStart(2, '0')].join('-'));
      if (date) break;
    }
  }

  const cover = httpsUrl(subject.images?.large || subject.images?.common || subject.images?.medium);
  return {
    id: subject.id,
    title_zh: subject.name_cn?.trim() || subject.name,
    title_original: subject.name,
    cover_url: cover && COVER_URL.test(cover) ? cover : null,
    premiere_date: date,
    premiere_month: date ? date.getUTCMonth() + 1 : month,
    format: FORMATS[inferKind(subject)],
    popularity: Object.values(subject.collection ?? {}).reduce((sum, value) => sum + (Number.isInteger(value) ? value : 0), 0),
    aliases: extractAliases(subject).map((entry) => entry.alias),
    listed: annualBrowse,
  };
}

function presentAnime(subject: AnnualAnimeGridSubject) {
  return {
    id: String(subject.id),
    titleZh: subject.title_zh,
    titleOriginal: subject.title_original,
    coverUrl: subject.cover_url,
    premiereDate: subject.premiere_date?.toISOString().slice(0, 10)
      ?? (subject.premiere_month ? [YEAR, String(subject.premiere_month).padStart(2, '0')].join('-') : String(YEAR)),
    format: subject.format,
  };
}

type SearchPage = { items: ReturnType<typeof presentAnime>[]; nextCursor: string | null; total: number };

function presentSlots(slots: Prisma.JsonValue) {
  if (!Array.isArray(slots)) return [];
  return slots.map((slot) => slot && typeof slot === 'object' && !Array.isArray(slot) ? { anime: slot.anime } : null);
}

@Injectable()
export class AnnualAnimeGridService {
  constructor(
    private readonly catalog: CatalogService,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async search(input: unknown): Promise<SearchPage> {
    const parsed = searchInput.safeParse(input);
    if (!parsed.success) throw new BadRequestException('搜索参数无效');
    const { q, cursor: offset, limit } = parsed.data;
    const key = ['annual-anime-grid', YEAR, 'search', offset, limit, q.toLowerCase()].join(':');
    const cached = await this.redis.getJSON<SearchPage>(key);
    if (cached) return cached;

    const source = await this.catalog.searchAnimeByYear(q, YEAR, limit, offset).catch((error: unknown) => {
      if (error instanceof BangumiUnavailableError) throw new ServiceUnavailableException('Bangumi 暂时无法响应');
      throw error;
    });
    const subjects = new Map<number, AnnualAnimeGridSubject>();
    for (const entry of source.data) {
      const row = toCatalogRow(entry);
      if (row) subjects.set(row.id, row);
    }
    const rows = [...subjects.values()].sort((a, b) => a.id - b.id);
    if (rows.length) {
      // Lock subjects in a consistent order when pages from concurrent searches overlap.
      await this.prisma.$transaction(rows.map((row) => this.prisma.annualAnimeGridSubject.upsert({
        where: { id: row.id },
        update: {
          title_zh: row.title_zh, title_original: row.title_original, cover_url: row.cover_url,
          premiere_date: row.premiere_date, premiere_month: row.premiere_month, format: row.format,
        },
        create: row,
      })));
    }

    const next = offset + source.data.length;
    const page = {
      items: Array.from(subjects.values(), presentAnime),
      nextCursor: next > offset && next < source.total ? String(next) : null,
      total: source.total,
    };
    await this.redis.setJSON(key, page, 300);
    return page;
  }

  async readCatalog() {
    const rows = await this.prisma.annualAnimeGridSubject.findMany({
      where: { listed: true },
      orderBy: [{ popularity: 'desc' }, { premiere_date: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
    });
    if (!rows.length) throw new ServiceUnavailableException('全年动画目录尚未同步');
    const items = rows.map((row) => ({ ...presentAnime(row), aliases: row.aliases }));
    return { items, total: items.length, nextCursor: null };
  }

  async loadCover(id: string) {
    if (!/^[1-9]\d{0,9}$/.test(id) || Number(id) > MAX_SUBJECT_ID) throw new NotFoundException();
    const row = await this.prisma.annualAnimeGridSubject.findUnique({
      where: { id: Number(id) }, select: { cover_url: true },
    });
    if (!row?.cover_url || !COVER_URL.test(row.cover_url)) throw new NotFoundException();

    try {
      const { body, statusCode, headers } = await request(row.cover_url, {
        signal: AbortSignal.timeout(7_000),
        headers: { accept: 'image/*', 'user-agent': process.env.BANGUMI_USER_AGENT?.trim() || 'Anilist/0.1 (annual anime grid)' },
      });
      const contentType = String(headers['content-type'] ?? '').split(';', 1)[0].toLowerCase();
      if (statusCode !== 200 || !COVER_TYPES.has(contentType) || Number(headers['content-length']) > MAX_COVER_BYTES) {
        body.destroy();
        throw new BadGatewayException('Bangumi 封面暂时无法加载');
      }
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of body) {
        size += chunk.length;
        if (size > MAX_COVER_BYTES) throw new BadGatewayException('Bangumi 封面超过大小限制');
        chunks.push(chunk);
      }
      if (!size) throw new BadGatewayException('Bangumi 封面为空');
      return { contentType, buffer: Buffer.concat(chunks, size) };
    } catch (error) {
      if (error instanceof BadGatewayException) throw error;
      throw new BadGatewayException('Bangumi 封面暂时无法加载');
    }
  }

  async syncCatalog(subjects: BgmSubject[], aliases: Record<string, string[]>, supplements: CatalogSupplement[]) {
    const rows = new Map<number, AnnualAnimeGridSubject>();
    for (const subject of subjects) {
      const row = toCatalogRow(subject, true);
      if (!row) continue;
      row.aliases = [...new Set([...row.aliases, ...(aliases[row.id] ?? [])])];
      rows.set(row.id, row);
    }
    if (!rows.size) throw new Error('Bangumi returned no annual entries');
    let supplemented = 0;
    for (const entry of supplements) {
      if (!Number.isInteger(entry.id) || entry.id <= 0 || entry.id > MAX_SUBJECT_ID) throw new Error('Invalid supplemental subject ID');
      if (rows.has(entry.id)) continue;
      const date = exactDate(entry.premiere);
      const month = /^2026-(0[1-9]|1[0-2])$/.exec(entry.premiere);
      if (!date && !month && entry.premiere !== String(YEAR)) throw new Error('Invalid supplemental premiere');
      rows.set(entry.id, {
        id: entry.id, title_zh: entry.title, title_original: entry.original ?? entry.title, cover_url: null,
        premiere_date: date, premiere_month: date ? date.getUTCMonth() + 1 : month ? Number(month[1]) : null,
        format: entry.format, popularity: 0, aliases: aliases[entry.id] ?? [], listed: true,
      });
      supplemented++;
    }
    const ordered = [...rows.values()].sort((a, b) => a.id - b.id);
    await this.prisma.$transaction(async (tx) => {
      for (const row of ordered) {
        await tx.annualAnimeGridSubject.upsert({ where: { id: row.id }, create: row, update: row });
      }
      await tx.annualAnimeGridSubject.updateMany({
        where: { listed: true, id: { notIn: ordered.map((row) => row.id) } },
        data: { listed: false },
      });
    }, { timeout: 90_000 });
    return {
      total: ordered.length,
      dated: ordered.filter((row) => row.premiere_date).length,
      verifiedSupplements: supplemented,
    };
  }

  private async resolveGrid(input: unknown, isShare = false) {
    const parsed = gridInput.safeParse(input);
    if (!parsed.success) throw new BadRequestException('昵称或格子内容无效');
    const { nickname, slots } = parsed.data;
    const ids = slots.flatMap((slot) => slot ? [slot.animeId] : []);
    if (isShare && ids.length !== SLOT_COUNT) throw new BadRequestException('选满九部动画后才能分享');
    if (new Set(ids).size !== ids.length) throw new BadRequestException('同一部动画只能选一次');

    const subjects = new Map<number, AnnualAnimeGridSubject>();
    if (ids.length) {
      const rows = await this.prisma.annualAnimeGridSubject.findMany({ where: { id: { in: ids } } });
      for (const row of rows) subjects.set(row.id, row);
    }
    const resolvedSlots = slots.map((slot) => {
      if (!slot) return null;
      const row = subjects.get(slot.animeId);
      if (!row) throw new BadRequestException('有作品不在 2026 年动画目录中，请重新搜索后选择');
      return { anime: presentAnime(row) };
    });
    return { nickname, slots: resolvedSlots };
  }

  async saveDraft(input: unknown, id?: string) {
    const data = await this.resolveGrid(input);
    const row = id === undefined
      ? await this.prisma.annualAnimeGrid.create({ data })
      : await this.prisma.annualAnimeGrid.update({ where: { id: gridId(id), is_share: false }, data });
    return { draftId: row.id, savedAt: row.updated_at.toISOString() };
  }

  async loadDraft(id: string) {
    const row = await this.prisma.annualAnimeGrid.findUnique({ where: { id: gridId(id), is_share: false } });
    if (!row) throw new NotFoundException('找不到这个草稿');
    return { draftId: row.id, nickname: row.nickname, slots: presentSlots(row.slots), savedAt: row.updated_at.toISOString() };
  }

  async createShare(input: unknown) {
    const data = await this.resolveGrid(input, true);
    const row = await this.prisma.annualAnimeGrid.create({ data: { ...data, is_share: true } });
    return { shareId: row.id };
  }

  async loadShare(id: string) {
    const row = await this.prisma.annualAnimeGrid.findUnique({ where: { id: gridId(id), is_share: true } });
    if (!row) throw new NotFoundException('找不到这个分享');
    return { shareId: row.id, nickname: row.nickname, slots: presentSlots(row.slots), createdAt: row.created_at.toISOString() };
  }
}
