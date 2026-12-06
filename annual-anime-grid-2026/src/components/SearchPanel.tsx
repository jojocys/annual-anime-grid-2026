import { useEffect, useRef, useState, type RefObject } from 'react';
import { useApi } from '../data/ApiContext';
import { describeError, isAbortError, type Anime } from '../data/api';
import { isEligible, slotIndexOf, type GridState } from '../domain/grid';
import { FORMAT_LABEL, premiereLabel } from '../domain/text';
import { Cover } from './Cover';

const PAGE_SIZE = 12;
const DEBOUNCE_MS = 250;

interface Props {
  grid: GridState;
  targetIndex: number;
  onPick: (anime: Anime) => void;
  inputRef: RefObject<HTMLInputElement | null>;
}

type ResultState =
  | { status: 'loading'; query: string; items: Anime[]; nextCursor: string | null; total?: number }
  | { status: 'success'; query: string; items: Anime[]; nextCursor: string | null; total?: number }
  | { status: 'error'; query: string; items: Anime[]; nextCursor: null; error: string; total?: number };

export function SearchPanel({ grid, targetIndex, onPick, inputRef }: Props) {
  const api = useApi();
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [composeTick, setComposeTick] = useState(0);
  const composing = useRef(false);
  const [reloadToken, setReloadToken] = useState(0);
  const [result, setResult] = useState<ResultState>({ status: 'loading', query: '', items: [], nextCursor: null });
  const [more, setMore] = useState<{ status: 'idle' | 'loading' | 'error'; error?: string }>({ status: 'idle' });
  const moreCtrl = useRef<AbortController | null>(null);

  // 输入防抖；输入法组字过程中不触发搜索
  useEffect(() => {
    if (composing.current) return;
    const t = setTimeout(() => setQuery(input.trim()), DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [input, composeTick]);

  // 执行搜索（新关键词会取消旧请求，避免结果错乱）
  useEffect(() => {
    const ctrl = new AbortController();
    moreCtrl.current?.abort();
    setMore({ status: 'idle' });
    // 保留上一批结果（变暗显示）直到新结果返回，避免列表闪烁
    setResult((r) => ({ status: 'loading', query, items: r.items, nextCursor: null, total: r.total }));
    api
      .searchAnime({ query, limit: PAGE_SIZE }, { signal: ctrl.signal })
      .then((page) => setResult({ status: 'success', query, items: page.items.filter(isEligible), nextCursor: page.nextCursor, total: page.total }))
      .catch((e) => {
        if (isAbortError(e)) return;
        setResult({ status: 'error', query, items: [], nextCursor: null, error: describeError(e) });
      });
    return () => ctrl.abort();
  }, [api, query, reloadToken]);

  const loadMore = () => {
    if (result.status !== 'success' || !result.nextCursor) return;
    const ctrl = new AbortController();
    moreCtrl.current = ctrl;
    setMore({ status: 'loading' });
    const { query: q, nextCursor } = result;
    api
      .searchAnime({ query: q, cursor: nextCursor, limit: PAGE_SIZE }, { signal: ctrl.signal })
      .then((page) => {
        setResult((r) => {
          if (r.status !== 'success' || r.query !== q) return r;
          const seen = new Set(r.items.map((a) => a.id));
          return { ...r, items: [...r.items, ...page.items.filter((a) => isEligible(a) && !seen.has(a.id))], nextCursor: page.nextCursor, total: page.total ?? r.total };
        });
        setMore({ status: 'idle' });
      })
      .catch((e) => {
        if (isAbortError(e)) return;
        setMore({ status: 'error', error: describeError(e) });
      });
  };

  const retry = () => {
    const q = input.trim();
    if (q !== query) setQuery(q);
    else setReloadToken((n) => n + 1);
  };

  const target = grid.slots[targetIndex];
  const showSkeleton = result.status === 'loading' && result.items.length === 0;

  return (
    <section className="search" aria-labelledby="search-title">
      <div className="search__head">
        <h2 id="search-title" className="search__title">
          {target ? (
            <>
              替换<b>第 {targetIndex + 1} 格</b>
              <span className="search__target-name">《{target.anime.titleZh}》</span>
            </>
          ) : (
            <>
              为<b>第 {targetIndex + 1} 格</b>选择作品
            </>
          )}
        </h2>
        <form
          className="search__box"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            retry();
          }}
        >
          <svg className="search__icon" viewBox="0 0 24 24" aria-hidden>
            <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
            <path d="M16.5 16.5 21 21" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
          <input
            ref={inputRef}
            type="search"
            className="search__input"
            placeholder="搜索中文名或原名，如：星屑、郵便局"
            aria-label="搜索 2026 年动画（中文名或原名）"
            value={input}
            maxLength={60}
            onChange={(e) => setInput(e.target.value)}
            onCompositionStart={() => (composing.current = true)}
            onCompositionEnd={(e) => {
              composing.current = false;
              setInput(e.currentTarget.value);
              setComposeTick((n) => n + 1);
            }}
          />
          {input && (
            <button
              type="button"
              className="search__clear"
              aria-label="清空搜索"
              onClick={() => {
                setInput('');
                setQuery('');
                inputRef.current?.focus();
              }}
            >
              ×
            </button>
          )}
        </form>
        <p className="search__meta" aria-live="polite">
          {result.status === 'error'
            ? ' '
            : result.status === 'loading'
              ? '搜索中…'
              : result.query
                ? `「${result.query}」共 ${result.total ?? result.items.length} 个结果`
                : `2026 年首播 / 上映作品 · 共 ${result.total ?? result.items.length} 部`}
        </p>
      </div>

      <div className={`search__body${result.status === 'loading' && !showSkeleton ? ' search__body--busy' : ''}`} aria-busy={result.status === 'loading'}>
        {result.status === 'loading' && !showSkeleton && <div className="search__progress" aria-hidden />}

        {showSkeleton && (
          <ul className="results" aria-hidden>
            {Array.from({ length: 6 }, (_, i) => (
              <li key={i} className="result result--skeleton">
                <span className="sk sk--cover" />
                <span className="sk-lines">
                  <span className="sk sk--line" />
                  <span className="sk sk--line sk--short" />
                </span>
              </li>
            ))}
          </ul>
        )}

        {result.status === 'error' && (
          <div className="notice notice--error" role="alert" data-testid="search-error">
            <p className="notice__title">搜索失败</p>
            <p>{result.error}</p>
            <p className="notice__sub">{result.query ? `关键词「${result.query}」已保留。` : ''}</p>
            <button type="button" className="btn btn--primary" onClick={retry}>
              重试
            </button>
          </div>
        )}

        {result.status === 'success' && result.items.length === 0 && (
          <div className="notice" data-testid="search-empty">
            <p className="notice__title">没有找到与「{result.query}」相关的 2026 年作品</p>
            <ul className="notice__tips">
              <li>试试只输入片名中的几个字</li>
              <li>换用原名、罗马音或英文名搜索</li>
              <li>候选仅包含 2026 年首次播出 / 上映的作品</li>
            </ul>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setInput('');
                setQuery('');
              }}
            >
              清空搜索，浏览全部
            </button>
          </div>
        )}

        {!showSkeleton && result.status !== 'error' && result.items.length > 0 && (
          <ul className="results" data-testid="search-results">
            {result.items.map((anime) => {
              const at = slotIndexOf(grid, anime.id);
              const taken = at !== -1;
              const action = taken ? `已在第 ${at + 1} 格` : target ? `替换第 ${targetIndex + 1} 格` : `放入第 ${targetIndex + 1} 格`;
              return (
                <li key={anime.id}>
                  <button type="button" className={`result${taken ? ' result--taken' : ''}`} disabled={taken} onClick={() => onPick(anime)} aria-label={`${anime.titleZh}（${anime.titleOriginal}），${premiereLabel(anime.premiereDate)}，${action}`}>
                    <Cover anime={anime} variant="thumb" />
                    <span className="result__text">
                      <span className="result__zh">{anime.titleZh}</span>
                      {anime.titleOriginal !== anime.titleZh && <span className="result__orig">{anime.titleOriginal}</span>}
                      <span className="result__meta">
                        <time dateTime={anime.premiereDate}>{premiereLabel(anime.premiereDate)}</time>
                        <span className="tag">{FORMAT_LABEL[anime.format] ?? anime.format}</span>
                      </span>
                    </span>
                    <span className="result__action">{action}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {result.status === 'success' && result.nextCursor && (
          <div className="search__more">
            {more.status === 'error' ? (
              <p className="inline-error" role="alert">
                {more.error}
                <button type="button" className="btn btn--small" onClick={loadMore}>
                  重试加载
                </button>
              </p>
            ) : (
              <button type="button" className="btn btn--ghost" onClick={loadMore} disabled={more.status === 'loading'}>
                {more.status === 'loading' ? '加载中…' : '加载更多'}
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
