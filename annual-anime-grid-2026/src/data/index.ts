import type { Anime, AnimeGridApi } from './api';
import { createHttpApi } from './http/httpApi';
import { createMockApi } from './mock/mockApi';
import { getFaults } from './mock/faults';

export type DataSource = 'mock' | 'http';

export const DATA_SOURCE: DataSource = (import.meta.env.VITE_DATA_SOURCE ?? import.meta.env.MODE) === 'mock' ? 'mock' : 'http';
const API_BASE = (import.meta.env.VITE_API_BASE_URL || '/api/annual-anime-grid').replace(/\/+$/, '');

/** 唯一的装配点：根据环境变量选择数据实现 */
export function createApi(source: DataSource = DATA_SOURCE): AnimeGridApi {
  if (source === 'http') {
    return createHttpApi({ baseUrl: API_BASE, fullCatalog: true });
  }
  return createMockApi({ storage: window.localStorage, faults: getFaults });
}

export function coverUrlForExport(anime: Anime) {
  if (DATA_SOURCE === 'http' && anime.coverUrl?.startsWith('https://lain.bgm.tv/') && /^\d+$/.test(anime.id)) {
    return API_BASE + '/anime/' + anime.id + '/cover';
  }
  return anime.coverUrl;
}

export * from './api';
