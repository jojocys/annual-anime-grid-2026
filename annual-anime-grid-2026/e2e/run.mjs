// 端到端验证：启动 Vite 开发服务器，用本机 Chrome（playwright-core）走通全部用户流程。
// 用法：npm run e2e   （可用 CHROME_PATH 指定浏览器路径）
import { createServer } from 'vite';
import { chromium } from 'playwright-core';
import { mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const ART = fileURLToPath(new URL('./artifacts/', import.meta.url));
mkdirSync(ART, { recursive: true });

const CANDIDATES = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);
const executablePath = CANDIDATES.find((p) => existsSync(p));
if (!executablePath) throw new Error('未找到 Chrome/Chromium，请设置 CHROME_PATH');

const server = await createServer({ mode: 'mock', server: { port: 5199, strictPort: true }, logLevel: 'error' });
await server.listen();
const BASE = 'http://localhost:5199/';
const browser = await chromium.launch({ executablePath, headless: true });

let step = 0;
const log = (msg) => console.log(`  ✓ ${String(++step).padStart(2, '0')} ${msg}`);

async function search(page, q) {
  const input = page.getByRole('searchbox');
  await input.fill(q);
  await page.waitForFunction((q) => document.querySelector('.search__meta')?.textContent?.includes(q ? `「${q}」` : '2026 年已播出'), q);
}
async function pick(page, title) {
  await page.locator('.result', { hasText: title }).first().click();
}
async function toggleFault(page, label, on) {
  const panel = page.locator('.devpanel');
  if (!(await panel.locator('.devpanel__body').isVisible())) await panel.locator('.devpanel__toggle').click();
  const box = panel.getByLabel(label);
  if ((await box.isChecked()) !== on) await box.click();
}
const progress = (page) => page.getByTestId('progress-text').innerText();
const slotTitle = (page, i) => page.getByTestId(`slot-${i}`).locator('.slot__title').innerText();

