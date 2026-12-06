import { useEffect, useState } from 'react';
import { useApi } from '../data/ApiContext';
import { describeError, SLOT_COUNT, type ResolvedSlot } from '../data/api';
import { toPayload, type GridState } from '../domain/grid';
import { copyText } from '../lib/clipboard';
import { shareUrl } from '../lib/router';
import { ExportButton } from './ExportDialog';
import { useToast } from './Toasts';

interface Props {
  grid: GridState;
  filled: number;
  signature: string;
}

type ShareState = { status: 'idle' } | { status: 'pending' } | { status: 'error'; error: string } | { status: 'done'; url: string; signature: string };

export function FinishPanel({ grid, filled, signature }: Props) {
  const api = useApi();
  const toast = useToast();
  const complete = filled === SLOT_COUNT;
  const remaining = SLOT_COUNT - filled;
  const [share, setShare] = useState<ShareState>({ status: 'idle' });

  // 未选满时之前的分享状态无意义
  useEffect(() => {
    if (!complete && share.status === 'error') setShare({ status: 'idle' });
  }, [complete, share.status]);

  const createShare = async () => {
    const sig = signature;
    setShare({ status: 'pending' });
    try {
      const { shareId } = await api.createShare(toPayload(grid));
      setShare({ status: 'done', url: shareUrl(shareId), signature: sig });
    } catch (e) {
      setShare({ status: 'error', error: describeError(e) });
    }
  };

  const copy = async (url: string) => {
    const ok = await copyText(url);
    toast(ok ? '链接已复制' : '复制失败，请手动选中链接复制', { tone: ok ? 'success' : 'error' });
  };

  const stale = share.status === 'done' && share.signature !== signature;

  return (
    <section className="finish" aria-labelledby="finish-title">
      <div className="finish__head">
        <h2 id="finish-title" className="finish__title">
          完成与分享
        </h2>
        <p className="finish__hint">{complete ? '16 格都选好了，可以导出图片或分享给朋友。' : `再填 ${remaining} 格即可导出图片与生成分享链接`}</p>
      </div>
      <div className="finish__actions">
        <ExportButton disabled={!complete} nickname={grid.nickname} slots={grid.slots.filter(Boolean) as ResolvedSlot[]} />
        <button type="button" className="btn btn--accent" disabled={!complete || share.status === 'pending'} onClick={createShare}>
          {share.status === 'pending' ? '生成中…' : share.status === 'done' ? '重新生成链接' : '生成分享链接'}
        </button>
      </div>

      {complete && share.status === 'error' && (
        <p className="inline-error" role="alert" data-testid="share-error">
          生成分享链接失败：{share.error}
          <button type="button" className="btn btn--small" onClick={createShare}>
            重试
          </button>
        </p>
      )}

      {share.status === 'done' && (
        <div className="share-box" data-testid="share-box">
          <label className="share-box__label" htmlFor="share-url">
            只读分享链接
          </label>
          <div className="share-box__row">
            <input id="share-url" className="share-box__input" readOnly value={share.url} onFocus={(e) => e.currentTarget.select()} />
            <button type="button" className="btn btn--small" onClick={() => copy(share.url)}>
              复制
            </button>
            <a className="btn btn--small" href={share.url} target="_blank" rel="noopener">
              预览
            </a>
          </div>
          <p className={`share-box__note${stale ? ' share-box__note--warn' : ''}`}>
            {stale ? '评选表在生成链接后又有修改，链接仍是旧版本，请重新生成。' : '链接是生成时的快照，访客只能查看，不能编辑。'}
          </p>
        </div>
      )}
    </section>
  );
}
