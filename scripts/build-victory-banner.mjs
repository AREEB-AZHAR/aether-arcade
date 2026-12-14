import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/**
 * Handcrafted 16-bit / 32-bit Pixel-Art Victory Crest Compiler for Aether Arcade.
 * Zero external dependencies — deterministic pure-Node RGBA painter + zlib PNG encoder.
 *
 * Generates:
 *  - public/assets/victory-conquered.png (320x112 transparent RGBA crest & banner)
 */

const W = 320;
const H = 112;
const CX = 160;

// 4x4 Ordered Bayer Matrix
const BAYER4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
].map((row) => row.map((v) => (v + 0.5) / 16));

const hexCache = new Map();
function hexToRgb(hex) {
  let rgb = hexCache.get(hex);
  if (!rgb) {
    const clean = hex.charAt(0) === '#' ? hex.slice(1) : hex;
    const n = parseInt(clean, 16);
    rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    hexCache.set(hex, rgb);
  }
  return rgb;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function bayerAt(x, y) {
  return BAYER4[((y % 4) + 4) % 4][((x % 4) + 4) % 4];
}

function ditherRamp(x, y, t, ramp) {
  const ct = clamp(t, 0, 0.9999);
  const scaled = ct * (ramp.length - 1);
  const idx = Math.floor(scaled);
  const frac = scaled - idx;
  if (idx >= ramp.length - 1) return ramp[ramp.length - 1];
  return frac > bayerAt(x, y) ? ramp[idx + 1] : ramp[idx];
}

// ============================================================================
// PIXEL CANVAS ENGINE
// ============================================================================
class PixelCanvas {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.data = new Uint8ClampedArray(w * h * 4);
  }

  px(x, y, hex, alpha = 255) {
    if (alpha <= 0) return;
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= this.w || iy >= this.h) return;
    const [r, g, b] = hexToRgb(hex);
    const a = clamp(Math.round(alpha), 0, 255);
    const idx = (iy * this.w + ix) * 4;
    if (a >= 255 || this.data[idx + 3] === 0) {
      this.data[idx] = r;
      this.data[idx + 1] = g;
      this.data[idx + 2] = b;
      this.data[idx + 3] = a;
    } else {
      const sa = a / 255;
      const da = this.data[idx + 3] / 255;
      const outA = sa + da * (1 - sa);
      if (outA <= 0) return;
      this.data[idx] = Math.round((r * sa + this.data[idx] * da * (1 - sa)) / outA);
      this.data[idx + 1] = Math.round((g * sa + this.data[idx + 1] * da * (1 - sa)) / outA);
      this.data[idx + 2] = Math.round((b * sa + this.data[idx + 2] * da * (1 - sa)) / outA);
      this.data[idx + 3] = Math.round(outA * 255);
    }
  }

  getAlpha(x, y) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= this.w || iy >= this.h) return 0;
    return this.data[(iy * this.w + ix) * 4 + 3];
  }

  rect(x, y, w, h, hex, alpha = 255) {
    const x0 = Math.round(x);
    const y0 = Math.round(y);
    for (let dy = 0; dy < Math.round(h); dy++) {
      for (let dx = 0; dx < Math.round(w); dx++) {
        this.px(x0 + dx, y0 + dy, hex, alpha);
      }
    }
  }

  ellipse(cx, cy, rx, ry, hex, alpha = 255) {
    if (rx <= 0 || ry <= 0) return;
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const nx = (x - cx) / rx;
        const ny = (y - cy) / ry;
        if (nx * nx + ny * ny <= 1.0) this.px(x, y, hex, alpha);
      }
    }
  }

  circle(cx, cy, r, hex, alpha = 255) {
    this.ellipse(cx, cy, r, r, hex, alpha);
  }

  line(x0, y0, x1, y1, hex, thickness = 1, alpha = 255) {
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2.5));
    const half = Math.floor((thickness - 1) / 2);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = Math.round(x0 + (x1 - x0) * t);
      const y = Math.round(y0 + (y1 - y0) * t);
      for (let oy = 0; oy < thickness; oy++) {
        for (let ox = 0; ox < thickness; ox++) {
          this.px(x + ox - half, y + oy - half, hex, alpha);
        }
      }
    }
  }

  poly(points, hex, alpha = 255) {
    if (points.length < 3) return;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [, py] of points) {
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
      const sy = y + 0.5;
      const nodes = [];
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [x1, y1] = points[i];
        const [x2, y2] = points[j];
        if ((y1 < sy && y2 >= sy) || (y2 < sy && y1 >= sy)) {
          nodes.push(x1 + ((sy - y1) / (y2 - y1)) * (x2 - x1));
        }
      }
      nodes.sort((a, b) => a - b);
      for (let k = 0; k < nodes.length - 1; k += 2) {
        const x0 = Math.ceil(nodes[k] - 0.5);
        const x1 = Math.floor(nodes[k + 1] - 0.5);
        for (let x = x0; x <= x1; x++) this.px(x, y, hex, alpha);
      }
    }
  }

  ditherGlow(cx, cy, rx, ry, hex, maxAlpha = 140) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const d = Math.hypot((x - cx) / rx, (y - cy) / ry);
        if (d >= 1) continue;
        const s = (1 - d) * (1 - d);
        if (s > bayerAt(x, y) * 0.92) {
          this.px(x, y, hex, Math.round(maxAlpha * clamp(s * 1.1, 0.25, 1)));
        }
      }
    }
  }

  sparkle(cx, cy, arm, coreHex, armHex) {
    this.px(cx, cy, coreHex);
    for (let d = 1; d <= arm; d++) {
      const col = d === 1 ? coreHex : armHex;
      const a = d === arm && arm >= 3 ? 190 : 255;
      this.px(cx + d, cy, col, a);
      this.px(cx - d, cy, col, a);
      this.px(cx, cy + d, col, a);
      this.px(cx, cy - d, col, a);
    }
  }

  applyOutline(outlineHex = '#090b12', threshold = 180) {
    const copy = new Uint8ClampedArray(this.data);
    const [r, g, b] = hexToRgb(outlineHex);
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const idx = (y * this.w + x) * 4;
        if (copy[idx + 3] > 28) continue;
        let touches = false;
        for (const [dx, dy] of dirs) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= this.w || ny >= this.h) continue;
          if (copy[(ny * this.w + nx) * 4 + 3] >= threshold) {
            touches = true;
            break;
          }
        }
        if (touches) {
          this.data[idx] = r;
          this.data[idx + 1] = g;
          this.data[idx + 2] = b;
          this.data[idx + 3] = 255;
        }
      }
    }
  }
}

