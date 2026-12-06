import { describe, expect, it } from 'vitest';
import type { Anime } from '../src/data/api';
import { applyAction, createHistory, emptyGrid, filledCount, historyReducer, nextEmptyIndex, NICKNAME_MAX, sanitizeGrid, signatureOf, toPayload } from '../src/domain/grid';

const mk = (id: string, date = '2026-04-01'): Anime => ({ id, titleZh: `作品${id}`, titleOriginal: `Orig ${id}`, coverUrl: null, premiereDate: date, format: 'TV' });

describe('grid actions', () => {
  it('places and replaces, supports repeated titles across categories, and rejects non-2026 entries', () => {
    let s = applyAction(emptyGrid(), { type: 'place', index: 0, anime: mk('a') });
    expect(s.slots[0]?.anime.id).toBe('a');
    s = applyAction(s, { type: 'place', index: 15, anime: mk('a') });
    expect(s.slots[15]?.anime.id).toBe('a');
    expect(applyAction(s, { type: 'place', index: 0, anime: mk('a') })).toBe(s);
    expect(applyAction(s, { type: 'place', index: 1, anime: mk('old', '2025-12-31') })).toBe(s); // wrong year
    s = applyAction(s, { type: 'place', index: 0, anime: mk('b') }); // replace
    expect(s.slots[0]?.anime.id).toBe('b');
    expect(filledCount(s)).toBe(2);
  });

  it('moves (swap / into empty), removes, clears but keeps nickname', () => {
    let s = emptyGrid();
    s = applyAction(s, { type: 'place', index: 0, anime: mk('a') });
    s = applyAction(s, { type: 'place', index: 1, anime: mk('b') });
    s = applyAction(s, { type: 'move', from: 0, to: 1 });
    expect(s.slots.slice(0, 2).map((x) => x?.anime.id)).toEqual(['b', 'a']);
    s = applyAction(s, { type: 'move', from: 0, to: 8 });
    expect(s.slots[0]?.anime.id).toBe(undefined);
    expect(s.slots[8]?.anime.id).toBe('b');
    s = applyAction(s, { type: 'setNickname', nickname: '阿宅' });
    s = applyAction(s, { type: 'remove', index: 8 });
    expect(filledCount(s)).toBe(1);
    s = applyAction(s, { type: 'clear' });
    expect(filledCount(s)).toBe(0);
    expect(s.nickname).toBe('阿宅');
  });

  it('clamps nickname length', () => {
    const s = applyAction(emptyGrid(), { type: 'setNickname', nickname: '好'.repeat(200) });
    expect(Array.from(s.nickname).length).toBe(NICKNAME_MAX);
  });

  it('finds next empty slot cyclically', () => {
    let s = emptyGrid();
    for (const i of [0, 1, 2, 4]) s = applyAction(s, { type: 'place', index: i, anime: mk(String(i)) });
    expect(nextEmptyIndex(s, 2)).toBe(3);
    expect(nextEmptyIndex(s, 15)).toBe(3);
  });

  it('sanitizes bad stored data', () => {
    const s = sanitizeGrid({ nickname: 123, slots: [{ anime: mk('a'), reason: '旧理由' }, { anime: mk('a') }, 'junk', null] });
    expect(s.slots).toHaveLength(16);
    expect(filledCount(s)).toBe(2);
    expect(s.slots.slice(9)).toEqual(Array(7).fill(null));
    expect(s.nickname).toBe('');
    expect(s.slots[0]).toEqual({ anime: mk('a') });
  });

  it('builds payload with trimmed text', () => {
    let s = applyAction(emptyGrid(), { type: 'place', index: 0, anime: mk('a') });
    s = applyAction(s, { type: 'setNickname', nickname: ' 我 ' });
    const p = toPayload(s);
    expect(p.nickname).toBe('我');
    expect(p.slots[0]).toEqual({ animeId: 'a' });
    expect(p.slots).toHaveLength(16);
  });
});

describe('history', () => {
  it('undo / redo discrete edits', () => {
    let h = createHistory();
    h = historyReducer(h, { type: 'edit', action: { type: 'place', index: 0, anime: mk('a') } });
    h = historyReducer(h, { type: 'edit', action: { type: 'place', index: 1, anime: mk('b') } });
    h = historyReducer(h, { type: 'undo' });
    expect(filledCount(h.present)).toBe(1);
    h = historyReducer(h, { type: 'redo' });
    expect(filledCount(h.present)).toBe(2);
    h = historyReducer(h, { type: 'edit', action: { type: 'clear' } });
    h = historyReducer(h, { type: 'undo' });
    expect(filledCount(h.present)).toBe(2);
  });

  it('coalesces continuous typing into one undo step', () => {
    let h = createHistory();
    for (const t of ['白', '白猫', '白猫！']) h = historyReducer(h, { type: 'edit', action: { type: 'setNickname', nickname: t }, coalesceKey: 'nickname' });
    h = historyReducer(h, { type: 'commitText' });
    h = historyReducer(h, { type: 'edit', action: { type: 'setNickname', nickname: '白猫！！' }, coalesceKey: 'nickname' });
    h = historyReducer(h, { type: 'undo' });
    expect(h.present.nickname).toBe('白猫！');
    h = historyReducer(h, { type: 'undo' });
    expect(h.present.nickname).toBe('');
  });

  it('ignores no-op edits', () => {
    const h = createHistory();
    expect(historyReducer(h, { type: 'edit', action: { type: 'remove', index: 3 } })).toBe(h);
    expect(signatureOf(h.present)).toBe(signatureOf(emptyGrid()));
  });
});
