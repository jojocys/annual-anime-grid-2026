/** 搜索用的文本归一化：全半角统一、小写、去空白与常见符号 */
export function normalizeForSearch(input: string): string {
  return input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\u3000·・.,，。、:：;；!！?？'"“”‘’「」『』()（）\-_~～/\\]+/g, '');
}

/** 片假名 → 平假名，使“ドラゴン”与“どらごん”可互相命中 */
export function kataToHira(input: string): string {
  return input.replace(/[\u30a1-\u30f6]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
}

export function searchKey(input: string): string {
  return kataToHira(normalizeForSearch(input));
}

export function clampText(input: string, max: number): string {
  const chars = Array.from(input);
  return chars.length > max ? chars.slice(0, max).join('') : input;
}

export function textLength(input: string): number {
  return Array.from(input).length;
}

/** 稳定的字符串哈希，用于生成占位封面的配色 */
export function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function formatPremiere(date: string): string {
  if (/^\d{4}(?:-\d{2})?$/.test(date)) return date.replace('-', '.') + ' · 日期待定';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return date;
  return `${m[1]}.${m[2]}.${m[3]}`;
}

export function premiereLabel(date: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? formatPremiere(date) + ' 首播' : formatPremiere(date);
}

export const FORMAT_LABEL: Record<string, string> = {
  TV: 'TV',
  MOVIE: '剧场版',
  OVA: 'OVA',
  ONA: '网络',
  SPECIAL: '特别篇',
};
