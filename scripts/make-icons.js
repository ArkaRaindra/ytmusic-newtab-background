/**
 * Membuat ikon ekstensi (PNG) tanpa dependensi eksternal.
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'icons');

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuffer = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function encodePng(size, rgba) {
  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y += 1) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const lerp = (a, b, t) => a + (b - a) * t;
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

function inRoundedRect(x, y, size, radius) {
  const min = 0;
  const max = size;
  if (x < min || y < min || x > max || y > max) return false;
  const nx = Math.min(Math.max(x, min + radius), max - radius);
  const ny = Math.min(Math.max(y, min + radius), max - radius);
  return (x - nx) ** 2 + (y - ny) ** 2 <= radius ** 2;
}

function inTriangle(x, y, size) {
  const ax = 0.375 * size;
  const ay = 0.285 * size;
  const bx = 0.375 * size;
  const by = 0.715 * size;
  const cx = 0.705 * size;
  const cy = 0.5 * size;
  const d1 = (x - bx) * (ay - by) - (ax - bx) * (y - by);
  const d2 = (x - cx) * (by - cy) - (bx - cx) * (y - cy);
  const d3 = (x - ax) * (cy - ay) - (cx - ax) * (y - ay);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

function render(size) {
  const ss = 4;
  const big = size * ss;
  const data = Buffer.alloc(size * size * 4);
  const radius = 0.245 * big;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < ss; sy += 1) {
        for (let sx = 0; sx < ss; sx += 1) {
          const px = x * ss + sx + 0.5;
          const py = y * ss + sy + 0.5;
          if (!inRoundedRect(px, py, big, radius)) continue;

          const u = px / big;
          const v = py / big;
          let color = mix([26, 29, 40], [9, 10, 15], Math.min(1, v * 1.1));

          // glow merah lembut di kanan atas
          const dx = u - 0.86;
          const dy = v - 0.14;
          const glow = Math.max(0, 1 - Math.hypot(dx, dy) / 0.62) ** 2;
          color = mix(color, [120, 30, 46], glow * 0.55);

          // tepi dalam terang
          const edge = Math.min(px, py, big - px, big - py);
          if (edge < 0.012 * big) color = mix(color, [255, 255, 255], 0.1);

          if (inTriangle(px, py, big)) {
            const t = Math.min(1, Math.max(0, (v - 0.28) / 0.44));
            color = mix([255, 126, 138], [255, 45, 85], t);
          }

          r += color[0];
          g += color[1];
          b += color[2];
          a += 255;
        }
      }
      const samples = ss * ss;
      const index = (y * size + x) * 4;
      data[index] = Math.round(r / samples);
      data[index + 1] = Math.round(g / samples);
      data[index + 2] = Math.round(b / samples);
      data[index + 3] = Math.round(a / samples);
    }
  }
  return data;
}

mkdirSync(outDir, { recursive: true });
for (const size of [16, 32, 48, 128]) {
  const file = join(outDir, `icon${size}.png`);
  writeFileSync(file, encodePng(size, render(size)));
  console.log('icon', size, '->', file);
}
