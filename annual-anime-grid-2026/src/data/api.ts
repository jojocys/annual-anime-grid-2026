import { SLOT_CATEGORIES } from '../domain/slotCategories';

/**
 * 数据访问层契约（前端 ⇄ 后端的唯一接缝）。
 *
 * UI 只依赖本文件中的类型与 `AnimeGridApi` 接口；具体实现有两个：
 *   - mock/mockApi.ts  本地模拟数据（默认）
 *   - http/httpApi.ts  真实后端 REST 适配器（由服务端接入方对齐）
 * 切换方式见 data/index.ts 与 README。
 */

/** 作品形式 */
export type AnimeFormat = 'TV' | 'MOVIE' | 'OVA' | 'ONA' | 'SPECIAL';

/** 一个可被选入评选表的动画条目。候选范围：2026 年首次播出 / 上映。 */
export interface Anime {
  /** 稳定唯一 ID（由服务端决定格式，前端视为不透明字符串） */
  id: string;
  /** 中文名；若无中文译名，服务端可回填原名 */
  titleZh: string;
  /** 原名（日文 / 英文 / 中文等） */
  titleOriginal: string;
  /** 封面图 URL；缺失时为 null。导出图片需要该地址允许 CORS（Access-Control-Allow-Origin） */
  coverUrl: string | null;
  /** 首播或首映日期，可为 YYYY-MM-DD、YYYY-MM 或 YYYY */
  premiereDate: string;
  format: AnimeFormat;
  aliases?: string[];
}

export interface SearchParams {
  /** 用户输入的原始关键词（中文名或原名）。空字符串表示“浏览全部候选” */
  query: string;
  /** 上一页返回的 nextCursor；首页为 null/undefined */
  cursor?: string | null;
  limit?: number;
}

export interface SearchPage {
  items: Anime[];
  /** 还有下一页时返回游标，否则 null */
  nextCursor: string | null;
  /** 可选：命中总数 */
  total?: number;
}

/** 写入时只传作品 ID；作品详情以服务端为准 */
export interface SlotInput {
  animeId: string;
}

/** 评选表写入载荷。slots 恒为 16 项，按位置排列；空位为 null */
export interface GridPayload {
  /** 昵称，选填，可为空字符串 */
  nickname: string;
  slots: (SlotInput | null)[];
}

export interface ResolvedSlot {
  anime: Anime;
}

export interface DraftRecord {
  draftId: string;
  nickname: string;
  /** 当前格式为 16 项，旧草稿为 9 项，空位为 null */
  slots: (ResolvedSlot | null)[];
  savedAt: string;
}

export interface ShareRecord {
  shareId: string;
  nickname: string;
  /** 当前格式为 16 项，旧分享为 9 项，全部非空 */
  slots: ResolvedSlot[];
  createdAt: string;
}

export interface RequestOptions {
  signal?: AbortSignal;
}

export interface AnimeGridApi {
  /** 按中文名或原名搜索 2026 年首播作品 */
  searchAnime(params: SearchParams, opts?: RequestOptions): Promise<SearchPage>;
  /** 保存草稿。draftId 为空表示新建；返回服务端确认的 draftId */
  saveDraft(payload: GridPayload, draftId: string | null, opts?: RequestOptions): Promise<{ draftId: string; savedAt: string }>;
  /** 读取草稿；不存在时返回 null */
  loadDraft(draftId: string, opts?: RequestOptions): Promise<DraftRecord | null>;
  /** 生成只读分享（快照）。返回不透明的 shareId，前端据此拼接分享链接 */
  createShare(payload: GridPayload, opts?: RequestOptions): Promise<{ shareId: string }>;
  /** 读取只读分享；不存在 / 已失效时返回 null */
  getShare(shareId: string, opts?: RequestOptions): Promise<ShareRecord | null>;
}

export type ApiErrorKind = 'network' | 'timeout' | 'server' | 'validation' | 'aborted';

/** 实现层抛出的统一错误类型；UI 根据 retryable 决定是否展示“重试” */
export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly retryable: boolean;
  readonly status?: number;

  constructor(kind: ApiErrorKind, message: string, opts: { status?: number; retryable?: boolean } = {}) {
    super(message);
    this.name = 'ApiError';
    this.kind = kind;
    this.status = opts.status;
    this.retryable = opts.retryable ?? (kind === 'network' || kind === 'timeout' || kind === 'server');
  }
}

export function isAbortError(err: unknown): boolean {
  return (
    (err instanceof ApiError && err.kind === 'aborted') ||
    (err instanceof DOMException && err.name === 'AbortError') ||
    (typeof err === 'object' && err !== null && (err as { name?: string }).name === 'AbortError')
  );
}

/** 给用户看的错误文案 */
export function describeError(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.kind) {
      case 'network':
        return '网络连接失败，请检查网络后重试';
      case 'timeout':
        return '请求超时，请稍后重试';
      case 'server':
        return '服务暂时不可用，请稍后重试';
      case 'validation':
        return err.message || '提交的内容无效';
      case 'aborted':
        return '请求已取消';
    }
  }
  return '发生未知错误，请重试';
}

export const SLOT_COUNT = SLOT_CATEGORIES.length;
export const TARGET_YEAR = 2026;
