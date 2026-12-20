'use strict';
/* 生成一个多尺寸、带透明通道的 LivePilot 图标（纯 Node，无第三方依赖）。
   设计：紫蓝青渐变圆角方块 + 六边形能量环 + 播放三角 + AI 星芒 + 电路节点。 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const OUT = path.resolve(__dirname, '..', 'assets');
const ICO = path.join(OUT, 'livepilot.ico');
const PNG = path.join(OUT, 'livepilot-preview.png');
const SIZES = [16, 32, 48, 64, 128, 256];
const SS = 4; // 超采样倍率

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mix = (a, b, t) => a + (b - a) * t;

function crcTable() {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
}
const CRC = crcTable();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}
function png(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const off = y * (1 + width * 4);
    raw[off] = 0;
    rgba.copy(raw, off + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))
  ]);
}

function roundedRectSDF(x, y, cx, cy, half, r) {
  const qx = Math.abs(x - cx) - (half - r);
  const qy = Math.abs(y - cy) - (half - r);
  const ax = Math.max(qx, 0), ay = Math.max(qy, 0);
  return Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) - r;
}
function inTriangle(px, py, ax, ay, bx, by, cx, cy) {
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
  const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
  const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
}
function blend(px, color, alpha) {
  const a = clamp(alpha, 0, 1);
  px[0] = mix(px[0], color[0], a);
  px[1] = mix(px[1], color[1], a);
  px[2] = mix(px[2], color[2], a);
  px[3] = clamp(px[3] + a * (1 - px[3]), 0, 1);
}

function render(size) {
  const N = size * SS;
  const acc = new Float32Array(N * N * 4);
  const s = size / 256;
  const cx = size / 2, cy = size / 2;
  const pad = 10 * s, half = size / 2 - pad, r = 56 * s;
  const apothem = 78 * s * Math.cos(Math.PI / 6);
  const nodes = [[0.5, 0.10], [0.5, 0.90], [0.12, 0.5], [0.88, 0.5]];

  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const x = (i + 0.5) / SS, y = (j + 0.5) / SS;
      const idx = (j * N + i) * 4;
      const d = roundedRectSDF(x, y, cx, cy, half, r);
      if (d > 0) continue;
      const t = clamp((x * 0.42 + y * 0.58) / size, 0, 1);
      let col, c2, tt;
      if (t < 0.52) { col = [109, 94, 247]; c2 = [99, 80, 240]; tt = t / 0.52; }
      else { col = [99, 80, 240]; c2 = [14, 165, 233]; tt = (t - 0.52) / 0.48; }
      const px = [mix(col[0], c2[0], tt), mix(col[1], c2[1], tt), mix(col[2], c2[2], tt), 1];

      // 内发光
      const dist = Math.hypot(x - cx, y - cy) / size;
      blend(px, [255, 255, 255], Math.max(0, 1 - dist * 1.9) * 0.16);
      // 边框高光
      if (d > -2.4 * s) blend(px, [255, 255, 255], 0.42);

      // 六边形能量环
      const theta = Math.atan2(y - cy, x - cx);
      let phi = ((theta + Math.PI / 2) % (Math.PI / 3) + Math.PI / 3) % (Math.PI / 3) - Math.PI / 6;
      const bound = apothem / Math.cos(phi);
      const dr = Math.abs(Math.hypot(x - cx, y - cy) - bound);
      if (dr < 1.7 * s) blend(px, [255, 255, 255], 0.62);

      // 播放三角
      if (inTriangle(x, y, cx - 22 * s, cy - 34 * s, cx - 22 * s, cy + 34 * s, cx + 34 * s, cy)) {
        blend(px, [255, 255, 255], 0.96);
      }
      // AI 星芒
      const sx = cx + 74 * s, sy = cy - 70 * s, dx = Math.abs(x - sx), dy = Math.abs(y - sy);
      if ((dx <= 6 * s && dy <= 22 * s) || (dx <= 22 * s && dy <= 6 * s)) blend(px, [255, 255, 255], 0.95);
      // 电路节点
      for (const n of nodes) {
        const nx = n[0] * size, ny = n[1] * size;
        if (Math.hypot(x - nx, y - ny) <= 4.2 * s) { blend(px, [103, 232, 249], 1); break; }
      }
      acc[idx] = px[0]; acc[idx + 1] = px[1]; acc[idx + 2] = px[2]; acc[idx + 3] = px[3];
    }
  }

  // 下采样到目标尺寸
  const out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r0 = 0, g0 = 0, b0 = 0, a0 = 0;
      for (let dy = 0; dy < SS; dy++) {
        for (let dx = 0; dx < SS; dx++) {
          const idx = ((y * SS + dy) * N + x * SS + dx) * 4;
          const a = acc[idx + 3];
          r0 += acc[idx] * a; g0 += acc[idx + 1] * a; b0 += acc[idx + 2] * a; a0 += a;
        }
      }
      const o = (y * size + x) * 4;
      if (a0 > 0) { out[o] = r0 / a0; out[o + 1] = g0 / a0; out[o + 2] = b0 / a0; }
      out[o + 3] = a0 / (SS * SS) * 255;
    }
  }
  return { png: png(size, size, out), bytes: out };
}

function u16(v) { const b = Buffer.alloc(2); b.writeUInt16LE(v, 0); return b; }
function u32(v) { const b = Buffer.alloc(4); b.writeUInt32LE(v, 0); return b; }

if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });
const images = SIZES.map(render);
const header = Buffer.concat([u16(0), u16(1), u16(SIZES.length)]);
let offset = 22 + 16 * SIZES.length;
const dirs = [], datas = [];
for (let i = 0; i < SIZES.length; i++) {
  const sz = SIZES[i], buf = images[i].png;
  dirs.push(Buffer.concat([u16(sz === 256 ? 0 : sz), u16(sz === 256 ? 0 : sz), u16(0), u16(1), u16(32), u32(buf.length), u32(offset)]));
  datas.push(buf); offset += buf.length;
}
fs.writeFileSync(ICO, Buffer.concat([header, ...dirs, ...datas]));
fs.writeFileSync(PNG, images[images.length - 1].png);
console.log('ICO:', ICO, fs.statSync(ICO).size, 'bytes; sizes:', SIZES.join(','));
console.log('Preview:', PNG);
