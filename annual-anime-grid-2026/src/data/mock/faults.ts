/**
 * 模拟数据层的故障注入配置，用于演示/验证“网络失败 → 重试”等边界情况。
 * 可通过页面右下角的“模拟器”面板切换，或 URL 参数：
 *   ?mock=fail-search,fail-save,fail-load,fail-share,fail-view,slow
 */
export interface MockFaults {
  latencyMs: number;
  failSearch: boolean;
  failSaveDraft: boolean;
  failLoadDraft: boolean;
  failCreateShare: boolean;
  failGetShare: boolean;
}

export const DEFAULT_FAULTS: MockFaults = {
  latencyMs: 350,
  failSearch: false,
  failSaveDraft: false,
  failLoadDraft: false,
  failCreateShare: false,
  failGetShare: false,
};

const KEY = 'anime-grid-2026:mock-faults';
type Listener = (f: MockFaults) => void;
const listeners = new Set<Listener>();
let current: MockFaults | null = null;

function fromUrl(): Partial<MockFaults> {
  if (typeof location === 'undefined') return {};
  const flags = new URLSearchParams(location.search).get('mock');
  if (!flags) return {};
  const set = new Set(flags.split(','));
  const out: Partial<MockFaults> = {};
  if (set.has('fail-search')) out.failSearch = true;
  if (set.has('fail-save')) out.failSaveDraft = true;
  if (set.has('fail-load')) out.failLoadDraft = true;
  if (set.has('fail-share')) out.failCreateShare = true;
  if (set.has('fail-view')) out.failGetShare = true;
  if (set.has('slow')) out.latencyMs = 2000;
  if (set.has('fast')) out.latencyMs = 0;
  return out;
}

export function getFaults(): MockFaults {
  if (!current) {
    let stored: Partial<MockFaults> = {};
    try {
      stored = JSON.parse(sessionStorage.getItem(KEY) || '{}');
    } catch {
      /* 无 sessionStorage（如单元测试）时忽略 */
    }
    current = { ...DEFAULT_FAULTS, ...stored, ...fromUrl() };
  }
  return current;
}

export function setFaults(patch: Partial<MockFaults>) {
  current = { ...getFaults(), ...patch };
  try {
    sessionStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* ignore */
  }
  listeners.forEach((l) => l(current!));
}

export function subscribeFaults(l: Listener) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
