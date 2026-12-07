import type { ResolvedSlot } from '../data/api';
import { GRID_COLUMNS, GRID_TITLE, LEGACY_SLOT_COUNT, SLOT_CATEGORIES } from '../domain/slotCategories';
import { FORMAT_LABEL, hashString, formatPremiere } from '../domain/text';
import { placeholderColors } from './palette';
import { drawSiteQr, SITE_BALLOT_URL, SITE_QR_RECT } from './siteQr';

/**
 * 年度动画评选表导出海报（原生 Canvas）。
 *
 * 版式：1080×1920 竖版（9:16，适合手机相册 / 社交平台），按 1.5 倍像素密度输出 1620×2880 PNG。
 * 米白纸张底 + 墨色大字标题 + 珊瑚色“2026”，右上扫码卡片对齐网格末列，署名引出分隔线；
 * 四列海报卡片带类别标签，底部墨色纯文字页脚。
 *
 * 封面加载策略：
 *   - data:/blob:/同源地址直接加载；
 *   - 跨域地址以 CORS（crossOrigin="anonymous"）加载，成功即可安全绘制；
 *   - 失败时换缓存键重试一次（页面 <img> 先以 no-cors 加载过，可能命中不带 CORS 头的缓存）；
 *   - 仍失败 / 超时则绘制占位封面，不会污染画布，导出始终能完成。
 */

export const EXPORT_WIDTH = 1080;
export const EXPORT_HEIGHT = 1920;
export const EXPORT_SCALE = 1.5;

const FONT = '"PingFang SC","Hiragino Sans GB","Noto Sans SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif';
const LATIN = '"Avenir Next","Helvetica Neue","Segoe UI",Arial,sans-serif';

const PAPER = '#f4efe6';
const INK = '#1d1b2e';
const ACCENT = '#ff6b4a';
const MUTED = 'rgba(29,27,46,.56)';

const PAD_X = 64;
const GAP_X = 30;
const GAP_Y = 22;
const GRID_TOP = 334;
const COVER_H = 268;
const CAPTION_H = 88;
const FOOTER_H = 70;
const RADIUS = 16;
const BAND_H = 42;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * 页眉按网格分成“3 列 + 1 列”：左侧三列放大标题与署名分隔线，第 4 列单独放扫码卡片。
 * 卡片与 4×4 网格第 4 列同宽同位（右缘也与旧 3×3 网格对齐），顶边与眉题字顶齐平、底边与分隔线底边齐平；
 * 内部自上而下为标题条、二维码（含白色静区）、网址。
 */
export const QR_CARD: Rect = (() => {
  const w = (EXPORT_WIDTH - PAD_X * 2 - GAP_X * (GRID_COLUMNS - 1)) / GRID_COLUMNS;
  return { x: EXPORT_WIDTH - PAD_X - w, y: SITE_QR_RECT.y - BAND_H, w, h: BAND_H + SITE_QR_RECT.size + 30 };
})();
/** 页眉分隔线（4px 墨线）顶边，止于第 3 列右缘 */
export const RULE_Y = QR_CARD.y + QR_CARD.h - 4;
const RULE_END = QR_CARD.x - GAP_X;

/** 第 i 格封面在导出图（逻辑坐标，1080 宽）中的位置；测试也用它来取样校验 */
export function coverRect(i: number, legacy = false): Rect {
  const columns = legacy ? 3 : GRID_COLUMNS;
  const column = i % columns;
  const row = Math.floor(i / columns);
  const width = (EXPORT_WIDTH - PAD_X * 2 - GAP_X * (columns - 1)) / columns;
  const height = legacy ? Math.round((width * 4) / 3) : COVER_H;
  return { x: PAD_X + column * (width + GAP_X), y: GRID_TOP + row * (height + CAPTION_H + GAP_Y), w: width, h: height };
}

/* ---------------- 封面加载 ---------------- */

export type CoverOutcome = 'image' | 'missing' | 'failed';

type LoadResult = { img: HTMLImageElement } | { img: null; reason: 'error' | 'timeout' };

