import { sanitizeGrid, type GridState } from '../domain/grid';
import type { GridPayload } from '../data/api';

/**
 * 本地工作副本：每次编辑都会写入 localStorage，刷新/断网/保存失败都不会丢失输入。
 * 与“保存草稿”（写入数据层/服务端）相互独立。
 */
const KEY = 'anime-grid-2026:working-copy:v1';

function normalizeSavedSignature(signature: unknown): string | null {
  if (typeof signature !== 'string') return null;
  try {
    const { nickname, slots } = JSON.parse(signature) as GridPayload;
    return JSON.stringify({ nickname, slots: slots.map((slot) => slot && { animeId: slot.animeId }) });
  } catch {
    return null;
  }
}

export interface WorkingCopy {
  grid: GridState;
  /** 服务端草稿 ID（保存成功后获得） */
  draftId: string | null;
  /** 最近一次成功保存时的内容签名 */
  savedSignature: string | null;
  savedAt: string | null;
  updatedAt: string;
}

export function readWorkingCopy(): WorkingCopy | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as Partial<WorkingCopy>;
    if (!data || typeof data !== 'object' || !data.grid) return null;
    return {
      grid: sanitizeGrid(data.grid),
      draftId: typeof data.draftId === 'string' ? data.draftId : null,
      savedSignature: normalizeSavedSignature(data.savedSignature),
      savedAt: typeof data.savedAt === 'string' ? data.savedAt : null,
      updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function writeWorkingCopy(wc: WorkingCopy): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(wc));
    return true;
  } catch {
    return false;
  }
}
