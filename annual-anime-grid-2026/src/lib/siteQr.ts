import QRCode from 'qrcode';

/** Always opens a fresh ballot on the public site, never the exported snapshot. */
export const SITE_BALLOT_URL = 'https://nsg.itsmygo.net/?new=1';
/**
 * Logical (1080-wide) placement inside the export poster's QR card. 148 = 37 modules (29 + 2×4 quiet zone) × 4,
 * so each module lands on exactly 6 device pixels at the 1.5× export scale; x/y are even for the same reason.
 */
export const SITE_QR_RECT = { x: 834, y: 120, size: 148 };

const qr = QRCode.create(SITE_BALLOT_URL, { errorCorrectionLevel: 'Q' });

export function drawSiteQr(ctx: CanvasRenderingContext2D) {
  const quiet = 4;
  const pitch = Math.floor(SITE_QR_RECT.size / (qr.modules.size + quiet * 2));
  const size = (qr.modules.size + quiet * 2) * pitch;
  const x = SITE_QR_RECT.x + (SITE_QR_RECT.size - size) / 2;
  const y = SITE_QR_RECT.y + (SITE_QR_RECT.size - size) / 2;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(SITE_QR_RECT.x, SITE_QR_RECT.y, SITE_QR_RECT.size, SITE_QR_RECT.size);
  ctx.fillStyle = '#000000';
  for (let row = 0; row < qr.modules.size; row++) {
    for (let col = 0; col < qr.modules.size; col++) {
      if (qr.modules.get(row, col)) ctx.fillRect(x + (col + quiet) * pitch, y + (row + quiet) * pitch, pitch, pitch);
    }
  }
}
