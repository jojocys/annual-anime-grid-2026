import { useCallback, useEffect, useRef, useState } from 'react';
import { SLOT_COUNT, type Anime } from '../data/api';
import { applyAction, nextEmptyIndex, NICKNAME_MAX } from '../domain/grid';
import { SLOT_CATEGORIES } from '../domain/slotCategories';
import { useGridEditor } from '../hooks/useGridEditor';
import { FinishPanel } from './FinishPanel';
import { GridBoard } from './GridBoard';
import { Inspector } from './Inspector';
import { SearchPanel } from './SearchPanel';
import { useToast } from './Toasts';

function timeLabel(iso: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const today = new Date().toDateString() === d.toDateString();
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return today ? hm : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

function isTextTarget(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
}

export function Editor() {
  const ed = useGridEditor();
  const toast = useToast();
  const { grid } = ed;
  const [focused, setFocused] = useState(() => Math.max(nextEmptyIndex(grid), 0));
  const [movingFrom, setMovingFrom] = useState<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const draggedAnime = useRef<Anime | null>(null);

  // 首次进入时提示已恢复本地暂存
  const greeted = useRef(false);
  useEffect(() => {
    if (greeted.current) return;
    greeted.current = true;
    if (ed.restoredFromLocal) toast('已恢复你上次的编辑进度', { tone: 'info' });
  }, [ed.restoredFromLocal, toast]);

  const focusSearch = useCallback(() => {
    const el = searchInputRef.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    if (window.matchMedia('(max-width: 960px)').matches) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, []);

  const undoAction = { label: '撤销', onClick: ed.undo };

  const placeAnime = (anime: Anime, idx: number, advance: boolean) => {
    const prev = grid.slots[idx];
    const next = applyAction(grid, { type: 'place', index: idx, anime });
    if (next === grid) return;
    ed.place(idx, anime);
    setMovingFrom(null);
    if (prev) toast(`「${SLOT_CATEGORIES[idx]}」已替换为《${anime.titleZh}》`, { action: undoAction });
    const nextFocus = advance ? nextEmptyIndex(next, idx) : idx;
    setFocused(nextFocus === -1 ? idx : nextFocus);
  };

  const handleAnimeDrop = (animeId: string, to: number) => {
    const anime = draggedAnime.current;
    draggedAnime.current = null;
    if (anime?.id === animeId) placeAnime(anime, to, false);
  };

  const handleRemove = (i: number) => {
    const entry = grid.slots[i];
    if (!entry) return;
    ed.edit({ type: 'remove', index: i });
    setFocused(i);
    toast(`已移除《${entry.anime.titleZh}》`, { action: undoAction });
  };

  const handleMove = (from: number, to: number) => {
    ed.edit({ type: 'move', from, to });
    setFocused(to);
    setMovingFrom(null);
  };

  const handleSlotClick = (i: number) => {
    if (movingFrom !== null) {
      if (i === movingFrom) setMovingFrom(null);
      else handleMove(movingFrom, i);
      return;
    }
    setFocused(i);
    if (!grid.slots[i]) focusSearch();
  };

  const handleClear = () => {
    if (ed.filled === 0) return;
    ed.edit({ type: 'clear' });
    setFocused(0);
    setMovingFrom(null);
    toast('已清空评选表', { action: undoAction });
  };

  const handleRestore = async () => {
    const r = await ed.restore();
    if (r === 'ok') toast('已恢复保存的草稿', { tone: 'success', action: undoAction });
    else if (r === 'missing') toast('没有找到已保存的草稿', { tone: 'error' });
  };

  const handleSave = async () => {
    const ok = await ed.save();
    if (ok) toast('草稿已保存', { tone: 'success' });
  };

  // 键盘快捷键：撤销 / 重做 / 取消移动
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && movingFrom !== null) {
        setMovingFrom(null);
        return;
      }
      if (isTextTarget(e.target)) return; // 文本框内保留浏览器原生撤销
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) {
        e.preventDefault();
        ed.undo();
      } else if ((k === 'z' && e.shiftKey) || k === 'y') {
        e.preventDefault();
        ed.redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [movingFrom, ed.undo, ed.redo]);

  // 撤销后若移动源变空，退出移动模式
  useEffect(() => {
    if (movingFrom !== null && !grid.slots[movingFrom]) setMovingFrom(null);
  }, [grid, movingFrom]);

  let saveText: string;
  if (ed.saveStatus === 'pending') saveText = '保存中…';
  else if (ed.saveStatus === 'error') saveText = '';
  else if (!ed.savedAt) saveText = '尚未保存（已在本机自动暂存）';
  else if (ed.dirty) saveText = `有未保存的修改 · 上次保存 ${timeLabel(ed.savedAt)}`;
  else saveText = `已保存 ${timeLabel(ed.savedAt)}`;

  return (
    <main className="editor">
      <div className="editor__main">
        <section className="board-card" aria-label="我的动画评选表">
          <div className="board-card__head">
            <label className="nickname">
              <span className="nickname__label">昵称</span>
              <input
                className="nickname__input"
                placeholder="选填，会显示在图片和分享页"
                maxLength={NICKNAME_MAX}
                value={grid.nickname}
                onChange={(e) => ed.edit({ type: 'setNickname', nickname: e.target.value }, 'nickname')}
                onBlur={ed.commitText}
              />
            </label>
            <div className="progress" aria-label={`完成进度：${ed.filled} / ${SLOT_COUNT}`}>
              <span className="progress__text" data-testid="progress-text">
                已选 <b>{ed.filled}</b> / {SLOT_COUNT}
              </span>
              <span className="progress__bar" aria-hidden>
                {grid.slots.map((s, i) => (
                  <span key={i} className={`progress__seg${s ? ' progress__seg--on' : ''}`} />
                ))}
              </span>
            </div>
          </div>

          <div className="toolbar" role="toolbar" aria-label="编辑操作">
            <div className="toolbar__group">
              <button type="button" className="btn btn--small btn--ghost" onClick={ed.undo} disabled={!ed.canUndo} title="撤销（Ctrl/⌘+Z）">
                ↶ 撤销
              </button>
              <button type="button" className="btn btn--small btn--ghost" onClick={ed.redo} disabled={!ed.canRedo} title="重做（Ctrl/⌘+Shift+Z）">
                ↷ 重做
              </button>
              <button type="button" className="btn btn--small btn--ghost" onClick={handleClear} disabled={ed.filled === 0}>
                清空
              </button>
            </div>
            <div className="toolbar__group toolbar__group--save">
              <span className={`save-status${ed.saveStatus === 'error' ? ' save-status--error' : ''}`} data-testid="save-status" aria-live="polite">
                {ed.saveStatus === 'error' ? `保存失败：${ed.saveError}` : saveText}
              </span>
              <button type="button" className="btn btn--small" onClick={handleRestore} disabled={!ed.draftId || ed.restoreStatus === 'pending'} title={ed.draftId ? '用最近一次保存的草稿覆盖当前内容（可撤销）' : '保存过草稿后可恢复'}>
                {ed.restoreStatus === 'pending' ? '恢复中…' : '恢复草稿'}
              </button>
              <button type="button" className="btn btn--small btn--primary" onClick={handleSave} disabled={ed.saveStatus === 'pending'}>
                {ed.saveStatus === 'error' ? '重试保存' : '保存草稿'}
              </button>
            </div>
          </div>
          {ed.restoreStatus === 'error' && (
            <p className="inline-error" role="alert" data-testid="restore-error">
              恢复草稿失败：{ed.restoreError}（当前内容未改动）
              <button type="button" className="btn btn--small" onClick={handleRestore}>
                重试
              </button>
            </p>
          )}
          {ed.localPersistFailed && <p className="inline-error">浏览器存储不可用，本机自动暂存已暂停，请及时保存草稿。</p>}

          <GridBoard slots={grid.slots} focusedIndex={focused} movingFrom={movingFrom} onSlotClick={handleSlotClick} onMove={handleMove} onAnimeDrop={handleAnimeDrop} onRemove={handleRemove} />

          <Inspector
            index={focused}
            entry={grid.slots[focused]}
            movingFrom={movingFrom}
            onReplace={focusSearch}
            onStartMove={() => setMovingFrom(focused)}
            onCancelMove={() => setMovingFrom(null)}
            onRemove={() => handleRemove(focused)}
          />
        </section>

        <FinishPanel grid={grid} filled={ed.filled} signature={ed.signature} />
      </div>

      <aside className="editor__side">
        <SearchPanel
          onPick={(anime) => placeAnime(anime, focused, true)}
          onDragAnime={(anime) => { draggedAnime.current = anime; }}
          inputRef={searchInputRef}
        />
      </aside>
    </main>
  );
}
