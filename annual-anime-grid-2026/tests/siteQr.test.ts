import { describe, expect, it, afterEach, vi } from 'vitest';
import jsQR from 'jsqr';
import { drawSiteQr, SITE_BALLOT_URL, SITE_QR_RECT } from '../src/lib/siteQr';
import { coverRect, EXPORT_SCALE, EXPORT_WIDTH, QR_CARD, RULE_Y } from '../src/lib/exportImage';
import { readWorkingCopy, workingCopyKey, writeWorkingCopy } from '../src/lib/workingCopy';
import { createHistory } from '../src/domain/grid';

afterEach(() => vi.unstubAllGlobals());

describe('share image entry', () => {
  it.each([1.5, 0.75])('decodes the painted QR at %sx logical resolution', (scale) => {
    const size = Math.round(SITE_QR_RECT.size * scale);
    const pixels = new Uint8ClampedArray(size * size * 4).fill(255);
    const ctx = {
      fillStyle: '#ffffff',
      fillRect(x: number, y: number, w: number, h: number) {
        const left = Math.round((x - SITE_QR_RECT.x) * scale);
        const top = Math.round((y - SITE_QR_RECT.y) * scale);
        for (let row = top; row < Math.round((y + h - SITE_QR_RECT.y) * scale); row++) {
          for (let col = left; col < Math.round((x + w - SITE_QR_RECT.x) * scale); col++) {
            const offset = (row * size + col) * 4;
            pixels.fill(this.fillStyle === '#000000' ? 0 : 255, offset, offset + 3);
          }
        }
      },
    };
    drawSiteQr(ctx as unknown as CanvasRenderingContext2D);
    expect(jsQR(pixels, size, size)?.data).toBe(SITE_BALLOT_URL);
    expect(new URL(SITE_BALLOT_URL).hash).toBe('');
  });

  it('keeps the QR card on the grid: aligned with the last column, clear of the title rule and the cards', () => {
    const last = coverRect(3);
    const legacyLast = coverRect(2, true);
    expect(QR_CARD.x).toBeCloseTo(last.x, 6);
    expect(QR_CARD.w).toBeCloseTo(last.w, 6);
    expect(QR_CARD.x + QR_CARD.w).toBeCloseTo(legacyLast.x + legacyLast.w, 6);
    expect(QR_CARD.x + QR_CARD.w).toBeCloseTo(EXPORT_WIDTH - coverRect(0).x, 6);
    // 卡片底边与分隔线底边齐平，卡片与网格之间留有间距
    expect(QR_CARD.y + QR_CARD.h).toBe(RULE_Y + 4);
    expect(QR_CARD.y + QR_CARD.h).toBeLessThan(coverRect(0).y - 24);
    // 二维码（含 4 模块静区）完整位于卡片标题条之下、卡片之内
    expect(SITE_QR_RECT.x).toBeGreaterThanOrEqual(QR_CARD.x);
    expect(SITE_QR_RECT.x + SITE_QR_RECT.size).toBeLessThanOrEqual(QR_CARD.x + QR_CARD.w);
    expect(SITE_QR_RECT.y).toBeGreaterThanOrEqual(QR_CARD.y + 42);
    expect(SITE_QR_RECT.y + SITE_QR_RECT.size).toBeLessThan(QR_CARD.y + QR_CARD.h);
  });

  it('paints every QR module on whole device pixels at the export scale', () => {
    const rects: number[][] = [];
    drawSiteQr({ fillStyle: '', fillRect: (...r: number[]) => rects.push(r) } as unknown as CanvasRenderingContext2D);
    const [bg, ...modules] = rects;
    expect(bg).toEqual([SITE_QR_RECT.x, SITE_QR_RECT.y, SITE_QR_RECT.size, SITE_QR_RECT.size]);
    expect(modules.length).toBeGreaterThan(200);
    for (const r of modules) for (const v of r) expect(Number.isInteger(v * EXPORT_SCALE)).toBe(true);
    expect(modules[0][2] * EXPORT_SCALE).toBeGreaterThanOrEqual(6);
  });

  it('opens a blank scoped ballot without changing the original draft and restores it on refresh', () => {
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, val: string) => storage.set(key, val) });
    const loc = { href: SITE_BALLOT_URL };
    vi.stubGlobal('location', loc);
    vi.stubGlobal('history', { state: null, replaceState: (_state: unknown, _title: string, url: URL) => { loc.href = String(url); } });
    const original = { grid: { ...createHistory().present, nickname: '既有草稿' }, draftId: 'existing-server-id', savedSignature: null, savedAt: null, updatedAt: '2026-12-06' };
    writeWorkingCopy(original);
    const baseline = [...storage.entries()];
    const freshKey = workingCopyKey();
    expect(readWorkingCopy(freshKey)).toBeNull();
    writeWorkingCopy({ ...original, grid: { ...original.grid, nickname: '新表格' }, draftId: null }, freshKey);
    expect(workingCopyKey()).toBe(freshKey);
    expect(readWorkingCopy(freshKey)?.grid.nickname).toBe('新表格');
    expect(readWorkingCopy()?.draftId).toBe('existing-server-id');
    expect(storage.get(baseline[0][0])).toBe(baseline[0][1]);
    loc.href = SITE_BALLOT_URL;
    expect(workingCopyKey()).not.toBe(freshKey);
  });
});
