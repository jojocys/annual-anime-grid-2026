import { Inject, Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { SeasonName } from '@prisma/client';
import { request } from 'undici';
import { PrismaService } from '../../common/prisma.service';
import { RedisService } from '../../common/redis.service';
import {
  ANIME_TYPE, BgmCharacter, BgmSubject, BgmSubjectCharacter,
  characterGender, characterNameCn, englishName, extractAliases, extractStaff, extractStudios, extractTags,
  httpsUrl, inferKind, isMainlandProduction, parseAirWeekday, parseDurationMin, parseEpisodes,
  pickSubjectCharacters, summaryColumns,
} from './bangumi-mapper';

const API = 'https://api.bgm.tv';
const WEB = 'https://bangumi.tv';
const INTERACTIVE_DOWN_KEY = 'catalog:interactive-down';
const INTERACTIVE_FETCH: FetchOpts = { maxWaitMs: 8_000, retries: 1 };
const DAY = 86_400_000;
const SEASONS: SeasonName[] = ['winter', 'spring', 'summer', 'autumn'];

export type ImportResult = 'imported' | 'fresh' | 'skipped' | 'not_found';

/** Full-sync scope: Bangumi top 300, two past seasons, cast for 150 subjects (~15–20 min at 1 req/s on first run). */
export const DEFAULT_FULL_SYNC = { rank: 300, seasons: 2, characters: 150 };

/** Thrown when Bangumi can't be reached (5xx / network) or the request queue is too long for an interactive call. */
export class BangumiUnavailableError extends Error {}

interface FetchOpts {
  /** Interactive callers give up instead of queueing behind a long batch. */
  maxWaitMs?: number;
  retries?: number;
  accept?: string;
  json?: object;
  timeoutMs?: number;
}

export interface SeasonInfo { id: string; year: number; season: SeasonName; starts: Date; ends: Date; months: number[] }

export function seasonInfo(year: number, season: SeasonName): SeasonInfo {
  const i = SEASONS.indexOf(season);
  const firstMonth = i * 3 + 1;
  return {
    id: `${year}-${season}`, year, season,
    starts: new Date(Date.UTC(year, firstMonth - 1, 1)),
    ends: new Date(Date.UTC(year, firstMonth + 2, 0)),
    months: [firstMonth, firstMonth + 1, firstMonth + 2],
  };
}

/** Anime seasons follow Japanese broadcast time. */
export function currentSeason(now = new Date()): SeasonInfo {
  const jst = new Date(now.getTime() + 9 * 3_600_000);
  return seasonInfo(jst.getUTCFullYear(), SEASONS[Math.floor(jst.getUTCMonth() / 3)]);
}

export function shiftSeason(s: SeasonInfo, delta: number): SeasonInfo {
  const idx = s.year * 4 + SEASONS.indexOf(s.season) + delta;
  return seasonInfo(Math.floor(idx / 4), SEASONS[((idx % 4) + 4) % 4]);
}

export function parseSeasonId(id: string): SeasonInfo | null {
  const m = /^(\d{4})-(winter|spring|summer|autumn)$/.exec(id);
  return m ? seasonInfo(Number(m[1]), m[2] as SeasonName) : null;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

@Injectable()
export class CatalogService implements OnApplicationBootstrap {
  private readonly logger = new Logger('Catalog');
  private nextSlot = 0;
  intervalMs = 1000;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    @Inject('CONFIG') private readonly cfg: Record<string, string>,
  ) {}

  private get autoSync() {
    return this.cfg.CATALOG_AUTO_SYNC === 'true';
  }

  // =====================================================================
  // HTTP — one polite request stream per process (Bangumi asks for a UA and modest rate)
  // =====================================================================

  private async pace(maxWaitMs?: number) {
    const now = Date.now();
    const wait = Math.max(0, this.nextSlot - now);
    if (maxWaitMs !== undefined && wait > maxWaitMs) throw new BangumiUnavailableError('queue_busy');
    this.nextSlot = Math.max(now, this.nextSlot) + this.intervalMs;
    if (wait) await sleep(wait);
  }

  private async fetchText(url: string, opts: FetchOpts = {}): Promise<{ status: number; text: string }> {
    const retries = opts.retries ?? 3;
    const method = opts.json ? 'POST' : 'GET';
    let lastStatus = 0;
    for (let attempt = 0; attempt <= retries; attempt++) {
      await this.pace(opts.maxWaitMs);
      try {
        const { statusCode, body, headers } = await request(url, {
          method,
          headers: {
            'user-agent': this.cfg.BANGUMI_USER_AGENT || 'anilist-cl/0.1',
            accept: opts.accept ?? 'application/json',
            ...(opts.json ? { 'content-type': 'application/json' } : {}),
          },
          body: opts.json ? JSON.stringify(opts.json) : undefined,
          headersTimeout: opts.timeoutMs ?? 15_000,
          bodyTimeout: opts.timeoutMs ?? 20_000,
        });
        const text = await body.text();
        lastStatus = statusCode;
        if (statusCode === 429 || statusCode >= 500) {
          if (attempt < retries) {
            const retryAfter = Number(headers['retry-after']);
            await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 2000 * 2 ** attempt);
          }
          continue;
        }
        return { status: statusCode, text };
      } catch (e: any) {
        this.logger.warn(`${method} ${url} failed: ${e?.message ?? e}`);
        if (attempt < retries) await sleep(2000 * 2 ** attempt);
      }
    }
    throw new BangumiUnavailableError(`bangumi_unavailable_${lastStatus || 'network'}`);
  }

  /** JSON GET against api.bgm.tv; 404 → null. */
  private async getJson<T>(path: string, opts?: FetchOpts): Promise<T | null> {
    const { status, text } = await this.fetchText(`${API}${path}`, opts);
    if (status === 404) return null;
    if (status !== 200) throw new BangumiUnavailableError(`bangumi_${status}`);
    return JSON.parse(text) as T;
  }

  /**
   * Page-view triggered calls: after one failure, skip Bangumi for a minute so visitors
   * get the cached data immediately instead of waiting on retries while Bangumi is down.
   */
  private async interactive<T>(call: () => Promise<T>): Promise<T> {
    if (await this.redis.client.exists(INTERACTIVE_DOWN_KEY)) throw new BangumiUnavailableError('recently_down');
    try {
      return await call();
    } catch (e) {
      if (e instanceof BangumiUnavailableError && e.message !== 'queue_busy') {
        await this.redis.client.set(INTERACTIVE_DOWN_KEY, '1', 'EX', 60);
      }
      throw e;
    }
  }

  // =====================================================================
  // Subjects
  // =====================================================================

  /**
   * Fetch /v0/subjects/:id and upsert the full catalog row (tags, studios, staff, aliases).
   * Non-anime, NSFW and mainland-China productions are skipped (content policy, see prune-cn-titles.ts).
   */
  async importSubject(id: number, opts: { maxAgeMs?: number; interactive?: boolean } = {}): Promise<ImportResult> {
    if (opts.maxAgeMs !== undefined) {
      const existing = await this.prisma.animeSubject.findUnique({ where: { id }, select: { synced_at: true } });
      if (existing?.synced_at && Date.now() - existing.synced_at.getTime() < opts.maxAgeMs) return 'fresh';
    }
    const missKey = `catalog:miss:subject:${id}`;
    if (opts.interactive && (await this.redis.client.exists(missKey))) return 'not_found';

    const s = opts.interactive
      ? await this.interactive(() => this.getJson<BgmSubject>(`/v0/subjects/${id}`, INTERACTIVE_FETCH))
      : await this.getJson<BgmSubject>(`/v0/subjects/${id}`);
    if (!s) {
      await this.redis.client.set(missKey, '1', 'EX', 86_400);
      return 'not_found';
    }
    if (s.type !== ANIME_TYPE || s.nsfw || isMainlandProduction(s)) {
      await this.redis.client.set(missKey, '1', 'EX', 86_400);
      return 'skipped';
    }
    await this.saveSubject(s);
    return 'imported';
  }

  private async saveSubject(s: BgmSubject) {
    const collection = s.collection ?? {};
    const collected = Object.values(collection).reduce<number>((a, b) => a + (typeof b === 'number' ? b : 0), 0);
    const data = {
      kind: inferKind(s),
      name: s.name,
      name_cn: s.name_cn || null,
      name_en: englishName(s),
      ...summaryColumns(s.summary),
      cover: httpsUrl(s.images?.large ?? s.images?.common ?? s.images?.medium) ?? null,
      air_date: s.date ? new Date(s.date) : null,
      air_weekday: parseAirWeekday(s),
      episodes: parseEpisodes(s) ?? null,
      duration_min: parseDurationMin(s) ?? null,
      original_work: extractStaff(s).find((x) => x.role === '原作')?.name ?? null,
      bangumi_score: s.rating?.score || null,
      bangumi_voters: s.rating?.total || null,
      bangumi_rank: s.rating?.rank || null,
      favorites: collected || null,
      cached_at: new Date(),
      synced_at: new Date(),
    };
    const aliases = extractAliases(s);
    const studios = extractStudios(s);
    const staff = extractStaff(s);
    const tags = extractTags(s);

    await this.prisma.$transaction(async (tx) => {
      await tx.animeSubject.upsert({ where: { id: s.id }, create: { id: s.id, ...data }, update: data });
      await tx.subjectAlias.deleteMany({ where: { subject_id: s.id } });
      await tx.subjectStudio.deleteMany({ where: { subject_id: s.id } });
      await tx.subjectStaff.deleteMany({ where: { subject_id: s.id } });
      await tx.subjectTag.deleteMany({ where: { subject_id: s.id } });
      if (aliases.length) await tx.subjectAlias.createMany({ data: aliases.map((a) => ({ subject_id: s.id, ...a })) });
      if (studios.length) await tx.subjectStudio.createMany({ data: studios.map((studio) => ({ subject_id: s.id, studio })) });
      if (staff.length) await tx.subjectStaff.createMany({ data: staff.map((x) => ({ subject_id: s.id, ...x })) });
      if (tags.length) await tx.subjectTag.createMany({ data: tags.map((t) => ({ subject_id: s.id, ...t })), skipDuplicates: true });
    }, { timeout: 30_000 });
    await this.redis.client.del(`subject:${s.id}`);
  }

  // =====================================================================
  // Characters
  // =====================================================================

  /** Link a subject's main/supporting cast, then fetch full details for the leads. */
  async importSubjectCharacters(subjectId: number, opts: { detailLeads?: number } = {}) {
    const list = await this.getJson<BgmSubjectCharacter[]>(`/v0/subjects/${subjectId}/characters`);
    const picked = pickSubjectCharacters(list ?? []);

    for (const c of picked) {
      const base = {
        name: c.name,
        image: httpsUrl(c.images?.large ?? c.images?.medium) ?? null,
        cv: c.actors?.[0]?.name ? [c.actors[0].name] : [],
      };
      await this.prisma.character.upsert({ where: { id: c.id }, create: { id: c.id, ...base }, update: base });
    }
    await this.prisma.$transaction([
      this.prisma.subjectCharacter.deleteMany({ where: { subject_id: subjectId } }),
      this.prisma.subjectCharacter.createMany({
        data: picked.map((c) => ({ subject_id: subjectId, character_id: c.id, role: c.relation })),
        skipDuplicates: true,
      }),
      this.prisma.animeSubject.update({ where: { id: subjectId }, data: { characters_synced_at: new Date() } }),
    ]);
    await this.redis.client.del(`subject:${subjectId}`);

    const leads = picked.filter((c) => c.relation === '主角').slice(0, opts.detailLeads ?? 4);
    for (const c of leads) await this.importCharacter(c.id, { maxAgeMs: 30 * DAY });
    return picked.length;
  }

  /** Fetch /v0/characters/:id (gender, summary, Chinese name, popularity). */
  async importCharacter(id: number, opts: { maxAgeMs?: number; interactive?: boolean; linkSubjects?: boolean } = {}) {
    const existing = await this.prisma.character.findUnique({ where: { id }, select: { synced_at: true } });
    if (opts.maxAgeMs !== undefined && existing?.synced_at && Date.now() - existing.synced_at.getTime() < opts.maxAgeMs) {
      return true;
    }
    const fetchOpts = opts.interactive ? INTERACTIVE_FETCH : undefined;
    const c = opts.interactive
      ? await this.interactive(() => this.getJson<BgmCharacter>(`/v0/characters/${id}`, fetchOpts))
      : await this.getJson<BgmCharacter>(`/v0/characters/${id}`);
    if (!c || c.type !== 1) return false;

    const summary = summaryColumns(c.summary);
    const data = {
      name: c.name,
      name_cn: characterNameCn(c) ?? null,
      gender: characterGender(c.gender),
      image: httpsUrl(c.images?.large ?? c.images?.medium) ?? null,
      summary_zh_cn: summary.summary_zh_cn ?? null,
      summary_ja: summary.summary_ja ?? null,
      bangumi_collects: c.stat?.collects ?? null,
      synced_at: new Date(),
    };
    await this.prisma.character.upsert({ where: { id }, create: { id, ...data }, update: data });

    if (opts.linkSubjects) {
      const subjects = await this.getJson<{ id: number; type: number; staff: string }[]>(
        `/v0/characters/${id}/subjects`, fetchOpts,
      ).catch(() => null);
      const animeIds = (subjects ?? []).filter((x) => x.type === ANIME_TYPE).map((x) => x.id);
      const known = animeIds.length
        ? await this.prisma.animeSubject.findMany({ where: { id: { in: animeIds } }, select: { id: true } })
        : [];
      if (known.length) {
        const role = new Map((subjects ?? []).map((x) => [x.id, x.staff || '配角']));
        await this.prisma.subjectCharacter.createMany({
          data: known.map((s) => ({ subject_id: s.id, character_id: id, role: role.get(s.id) ?? '配角' })),
          skipDuplicates: true,
        });
      }
    }
    return true;
  }

  // =====================================================================
  // On-demand helpers for request handlers
  // =====================================================================

  /** Run a catalog task in the background, de-duplicated across requests. */
  runInBackground(key: string, task: () => Promise<unknown>) {
    const lockKey = `catalog:bg:${key}`;
    void this.redis.client.set(lockKey, '1', 'EX', 600, 'NX').then((ok) => {
      if (!ok) return;
      task()
        .catch((e) => this.logger.warn(`background ${key} failed: ${e?.message ?? e}`))
        .finally(() => this.redis.client.del(lockKey).catch(() => null));
    });
  }

  /** Bangumi keyword search (legacy endpoint — the v0 search API is unreliable). Cached 10 min. */
  async searchSubjects(q: string, limit: number) {
    const key = `catalog:search:${limit}:${q.toLowerCase()}`;
    const cached = await this.redis.getJSON<any[]>(key);
    if (cached) return cached;
    const { status, text } = await this.interactive(() => this.fetchText(
      `${API}/search/subject/${encodeURIComponent(q)}?type=${ANIME_TYPE}&responseGroup=small&max_results=${limit}`,
      { maxWaitMs: 3_000, retries: 0 },
    ));
    if (status !== 200) return [];
    const parsed = JSON.parse(text) as { list?: { id: number; name: string; name_cn?: string; air_date?: string; images?: { large?: string; common?: string } }[] };
    const rows = (parsed.list ?? []).map((x) => ({
      id: x.id,
      name: x.name,
      name_cn: x.name_cn || null,
      cover: httpsUrl(x.images?.common ?? x.images?.large) ?? null,
      air_date: x.air_date || null,
    }));
    await this.redis.setJSON(key, rows, 600);
    return rows;
  }

  async searchAnimeByYear(keyword: string, year: number, limit: number, offset: number) {
    const query = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    const { status, text } = await this.interactive(() => this.fetchText(`${API}/v0/search/subjects?${query}`, {
      maxWaitMs: 2_000,
      retries: 0,
      timeoutMs: 6_000,
      json: {
        keyword,
        sort: keyword ? 'match' : 'heat',
        filter: {
          type: [ANIME_TYPE],
          air_date: [`>=${year}-01-01`, `<${year + 1}-01-01`],
          nsfw: false,
        },
      },
    }));
    if (status !== 200) throw new BangumiUnavailableError(`bangumi_${status}`);
    try {
      const page = JSON.parse(text) as { data: BgmSubject[]; total: number };
      if (Array.isArray(page?.data) && Number.isSafeInteger(page.total) && page.total >= 0) return page;
    } catch {
      // Treat an invalid upstream response as a retryable failure.
    }
    throw new BangumiUnavailableError('bangumi_invalid_search_response');
  }

  async listAnimeByYear(year: number) {
    const subjects = new Map<number, BgmSubject>();
    let offset = 0;
    let expected: number | undefined;
    while (true) {
      const qs = new URLSearchParams({
        type: String(ANIME_TYPE), year: String(year), sort: 'date',
        limit: '100', offset: String(offset),
      });
      const page = await this.getJson<{ data: BgmSubject[]; total: number }>(
        '/v0/subjects?' + qs, { retries: 2 },
      );
      if (!page || !Array.isArray(page.data) || !Number.isSafeInteger(page.total) || page.total <= 0) {
        throw new BangumiUnavailableError('bangumi_invalid_browse_response');
      }
      expected ??= page.total;
      if (expected !== page.total || !page.data.length) {
        throw new BangumiUnavailableError('bangumi_catalog_changed_during_sync');
      }
      for (const subject of page.data) subjects.set(subject.id, subject);
      offset += page.data.length;
      if (offset >= expected) break;
    }
    if (subjects.size !== expected) throw new BangumiUnavailableError('bangumi_incomplete_catalog');
    return [...subjects.values()];
  }

  // =====================================================================
  // Source lists
  // =====================================================================

  async calendar(): Promise<{ id: number; weekday: number }[]> {
    const days = await this.getJson<{ weekday: { id: number }; items: { id: number; type: number }[] }[]>('/calendar');
    return (days ?? []).flatMap((d) => d.items.filter((it) => it.type === ANIME_TYPE).map((it) => ({ id: it.id, weekday: d.weekday.id })));
  }

  /** Subject ids scraped from a bangumi.tv browser listing (robots.txt allows /anime/browser). */
  private async browserPageIds(url: string): Promise<number[]> {
    const { status, text } = await this.fetchText(url, { accept: 'text/html' });
    if (status !== 200) return [];
    return Array.from(text.matchAll(/id="item_(\d+)"/g), (m) => Number(m[1]));
  }

  /** Top-ranked anime ids, in Bangumi rank order. v0 browse API first, bangumi.tv ranking page as fallback. */
  async rankedIds(limit: number): Promise<number[]> {
    const ids: number[] = [];
    try {
      while (ids.length < limit) {
        const page = await this.getJson<{ data: { id: number; rating?: { rank?: number } }[] }>(
          `/v0/subjects?type=${ANIME_TYPE}&sort=rank&limit=50&offset=${ids.length}`, { retries: 1 },
        );
        const ranked = (page?.data ?? []).filter((x) => (x.rating?.rank ?? 0) > 0).map((x) => x.id);
        if (!ranked.length) break;
        ids.push(...ranked);
      }
      if (ids.length) return ids.slice(0, limit);
    } catch {
      this.logger.warn('v0 browse API unavailable — falling back to bangumi.tv ranking pages');
    }
    for (let p = 1; ids.length < limit && p <= 60; p++) {
      const page = await this.browserPageIds(`${WEB}/anime/browser/?sort=rank&page=${p}`);
      if (!page.length) break;
      ids.push(...page.filter((id) => !ids.includes(id)));
    }
    return ids.slice(0, limit);
  }

  /** Anime premiering in a given month (bangumi.tv airtime listing), best-ranked first. */
  async airtimeIds(year: number, month: number, maxPages = 3): Promise<number[]> {
    const ids: number[] = [];
    for (let p = 1; p <= maxPages; p++) {
      const page = await this.browserPageIds(`${WEB}/anime/browser/airtime/${year}-${month}?sort=rank&page=${p}`);
      const fresh = page.filter((id) => !ids.includes(id));
      if (!fresh.length) break;
      ids.push(...fresh);
    }
    return ids;
  }

  // =====================================================================
  // Sync jobs (idempotent upserts — never wipe tables; user data stays intact)
  // =====================================================================

  private async ensureSeason(s: SeasonInfo) {
    await this.prisma.animeSeason.upsert({
      where: { id: s.id },
      create: { id: s.id, year: s.year, season: s.season, starts_at: s.starts, ends_at: s.ends },
      update: {},
    });
  }

  private async upsertBroadcast(subjectId: number, seasonId: string, weekday: number) {
    await this.prisma.animeBroadcast.upsert({
      where: { subject_id_season_id: { subject_id: subjectId, season_id: seasonId } },
      create: { subject_id: subjectId, season_id: seasonId, weekday },
      update: { weekday },
    });
  }

  /** Everything airing this week (Bangumi 每日放送) → current season. */
  async syncCalendar(log = (m: string) => this.logger.log(m)) {
    const season = currentSeason();
    await this.ensureSeason(season);
    const items = await this.calendar();
    log(`calendar: ${items.length} anime airing → ${season.id}`);
    let linked = 0;
    for (const it of items) {
      const r = await this.importSubject(it.id, { maxAgeMs: 20 * 3_600_000 }).catch(() => 'not_found' as const);
      if (r !== 'imported' && r !== 'fresh') continue;
      await this.prisma.animeSubject.update({ where: { id: it.id }, data: { air_weekday: it.weekday } });
      await this.upsertBroadcast(it.id, season.id, it.weekday);
      linked++;
    }
    await this.redis.client.del(`season:${season.id}:broadcasts`);
    log(`calendar: ${linked} linked to ${season.id}`);
    return linked;
  }

  /** Bangumi ranking top-N (the site's default anime ranking). */
  async syncRanked(limit: number, log = (m: string) => this.logger.log(m)) {
    const ids = await this.rankedIds(limit);
    log(`ranked: ${ids.length} ids`);
    let done = 0;
    for (const id of ids) {
      await this.importSubject(id, { maxAgeMs: 6 * DAY }).catch((e) => log(`  ! ${id} ${e?.message ?? e}`));
      if (++done % 25 === 0) log(`ranked: ${done}/${ids.length}`);
    }
    await this.redis.client.del('rk:anime:bangumi:all');
    return done;
  }

  /** Back-fill one season from the bangumi.tv airtime listing. */
  async syncSeason(season: SeasonInfo, log = (m: string) => this.logger.log(m)) {
    await this.ensureSeason(season);
    let linked = 0;
    for (const month of season.months) {
      const ids = await this.airtimeIds(season.year, month);
      log(`season ${season.id}: ${season.year}-${month} → ${ids.length} ids`);
      for (const id of ids) {
        const r = await this.importSubject(id, { maxAgeMs: 30 * DAY }).catch(() => 'not_found' as const);
        if (r !== 'imported' && r !== 'fresh') continue;
        const subject = await this.prisma.animeSubject.findUnique({ where: { id }, select: { air_weekday: true, kind: true } });
        // Only weekly series belong on the schedule (movies / OVAs / specials are still in the catalog).
        if (!subject?.air_weekday || (subject.kind !== 'TV' && subject.kind !== 'WEB')) continue;
        await this.upsertBroadcast(id, season.id, subject.air_weekday);
        linked++;
      }
    }
    await this.redis.client.del(`season:${season.id}:broadcasts`);
    log(`season ${season.id}: ${linked} linked`);
    return linked;
  }

  /** Cast for subjects that don't have it yet: current season first, then by Bangumi rank. */
  async syncCharacters(limit: number, log = (m: string) => this.logger.log(m)) {
    const season = currentSeason();
    const current = await this.prisma.animeSubject.findMany({
      where: { characters_synced_at: null, broadcasts: { some: { season_id: season.id } } },
      select: { id: true }, take: limit,
    });
    const ranked = await this.prisma.animeSubject.findMany({
      where: { characters_synced_at: null, bangumi_rank: { not: null }, id: { notIn: current.map((x) => x.id) } },
      orderBy: { bangumi_rank: 'asc' },
      select: { id: true }, take: Math.max(0, limit - current.length),
    });
    const ids = [...current, ...ranked].map((x) => x.id);
    log(`characters: ${ids.length} subjects`);
    let done = 0;
    for (const id of ids) {
      await this.importSubjectCharacters(id).catch((e) => log(`  ! ${id} ${e?.message ?? e}`));
      if (++done % 10 === 0) log(`characters: ${done}/${ids.length}`);
    }
    await this.redis.client.del('rk:char:all:bangumi', 'rk:char:male:bangumi', 'rk:char:female:bangumi', 'rk:char:other:bangumi');
    return done;
  }

  /** Full refresh used by the CLI and first boot. */
  async syncAll(opts: { rank: number; seasons: number; characters: number }, log = (m: string) => this.logger.log(m)) {
    await this.syncCalendar(log);
    if (opts.rank > 0) await this.syncRanked(opts.rank, log);
    const current = currentSeason();
    for (let i = 1; i <= opts.seasons; i++) await this.syncSeason(shiftSeason(current, -i), log);
    if (opts.characters > 0) await this.syncCharacters(opts.characters, log);
  }

  private async withLock(name: string, ttlSec: number, fn: () => Promise<unknown>) {
    const key = `catalog:lock:${name}`;
    if (!(await this.redis.client.set(key, '1', 'EX', ttlSec, 'NX'))) {
      this.logger.log(`${name}: another sync is running, skipped`);
      return;
    }
    try {
      await fn();
    } catch (e: any) {
      this.logger.error(`${name} failed: ${e?.message ?? e}`);
    } finally {
      await this.redis.client.del(key).catch(() => null);
    }
  }

  // =====================================================================
  // Schedules (production only — CATALOG_AUTO_SYNC)
  // =====================================================================

  /** Fresh deployment with an empty catalog: populate it without waiting for the first cron tick. */
  onApplicationBootstrap() {
    if (!this.autoSync) return;
    void (async () => {
      const count = await this.prisma.animeSubject.count({ where: { synced_at: { not: null } } });
      if (count >= 50) return;
      this.logger.log('catalog is empty — running initial Bangumi sync in the background');
      await this.withLock('all', 6 * 3600, () => this.syncAll(DEFAULT_FULL_SYNC));
    })().catch((e) => this.logger.error(`initial sync failed: ${e?.message ?? e}`));
  }

  @Cron('0 20 4 * * *', { timeZone: 'Asia/Tokyo' })
  async dailySync() {
    if (!this.autoSync) return;
    await this.withLock('daily', 3 * 3600, async () => {
      await this.syncCalendar();
      await this.syncCharacters(40);
    });
  }

  @Cron('0 40 5 * * 1', { timeZone: 'Asia/Tokyo' })
  async weeklySync() {
    if (!this.autoSync) return;
    await this.withLock('weekly', 6 * 3600, async () => {
      await this.syncRanked(300);
      await this.syncSeason(shiftSeason(currentSeason(), -1));
      await this.syncCharacters(100);
    });
  }
}
