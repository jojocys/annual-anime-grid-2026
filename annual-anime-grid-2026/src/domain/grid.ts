import { SLOT_COUNT, TARGET_YEAR, type Anime, type GridPayload, type ResolvedSlot } from '../data/api';
import { clampText } from './text';

export const NICKNAME_MAX = 20;
export const HISTORY_LIMIT = 100;

export type SlotEntry = ResolvedSlot;

export interface GridState {
  nickname: string;
  /** 恒为 9 项 */
  slots: (SlotEntry | null)[];
}

export type GridAction =
  | { type: 'place'; index: number; anime: Anime }
  | { type: 'remove'; index: number }
  | { type: 'move'; from: number; to: number }
  | { type: 'setNickname'; nickname: string }
  | { type: 'clear' }
  | { type: 'load'; state: GridState };

export function emptyGrid(): GridState {
  return { nickname: '', slots: Array.from({ length: SLOT_COUNT }, () => null) };
}

export function isEligible(anime: Anime): boolean {
  return anime.premiereDate.slice(0, 4) === String(TARGET_YEAR);
}

export function filledCount(state: GridState): number {
  return state.slots.reduce((n, s) => (s ? n + 1 : n), 0);
}

export function isComplete(state: GridState): boolean {
  return filledCount(state) === SLOT_COUNT;
}

export function slotIndexOf(state: GridState, animeId: string): number {
  return state.slots.findIndex((s) => s?.anime.id === animeId);
}

/** 从 index 之后（循环）寻找下一个空位；没有则返回 -1 */
export function nextEmptyIndex(state: GridState, after = -1): number {
  for (let step = 1; step <= SLOT_COUNT; step++) {
    const i = (after + step + SLOT_COUNT) % SLOT_COUNT;
    if (!state.slots[i]) return i;
  }
  return -1;
}

function inRange(i: number) {
  return Number.isInteger(i) && i >= 0 && i < SLOT_COUNT;
}

/** 规范化任意来源（本地缓存 / 服务端）的数据，保证结构合法 */
export function sanitizeGrid(raw: { nickname?: unknown; slots?: unknown }): GridState {
  const out = emptyGrid();
  out.nickname = typeof raw.nickname === 'string' ? clampText(raw.nickname, NICKNAME_MAX) : '';
  const seen = new Set<string>();
  if (Array.isArray(raw.slots)) {
    raw.slots.slice(0, SLOT_COUNT).forEach((s, i) => {
      const entry = s as Partial<SlotEntry> | null;
      const a = entry?.anime as Anime | undefined;
      if (!a || typeof a.id !== 'string' || typeof a.titleZh !== 'string' || seen.has(a.id)) return;
      seen.add(a.id);
      out.slots[i] = {
        anime: {
          id: a.id,
          titleZh: a.titleZh,
          titleOriginal: typeof a.titleOriginal === 'string' ? a.titleOriginal : a.titleZh,
          coverUrl: typeof a.coverUrl === 'string' && a.coverUrl ? a.coverUrl : null,
          premiereDate: typeof a.premiereDate === 'string' ? a.premiereDate : '',
          format: a.format ?? 'TV',
        },
      };
    });
  }
  return out;
}

/** 纯函数：应用一个编辑动作；无变化时返回原对象（便于历史记录判断） */
export function applyAction(state: GridState, action: GridAction): GridState {
  switch (action.type) {
    case 'place': {
      const { index, anime } = action;
      if (!inRange(index) || !isEligible(anime)) return state;
      const existing = slotIndexOf(state, anime.id);
      if (existing === index) return state;
      if (existing !== -1) return state; // 同一部作品不能占两个位置
      const slots = state.slots.slice();
      slots[index] = { anime };
      return { ...state, slots };
    }
    case 'remove': {
      if (!inRange(action.index) || !state.slots[action.index]) return state;
      const slots = state.slots.slice();
      slots[action.index] = null;
      return { ...state, slots };
    }
    case 'move': {
      const { from, to } = action;
      if (!inRange(from) || !inRange(to) || from === to || !state.slots[from]) return state;
      const slots = state.slots.slice();
      [slots[from], slots[to]] = [slots[to], slots[from]];
      return { ...state, slots };
    }
    case 'setNickname': {
      const nickname = clampText(action.nickname, NICKNAME_MAX);
      return nickname === state.nickname ? state : { ...state, nickname };
    }
    case 'clear': {
      // 清空九个位置，保留昵称。
      if (filledCount(state) === 0) return state;
      return { ...emptyGrid(), nickname: state.nickname };
    }
    case 'load':
      return sanitizeGrid(action.state);
  }
}

/* ---------------- 撤销 / 重做 ---------------- */

export interface History {
  past: GridState[];
  present: GridState;
  future: GridState[];
  /** 连续的文本输入合并为一步撤销 */
  coalesceKey: string | null;
}

export type HistoryAction =
  | { type: 'edit'; action: GridAction; coalesceKey?: string }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'commitText' }
  /** 替换整体状态且不可撤销（例如首次载入） */
  | { type: 'reset'; state: GridState };

export function createHistory(state: GridState = emptyGrid()): History {
  return { past: [], present: state, future: [], coalesceKey: null };
}

export function historyReducer(h: History, a: HistoryAction): History {
  switch (a.type) {
    case 'edit': {
      const next = applyAction(h.present, a.action);
      if (next === h.present) return h;
      const key = a.coalesceKey ?? null;
      if (key && key === h.coalesceKey) {
        return { ...h, present: next, future: [] };
      }
      const past = [...h.past, h.present].slice(-HISTORY_LIMIT);
      return { past, present: next, future: [], coalesceKey: key };
    }
    case 'undo': {
      if (h.past.length === 0) return h;
      const prev = h.past[h.past.length - 1];
      return { past: h.past.slice(0, -1), present: prev, future: [h.present, ...h.future], coalesceKey: null };
    }
    case 'redo': {
      if (h.future.length === 0) return h;
      const [next, ...rest] = h.future;
      return { past: [...h.past, h.present], present: next, future: rest, coalesceKey: null };
    }
    case 'commitText':
      return h.coalesceKey ? { ...h, coalesceKey: null } : h;
    case 'reset':
      return createHistory(sanitizeGrid(a.state));
  }
}

/* ---------------- 与数据层的转换 ---------------- */

export function toPayload(state: GridState): GridPayload {
  return {
    nickname: state.nickname.trim(),
    slots: state.slots.map((s) => (s ? { animeId: s.anime.id } : null)),
  };
}

/** 用于判断“是否有未保存修改 / 分享是否过期” */
export function signatureOf(state: GridState): string {
  return JSON.stringify(toPayload(state));
}