// ============================================================================
// PURE-NODE PNG ENCODER (Zero Dependencies)
// ============================================================================
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const tag = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([tag, data])), 0);
  return Buffer.concat([len, tag, data, crc]);
}

function encodePng(width, height, rgba) {
  const rows = [];
  const stride = width * 4;
  for (let y = 0; y < height; y++) {
    rows.push(Buffer.from([0]), Buffer.from(rgba.subarray(y * stride, (y + 1) * stride)));
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(Buffer.concat(rows), { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ============================================================================
// HAND-DESIGNED PIXEL-ART TYPOGRAPHY
// ============================================================================

/**
 * Heroic 18x22 Serif-Beveled Arcade Block Glyphs for "CONQUERED".
 * Every glyph is hand-sculpted pixel-by-pixel for 100% legibility and classic 16-bit presence.
 */
const BIG_GLYPHS = {
  C: [
    '.....##########...',
    '...##############.',
    '..################',
    '.######......#####',
    '#####.........####',
    '#####..........###',
    '#####.............',
    '#####.............',
    '#####.............',
    '#####.............',
    '#####.............',
    '#####.............',
    '#####.............',
    '#####.............',
    '#####.............',
    '#####..........###',
    '#####.........####',
    '.######......#####',
    '..################',
    '...##############.',
    '.....##########...',
  ],
  O: [
    '....##########....',
    '..##############..',
    '.################.',
    '######......######',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '######......######',
    '.################.',
    '..##############..',
    '....##########....',
  ],
  N: [
    '######.......#####',
    '#######......#####',
    '########.....#####',
    '#########....#####',
    '#####.####...#####',
    '#####..####..#####',
    '#####...####.#####',
    '#####....#########',
    '#####.....########',
    '#####......#######',
    '#####.......######',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
  ],
  Q: [
    '....##########....',
    '..##############..',
    '.################.',
    '######......######',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####...####.#####',
    '#####...##########',
    '#####....#########',
    '#####.....########',
    '#####......#######',
    '######......######',
    '.#################',
    '..################',
    '....#########..###',
    '...............###',
  ],
  U: [
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '######......######',
    '.################.',
    '..##############..',
    '....##########....',
  ],
  E: [
    '#################.',
    '#################.',
    '#################.',
    '#####.............',
    '#####.............',
    '#####.............',
    '#####.............',
    '#####.............',
    '#####.............',
    '##############....',
    '##############....',
    '##############....',
    '#####.............',
    '#####.............',
    '#####.............',
    '#####.............',
    '#####.............',
    '#####.............',
    '#################.',
    '#################.',
    '#################.',
  ],
  R: [
    '##############....',
    '################..',
    '#################.',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####.......######',
    '#################.',
    '################..',
    '##############....',
    '#####...#####.....',
    '#####....#####....',
    '#####.....#####...',
    '#####......#####..',
    '#####.......#####.',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
  ],
  D: [
    '#############.....',
    '###############...',
    '################..',
    '#####.......#####.',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####........#####',
    '#####.......#####.',
    '################..',
    '###############...',
    '#############.....',
  ],
};

/**
 * Crisp 7x8 Native Pixel Sub-Label Font for "REALM VICTORY".
 */
const SMALL_GLYPHS = {
  R: [
    '######.',
    '##...##',
    '##...##',
    '######.',
    '##..##.',
    '##...##',
    '##...##',
  ],
  E: [
    '#######',
    '##.....',
    '##.....',
    '#####..',
    '##.....',
    '##.....',
    '#######',
  ],
  A: [
    '..###..',
    '.##.##.',
    '##...##',
    '#######',
    '##...##',
    '##...##',
    '##...##',
  ],
  L: [
    '##.....',
    '##.....',
    '##.....',
    '##.....',
    '##.....',
    '##.....',
    '#######',
  ],
  M: [
    '##...##',
    '###.###',
    '#######',
    '##.#.##',
    '##...##',
    '##...##',
    '##...##',
  ],
  V: [
    '##...##',
    '##...##',
    '.##.##.',
    '.##.##.',
    '..###..',
    '..###..',
    '...#...',
  ],
  I: [
    '####',
    '.##.',
    '.##.',
    '.##.',
    '.##.',
    '.##.',
    '####',
  ],
  C: [
    '.#####.',
    '##...##',
    '##.....',
    '##.....',
    '##.....',
    '##...##',
    '.#####.',
  ],
  T: [
    '######',
    '..##..',
    '..##..',
    '..##..',
    '..##..',
    '..##..',
    '..##..',
  ],
  O: [
    '.#####.',
    '##...##',
    '##...##',
    '##...##',
    '##...##',
    '##...##',
    '.#####.',
  ],
  Y: [
    '##...##',
    '##...##',
    '.##.##.',
    '..###..',
    '..###..',
    '..###..',
    '..###..',
  ],
};

function drawGildedHeadline(c, word, centerX, topY, tracking = 4) {
  const widths = [...word].map((ch) => BIG_GLYPHS[ch][0].length);
  const totalW = widths.reduce((a, b) => a + b, 0) + (word.length - 1) * tracking;
  let curX = Math.round(centerX - totalW / 2);
  const glyphH = Math.max(...[...word].map((ch) => BIG_GLYPHS[ch].length));

  // Build unified word mask so shadows & bevels align seamlessly
  const mask = new Uint8Array(W * H);
  const starts = [];
  for (let i = 0; i < word.length; i++) {
    const rows = BIG_GLYPHS[word[i]];
    starts.push(curX);
    for (let y = 0; y < rows.length; y++) {
      for (let x = 0; x < rows[y].length; x++) {
        if (rows[y][x] === '#') {
          const px = curX + x;
          const py = topY + y;
          if (px >= 0 && py >= 0 && px < W && py < H) mask[py * W + px] = 1;
        }
      }
    }
    curX += widths[i] + tracking;
  }

  const isOn = (x, y) => x >= 0 && y >= 0 && x < W && y < H && mask[y * W + x] === 1;

  // 1. Chunky 3D extruded dark drop shadow + 1px dark crisp halo around letters
  for (let y = topY - 2; y <= topY + glyphH + 4; y++) {
    for (let x = 0; x < W; x++) {
      if (isOn(x, y)) continue;
      // Extruded drop-shadow (offset +1..+2 right, +2..+3 down)
      const inShadow = isOn(x - 1, y - 2) || isOn(x - 2, y - 3) || isOn(x - 1, y - 3) || isOn(x, y - 2);
      const inOutline =
        isOn(x - 1, y) ||
        isOn(x + 1, y) ||
        isOn(x, y - 1) ||
        isOn(x, y + 1) ||
        isOn(x - 1, y - 1) ||
        isOn(x + 1, y - 1) ||
        isOn(x - 1, y + 1) ||
        isOn(x + 1, y + 1);
      if (inShadow || inOutline) {
        c.px(x, y, '#090b12');
      }
    }
  }

  // 2. Embossed 24K Gilded Gold-to-Ivory Metallic Beveled Fill
  for (let y = topY; y < topY + glyphH; y++) {
    const ry = y - topY;
    for (let x = 0; x < W; x++) {
      if (!isOn(x, y)) continue;

      const topOpen = !isOn(x, y - 1);
      const leftOpen = !isOn(x - 1, y);
      const botOpen = !isOn(x, y + 1);
      const rightOpen = !isOn(x + 1, y);

      // Rich gold-to-ivory vertical reflection ramp with arcade horizon glint
      let col;
      if (ry <= 2) col = '#fffbeb';
      else if (ry <= 5) col = ditherRamp(x, y, (ry - 2) / 4, ['#fef9c3', '#fde047']);
      else if (ry <= 8) col = ditherRamp(x, y, (ry - 5) / 4, ['#fde047', '#fbbf24']);
      else if (ry === 9) col = '#fef9c3'; // Crisp horizontal metallic reflection ridge
      else if (ry === 10) col = '#f59e0b';
      else if (ry <= 14) col = ditherRamp(x, y, (ry - 10) / 5, ['#f59e0b', '#d97706']);
      else if (ry <= 18) col = ditherRamp(x, y, (ry - 14) / 5, ['#d97706', '#9a4308']);
      else col = '#b45309'; // Warm golden lower bounce highlight

      // Diagonal gleaming light sweep across lettering
      const sweep = (x + y * 2) % 44;
      if ((sweep === 10 || sweep === 11) && ry >= 3 && ry <= 14) {
        col = ry <= 9 ? '#ffffff' : '#fde047';
      }

      // 1px embossed chamfer bevels
      if (topOpen) col = '#ffffff';
      else if (leftOpen && ry < 14) col = '#fef9c3';
      else if (botOpen) col = '#78350f';
      else if (rightOpen && ry > 4) col = '#853c0b';

      c.px(x, y, col);
    }
  }

  // Crisp 2-pixel specular corner glints on select letter crowns
  for (let i = 0; i < starts.length; i += 2) {
    const sx = starts[i] + 2;
    if (isOn(sx, topY + 1)) {
      c.px(sx, topY, '#ffffff');
      c.px(sx + 1, topY, '#ffffff');
    }
  }
}

function drawSubLabel(c, text, centerX, topY, tracking = 3) {
  let totalW = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === ' ') totalW += 6;
    else totalW += SMALL_GLYPHS[ch][0].length;
    if (i < text.length - 1) totalW += tracking;
  }

  let curX = Math.round(centerX - totalW / 2);
  const subRamp = ['#f0f9ff', '#e0f2fe', '#bae6fd', '#7dd3fc', '#38bdf8', '#38bdf8', '#0ea5e9'];

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === ' ') {
      curX += 6 + tracking;
      continue;
    }
    const rows = SMALL_GLYPHS[ch];
    for (let y = 0; y < rows.length; y++) {
      for (let x = 0; x < rows[y].length; x++) {
        if (rows[y][x] === '#') {
          c.px(curX + x, topY + y + 1, '#090b12');
          c.px(curX + x + 1, topY + y + 1, '#090b12');
        }
      }
    }
    for (let y = 0; y < rows.length; y++) {
      for (let x = 0; x < rows[y].length; x++) {
        if (rows[y][x] === '#') {
          c.px(curX + x, topY + y, subRamp[y] || '#7dd3fc');
        }
      }
    }
    curX += rows[0].length + tracking;
  }

  // Flanking golden pixel diamonds on left & right of sub-label
  const leftD = Math.round(centerX - totalW / 2) - 10;
  const rightD = Math.round(centerX + totalW / 2) + 9;
  for (const dx of [leftD, rightD]) {
    const dy = topY + 3;
    c.poly(
      [
        [dx, dy - 3],
        [dx + 3, dy],
        [dx, dy + 3],
        [dx - 3, dy],
      ],
      '#d97706'
    );
    c.poly(
      [
        [dx, dy - 2],
        [dx + 2, dy],
        [dx, dy + 2],
        [dx - 2, dy],
      ],
      '#fde047'
    );
    c.px(dx, dy - 1, '#ffffff');
  }
}