function loadImage(url: string, cors: boolean, timeoutMs: number): Promise<LoadResult> {
  return new Promise((resolve) => {
    const img = new Image();
    if (cors) img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.decoding = 'async';
    let done = false;
    const fail = (reason: 'error' | 'timeout') => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      img.onload = img.onerror = null;
      img.src = '';
      resolve({ img: null, reason });
    };
    const timer = setTimeout(() => fail('timeout'), timeoutMs);
    img.onload = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      (img.decode ? img.decode().catch(() => undefined) : Promise.resolve()).then(() =>
        resolve(img.naturalWidth > 0 ? { img } : { img: null, reason: 'error' }),
      );
    };
    img.onerror = () => fail('error');
    img.src = url;
  });
}

function withCacheBust(url: string): string {
  try {
    const u = new URL(url, location.href);
    u.searchParams.set('_export', '1');
    return u.toString();
  } catch {
    return url;
  }
}

export async function loadCover(url: string | null, timeoutMs = 8000): Promise<HTMLImageElement | null> {
  if (!url) return null;
  if (/^(data|blob):/i.test(url)) return (await loadImage(url, false, timeoutMs)).img;
  let sameOrigin = false;
  try {
    sameOrigin = new URL(url, location.href).origin === location.origin;
  } catch {
    return null;
  }
  if (sameOrigin) return (await loadImage(url, false, timeoutMs)).img;
  const first = await loadImage(url, true, timeoutMs);
  if (first.img || first.reason === 'timeout') return first.img;
  // 出错（非超时）时换缓存键再试一次：可能命中了页面 <img> 以 no-cors 方式缓存的、不带 CORS 头的响应
  return (await loadImage(withCacheBust(url), true, timeoutMs)).img;
}

/* ---------------- 绘图工具 ---------------- */

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function ellipsize(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  const chars = Array.from(text);
  while (chars.length > 1 && ctx.measureText(chars.join('') + '…').width > maxW) chars.pop();
  return chars.join('') + '…';
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const chars = Array.from(text);
  const lines: string[] = [];
  let line = '';
  let i = 0;
  for (; i < chars.length; i++) {
    if (line && ctx.measureText(line + chars[i]).width > maxW) {
      lines.push(line);
      line = '';
      if (lines.length === maxLines) break;
    }
    line += chars[i];
  }
  if (lines.length < maxLines && line) lines.push(line);
  if (i < chars.length) lines[maxLines - 1] = ellipsize(ctx, lines[maxLines - 1] + chars.slice(i).join(''), maxW);
  return lines;
}

/** 可复现的伪随机数（纸张颗粒），同样内容导出结果一致 */
function prng(seed: number) {
  let s = seed || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 10000) / 10000;
  };
}

