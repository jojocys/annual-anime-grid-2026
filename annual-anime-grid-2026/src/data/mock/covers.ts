import { hashString } from '../../domain/text';

function esc(s: string) {
  return s.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]!);
}

/**
 * 为模拟数据生成“海报风”SVG 封面（data URI），无需任何外部图片。
 * 真实环境下 coverUrl 由服务端返回。
 */
export function mockCover(id: string, title: string, sub: string): string {
  const h = hashString(id);
  const hue1 = h % 360;
  const hue2 = (hue1 + 40 + ((h >> 9) % 80)) % 360;
  const motif = (h >> 4) % 4;
  const cx = 60 + ((h >> 12) % 180);
  const cy = 80 + ((h >> 16) % 140);
  let art = '';
  if (motif === 0) {
    art = `<circle cx="${cx}" cy="${cy}" r="92" fill="hsl(${hue2} 90% 75% / .55)"/><circle cx="${cx + 30}" cy="${cy - 20}" r="40" fill="hsl(${hue1} 80% 92% / .7)"/>`;
  } else if (motif === 1) {
    art = Array.from({ length: 9 }, (_, i) => {
      const x = (hashString(id + i) % 280) + 10;
      const y = (hashString(i + id) % 230) + 20;
      const r = 2 + (i % 4) * 2;
      return `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" opacity=".85"/>`;
    }).join('') + `<path d="M0 260 Q150 ${170 + (h % 60)} 300 250 L300 400 L0 400Z" fill="hsl(${hue2} 60% 30% / .6)"/>`;
  } else if (motif === 2) {
    art = `<rect x="${cx - 60}" y="${cy - 60}" width="140" height="140" transform="rotate(${h % 90} ${cx} ${cy})" fill="hsl(${hue2} 85% 70% / .5)"/><rect x="${cx - 20}" y="${cy - 10}" width="90" height="90" transform="rotate(${(h >> 3) % 90} ${cx} ${cy})" fill="none" stroke="#fff" stroke-width="4" opacity=".7"/>`;
  } else {
    art = Array.from({ length: 6 }, (_, i) => `<path d="M0 ${60 + i * 34} Q150 ${30 + i * 34 + (h % 40)} 300 ${70 + i * 34}" stroke="hsl(${hue2} 90% 85% / .6)" stroke-width="${3 + i}" fill="none"/>`).join('');
  }
  const short = Array.from(title).slice(0, 9).join('');
  const subShort = Array.from(sub).slice(0, 16).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400" viewBox="0 0 300 400">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue1} 65% 45%)"/><stop offset="1" stop-color="hsl(${hue2} 70% 22%)"/></linearGradient>
<linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".45"/><stop offset=".45" stop-color="#000" stop-opacity="0"/></linearGradient></defs>
<rect width="300" height="400" fill="url(#g)"/>${art}<rect width="300" height="400" fill="url(#s)"/>
<text x="20" y="98" font-family="PingFang SC,Hiragino Sans,Noto Sans CJK SC,Microsoft YaHei,sans-serif" font-size="${short.length > 6 ? 26 : 32}" font-weight="700" fill="#fff">${esc(short)}</text>
<text x="20" y="122" font-family="Hiragino Sans,Noto Sans CJK JP,sans-serif" font-size="13" fill="#fff" opacity=".8">${esc(subShort)}</text>
<text x="280" y="388" text-anchor="end" font-family="sans-serif" font-size="12" letter-spacing="2" fill="#fff" opacity=".75">2026</text>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
