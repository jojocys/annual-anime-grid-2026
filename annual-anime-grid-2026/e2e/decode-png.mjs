import fs from 'node:fs';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import jsQR from 'jsqr';

// Usage: node e2e/decode-png.mjs /absolute/path/to/export.png
const png = PNG.sync.read(fs.readFileSync(process.argv[2]));
const qr = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
assert.equal(qr?.data, 'https://nsg.itsmygo.net/?new=1');
assert.equal(png.width, 1620);
assert.equal(png.height, 2880);
console.log(JSON.stringify({ width: png.width, height: png.height, decoded: qr.data }));
