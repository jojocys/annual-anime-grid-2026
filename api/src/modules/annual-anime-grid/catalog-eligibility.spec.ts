import type { BgmSubject } from '../catalog/bangumi-mapper';
import { airDateThrough, isCatalogProduction } from './catalog-eligibility';

function subject(fields: Partial<BgmSubject>): BgmSubject {
  return { id: 1, type: 2, name: 'Example', ...fields };
}

describe('annual anime catalog eligibility', () => {
  it('uses the catalog time zone for the premiere cutoff', () => {
    expect(airDateThrough(new Date('2026-12-06T15:59:59Z')).toISOString()).toBe('2026-12-06T00:00:00.000Z');
    expect(airDateThrough(new Date('2026-12-06T16:00:00Z')).toISOString()).toBe('2026-12-07T00:00:00.000Z');
  });

  it('excludes Chinese mainland and US productions using tags and production credits', () => {
    expect(isCatalogProduction(subject({ meta_tags: ['中国', 'TV'] }))).toBe(false);
    expect(isCatalogProduction(subject({ infobox: [{ key: '制片国家/地区', value: 'Canada / USA' }] }))).toBe(false);
    expect(isCatalogProduction(subject({ infobox: [{ key: 'Studio', value: 'Pixar Animation Studios' }] }))).toBe(false);
    expect(isCatalogProduction(subject({ tags: [{ name: '国产', count: 1 }] }))).toBe(false);
  });

  it('keeps other productions and prefers production metadata to user tags', () => {
    expect(isCatalogProduction(subject({ meta_tags: ['欧美', '法国'] }))).toBe(true);
    expect(isCatalogProduction(subject({ meta_tags: ['日本'], tags: [{ name: '国产', count: 1 }] }))).toBe(true);
  });

  it('excludes promotional formats without excluding music-themed series', () => {
    expect(isCatalogProduction(subject({ name: 'プロローグアニメＰＶ' }))).toBe(false);
    expect(isCatalogProduction(subject({ tags: [{ name: 'MV・PV・CM', count: 1 }] }))).toBe(false);
    expect(isCatalogProduction(subject({ name: 'Music Movie', meta_tags: ['音乐', '原创'] }))).toBe(true);
  });
});