try {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 980 }, acceptDownloads: true, locale: 'zh-CN' });
  const page = await ctx.newPage();
  await page.clock.setFixedTime(new Date('2026-12-06T12:00:00Z'));
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/not-found\.jpg|404/.test(m.text()) && errors.push(m.text()));

  await page.goto(BASE + '?mock=fast');
  await page.getByTestId('search-results').waitFor();
  assert.match(await progress(page), /已选\s*0\s*\/\s*16/);
  assert.match(await page.locator('.search__meta').innerText(), /共 37 部/);
  assert.equal(await page.title(), '2026年动画评选表');
  assert.equal(await page.getByRole('searchbox').getAttribute('placeholder'), '搜索中文名、原名或别名');
  assert.equal(await page.locator('.inspector').count(), 0);
  const firstSlot = page.getByTestId('slot-0').locator('.slot__main');
  assert.match(await firstSlot.evaluate((slot) => getComputedStyle(slot).backgroundImage), /empty-slot/);
  assert.deepEqual(await page.locator('.board .slot__category').allTextContents(), [
    '最佳动画', '最佳原创', '最佳改编', '最想安利',
    '最佳画面', '最佳音乐', '最佳op', '最佳ed',
    '最意难平', '最被低估', '最欢乐', '最多讨论',
    '最抽象', '最猎奇', '最炒作', '最被过誉',
  ]);
  assert.equal(await page.locator('.board').evaluate((board) => getComputedStyle(board).gridTemplateColumns.split(' ').length), 4);
  log('首页标题、搜索框、4×4 标签顺序和空格状态正确');

  await search(page, '郵便局');
  const first = page.locator('.result').first();
  assert.match(await first.innerText(), /星屑邮便局[\s\S]*星屑郵便局[\s\S]*2026\.01\.04 首播/);
  assert.equal(await first.locator('img').count(), 1);
  await first.click();
  assert.equal(await slotTitle(page, 0), '星屑邮便局');
  assert.equal(await firstSlot.getAttribute('aria-pressed'), 'true');
  assert.equal(await page.getByTestId('slot-1').locator('.slot__main').getAttribute('aria-pressed'), 'false');
  assert.equal(await firstSlot.evaluate((slot) => getComputedStyle(slot).backgroundImage), 'none');
  log('按原名搜索「郵便局」，结果含中文名/原名/封面/首播日期，放入第 1 格');

  await search(page, '星屑');
  assert.equal(await page.locator('.result').count(), 1, '2025 特别篇不应出现');
  assert.equal(await first.isDisabled(), false);
  assert.doesNotMatch(await first.innerText(), /第.*格/);
  await first.dragTo(page.getByTestId('slot-15'));
  assert.equal(await slotTitle(page, 15), '星屑邮便局');
  assert.equal(await slotTitle(page, 0), '星屑邮便局');
  await page.getByTestId('slot-15').dragTo(page.getByTestId('slot-14'));
  assert.equal(await slotTitle(page, 14), '星屑邮便局');
  assert.equal(await page.getByTestId('slot-15').locator('.slot__title').count(), 0);
  await page.getByRole('button', { name: /撤销/ }).first().click();
  await page.getByTestId('slot-1').locator('.slot__main').click();
  log('从结果拖入最末格、同一作品入选多个类别、格子拖入空位');

  await search(page, '猫町');
  await pick(page, '猫町食堂');
  assert.equal(await slotTitle(page, 1), '猫町食堂');
  assert.equal(await page.getByTestId('slot-1').locator('.slot__main').getAttribute('aria-pressed'), 'true');
  await pick(page, '猫町食堂');
  assert.equal(await page.getByTestId('slot-2').locator('.slot__title').count(), 0);
  log('按中文名选择作品后停留在选中的格子');

  await search(page, '完全不存在的作品');
  await page.getByTestId('search-empty').waitFor();
  assert.equal(await page.getByRole('searchbox').inputValue(), '完全不存在的作品');
  await page.screenshot({ path: ART + '02-empty.png' });
  log('搜索无结果：显示提示与建议，输入保留');

  await toggleFault(page, '搜索失败', true);
  await page.getByRole('searchbox').fill('冰海');
  await page.getByTestId('search-error').waitFor();
  assert.equal(await page.getByRole('searchbox').inputValue(), '冰海');
  await page.screenshot({ path: ART + '03-search-error.png' });
  await toggleFault(page, '搜索失败', false);
  await page.getByTestId('search-error').getByRole('button', { name: '重试' }).click();
  await page.locator('.result', { hasText: '冰海纪行' }).waitFor();
  await page.getByTestId('slot-2').locator('.slot__main').click();
  await pick(page, '冰海纪行');
  log('搜索网络失败：错误提示 + 关键词保留，点“重试”后成功');

  await search(page, '时间裁缝');
  await page.getByTestId('slot-3').locator('.slot__main').click();
  await pick(page, '时间裁缝');
  await search(page, 'hakugei');
  await page.getByTestId('slot-4').locator('.slot__main').click();
  await pick(page, '白鲸之歌');
  await page.waitForFunction(() => document.querySelectorAll('.board [data-testid="cover-placeholder"]').length === 2);
  log('封面缺失（null）与封面地址失效（404）均显示占位封面');

  await search(page, '');
  const emptySlots = page.locator('.slot--empty');
  const remaining = await emptySlots.count();
  for (let i = 0; i < remaining; i++) {
    await emptySlots.first().locator('.slot__main').click();
    await page.locator('.result').nth(i % 10).click();
  }
  assert.match(await progress(page), /已选\s*16\s*\/\s*16/);
  log('填满 16 格，进度 16/16');

  // 移动：按钮模式
  const t0 = await slotTitle(page, 0);
  const t8 = await slotTitle(page, 8);
  await page.getByTestId('slot-0').locator('.slot__main').click();
  await page.getByRole('button', { name: '移动位置' }).click();
  await page.getByTestId('slot-8').locator('.slot__main').click();
  assert.equal(await slotTitle(page, 8), t0);
  assert.equal(await slotTitle(page, 0), t8);
  await page.getByRole('button', { name: /撤销/ }).first().click();
  assert.equal(await slotTitle(page, 0), t0);
  await page.keyboard.press('Meta+Shift+z');
  assert.equal(await slotTitle(page, 8), t0);
  await page.keyboard.press('Meta+z');
  assert.equal(await slotTitle(page, 0), t0);
  log('调整位置（点选交换）+ 撤销/重做（按钮与快捷键）');

  // 移动：拖拽
  const t3 = await slotTitle(page, 3);
  const t4 = await slotTitle(page, 4);
  await page.getByTestId('slot-3').dragTo(page.getByTestId('slot-4'));
  assert.equal(await slotTitle(page, 4), t3);
  assert.equal(await slotTitle(page, 3), t4);
  log('拖拽交换位置');

  // 昵称
  await page.getByPlaceholder('选填，会显示在图片和分享页').fill('企鹅观测员');
  assert.equal(await page.getByTestId('inspector').locator('textarea').count(), 0);
  assert.equal(await page.locator('.topbar .brand svg, .topbar .brand__mark').count(), 0);
  log('填写昵称并检查标题与详情面板');

  // 替换
  await page.getByTestId('slot-2').locator('.slot__main').click();
  await page.getByRole('button', { name: '替换作品' }).click();
  await search(page, '银河');
  assert.doesNotMatch(await page.locator('.result').first().innerText(), /替换第/);
  const replacement = page.locator('.result', { hasText: '银河铁拳' }).first();
  const replacementSlot = page.getByTestId('slot-2');
  await replacementSlot.scrollIntoViewIfNeeded();
  await replacement.scrollIntoViewIfNeeded();
  await replacement.dragTo(replacementSlot);
  assert.equal(await slotTitle(page, 2), '银河铁拳');
  await page.locator('.toast', { hasText: '已替换' }).waitFor();
  log('替换第 3 格的作品，并出现可撤销提示');

  // 移除 + 撤销
  await page.getByTestId('slot-5').hover();
  await page.getByTestId('slot-5').locator('.slot__remove').click();
  assert.match(await progress(page), /已选\s*15/);
  assert.equal(await page.getByRole('button', { name: '导出图片' }).isDisabled(), true);
  assert.equal(await page.getByRole('button', { name: '生成分享链接' }).isDisabled(), true);
  await page.locator('.toast', { hasText: '已移除' }).getByRole('button', { name: '撤销' }).click();
  assert.match(await progress(page), /已选\s*16/);
  log('移除一格（未填满时导出与分享不可用），通过提示条撤销');
  await page.screenshot({ path: ART + '01-editor-full.png', fullPage: true });

  // 保存草稿：失败 → 重试
  await toggleFault(page, '保存草稿失败', true);
  await page.getByRole('button', { name: '保存草稿' }).click();
  await page.locator('[data-testid="save-status"]', { hasText: '保存失败' }).waitFor();
  await page.screenshot({ path: ART + '04-save-error.png' });
  await toggleFault(page, '保存草稿失败', false);
  await page.getByRole('button', { name: '重试保存' }).click();
  await page.locator('[data-testid="save-status"]', { hasText: '已保存' }).waitFor();
  log('保存草稿失败 → 内容保留 → 重试保存成功');

  // 清空 → 恢复草稿
  const before = await Promise.all([...Array(16).keys()].map((i) => slotTitle(page, i)));
  await page.getByRole('button', { name: '清空', exact: true }).click();
  assert.match(await progress(page), /已选\s*0/);
  assert.match(await page.getByTestId('save-status').innerText(), /未保存的修改/);
  await toggleFault(page, '恢复草稿失败', true);
  await page.getByRole('button', { name: '恢复草稿' }).click();
  await page.getByTestId('restore-error').waitFor();
  await toggleFault(page, '恢复草稿失败', false);
  await page.getByTestId('restore-error').getByRole('button', { name: '重试' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.slot--filled').length === 16);
  const after = await Promise.all([...Array(16).keys()].map((i) => slotTitle(page, i)));
  assert.deepEqual(after, before);
  log('清空 → 恢复草稿（先模拟失败再重试），16 格按原顺序恢复');

  // 刷新后恢复本地进度
  await page.reload();
  await page.waitForFunction(() => document.querySelectorAll('.slot--filled').length === 16);
  assert.equal(await page.getByPlaceholder('选填，会显示在图片和分享页').inputValue(), '企鹅观测员');
  await page.locator('.toast', { hasText: '已恢复你上次的编辑进度' }).waitFor();
  log('刷新页面后自动恢复编辑进度');

  // 导出图片
  await page.getByRole('button', { name: '导出图片' }).click();
  const preview = page.getByTestId('export-preview');
  await preview.waitFor();
  await page.waitForFunction(() => document.querySelector('[data-testid="export-preview"]')?.naturalWidth === 1620);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '下载 PNG' }).click()]);
  assert.match(download.suggestedFilename(), /^2026年动画评选表-企鹅观测员\.png$/);
  await download.saveAs(ART + 'export.png');
  await page.screenshot({ path: ART + '05-export-dialog.png' });
  await page.getByRole('button', { name: '关闭', exact: true }).click();
  log(`导出评选表 PNG（1620×2880），文件名 ${download.suggestedFilename()}`);

  // 分享：失败 → 重试
  await toggleFault(page, '生成分享失败', true);
  await page.getByRole('button', { name: '生成分享链接' }).click();
  await page.getByTestId('share-error').waitFor();
  await toggleFault(page, '生成分享失败', false);
  await page.getByTestId('share-error').getByRole('button', { name: '重试' }).click();
  await page.getByTestId('share-box').waitFor();
  const url = await page.locator('#share-url').inputValue();
  assert.match(url, /#\/s\/m1\./);
  await page.screenshot({ path: ART + '06-share-box.png' });
  log('生成分享链接（先模拟失败再重试）');

  // 修改后提示链接过期
  await page.getByPlaceholder('选填，会显示在图片和分享页').fill('企鹅观测员2');
  await page.locator('.share-box__note--warn').waitFor();
  await page.getByPlaceholder('选填，会显示在图片和分享页').fill('企鹅观测员');
  log('分享后再修改会提示链接为旧版本');

  // 访客：全新浏览器上下文（无本地存储）打开只读链接
  const visitor = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  const vp = await visitor.newPage();
  vp.on('pageerror', (e) => errors.push('[visitor] ' + e.message));
  await vp.goto(url);
  await vp.getByTestId('shared-view').waitFor();
  assert.equal(await vp.locator('[data-testid^="shared-item-"]').count(), 16);
  assert.match(await vp.locator('.shared__title').innerText(), /企鹅观测员的2026年动画评选表/);
  assert.equal(await vp.getByTestId('shared-item-15').locator('.slot__category').innerText(), '最被过誉');
  assert.match(await vp.getByTestId('shared-item-0').innerText(), /2026\.\d\d\.\d\d 首播/);
  assert.equal(await vp.locator('input, textarea').count(), 0, '只读页不应有可编辑控件');
  await vp.screenshot({ path: ART + '07-shared-view.png', fullPage: true });
  log('访客通过链接看到完整 16 格和昵称，页面只读');

  await vp.goto(BASE + '#/s/not-a-real-id');
  await vp.getByTestId('share-view-error').getByText('链接无效或已失效').waitFor();
  log('无效分享链接显示“链接无效或已失效”');

  await vp.goto(url.replace('/#', '/?mock=fail-view#'));
  await vp.getByTestId('share-view-error').getByText('评选表加载失败').waitFor();
  await vp.evaluate(() => sessionStorage.setItem('anime-grid-2026:mock-faults', JSON.stringify({ latencyMs: 0 })));
  await vp.goto(url);
  await vp.getByTestId('shared-view').waitFor();
  log('分享页加载失败显示错误与重试');

  // 移动端
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const mp = await mobile.newPage();
  await mp.goto(BASE + '?mock=fast');
  await mp.getByTestId('search-results').waitFor();
  await mp.getByTestId('slot-4').locator('.slot__main').tap();
  await mp.locator('.result').nth(2).tap();
  await mp.waitForFunction(() => document.querySelectorAll('.slot--filled').length === 1);
  assert.equal(await mp.getByTestId('slot-4').locator('.slot__title').count(), 1);
  await mp.screenshot({ path: ART + '08-mobile.png', fullPage: false });
  const mv = await mobile.newPage();
  await mv.goto(url);
  await mv.getByTestId('shared-view').waitFor();
  await mv.screenshot({ path: ART + '09-mobile-shared.png', fullPage: true });
  log('移动端（390px）编辑与分享页可用');

  assert.deepEqual(errors, [], '页面不应有运行时错误');
  log('全程无运行时错误');
  console.log(`\nE2E 全部通过（${step} 项）。截图与导出图片：${ART}`);
} catch (e) {
  console.error('\nE2E 失败：', e);
  process.exitCode = 1;
} finally {
  await browser.close();
  await server.close();
}
