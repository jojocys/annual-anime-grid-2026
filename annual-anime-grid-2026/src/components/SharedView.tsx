import { useEffect, useState } from 'react';
import { useApi } from '../data/ApiContext';
import { describeError, isAbortError, type ShareRecord } from '../data/api';
import { GRID_TITLE, LEGACY_SLOT_COUNT, SLOT_CATEGORIES } from '../domain/slotCategories';
import { FORMAT_LABEL, premiereLabel } from '../domain/text';
import { goEditor } from '../lib/router';
import { Cover } from './Cover';
import { ExportButton } from './ExportDialog';

type State = { status: 'loading' } | { status: 'error'; error: string } | { status: 'missing' } | { status: 'ok'; share: ShareRecord };

/** 访客只读页 */
export function SharedView({ shareId }: { shareId: string }) {
  const api = useApi();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [token, setToken] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    setState({ status: 'loading' });
    api
      .getShare(shareId, { signal: ctrl.signal })
      .then((share) => setState(share ? { status: 'ok', share } : { status: 'missing' }))
      .catch((e) => {
        if (!isAbortError(e)) setState({ status: 'error', error: describeError(e) });
      });
    return () => ctrl.abort();
  }, [api, shareId, token]);

  useEffect(() => {
    if (state.status === 'ok') {
      const n = state.share.nickname.trim();
      document.title = `${n ? n + ' 的' : ''}${GRID_TITLE}`;
    }
    return () => {
      document.title = GRID_TITLE;
    };
  }, [state]);

  if (state.status === 'loading') {
    return (
      <main className="shared" aria-busy="true">
        <div className="shared__head">
          <span className="sk sk--line" style={{ width: 240, height: 28 }} />
        </div>
        <ol className="shared__grid">
          {Array.from({ length: SLOT_CATEGORIES.length }, (_, i) => (
            <li key={i} className="shared__item">
              <span className="sk sk--poster" />
            </li>
          ))}
        </ol>
      </main>
    );
  }

  if (state.status === 'error' || state.status === 'missing') {
    return (
      <main className="shared shared--message">
        <div className={`notice${state.status === 'error' ? ' notice--error' : ''}`} role="alert" data-testid="share-view-error">
          <p className="notice__title">{state.status === 'error' ? '评选表加载失败' : '链接无效或已失效'}</p>
          <p>{state.status === 'error' ? state.error : '请向分享者确认链接是否完整。'}</p>
          <div className="notice__actions">
            {state.status === 'error' && (
              <button type="button" className="btn btn--primary" onClick={() => setToken((n) => n + 1)}>
                重试
              </button>
            )}
            <button type="button" className="btn" onClick={goEditor}>
              制作我的评选表
            </button>
          </div>
        </div>
      </main>
    );
  }

  const { share } = state;
  const nick = share.nickname.trim();
  const legacy = share.slots.length === LEGACY_SLOT_COUNT;
  return (
    <main className="shared" data-testid="shared-view">
      <header className="shared__head">
        <p className="shared__kicker">只读分享</p>
        <h1 className="shared__title">{nick ? `${nick}的${GRID_TITLE}` : GRID_TITLE}</h1>
      </header>

      <ol className={legacy ? 'shared__grid shared__grid--legacy' : 'shared__grid'}>
        {share.slots.map((s, i) => (
          <li key={i} className="shared__item" data-testid={`shared-item-${i}`}>
            <div className="shared__poster">
              {legacy ? <span className="slot__index">{i + 1}</span> : <span className="slot__category">{SLOT_CATEGORIES[i]}</span>}
              <Cover anime={s.anime} variant="card" />
            </div>
            <div className="shared__info">
              <h2 className="shared__zh">{s.anime.titleZh}</h2>
              {s.anime.titleOriginal !== s.anime.titleZh && <p className="shared__orig">{s.anime.titleOriginal}</p>}
              <p className="shared__meta">
                {premiereLabel(s.anime.premiereDate)} · {FORMAT_LABEL[s.anime.format] ?? s.anime.format}
              </p>
            </div>
          </li>
        ))}
      </ol>

      <div className="shared__actions">
        <ExportButton nickname={share.nickname} slots={share.slots} className="btn" />
        <button type="button" className="btn btn--accent" onClick={goEditor}>
          我也来做一张
        </button>
      </div>
    </main>
  );
}
