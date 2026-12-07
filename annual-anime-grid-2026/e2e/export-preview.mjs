// 导出图预览：在真实 Chrome 中调用导出渲染，生成 4×4 / 旧 3×3 × 长昵称 / 无昵称四张 PNG，逐张校验：
// 尺寸 1620×2880；jsQR 解码整图二维码（原尺寸与缩小一半）且码位于扫码卡片内；页脚只有文字、没有彩色小格子。
// 用法：node e2e/export-preview.mjs [输出目录]   （默认 e2e/artifacts/export-preview/；可用 CHROME_PATH 指定浏览器）
import { createServer } from 'vite';
import { chromium } from 'playwright-core';
import { mkdirSync, existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import jsQR from 'jsqr';

const OUT = path.resolve(process.argv[2] ?? fileURLToPath(new URL('./artifacts/export-preview/', import.meta.url)));
mkdirSync(OUT, { recursive: true });
const executablePath = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((p) => p && existsSync(p));
if (!executablePath) throw new Error('未找到 Chrome/Chromium，请设置 CHROME_PATH');

const LONG_NICK = '一位非常非常认真地看完了今年所有新番的企鹅观测员与他的朋友们';
const URL_EXPECTED = 'https://nsg.itsmygo.net/?new=1';
const SCALE = 1.5;
const CARD = { x: 800.5, y: 78, w: 215.5, h: 220 }; // 与 src/lib/exportImage.ts 的 QR_CARD 一致（逻辑坐标）
const CASES = [
  { name: '4x4-long-nickname', count: 16, nickname: LONG_NICK },
  { name: '4x4-no-nickname', count: 16, nickname: '   ' },
  { name: '3x3-long-nickname', count: 9, nickname: LONG_NICK },
  { name: '3x3-no-nickname', count: 9, nickname: '' },
];

/** 2×2 盒式缩小，模拟手机相册 / 社交平台缩略显示 */
function half(png) {
  const w = png.width >> 1, h = png.height >> 1;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      for (let c = 0; c < 4; c++) {
        const at = (dx, dy) => png.data[((y * 2 + dy) * png.width + x * 2 + dx) * 4 + c];
        out[(y * w + x) * 4 + c] = (at(0, 0) + at(1, 0) + at(0, 1) + at(1, 1)) / 4;
      }
    }
  }
  return { data: out, width: w, height: h };
}

/** 页脚左侧（原彩色小格子所在区域）不应出现珊瑚色像素 */
function footerAccentPixels(png) {
  let n = 0;
  for (let y = Math.round((1920 - 70) * SCALE); y < png.height; y++) {
    for (let x = 0; x < Math.round(200 * SCALE); x++) {
      const i = (y * png.width + x) * 4;
      const [r, g, b] = [png.data[i], png.data[i + 1], png.data[i + 2]];
      if (r > 200 && g > 80 && g < 140 && b < 110) n++;
    }
  }
  return n;
}

const server = await createServer({ mode: 'mock', server: { port: 5195, strictPort: true }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ executablePath, headless: true });
try {
  const page = await browser.newPage({ locale: 'zh-CN' });
  await page.clock.setFixedTime(new Date('2026-12-06T12:00:00Z'));
  await page.goto('http://localhost:5195/?mock=fast');
  for (const c of CASES) {
    const b64 = await page.evaluate(async ({ count, nickname }) => {
      const { renderGridImage } = await import('/src/lib/exportImage.ts');
      const { getCatalog } = await import('/src/data/mock/catalog.ts');
      const slots = getCatalog().slice(0, count).map((e) => ({ anime: e.anime }));
      const { blob } = await renderGridImage({ nickname, slots }, { coverTimeoutMs: 3000 });
      const buf = new Uint8Array(await blob.arrayBuffer());
      let s = '';
      for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return btoa(s);
    }, c);
    const file = path.join(OUT, `${c.name}.png`);
    writeFileSync(file, Buffer.from(b64, 'base64'));
    const png = PNG.sync.read(Buffer.from(b64, 'base64'));
    assert.equal(png.width, 1620);
    assert.equal(png.height, 2880);
    const qr = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
    assert.equal(qr?.data, URL_EXPECTED, `${c.name} 二维码无法解码`);
    const { topLeftCorner: tl, bottomRightCorner: br } = qr.location;
    assert.ok(tl.x > CARD.x * SCALE && tl.y > CARD.y * SCALE && br.x < (CARD.x + CARD.w) * SCALE && br.y < (CARD.y + CARD.h) * SCALE, `${c.name} 二维码不在扫码卡片内：${JSON.stringify(qr.location)}`);
    const small = half(png);
    assert.equal(jsQR(small.data, small.width, small.height)?.data, URL_EXPECTED, `${c.name} 缩小一半后二维码无法解码`);
    assert.equal(footerAccentPixels(png), 0, `${c.name} 页脚仍有彩色小格子`);
    console.log(`  ✓ ${c.name}: ${png.width}×${png.height}, QR → ${qr.data}（码区 ${Math.round(br.x - tl.x)}px，半尺寸可解），页脚纯文字  ${file}`);
  }
} finally {
  await browser.close();
  await server.close();
}