// ============================================================================
// HERALDIC CREST PAINTERS (Swords, Shield, Crown, Laurels, Scrolled Ribbon)
// ============================================================================

/** Draw one side of the symmetrical crossed enchanted swords (dir = -1 left-up, +1 right-up) */
function drawEnchantedSword(c, dir) {
  // Dramatic crossed greatswords: gleaming blade tips frame the crown shoulders;
  // ornate gilded crossguards & ruby pommels emerge cleanly below the sub-bar!
  const tipX = CX + dir * 74;
  const tipY = 7;
  const guardX = CX - dir * 56;
  const guardY = 85;
  const pommelX = CX - dir * 70;
  const pommelY = 95;

  const dx = guardX - tipX;
  const dy = guardY - tipY;
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;
  // Perpendicular vector pointing "upper" edge of blade
  const nx = -uy * dir;
  const ny = ux * dir;

  // Rasterize gleaming beveled double-edged steel blade
  for (let s = 0; s <= len; s += 0.45) {
    const bx = tipX + ux * s;
    const by = tipY + uy * s;
    const halfW = s < 13 ? 0.6 + (s / 13) * 3.4 : 4.0;
    for (let w = -Math.ceil(halfW); w <= Math.ceil(halfW); w += 0.5) {
      if (Math.abs(w) > halfW) continue;
      let col;
      if (Math.abs(w) < 0.75 && s > 11 && s < len - 6) col = '#38bdf8'; // Enchanted cyan fuller!
      else if (w < -halfW * 0.42) col = '#ffffff';
      else if (w < 0) col = '#cbd5e1';
      else if (w < halfW * 0.55) col = '#64748b';
      else col = '#334155';
      c.px(bx + nx * w, by + ny * w, col);
    }
  }
  c.px(tipX, tipY, '#ffffff');
  c.px(tipX + ux * 2, tipY + uy * 2, '#e0f2fe');

  // Ornate gilded crossguard
  const gx0 = guardX - nx * 11;
  const gy0 = guardY - ny * 11;
  const gx1 = guardX + nx * 11;
  const gy1 = guardY + ny * 11;
  c.line(gx0, gy0, gx1, gy1, '#78350f', 4);
  c.line(gx0, gy0, gx1, gy1, '#f59e0b', 2);
  c.line(gx0, gy0, guardX, guardY, '#fef08a', 1);
  // Crossguard gem center
  c.circle(guardX, guardY, 2.4, '#38bdf8');
  c.px(guardX, guardY - 1, '#ffffff');

  // Leather-wrapped grip & ruby gilded pommel
  c.line(guardX, guardY, pommelX, pommelY, '#451a03', 4);
  c.line(guardX, guardY, pommelX, pommelY, '#92400e', 2);
  c.circle(pommelX, pommelY, 4.0, '#92400e');
  c.circle(pommelX, pommelY, 2.9, '#fbbf24');
  c.circle(pommelX, pommelY, 1.6, '#e11d48');
  c.px(pommelX - 0.5, pommelY - 0.5, '#fef9c3');
}

