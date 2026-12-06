import { useState } from 'react';
import type { Anime } from '../data/api';
import { placeholderColors } from '../lib/palette';

interface Props {
  anime: Anime;
  variant?: 'thumb' | 'card' | 'large';
}

/** 封面：地址缺失或加载失败时显示带片名的占位封面 */
export function Cover({ anime, variant = 'card' }: Props) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const url = anime.coverUrl;
  const failed = !url || failedUrl === url;

  if (failed) {
    const [c1, c2] = placeholderColors(anime.id);
    return (
      <div
        className={`cover cover--${variant} cover--placeholder`}
        style={{ background: `linear-gradient(135deg, ${c1}, ${c2})` }}
        role="img"
        aria-label={`${anime.titleZh}（暂无封面）`}
        data-testid="cover-placeholder"
      >
        {variant !== 'thumb' && <span className="cover__ph-title">{anime.titleZh}</span>}
        <span className="cover__ph-note">{variant === 'thumb' ? '无封面' : '暂无封面'}</span>
      </div>
    );
  }

  return (
    <img
      className={`cover cover--${variant}`}
      src={url}
      alt={`${anime.titleZh} 封面`}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      draggable={false}
      onError={() => setFailedUrl(url)}
    />
  );
}
