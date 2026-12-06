import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useApi } from '../data/ApiContext';
import { describeError, type Anime } from '../data/api';
import {
  createHistory,
  filledCount,
  historyReducer,
  isComplete,
  sanitizeGrid,
  signatureOf,
  toPayload,
  type GridAction,
} from '../domain/grid';
import { readWorkingCopy, workingCopyKey, writeWorkingCopy } from '../lib/workingCopy';

export type AsyncStatus = 'idle' | 'pending' | 'error';

export function useGridEditor() {
  const api = useApi();
  const copyKey = useMemo(() => workingCopyKey(), []);
  const initial = useMemo(() => readWorkingCopy(copyKey), [copyKey]);
  const [history, dispatch] = useReducer(historyReducer, initial?.grid, (g) => createHistory(g ? sanitizeGrid(g) : undefined));
  const grid = history.present;

  const [draftId, setDraftId] = useState<string | null>(initial?.draftId ?? null);
  const [savedSignature, setSavedSignature] = useState<string | null>(initial?.savedSignature ?? null);
  const [savedAt, setSavedAt] = useState<string | null>(initial?.savedAt ?? null);
  const [saveStatus, setSaveStatus] = useState<AsyncStatus>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [restoreStatus, setRestoreStatus] = useState<AsyncStatus>('idle');
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [localPersistFailed, setLocalPersistFailed] = useState(false);
  const restoredFromLocal = useRef(!!initial && (filledCount(initial.grid) > 0 || !!initial.grid.nickname));

  const signature = useMemo(() => signatureOf(grid), [grid]);
  const dirty = signature !== savedSignature;

  // 每次变化都写入本地工作副本：输入永不丢失
  useEffect(() => {
    const ok = writeWorkingCopy({ grid, draftId, savedSignature, savedAt, updatedAt: new Date().toISOString() }, copyKey);
    setLocalPersistFailed(!ok);
  }, [grid, draftId, savedSignature, savedAt, copyKey]);

  const edit = useCallback((action: GridAction, coalesceKey?: string) => dispatch({ type: 'edit', action, coalesceKey }), []);
  const undo = useCallback(() => dispatch({ type: 'undo' }), []);
  const redo = useCallback(() => dispatch({ type: 'redo' }), []);
  const commitText = useCallback(() => dispatch({ type: 'commitText' }), []);

  const place = useCallback((index: number, anime: Anime) => edit({ type: 'place', index, anime }), [edit]);

  const gridRef = useRef(grid);
  gridRef.current = grid;
  const draftIdRef = useRef(draftId);
  draftIdRef.current = draftId;

  const save = useCallback(async () => {
    const snapshot = gridRef.current;
    setSaveStatus('pending');
    setSaveError(null);
    try {
      const r = await api.saveDraft(toPayload(snapshot), draftIdRef.current);
      setDraftId(r.draftId);
      setSavedSignature(signatureOf(snapshot));
      setSavedAt(r.savedAt);
      setSaveStatus('idle');
      return true;
    } catch (e) {
      setSaveStatus('error');
      setSaveError(describeError(e));
      return false;
    }
  }, [api]);

  /** 从已保存的草稿恢复（可撤销）。返回 'ok' | 'missing' | 'error' */
  const restore = useCallback(async (): Promise<'ok' | 'missing' | 'error'> => {
    const id = draftIdRef.current;
    if (!id) return 'missing';
    setRestoreStatus('pending');
    setRestoreError(null);
    try {
      const rec = await api.loadDraft(id);
      setRestoreStatus('idle');
      if (!rec) return 'missing';
      const restored = sanitizeGrid({ nickname: rec.nickname, slots: rec.slots });
      edit({ type: 'load', state: restored });
      setSavedSignature(signatureOf(restored));
      setSavedAt(rec.savedAt);
      return 'ok';
    } catch (e) {
      setRestoreStatus('error');
      setRestoreError(describeError(e));
      return 'error';
    }
  }, [api, edit]);

  return {
    grid,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    filled: filledCount(grid),
    complete: isComplete(grid),
    signature,
    edit,
    place,
    undo,
    redo,
    commitText,
    draftId,
    dirty,
    savedAt,
    save,
    saveStatus,
    saveError,
    restore,
    restoreStatus,
    restoreError,
    localPersistFailed,
    restoredFromLocal: restoredFromLocal.current,
  };
}

export type GridEditor = ReturnType<typeof useGridEditor>;
