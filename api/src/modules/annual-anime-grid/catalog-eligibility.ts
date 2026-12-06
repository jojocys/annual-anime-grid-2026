import { extractStudios, flattenInfoboxValue, isMainlandProduction, type BgmSubject } from '../catalog/bangumi-mapper';

const dateFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short' });
const mainland = /^(?:中国|中國|大陆|大陸|中国大陆|中國大陸|中华人民共和国|中華人民共和國|国漫|國漫|国产|國產|国产动画|國產動畫|china|mainland china|prc)$/i;
const american = /^(?:美国(?:动画)?|美國(?:動畫)?|美漫|米国|美国合拍|u\.?s\.?(?:a\.?)?|united states(?: of america)?|american(?: animation)?)$/i;
const usStudio = /\b(?:Pixar(?: Animation Studios)?|Walt Disney Animation Studios|Disney Television Animation|DreamWorks Animation(?: Television)?|Warner Bros\. Animation|Cartoon Network Studios|Nickelodeon Animation(?: Studio)?|Sony Pictures Animation|Marvel Animation|Skydance Animation)\b/i;
const regionKey = /^(?:(?:制片|製片|制作|製作|出品|原产|原產)(?:国家|國家|地区|地區|国|國)|国家|國家|地区|地區|产地|產地|country(?: of origin)?)(?:[/／](?:国家|國家|地区|地區))?$/i;
const knownOrigin = /^(?:日本|韩国|韓國|法国|法國|英国|英國|德国|德國|意大利|加拿大|澳大利亚|澳大利亞|台湾|台灣|臺灣|香港|泰国|泰國|俄罗斯|俄羅斯|巴西|墨西哥|比利时|比利時|西班牙|新加坡|丹麦|丹麥)$/;
const promoTag = /^(?:mv|pv|cm|music video|promotional video|音乐视频|音樂錄影帶|预告片|預告片|宣传片|宣傳片)$/i;
const promoTitle = /(?:\b(?:music video|promotional video|official trailer|teaser trailer)\b|(?<![a-z\d])(?:[23]d)?(?:mv|pv|cm)(?![a-z\d])|预告片|預告片|宣传(?:影)?片|宣傳(?:影)?片|홍보영상|ミュージックビデオ)/i;

// Bangumi has no production country on some subjects. These IDs cover reviewed gaps in the 2026 browse data.
const excludedProductions = new Set([
  620741, 640931, 659153, 680590, 687636, // Mainland Chinese films, series, and independent shorts
  441800, 451757, 527479, 551576, 618793, 625581, 637559, 639423, 646060, 646494,
  658924, 659147, 659438, 659702, 664307, 664308, 679305, 697573, 698981, 709259, 709263,
  718168, 734247, 735448, 736291, 736316, 736317, // US studio productions missing a country tag
]);

export function airDateThrough(now = new Date()): Date {
  return new Date(dateFormat.format(now) + 'T00:00:00Z');
}

export function isCatalogProduction(subject: BgmSubject): boolean {
  if (excludedProductions.has(subject.id) || isMainlandProduction(subject)) return false;
  const metaTags = subject.meta_tags ?? [];
  const userTags = (subject.tags ?? []).map(({ name }) => name);
  const regions = (subject.infobox ?? [])
    .filter(({ key }) => regionKey.test(key.trim()))
    .flatMap(({ value }) => flattenInfoboxValue(value))
    .flatMap((value) => value.split(/[/／、,，;；|｜]+/));
  const origins = [...metaTags, ...regions];
  if (!origins.some((value) => knownOrigin.test(value.trim()))) origins.push(...userTags);
  if (origins.some((value) => {
    const normalized = value.normalize('NFKC').trim();
    return mainland.test(normalized) || american.test(normalized);
  })) return false;
  if (extractStudios(subject).some((studio) => usStudio.test(studio))) return false;

  const formats = [...metaTags, ...userTags, subject.platform ?? ''].flatMap((tag) => tag.split(/\s*[・·/／、]+\s*/));
  return !formats.some((format) => promoTag.test(format.normalize('NFKC').trim()))
    && ![subject.name, subject.name_cn ?? ''].some((title) => promoTitle.test(title.normalize('NFKC')));
}
