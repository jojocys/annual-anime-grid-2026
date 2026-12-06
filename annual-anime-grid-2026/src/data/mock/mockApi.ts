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
  type SearchParams,
  type ShareRecord,
} from '../api';
import { LEGACY_SLOT_COUNT } from '../../domain/slotCategories';
import { isEligible } from '../../domain/grid';
import { searchKey } from '../../domain/text';
import { getCatalog, type CatalogEntry } from './catalog';
import { DEFAULT_FAULTS, type MockFaults } from './faults';

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface MockApiDeps {
  storage: KeyValueStorage;
  faults?: () => MockFaults;
  now?: () => Date;
  catalog?: () => CatalogEntry[];
}

const DRAFTS_KEY = 'anime-grid-2026:mock-server:drafts';
const SHARE_PREFIX = 'm1.';

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new ApiError('aborted', 'aborted'));
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        reject(new ApiError('aborted', 'aborted'));
      },
      { once: true },
    );
  });
}

/* ---- 分享 ID 编解码：模拟模式下把快照编码进 ID，链接可跨浏览器打开，无需服务端 ---- */

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): string {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

interface EncodedShare {
  n: string;
  s: string[];
  t: number;
}

export function encodeMockShareId(payload: GridPayload, at: Date): string {
  const data: EncodedShare = { n: payload.nickname, s: payload.slots.map((s) => s!.animeId), t: Math.floor(at.getTime() / 1000) };
  return SHARE_PREFIX + toBase64Url(JSON.stringify(data));
}

export function decodeMockShareId(id: string): EncodedShare | null {
  if (!id.startsWith(SHARE_PREFIX)) return null;
  try {
    const data = JSON.parse(fromBase64Url(id.slice(SHARE_PREFIX.length))) as Omit<EncodedShare, 's'> & { s: unknown[] };
    if (typeof data.n !== 'string' || !Array.isArray(data.s) || (data.s.length !== SLOT_COUNT && data.s.length !== LEGACY_SLOT_COUNT)) return null;
    const ids = data.s.map((slot) => Array.isArray(slot) ? slot[0] : slot);
    if (!ids.every((slot): slot is string => typeof slot === 'string')) return null;
    return { ...data, s: ids };
  } catch {
    return null;
  }
}

/* ---- 实现 ---- */

export function createMockApi(deps: MockApiDeps): AnimeGridApi {
  const faults = deps.faults ?? (() => DEFAULT_FAULTS);
  const now = deps.now ?? (() => new Date());
  const allEntries = deps.catalog ?? getCatalog;
  const catalog = () => allEntries().filter((e) => isEligible(e.anime));
  const byId = (id: string): Anime | undefined => allEntries().find((e) => e.anime.id === id)?.anime;

  async function simulate(failFlag: keyof MockFaults, opts?: RequestOptions) {
    const f = faults();
    await sleep(f.latencyMs, opts?.signal);
    if (f[failFlag]) throw new ApiError('network', '模拟网络故障');
  }

  function validatePayload(p: GridPayload, requireFull: boolean) {
    if (!Array.isArray(p.slots) || p.slots.length !== SLOT_COUNT) throw new ApiError('validation', '评选表数据格式错误');
    const ids = p.slots.filter(Boolean).map((s) => s!.animeId);
    if (ids.some((id) => {
      const anime = byId(id);
      return !anime || !isEligible(anime);
    })) throw new ApiError('validation', '包含不在候选范围内的作品');
    if (requireFull && ids.length !== SLOT_COUNT) throw new ApiError('validation', '需要填满 16 格才能分享');
  }

  function resolve(p: GridPayload): (ResolvedSlot | null)[] {
    return p.slots.map((s) => {
      const anime = s ? byId(s.animeId) : undefined;
      return anime ? { anime } : null;
    });
  }

  function readDrafts(): Record<string, { payload: GridPayload; savedAt: string }> {
    try {
      return JSON.parse(deps.storage.getItem(DRAFTS_KEY) || '{}');
    } catch {
      return {};
    }
  }

  return {
    async searchAnime(params: SearchParams, opts?: RequestOptions): Promise<SearchPage> {
      await simulate('failSearch', opts);
      const q = searchKey(params.query ?? '');
      const limit = Math.min(Math.max(params.limit ?? 12, 1), 50);
      const offset = Math.max(parseInt(params.cursor ?? '0', 10) || 0, 0);

      let matched: { anime: Anime; rank: number }[];
      if (!q) {
        matched = catalog().map((e) => ({ anime: e.anime, rank: 0 }));
      } else {
        matched = [];
        for (const e of catalog()) {
          let best = Infinity;
          for (const t of e.searchTexts) {
            const k = searchKey(t);
            if (k === q) best = Math.min(best, 0);
            else if (k.startsWith(q)) best = Math.min(best, 1);
            else if (k.includes(q)) best = Math.min(best, 2);
          }
          if (best < Infinity) matched.push({ anime: e.anime, rank: best });
        }
      }
      matched.sort((a, b) => a.rank - b.rank || a.anime.premiereDate.localeCompare(b.anime.premiereDate));
      const items = matched.slice(offset, offset + limit).map((m) => m.anime);
      const next = offset + limit < matched.length ? String(offset + limit) : null;
      return { items, nextCursor: next, total: matched.length };
    },

    async saveDraft(payload, draftId, opts) {
      await simulate('failSaveDraft', opts);
      validatePayload(payload, false);
      const drafts = readDrafts();
      const id = draftId && drafts[draftId] ? draftId : `d_${now().getTime().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
      const savedAt = now().toISOString();
      drafts[id] = { payload, savedAt };
      deps.storage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
      return { draftId: id, savedAt };
    },

    async loadDraft(draftId, opts): Promise<DraftRecord | null> {
      await simulate('failLoadDraft', opts);
      const rec = readDrafts()[draftId];
      if (!rec) return null;
      return { draftId, nickname: rec.payload.nickname, slots: resolve(rec.payload), savedAt: rec.savedAt };
    },

    async createShare(payload, opts) {
      await simulate('failCreateShare', opts);
      validatePayload(payload, true);
      return { shareId: encodeMockShareId(payload, now()) };
    },

    async getShare(shareId, opts): Promise<ShareRecord | null> {
      await simulate('failGetShare', opts);
      const data = decodeMockShareId(shareId);
      if (!data) return null;
      const slots: ResolvedSlot[] = [];
      for (const id of data.s) {
        const anime = byId(id);
        if (!anime) return null;
        slots.push({ anime });
      }
      return { shareId, nickname: data.n, slots, createdAt: new Date(data.t * 1000).toISOString() };
    },
  };
}
