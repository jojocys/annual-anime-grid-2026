import {
  extractStaff, inferKind, isMainlandProduction, parseAirWeekday, pickSubjectCharacters,
  type BgmSubject,
} from './bangumi-mapper';

const subject = (extra: Partial<BgmSubject>): BgmSubject => ({ id: 1, type: 2, name: 'x', ...extra });
const weekday = (value: string) => parseAirWeekday(subject({ infobox: [{ key: '放送星期', value }] }));

describe('bangumi-mapper', () => {
  it.each([
    ['星期五', 5], ['星期日', 7], ['周三', 3], ['月曜日', 1], ['木曜日', 4], ['日曜日', 7], ['土曜', 6],
  ])('parses 放送星期 %s → %d', (raw, expected) => {
    expect(weekday(raw)).toBe(expected);
  });

  it('falls back to the premiere date weekday', () => {
    expect(parseAirWeekday(subject({ date: '2026-07-04' }))).toBe(6);
  });

  it('flags mainland-China productions but not Hong Kong / Japan', () => {
    expect(isMainlandProduction({ meta_tags: ['中国'] })).toBe(true);
    expect(isMainlandProduction({ infobox: [{ key: '制作国家/地区', value: '中国大陆' }] })).toBe(true);
    expect(isMainlandProduction({ infobox: [{ key: '地区', value: '中国香港' }] })).toBe(false);
    expect(isMainlandProduction({ meta_tags: ['日本', 'TV'] })).toBe(false);
  });

  it('keeps episode notes from splitting staff names', () => {
    expect(extractStaff(subject({ infobox: [{ key: '脚本', value: '信本敬子(1、3、6话)、佐藤大' }] }))).toEqual([
      { role: '脚本', name: '信本敬子' },
      { role: '脚本', name: '佐藤大' },
    ]);
  });

  it('infers movies from the platform', () => {
    expect(inferKind(subject({ platform: '剧场版' }))).toBe('Movie');
    expect(inferKind(subject({ platform: 'TV' }))).toBe('TV');
  });

  it('keeps leads first and drops cameos / non-character entries', () => {
    const picked = pickSubjectCharacters([
      { id: 1, name: 'a', type: 1, relation: '配角' },
      { id: 2, name: 'b', type: 1, relation: '客串' },
      { id: 3, name: 'c', type: 1, relation: '主角' },
      { id: 4, name: 'mecha', type: 2, relation: '主角' },
    ]);
    expect(picked.map((c) => c.id)).toEqual([3, 1]);
  });
});
