import { hashString } from '../domain/text';

/** 封面缺失时的占位配色（界面与导出图片共用，保证一致） */
export function placeholderColors(seed: string): [string, string] {
  const h = hashString(seed);
  const hue = h % 360;
  return [`hsl(${hue} 45% 82%)`, `hsl(${(hue + 50) % 360} 40% 62%)`];
}