/** Draw symmetrical open-topped emerald & gilded-gold pixel laurel wreath framing both sides */
function drawLaurelWreath(c) {
  for (const dir of [-1, 1]) {
    // Open Olympian victory laurel arc: curves gracefully from lower shield out around banner
    // and terminates cleanly at CX +/- 40 (y = 14) so the Royal Crown shines unobstructed!
    const steps = 22;
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const ang = -Math.PI * 0.42 + t * Math.PI * 0.80;
      const rx = 104;
      const ry = 43;
      const px = CX + dir * (16 + Math.cos(ang) * rx);
      const py = 54 + Math.sin(ang) * ry;
      pts.push([px, py, ang]);
    }

    // Golden stem arc
    for (let i = 0; i < pts.length - 1; i++) {
      c.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], '#78350f', 3);
      c.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], '#d97706', 1);
    }

    // Individual sculpted pixel emerald & gold laurel leaves along stem (incl. graceful terminal leaf tip at i = 0!)
    for (let i = 0; i <= steps - 1; i += 2) {
      const [sx, sy, ang] = pts[i];
      const tx = -Math.sin(ang) * dir;
      const ty = Math.cos(ang);

      // Terminal spear leaf capping the top end of the branch (i === 0) — perfectly mirrored left & right!
      const leafSides = i === 0 ? [0, dir] : [-1, 1];
      for (const side of leafSides) {
        const leafAng = Math.atan2(ty, tx) + (i === 0 && side === 0 ? Math.PI : side * 0.62);
        const leafLen = i <= 2 || i >= steps - 3 ? 8.5 : 11.5;
        const leafW = 3.2;
        const cosA = Math.cos(leafAng);
        const sinA = Math.sin(leafAng);
        const isGoldAccent = (i === 0 && side === 0) || (i % 6 === 2 && side === -dir);

        for (let l = 1; l <= leafLen; l += 0.5) {
          const lf = l / leafLen;
          const half = Math.sin(lf * Math.PI) * leafW;
          for (let w = -Math.ceil(half); w <= Math.ceil(half); w += 0.5) {
            if (Math.abs(w) > half) continue;
            const lx = sx + cosA * l - sinA * w;
            const ly = sy + sinA * l + cosA * w;
            const litSide = w * dir < 0;
            let col;
            if (isGoldAccent) {
              col = w * dir < -0.4 ? '#fef08a' : w * dir < 0.7 ? '#f59e0b' : '#92400e';
            } else {
              if (Math.abs(w) < 0.45 && lf < 0.75) col = '#064e3b'; // Crisp central leaf vein
              else if (litSide) col = lf > 0.55 ? '#6ee7b7' : '#10b981';
              else col = lf > 0.6 ? '#059669' : '#065f46';
            }
            c.px(lx, ly, col);
          }
        }
      }

      // Tiny bright gold laurel berry tucked near stem
      if (i % 4 === 3 && i > 1 && i < steps - 2) {
        c.circle(sx + dir * 2, sy - 2, 1.8, '#d97706');
        c.px(sx + dir * 2, sy - 3, '#fef08a');
      }
    }
  }
}

