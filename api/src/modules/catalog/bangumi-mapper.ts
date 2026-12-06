/**
 * Pure mapping from Bangumi v0 payloads to our catalog rows.
 * No I/O here — shared by the API (on-demand import, cron) and the CLI sync.
 */
import { AnimeKind, CharacterGender } from '@prisma/client';

export interface InfoboxItem { key: string; value: unknown }

export interface BgmSubject {
  id: number;
  type: number;
  name: string;
  name_cn?: string;
  summary?: string;
  date?: string | null;
  platform?: string;
  nsfw?: boolean;
  images?: { large?: string; common?: string; medium?: string };
  eps?: number;
  total_episodes?: number;
  rating?: { rank?: number; score?: number; total?: number };
  collection?: { collect?: number; doing?: number; wish?: number };
  infobox?: InfoboxItem[];
  meta_tags?: string[];
  tags?: { name: string; count: number }[];
}

export interface BgmSubjectCharacter {
  id: number;
  name: string;
  type: number;            // 1 = character
  relation: string;        // 主角 / 配角 / 客串
  images?: { large?: string; medium?: string; grid?: string; small?: string };
  actors?: { id: number; name: string }[];
}

export interface BgmCharacter {
  id: number;
  name: string;
  type: number;
  gender?: string | null;
  summary?: string;
  images?: { large?: string; medium?: string; grid?: string };
  stat?: { comments?: number; collects?: number };
  infobox?: InfoboxItem[];
}

export const ANIME_TYPE = 2;

export function httpsUrl(url: string | undefined | null): string | undefined {
  return url ? url.replace(/^http:/, 'https:') : undefined;
}

export function flattenInfoboxValue(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap((item) => flattenInfoboxValue(item));
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const out: string[] = [];
    for (const key of ['v', 'name', 'value']) {
      if (typeof record[key] === 'string') out.push(record[key] as string);
    }
    return out;
  }
  return [];
}

function splitNames(values: string[]): string[] {
  return Array.from(new Set(
    values
      // Drop parenthetical notes first — "信本敬子(1、3、6话)" must not split into "信本敬子(1" / "3" / "6".
      .map((value) => value.replace(/[（(][^（()）]*[)）]/g, ''))
      .flatMap((value) => value.split(/[、,，;；/／\n]+/))
      .map((value) => value.trim().replace(/\s+/g, ' '))
      .filter((value) => value.length > 0 && value.length <= 100 && !/^[\d\s.\-~〜]+$/.test(value)),
  ));
}

function infoboxValues(infobox: InfoboxItem[] | undefined, keys: string[]): string[] {
  const keySet = new Set(keys.map((key) => key.toLowerCase()));
  return (infobox ?? [])
    .filter((row) => keySet.has(String(row.key).trim().toLowerCase()))
    .flatMap((row) => flattenInfoboxValue(row.value));
}

function firstInfoboxValue(infobox: InfoboxItem[] | undefined, keys: string[]): string | undefined {
  return splitNames(infoboxValues(infobox, keys))[0];
}

export function parseEpisodes(s: BgmSubject): number | undefined {
  if (s.eps && s.eps > 0) return s.eps;
  if (s.total_episodes && s.total_episodes > 0) return s.total_episodes;
  const raw = firstInfoboxValue(s.infobox, ['话数', '話数', '集数', '集數']);
  const match = raw?.match(/\d+/);
  return match ? Number(match[0]) : undefined;
}

export function parseDurationMin(s: BgmSubject): number | undefined {
  const raw = firstInfoboxValue(s.infobox, ['每话长', '每話長', '每话时长', '每話時長', '片长', '片長']);
  if (!raw) return undefined;
  const colon = raw.match(/(\d{1,2}):(\d{2})/);
  if (colon) return Number(colon[1]) * 60 + Number(colon[2]);
  const hour = raw.match(/(\d+)\s*(?:h|小时|小時)/i);
  const minute = raw.match(/(\d+)\s*(?:m|min|分钟|分鐘|分)/i);
  const total = (hour ? Number(hour[1]) * 60 : 0) + (minute ? Number(minute[1]) : 0);
  if (total > 0) return total;
  const firstNumber = raw.match(/\d+/);
  return firstNumber ? Number(firstNumber[0]) : undefined;
}

