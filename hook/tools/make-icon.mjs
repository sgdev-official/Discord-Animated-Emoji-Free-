// Generates assets/dfn.ico (PNG-compressed frames) for DFN.
// Usage: node tools/make-icon.mjs assets/dfn.ico
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { deflateSync } from 'node:zlib';

const outPath = resolve(process.argv[2] || 'assets/dfn.ico');
const SIZES = [16, 24, 32, 48, 64, 128, 256];
const MASTER = 1024;

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const mix = (a, b, t) => a + (b - a) * t;
const mixColor = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

const C_GOLD = [251, 191, 36];
const C_PINK = [244, 114, 182];
const C_VIOLET = [129, 140, 248];
const C_BG_A = [35, 39, 80];
const C_BG_B = [11, 13, 28];
const C_SPARK = [253, 230, 138];

function gradient(t) {
  t = clamp(t);
  if (t < 0.5) return mixColor(C_GOLD, C_PINK, t / 0.5);
  return mixColor(C_PINK, C_VIOLET, (t - 0.5) / 0.5);
}

function sdRoundBox(px, py, cx, cy, hx, hy, r) {
  const qx = Math.abs(px - cx) - (hx - r);
  const qy = Math.abs(py - cy) - (hy - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

const segs = [];
function addPolyline(points) {
  for (let i = 0; i < points.length - 1; i++) segs.push([points[i], points[i + 1]]);
}
function quadPoints(x0, y0, cx, cy, x1, y1, n = 24) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    pts.push([u * u * x0 + 2 * u * t * cx + t * t * x1, u * u * y0 + 2 * u * t * cy + t * t * y1]);
  }
  return pts;
}
function cubicPoints(x0, y0, c1x, c1y, c2x, c2y, x1, y1, n = 32) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    pts.push([
      u * u * u * x0 + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * x1,
      u * u * u * y0 + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * y1,
    ]);
  }
  return pts;
}
function distPolyline(px, py, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[i + 1];
    const dx = bx - ax;
    const dy = by - ay;
    const t = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy));
    const d = Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
    if (d < best) best = d;
  }
  return best;
}

// Coordinates are in a 0..1 unit square based on the 64x64 favicon.
const eyeL = quadPoints(22.5 / 64, 30 / 64, 23.6 / 64, 28.1 / 64, 26.6 / 64, 30 / 64, 20);
const eyeR = quadPoints(35.5 / 64, 30 / 64, 36.6 / 64, 28.1 / 64, 39.6 / 64, 30 / 64, 20);
const mouth = cubicPoints(
  22.2 / 64, 38.5 / 64,
  24.1 / 64, 42.3 / 64,
  26.9 / 64, 44.2 / 64,
  30.0 / 64, 44.2 / 64,
  36,
);
const mouth2 = cubicPoints(
  30.0 / 64, 44.2 / 64,
  33.1 / 64, 44.2 / 64,
  35.9 / 64, 42.3 / 64,
  37.8 / 64, 38.5 / 64,
  36,
);
// Each entry is one continuous stroke (the two eyes and the smile).
const strokePaths = [eyeL, eyeR, [...mouth, ...mouth2.slice(1)]];

const starCx = 50 / 64;
const starCy = 14.5 / 64;
const starR = 5.6 / 64;
const starPts = [];
for (let i = 0; i < 8; i++) {
  const a = -Math.PI / 2 + (i * Math.PI) / 4;
  const r = i % 2 === 0 ? starR : starR * 0.32;
  starPts.push([starCx + Math.cos(a) * r, starCy + Math.sin(a) * r]);
}
function insidePoly(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function distPolyEdge(px, py, poly) {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const t = clamp(((px - a[0]) * dx + (py - a[1]) * dy) / (dx * dx + dy * dy));
    best = Math.min(best, Math.hypot(px - (a[0] + dx * t), py - (a[1] + dy * t)));
  }
  return best;
}

