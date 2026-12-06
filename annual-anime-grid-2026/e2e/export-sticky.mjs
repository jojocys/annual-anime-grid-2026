// 端到端验证：① 导出图片（真实远程封面 / 不可用封面 / 编辑页与分享页）② 桌面右侧搜索栏吸顶与列表独立滚动、窄屏搜索。
// 用法：node e2e/export-sticky.mjs   （需联网以验证真实远程封面；可用 CHROME_PATH 指定浏览器）
import { createServer } from 'vite';
import { chromium } from 'playwright-core';
import { mkdirSync, existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import http from 'node:http';

const ART = fileURLToPath(new URL('./artifacts/', import.meta.url));
mkdirSync(ART, { recursive: true });
const executablePath = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((p) => p && existsSync(p));
if (!executablePath) throw new Error('未找到 Chrome/Chromium，请设置 CHROME_PATH');

const server = await createServer({ mode: 'mock', server: { port: 5197, strictPort: true }, logLevel: 'error' });
await server.listen();
const BASE = 'http://localhost:5197/';
const browser = await chromium.launch({ executablePath, headless: true });

let step = 0;
const log = (msg) => console.log(`  ✓ ${String(++step).padStart(2, '0')} ${msg}`);
const WC_KEY = 'anime-grid-2026:working-copy:v1';

// —— 16 格封面场景 ——
const REMOTE_OK = [
  'https://picsum.photos/id/1025/300/400', // 真实远程，CORS 允许（302 跳转到 CDN）
  'https://picsum.photos/id/1084/300/400',
  'https://picsum.photos/id/237/300/400',
  'https://upload.wikimedia.org/wikipedia/commons/a/a9/Example.jpg',
];
const COVERS = [
  ...REMOTE_OK,
  'https://www.google.com/images/branding/googlelogo/2x/googlelogo_color_272x92dp.png', // 真实远程，不带 CORS 头
  'http://127.0.0.1:5196/solid.svg', // 跨源图床（另一端口）：CORS 允许，纯色，便于精确校验
  'http://127.0.0.1:5196/no-cors.svg', // 跨源图床：不带 CORS 头
  'http://127.0.0.1:5196/hang.jpg', // 跨源图床：一直不响应（超时）
  null, // 无封面地址
];
const EXPECT = ['image', 'image', 'image', 'image', 'failed', 'image', 'failed', 'failed', 'missing'];
const SOLID = '#00a0ff';
const solidSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400"><rect width="300" height="400" fill="${SOLID}"/></svg>`;

function seededGrid() {
  return {
    grid: {
      nickname: '远程封面测试员',
      slots: [...COVERS, ...Array(7).fill(null)].map((coverUrl, i) => ({
        anime: { id: `r${i}`, titleZh: ['远方的列车', '北境之森', '黑犬日记', '示例作品', '无跨域图源', '纯色测试', '拒绝跨域', '永不响应的封面', '没有封面的作品'][i] ?? '额外作品', titleOriginal: `Remote ${i}`, coverUrl, premiereDate: `2026-05-${String(i + 1).padStart(2, '0')}`, format: i === 3 ? 'MOVIE' : 'TV' },
      })),
    },
    draftId: null,
    savedSignature: null,
    savedAt: null,
    updatedAt: new Date().toISOString(),
  };
}

// 独立端口的“远程图床”：与页面不同源，响应头完全可控（Playwright 的 route.fulfill 会自动补 CORS 头，不能用来模拟无 CORS）
const hanging = [];
const coverHost = http.createServer((req, res) => {
  if (req.url.startsWith('/solid.svg')) {
    res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Access-Control-Allow-Origin': '*' });
    return res.end(solidSvg);
  }
  if (req.url.startsWith('/no-cors.svg')) {
    res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
    return res.end(solidSvg);
  }
  if (req.url.startsWith('/hang.jpg')) return void hanging.push(res);
  res.writeHead(404);
  res.end();
});
await new Promise((r) => coverHost.listen(5196, '127.0.0.1', r));

/** 在页面内读取导出 PNG，按版式坐标取样每格封面区域的平均色；对可加载的封面同时算出“期望值” */
async function analyzePng(page, file, expectedUrls) {
  const b64 = readFileSync(file).toString('base64');
  return page.evaluate(
    async ({ b64, urls }) => {
      const { coverRect, EXPORT_SCALE: s } = await import('/src/lib/exportImage.ts');
      const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const bmp = await createImageBitmap(new Blob([bin], { type: 'image/png' }));
      const cv = new OffscreenCanvas(bmp.width, bmp.height);
      const cx = cv.getContext('2d');
      cx.drawImage(bmp, 0, 0);
      const mean = (ctx, x, y, w, h) => {
        const d = ctx.getImageData(x, y, w, h).data;
        let r = 0, g = 0, b = 0;
        for (let i = 0; i < d.length; i += 4) (r += d[i]), (g += d[i + 1]), (b += d[i + 2]);
        const n = d.length / 4;
        return [r / n, g / n, b / n].map((v) => Math.round(v));
      };
      const out = [];
      for (let i = 0; i < urls.length; i++) {
        const R = coverRect(i);
        const sx = Math.round(R.w * 0.2 * s), sy = Math.round(R.h * 0.22 * s), sw = Math.round(R.w * 0.6 * s), sh = Math.round(R.h * 0.5 * s);
        const got = mean(cx, Math.round(R.x * s) + sx, Math.round(R.y * s) + sy, sw, sh);
        let expected = null;
        if (urls[i]) {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.src = urls[i];
          await img.decode();
          const W = Math.round(R.w * s), H = Math.round(R.h * s);
          const c2 = new OffscreenCanvas(W, H);
          const x2 = c2.getContext('2d');
          const k = Math.max(W / img.naturalWidth, H / img.naturalHeight);
          x2.drawImage(img, (img.naturalWidth - W / k) / 2, (img.naturalHeight - H / k) / 2, W / k, H / k, 0, 0, W, H);
          expected = mean(x2, sx, sy, sw, sh);
        }
        out.push({ got, expected });
      }
      return { width: bmp.width, height: bmp.height, cells: out };
    },
    { b64, urls: expectedUrls },
  );
}

async function exportAndDownload(page, file) {
  await page.getByRole('button', { name: '导出图片' }).click();
  await page.getByTestId('export-preview').waitFor({ timeout: 30000 });
  await page.waitForFunction(() => document.querySelector('[data-testid="export-preview"]')?.naturalWidth > 0);
  const covers = (await page.locator('dialog.dialog--export').getAttribute('data-covers')).split(',');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '下载 PNG' }).click()]);
  await download.saveAs(file);
  return { covers, filename: download.suggestedFilename() };
}

