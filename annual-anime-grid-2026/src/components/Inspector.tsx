import type { SlotEntry } from '../domain/grid';
import { FORMAT_LABEL, premiereLabel } from '../domain/text';
import { Cover } from './Cover';

interface Props {
  index: number;
  entry: SlotEntry | null;
  movingFrom: number | null;
  onReplace: () => void;
  onStartMove: () => void;
  onCancelMove: () => void;
  onRemove: () => void;
}

/** 当前选中格子的详情与操作 */
export function Inspector({ index, entry, movingFrom, onReplace, onStartMove, onCancelMove, onRemove }: Props) {
  if (movingFrom !== null) {
    return (
      <div className="inspector inspector--moving" role="status">
        <p>
          正在移动<b>第 {movingFrom + 1} 格</b>：点击目标格子即可交换位置（也可以直接拖拽格子）。
        </p>
        <button type="button" className="btn btn--small" onClick={onCancelMove}>
          取消移动（Esc）
        </button>
      </div>
    );
  }

  if (!entry) {
    return (
      <div className="inspector inspector--empty">
        <p>
          <b>第 {index + 1} 格</b>还空着 —— 在搜索列表中点选一部 2026 年作品放进来。
        </p>
      </div>
    );
  }

  const { anime } = entry;
  return (
    <div className="inspector" data-testid="inspector">
      <div className="inspector__cover">
        <Cover anime={anime} variant="thumb" />
      </div>
      <div className="inspector__body">
        <div className="inspector__head">
          <span className="inspector__index">第 {index + 1} 格</span>
          <h3 className="inspector__title">{anime.titleZh}</h3>
          {anime.titleOriginal !== anime.titleZh && <p className="inspector__orig">{anime.titleOriginal}</p>}
          <p className="inspector__meta">
            {premiereLabel(anime.premiereDate)} · {FORMAT_LABEL[anime.format] ?? anime.format}
          </p>
        </div>
        <div className="inspector__actions">
          <button type="button" className="btn btn--small" onClick={onReplace}>
            替换作品
          </button>
          <button type="button" className="btn btn--small" onClick={onStartMove}>
            移动位置
          </button>
          <button type="button" className="btn btn--small btn--danger" onClick={onRemove}>
            移除
          </button>
        </div>
      </div>
    </div>
  );
}
