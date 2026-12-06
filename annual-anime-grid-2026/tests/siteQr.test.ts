import { describe, expect, it, afterEach, vi } from 'vitest';
import jsQR from 'jsqr';
import { drawSiteQr, SITE_BALLOT_URL, SITE_QR_RECT } from '../src/lib/siteQr';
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
