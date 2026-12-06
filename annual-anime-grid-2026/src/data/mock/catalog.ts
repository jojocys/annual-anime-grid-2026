import type { Anime, AnimeFormat } from '../api';
import { mockCover } from './covers';

/**
 * 模拟数据：均为虚构作品，仅用于跑通前端功能。
 * 包含少量 2025 年条目，用来验证“只返回 2026 年首播作品”的过滤；
 * 包含无封面（none）和封面地址失效（broken）的条目，用来验证封面缺失的兜底。
 */
interface MockRecord {
  id: string;
  zh: string;
  orig: string;
  /** 罗马音 / 英文别名，也可被搜索命中 */
  aliases?: string[];
  date: string;
  format: AnimeFormat;
  cover?: 'gen' | 'none' | 'broken';
}

const RECORDS: MockRecord[] = [
  { id: 'a2601', zh: '星屑邮便局', orig: '星屑郵便局', aliases: ['Hoshikuzu Yuubinkyoku', 'Stardust Post Office'], date: '2026-01-04', format: 'TV' },
  { id: 'a2602', zh: '雾港侦探事务所', orig: '霧港探偵事務所', aliases: ['Kirikou Tantei Jimusho'], date: '2026-01-07', format: 'TV' },
  { id: 'a2603', zh: '第七夜的魔女', orig: '七夜目の魔女', aliases: ['Nanayame no Majo'], date: '2026-01-09', format: 'TV' },
  { id: 'a2604', zh: '钢铁少女与蒲公英', orig: '鋼鉄少女とタンポポ', aliases: ['Koutetsu Shoujo to Tanpopo'], date: '2026-01-10', format: 'TV' },
  { id: 'a2605', zh: '冰海纪行', orig: '氷海紀行', aliases: ['Hyoukai Kikou'], date: '2026-01-11', format: 'TV' },
  { id: 'a2606', zh: '放学后的天文台', orig: '放課後の天文台', aliases: ['Houkago no Tenmondai'], date: '2026-01-12', format: 'TV' },
  { id: 'a2607', zh: '龙与面包店', orig: 'ドラゴンとパン屋さん', aliases: ['Dragon to Panya-san'], date: '2026-01-13', format: 'TV' },
  { id: 'a2608', zh: '再绽放', orig: 'Re:Bloom', date: '2026-01-15', format: 'TV' },
  { id: 'a2609', zh: '夜行列车诺克恩', orig: '夜行列車ノクターン', aliases: ['Yakou Ressha Nocturne'], date: '2026-02-20', format: 'MOVIE' },
  { id: 'a2610', zh: '白鲸之歌', orig: '白鯨の歌', aliases: ['Hakugei no Uta'], date: '2026-03-01', format: 'OVA', cover: 'broken' },
  { id: 'a2611', zh: '山海旅人', orig: '山海旅人', aliases: ['Shanhai Lvren', 'Mountain and Sea Traveler'], date: '2026-03-15', format: 'ONA' },
  { id: 'a2612', zh: '重启吧！勇者小队', orig: 'リスタート！勇者パーティー', aliases: ['Restart! Yuusha Party'], date: '2026-04-03', format: 'TV' },
  { id: 'a2613', zh: '青之回响', orig: '青のエコー', aliases: ['Ao no Echo'], date: '2026-04-05', format: 'TV' },
  { id: 'a2614', zh: '猫町食堂', orig: '猫町食堂', aliases: ['Nekomachi Shokudou'], date: '2026-04-06', format: 'TV' },
  { id: 'a2615', zh: '机巧都市Λ', orig: '機巧都市ラムダ', aliases: ['Kikou Toshi Lambda'], date: '2026-04-08', format: 'TV' },
  { id: 'a2616', zh: '花与剑的协奏曲', orig: '花と剣のコンチェルト', aliases: ['Hana to Ken no Concerto'], date: '2026-04-10', format: 'TV' },
  { id: 'a2617', zh: '深海图书馆', orig: '深海図書館', aliases: ['Shinkai Toshokan'], date: '2026-04-11', format: 'TV' },
  { id: 'a2618', zh: '天空牧场物语', orig: '空の牧場ものがたり', aliases: ['Sora no Bokujou Monogatari'], date: '2026-04-12', format: 'TV' },
  { id: 'a2619', zh: '不眠城的守夜人', orig: '眠らない街の夜警', aliases: ['Nemuranai Machi no Yakei'], date: '2026-04-14', format: 'TV' },
  { id: 'a2620', zh: '你好，平行世界', orig: 'こんにちは、パラレルワールド', aliases: ['Konnichiwa Parallel World'], date: '2026-05-29', format: 'MOVIE' },
  { id: 'a2621', zh: '时间裁缝', orig: '時の仕立て屋', aliases: ['Toki no Shitateya'], date: '2026-06-12', format: 'MOVIE', cover: 'none' },
  { id: 'a2622', zh: '夏日迷宫', orig: 'サマー・ラビリンス', aliases: ['Summer Labyrinth'], date: '2026-07-03', format: 'TV' },
  { id: 'a2623', zh: '烟火与约定', orig: '花火と約束', aliases: ['Hanabi to Yakusoku'], date: '2026-07-05', format: 'TV' },
  { id: 'a2624', zh: '银河铁拳', orig: 'GALAXY KNUCKLE', date: '2026-07-06', format: 'TV' },
  { id: 'a2625', zh: '灯塔守莉莉', orig: '灯台守のリリ', aliases: ['Toudaimori no Lili'], date: '2026-07-08', format: 'TV' },
  { id: 'a2626', zh: '幽灵社团活动记录', orig: '幽霊部の活動記録', aliases: ['Yuureibu no Katsudou Kiroku'], date: '2026-07-10', format: 'TV' },
  { id: 'a2627', zh: '风之旅团', orig: '風の旅団', aliases: ['Kaze no Ryodan'], date: '2026-07-12', format: 'TV' },
  { id: 'a2628', zh: '盛夏方程式', orig: '真夏の方程式', aliases: ['Manatsu no Houteishiki'], date: '2026-08-14', format: 'MOVIE' },
  { id: 'a2629', zh: '琥珀色的季节', orig: '琥珀色の季節', aliases: ['Kohakuiro no Kisetsu'], date: '2026-10-02', format: 'TV' },
  { id: 'a2630', zh: '魔法少女退休了', orig: '魔法少女、引退しました', aliases: ['Mahou Shoujo Intai Shimashita'], date: '2026-10-03', format: 'TV' },
  { id: 'a2631', zh: '极光观测队', orig: 'オーロラ観測隊', aliases: ['Aurora Kansokutai'], date: '2026-10-04', format: 'TV' },
  { id: 'a2632', zh: '千年书店', orig: '千年書店', aliases: ['Sennen Shoten'], date: '2026-10-06', format: 'TV' },
  { id: 'a2633', zh: '机动骑士 苍穹', orig: '機動騎士ソラ', aliases: ['Kidou Kishi Sora'], date: '2026-10-07', format: 'TV' },
  { id: 'a2634', zh: '狐与月之契', orig: '狐と月の契り', aliases: ['Kitsune to Tsuki no Chigiri'], date: '2026-10-09', format: 'TV' },
  { id: 'a2635', zh: '冬日便当', orig: 'ふゆのおべんとう', aliases: ['Fuyu no Obentou'], date: '2026-10-11', format: 'TV', cover: 'none' },
  { id: 'a2636', zh: '雾港侦探事务所 第二季', orig: '霧港探偵事務所 第2期', aliases: ['Kirikou Tantei Jimusho 2'], date: '2026-10-14', format: 'TV' },
  { id: 'a2637', zh: '赛博茶馆', orig: '赛博茶馆', aliases: ['Cyber Teahouse'], date: '2026-11-01', format: 'ONA' },
  { id: 'a2638', zh: '雪国列车员', orig: '雪国の車掌さん', aliases: ['Yukiguni no Shashou-san'], date: '2026-12-25', format: 'MOVIE' },
  // —— 以下为 2025 年首播，不应出现在候选中 ——
  { id: 'a2501', zh: '星屑邮便局 特别篇', orig: '星屑郵便局 特別編', aliases: ['Hoshikuzu Yuubinkyoku Special'], date: '2025-12-24', format: 'SPECIAL' },
  { id: 'a2502', zh: '猫町食堂 前传', orig: '猫町食堂 ビギンズ', date: '2025-10-05', format: 'TV' },
  { id: 'a2503', zh: '钢之旅人', orig: '鋼の旅人', date: '2025-07-02', format: 'TV' },
];

export interface CatalogEntry {
  anime: Anime;
  searchTexts: string[];
}

function coverFor(r: MockRecord): string | null {
  if (r.cover === 'none') return null;
  if (r.cover === 'broken') return '/mock-covers/not-found.jpg';
  return mockCover(r.id, r.zh, r.orig);
}

let cache: CatalogEntry[] | null = null;

export function getCatalog(): CatalogEntry[] {
  if (!cache) {
    cache = RECORDS.map((r) => ({
      anime: { id: r.id, titleZh: r.zh, titleOriginal: r.orig, coverUrl: coverFor(r), premiereDate: r.date, format: r.format },
      searchTexts: [r.zh, r.orig, ...(r.aliases ?? [])],
    }));
  }
  return cache;
}
