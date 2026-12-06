import { describe, expect, it } from 'vitest';
import { createHttpApi } from '../src/data/http/httpApi';

function fakeFetch(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return handler(url, init);
  }) as unknown as typeof fetch;
  return { f, calls };
}

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const anime = (id: string, date = '2026-01-04') => ({ id, titleZh: '星屑邮便局', titleOriginal: '星屑郵便局', coverUrl: '', premiereDate: date, format: 'TV' });

describe('http adapter', () => {
  it('maps search request/response and drops non-2026 items', async () => {
    const { f, calls } = fakeFetch(() => json({ items: [anime('1'), anime('2', '2025-12-01'), { bad: true }], nextCursor: 'abc', total: 3 }));
    const api = createHttpApi({ baseUrl: '/api/', fetchImpl: f });
    const page = await api.searchAnime({ query: '星屑 ', cursor: 'x', limit: 12 });
    expect(calls[0].url).toBe('/api/anime/search?q=%E6%98%9F%E5%B1%91+&cursor=x&limit=12');
    expect(page.items.map((a) => a.id)).toEqual(['1']);
    expect(page.items[0].coverUrl).toBeNull();
    expect(page.nextCursor).toBe('abc');
  });

  it('uses POST for new drafts and PUT for existing ones', async () => {
    const { f, calls } = fakeFetch(() => json({ draftId: 'd1', savedAt: '2026-01-01T00:00:00Z' }));
    const api = createHttpApi({ baseUrl: '/api', fetchImpl: f });
    const payload = { nickname: '', slots: Array(16).fill(null) };
    await api.saveDraft(payload, null);
    await api.saveDraft(payload, 'd1');
    expect(calls.map((c) => `${c.init.method} ${c.url}`)).toEqual(['POST /api/drafts', 'PUT /api/drafts/d1']);
    expect(JSON.parse(String(calls[0].init.body))).toEqual(payload);
  });

  it('returns null on 404 share and maps errors', async () => {
    const api404 = createHttpApi({ baseUrl: '/api', fetchImpl: fakeFetch(() => json({}, 404)).f });
    expect(await api404.getShare('x')).toBeNull();
    const api500 = createHttpApi({ baseUrl: '/api', fetchImpl: fakeFetch(() => json({}, 503)).f });
    await expect(api500.createShare({ nickname: '', slots: [] })).rejects.toMatchObject({ kind: 'server', retryable: true });
    const api400 = createHttpApi({ baseUrl: '/api', fetchImpl: fakeFetch(() => json({ message: '作品不在候选范围' }, 422)).f });
    await expect(api400.createShare({ nickname: '', slots: [] })).rejects.toMatchObject({ kind: 'validation', message: '作品不在候选范围', retryable: false });
    const apiNet = createHttpApi({ baseUrl: '/api', fetchImpl: fakeFetch(() => Promise.reject(new TypeError('Failed to fetch'))).f });
    await expect(apiNet.searchAnime({ query: '' })).rejects.toMatchObject({ kind: 'network' });
  });

  it('times out', async () => {
    const slow = fakeFetch((_u, init) => new Promise((_r, rej) => init.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError'))))).f;
    const api = createHttpApi({ baseUrl: '/api', fetchImpl: slow, timeoutMs: 20 });
    await expect(api.searchAnime({ query: '' })).rejects.toMatchObject({ kind: 'timeout' });
  });

  it('accepts new and legacy shares and rejects invalid lengths', async () => {
    const slots = Array.from({ length: 9 }, (_, i) => ({ anime: anime(String(i)), reason: i ? '' : '喜欢' }));
    const api = createHttpApi({ baseUrl: '/api', fetchImpl: fakeFetch(() => json({ shareId: 's1', nickname: 'n', slots, createdAt: 'x' })).f });
    const rec = await api.getShare('s1');
    expect(rec?.slots).toHaveLength(9);
    expect(rec?.slots[0]).toEqual({ anime: { ...anime('0'), coverUrl: null } });
    const current = createHttpApi({ baseUrl: '/api', fetchImpl: fakeFetch(() => json({ shareId: 's2', slots: Array(16).fill(slots[0]) })).f });
    expect((await current.getShare('s2'))?.slots).toHaveLength(16);
    const bad = createHttpApi({ baseUrl: '/api', fetchImpl: fakeFetch(() => json({ shareId: 's1', slots: slots.slice(0, 3) })).f });
    await expect(bad.getShare('s1')).rejects.toMatchObject({ kind: 'server' });
  });

  it('loads the annual catalog once and searches aliases while rejecting unknown dates', async () => {
    const items = [anime('1'), { ...anime('2', '2026-05-01'), aliases: ['光之夏'] }, anime('3', '2026'), anime('4', '2026-05'), anime('5', '2026-02-30')];
    const { f, calls } = fakeFetch(() => json({ items, nextCursor: null, total: 3 }));
    const api = createHttpApi({ baseUrl: '/api', fetchImpl: f, fullCatalog: true });
    const [all, match] = await Promise.all([api.searchAnime({ query: '' }), api.searchAnime({ query: '光之夏' })]);
    expect(calls.map((call) => call.url)).toEqual(['/api/anime/catalog']);
    expect(all.items.map((item) => item.id)).toEqual(['1', '2']);
    expect(match.items.map((item) => item.id)).toEqual(['2']);
    expect((await api.searchAnime({ query: '没有这部' })).total).toBe(0);
    expect(calls).toHaveLength(1);
  });
});