export function inferKind(s: BgmSubject): AnimeKind {
  const text = `${s.platform ?? ''} ${(s.meta_tags ?? []).join(' ')}`.toLowerCase();
  if (/movie|剧场版|劇場版|映画|电影|電影/.test(text)) return AnimeKind.Movie;
  if (/\bova\b|\boad\b/.test(text)) return AnimeKind.OVA;
  if (/web|ona|网络|網絡|配信/.test(text)) return AnimeKind.WEB;
  if (/special|\bsp\b|特别|特別/.test(text)) return AnimeKind.Special;
  return AnimeKind.TV;
}

// Checked in order; "日" (Sunday) must come last because 月曜日/木曜日 etc. also contain it.
const WEEKDAY_TOKENS: [RegExp, number][] = [
  [/^[一1]|月曜|monday/i, 1],
  [/^[二2]|火曜|tuesday/i, 2],
  [/^[三3]|水曜|wednesday/i, 3],
  [/^[四4]|木曜|thursday/i, 4],
  [/^[五5]|金曜|friday/i, 5],
  [/^[六6]|土曜|saturday/i, 6],
  [/^[日天7]|日曜|sunday/i, 7],
];

/** 1..7 (Mon..Sun): infobox 放送星期 first, then the premiere date's weekday. */
export function parseAirWeekday(s: BgmSubject): number | undefined {
  const raw = firstInfoboxValue(s.infobox, ['放送星期']);
  if (raw) {
    const stripped = raw.replace(/^(星期|周|週)/, '');
    for (const [re, n] of WEEKDAY_TOKENS) if (re.test(stripped)) return n;
  }
  if (s.date) {
    const d = new Date(`${s.date}T00:00:00Z`);
    if (!Number.isNaN(d.getTime())) return d.getUTCDay() === 0 ? 7 : d.getUTCDay();
  }
  return undefined;
}

function inferAliasLang(alias: string): string {
  if (/^[\x00-\x7F]+$/.test(alias)) return 'en';
  if (/[぀-ヿ]/.test(alias)) return 'ja';
  return 'zh';
}

export function extractAliases(s: BgmSubject): { lang: string; alias: string }[] {
  const primary = new Set([s.name, s.name_cn].filter(Boolean));
  return splitNames(infoboxValues(s.infobox, ['别名', '別名', '英文名', '日文名']))
    .filter((alias) => !primary.has(alias))
    .slice(0, 12)
    .map((alias) => ({ alias, lang: inferAliasLang(alias) }));
}

/** Infobox 英文名 when present, otherwise the first pure-ASCII alias. */
export function englishName(s: BgmSubject): string | undefined {
  return firstInfoboxValue(s.infobox, ['英文名']) ?? extractAliases(s).find((a) => a.lang === 'en')?.alias;
}

export function extractStudios(s: BgmSubject): string[] {
  return splitNames(infoboxValues(s.infobox, [
    '动画制作', '動畫製作', 'アニメーション制作', 'animation production', 'studio', '制作公司',
  ])).slice(0, 6);
}

// Roles shown on the subject page, in display order.
const STAFF_ROLES = [
  '原作', '导演', '導演', '监督', '監督', '系列构成', '系列構成', '脚本', '劇本',
  '人物设定', '人物設定', '音乐', '音樂', '美术监督', '色彩设计', '摄影监督', '音响监督',
];

export function extractStaff(s: BgmSubject): { role: string; name: string }[] {
  const rows: { role: string; name: string }[] = [];
  for (const role of STAFF_ROLES) {
    for (const row of s.infobox ?? []) {
      if (String(row.key ?? '').trim() !== role) continue;
      for (const name of splitNames(flattenInfoboxValue(row.value)).slice(0, 6)) {
        if (!rows.some((x) => x.role === role && x.name === name)) rows.push({ role, name });
      }
    }
  }
  return rows;
}

