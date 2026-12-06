import { useEffect, useState } from 'react';

/** 基于 hash 的极简路由，静态托管无需服务端改写规则 */
export type Route = { name: 'editor' } | { name: 'share'; shareId: string };

export function parseRoute(hash: string): Route {
  const m = /^#\/s\/([^/?#]+)/.exec(hash);
  if (m) {
    try {
      return { name: 'share', shareId: decodeURIComponent(m[1]) };
    } catch {
      return { name: 'share', shareId: m[1] };
    }
  }
  return { name: 'editor' };
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(location.hash));
  useEffect(() => {
    const on = () => {
      setRoute(parseRoute(location.hash));
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

export function shareUrl(shareId: string): string {
  return `${location.origin}${location.pathname}#/s/${encodeURIComponent(shareId)}`;
}

export function goEditor() {
  location.hash = '#/';
}