const maxDiff = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
const errors = [];

try {
  /* ================= ① 导出：编辑页 + 远程封面 ================= */
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(BASE + '?mock=fast');
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [WC_KEY, JSON.stringify(seededGrid())]);
    await page.reload();
    await page.waitForFunction(() => document.querySelectorAll('.slot--filled').length === 16);

    // 页面展示不受 CORS 影响：不带 CORS 头的真实远程图在页面上照常显示
    await page.waitForFunction(() => {
      const img = document.querySelector('[data-testid="slot-4"] img');
      return img && img.complete && img.naturalWidth > 0;
    }, null, { timeout: 15000 });
    log('编辑页：16 格含真实远程封面、无 CORS 图源、超时图源与空封面；页面上无 CORS 的远程图照常显示');

    const t0 = Date.now();
    const { covers, filename } = await exportAndDownload(page, ART + 'export-editor-remote.png');
    const took = ((Date.now() - t0) / 1000).toFixed(1);
    assert.deepEqual(covers, [...EXPECT, ...Array(7).fill('missing')], `封面结果不符：${covers}`);
    assert.equal(filename, '2026年动画评选表-远程封面测试员.png');
    const notice = await page.getByTestId('export-cover-notice').innerText();
    assert.match(notice, /3 张封面加载失败[\s\S]*8 部作品暂无封面/);
    await page.screenshot({ path: ART + 'export-dialog-editor.png' });
    log(`导出完成（${took}s，含 8s 超时兜底），封面结果 = ${covers.join(',')}；预览提示“3 张加载失败 / 8 部无封面”`);

    const ana = await analyzePng(page, ART + 'export-editor-remote.png', COVERS.map((u, i) => (EXPECT[i] === 'image' ? u : null)));
    assert.equal(ana.width, 1620);
    assert.equal(ana.height, 2880);
    for (let i = 0; i < 4; i++) {
      const d = maxDiff(ana.cells[i].got, ana.cells[i].expected);
      assert.ok(d <= 6, `第 ${i + 1} 格远程封面像素不符（差 ${d}）`);
    }
    const solid = [0x00, 0xa0, 0xff];
    assert.ok(maxDiff(ana.cells[5].got, solid) <= 2, `纯色远程封面不符：${ana.cells[5].got}`);
    for (const i of [4, 6, 7, 8]) assert.ok(maxDiff(ana.cells[i].got, solid) > 40, `第 ${i + 1} 格应为占位封面`);
    log('PNG 1620×2880；逐格取样：4 张真实远程封面与原图像素一致（差 ≤ 6/255），模拟 CORS 图源为精确纯色，失败格为占位图');

    // 重新加载封面（失败格）仍可完成
    await page.getByRole('button', { name: '重新加载封面' }).click();
    await page.waitForFunction(() => document.querySelector('dialog.dialog--export')?.getAttribute('data-covers') && !document.querySelector('.dialog__notice button')?.disabled, null, { timeout: 30000 });
    await page.getByRole('button', { name: '关闭', exact: true }).click();
    log('预览里“重新加载封面”可再次生成，关闭对话框正常');
    await ctx.close();
  }

  /* ================= ① 导出：断网时仍能完成 ================= */
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(BASE + '?mock=fast');
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [WC_KEY, JSON.stringify(seededGrid())]);
    await page.reload();
    await page.waitForFunction(() => document.querySelectorAll('.slot--filled').length === 16);
    await ctx.route(/^https?:\/\/(?!localhost:5197)/, (r) => r.abort('internetdisconnected'));
    const { covers } = await exportAndDownload(page, ART + 'export-offline.png');
    assert.deepEqual(covers, [...Array(8).fill('failed'), ...Array(8).fill('missing')]);
    log('所有远程封面都不可用（模拟断网）时导出仍完成，全部使用占位封面');
    await ctx.close();
  }

  /* ================= ① 导出：只读分享页 ================= */
  {
    const ids = ['a2601', 'a2610', 'a2603', 'a2604', 'a2621', 'a2606', 'a2607', 'a2608', 'a2624'];
    const payload = { n: '分享页访客', s: ids.map((id, i) => [id, i === 0 ? '年度最佳' : '']), t: Math.floor(Date.now() / 1000) };
    const shareUrl = `${BASE}?mock=fast#/s/m1.${Buffer.from(JSON.stringify(payload)).toString('base64url')}`;
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(shareUrl);
    await page.getByTestId('shared-view').waitFor();
    const { covers, filename } = await exportAndDownload(page, ART + 'export-shared.png');
    assert.deepEqual(covers, ['image', 'failed', 'image', 'image', 'missing', 'image', 'image', 'image', 'image']);
    assert.equal(filename, '2026年动画评选表-分享页访客.png');
    await page.screenshot({ path: ART + 'export-dialog-shared.png' });
    log(`只读分享页可导出（${filename}），失效封面与无封面均有占位`);
    await ctx.close();
  }

  /* ================= ② 宽屏：右侧搜索栏 sticky ================= */
  for (const vp of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }, { width: 1920, height: 1080 }]) {
    const ctx = await browser.newContext({ viewport: vp });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(BASE + '?mock=fast');
    await page.getByTestId('search-results').waitFor();
    const m = () =>
      page.evaluate(() => {
        const s = document.querySelector('.search').getBoundingClientRect();
        const b = document.querySelector('.search__body');
        return { y: Math.round(scrollY), maxY: document.documentElement.scrollHeight - innerHeight, top: Math.round(s.top), bottom: Math.round(s.bottom), vh: innerHeight, listTop: Math.round(b.scrollTop), listMax: b.scrollHeight - b.clientHeight };
      });
    const a = await m();
    assert.ok(a.bottom <= a.vh, `初始时搜索栏底部被裁切：${a.bottom} > ${a.vh}`);
    assert.ok(a.listMax > 0, '列表应可独立滚动');

    // 滚动页面（鼠标在左侧主区域）
    await page.mouse.move(300, vp.height / 2);
    for (let k = 0; k < 6; k++) {
      await page.mouse.wheel(0, 250);
      await page.waitForTimeout(60);
      const c = await m();
      assert.ok(c.top >= 16 && c.top <= a.top && c.bottom <= c.vh, `滚动中搜索栏离开视口：${JSON.stringify(c)}`);
    }
    const b = await m();
    assert.equal(b.y, b.maxY, '页面应已滚到底');
    assert.equal(b.top, 16, `滚到底后搜索栏应吸附在顶部 16px：${b.top}`);
    assert.equal(b.listTop, 0, '滚动页面不应带动列表');

    // 列表独立滚动，不带动页面；滚到列表尽头也不把滚动传递给页面
    await page.locator('.search__body').hover();
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(150);
    const c = await m();
    assert.ok(c.listTop > 0 && c.y === b.y, '列表应独立滚动');
    await page.mouse.wheel(0, 5000);
    await page.waitForTimeout(150);
    await page.mouse.wheel(0, -50000);
    await page.waitForTimeout(150);
    const d = await m();
    assert.equal(d.y, b.y, '列表滚到尽头时页面不应被带动');

    // 吸顶状态下仍可使用：点格子 → 输入框获得焦点；搜索并选择
    await page.getByTestId('slot-8').locator('.slot__main').click();
    const focused = await page.evaluate(() => document.activeElement?.classList.contains('search__input'));
    assert.ok(focused, '点击空格后应聚焦搜索框');
    await page.keyboard.type('冰海');
    await page.locator('.result', { hasText: '冰海纪行' }).click();
    assert.equal(await page.getByTestId('slot-8').locator('.slot__title').innerText(), '冰海纪行');
    const e = await m();
    assert.ok(e.top >= 16 && e.bottom <= e.vh, `操作后搜索栏应仍完整可见：${JSON.stringify(e)}`);
    if (vp.width === 1440) await page.screenshot({ path: ART + 'sticky-1440-scrolled.png' });
    log(`宽屏 ${vp.width}×${vp.height}：初始完整可见（底 ${a.bottom}/${a.vh}），滚动全程不离开视口，滚到底吸附 top=16；列表独立滚动且不连带页面；吸顶时可搜索并放入作品`);
    await ctx.close();
  }

  /* ================= ② 窄屏：搜索可用 ================= */
  for (const vp of [{ width: 390, height: 844 }, { width: 820, height: 1180 }]) {
    const ctx = await browser.newContext({ viewport: vp, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(BASE + '?mock=fast');
    await page.getByTestId('search-results').waitFor();
    const pos = await page.evaluate(() => getComputedStyle(document.querySelector('.editor__side')).position);
    assert.equal(pos, 'static', '窄屏下搜索栏应回到文档流');
    await page.getByTestId('slot-4').locator('.slot__main').tap();
    await page.waitForTimeout(700);
    const st = await page.evaluate(() => {
      const r = document.querySelector('.search__input').getBoundingClientRect();
      return { focused: document.activeElement?.classList.contains('search__input'), top: r.top, bottom: r.bottom, vh: innerHeight };
    });
    assert.ok(st.focused && st.top >= 0 && st.bottom <= st.vh, `点空格后搜索框应可见并聚焦：${JSON.stringify(st)}`);
    await page.locator('.search__input').fill('郵便局');
    await page.locator('.result', { hasText: '星屑邮便局' }).tap();
    assert.equal(await page.getByTestId('slot-4').locator('.slot__title').innerText(), '星屑邮便局');
    await page.locator('.search__input').fill('');
    await page.locator('.search__meta', { hasText: '2026 年已播出 / 上映作品' }).waitFor();
    const list = await page.evaluate(() => {
      const b = document.querySelector('.search__body');
      b.scrollTop = 400;
      return { scrollTop: b.scrollTop, max: b.scrollHeight - b.clientHeight, h: b.clientHeight, vh: innerHeight };
    });
    assert.ok(list.scrollTop > 0 && list.h <= list.vh * 0.7 + 1, `窄屏列表应在限高容器内滚动：${JSON.stringify(list)}`);
    await page.screenshot({ path: ART + `narrow-${vp.width}.png` });
    log(`窄屏 ${vp.width}×${vp.height}：搜索栏回到文档流，点空格滚动并聚焦搜索框，搜索并放入作品成功，列表限高独立滚动`);
    await ctx.close();
  }

  assert.deepEqual(errors, [], '页面不应有运行时错误');
  log('全程无运行时错误');
  console.log(`\n导出与 sticky 验证全部通过（${step} 项）。产物：${ART}`);
} catch (e) {
  console.error('\n验证失败：', e);
  process.exitCode = 1;
} finally {
  await browser.close();
  await server.close();
  hanging.forEach((res) => res.destroy());
  coverHost.close();
}