/** Draw central ornate golden arcane shield escutcheon + royal crown + radiant cyan diamond star */
function drawShieldAndCrown(c) {
  // 1. Ornate Heraldic Shield Body (y = 18..105, width tapering smoothly to bottom point!)
  for (let y = 18; y <= 105; y++) {
    let halfW;
    if (y < 24) {
      // Gentle arched shield crown top
      halfW = Math.round(38 + (y - 18) * 1.4);
    } else if (y <= 68) {
      halfW = 46;
    } else {
      // Graceful Gothic pointed escutcheon taper down to finial tip
      const f = (y - 68) / 37;
      halfW = Math.max(0, Math.round(46 * Math.pow(1 - f, 0.78)));
    }

    for (let dx = -halfW; dx <= halfW; dx++) {
      const x = CX + dx;
      const edgeDist = halfW - Math.abs(dx);
      const isTopBorder = y < 22;
      const isOuterGold = edgeDist < 4 || isTopBorder || y > 100;
      const isInnerBead = edgeDist === 4 || y === 22;

      if (isOuterGold) {
        // Beveled 24K gold shield rim
        let col = '#d97706';
        if (dx < 0 && edgeDist < 2) col = '#fef08a';
        else if (edgeDist === 0) col = '#78350f';
        else if (dx < 0) col = '#fbbf24';
        else if (edgeDist < 2) col = '#92400e';
        else col = '#b45309';
        if (y === 18 || y === 19) col = '#fef9c3';
        c.px(x, y, col);
      } else if (isInnerBead) {
        c.px(x, y, '#090b12');
      } else {
        // Deep royal sapphire-indigo enameled shield field with subtle golden compass filigree
        const distC = Math.hypot(dx, y - 56);
        const angle = Math.atan2(y - 56, dx);
        const ray = Math.abs(Math.sin(angle * 4)) < 0.08 && distC < 38;
        let col = ditherRamp(x, y, clamp(distC / 48, 0, 1), ['#1e3266', '#16244d', '#0f1836', '#0a1026']);
        if (ray) col = '#334e8c';
        // Lower shield golden chevron inlay peeking cleanly below sub-bar!
        if (y > 88 && Math.abs(Math.abs(dx) - (100 - y) * 1.1) < 1.5) col = '#fbbf24';
        c.px(x, y, col);
      }
    }
  }
  // Golden shield bottom finial point
  c.poly(
    [
      [CX - 5, 98],
      [CX + 5, 98],
      [CX, 107],
    ],
    '#d97706'
  );
  c.line(CX - 4, 99, CX, 106, '#fef08a', 1);

  // 2. Sculpted Royal Arcane Crown perched atop the shield (y = 6..26)
  // Crown base golden circlet band (y = 19..26)
  for (let y = 19; y <= 26; y++) {
    const hw = y < 22 ? 27 : 29;
    for (let dx = -hw; dx <= hw; dx++) {
      let col = y === 19 ? '#fef9c3' : y <= 21 ? '#fbbf24' : y <= 24 ? '#d97706' : '#78350f';
      if (dx < -hw + 3 && y > 19 && y < 26) col = '#fde047';
      if (dx > hw - 3 && y > 19) col = '#92400e';
      c.px(CX + dx, y, col);
    }
  }
  // Dark crimson velvet crown cushion behind tines
  c.poly(
    [
      [CX - 25, 19],
      [CX - 21, 13],
      [CX + 21, 13],
      [CX + 25, 19],
    ],
    '#881337'
  );
  c.rect(CX - 18, 14, 36, 3, '#be123c');

  // 5 Sculpted Golden Crown Tines (Left outer, Left inner, Center heroic spire, Right inner, Right outer)
  const tines = [
    [CX - 27, 19, CX - 30, 10, CX - 19, 19],
    [CX - 18, 19, CX - 14, 8, CX - 8, 19],
    [CX - 9, 19, CX, 5, CX + 9, 19],
    [CX + 8, 19, CX + 14, 8, CX + 18, 19],
    [CX + 19, 19, CX + 30, 10, CX + 27, 19],
  ];
  for (const [x0, y0, tx, ty, x1, y1] of tines) {
    c.poly(
      [
        [x0, y0],
        [tx, ty],
        [x1, y1],
      ],
      '#d97706'
    );
    // Left lit facet on every tine
    c.poly(
      [
        [x0, y0],
        [tx, ty],
        [Math.round((x0 + x1) * 0.5), y0],
      ],
      '#fbbf24'
    );
    c.line(x0, y0, tx, ty, '#fef9c3', 1);
    // Golden pearl finial atop each tine
    c.circle(tx, ty, 1.8, '#fde047');
    c.px(tx - 0.5, ty - 0.5, '#ffffff');
  }

  // Crown band jewel studs (crimson + emerald accents)
  for (const [jx, col, hi] of [
    [CX - 20, '#10b981', '#a7f3d0'],
    [CX - 10, '#e11d48', '#fda4af'],
    [CX + 10, '#e11d48', '#fda4af'],
    [CX + 20, '#10b981', '#a7f3d0'],
  ]) {
    c.rect(jx - 2, 21, 4, 3, '#090b12');
    c.rect(jx - 1, 21, 2, 2, col);
    c.px(jx - 1, 21, hi);
  }

  // 3. Radiant Celestial Diamond Star Gem at Crown Center (CX, 16)
  c.poly(
    [
      [CX, 9],
      [CX + 6, 16],
      [CX, 23],
      [CX - 6, 16],
    ],
    '#090b12'
  );
  c.poly(
    [
      [CX, 10],
      [CX + 5, 16],
      [CX, 22],
      [CX - 5, 16],
    ],
    '#0284c7'
  );
  c.poly(
    [
      [CX, 10],
      [CX, 22],
      [CX - 5, 16],
    ],
    '#38bdf8'
  );
  c.poly(
    [
      [CX, 12],
      [CX + 3, 16],
      [CX, 20],
      [CX - 3, 16],
    ],
    '#bae6fd'
  );
  c.rect(CX - 1, 14, 2, 3, '#ffffff');
  c.px(CX, 11, '#ffffff');
}