function shade(x, y, px) {
  // Returns [r,g,b,a] 0..255, px = 1/MASTER in unit coords.
  const edge = 0.5 * px;

  // Background rounded square (rx 16/64).
  const dBox = sdRoundBox(x, y, 0.5, 0.5, 0.5, 0.5, 0.25);
  let a = clamp(0.5 - dBox / px);
  if (a <= 0) return [0, 0, 0, 0];

  const gd = Math.hypot(x - 0.75, y - 0.125) / 1.22;
  let rgb = mixColor(C_BG_A, C_BG_B, clamp(gd));

  // Subtle inner border.
  if (Math.abs(dBox + 0.0117) < 0.0085) {
    const t = clamp(1 - Math.abs(dBox + 0.0117) / 0.0085);
    rgb = mixColor(rgb, [255, 255, 255], 0.14 * t);
  }

  // Smiley ring.
  const cx = 31 / 64;
  const cy = 34 / 64;
  const rr = 19 / 64;
  const sw = 4.2 / 64;
  const dRing = Math.abs(Math.hypot(x - cx, y - cy) - rr) - sw / 2;
  const ringCov = clamp(0.5 - dRing / px);
  if (ringCov > 0) {
    const gcol = gradient((x + y) / 2);
    rgb = mixColor(rgb, gcol, ringCov);
  }

  // Smiley strokes (eyes + mouth) with round caps.
  let dStroke = Infinity;
  for (const path of strokePaths) dStroke = Math.min(dStroke, distPolyline(x, y, path));
  dStroke -= sw / 2;
  const sCov = clamp(0.5 - dStroke / px);
  if (sCov > 0) {
    const gcol = gradient((x + y) / 2);
    rgb = mixColor(rgb, gcol, sCov);
  }

  // Sparkle.
  const inStar = insidePoly(x, y, starPts);
  const dStar = inStar ? -distPolyEdge(x, y, starPts) : distPolyEdge(x, y, starPts);
  const starCov = clamp(0.5 - dStar / px);
  if (starCov > 0) rgb = mixColor(rgb, C_SPARK, starCov);

  return [rgb[0], rgb[1], rgb[2], a * 255];
}

// Render master RGBA (premultiplied not needed; downsample in float).
console.log('Rendering master icon…');
const master = new Float32Array(MASTER * MASTER * 4);
for (let y = 0; y < MASTER; y++) {
  const uy = (y + 0.5) / MASTER;
  for (let x = 0; x < MASTER; x++) {
    const c = shade((x + 0.5) / MASTER, uy, 1 / MASTER);
    const i = (y * MASTER + x) * 4;
    master[i] = c[0];
    master[i + 1] = c[1];
    master[i + 2] = c[2];
    master[i + 3] = c[3];
  }
}

function downsample(size) {
  const out = Buffer.alloc(size * size * 4);
  const w = MASTER / size;
  for (let y = 0; y < size; y++) {
    const y0 = Math.floor(y * w);
    const y1 = Math.floor((y + 1) * w);
    for (let x = 0; x < size; x++) {
      const x0 = Math.floor(x * w);
      const x1 = Math.floor((x + 1) * w);
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          const i = (yy * MASTER + xx) * 4;
          const al = master[i + 3] / 255;
          r += master[i] * al;
          g += master[i + 1] * al;
          b += master[i + 2] * al;
          a += al;
          n++;
        }
      }
      const i = (y * size + x) * 4;
      const alpha = a / n;
      if (alpha > 0.0001) {
        out[i] = Math.round(clamp(r / a / 255) * 255);
        out[i + 1] = Math.round(clamp(g / a / 255) * 255);
        out[i + 2] = Math.round(clamp(b / a / 255) * 255);
        out[i + 3] = Math.round(clamp(alpha) * 255);
      }
    }
  }
  return out;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function encodePng(rgba, size) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const frames = SIZES.map((size) => ({ size, png: encodePng(downsample(size), size) }));
const dir = Buffer.alloc(6 + 16 * frames.length);
dir.writeUInt16LE(0, 0);
dir.writeUInt16LE(1, 2);
dir.writeUInt16LE(frames.length, 4);
let offset = dir.length;
frames.forEach((f, i) => {
  const o = 6 + i * 16;
  dir[o] = f.size >= 256 ? 0 : f.size;
  dir[o + 1] = f.size >= 256 ? 0 : f.size;
  dir[o + 2] = 0;
  dir[o + 3] = 0;
  dir.writeUInt16LE(1, o + 4);
  dir.writeUInt16LE(32, o + 6);
  dir.writeUInt32LE(f.png.length, o + 8);
  dir.writeUInt32LE(offset, o + 12);
  offset += f.png.length;
});
const ico = Buffer.concat([dir, ...frames.map((f) => f.png)]);
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, ico);
console.log(`Wrote ${outPath} (${ico.length} bytes, ${frames.length} sizes)`);
