import {
  ApiError,
  SLOT_COUNT,
  type Anime,
  type AnimeGridApi,
  type DraftRecord,
  type GridPayload,
  type RequestOptions,
  type ResolvedSlot,
  type SearchPage,
  type ShareRecord,
} from '../api';
import { LEGACY_SLOT_COUNT } from '../../domain/slotCategories';
import { isEligible } from '../../domain/grid';
import { searchKey } from '../../domain/text';

/**
 * 真实后端 REST 适配器（参考实现，服务端接入方可直接对齐或修改）。
 *
 *   GET  {base}/anime/search?q=&cursor=&limit=   → SearchPage
 *   POST {base}/drafts                            body: GridPayload → { draftId, savedAt }
 *   PUT  {base}/drafts/{draftId}                  body: GridPayload → { draftId, savedAt }
 *   GET  {base}/drafts/{draftId}                  → DraftRecord   （404 → null）
 *   POST {base}/shares                            body: GridPayload → { shareId }
 *   GET  {base}/shares/{shareId}                  → ShareRecord   （404/410 → null）
 *
 * 错误映射：fetch 失败 → network；超时 → timeout；5xx/429 → server（可重试）；其余 4xx → validation。
 */
export interface HttpApiOptions {
  baseUrl: string;
  fullCatalog?: boolean;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  /** 可注入鉴权头等 */
  headers?: () => Record<string, string>;
}

export function createHttpApi(options: HttpApiOptions): AnimeGridApi {
  const base = options.baseUrl.replace(/\/+$/, '');
  const timeoutMs = options.timeoutMs ?? 10000;
  const doFetch = options.fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  let fullCatalog: Promise<SearchPage> | undefined;

  async function request<T>(method: string, path: string, body: unknown, opts: RequestOptions | undefined, nullOn: number[] = []): Promise<T | null> {
    const ctrl = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      ctrl.abort();
    }, timeoutMs);
    const onAbort = () => ctrl.abort();
    opts?.signal?.addEventListener('abort', onAbort, { once: true });
    let res: Response;
    try {
      res = await doFetch(`${base}${path}`, {
        method,
        headers: { Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...options.headers?.() },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: ctrl.signal,
        credentials: 'include',
      });
    } catch {
      if (opts?.signal?.aborted) throw new ApiError('aborted', 'aborted');
      if (timedOut) throw new ApiError('timeout', '请求超时');
      throw new ApiError('network', '网络连接失败');
    } finally {
      clearTimeout(timer);
      opts?.signal?.removeEventListener('abort', onAbort);
    }
    if (nullOn.includes(res.status)) return null;
    if (!res.ok) {
      let message = '';
      try {
        message = ((await res.json()) as { message?: string }).message ?? '';
      } catch {
        /* ignore */
      }
      if (res.status >= 500 || res.status === 429) throw new ApiError('server', message || `服务错误 ${res.status}`, { status: res.status });
      throw new ApiError('validation', message || `请求无效 ${res.status}`, { status: res.status });
    }
    try {
      return (await res.json()) as T;
    } catch {
      throw new ApiError('server', '响应格式错误', { status: res.status });
    }
  }

  return {
    async searchAnime(params, opts) {
      if (options.fullCatalog) {
        if (opts?.signal?.aborted) throw new ApiError('aborted', 'aborted');
        // Share the one initial fetch across searches, including when typing aborts an older query.
        fullCatalog ??= request<SearchPage>('GET', '/anime/catalog', undefined, undefined)
          .then((response) => {
            const page = parseSearchPage(response);
            return { ...page, total: page.items.length };
          })
          .catch((error: unknown) => {
            fullCatalog = undefined;
            throw error;
          });
        const page = await fullCatalog.catch((error: unknown) => {
          if (opts?.signal?.aborted) throw new ApiError('aborted', 'aborted');
          throw error;
        });
        if (opts?.signal?.aborted) throw new ApiError('aborted', 'aborted');
        const query = searchKey(params.query);
        if (!query) return page;
        const matches = page.items.flatMap((anime) => {
          const keys = [anime.titleZh, anime.titleOriginal, ...(anime.aliases ?? [])].map(searchKey);
          if (keys.includes(query)) return [{ anime, rank: 0 }];
          if (keys.some((key) => key.startsWith(query))) return [{ anime, rank: 1 }];
          if (keys.some((key) => key.includes(query))) return [{ anime, rank: 2 }];
          return [];
        }).sort((a, b) => a.rank - b.rank);
        return { items: matches.map(({ anime }) => anime), total: matches.length, nextCursor: null };
      }
      const qs = new URLSearchParams({ q: params.query ?? '' });
      if (params.cursor) qs.set('cursor', params.cursor);
      if (params.limit) qs.set('limit', String(params.limit));
      const page = await request<SearchPage>('GET', `/anime/search?${qs}`, undefined, opts);
      return parseSearchPage(page);
    },
    async saveDraft(payload: GridPayload, draftId, opts) {
      const r = draftId
        ? await request<{ draftId: string; savedAt: string }>('PUT', `/drafts/${encodeURIComponent(draftId)}`, payload, opts)
        : await request<{ draftId: string; savedAt: string }>('POST', '/drafts', payload, opts);
      if (!r || typeof r.draftId !== 'string') throw new ApiError('server', '响应格式错误');
      return { draftId: r.draftId, savedAt: String(r.savedAt ?? new Date().toISOString()) };
    },
    async loadDraft(draftId, opts): Promise<DraftRecord | null> {
      const r = await request<DraftRecord>('GET', `/drafts/${encodeURIComponent(draftId)}`, undefined, opts, [404]);
      if (!r) return null;
      return { draftId: String(r.draftId ?? draftId), nickname: String(r.nickname ?? ''), slots: parseSlots(r.slots, true), savedAt: String(r.savedAt ?? '') };
    },
    async createShare(payload, opts) {
      const r = await request<{ shareId: string }>('POST', '/shares', payload, opts);
      if (!r || typeof r.shareId !== 'string' || !r.shareId) throw new ApiError('server', '响应格式错误');
      return { shareId: r.shareId };
    },
    async getShare(shareId, opts): Promise<ShareRecord | null> {
      const r = await request<ShareRecord>('GET', `/shares/${encodeURIComponent(shareId)}`, undefined, opts, [404, 410]);
      if (!r) return null;
      const slots = parseSlots(r.slots, false) as ResolvedSlot[];
      return { shareId: String(r.shareId ?? shareId), nickname: String(r.nickname ?? ''), slots, createdAt: String(r.createdAt ?? '') };
    },
  };
}