/** Draw Foreground Sculpted Royal Crimson/Navy & Gold Scrolled Ribbon Banner */
function drawScrolledRibbon(c) {
  // 1. Scrolled Royal Crimson Swallowtail Ribbon Ends (Left & Right, y = 41..83)
  for (const dir of [-1, 1]) {
    // Draw folded back-ribbon swallowtail banner
    for (let y = 42; y <= 82; y++) {
      const outerX = CX + dir * 150;
      const innerX = CX + dir * 116;
      const notchDepth = 15 - Math.abs(y - 62) * 0.72;
      const startX = Math.min(outerX, innerX);
      const endX = Math.max(outerX, innerX);

      for (let x = startX; x <= endX; x++) {
        // Swallowtail V-cutout on outer edge
        const distFromOuter = Math.abs(x - outerX);
        if (distFromOuter < notchDepth) continue;

        const topDist = y - 42;
        const botDist = 82 - y;
        const isGoldTrim = topDist <= 2 || botDist <= 2;
        const isGoldInset = topDist === 4 || botDist === 4;
        const foldShade = Math.abs(x - innerX) < 12;

        let col;
        if (isGoldTrim) {
          col = topDist === 0 ? '#fef08a' : topDist <= 2 ? '#f59e0b' : botDist === 0 ? '#78350f' : '#b45309';
          if (foldShade) col = '#92400e';
        } else if (isGoldInset) {
          col = foldShade ? '#78350f' : '#d97706';
        } else {
          // Royal crimson velvet with rich 3D fold shading near scroll tuck
          const vGrad = Math.abs(y - 60) / 20;
          if (foldShade) col = '#4c0519';
          else if (vGrad < 0.35) col = '#be123c';
          else if (vGrad < 0.7) col = '#9f1239';
          else col = '#6b0f26';
        }
        c.px(x, y, col);
      }
    }

    // 3D Dark Folded Underside Triangle connecting main front plaque to recessed tail
    const fx0 = CX + dir * 124;
    const fx1 = CX + dir * 112;
    c.poly(
      [
        [fx0, 74],
        [fx1, 74],
        [fx1, 83],
      ],
      '#2e0713'
    );
    c.line(fx0, 74, fx1, 83, '#090b12', 1);
  }

  // 2. Main Sculpted Gilded-Gold & Royal Velvet/Midnight Center Banner Plaque (x = 34..286, y = 30..75)
  const x0 = 34;
  const x1 = 286;
  const y0 = 30;
  const y1 = 75;

  for (let y = y0; y <= y1; y++) {
    // Subtle heroic curved crown arch (+2px higher at center, sleek notched corners)
    const cxFrac = Math.abs(y - (y0 + y1) / 2) / ((y1 - y0) / 2);
    const cornerCut = cxFrac > 0.86 ? 2 : 0;

    for (let x = x0 + cornerCut; x <= x1 - cornerCut; x++) {
      const dTop = y - y0;
      const dBot = y1 - y;
      const dLeft = x - (x0 + cornerCut);
      const dRight = x1 - cornerCut - x;
      const dEdge = Math.min(dTop, dBot, dLeft, dRight);

      if (dEdge <= 2) {
        // Heavy 3px embossed gilded gold frame
        let col = '#d97706';
        if (dTop === 0 || (dLeft === 0 && dBot > 2)) col = '#fef9c3';
        else if (dTop === 1 || dLeft === 1) col = '#fbbf24';
        else if (dBot === 0 || dRight === 0) col = '#78350f';
        else if (dBot === 1 || dRight === 1) col = '#b45309';
        c.px(x, y, col);
      } else if (dEdge === 3) {
        // Razor-sharp inner dark bezel line separating frame & crimson piping
        c.px(x, y, '#090b12');
      } else if (dTop === 4 || dBot === 4 || dLeft === 4 || dRight === 4) {
        // Royal crimson heraldic inner satin trim
        c.px(x, y, dTop === 4 ? '#be123c' : '#881337');
      } else if (dTop === 5 || dBot === 5) {
        // Fine hairline golden pinstripe inside banner
        c.px(x, y, '#b45309');
      } else {
        // Deep regal midnight-indigo/royal-plum velvet background (maximum contrast for 24K gold text!)
        const vNorm = Math.abs(y - 52.5) / 18;
        const hNorm = Math.abs(x - CX) / 126;
        const t = clamp(vNorm * 0.65 + hNorm * 0.45, 0, 1);
        const col = ditherRamp(x, y, t, ['#241747', '#1a1138', '#120d29', '#0c091e']);
        c.px(x, y, col);
      }
    }
  }

  // Ornamental gold corner rivets & side heraldic filigree spears flanking "CONQUERED"
  for (const [rx, ry] of [
    [x0 + 6, y0 + 6],
    [x1 - 6, y0 + 6],
    [x0 + 6, y1 - 6],
    [x1 - 6, y1 - 6],
  ]) {
    c.rect(rx - 1, ry - 1, 3, 3, '#78350f');
    c.rect(rx - 1, ry - 1, 2, 2, '#fde047');
    c.px(rx - 1, ry - 1, '#ffffff');
  }
  for (const dir of [-1, 1]) {
    const fx = CX + dir * 110;
    const fy = 52;
    c.poly(
      [
        [fx, fy - 4],
        [fx + dir * 7, fy],
        [fx, fy + 4],
        [fx - dir * 4, fy],
      ],
      '#92400e'
    );
    c.poly(
      [
        [fx, fy - 3],
        [fx + dir * 5, fy],
        [fx, fy + 3],
        [fx - dir * 2, fy],
      ],
      '#fbbf24'
    );
    c.px(fx, fy - 1, '#fef9c3');
    c.px(fx + dir * 2, fy, '#fde047');
  }

  // 3. Lower Ornamental Filigree Sub-Bar Nameplate for "REALM VICTORY" (x = 76..244, y = 73..92)
  const sx0 = 76;
  const sx1 = 244;
  const sy0 = 73;
  const sy1 = 92;

  // Tapered sculpted trapezoidal nameplate
  for (let y = sy0; y <= sy1; y++) {
    const taper = y > 82 ? Math.round((y - 82) * 0.85) : 0;
    const lx = sx0 + taper;
    const rx = sx1 - taper;
    for (let x = lx; x <= rx; x++) {
      const dTop = y - sy0;
      const dBot = sy1 - y;
      const dSide = Math.min(x - lx, rx - x);
      const dMin = Math.min(dTop, dBot, dSide);

      if (dMin <= 1) {
        let col = dTop === 0 ? '#fde047' : dBot === 0 ? '#78350f' : '#d97706';
        if (x === lx && dBot > 1) col = '#fef08a';
        c.px(x, y, col);
      } else if (dMin === 2) {
        c.px(x, y, '#090b12');
      } else {
        const col = ditherRamp(x, y, clamp(Math.abs(x - CX) / 84, 0, 1), ['#151e3d', '#0f1630', '#0a0f24']);
        c.px(x, y, col);
      }
    }
  }
  // Ornate gold side scroll wings flanking sub-bar
  for (const dir of [-1, 1]) {
    const wx = CX + dir * 86;
    c.rect(wx - 2, 76, 5, 5, '#d97706');
    c.rect(wx - 1, 76, 3, 2, '#fde047');
    c.px(wx + dir * 3, 78, '#fbbf24');
  }
}