function drawBackground(ctx: CanvasRenderingContext2D, seed: number) {
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, EXPORT_WIDTH, EXPORT_HEIGHT);

  // 右上角珊瑚色大圆 + 同心细环
  ctx.fillStyle = 'rgba(255,107,74,.13)';
  ctx.beginPath();
  ctx.arc(EXPORT_WIDTH - 90, 70, 250, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,107,74,.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(EXPORT_WIDTH - 90, 70, 300, 0, Math.PI * 2);
  ctx.stroke();

  // 左下角半色调网点
  ctx.fillStyle = 'rgba(29,27,46,.07)';
  for (let row = 0; row < 9; row++) {
    for (let col = 0; col < 9; col++) {
      const r = Math.max(0.6, 4.2 - (row + col) * 0.32);
      ctx.beginPath();
      ctx.arc(26 + col * 22, EXPORT_HEIGHT - FOOTER_H - 26 - row * 22, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 纸张颗粒
  const rand = prng(seed);
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(29,27,46,.035)' : 'rgba(255,255,255,.5)';
    ctx.fillRect(rand() * EXPORT_WIDTH, rand() * EXPORT_HEIGHT, 1.4, 1.4);
  }
}

function drawHeader(ctx: CanvasRenderingContext2D, nickname: string) {
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  ctx.fillStyle = MUTED;
  ctx.font = `600 20px ${LATIN}`;
  ctx.letterSpacing = '6px';
  // 眉题字顶与扫码卡片顶边齐平
  ctx.fillText('MY ANIME OF THE YEAR', PAD_X, QR_CARD.y + 14);
  ctx.letterSpacing = '0px';

  // “2026”：墨色错位投影 + 珊瑚色正文
  ctx.font = `900 172px ${LATIN}`;
  ctx.fillStyle = INK;
  ctx.fillText('2026', PAD_X + 7, 256 + 7);
  ctx.fillStyle = ACCENT;
  ctx.fillText('2026', PAD_X, 256);
  const yearW = ctx.measureText('2026').width;

  const x = PAD_X + yearW + 34;
  const maxW = QR_CARD.x - GAP_X - x;
  ctx.fillStyle = INK;
  ctx.font = `800 54px ${FONT}`;
  ctx.fillText(ellipsize(ctx, '年动画', maxW), x, 184);
  ctx.fillText(ellipsize(ctx, '评选表', maxW), x, 250);

  drawQrCard(ctx);
  drawSignatureRule(ctx, nickname);
}

/** 扫码卡片：圆角、投影、描边与网格卡片一致；标题条与网格类别条同高同色，二维码四周保留白色静区 */
function drawQrCard(ctx: CanvasRenderingContext2D) {
  const { x, y, w, h } = QR_CARD;
  ctx.save();
  ctx.shadowColor = 'rgba(29,27,46,.22)';
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = '#fff';
  roundRect(ctx, x, y, w, h, RADIUS);
  ctx.fill();
  ctx.restore();
  ctx.save();
  roundRect(ctx, x, y, w, h, RADIUS);
  ctx.clip();
  ctx.fillStyle = INK;
  ctx.fillRect(x, y, w, BAND_H);
  ctx.restore();
  ctx.strokeStyle = 'rgba(29,27,46,.12)';
  ctx.lineWidth = 1.5;
  roundRect(ctx, x + 0.75, y + 0.75, w - 1.5, h - 1.5, RADIUS);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = PAPER;
  ctx.font = `800 22px ${FONT}`;
  ctx.fillText('扫码制作评选表', x + w / 2, y + 29);

  drawSiteQr(ctx);

  // 网址：放在二维码静区之外，扫不了时也能手动输入
  ctx.fillStyle = MUTED;
  ctx.font = `600 15px ${LATIN}`;
  ctx.letterSpacing = '1px';
  ctx.fillText(new URL(SITE_BALLOT_URL).host, x + w / 2, SITE_QR_RECT.y + SITE_QR_RECT.size + 14);
  ctx.letterSpacing = '0px';
  ctx.textAlign = 'left';
}

/** 署名作为分隔线的起点（左对齐在“2026”下方），分隔线止于第 3 列右缘，与第 4 列的扫码卡片分开 */
function drawSignatureRule(ctx: CanvasRenderingContext2D, nickname: string) {
  const nick = nickname.trim();
  const baseline = RULE_Y + 11;
  const maxRight = RULE_END - 18 - 64; // 署名再长也至少留 64px 墨线
  let right = PAD_X;
  ctx.textAlign = 'left';
  if (nick) {
    ctx.fillStyle = MUTED;
    ctx.font = `700 18px ${LATIN}`;
    ctx.letterSpacing = '3px';
    ctx.fillText('BY', right, baseline - 1);
    right += ctx.measureText('BY').width + 10;
    ctx.letterSpacing = '0px';
    ctx.fillStyle = INK;
    ctx.font = `700 24px ${FONT}`;
    const text = ellipsize(ctx, nick, maxRight - right);
    ctx.fillText(text, right, baseline);
    right += ctx.measureText(text).width;
  } else {
    ctx.fillStyle = INK;
    ctx.font = `600 24px ${FONT}`;
    ctx.fillText('我的年度评选', right, baseline);
    right += ctx.measureText('我的年度评选').width;
  }
  ctx.fillStyle = INK;
  ctx.fillRect(right + 18, RULE_Y, RULE_END - right - 18, 4);
}

function drawPlaceholder(ctx: CanvasRenderingContext2D, slot: ResolvedSlot, r: Rect) {
  const [c1, c2] = placeholderColors(slot.anime.id);
  const g = ctx.createLinearGradient(r.x, r.y, r.x + r.w, r.y + r.h);
  g.addColorStop(0, c1);
  g.addColorStop(1, c2);
  ctx.fillStyle = g;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  // 斜纹
  ctx.strokeStyle = 'rgba(255,255,255,.22)';
  ctx.lineWidth = 10;
  for (let d = -r.h; d < r.w; d += 34) {
    ctx.beginPath();
    ctx.moveTo(r.x + d, r.y + r.h);
    ctx.lineTo(r.x + d + r.h, r.y);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(29,27,46,.88)';
  ctx.font = `800 34px ${FONT}`;
  wrapLines(ctx, slot.anime.titleZh, r.w - 44, 3).forEach((line, i) => ctx.fillText(line, r.x + 22, r.y + 96 + i * 40));
  ctx.fillStyle = 'rgba(29,27,46,.55)';
  ctx.font = `700 16px ${LATIN}`;
  ctx.letterSpacing = '4px';
  ctx.fillText('NO COVER', r.x + 22, r.y + r.h - 24);
  ctx.letterSpacing = '0px';
}

function drawImageCover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, r: Rect) {
  const scale = Math.max(r.w / img.naturalWidth, r.h / img.naturalHeight);
  const sw = r.w / scale;
  const sh = r.h / scale;
  ctx.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, r.x, r.y, r.w, r.h);
}

function drawCell(ctx: CanvasRenderingContext2D, slot: ResolvedSlot, i: number, img: HTMLImageElement | null, legacy: boolean) {
  const r = coverRect(i, legacy);

  // 卡片投影
  ctx.save();
  ctx.shadowColor = 'rgba(29,27,46,.22)';
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = '#fff';
  roundRect(ctx, r.x, r.y, r.w, r.h, RADIUS);
  ctx.fill();
  ctx.restore();

  ctx.save();
  roundRect(ctx, r.x, r.y, r.w, r.h, RADIUS);
  ctx.clip();
  if (img) drawImageCover(ctx, img, r);
  else drawPlaceholder(ctx, slot, r);
  ctx.restore();

  ctx.strokeStyle = 'rgba(29,27,46,.12)';
  ctx.lineWidth = 1.5;
  roundRect(ctx, r.x + 0.75, r.y + 0.75, r.w - 1.5, r.h - 1.5, RADIUS);
  ctx.stroke();

  if (legacy) {
    const bx = r.x + 30;
    const by = r.y + r.h;
    ctx.fillStyle = ACCENT;
    ctx.beginPath();
    ctx.arc(bx, by, 25, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = PAPER;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = `800 22px ${LATIN}`;
    ctx.textAlign = 'center';
    ctx.fillText(String(i + 1).padStart(2, '0'), bx, by + 8);
    ctx.textAlign = 'left';
  } else {
    ctx.save();
    roundRect(ctx, r.x, r.y, r.w, r.h, RADIUS);
    ctx.clip();
    ctx.fillStyle = INK;
    ctx.fillRect(r.x, r.y, r.w, 42);
    ctx.fillStyle = PAPER;
    ctx.font = `800 24px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(SLOT_CATEGORIES[i], r.x + r.w / 2, r.y + 30);
    ctx.restore();
  }

  const titleInset = legacy ? 62 : 4;
  const tx = r.x + titleInset;
  ctx.fillStyle = INK;
  ctx.font = `800 26px ${FONT}`;
  ctx.fillText(ellipsize(ctx, slot.anime.titleZh, r.w - titleInset - 4), tx, r.y + r.h + 38);
  ctx.fillStyle = MUTED;
  ctx.font = `500 18px ${FONT}`;
  const m = /^\d{4}-(\d{2})-(\d{2})/.exec(slot.anime.premiereDate);
  const date = m ? `${m[1]}.${m[2]} 首播` : formatPremiere(slot.anime.premiereDate);
  ctx.fillText(ellipsize(ctx, `${date} · ${FORMAT_LABEL[slot.anime.format] ?? slot.anime.format}`, r.w - 6), r.x + 4, r.y + r.h + 70);
  ctx.fillStyle = 'rgba(29,27,46,.16)';
  ctx.fillRect(r.x + 4, r.y + r.h + 84, r.w - 8, 1.5);
}

function drawFooter(ctx: CanvasRenderingContext2D) {
  const y = EXPORT_HEIGHT - FOOTER_H;
  ctx.fillStyle = INK;
  ctx.fillRect(0, y, EXPORT_WIDTH, FOOTER_H);
  ctx.fillStyle = PAPER;
  ctx.font = `700 22px ${FONT}`;
  ctx.fillText(GRID_TITLE, PAD_X, y + 44);
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(244,239,230,.6)';
  ctx.font = `500 18px ${LATIN}`;
  const d = new Date();
  ctx.fillText(`MADE ON ${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`, EXPORT_WIDTH - PAD_X, y + 43);
  ctx.textAlign = 'left';
}

/* ---------------- 入口 ---------------- */

export interface ExportInput {
  nickname: string;
  slots: ResolvedSlot[];
}

export interface ExportOptions {
  /** 封面加载进度回调 */
  onProgress?: (loaded: number, total: number) => void;
  /** 单张封面超时（毫秒） */
  coverTimeoutMs?: number;
}

export interface ExportResult {
  blob: Blob;
  width: number;
  height: number;
  /** 每格封面的结果：image=已绘入封面，missing=无封面地址，failed=加载失败已用占位图 */
  covers: CoverOutcome[];
}

function paint(canvas: HTMLCanvasElement, input: ExportInput, images: (HTMLImageElement | null)[]) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('当前浏览器不支持 Canvas');
  ctx.setTransform(EXPORT_SCALE, 0, 0, EXPORT_SCALE, 0, 0);
  ctx.imageSmoothingQuality = 'high';
  drawBackground(ctx, hashString(input.slots.map((s) => s.anime.id).join('|')));
  drawHeader(ctx, input.nickname);
  const legacy = input.slots.length === LEGACY_SLOT_COUNT;
  input.slots.forEach((slot, i) => drawCell(ctx, slot, i, images[i], legacy));
  drawFooter(ctx);
}

function toBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('图片生成失败'))), 'image/png');
    } catch (e) {
      reject(e);
    }
  });
}

export async function renderGridImage(input: ExportInput, opts: ExportOptions = {}): Promise<ExportResult> {
  const total = input.slots.length;
  let loaded = 0;
  opts.onProgress?.(0, total);
  const imagesPromise = Promise.all(
    input.slots.map(async (s) => {
      const img = await loadCover(s.anime.coverUrl, opts.coverTimeoutMs);
      opts.onProgress?.(++loaded, total);
      return img;
    }),
  );
  const [images] = await Promise.all([imagesPromise, document.fonts?.ready ?? Promise.resolve()]);

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(EXPORT_WIDTH * EXPORT_SCALE);
  canvas.height = Math.round(EXPORT_HEIGHT * EXPORT_SCALE);
  paint(canvas, input, images);

  let covers: CoverOutcome[] = input.slots.map((s, i) => (images[i] ? 'image' : s.anime.coverUrl ? 'failed' : 'missing'));
  let blob: Blob;
  try {
    blob = await toBlob(canvas);
  } catch (e) {
    // 兜底：若画布被意外污染（SecurityError），去掉所有跨域封面重新绘制，保证导出完成
    if (!(e instanceof DOMException && e.name === 'SecurityError')) throw e;
    const safe = images.map((img) => (img && /^(data|blob):/i.test(img.src) ? img : null));
    paint(canvas, input, safe);
    covers = input.slots.map((s, i) => (safe[i] ? 'image' : s.anime.coverUrl ? 'failed' : 'missing'));
    blob = await toBlob(canvas);
  }
  return { blob, width: canvas.width, height: canvas.height, covers };
}

export function exportFileName(nickname: string): string {
  const safe = nickname.trim().replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 20);
  return `${GRID_TITLE}${safe ? '-' + safe : ''}.png`;
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