/* ---- 响应校验：拒绝不符合契约的数据，避免 UI 崩溃 ---- */

const FORMATS = new Set(['TV', 'MOVIE', 'OVA', 'ONA', 'SPECIAL']);

export function parseAnime(raw: unknown): Anime | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' && typeof r.id !== 'number') return null;
  if (typeof r.titleZh !== 'string' && typeof r.titleOriginal !== 'string') return null;
  if (typeof r.premiereDate !== 'string' || !/^\d{4}(?:-\d{2}(?:-\d{2}(?:T.*)?)?)?$/.test(r.premiereDate)) return null;
  const titleOriginal = String(r.titleOriginal ?? r.titleZh);
  return {
    id: String(r.id),
    titleZh: String(r.titleZh || titleOriginal),
    titleOriginal,
    coverUrl: typeof r.coverUrl === 'string' && r.coverUrl ? r.coverUrl : null,
    premiereDate: r.premiereDate.slice(0, 10),
    format: (FORMATS.has(String(r.format)) ? r.format : 'TV') as Anime['format'],
    ...(Array.isArray(r.aliases) ? { aliases: r.aliases.filter((name): name is string => typeof name === 'string') } : {}),
  };
}

function parseSearchPage(page: SearchPage | null): SearchPage {
  if (!page || !Array.isArray(page.items)) throw new ApiError('server', '响应格式错误');
  const items = page.items
    .map(parseAnime)
    .filter((a): a is Anime => !!a && isEligible(a));
  return { items, nextCursor: typeof page.nextCursor === 'string' && page.nextCursor ? page.nextCursor : null, total: typeof page.total === 'number' ? page.total : undefined };
}

function parseSlots(raw: unknown, allowEmpty: boolean): (ResolvedSlot | null)[] {
  if (!Array.isArray(raw) || (raw.length !== SLOT_COUNT && raw.length !== LEGACY_SLOT_COUNT)) throw new ApiError('server', '响应格式错误');
  return raw.map((s) => {
    if (s === null && allowEmpty) return null;
    const anime = parseAnime((s as { anime?: unknown })?.anime);
    if (!anime) throw new ApiError('server', '响应格式错误');
    return { anime };
  });
}
