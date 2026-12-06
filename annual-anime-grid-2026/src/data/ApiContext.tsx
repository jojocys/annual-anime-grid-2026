import { createContext, useContext, type ReactNode } from 'react';
import type { AnimeGridApi } from './api';

const ApiContext = createContext<AnimeGridApi | null>(null);

export function ApiProvider({ api, children }: { api: AnimeGridApi; children: ReactNode }) {
  return <ApiContext.Provider value={api}>{children}</ApiContext.Provider>;
}

export function useApi(): AnimeGridApi {
  const api = useContext(ApiContext);
  if (!api) throw new Error('useApi 必须在 <ApiProvider> 内使用');
  return api;
}
