import { useState, type DragEvent } from 'react';
import type { SlotEntry } from '../domain/grid';
import { ANIME_DRAG_TYPE, SLOT_DRAG_TYPE } from '../domain/gridDrag';
import { SLOT_CATEGORIES } from '../domain/slotCategories';
import { formatPremiere } from '../domain/text';
import { Cover } from './Cover';

interface Props {
  slots: (SlotEntry | null)[];
  focusedIndex: number;
  movingFrom: number | null;
  onSlotClick: (index: number) => void;
  onMove: (from: number, to: number) => void;
  onAnimeDrop: (animeId: string, to: number) => void;
  onRemove: (index: number) => void;
}

export function GridBoard({ slots, focusedIndex, movingFrom, onSlotClick, onMove, onAnimeDrop, onRemove }: Props) {
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);

  const handleDrop = (e: DragEvent, to: number) => {
    const animeId = e.dataTransfer.getData(ANIME_DRAG_TYPE);
    const slot = e.dataTransfer.getData(SLOT_DRAG_TYPE);
    if (!animeId && !slot) return;
    e.preventDefault();
    setDragFrom(null);
    setDragOver(null);
    if (animeId) onAnimeDrop(animeId, to);
    else if (dragFrom !== null && slot === String(dragFrom) && dragFrom !== to) onMove(dragFrom, to);
  };

  return (
    <ol className={`board${movingFrom !== null ? ' board--moving' : ''}`} aria-label="动画评选表">
      {slots.map((entry, i) => {
        const cls = [
          'slot',
          entry ? 'slot--filled' : 'slot--empty',
          i === focusedIndex && movingFrom === null ? 'slot--focused' : '',
          movingFrom === i ? 'slot--move-source' : '',
          dragOver === i && dragFrom !== i ? 'slot--drop-target' : '',
          dragFrom === i ? 'slot--dragging' : '',
        ]
          .filter(Boolean)
          .join(' ');
        const label = entry
          ? `${SLOT_CATEGORIES[i]}：${entry.anime.titleZh}${movingFrom !== null && movingFrom !== i ? '，点击与此格交换' : ''}`
          : `${SLOT_CATEGORIES[i]}：空${movingFrom !== null ? '，点击移动到此格' : ''}`;
        return (
          <li
            key={i}
            className={cls}
            data-testid={`slot-${i}`}
            draggable={!!entry}
            onDragStart={(e) => {
              e.dataTransfer.setData(SLOT_DRAG_TYPE, String(i));
              e.dataTransfer.effectAllowed = 'move';
              setDragFrom(i);
            }}
            onDragEnd={() => {
              setDragFrom(null);
              setDragOver(null);
            }}
            onDragOver={(e) => {
              const fromList = e.dataTransfer.types.includes(ANIME_DRAG_TYPE);
              const fromGrid = dragFrom !== null && dragFrom !== i && e.dataTransfer.types.includes(SLOT_DRAG_TYPE);
              if (!fromList && !fromGrid) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = fromList ? 'copy' : 'move';
              setDragOver(i);
            }}
            onDragLeave={(e) => {
              if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
              setDragOver((d) => (d === i ? null : d));
            }}
            onDrop={(e) => handleDrop(e, i)}
          >
            <button type="button" className="slot__main" aria-label={label} aria-pressed={i === focusedIndex} onClick={() => onSlotClick(i)}>
              <span className="slot__category" aria-hidden>{SLOT_CATEGORIES[i]}</span>
              {entry ? (
                <>
                  <Cover anime={entry.anime} variant="card" />
                  <span className="slot__caption">
                    <span className="slot__title">{entry.anime.titleZh}</span>
                    <span className="slot__date">{formatPremiere(entry.anime.premiereDate)}</span>
                  </span>
                </>
              ) : (
                <span className="slot__empty">
                  <span className="slot__plus" aria-hidden>
                    +
                  </span>
                  <span className="slot__hint">{i === focusedIndex && movingFrom === null ? '正在选择' : '空位'}</span>
                </span>
              )}
              {movingFrom !== null && movingFrom !== i && <span className="slot__move-hint">{entry ? '交换到这里' : '移到这里'}</span>}
            </button>
            {entry && movingFrom === null && (
              <button type="button" className="slot__remove" aria-label={`移除第 ${i + 1} 格的 ${entry.anime.titleZh}`} onClick={() => onRemove(i)}>
                ×
              </button>
            )}
          </li>
        );
      })}
    </ol>
  );
}
