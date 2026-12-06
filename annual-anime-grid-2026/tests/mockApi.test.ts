import { describe, expect, it } from 'vitest';
import { ApiError, type GridPayload } from '../src/data/api';
import { createMockApi, decodeMockShareId } from '../src/data/mock/mockApi';
import { DEFAULT_FAULTS, type MockFaults } from '../src/data/mock/faults';

function memStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

function setup(f: Partial<MockFaults> = {}) {
  const faults = { ...DEFAULT_FAULTS, latencyMs: 0, ...f };
  return { api: createMockApi({ storage: memStorage(), faults: () => faults }), faults };
}

describe('mock search', () => {
  it('matches Chinese title, original title, romaji and kana variants', async () => {
    const { api } = setup();
    expect((await api.searchAnime({ query: '星屑' })).items.map((a) => a.id)).toEqual(['a2601']);
    expect((await api.searchAnime({ query: '郵便局' })).items[0].id).toBe('a2601');
    expect((await api.searchAnime({ query: 'hoshikuzu' })).items[0].id).toBe('a2601');
    expect((await api.searchAnime({ query: 'どらごん' })).items[0].id).toBe('a2607');
    expect((await api.searchAnime({ query: 'ＧＡＬＡＸＹ' })).items[0].id).toBe('a2624');
  });

  it('only returns 2026 premieres', async () => {
    const { api } = setup();
    const all = await api.searchAnime({ query: '', limit: 50 });
    expect(all.items.length).toBeGreaterThan(30);
    expect(all.items.every((a) => a.premiereDate.startsWith('2026-'))).toBe(true);
    expect((await api.searchAnime({ query: '钢之旅人' })).items).toEqual([]);
  });

  it('paginates with cursor', async () => {
    const { api } = setup();
    const p1 = await api.searchAnime({ query: '', limit: 10 });
    const p2 = await api.searchAnime({ query: '', limit: 10, cursor: p1.nextCursor });
    expect(p1.nextCursor).toBe('10');
    expect(new Set([...p1.items, ...p2.items].map((a) => a.id)).size).toBe(20);
  });

  it('fails with retryable network error when injected, and honours abort', async () => {
    const { api, faults } = setup({ failSearch: true });
    await expect(api.searchAnime({ query: 'x' })).rejects.toMatchObject({ kind: 'network', retryable: true });
    faults.failSearch = false;
    faults.latencyMs = 50;
    const ctrl = new AbortController();
    const p = api.searchAnime({ query: 'x' }, { signal: ctrl.signal });
    ctrl.abort();
    await expect(p).rejects.toBeInstanceOf(ApiError);
  });
});

const ids = ['a2601', 'a2602', 'a2603', 'a2604', 'a2605', 'a2606', 'a2607', 'a2608', 'a2621', 'a2601', 'a2602', 'a2603', 'a2604', 'a2605', 'a2606', 'a2607'];
const full: GridPayload = { nickname: '测试君', slots: ids.map((id) => ({ animeId: id })) };

describe('mock drafts & shares', () => {
  it('saves and loads drafts (partial allowed)', async () => {
    const { api } = setup();
    const partial: GridPayload = { nickname: '', slots: [...full.slots.slice(0, 3), ...Array(13).fill(null)] };
    const { draftId } = await api.saveDraft(partial, null);
    const again = await api.saveDraft(full, draftId);
    expect(again.draftId).toBe(draftId);
    const rec = await api.loadDraft(draftId);
    expect(rec?.slots.filter(Boolean)).toHaveLength(16);
    expect(rec?.slots[0]?.anime.titleZh).toBe('星屑邮便局');
    expect(await api.loadDraft('nope')).toBeNull();
  });

  it('allows repeated titles and rejects out-of-range ids', async () => {
    const { api } = setup();
    const dup: GridPayload = { nickname: '', slots: [full.slots[0], full.slots[0], ...Array(14).fill(null)] };
    const { draftId } = await api.saveDraft(dup, null);
    expect((await api.loadDraft(draftId))?.slots.slice(0, 2).map((slot) => slot?.anime.id)).toEqual([ids[0], ids[0]]);
    const old: GridPayload = { nickname: '', slots: [{ animeId: 'a2503' }, ...Array(15).fill(null)] };
    await expect(api.saveDraft(old, null)).rejects.toMatchObject({ kind: 'validation' });
  });

  it('creates share only for full grids; share id round-trips unicode', async () => {
    const { api } = setup();
    await expect(api.createShare({ nickname: '', slots: [full.slots[0], ...Array(15).fill(null)] })).rejects.toMatchObject({ kind: 'validation' });
    const { shareId } = await api.createShare(full);
    expect(decodeMockShareId(shareId)?.n).toBe('测试君');
    const rec = await api.getShare(shareId);
    expect(rec?.slots.map((s) => s.anime.id)).toEqual(ids);
    expect(await api.getShare('garbage')).toBeNull();
    expect(await api.getShare('m1.!!!')).toBeNull();
  });
});