const IGNORED_TAGS = new Set(['日本', '中国', '中國', '中国大陆', '中國大陸', 'TV', 'WEB', 'OVA', '剧场版', '劇場版']);

export function extractTags(s: BgmSubject): { tag_key: string; weight: number }[] {
  const seen = new Set<string>();
  return [
    ...(s.tags ?? []).map((tag) => ({ tag_key: tag.name.trim(), weight: tag.count ?? 0 })),
    ...(s.meta_tags ?? []).map((tag) => ({ tag_key: tag.trim(), weight: 1 })),
  ]
    .filter((tag) => tag.tag_key.length > 0 && tag.tag_key.length <= 40 && !IGNORED_TAGS.has(tag.tag_key))
    .sort((a, b) => b.weight - a.weight)
    .filter((tag) => (seen.has(tag.tag_key) ? false : (seen.add(tag.tag_key), true)))
    .slice(0, 16);
}

/** Bangumi summaries are written either in Chinese or Japanese; route to the right column. */
export function summaryColumns(summary: string | undefined): { summary_zh_cn?: string; summary_ja?: string } {
  const text = summary?.trim();
  if (!text) return {};
  return /[぀-ヿ]/.test(text) ? { summary_ja: text } : { summary_zh_cn: text };
}

// ---------- Content policy: mainland-China productions are excluded (see scripts/prune-cn-titles.ts) ----------

function normalizeRegionText(input: string): string {
  return input.replace(/中國/g, '中国').replace(/臺/g, '台').replace(/澳門/g, '澳门').replace(/\s+/g, '').trim();
}

const REGION_KEYS = [
  '制作国家', '制作国家/地区', '制作国家／地区', '制作国', '製作国', '製作國',
  '国家', '国家/地区', '国家／地区', '國家', '地区', '地區', '产地', '產地',
].map((k) => normalizeRegionText(k).toLowerCase());

function hasMainlandSignal(text: string): boolean {
  const normalized = normalizeRegionText(text);
  if (!normalized) return false;
  if (/(中国大陆|大陆|中华人民共和国|国产动画|国产|国漫)/.test(normalized)) return true;
  return normalized.split(/[、,，;；/／|｜]+/).filter(Boolean).some((chunk) => (
    chunk.includes('中国') && !/(香港|台湾|澳门|日本|美国|韩国|英國|英国)/.test(chunk)
  ));
}

export function isMainlandProduction(s: Pick<BgmSubject, 'meta_tags' | 'infobox'>): boolean {
  if ((s.meta_tags ?? []).some(hasMainlandSignal)) return true;
  return (s.infobox ?? []).some((row) => {
    const key = normalizeRegionText(String(row.key ?? '')).toLowerCase();
    if (!REGION_KEYS.some((token) => key.includes(token))) return false;
    return hasMainlandSignal(flattenInfoboxValue(row.value).join(' / '));
  });
}

// ---------- Characters ----------

const RELATION_ORDER: Record<string, number> = { 主角: 0, 配角: 1 };

/** Main + supporting characters (no cameos), mains first, capped. */
export function pickSubjectCharacters(list: BgmSubjectCharacter[], cap = 12): BgmSubjectCharacter[] {
  return list
    .filter((c) => c.type === 1 && c.relation in RELATION_ORDER)
    .sort((a, b) => RELATION_ORDER[a.relation] - RELATION_ORDER[b.relation])
    .slice(0, cap);
}

export function characterGender(raw: string | null | undefined): CharacterGender {
  if (raw === 'male') return CharacterGender.male;
  if (raw === 'female') return CharacterGender.female;
  if (raw) return CharacterGender.other;
  return CharacterGender.unknown;
}

export function characterNameCn(c: BgmCharacter): string | undefined {
  return firstInfoboxValue(c.infobox, ['简体中文名', '中文名']);
}