// ============================================================================
// ASSEMBLE MASTER 320x112 CREST + SPARKLES
// ============================================================================
function buildVictoryBanner() {
  const c = new PixelCanvas(W, H);

  // Layer 1: Crossed Enchanted Greatswords behind everything
  drawEnchantedSword(c, -1);
  drawEnchantedSword(c, 1);

  // Layer 2: Symmetrical Emerald & Gold Pixel Laurel Wreath
  drawLaurelWreath(c);

  // Layer 3: Central Ornate Golden Arcane Shield Crest & Royal Crown
  drawShieldAndCrown(c);

  // Layer 4: Foreground Royal Crimson/Midnight & Gold Scrolled Ribbon + Sub-Bar
  drawScrolledRibbon(c);

  // Layer 5: Crisp unbroken 1px #090b12 outline around the ENTIRE crest & ribbon silhouette!
  c.applyOutline('#090b12', 180);

  // Layer 6: Razor-sharp Embossed 24K Gold Typography "CONQUERED"
  drawGildedHeadline(c, 'CONQUERED', CX, 42, 4);

  // Layer 7: Crisp Luminous Celestial Cyan Sub-Label "REALM VICTORY"
  drawSubLabel(c, 'REALM VICTORY', CX, 79, 3);

  // Layer 8: Heroic Pixel Star Sparkles & Specular Glints around silhouette (no ugly black halo boxes!)
  const sparkles = [
    [CX, 1, 2, '#ffffff', '#7dd3fc'],
    [CX - 22, 4, 2, '#ffffff', '#fde047'],
    [CX + 22, 4, 2, '#ffffff', '#fde047'],
    [CX - 82, 5, 3, '#ffffff', '#bae6fd'],
    [CX + 82, 5, 3, '#ffffff', '#bae6fd'],
    [CX - 122, 20, 2, '#fef9c3', '#fbbf24'],
    [CX + 122, 20, 2, '#fef9c3', '#fbbf24'],
    [CX - 148, 35, 2, '#ffffff', '#fde047'],
    [CX + 148, 35, 2, '#ffffff', '#fde047'],
    [CX - 114, 93, 2, '#e0f2fe', '#38bdf8'],
    [CX + 114, 93, 2, '#e0f2fe', '#38bdf8'],
    [CX - 40, 102, 2, '#fef9c3', '#fbbf24'],
    [CX + 40, 102, 2, '#fef9c3', '#fbbf24'],
    [CX, 109, 2, '#ffffff', '#fde047'],
  ];
  for (const [sx, sy, arm, core, glow] of sparkles) {
    c.sparkle(sx, sy, arm, core, glow);
  }
  // Tiny ambient gold/cyan stardust flecks
  const flecks = [
    [CX - 94, 15, '#fde047'],
    [CX + 94, 15, '#fde047'],
    [CX - 34, 6, '#7dd3fc'],
    [CX + 34, 6, '#7dd3fc'],
    [CX - 134, 88, '#fbbf24'],
    [CX + 134, 88, '#fbbf24'],
    [CX - 22, 103, '#7dd3fc'],
    [CX + 22, 103, '#7dd3fc'],
  ];
  for (const [fx, fy, col] of flecks) c.px(fx, fy, col, 225);

  return c;
}

const root = process.cwd();
const outDir = path.join(root, 'public', 'assets');
fs.mkdirSync(outDir, { recursive: true });

const banner = buildVictoryBanner();
const png = encodePng(W, H, banner.data);
const outPath = path.join(outDir, 'victory-conquered.png');
fs.writeFileSync(outPath, png);

console.log(`Built ${outPath} (${W}x${H} RGBA PNG, ${png.length} bytes)`);
