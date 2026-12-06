import { useState, type DragEvent } from 'react';
import type { SlotEntry } from '../domain/grid';
import { formatPremiere } from '../domain/text';
import { Cover } from './Cover';

interface Props {
  slots: (SlotEntry | null)[];
  focusedIndex: number;
  movingFrom: number | null;
  onSlotClick: (index: number) => void;
  onMove: (from: number, to: number) => void;
  onRemove: (index: number) => void;
}

const DND_TYPE = 'application/x-anime-grid-slot';

export function GridBoard({ slots, focusedIndex, movingFrom, onSlotClick, onMove, onRemove }: Props) {
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);

  const handleDrop = (e: DragEvent, to: number) => {
    e.preventDefault();
    const raw = e.dataTransfer.getData(DND_TYPE) || e.dataTransfer.getData('text/plain');
    const from = dragFrom ?? parseInt(raw, 10);
    setDragFrom(null);
    setDragOver(null);
    if (Number.isInteger(from) && from !== to) onMove(from, to);
  };

  return (
    <ol className={`board${movingFrom !== null ? ' board--moving' : ''}`} aria-label="九宫格">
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
          ? `第 ${i + 1} 格：${entry.anime.titleZh}${movingFrom !== null && movingFrom !== i ? '，点击与此格交换' : ''}`
          : `第 ${i + 1} 格：空${movingFrom !== null ? '，点击移动到此格' : ''}`;
        return (
          <li
            key={i}
            className={cls}
            data-testid={`slot-${i}`}
            draggable={!!entry}
            onDragStart={(e) => {
              e.dataTransfer.setData(DND_TYPE, String(i));
              e.dataTransfer.setData('text/plain', String(i));
              e.dataTransfer.effectAllowed = 'move';
              setDragFrom(i);
            }}
            onDragEnd={() => {
              setDragFrom(null);
              setDragOver(null);
            }}
            onDragOver={(e) => {
              if (dragFrom === null) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              if (dragOver !== i) setDragOver(i);
            }}
            onDragLeave={() => setDragOver((d) => (d === i ? null : d))}
            onDrop={(e) => handleDrop(e, i)}
          >
            <button type="button" className="slot__main" aria-label={label} aria-pressed={i === focusedIndex} onClick={() => onSlotClick(i)}>
              <span className="slot__index" aria-hidden>
                {i + 1}
              </span>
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
