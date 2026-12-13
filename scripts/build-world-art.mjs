import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/**
 * Handcrafted 16-bit / 32-bit Pixel-Art World Asset Compiler for Aether Arcade.
 * Zero external dependencies — deterministic pure-Node RGBA pixel painter + zlib PNG encoder.
 *
 * Generates:
 *  - 9 seamless 320x180 parallax layers (far/mid/near x runeslinger/citadel/siege)
 *  - 3 tile atlases (256x64 = 8x2 grid of 32x32 tiles: citadel, siege, runeslinger)
 *  - public/assets/world-art.json metadata index
 */

const BG_W = 320;
const BG_H = 180;
const TILE = 32;
const ATLAS_COLS = 8;
const ATLAS_ROWS = 2;
const ATLAS_W = TILE * ATLAS_COLS; // 256
const ATLAS_H = TILE * ATLAS_ROWS; // 64

// 4x4 Ordered Bayer Matrix (0..15 normalized to 0..1)
const BAYER4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
].map((row) => row.map((v) => (v + 0.5) / 16));

// ============================================================================
// DETERMINISTIC PRNG, COLOR & PERIODIC NOISE UTILITIES
// ============================================================================
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2i(ix, iy, seed = 1337) {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function tileNoise2D(x, y, periodX, periodY, seed = 1337) {
  const fx = ((x % periodX) + periodX) % periodX;
  const fy = ((y % periodY) + periodY) % periodY;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = (x0 + 1) % periodX;
  const y1 = (y0 + 1) % periodY;
  const tx = fx - x0;
  const ty = fy - y0;
  const u = tx * tx * (3 - 2 * tx);
  const v = ty * ty * (3 - 2 * ty);
  const n00 = hash2i(x0, y0, seed);
  const n10 = hash2i(x1, y0, seed);
  const n01 = hash2i(x0, y1, seed);
  const n11 = hash2i(x1, y1, seed);
  const nx0 = n00 + (n10 - n00) * u;
  const nx1 = n01 + (n11 - n01) * u;
  return nx0 + (nx1 - nx0) * v;
}

function tileFbm(x, y, basePeriodX, basePeriodY, octaves = 3, seed = 1337) {
  let total = 0;
  let amp = 1;
  let norm = 0;
  let freq = 1;
  for (let o = 0; o < octaves; o++) {
    total +=
      tileNoise2D(
        x * freq,
        y * freq,
        Math.max(2, Math.round(basePeriodX * freq)),
        Math.max(2, Math.round(basePeriodY * freq)),
        seed + o * 97
      ) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return total / norm;
}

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

function ditherRampColor(x, y, t, ramp) {
  const ct = clamp(t, 0, 0.9999);
  const scaled = ct * (ramp.length - 1);
  const idx = Math.floor(scaled);
  const frac = scaled - idx;
  if (idx >= ramp.length - 1) return ramp[ramp.length - 1];
  return frac > bayerAt(x, y) ? ramp[idx + 1] : ramp[idx];
}

// ============================================================================
// PIXEL CANVAS (Seamless-Wrap Capable RGBA Pixel Art Drawing Engine)
// ============================================================================
class PixelCanvas {
  constructor(width, height, opts = {}) {
    this.w = width;
    this.h = height;
    this.wrapX = Boolean(opts.wrapX);
    this.wrapY = Boolean(opts.wrapY);
    this.data = new Uint8ClampedArray(width * height * 4);
  }

  _coords(x, y) {
    let ix = Math.round(x);
    let iy = Math.round(y);
    if (this.wrapX) {
      ix = ((ix % this.w) + this.w) % this.w;
    } else if (ix < 0 || ix >= this.w) {
      return null;
    }
    if (this.wrapY) {
      iy = ((iy % this.h) + this.h) % this.h;
    } else if (iy < 0 || iy >= this.h) {
      return null;
    }
    return [ix, iy];
  }

  px(x, y, hex, alpha = 255) {
    if (alpha <= 0) return;
    const c = this._coords(x, y);
    if (!c) return;
    const [ix, iy] = c;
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

  clearPx(x, y) {
    const c = this._coords(x, y);
    if (!c) return;
    const idx = (c[1] * this.w + c[0]) * 4;
    this.data[idx] = 0;
    this.data[idx + 1] = 0;
    this.data[idx + 2] = 0;
    this.data[idx + 3] = 0;
  }

  getAlpha(x, y) {
    const c = this._coords(x, y);
    if (!c) return 0;
    return this.data[(c[1] * this.w + c[0]) * 4 + 3];
  }

  fill(hex, alpha = 255) {
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        this.px(x, y, hex, alpha);
      }
    }
  }

  rect(x, y, w, h, hex, alpha = 255) {
    const x0 = Math.round(x);
    const y0 = Math.round(y);
    const rw = Math.round(w);
    const rh = Math.round(h);
    for (let dy = 0; dy < rh; dy++) {
      for (let dx = 0; dx < rw; dx++) {
        this.px(x0 + dx, y0 + dy, hex, alpha);
      }
    }
  }

  rectOutline(x, y, w, h, hex, alpha = 255) {
    const x0 = Math.round(x);
    const y0 = Math.round(y);
    const rw = Math.round(w);
    const rh = Math.round(h);
    for (let dx = 0; dx < rw; dx++) {
      this.px(x0 + dx, y0, hex, alpha);
      this.px(x0 + dx, y0 + rh - 1, hex, alpha);
    }
    for (let dy = 0; dy < rh; dy++) {
      this.px(x0, y0 + dy, hex, alpha);
      this.px(x0 + rw - 1, y0 + dy, hex, alpha);
    }
  }

  bevelBlock(x, y, w, h, baseHex, hiHex, loHex, mortarHex = null) {
    if (mortarHex) this.rect(x, y, w, h, mortarHex);
    const inset = mortarHex ? 1 : 0;
    const bx = x + inset;
    const by = y + inset;
    const bw = w - inset * 2;
    const bh = h - inset * 2;
    if (bw <= 0 || bh <= 0) return;
    this.rect(bx, by, bw, bh, baseHex);
    for (let dx = 0; dx < bw; dx++) {
      this.px(bx + dx, by, hiHex);
      this.px(bx + dx, by + bh - 1, loHex);
    }
    for (let dy = 0; dy < bh; dy++) {
      this.px(bx, by + dy, hiHex);
      this.px(bx + bw - 1, by + dy, loHex);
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

  ring(cx, cy, rOuter, rInner, hex, alpha = 255) {
    const rO2 = rOuter * rOuter;
    const rI2 = rInner * rInner;
    for (let y = Math.floor(cy - rOuter); y <= Math.ceil(cy + rOuter); y++) {
      for (let x = Math.floor(cx - rOuter); x <= Math.ceil(cx + rOuter); x++) {
        const d2 = (x - cx) * (x - cx) + (y - cy) * (y - cy);
        if (d2 <= rO2 && d2 >= rI2) this.px(x, y, hex, alpha);
      }
    }
  }

  line(x0, y0, x1, y1, hex, thickness = 1, alpha = 255) {
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(dist * 2));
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
    const yStart = Math.floor(minY);
    const yEnd = Math.ceil(maxY);
    for (let y = yStart; y <= yEnd; y++) {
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
        for (let x = x0; x <= x1; x++) {
          this.px(x, y, hex, alpha);
        }
      }
    }
  }

  ditherGradV(y0, y1, ramp, x0 = 0, x1 = this.w - 1) {
    const span = Math.max(1, y1 - y0);
    for (let y = y0; y <= y1; y++) {
      const t = (y - y0) / span;
      for (let x = x0; x <= x1; x++) {
        this.px(x, y, ditherRampColor(x, y, t, ramp));
      }
    }
  }

  ditherGlow(cx, cy, rx, ry, hex, maxAlpha = 180) {
    const iy0 = Math.floor(cy - ry);
    const iy1 = Math.ceil(cy + ry);
    const ix0 = Math.floor(cx - rx);
    const ix1 = Math.ceil(cx + rx);
    for (let y = iy0; y <= iy1; y++) {
      for (let x = ix0; x <= ix1; x++) {
        const nx = (x - cx) / rx;
        const ny = (y - cy) / ry;
        const d = Math.hypot(nx, ny);
        if (d >= 1) continue;
        const strength = (1 - d) * (1 - d);
        if (strength > bayerAt(x, y) * 0.92) {
          const a = Math.round(maxAlpha * clamp(strength * 1.15, 0.25, 1));
          this.px(x, y, hex, a);
        }
      }
    }
  }

  starSparkle(cx, cy, armLen, coreHex, armHex, alpha = 255) {
    this.px(cx, cy, coreHex, alpha);
    for (let d = 1; d <= armLen; d++) {
      const a = Math.round(alpha * (1 - (d - 1) / (armLen + 0.5)));
      const col = d === 1 ? coreHex : armHex;
      this.px(cx + d, cy, col, a);
      this.px(cx - d, cy, col, a);
      this.px(cx, cy + d, col, a);
      this.px(cx, cy - d, col, a);
    }
  }

  /** Crisp 4-neighbor 1px dark outline pass around opaque pixels */
  applyOutline(outlineHex = '#080a12', threshold = 180) {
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
          let nx = x + dx;
          let ny = y + dy;
          if (this.wrapX) nx = ((nx % this.w) + this.w) % this.w;
          if (this.wrapY) ny = ((ny % this.h) + this.h) % this.h;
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

  blit(src, dx, dy) {
    for (let y = 0; y < src.h; y++) {
      for (let x = 0; x < src.w; x++) {
        const sIdx = (y * src.w + x) * 4;
        const a = src.data[sIdx + 3];
        if (a === 0) continue;
        const c = this._coords(dx + x, dy + y);
        if (!c) continue;
        const dIdx = (c[1] * this.w + c[0]) * 4;
        if (a >= 255 || this.data[dIdx + 3] === 0) {
          this.data[dIdx] = src.data[sIdx];
          this.data[dIdx + 1] = src.data[sIdx + 1];
          this.data[dIdx + 2] = src.data[sIdx + 2];
          this.data[dIdx + 3] = a;
        } else {
          const sa = a / 255;
          const da = this.data[dIdx + 3] / 255;
          const outA = sa + da * (1 - sa);
          this.data[dIdx] = Math.round((src.data[sIdx] * sa + this.data[dIdx] * da * (1 - sa)) / outA);
          this.data[dIdx + 1] = Math.round((src.data[sIdx + 1] * sa + this.data[dIdx + 1] * da * (1 - sa)) / outA);
          this.data[dIdx + 2] = Math.round((src.data[sIdx + 2] * sa + this.data[dIdx + 2] * da * (1 - sa)) / outA);
          this.data[dIdx + 3] = Math.round(outA * 255);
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
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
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

function encodePng(width, height, rgbaBuffer) {
  const rows = [];
  const stride = width * 4;
  for (let y = 0; y < height; y++) {
    rows.push(Buffer.from([0])); // Filter type 0 (None)
    rows.push(Buffer.from(rgbaBuffer.subarray(y * stride, (y + 1) * stride)));
  }
  const raw = Buffer.concat(rows);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 8-bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ============================================================================
// PARALLAX HELPER ART FUNCTIONS (Pixel-Art Primitives for Scenic Depth)
// ============================================================================

/** Draw a detailed 16-bit pixel clockwork gear with beveled brass rim, teeth, spokes & hub */
function drawPixelGear(c, cx, cy, rOuter, teeth, phase, palette) {
  const { outline, dark, mid, light, rim } = palette;
  const rRoot = rOuter - Math.max(3, Math.round(rOuter * 0.14));
  const rInnerRim = Math.round(rRoot * 0.72);
  const rHub = Math.max(4, Math.round(rOuter * 0.25));
  const rAxle = Math.max(2, Math.round(rHub * 0.44));
  const spokeCount = rOuter >= 32 ? 6 : rOuter >= 20 ? 5 : 4;
  const toothSpan = (Math.PI * 2) / teeth;

  // Rasterize gear mask pixel-by-pixel for crisp, artifact-free pixel teeth & spokes
  const bound = Math.ceil(rOuter + 2);
  for (let dy = -bound; dy <= bound; dy++) {
    for (let dx = -bound; dx <= bound; dx++) {
      const dist = Math.hypot(dx, dy);
      if (dist > rOuter + 1.2 || dist < rAxle) continue;
      let ang = Math.atan2(dy, dx) - phase;
      ang = ((ang % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);

      let inside = false;
      // Outer teeth band
      if (dist <= rOuter && dist > rRoot) {
        const local = (ang % toothSpan) / toothSpan;
        // Trapezoidal tooth tapering slightly toward tip
        const taper = ((dist - rRoot) / Math.max(1, rOuter - rRoot)) * 0.09;
        if (local >= 0.14 + taper && local <= 0.56 - taper) inside = true;
      } else if (dist <= rRoot && dist >= rInnerRim) {
        inside = true;
      } else if (dist <= rHub && dist >= rAxle) {
        inside = true;
      } else if (dist < rInnerRim && dist > rHub) {
        // Spokes
        const spokeSpan = (Math.PI * 2) / spokeCount;
        const sLocal = Math.abs(((ang + spokeSpan * 0.5) % spokeSpan) - spokeSpan * 0.5);
        const halfWidth = Math.max(1.5, rOuter * 0.085) / Math.max(1, dist);
        if (sLocal <= halfWidth) inside = true;
      }

      if (!inside) continue;

      // Directional top-left metallic lighting + beveled inner/outer rim shading
      const lightDir = (-dx * 0.65 - dy * 0.75) / Math.max(1, rOuter);
      let col = mid;
      if (Math.abs(dist - rRoot) < 1.3 || Math.abs(dist - rInnerRim) < 1.3 || Math.abs(dist - rHub) < 1.2) {
        col = lightDir > -0.1 ? rim : dark;
      } else if (dist > rRoot) {
        col = lightDir > 0.05 ? light : mid;
      } else if (lightDir > 0.35) {
        col = rim;
      } else if (lightDir > 0.0) {
        col = light;
      } else if (lightDir < -0.35) {
        col = dark;
      }
      // Subtle metallic dither noise
      if (col === mid && bayerAt(cx + dx, cy + dy) < 0.25 && lightDir > -0.15) col = light;
      if (col === mid && bayerAt(cx + dx, cy + dy) > 0.78 && lightDir < 0.1) col = dark;

      // Rivets around main rim
      if (dist > rInnerRim + 2 && dist < rRoot - 2) {
        const rivetSpan = (Math.PI * 2) / spokeCount;
        const rAng = ((ang + rivetSpan * 0.5) % rivetSpan) - rivetSpan * 0.5;
        const rMid = (rInnerRim + rRoot) * 0.5;
        if (Math.abs(dist - rMid) < 1.3 && Math.abs(rAng * dist) < 1.3) {
          col = lightDir > -0.2 ? rim : outline;
        }
      }

      c.px(cx + dx, cy + dy, col);
    }
  }

  // Dark outline accent around axle hole & outer edge touchup
  c.ring(cx, cy, rAxle + 0.8, Math.max(0.5, rAxle - 0.5), outline);
}

/** Draw a detailed jagged pixel pine silhouette tree for background ridges */
function drawBgPine(c, cx, baseY, height, baseHalfW, pal, seed = 1) {
  const rng = mulberry32(seed);
  const topY = baseY - height;
  // Trunk peeking at bottom
  const trunkW = Math.max(2, Math.round(baseHalfW * 0.28));
  c.rect(cx - Math.floor(trunkW / 2), baseY - Math.max(4, Math.round(height * 0.16)), trunkW, Math.max(4, Math.round(height * 0.18)), pal.trunk);

  const tiers = Math.max(3, Math.round(height / 7));
  for (let i = 0; i < tiers; i++) {
    const t0 = i / tiers;
    const t1 = (i + 1.35) / tiers;
    const ty0 = Math.round(topY + t0 * (height * 0.88));
    const ty1 = Math.round(topY + Math.min(1, t1) * (height * 0.92));
    const wBot = Math.max(2, Math.round(baseHalfW * (0.28 + 0.78 * t1)));
    const wTop = Math.max(0, Math.round(wBot * 0.18));
    const sway = Math.round((rng() - 0.5) * 1.6);

    for (let y = ty0; y <= ty1; y++) {
      const f = (y - ty0) / Math.max(1, ty1 - ty0);
      const half = Math.round(wTop + (wBot - wTop) * f);
      for (let dx = -half; dx <= half; dx++) {
        const edgeDist = half - Math.abs(dx);
        let col = pal.mid;
        // Moonlit upper-left / rim highlights on outer needles
        if (f < 0.35 && dx <= 0 && edgeDist <= 2) col = pal.hi;
        else if (f < 0.5 && edgeDist <= 1 && dx < 2) col = pal.hi;
        else if (dx > half * 0.35 || f > 0.78) col = pal.dark;
        else if (bayerAt(cx + dx, y) > 0.7 && dx < 0) col = pal.hi;
        c.px(cx + dx + sway, y, col);
      }
    }
  }
  // Pointed crown spire
  c.px(cx, topY - 1, pal.hi);
  c.px(cx, topY, pal.hi);
}

// ============================================================================
// 1. RUNESLINGER PARALLAX BACKGROUNDS (320x180 Seamless)
// ============================================================================

function buildRuneslingerFar() {
  const c = new PixelCanvas(BG_W, BG_H, { wrapX: true, wrapY: false });
  const skyRamp = ['#040612', '#070b1f', '#0c122e', '#13173d', '#171944', '#111838', '#091026', '#050816'];
  c.ditherGradV(0, BG_H - 1, skyRamp);

  // Sweeping seamless diagonal cyan + magenta cosmic nebula ribbons
  for (let y = 0; y < BG_H; y++) {
    for (let x = 0; x < BG_W; x++) {
      const ang = (x / BG_W) * Math.PI * 2;
      const band1Y = 66 + Math.sin(ang) * 28 + Math.sin(ang * 2 + 1.1) * 12;
      const band2Y = 108 + Math.cos(ang + 0.6) * 24 + Math.sin(ang * 3 - 0.5) * 9;
      const n1 = tileFbm(x / 20, y / 18, 16, 10, 3, 101);
      const n2 = tileFbm(x / 16, y / 14, 20, 12, 3, 211);

      // Cyan astral stream
      const d1 = Math.abs(y - band1Y) / 36;
      const cyanVal = clamp((1 - d1) * 1.15 * n1 - 0.18, 0, 1);
      if (cyanVal > 0.08) {
        const cyanRamp = ['#0b2540', '#0e4166', '#146b8f', '#22a1c4', '#56d1e8'];
        const threshold = bayerAt(x, y);
        if (cyanVal * 1.25 > threshold * 0.72) {
          c.px(x, y, ditherRampColor(x, y, clamp(cyanVal * 1.35, 0, 1), cyanRamp), Math.round(135 + cyanVal * 110));
        }
      }

      // Magenta / violet nebula plume
      const d2 = Math.abs(y - band2Y) / 38;
      const magVal = clamp((1 - d2) * 1.15 * n2 - 0.2, 0, 1);
      if (magVal > 0.08) {
        const magRamp = ['#22103b', '#431763', '#6f228c', '#a838b5', '#e06ce8'];
        if (magVal * 1.25 > bayerAt(x + 2, y + 1) * 0.74) {
          c.px(x, y, ditherRampColor(x, y, clamp(magVal * 1.35, 0, 1), magRamp), Math.round(120 + magVal * 105));
        }
      }
    }
  }

  // Organic drifting horizon starlight mist ribbon along bottom (tileFbm — zero repeating ovals!)
  for (let y = 132; y < BG_H; y++) {
    const f = clamp(1 - Math.abs(y - 156) / 26, 0, 1);
    if (f <= 0) continue;
    for (let x = 0; x < BG_W; x++) {
      const n = tileFbm(x / 20, y / 10, 16, 6, 3, 913);
      const s = clamp(f * n * 1.15 - 0.25, 0, 1);
      if (s > bayerAt(x, y)) {
        c.px(x, y, s > 0.36 ? '#1b4769' : '#132047', 115);
      }
    }
  }

  // Scattered starfield
  const rng = mulberry32(4207);
  const starCols = ['#e0f2fe', '#bae6fd', '#f8fafc', '#f5d0fe', '#fde68a', '#93c5fd'];
  for (let i = 0; i < 115; i++) {
    const sx = Math.floor(rng() * BG_W);
    const sy = Math.floor(rng() * (BG_H - 8));
    const col = starCols[Math.floor(rng() * starCols.length)];
    const bright = rng();
    if (bright > 0.91) {
      c.starSparkle(sx, sy, 2, '#ffffff', col, 235);
    } else if (bright > 0.65) {
      c.px(sx, sy, col, 210);
    } else {
      c.px(sx, sy, col, 120);
    }
  }

  // 3 Glowing Constellations with hairline connections
  const constellations = [
    [
      [26, 26],
      [48, 19],
      [68, 34],
      [91, 25],
      [74, 52],
      [48, 44],
    ],
    [
      [124, 30],
      [146, 22],
      [164, 38],
      [150, 56],
      [129, 49],
    ],
    [
      [286, 118],
      [304, 102],
      [326, 114],
      [314, 134],
      [294, 138],
    ],
  ];
  for (const pts of constellations) {
    for (let i = 0; i < pts.length - 1; i++) {
      c.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], '#7dd3fc', 1, 56);
    }
    c.line(pts[pts.length - 1][0], pts[pts.length - 1][1], pts[1][0], pts[1][1], '#7dd3fc', 1, 42);
    for (const [px, py] of pts) {
      c.starSparkle(px, py, 2, '#ffffff', '#38bdf8', 245);
    }
  }

  // Heroic Ringed Astral Moon at (232, 46)
  const mx = 232;
  const my = 46;
  const mr = 20;
  // Soft dithered moon aura (organic subtle cosmic glow)
  c.ditherGlow(mx, my, 30, 30, '#2287b8', 58);
  c.ditherGlow(mx, my, 24, 24, '#7e22ce', 42);

  // Back half of planetary ring (behind moon)
  const drawMoonRing = (frontPass) => {
    const tilt = -0.34;
    const cosT = Math.cos(tilt);
    const sinT = Math.sin(tilt);
    for (let a = 0; a < 360; a += 1.2) {
      const rad = (a * Math.PI) / 180;
      const isFront = Math.sin(rad) > 0;
      if (isFront !== frontPass) continue;
      for (let band = 0; band < 3; band++) {
        const rx = 31 + band * 3.2;
        const ry = 7.5 + band * 1.1;
        const lx = Math.cos(rad) * rx;
        const ly = Math.sin(rad) * ry;
        const px = mx + lx * cosT - ly * sinT;
        const py = my + lx * sinT + ly * cosT;
        const col = band === 0 ? '#fbbf24' : band === 1 ? '#7dd3fc' : '#38bdf8';
        const alpha = band === 1 ? 235 : band === 0 ? 210 : 165;
        c.px(px, py, col, alpha);
      }
    }
  };
  drawMoonRing(false);

  // Moon disc with rich pixel-art crescent terminator + craters
  const moonRamp = ['#111833', '#1e2c54', '#385285', '#6e96cc', '#b8dcfa', '#f0f9ff'];
  for (let dy = -mr; dy <= mr; dy++) {
    for (let dx = -mr; dx <= mr; dx++) {
      const d = Math.hypot(dx, dy);
      if (d > mr) continue;
      // Spherical illumination from upper-left
      const nz = Math.sqrt(Math.max(0, 1 - (dx * dx + dy * dy) / (mr * mr)));
      const lit = (-dx / mr) * 0.65 + (-dy / mr) * 0.45 + nz * 0.45;
      const crater = tileNoise2D((dx + mr) * 0.35, (dy + mr) * 0.35, 16, 16, 777);
      const t = clamp(lit * 0.72 + (crater - 0.5) * 0.16, 0, 1);
      c.px(mx + dx, my + dy, ditherRampColor(mx + dx, my + dy, t, moonRamp));
    }
  }
  // Distinct pixel craters on lit face
  c.ellipse(mx - 7, my - 5, 3.2, 2.5, '#6e96cc', 180);
  c.px(mx - 8, my - 6, '#b8dcfa', 210);
  c.ellipse(mx - 3, my + 4, 2.2, 1.8, '#385285', 180);
  c.ellipse(mx + 3, my - 9, 2.0, 1.5, '#385285', 160);
  // Crisp sunlit rim arc
  for (let a = 125; a <= 265; a += 3) {
    const rad = (a * Math.PI) / 180;
    c.px(mx + Math.cos(rad) * (mr - 0.5), my + Math.sin(rad) * (mr - 0.5), '#ffffff', 220);
  }

  // Front half of planetary ring (in front of moon)
  drawMoonRing(true);

  return c;
}

function buildRuneslingerMid() {
  const c = new PixelCanvas(BG_W, BG_H, { wrapX: true, wrapY: false });

  // Helper to paint a floating sky-isle with plateau, craggy stalactite underside, ruins, roots & waterfall
  const drawSkyIsle = (cx, topY, halfW, depth, opts) => {
    const rng = mulberry32(opts.seed);
    // 1. Craggy underside rock silhouette (faceted polygon)
    const pts = [[cx - halfW, topY + 2]];
    const steps = 11;
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      const x = cx - halfW + f * halfW * 2;
      const arch = Math.sin(f * Math.PI);
      const jag = (rng() - 0.35) * depth * 0.34;
      const y = topY + 5 + arch * depth + jag;
      pts.push([x, y]);
    }
    pts.push([cx + halfW, topY + 2]);
    c.poly(pts, '#141c36');

    // Faceted rock shading pass over the island body
    for (let y = topY + 1; y <= topY + depth + 12; y++) {
      for (let x = cx - halfW - 1; x <= cx + halfW + 1; x++) {
        if (c.getAlpha(x, y) < 200) continue;
        const relY = (y - topY) / Math.max(1, depth);
        const relX = (x - cx) / Math.max(1, halfW);
        const n = tileNoise2D(x * 0.25, y * 0.25, 32, 32, opts.seed + 5);
        let col = '#1a2445';
        if (relY < 0.14) col = relX < 0.15 ? '#4e6796' : '#354870';
        else if (relX < -0.15 && n > 0.45) col = '#2a3a61';
        else if (relX > 0.32 || relY > 0.65) col = '#0e1429';
        else if (n > 0.62) col = '#263459';
        c.px(x, y, col);
      }
    }

    // Crisp flat-ish plateau crust highlight
    for (let x = cx - halfW + 1; x <= cx + halfW - 1; x++) {
      const bumpy = Math.round(Math.sin(x * 0.35 + opts.seed) * 0.8);
      c.px(x, topY + bumpy, '#7894c4');
      c.px(x, topY + 1 + bumpy, '#49618f');
      c.px(x, topY + 2 + bumpy, '#2a3a61');
    }

    // Hanging ancient roots & cyan vine tendrils underneath
    const rootCount = opts.roots || 5;
    for (let r = 0; r < rootCount; r++) {
      const rx = cx - halfW * 0.68 + (r / Math.max(1, rootCount - 1)) * halfW * 1.36;
      const rLen = 10 + Math.floor(rng() * 16);
      let ry0 = topY + 8;
      while (ry0 < BG_H - 1 && c.getAlpha(rx, ry0) > 150) ry0++;
      let curX = rx;
      for (let k = 0; k < rLen; k++) {
        if (k % 4 === 2) curX += rng() > 0.5 ? 1 : -1;
        c.px(curX, ry0 + k, k > rLen - 3 ? '#38bdf8' : '#1a2f42', k > rLen - 3 ? 210 : 220);
      }
    }

    // Ancient temple arch / ruin silhouette on top of island
    if (opts.hasTemple) {
      const tx = cx - 4;
      const ty = topY;
      // Stepped sanctuary dais
      c.rect(tx - 16, ty - 3, 32, 4, '#243154');
      c.rect(tx - 14, ty - 4, 28, 1, '#5871a1');
      // Four weathered pillars
      const pOffsets = [-13, -6, 6, 13];
      for (const ox of pOffsets) {
        const h = Math.abs(ox) === 6 ? 18 : 13 + (ox < 0 ? 2 : -1);
        c.rect(tx + ox - 1, ty - 4 - h, 3, h, '#1a2442');
        c.rect(tx + ox - 1, ty - 4 - h, 1, h, '#465c8a');
        c.rect(tx + ox - 2, ty - 5 - h, 5, 2, '#5c76a8');
      }
      // Pointed Astral Arch spanning inner pillars
      for (let dx = -7; dx <= 7; dx++) {
        const archY = Math.round(Math.abs(dx) * 0.65);
        c.rect(tx + dx, ty - 27 + archY, 1, 3, '#2b3b63');
        c.px(tx + dx, ty - 27 + archY, '#6884b8');
      }
      // Glowing cyan arcane keystone sigil suspended inside arch
      c.ditherGlow(tx, ty - 16, 6, 7, '#38bdf8', 110);
      c.rect(tx - 1, ty - 18, 2, 4, '#7dd3fc');
      c.px(tx, ty - 17, '#ffffff');
    } else if (opts.hasSpire) {
      // Shattered rune monolith silhouette on smaller isle
      c.poly(
        [
          [cx - 5, topY],
          [cx - 4, topY - 17],
          [cx, topY - 22],
          [cx + 4, topY - 16],
          [cx + 5, topY],
        ],
        '#1b2542'
      );
      c.line(cx - 4, topY - 16, cx, topY - 22, '#627db0', 1);
      c.rect(cx - 1, topY - 15, 2, 9, '#38bdf8', 210);
      c.px(cx, topY - 13, '#e0f2fe');
    }

    // Glowing Cyan Astral Waterfall pouring off cliff edge into the void
    if (opts.waterfallOffset !== undefined) {
      const wx = cx + opts.waterfallOffset;
      const wy0 = topY + 2;
      const wy1 = Math.min(BG_H - 1, wy0 + (opts.waterfallLen || 74));
      // Glowing cyan pool crest at lip
      c.rect(wx - 4, wy0 - 1, 8, 2, '#7dd3fc', 220);
      c.rect(wx - 2, wy0 - 1, 4, 1, '#f0f9ff', 240);
      // Cascading ribbon
      for (let y = wy0; y <= wy1; y++) {
        const f = (y - wy0) / Math.max(1, wy1 - wy0);
        const fade = f > 0.65 ? 1 - (f - 0.65) / 0.35 : 1;
        const w = f > 0.7 ? 2 : 3;
        for (let dx = -w; dx <= w; dx++) {
          const streak = hash2i(dx + 10, Math.floor(y / 3), opts.seed + 33);
          let col = '#0284c7';
          if (Math.abs(dx) <= 1 && streak > 0.35) col = '#7dd3fc';
          else if (Math.abs(dx) <= 2 && streak > 0.5) col = '#38bdf8';
          if (dx === 0 && y % 5 === 0) col = '#e0f2fe';
          if (fade > bayerAt(wx + dx, y) * 0.95) {
            c.px(wx + dx, y, col, Math.round(215 * fade));
          }
        }
      }
      // Misty astral vapor cloud where waterfall dissolves
      c.ditherGlow(wx, wy1 - 8, 11, 8, '#38bdf8', 110);
      c.ditherGlow(wx, wy1 - 12, 7, 5, '#bae6fd', 120);
    }

    // Orbiting small floating rock shards
    for (let s = 0; s < 3; s++) {
      const sx = cx + (s === 0 ? -halfW - 9 : s === 1 ? halfW + 8 : halfW + 3);
      const sy = topY + 6 + s * 9;
      c.poly(
        [
          [sx - 3, sy],
          [sx, sy - 2],
          [sx + 3, sy + 1],
          [sx, sy + 4],
        ],
        '#1f2b4f'
      );
      c.px(sx - 1, sy - 1, '#6884b8');
    }
  };

  drawSkyIsle(60, 96, 36, 30, { seed: 11, hasTemple: true, waterfallOffset: 16, waterfallLen: 72, roots: 6 });
  drawSkyIsle(158, 66, 28, 22, { seed: 23, hasSpire: true, roots: 4 });
  drawSkyIsle(246, 102, 42, 34, { seed: 37, hasTemple: true, waterfallOffset: -18, waterfallLen: 68, roots: 7 });
  drawSkyIsle(316, 76, 22, 18, { seed: 53, hasSpire: true, roots: 3 });

  return c;
}

function buildRuneslingerNear() {
  const c = new PixelCanvas(BG_W, BG_H, { wrapX: true, wrapY: false });

  // Helper: closer carved rune monolith with sharp rim & glowing arcane glyphs
  const drawMonolith = (cx, cy, w, h, glyphHex, glowHex) => {
    const hw = Math.floor(w / 2);
    const hh = Math.floor(h / 2);
    const pts = [
      [cx - hw + 2, cy - hh],
      [cx + hw - 2, cy - hh + 2],
      [cx + hw, cy + hh - 5],
      [cx + 1, cy + hh],
      [cx - hw, cy + hh - 6],
    ];
    c.poly(pts, '#0c1122');
    // Faceted stone lighting
    for (let y = cy - hh; y <= cy + hh; y++) {
      for (let x = cx - hw; x <= cx + hw; x++) {
        if (c.getAlpha(x, y) < 200) continue;
        const leftFace = x < cx - 1;
        const topEdge = y < cy - hh + 4;
        if (topEdge && leftFace) c.px(x, y, '#475e8a');
        else if (leftFace) c.px(x, y, '#1d2847');
        else c.px(x, y, '#111830');
      }
    }
    // Crisp left rim highlight
    c.line(cx - hw + 2, cy - hh, cx - hw, cy + hh - 6, '#6480b3', 1);
    c.line(cx - hw + 2, cy - hh, cx + hw - 2, cy - hh + 2, '#82a0d4', 1);

    // Subtle dither glow + carved pixel rune glyphs
    c.ditherGlow(cx - 1, cy - 2, hw + 5, hh * 0.7, glowHex, 78);
    // Top diamond rune
    c.px(cx - 1, cy - hh + 8, '#ffffff');
    c.px(cx - 2, cy - hh + 9, glyphHex);
    c.px(cx, cy - hh + 9, glyphHex);
    c.px(cx - 1, cy - hh + 10, glyphHex);
    // Vertical carved staff + chevron
    c.rect(cx - 1, cy - hh + 12, 1, 10, glyphHex);
    c.px(cx - 3, cy - hh + 15, glyphHex);
    c.px(cx + 1, cy - hh + 15, glyphHex);
    c.px(cx - 2, cy - hh + 18, '#e0f2fe');
    c.px(cx, cy - hh + 18, glyphHex);
  };

  drawMonolith(38, 128, 16, 40, '#38bdf8', '#0284c7');
  drawMonolith(172, 34, 14, 34, '#e879f9', '#9333ea');
  drawMonolith(284, 122, 18, 44, '#38bdf8', '#0284c7');

  // Hovering crystal clusters on drifting stone fragments
  const drawCrystalCluster = (cx, cy, mainHex, hiHex, darkHex) => {
    c.ditherGlow(cx, cy - 4, 14, 12, mainHex, 85);
    // Small base shard
    c.poly(
      [
        [cx - 8, cy + 3],
        [cx + 8, cy + 3],
        [cx + 4, cy + 9],
        [cx - 3, cy + 10],
      ],
      '#121930'
    );
    c.line(cx - 7, cy + 3, cx + 7, cy + 3, '#4c628f', 1);
    // 3 faceted crystal spires
    const spires = [
      [-5, 3, -8, -7, -2, 3],
      [-2, 3, 0, -13, 3, 3],
      [2, 3, 7, -8, 6, 3],
    ];
    for (const [x0, y0, tx, ty, x1, y1] of spires) {
      c.poly(
        [
          [cx + x0, cy + y0],
          [cx + tx, cy + ty],
          [cx + x1, cy + y1],
        ],
        darkHex
      );
      c.poly(
        [
          [cx + x0, cy + y0],
          [cx + tx, cy + ty],
          [cx + Math.round((x0 + x1) * 0.5), cy + y0],
        ],
        mainHex
      );
      c.line(cx + x0, cy + y0, cx + tx, cy + ty, hiHex, 1);
      c.px(cx + tx, cy + ty, '#ffffff');
    }
  };

  drawCrystalCluster(108, 144, '#38bdf8', '#bae6fd', '#0369a1');
  drawCrystalCluster(224, 152, '#c084fc', '#f5d0fe', '#6b21a8');
  drawCrystalCluster(314, 48, '#38bdf8', '#bae6fd', '#0369a1');

  // Subtle sky-dust motes across the near plane
  const rng = mulberry32(9901);
  const moteCols = ['#7dd3fc', '#f0abfc', '#fde68a', '#e0f2fe'];
  for (let i = 0; i < 42; i++) {
    const mx = Math.floor(rng() * BG_W);
    const my = Math.floor(rng() * BG_H);
    const col = moteCols[i % moteCols.length];
    if (rng() > 0.72) {
      c.px(mx, my, '#ffffff', 200);
      c.px(mx + 1, my, col, 100);
      c.px(mx - 1, my, col, 100);
    } else {
      c.px(mx, my, col, 145);
    }
  }

  return c;
}

// ============================================================================
// 2. AETHER-CLOCK CITADEL PARALLAX BACKGROUNDS (320x180 Seamless)
// ============================================================================

function buildCitadelFar() {
  const c = new PixelCanvas(BG_W, BG_H, { wrapX: true, wrapY: false });
  const bgRamp = ['#070510', '#0d091c', '#150f2b', '#1c1336', '#17102a', '#100b1e'];
  c.ditherGradV(0, BG_H - 1, bgRamp);

  // Subtle cathedral wall stone masonry grid across full nave
  for (let y = 0; y < BG_H; y++) {
    const row = Math.floor(y / 12);
    const isHJoint = y % 12 === 0;
    const xShift = (row % 2) * 10;
    for (let x = 0; x < BG_W; x++) {
      const isVJoint = (x + xShift) % 20 === 0;
      if (isHJoint || isVJoint) {
        c.px(x, y, '#090612', 110);
      } else if (y % 12 === 1) {
        c.px(x, y, '#292045', 48);
      }
    }
  }

  // Two monumental seamless Gothic cathedral bays (160px wide each, centered at x=80 and x=240)
  const bayCenters = [80, 240];
  for (const bx of bayCenters) {
    // 1. Deep recessed pointed vault niche
    for (let y = 12; y < 168; y++) {
      let halfW = 54;
      if (y < 64) {
        const t = (64 - y) / 52;
        halfW = Math.round(54 * Math.pow(Math.max(0, 1 - t * t), 0.72));
      }
      for (let dx = -halfW; dx <= halfW; dx++) {
        const shade = y < 50 ? '#090614' : '#0e0a1d';
        c.px(bx + dx, y, shade, 195);
      }
      // Ribbed stone arch molding border
      if (halfW > 1) {
        c.rect(bx - halfW - 5, y, 5, 1, '#1d1630');
        c.rect(bx + halfW + 1, y, 5, 1, '#1d1630');
        c.px(bx - halfW - 1, y, '#382c57');
        c.px(bx + halfW + 1, y, '#2a2142');
        c.px(bx - halfW - 5, y, '#100c1c');
        c.px(bx + halfW + 5, y, '#100c1c');
      }
    }

    // 2. Glowing Stained-Glass Rose Window at (bx, 50), radius 24
    const rx = bx;
    const ry = 50;
    const rr = 23;
    c.ditherGlow(rx, ry, 42, 42, '#fbbf24', 60);
    c.ditherGlow(rx, ry, 34, 34, '#a855f7', 52);

    // Outer carved stone tracery ring
    c.circle(rx, ry, rr + 3, '#251c3d');
    c.ring(rx, ry, rr + 3.2, rr + 1.8, '#46376b');
    c.circle(rx, ry, rr, '#0b0814');

    // Rose window stained-glass petals (12 radiating jewel petals alternating amber & violet)
    for (let dy = -rr; dy <= rr; dy++) {
      for (let dx = -rr; dx <= rr; dx++) {
        const d = Math.hypot(dx, dy);
        if (d > rr - 1) continue;
        const ang = ((Math.atan2(dy, dx) + Math.PI * 2) % (Math.PI * 2));
        const sector = Math.floor((ang / (Math.PI * 2)) * 12);
        const sFrac = ((ang / (Math.PI * 2)) * 12) % 1;
        // Leadwork mullions (radial spokes + concentric rings)
        const isSpoke = sFrac < 0.08 || sFrac > 0.92;
        const isRing = Math.abs(d - 8) < 1.0 || Math.abs(d - 16) < 1.0 || d > rr - 2;
        if (isSpoke || isRing) {
          c.px(rx + dx, ry + dy, '#0d0917');
          continue;
        }
        const radialGlow = clamp(1 - d / rr, 0, 1);
        if (d < 7.2) {
          // Radiant golden-white rosette center
          const coreRamp = ['#b45309', '#f59e0b', '#fde047', '#fef9c3'];
          c.px(rx + dx, ry + dy, ditherRampColor(rx + dx, ry + dy, clamp(1 - d / 7.5, 0, 1), coreRamp));
        } else if (sector % 2 === 0) {
          // Warm glowing amber / ruby stained glass
          const ambRamp = ['#78350f', '#b45309', '#f59e0b', '#fbbf24', '#fef08a'];
          const t = clamp(0.25 + radialGlow * 0.65 + (0.5 - Math.abs(sFrac - 0.5)) * 0.3, 0, 1);
          c.px(rx + dx, ry + dy, ditherRampColor(rx + dx, ry + dy, t, ambRamp));
        } else {
          // Royal violet / amethyst stained glass
          const vioRamp = ['#3b0764', '#6b21a8', '#9333ea', '#c084fc', '#f3e8ff'];
          const t = clamp(0.2 + radialGlow * 0.65 + (0.5 - Math.abs(sFrac - 0.5)) * 0.3, 0, 1);
          c.px(rx + dx, ry + dy, ditherRampColor(rx + dx, ry + dy, t, vioRamp));
        }
      }
    }

    // 3. Tall Twin Pointed Lancet Stained-Glass Windows below Rose Window (y=80..150)
    const lancetOffsets = [-16, 16];
    for (let li = 0; li < lancetOffsets.length; li++) {
      const lx = bx + lancetOffsets[li];
      const lTop = 80;
      const lBot = 152;
      const lHalfW = 11;
      for (let y = lTop; y <= lBot; y++) {
        const hw = y < lTop + 14 ? Math.round(lHalfW * Math.sqrt((y - lTop + 1) / 14)) : lHalfW;
        // Stone mullion border
        c.px(lx - hw - 1, y, '#352a52');
        c.px(lx + hw + 1, y, '#241c38');
        for (let dx = -hw; dx <= hw; dx++) {
          // Diamond pixel leadwork grid + horizontal iron transom bars
          const isBar = y === 104 || y === 128 || dx === 0 || Math.abs(dx) === hw;
          const isLead = ((dx + y) % 8 === 0 || (dx - y + 64) % 8 === 0) && y > lTop + 10;
          if (isBar || isLead) {
            c.px(lx + dx, y, '#0d0917');
            continue;
          }
          const vNorm = 1 - (y - lTop) / (lBot - lTop);
          const isAmber = (Math.floor((y - lTop) / 12) + li) % 2 === 0;
          const ramp = isAmber
            ? ['#59260a', '#9a4310', '#d97706', '#fbbf24']
            : ['#2e1054', '#581c87', '#7e22ce', '#c084fc'];
          const t = clamp(0.2 + vNorm * 0.65 - Math.abs(dx) * 0.03, 0, 1);
          c.px(lx + dx, y, ditherRampColor(lx + dx, y, t, ramp));
        }
      }
    }

    // Gothic ribbed stone pier separating bays (at bx +/- 80)
    const pierX = bx - 80;
    c.rect(pierX - 10, 0, 20, BG_H, '#161126');
    c.rect(pierX - 8, 0, 3, BG_H, '#251d3d');
    c.rect(pierX - 5, 0, 2, BG_H, '#362b57');
    c.rect(pierX + 4, 0, 4, BG_H, '#0e0a1a');
    // Ribbed vault diagonals springing from capital at y=42
    c.line(pierX, 42, bx, 4, '#2a2142', 3);
    c.line(pierX, 42, bx, 4, '#45376b', 1);
    c.line(pierX, 42, pierX - 80, 4, '#2a2142', 3);
    c.line(pierX, 42, pierX - 80, 4, '#45376b', 1);
    // Pier capital carving
    c.rect(pierX - 13, 38, 26, 6, '#2d2347');
    c.rect(pierX - 12, 38, 24, 2, '#4a3b73');
  }

  // Diagonal volumetric moonlit stained-glass haze shafts (Bayer-dithered)
  for (const bx of bayCenters) {
    for (let y = 46; y < BG_H; y++) {
      const shift = Math.round((y - 46) * 0.42);
      const halfSpan = 16 + Math.round((y - 46) * 0.14);
      const fade = clamp(1 - (y - 46) / 145, 0, 1);
      for (let dx = -halfSpan; dx <= halfSpan; dx++) {
        const edge = 1 - Math.abs(dx) / Math.max(1, halfSpan);
        const s = fade * edge * 0.42;
        if (s > bayerAt(bx + shift + dx, y)) {
          c.px(bx + shift + dx, y, bx === 80 ? '#fbbf24' : '#c084fc', 38);
        }
      }
    }
  }

  // Soft cathedral floor twilight haze along bottom
  for (let y = 148; y < BG_H; y++) {
    const f = (y - 148) / 32;
    for (let x = 0; x < BG_W; x++) {
      if (f * 0.72 > bayerAt(x, y)) {
        c.px(x, y, f > 0.65 ? '#1c1530' : '#251c3d', 120);
      }
    }
  }

  return c;
}

function buildCitadelMid() {
  const c = new PixelCanvas(BG_W, BG_H, { wrapX: true, wrapY: false });

  // 1. Distant Gothic spires, buttresses & pointed silhouettes behind the clockwork
  const drawGothicSpire = (cx, baseY, w, h) => {
    const topY = baseY - h;
    const hw = Math.floor(w / 2);
    // Tower body
    c.rect(cx - hw, topY + Math.round(h * 0.4), w, Math.round(h * 0.6), '#140f24');
    c.rect(cx - hw, topY + Math.round(h * 0.4), 2, Math.round(h * 0.6), '#2a2142');
    // Steep Gothic spire roof
    c.poly(
      [
        [cx - hw - 2, topY + Math.round(h * 0.42)],
        [cx, topY],
        [cx + hw + 2, topY + Math.round(h * 0.42)],
      ],
      '#18122b'
    );
    c.line(cx - hw - 2, topY + Math.round(h * 0.42), cx, topY, '#382c57', 1);
    // Spire crockets along roof silhouette
    for (let cy = topY + 8; cy < topY + Math.round(h * 0.4); cy += 7) {
      const frac = (cy - topY) / Math.max(1, h * 0.42);
      const cw = Math.round((hw + 2) * frac);
      c.px(cx - cw - 1, cy, '#3f3263');
      c.px(cx + cw + 1, cy, '#241c3b');
    }
    // Finial cross
    c.rect(cx, topY - 6, 1, 6, '#4d3e75');
    c.rect(cx - 2, topY - 4, 5, 1, '#4d3e75');
    // Pointed belfry slit window with faint amber interior glow
    c.rect(cx - 2, topY + Math.round(h * 0.55), 4, 12, '#090612');
    c.rect(cx - 1, topY + Math.round(h * 0.57), 2, 8, '#78350f', 165);
    c.px(cx, topY + Math.round(h * 0.6), '#fbbf24', 175);
  };

  drawGothicSpire(46, 179, 24, 126);
  drawGothicSpire(138, 179, 28, 144);
  drawGothicSpire(218, 179, 22, 118);
  drawGothicSpire(302, 179, 26, 134);

  // Flying buttress arches linking spires
  const drawButtress = (x0, x1, yTop, drop) => {
    for (let x = x0; x <= x1; x++) {
      const t = (x - x0) / Math.max(1, x1 - x0);
      const y = Math.round(yTop + t * t * drop);
      c.rect(x, y, 1, 5, '#171129');
      c.px(x, y, '#362a54');
    }
  };
  drawButtress(58, 124, 96, 26);
  drawButtress(152, 206, 88, 30);
  drawButtress(230, 288, 102, 22);

  // Hanging antique-bronze pendulum cable & counterweight
  c.rect(176, 0, 2, 154, '#47280a');
  c.rect(176, 0, 1, 154, '#874f18');
  c.circle(177, 152, 7, '#4d2b0b');
  c.circle(176, 151, 5, '#8c5319');
  c.circle(175, 150, 2, '#cf8834');

  // 2. Monumental Interlocked Antique-Brass Clockwork Gears (framed to let Rose Windows shine!)
  const darkBrass = {
    outline: '#140b04',
    dark: '#2c1807',
    mid: '#4d2b0d',
    light: '#704116',
    rim: '#9c5e24',
  };
  const antiqueBrass = {
    outline: '#180d04',
    dark: '#381e09',
    mid: '#663a11',
    light: '#94571c',
    rim: '#c98230',
  };

  // Back recessed giant cathedral clockwork gears (positioned in lower/mid nave & between windows!)
  drawPixelGear(c, 124, 132, 42, 18, 0.12, darkBrass);
  drawPixelGear(c, 294, 108, 36, 16, 0.34, darkBrass);
  // Meshing foreground midground gears (wrapping smoothly across x=0/320!)
  drawPixelGear(c, 178, 146, 24, 12, 0.25, antiqueBrass);
  drawPixelGear(c, 58, 126, 28, 14, 0.08, antiqueBrass);
  drawPixelGear(c, 224, 142, 26, 12, 0.18, antiqueBrass);
  drawPixelGear(c, 152, 86, 19, 10, 0.42, antiqueBrass);
  drawPixelGear(c, 318, 148, 22, 10, 0.19, antiqueBrass);

  return c;
}

function buildCitadelNear() {
  const c = new PixelCanvas(BG_W, BG_H, { wrapX: true, wrapY: false });

  // Hanging iron chains draped in catenary arcs across top vault
  const drawChainArc = (x0, x1, yEnd, sag) => {
    const span = x1 - x0;
    const steps = Math.round(span / 4);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = Math.round(x0 + t * span);
      const y = Math.round(yEnd + 4 * sag * t * (1 - t));
      const vert = i % 2 === 0;
      if (vert) {
        c.rect(x - 1, y - 2, 3, 5, '#0b0914');
        c.rect(x, y - 1, 1, 3, '#383b4f');
        c.px(x, y - 1, '#686e8a');
      } else {
        c.rect(x - 2, y - 1, 5, 3, '#0b0914');
        c.rect(x - 1, y, 3, 1, '#4b5069');
      }
    }
  };
  drawChainArc(34, 182, 8, 34);
  drawChainArc(194, 342, 10, 28);

  // Two vertical dangling chains
  const drawVertChain = (cx, y0, y1) => {
    for (let y = y0; y < y1; y += 4) {
      c.rect(cx - 1, y, 3, 4, '#0b0914');
      c.px(cx, y + 1, '#474c66');
      c.px(cx, y + 2, '#272a3b');
    }
    // Iron hook / weight at end
    c.rect(cx - 2, y1, 5, 4, '#181a26');
    c.px(cx - 1, y1 + 1, '#585e7a');
  };
  drawVertChain(110, 0, 56);
  drawVertChain(266, 0, 44);

  // Two Foreground Tall Gothic Fluted Stone Columns (x=28 and x=188)
  const columns = [28, 188];
  for (const cx of columns) {
    // Fluted column shaft (22px wide)
    for (let y = 0; y < BG_H; y++) {
      for (let dx = -11; dx <= 11; dx++) {
        const flute = Math.abs(dx) === 5 || Math.abs(dx) === 0;
        let col = '#130e21';
        if (dx === -11 || dx === 11) col = '#080610';
        else if (dx < -6) col = '#261e3d';
        else if (dx < -2) col = flute ? '#120d20' : '#1f1833';
        else if (dx < 4) col = flute ? '#0d0918' : '#171229';
        else col = '#0e0a1a';
        // Stone course seams every 18px
        if (y % 18 === 0 && Math.abs(dx) < 11) col = '#080610';
        else if (y % 18 === 1 && dx < 0 && dx > -11) col = '#31264f';
        c.px(cx + dx, y, col);
      }
    }

    // Ornate Gothic Capital at top (y=0..18)
    c.rect(cx - 16, 0, 32, 8, '#1a142c');
    c.rect(cx - 14, 8, 28, 5, '#251d3d');
    c.rect(cx - 12, 13, 24, 4, '#171126');
    c.rect(cx - 16, 0, 32, 2, '#3c305e');
    c.rect(cx - 14, 8, 28, 1, '#4c3d75');
    // Brass ring trim
    c.rect(cx - 12, 16, 24, 2, '#92400e');
    c.rect(cx - 11, 16, 12, 1, '#d97706');

    // Stepped Stone Plinth Base at bottom (y=162..179)
    c.rect(cx - 14, 162, 28, 5, '#231b38');
    c.rect(cx - 16, 167, 32, 13, '#171126');
    c.rect(cx - 14, 162, 16, 1, '#45376b');
    c.rect(cx - 16, 167, 18, 1, '#362a54');

    // Flickering Warm Amber Wall-Candle Sconce mounted on column side!
    const sx = cx + 14;
    const sy = cx === 28 ? 72 : 108;
    // Dithered warm candlelight halo illuminating stone flutes & air
    c.ditherGlow(sx + 2, sy - 6, 28, 26, '#d97706', 72);
    c.ditherGlow(sx + 2, sy - 6, 14, 14, '#fbbf24', 110);
    // Warm bounce light on the right edge of the column
    for (let dy = -16; dy <= 12; dy++) {
      const f = 1 - Math.abs(dy) / 16;
      if (f > bayerAt(cx + 9, sy + dy)) {
        c.px(cx + 10, sy + dy, '#92400e', 165);
        c.px(cx + 9, sy + dy, '#78350f', 110);
      }
    }
    // Wrought-iron sconce bracket
    c.rect(cx + 8, sy - 2, 3, 12, '#090710');
    c.rect(cx + 10, sy + 2, 7, 2, '#1f1c2b');
    c.rect(cx + 12, sy + 4, 2, 4, '#15121f');
    c.rect(sx - 1, sy, 6, 2, '#3a344d');
    // Wax candle
    c.rect(sx + 1, sy - 6, 2, 6, '#e7e0d3');
    c.px(sx + 1, sy - 5, '#ffffff');
    // Layered pixel candle flame
    c.rect(sx, sy - 10, 4, 4, '#ea580c');
    c.rect(sx + 1, sy - 11, 2, 4, '#fbbf24');
    c.px(sx + 2, sy - 12, '#f97316');
    c.px(sx + 1, sy - 9, '#fef9c3');
  }

  return c;
}

// ============================================================================
// 3. CHRONO-SIEGE PARALLAX BACKGROUNDS (320x180 Seamless)
// ============================================================================

function buildSiegeFar() {
  const c = new PixelCanvas(BG_W, BG_H, { wrapX: true, wrapY: false });
  // Deep dusk emerald-indigo sky fading into atmospheric misty teal & subtle warm dusk glow
  const skyRamp = [
    '#050b16',
    '#081322',
    '#0d1f30',
    '#122d3c',
    '#193d44',
    '#244e4a',
    '#395c4a',
    '#526045',
    '#29403b',
  ];
  c.ditherGradV(0, 128, skyRamp);
  c.rect(0, 128, BG_W, BG_H - 128, '#10211c');

  // Early twilight stars & crescent moon at (66, 28)
  const rng = mulberry32(8111);
  for (let i = 0; i < 42; i++) {
    const sx = Math.floor(rng() * BG_W);
    const sy = Math.floor(rng() * 58);
    c.px(sx, sy, rng() > 0.5 ? '#e0f2fe' : '#fef3c7', Math.round(90 + (1 - sy / 60) * 145));
  }
  // Crescent moon
  c.ditherGlow(66, 28, 16, 16, '#99f6e4', 52);
  for (let dy = -9; dy <= 9; dy++) {
    for (let dx = -9; dx <= 9; dx++) {
      if (Math.hypot(dx, dy) <= 8.5 && Math.hypot(dx - 3.6, dy + 1.2) > 7.4) {
        c.px(66 + dx, 28 + dy, dx < -2 ? '#fef9c3' : '#cbd5e1');
      }
    }
  }

  // Far misty craggy alpine mountain range (sharp jagged highland peaks, seamless periodic!)
  const farPeakY = (x) => {
    const a = (x / BG_W) * Math.PI * 2;
    const peak1 = Math.max(0, 1 - Math.abs(Math.sin((a - 0.65) * 0.5)) * 4.2) * 34;
    const peak2 = Math.max(0, 1 - Math.abs(Math.sin((a - 2.35) * 0.5)) * 3.8) * 26;
    const peak3 = Math.max(0, 1 - Math.abs(Math.sin((a - 4.7) * 0.5)) * 4.6) * 24;
    const crags = Math.sin(a * 5 + 0.4) * 3.5 + Math.cos(a * 9 - 0.2) * 1.8;
    return Math.round(92 - peak1 - peak2 - peak3 - crags);
  };
  for (let x = 0; x < BG_W; x++) {
    const ridgeY = farPeakY(x);
    const nextY = farPeakY((x + 1) % BG_W);
    for (let y = ridgeY; y < 142; y++) {
      const f = clamp((y - ridgeY) / 42, 0, 1);
      const col = ditherRampColor(x, y, f, ['#132b36', '#16343c', '#1e4347', '#295452']);
      c.px(x, y, col);
    }
    if (nextY < ridgeY) {
      c.px(x, ridgeY, '#396b6e');
      c.px(x, ridgeY + 1, '#264f54');
    }
  }

  // Mid-distance highland pine ridge + broad rocky bastion crag at x=224
  for (let x = 0; x < BG_W; x++) {
    const a = (x / BG_W) * Math.PI * 2;
    const dxCrag = Math.min(Math.abs(x - 224), BG_W - Math.abs(x - 224));
    const cragLift = dxCrag < 48 ? Math.pow(Math.cos((dxCrag / 48) * Math.PI * 0.5), 0.72) * 24 : 0;
    const baseRidge =
      110 -
      Math.sin(a - 1.1) * 12 -
      Math.cos(a * 2 + 0.5) * 8 -
      Math.sin(a * 4 + 0.2) * 3 -
      cragLift;
    const pineTooth = dxCrag > 34 ? Math.round(((x * 7) % 5 === 0 ? 3 : (x * 7) % 5 === 2 ? 2 : 0)) : 0;
    const ridgeY = Math.round(baseRidge - pineTooth);

    for (let y = ridgeY; y < BG_H; y++) {
      const f = clamp((y - ridgeY) / 46, 0, 1);
      const col = ditherRampColor(x, y, f, ['#0d2422', '#112e29', '#163830', '#0e2420']);
      c.px(x, y, col);
    }
  }

  // Distant Stone Citadel Bastion anchored deeply into craggy granite cliffs at x=224!
  const cx = 224;
  const cy = 94;
  // Rugged rocky cliff escarpment firmly supporting all 3 bastion towers & blending seamlessly into hillside
  c.poly(
    [
      [cx - 42, cy + 36],
      [cx - 32, cy + 3],
      [cx - 26, cy - 1],
      [cx + 28, cy - 1],
      [cx + 35, cy + 5],
      [cx + 46, cy + 36],
    ],
    '#0e201f'
  );
  // Soft dither fade at bottom of rocky crag into hillside
  for (let y = cy + 20; y <= cy + 38; y++) {
    const f = clamp((y - (cy + 20)) / 18, 0, 1);
    for (let x = cx - 46; x <= cx + 46; x++) {
      if (f > bayerAt(x, y)) c.px(x, y, '#102924');
    }
  }
  c.poly(
    [
      [cx - 30, cy + 16],
      [cx - 26, cy],
      [cx - 6, cy + 2],
      [cx - 12, cy + 18],
    ],
    '#192e36'
  );
  // Main curtain wall & battlements extending cleanly into cliff rock
  c.rect(cx - 26, cy - 10, 52, 22, '#131f26');
  c.rect(cx - 26, cy - 10, 52, 2, '#2d444f');
  for (let mx = cx - 26; mx <= cx + 24; mx += 4) {
    c.rect(mx, cy - 13, 2, 3, '#1d2e38');
    c.px(mx, cy - 13, '#3c5866');
  }
  // Left & right flanking keep towers anchored solidly into the granite crag
  const towers = [
    { x: cx - 22, w: 12, h: 24, beacon: true },
    { x: cx - 2, w: 16, h: 32, beacon: false },
    { x: cx + 20, w: 12, h: 22, beacon: true },
  ];
  for (const t of towers) {
    const hw = Math.floor(t.w / 2);
    c.rect(t.x - hw, cy - t.h, t.w, t.h + 14, '#142029');
    c.rect(t.x - hw, cy - t.h, 2, t.h + 10, '#293e4a');
    // Crenellations
    for (let mx = t.x - hw; mx <= t.x + hw - 2; mx += 3) {
      c.rect(mx, cy - t.h - 3, 2, 3, '#1e303b');
      c.px(mx, cy - t.h - 3, '#446373');
    }
    // Tall spire on central keep
    if (!t.beacon) {
      c.poly(
        [
          [t.x - hw - 1, cy - t.h - 2],
          [t.x, cy - t.h - 15],
          [t.x + hw + 1, cy - t.h - 2],
        ],
        '#172530'
      );
      c.line(t.x - hw - 1, cy - t.h - 2, t.x, cy - t.h - 15, '#3b5766', 1);
      // Warm glowing keep windows
      c.rect(t.x - 3, cy - t.h + 7, 2, 4, '#fbbf24');
      c.rect(t.x + 2, cy - t.h + 7, 2, 4, '#f59e0b');
      c.rect(t.x - 1, cy - t.h + 16, 2, 4, '#fbbf24');
    }
    // Warm blazing watchfire beacons on flanking towers!
    if (t.beacon) {
      const fy = cy - t.h - 5;
      c.ditherGlow(t.x, fy, 15, 13, '#f97316', 92);
      c.ditherGlow(t.x, fy, 8, 7, '#fbbf24', 120);
      c.rect(t.x - 2, fy + 1, 4, 2, '#dc2626');
      c.rect(t.x - 1, fy - 1, 3, 3, '#fbbf24');
      c.px(t.x, fy - 2, '#fef9c3');
    }
  }

  // Valley mist blanket hugging lower slopes
  for (let y = 114; y < 168; y++) {
    const f = 1 - Math.abs(y - 134) / 26;
    if (f <= 0) continue;
    for (let x = 0; x < BG_W; x++) {
      const wisp = tileNoise2D(x / 18, y / 10, 18, 6, 309);
      const s = f * wisp * 0.78;
      if (s > bayerAt(x, y)) {
        c.px(x, y, s > 0.45 ? '#356661' : '#244a48', 110);
      }
    }
  }

  return c;
}

function buildSiegeMid() {
  const c = new PixelCanvas(BG_W, BG_H, { wrapX: true, wrapY: false });

  // Back shadowed evergreen ridge canopy
  const backPal = { trunk: '#101d18', dark: '#0b1e19', mid: '#123026', hi: '#1f4d3b' };
  const rng1 = mulberry32(5521);
  for (let x = 4; x < BG_W; x += 10) {
    const h = 30 + Math.floor(rng1() * 22);
    const hw = 8 + Math.floor(rng1() * 5);
    const baseY = 148 + Math.floor(Math.sin((x / BG_W) * Math.PI * 2) * 5);
    drawBgPine(c, x, baseY, h, hw, backPal, 500 + x);
  }
  c.rect(0, 139, BG_W, 41, '#0c201a');

  // Ruined Medieval Watchtower Silhouettes emerging from forest canopy
  const drawRuinedTower = (cx, baseY, w, h, hasTorch) => {
    const hw = Math.floor(w / 2);
    const topY = baseY - h;
    // Jagged ruined top masonry
    for (let y = topY; y <= baseY; y++) {
      for (let dx = -hw; dx <= hw; dx++) {
        // Broken right-side ruin cutout near top
        if (y < topY + 12 && dx > 2 && y - topY < (dx - 2) * 1.6) continue;
        let col = '#17232b';
        if (dx < -hw + 3) col = '#2a3e4a';
        else if (dx > hw - 3) col = '#0d151a';
        else if ((y % 6 === 0) || ((dx + Math.floor(y / 6) * 4) % 8 === 0)) col = '#0e171c';
        c.px(cx + dx, y, col);
      }
    }
    // Surviving merlons on left half
    c.rect(cx - hw, topY - 4, 4, 4, '#243640');
    c.rect(cx - hw + 6, topY - 4, 4, 4, '#1b2a33');
    c.px(cx - hw, topY - 4, '#415e6e');
    // Creeping woodland ivy draping off masonry
    for (let i = 0; i < 6; i++) {
      const ix = cx - hw + 2 + i * 3;
      const ilen = 6 + ((i * 7) % 14);
      c.rect(ix, topY + 3, 2, ilen, '#153b28');
      c.px(ix, topY + 4, '#266341');
    }
    // Embrasure slit
    c.rect(cx - 2, topY + 16, 3, 9, '#080e12');
    if (hasTorch) {
      c.ditherGlow(cx - 1, topY + 20, 11, 10, '#f97316', 90);
      c.rect(cx - 1, topY + 18, 2, 5, '#fbbf24');
      c.px(cx, topY + 19, '#fef9c3');
    }
  };

  drawRuinedTower(78, 152, 22, 62, true);
  drawRuinedTower(256, 156, 18, 48, false);

  // Drifting horizontal twilight mist wisps between back & front canopies
  for (let y = 112; y < 156; y++) {
    for (let x = 0; x < BG_W; x++) {
      const n = tileFbm(x / 22, y / 10, 14, 6, 2, 619);
      const band = 1 - Math.abs(y - 134) / 22;
      const v = clamp(band * n * 1.1 - 0.25, 0, 1);
      if (v > bayerAt(x, y) * 0.9) {
        c.px(x, y, v > 0.4 ? '#5a998f' : '#366963', Math.round(70 + v * 75));
      }
    }
  }

  // Closer richer shadowed evergreen ridge canopy
  const frontPal = { trunk: '#121814', dark: '#081612', mid: '#0e261e', hi: '#1b4734' };
  const rng2 = mulberry32(7733);
  for (let x = 2; x < BG_W; x += 13) {
    const h = 24 + Math.floor(rng2() * 24);
    const hw = 8 + Math.floor(rng2() * 5);
    const baseY = 172 + Math.floor(Math.cos((x / BG_W) * Math.PI * 2 + 1) * 6);
    drawBgPine(c, x, baseY, h, hw, frontPal, 900 + x);
  }
  c.rect(0, 162, BG_W, 18, '#081612');

  return c;
}

function buildSiegeNear() {
  const c = new PixelCanvas(BG_W, BG_H, { wrapX: true, wrapY: false });

  // Atmospheric foreground framing pine silhouettes (tall on edges, lower undulating canopy across bottom)
  const nearPinePal = { trunk: '#0f1311', dark: '#050d0b', mid: '#091914', hi: '#1a4030' };
  drawBgPine(c, 16, 179, 92, 22, nearPinePal, 1201);
  drawBgPine(c, 44, 179, 54, 15, nearPinePal, 1202);
  drawBgPine(c, 286, 179, 64, 17, nearPinePal, 1203);
  drawBgPine(c, 308, 179, 86, 20, nearPinePal, 1204);
  drawBgPine(c, 146, 179, 40, 13, nearPinePal, 1205);
  drawBgPine(c, 172, 179, 34, 11, nearPinePal, 1206);

  // Foreground mossy boulder contours & woodland undergrowth along y=154..179
  const boulders = [
    [68, 172, 20, 11],
    [98, 175, 16, 9],
    [198, 171, 24, 13],
    [232, 175, 18, 10],
    [320, 174, 22, 11],
  ];
  for (const [bx, by, rx, ry] of boulders) {
    // Sculpted boulder stone
    for (let dy = -ry; dy <= ry; dy++) {
      for (let dx = -rx; dx <= rx; dx++) {
        const nx = dx / rx;
        const ny = dy / ry;
        if (nx * nx + ny * ny > 1) continue;
        let col = '#111c1f';
        if (ny < -0.35 && nx < 0.35) col = '#1e3236';
        else if (ny > 0.3 || nx > 0.4) col = '#080e10';
        // Lush emerald moss cap along boulder top
        if (ny < -0.42 + Math.sin(dx * 0.45) * 0.14) {
          col = nx < 0 ? '#276b40' : '#17472b';
          if (ny < -0.72 && nx < 0.15) col = '#3d9658';
        }
        c.px(bx + dx, by + dy, col);
      }
    }
  }

  // Dark mossy woodland floor strip with fern fronds
  c.rect(0, 173, BG_W, 7, '#06100d');
  for (let x = 8; x < BG_W; x += 18) {
    const fy = 172;
    c.line(x, fy, x - 5, fy - 7, '#164028', 1);
    c.line(x, fy, x + 5, fy - 6, '#1f5736', 1);
    c.line(x, fy, x - 1, fy - 9, '#2e7848', 1);
  }

  // Warm Golden Firefly Specks drifting through the dusk forest!
  const rng = mulberry32(31415);
  for (let i = 0; i < 32; i++) {
    const fx = Math.floor(rng() * BG_W);
    const fy = 46 + Math.floor(rng() * 118);
    const big = rng() > 0.62;
    c.ditherGlow(fx, fy, big ? 5 : 3, big ? 5 : 3, '#f59e0b', big ? 115 : 85);
    c.px(fx, fy, big ? '#fef9c3' : '#fde047', 245);
    if (big) {
      c.px(fx + 1, fy, '#fbbf24', 180);
      c.px(fx, fy + 1, '#fbbf24', 180);
    }
  }

  return c;
}

// ============================================================================
// TILE ATLAS HELPERS
// ============================================================================
function paintAshlarCourses(t, courses, pal, seed = 10) {
  t.fill(pal.mortar);
  let y = 0;
  for (let r = 0; r < courses.length; r++) {
    const { h, splits } = courses[r];
    for (let s = 0; s < splits.length; s++) {
      const x0 = splits[s];
      const x1 = s + 1 < splits.length ? splits[s + 1] : 32 + splits[0];
      const bw = x1 - x0;
      const tone = hash2i(s, r, seed);
      const body = tone > 0.66 ? pal.midHi : tone < 0.33 ? pal.midLo : pal.mid;
      for (let dy = 1; dy < h; dy++) {
        for (let dx = 1; dx < bw; dx++) {
          let col = body;
          if (dy === 1) col = pal.hi;
          else if (dx === 1) col = dy === 2 ? pal.hi : pal.edgeHi;
          else if (dy === h - 1 || dx === bw - 1) col = pal.lo;
          else {
            const grit = hash2i((x0 + dx) & 31, (y + dy) & 31, seed + 41);
            if (grit > 0.93) col = pal.edgeHi;
            else if (grit < 0.06) col = pal.lo;
          }
          t.px(x0 + dx, y + dy, col);
        }
      }
      // Subtle top-left corner specular glint pixel
      t.px(x0 + 1, y + 1, pal.spec || pal.hi);
    }
    y += h;
  }
}

// ============================================================================
// ATLAS 1: TILES-CITADEL (256x64 = 8 cols x 2 rows of 32x32)
// ============================================================================
function buildCitadelTiles() {
  const gothicPal = {
    mortar: '#0b0914',
    lo: '#1b162b',
    midLo: '#26203b',
    mid: '#312a4a',
    midHi: '#3d345c',
    edgeHi: '#4f4573',
    hi: '#64598c',
    spec: '#877bb3',
  };
  const gothicCourses = [
    { h: 8, splits: [0, 14, 24] },
    { h: 8, splits: [6, 20] },
    { h: 8, splits: [2, 16, 26] },
    { h: 8, splits: [10, 22] },
  ];

  // [0, 0] Gothic carved stone wall body (seamless X & Y)
  const tile00 = new PixelCanvas(TILE, TILE, { wrapX: true, wrapY: true });
  paintAshlarCourses(tile00, gothicCourses, gothicPal, 101);
  // Subtle carved hairline cracks
  tile00.px(18, 10, '#0b0914');
  tile00.px(19, 11, '#0b0914');
  tile00.px(19, 12, '#0b0914');
  tile00.px(20, 12, '#4f4573');
  tile00.px(7, 26, '#0b0914');
  tile00.px(8, 27, '#0b0914');

  // [1, 0] Gothic wall beveled top-cap (highlight lip + mossy mortar + Gothic moulding)
  const tile10 = new PixelCanvas(TILE, TILE, { wrapX: true, wrapY: false });
  paintAshlarCourses(tile10, gothicCourses, gothicPal, 109);
  // Crisp dark top outline & bright beveled cornice lip (y=0..8)
  tile10.rect(0, 0, 32, 1, '#090712');
  tile10.rect(0, 1, 32, 1, '#9f93cc');
  tile10.rect(0, 2, 32, 2, '#6f639c');
  tile10.rect(0, 4, 32, 2, '#483f69');
  tile10.rect(0, 6, 32, 2, '#211c33');
  // Carved Gothic dentil blocks along underside of cornice (y=7..9)
  for (let x = 0; x < 32; x += 4) {
    tile10.rect(x, 7, 2, 3, '#574c7d');
    tile10.px(x, 7, '#877bb3');
    tile10.rect(x + 2, 7, 2, 3, '#100d1c');
  }
  tile10.rect(0, 10, 32, 1, '#0b0914');
  // Mossy emerald-teal mortar crevices & tufts tucked beneath the cornice
  const mossSpots = [
    [3, 1, 5, 2],
    [13, 1, 4, 2],
    [24, 1, 6, 2],
    [5, 8, 4, 4],
    [20, 9, 5, 4],
  ];
  for (const [mx, my, mw, mh] of mossSpots) {
    for (let dy = 0; dy < mh; dy++) {
      for (let dx = 0; dx < mw; dx++) {
        if ((dx + dy) % 3 === 2 && dy === mh - 1) continue;
        tile10.px(mx + dx, my + dy, dy === 0 ? '#348c65' : dy === 1 ? '#1f6349' : '#123d30');
      }
    }
  }

  // [2, 0] Foundry iron-riveted dark steel wall body (seamless X & Y)
  const tile20 = new PixelCanvas(TILE, TILE, { wrapX: true, wrapY: true });
  tile20.fill('#0b0d14');
  const plates = [
    [0, 0, 16, 16],
    [16, 0, 16, 16],
    [8, 16, 16, 16],
    [24, 16, 16, 16],
  ];
  for (let i = 0; i < plates.length; i++) {
    const [px, py, pw, ph] = plates[i];
    const base = i % 2 === 0 ? '#232838' : '#1e2330';
    tile20.bevelBlock(px, py, pw, ph, base, '#49536e', '#12151f', '#0a0c12');
    // Subtle diagonal forged steel sheen
    for (let d = 3; d < 12; d++) {
      tile20.px(px + d, py + 3, '#333b52');
      if (d < 9) tile20.px(px + d, py + 4, '#2b3245');
    }
    // Warm subtle rust/foundry patina near bottom edge
    tile20.rect(px + 2, py + ph - 3, pw - 4, 1, '#3b2420', 140);
    // 4 Corner steel rivets
    const rivets = [
      [px + 3, py + 3],
      [px + pw - 4, py + 3],
      [px + 3, py + ph - 4],
      [px + pw - 4, py + ph - 4],
    ];
    for (const [rx, ry] of rivets) {
      tile20.px(rx, ry, '#94a3b8');
      tile20.px(rx + 1, ry + 1, '#0c0e14');
    }
  }

  // [3, 0] Foundry wall brass-trimmed top-cap (seamless X)
  const tile30 = new PixelCanvas(TILE, TILE, { wrapX: true, wrapY: false });
  tile30.blit(tile20, 0, 0);
  // Heavy antique brass bolted flange along top y=0..9
  tile30.rect(0, 0, 32, 1, '#1a0e04');
  tile30.rect(0, 1, 32, 1, '#fde07a');
  tile30.rect(0, 2, 32, 2, '#d98a22');
  tile30.rect(0, 4, 32, 3, '#9a5410');
  tile30.rect(0, 7, 32, 2, '#5c2f08');
  tile30.rect(0, 9, 32, 1, '#0c0a10');
  // Brass rivets & vertical plate notches every 8px
  for (let x = 0; x < 32; x += 8) {
    tile30.rect(x, 1, 1, 8, '#3b1e05');
    tile30.rect(x + 1, 2, 1, 6, '#f5c242');
    tile30.rect(x + 4, 4, 2, 2, '#fde07a');
    tile30.px(x + 5, 5, '#4a2506');
  }

  // [4, 0] One-way ornamental brass grate platform (open lattice bars + rivets, seamless X)
  const tile40 = new PixelCanvas(TILE, TILE, { wrapX: true, wrapY: false });
  // Top walking rail (y=0..5)
  tile40.rect(0, 0, 32, 1, '#1c0f04');
  tile40.rect(0, 1, 32, 1, '#fef08a');
  tile40.rect(0, 2, 32, 2, '#e09124');
  tile40.rect(0, 4, 32, 1, '#85460c');
  tile40.rect(0, 5, 32, 1, '#1c0f04');
  // Rivets on top rail
  for (let x = 2; x < 32; x += 8) {
    tile40.px(x, 2, '#ffffff');
    tile40.px(x + 1, 3, '#5c2f08');
  }
  // Open Gothic X-lattice & vertical grate bars (y=6..15, transparent air between!)
  for (let gx = 0; gx < 32; gx += 8) {
    // Vertical forged brass post
    tile40.rect(gx, 6, 2, 10, '#9a5410');
    tile40.rect(gx, 6, 1, 10, '#f5c242');
    // Diagonal filigree criss-cross inside each 8px bay
    for (let k = 0; k < 6; k++) {
      tile40.px(gx + 2 + k, 6 + k, k < 3 ? '#d98a22' : '#9a5410');
      tile40.px(gx + 7 - k, 6 + k, k < 3 ? '#b86814' : '#783b0a');
    }
    // Central filigree diamond boss
    tile40.rect(gx + 4, 9, 2, 2, '#facc15');
    tile40.px(gx + 4, 9, '#fef9c3');
  }
  // Lower ornate rail + gothic underside finial teeth (y=15..19)
  tile40.rect(0, 15, 32, 1, '#1c0f04');
  tile40.rect(0, 16, 32, 2, '#9a5410');
  tile40.rect(0, 16, 32, 1, '#d98a22');
  tile40.rect(0, 18, 32, 1, '#1c0f04');
  for (let x = 4; x < 32; x += 8) {
    tile40.rect(x, 19, 2, 2, '#85460c');
    tile40.px(x, 19, '#e09124');
    tile40.px(x, 21, '#1c0f04');
    tile40.px(x + 1, 21, '#1c0f04');
  }

  // [5, 0] Violet glowing phase-gate energy pillar with carved runes (seamless Y)
  const tile50 = new PixelCanvas(TILE, TILE, { wrapX: false, wrapY: true });
  // Outer carved dark amethyst stone-iron frame rails (x=2..6 and x=25..29)
  tile50.rect(2, 0, 28, 32, '#140b24');
  tile50.rect(3, 0, 4, 32, '#2b194d');
  tile50.rect(4, 0, 1, 32, '#5c369e');
  tile50.rect(25, 0, 4, 32, '#2b194d');
  tile50.rect(26, 0, 1, 32, '#46287d');
  // Carved frame notches every 8px
  for (let y = 0; y < 32; y += 8) {
    tile50.rect(3, y, 4, 2, '#0e071a');
    tile50.rect(25, y, 4, 2, '#0e071a');
    tile50.px(5, y + 3, '#c084fc');
    tile50.px(26, y + 3, '#c084fc');
  }
  // Pulsing violet-magenta phase energy core (x=7..24)
  for (let y = 0; y < 32; y++) {
    const wave = Math.sin((y / 32) * Math.PI * 2) * 1.4;
    for (let x = 7; x <= 24; x++) {
      const dist = Math.abs(x - (15.5 + wave));
      const t = clamp(1 - dist / 9.5, 0, 1);
      const col = ditherRampColor(x, y, t, ['#2e1065', '#581c87', '#7e22ce', '#a855f7', '#d8b4fe', '#faf5ff']);
      tile50.px(x, y, col);
    }
  }
  // Crisp glowing geometric phase-runes etched down the center
  const drawRuneDiamond = (cy) => {
    tile50.line(15, cy - 5, 19, cy, '#ffffff', 1);
    tile50.line(19, cy, 15, cy + 5, '#ffffff', 1);
    tile50.line(15, cy + 5, 11, cy, '#f5d0fe', 1);
    tile50.line(11, cy, 15, cy - 5, '#f5d0fe', 1);
    tile50.rect(15, cy - 1, 2, 2, '#ffffff');
  };
  drawRuneDiamond(8);
  drawRuneDiamond(24);
  tile50.rect(15, 0, 2, 32, '#faf5ff', 175);
  // Crisp outer 1px borders
  tile50.rect(1, 0, 1, 32, '#090512');
  tile50.rect(30, 0, 1, 32, '#090512');

  // [6, 0] & [7, 0] Animated stone wall torch sconce frame A & B
  const buildTorch = (frameB) => {
    const t = new PixelCanvas(TILE, TILE);
    // Warm subtle pixel-dithered aura behind flame
    t.ditherGlow(16, 10, 11, 10, '#f97316', 78);
    // Carved stone wall backplate
    t.rect(12, 16, 8, 12, '#352f4d');
    t.rect(13, 17, 6, 10, '#4c446e');
    t.rect(13, 17, 6, 1, '#786ea3');
    // Wrought-iron bracket & torch cup
    t.rect(11, 17, 10, 3, '#272a3b');
    t.rect(12, 17, 8, 1, '#585e7a');
    t.rect(14, 20, 4, 9, '#1f2230');
    t.rect(15, 20, 1, 8, '#4b5069');
    // Torch fuel cup with brass ring
    t.rect(11, 14, 10, 3, '#85460c');
    t.rect(12, 14, 8, 1, '#f5c242');
    t.rect(13, 13, 6, 2, '#7f1d1d');
    // Multi-layered lively pixel flame (distinct dynamic motion between A & B!)
    const lean = frameB ? 2 : -1;
    t.ellipse(16, 11, frameB ? 4.8 : 4.2, 4.0, '#dc2626');
    t.ellipse(16 + (frameB ? 1 : -0.5), 9, 3.3, frameB ? 4.2 : 3.8, '#f97316');
    t.poly(
      [
        [12, 11],
        [16 + lean, frameB ? 1 : 3],
        [20, 11],
      ],
      '#f97316'
    );
    t.ellipse(16 + (frameB ? 0.5 : -0.5), 10, 2.5, 3.0, '#fbbf24');
    t.poly(
      [
        [14, 11],
        [16 + (frameB ? 1 : -1), frameB ? 3 : 5],
        [18, 11],
      ],
      '#fde047'
    );
    t.rect(15, 10, 2, 3, '#fef9c3');
    t.px(16, 9, '#ffffff');
    // Rising glowing ember sparks
    if (!frameB) {
      t.px(11, 5, '#fbbf24');
      t.px(20, 4, '#f97316');
      t.px(13, 2, '#fde047');
    } else {
      t.px(13, 1, '#fef08a');
      t.px(21, 5, '#fbbf24');
      t.px(19, 2, '#f97316');
    }
    t.applyOutline('#0a0714', 185);
    return t;
  };
  const tile60 = buildTorch(false);
  const tile70 = buildTorch(true);

  // [0, 1] Dark recessed cathedral interior brick backdrop tile (seamless X & Y, low-contrast!)
  const tile01 = new PixelCanvas(TILE, TILE, { wrapX: true, wrapY: true });
  const backdropPal = {
    mortar: '#080610',
    lo: '#0f0c1c',
    midLo: '#141024',
    mid: '#18132b',
    midHi: '#1d1733',
    edgeHi: '#231c3d',
    hi: '#292147',
    spec: '#2f2652',
  };
  paintAshlarCourses(tile01, gothicCourses, backdropPal, 202);

  // [1, 1] Cracked weathered gothic stone alt (seamless X & Y)
  const tile11 = new PixelCanvas(TILE, TILE, { wrapX: true, wrapY: true });
  paintAshlarCourses(tile11, gothicCourses, gothicPal, 115);
  // Dramatic jagged fissure crack + highlight edge + chipped mortar + moss wisp
  const crackPts = [
    [5, 2],
    [7, 5],
    [10, 7],
    [11, 11],
    [15, 14],
    [14, 18],
    [18, 22],
    [22, 24],
    [25, 28],
  ];
  for (let i = 0; i < crackPts.length - 1; i++) {
    tile11.line(crackPts[i][0], crackPts[i][1], crackPts[i + 1][0], crackPts[i + 1][1], '#080610', 1);
    tile11.line(crackPts[i][0] + 1, crackPts[i][1], crackPts[i + 1][0] + 1, crackPts[i + 1][1], '#5f5485', 1);
  }
  // Branch crack & moss speck
  tile11.line(15, 14, 21, 12, '#080610', 1);
  tile11.rect(9, 7, 3, 2, '#1f6349');
  tile11.px(10, 7, '#348c65');
  tile11.rect(21, 24, 3, 2, '#1f6349');

  // [2, 1] & [3, 1] Bubbling molten smelter lava surface frame A & B (seamless X)
  const buildLava = (phaseShift) => {
    const t = new PixelCanvas(TILE, TILE, { wrapX: true, wrapY: false });
    for (let x = 0; x < 32; x++) {
      const a = ((x + phaseShift) / 32) * Math.PI * 2;
      const surfY = Math.round(6 + Math.sin(a * 2) * 1.6 + Math.cos(a) * 0.8);
      for (let y = surfY; y < 32; y++) {
        const depth = y - surfY;
        const n = tileFbm((x + phaseShift) / 6, y / 6, 6, 6, 2, 412);
        let col = '#b91c1c';
        if (depth <= 1) col = '#fef9c3';
        else if (depth <= 3) col = n > 0.4 ? '#fde047' : '#fbbf24';
        else if (depth <= 6) col = n > 0.45 ? '#f97316' : '#ea580c';
        else {
          // Churning magma veins + dark cooled slag crust patches
          const heat = clamp(n * 1.25 - depth * 0.015, 0, 1);
          col = ditherRampColor(x, y, heat, ['#450a0a', '#7f1d1d', '#b91c1c', '#ea580c', '#f97316', '#fbbf24']);
        }
        t.px(x, y, col);
      }
    }
    // Blistering lava bubbles & popping sparks above surface
    const b1x = (8 + phaseShift) % 32;
    const b2x = (22 + phaseShift) % 32;
    t.ellipse(b1x, 5, 3.2, 2.2, '#f97316');
    t.ellipse(b1x, 4.5, 2.0, 1.3, '#fef08a');
    t.px(b1x, 1, '#fde047');
    t.ellipse(b2x, 16, 3.5, 2.2, '#fbbf24');
    t.px(b2x - 1, 15, '#fef9c3');
    t.px((b2x + 3) % 32, 2, '#f97316');
    return t;
  };
  const tile21 = buildLava(0);
  const tile31 = buildLava(16);

  // [4, 1] Gothic stained-glass inset panel (32x32)
  const tile41 = new PixelCanvas(TILE, TILE);
  tile41.fill('#181329');
  // Carved outer stone arch frame
  for (let y = 1; y < 31; y++) {
    const hw = y < 11 ? Math.round(11 * Math.sqrt((y) / 11)) : 11;
    tile41.rect(16 - hw - 2, y, 2, 1, '#4c426e');
    tile41.rect(16 + hw, y, 2, 1, '#2b2442');
    for (let dx = -hw; dx < hw; dx++) {
      const gx = 16 + dx;
      // Black leadwork frame & diamond lattice
      const isLead =
        dx === -hw ||
        dx === hw - 1 ||
        y === 30 ||
        y === 14 ||
        dx === 0 ||
        (gx + y) % 6 === 0 ||
        (gx - y + 64) % 6 === 0;
      if (isLead) {
        tile41.px(gx, y, '#0a0714');
      } else {
        // Jewel-toned stained glass rosette & diamonds
        const distCenter = Math.hypot(dx, y - 9);
        if (distCenter < 4.5) {
          tile41.px(gx, y, distCenter < 2.2 ? '#fef9c3' : '#fbbf24');
        } else if (y < 14) {
          tile41.px(gx, y, Math.abs(dx) < 5 ? '#c084fc' : '#7e22ce');
        } else {
          const checker = (Math.floor((gx + y) / 6) + Math.floor((gx - y + 64) / 6)) % 3;
          const col = checker === 0 ? '#f59e0b' : checker === 1 ? '#9333ea' : '#0ea5e9';
          tile41.px(gx, y, col);
          if (y % 6 === 2) tile41.px(gx, y, checker === 0 ? '#fef08a' : checker === 1 ? '#e9d5ff' : '#bae6fd');
        }
      }
    }
  }
  tile41.rectOutline(0, 0, 32, 32, '#0b0914');

  // [5, 1] Gothic pillar capital/trim (32x32)
  const tile51 = new PixelCanvas(TILE, TILE);
  // Wide stepped capital crown (y=0..10)
  tile51.bevelBlock(1, 0, 30, 5, '#3b3359', '#7d72a6', '#1b162b', '#0b0914');
  tile51.bevelBlock(3, 5, 26, 5, '#312a4a', '#64598c', '#181326', '#0b0914');
  // Carved gothic leaf/trefoil relief
  for (let x = 5; x <= 25; x += 5) {
    tile51.rect(x, 6, 3, 3, '#534978');
    tile51.px(x + 1, 6, '#8f83bd');
  }
  // Ornate antique brass collar band (y=10..13)
  tile51.rect(5, 10, 22, 4, '#85460c');
  tile51.rect(5, 10, 22, 1, '#fde07a');
  tile51.rect(5, 11, 22, 1, '#d98a22');
  tile51.rect(5, 13, 22, 1, '#1a0e04');
  // Fluted gothic column shaft (y=14..31)
  for (let y = 14; y < 32; y++) {
    for (let x = 7; x < 25; x++) {
      const flute = (x - 7) % 4;
      let col = '#2c2542';
      if (x === 7 || x === 24) col = '#0b0914';
      else if (flute === 1) col = '#534978';
      else if (flute === 2) col = '#3d345c';
      else if (flute === 3) col = '#1b162b';
      tile51.px(x, y, col);
    }
  }

  // [6, 1] Crimson & gold wall banner (32x32 transparent sprite with outline)
  const tile61 = new PixelCanvas(TILE, TILE);
  // Horizontal brass banner rod with decorative spherical finials
  tile61.rect(4, 3, 24, 2, '#b46214');
  tile61.rect(5, 3, 22, 1, '#fde07a');
  tile61.circle(4, 4, 2, '#d98a22');
  tile61.px(3, 3, '#fef9c3');
  tile61.circle(27, 4, 2, '#d98a22');
  tile61.px(26, 3, '#fef9c3');
  // Draped crimson velvet cloth body (y=5..28 with swallowtail notch at bottom!)
  for (let y = 5; y <= 28; y++) {
    for (let x = 8; x <= 23; x++) {
      // Swallowtail notch at bottom
      const dx = Math.abs(x - 15.5);
      if (y > 23 && dx < (y - 23) * 1.45) continue;
      // Draped vertical cloth folds
      const fold = Math.sin((x - 8) * 0.85);
      let col = fold > 0.35 ? '#dc2626' : fold < -0.35 ? '#7f1d1d' : '#b91c1c';
      // Gold embroidered border
      if (x === 9 || x === 22 || y === 6 || y === 22) col = y === 6 || x === 9 ? '#fbbf24' : '#d97706';
      tile61.px(x, y, col);
    }
  }
  // Golden embroidered clockwork-sun emblem in center
  tile61.circle(15.5, 14, 3.2, '#fbbf24');
  tile61.circle(15.5, 14, 1.8, '#991b1b');
  tile61.px(15, 14, '#fef08a');
  tile61.px(16, 14, '#fef08a');
  tile61.px(15, 10, '#fde047');
  tile61.px(15, 18, '#fde047');
  tile61.px(11, 14, '#fde047');
  tile61.px(20, 14, '#fde047');
  // Gold hem tassels
  tile61.rect(8, 28, 2, 2, '#fbbf24');
  tile61.rect(22, 28, 2, 2, '#fbbf24');
  tile61.applyOutline('#0a0714', 185);

  // [7, 1] Ornate cathedral flagstone floor (seamless X & Y)
  const tile71 = new PixelCanvas(TILE, TILE, { wrapX: true, wrapY: true });
  tile71.fill('#0d0a17');
  // Four beveled stone slabs
  const slabs = [
    [0, 0, 16, 16],
    [16, 0, 16, 16],
    [0, 16, 16, 16],
    [16, 16, 16, 16],
  ];
  for (let i = 0; i < slabs.length; i++) {
    const [sx, sy, sw, sh] = slabs[i];
    const base = i === 0 || i === 3 ? '#241e38' : '#1e1930';
    tile71.bevelBlock(sx, sy, sw, sh, base, '#413763', '#130f21', '#0b0814');
    // Subtle inner carved border groove
    tile71.rectOutline(sx + 3, sy + 3, sw - 6, sh - 6, '#181329');
  }
  // Ornate gilded brass corner diamond inlay at center & corners (tiles seamlessly!)
  const drawBrassDiamond = (cx, cy) => {
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const manh = Math.abs(dx) + Math.abs(dy);
        if (manh > 3) continue;
        const col = manh === 3 ? '#0b0814' : manh <= 1 ? '#f5be41' : dx + dy < 0 ? '#d98a22' : '#783b0a';
        tile71.px(cx + dx, cy + dy, col);
      }
    }
  };
  drawBrassDiamond(16, 16);
  drawBrassDiamond(0, 0);

  return [
    [tile00, tile10, tile20, tile30, tile40, tile50, tile60, tile70],
    [tile01, tile11, tile21, tile31, tile41, tile51, tile61, tile71],
  ];
}

// ============================================================================
// ATLAS 2: TILES-SIEGE (256x64 = 8 cols x 2 rows of 32x32)
// ============================================================================
function buildSiegeTiles() {
  const castlePal = {
    mortar: '#0c1117',
    lo: '#212b36',
    midLo: '#2f3c4a',
    mid: '#3e4e61',
    midHi: '#4b5d73',
    edgeHi: '#62768f',
    hi: '#7c92ad',
    spec: '#a6bad1',
  };
  const castleCourses = [
    { h: 8, splits: [0, 12, 22] },
    { h: 8, splits: [5, 18] },
    { h: 8, splits: [0, 10, 24] },
    { h: 8, splits: [7, 19] },
  ];

  // [0, 0] Medieval fortress ashlar stone wall body (seamless X & Y)
  const tile00 = new PixelCanvas(TILE, TILE, { wrapX: true, wrapY: true });
  paintAshlarCourses(tile00, castleCourses, castlePal, 301);
  // Subtle weathered granite crevices & dark outline depth
  tile00.px(14, 11, '#0c1117');
  tile00.px(15, 12, '#0c1117');
  tile00.px(16, 12, '#62768f');
  tile00.px(4, 26, '#0c1117');
  tile00.px(5, 27, '#0c1117');

  // [1, 0] Fortress wall crenellated battlement top-cap with dark emerald ivy/moss (seamless X)
  const tile10 = new PixelCanvas(TILE, TILE, { wrapX: true, wrapY: false });
  paintAshlarCourses(tile10, castleCourses, castlePal, 307);
  // Clear top embrasure notches to create authentic battlements (two merlons per 32px tile!)
  // Merlon 1: x=1..12, Merlon 2: x=17..28; Embrasures: x=0, 13..16, 29..31
  for (let y = 0; y < 6; y++) {
    for (const ex of [0, 13, 14, 15, 16, 29, 30, 31]) {
      tile10.clearPx(ex, y);
    }
  }
  // Sculpt sunlit dressed stone merlon caps
  for (const [mx0, mx1] of [
    [1, 12],
    [17, 28],
  ]) {
    tile10.rect(mx0, 0, mx1 - mx0 + 1, 1, '#0b1017');
    tile10.rect(mx0, 1, mx1 - mx0 + 1, 1, '#a6bad1');
    tile10.rect(mx0, 2, mx1 - mx0 + 1, 2, '#62768f');
    tile10.rect(mx0, 4, mx1 - mx0 + 1, 2, '#3e4e61');
    tile10.rect(mx0, 1, 1, 6, '#0b1017');
    tile10.rect(mx1, 1, 1, 6, '#0b1017');
  }
  // Embrasure sill ledges
  for (const sx of [13, 14, 15, 16, 29, 30, 31, 0]) {
    tile10.px(sx, 6, '#0b1017');
    tile10.px(sx, 7, '#8da4bf');
    tile10.px(sx, 8, '#4b5d73');
  }
  // Continuous beveled string-course ledge at y=10..11
  tile10.rect(0, 10, 32, 1, '#7c92ad');
  tile10.rect(0, 11, 32, 1, '#182029');
  // Draped dark emerald ivy & lush woodland moss cascading down battlements
  const ivyClusters = [
    [3, 1, 6, 3],
    [4, 4, 4, 8],
    [5, 12, 2, 5],
    [19, 1, 7, 3],
    [22, 4, 4, 10],
    [23, 14, 2, 6],
    [13, 7, 4, 4],
  ];
  for (const [ix, iy, iw, ih] of ivyClusters) {
    for (let dy = 0; dy < ih; dy++) {
      for (let dx = 0; dx < iw; dx++) {
        if (dy > 2 && ((dx + dy * 2) % 3 === 0)) continue;
        const col = dy === 0 ? '#38995a' : (dx + dy) % 2 === 0 ? '#1f6b3c' : '#114025';
        tile10.px(ix + dx, iy + dy, col);
      }
    }
  }
  tile10.px(4, 2, '#5cd682');
  tile10.px(21, 2, '#5cd682');

  // [2, 0] Fortress corner tower masonry cap (32x32 reinforced corner bastion)
  const tile20 = new PixelCanvas(TILE, TILE);
  tile20.bevelBlock(0, 0, 32, 32, '#354454', '#7c92ad', '#182029', '#0b1017');
  tile20.bevelBlock(4, 4, 24, 24, '#46576b', '#8da4bf', '#232e3a', '#0c1117');
  // Dressed masonry joints on outer turret rim
  for (let i = 8; i <= 24; i += 8) {
    tile20.rect(i, 1, 1, 3, '#0c1117');
    tile20.rect(i, 28, 1, 3, '#0c1117');
    tile20.rect(1, i, 3, 1, '#0c1117');
    tile20.rect(28, i, 3, 1, '#0c1117');
  }
  // Heavy riveted iron corner reinforcement brackets
  const brackets = [
    [2, 2],
    [25, 2],
    [2, 25],
    [25, 25],
  ];
  for (const [bx, by] of brackets) {
    tile20.rect(bx, by, 5, 5, '#1e2530');
    tile20.rect(bx + 1, by + 1, 3, 3, '#475569');
    tile20.px(bx + 1, by + 1, '#cbd5e1');
  }
  // Central antique-bronze citadel emblem plate
  tile20.circle(16, 16, 6.2, '#1a0f05');
  tile20.circle(16, 16, 5.2, '#85460c');
  tile20.circle(16, 16, 3.8, '#d98a22');
  tile20.circle(15, 15, 1.8, '#fde07a');
  // Touch of moss on corner edge
  tile20.rect(5, 24, 5, 3, '#1f6b3c');
  tile20.px(6, 24, '#38995a');

  // [3, 0] Mossy weathered cobblestone road tile (seamless X & Y)
  const tile30 = new PixelCanvas(TILE, TILE, { wrapX: true, wrapY: true });
  tile30.fill('#121a18');
  const cobbles = [
    [1, 1, 9, 7],
    [11, 1, 11, 7],
    [23, 1, 8, 7],
    [5, 9, 10, 7],
    [16, 9, 11, 7],
    [28, 9, 8, 7],
    [1, 17, 11, 7],
    [13, 17, 9, 7],
    [23, 17, 8, 7],
    [6, 25, 11, 6],
    [18, 25, 9, 6],
    [28, 25, 9, 6],
  ];
  const cobbleTones = ['#2c363a', '#354146', '#3d4a4f', '#283236'];
  for (let i = 0; i < cobbles.length; i++) {
    const [cx, cy, cw, ch] = cobbles[i];
    const base = cobbleTones[i % cobbleTones.length];
    for (let dy = 0; dy < ch; dy++) {
      for (let dx = 0; dx < cw; dx++) {
        // Round off the 4 corners for organic cobble silhouette
        const isCorner = (dx === 0 || dx === cw - 1) && (dy === 0 || dy === ch - 1);
        if (isCorner) continue;
        let col = base;
        if (dy === 0 || (dx === 0 && dy < ch - 1)) col = '#56666d';
        else if (dy === ch - 1 || dx === cw - 1) col = '#1d2529';
        else if (dy === 1 && dx === 1) col = '#6b7d85';
        tile30.px(cx + dx, cy + dy, col);
      }
    }
  }
  // Nestled emerald moss wisps in road crevices
  const roadMoss = [
    [10, 8],
    [11, 8],
    [10, 7],
    [22, 16],
    [23, 16],
    [22, 15],
    [4, 24],
    [5, 24],
    [17, 24],
  ];
  for (const [mx, my] of roadMoss) {
    tile30.px(mx, my, (mx + my) % 2 === 0 ? '#276e41' : '#184729');
  }

  // [4, 0] Rich forest meadow grass tile with pixel tufts & tiny wildflowers (seamless X & Y)
  const tile40 = new PixelCanvas(TILE, TILE, { wrapX: true, wrapY: true });
  const grassRamp = ['#112419', '#152c1e', '#1a3624', '#21422c'];
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const n = tileFbm(x / 8, y / 8, 4, 4, 2, 711);
      tile40.px(x, y, ditherRampColor(x, y, n, grassRamp));
    }
  }
  // Crisp pixel grass blade tufts
  const tufts = [
    [5, 7],
    [19, 5],
    [27, 13],
    [11, 18],
    [24, 24],
    [4, 27],
    [16, 29],
  ];
  for (const [tx, ty] of tufts) {
    tile40.px(tx, ty, '#0c1a12');
    tile40.px(tx + 1, ty, '#0c1a12');
    tile40.px(tx - 1, ty - 1, '#265436');
    tile40.px(tx, ty - 1, '#316b44');
    tile40.px(tx + 1, ty - 1, '#265436');
    tile40.px(tx, ty - 2, '#3d8254');
    tile40.px(tx + 2, ty - 2, '#316b44');
  }
  // Tiny delicate dusk wildflowers (subtle golden buttercup & pale starflower)
  tile40.px(9, 10, '#2a613c');
  tile40.px(9, 9, '#eab308');
  tile40.px(10, 9, '#fef08a');
  tile40.px(23, 19, '#2a613c');
  tile40.px(23, 18, '#cbd5e1');
  tile40.px(22, 18, '#94a3b8');

  // [5, 0] Detailed multi-layered pixel pine tree (32x32 transparent sprite with outline)
  const tile50 = new PixelCanvas(TILE, TILE);
  // Grounded soft oval shadow beneath base
  tile50.ellipse(16, 28, 9, 2.5, '#07100c', 175);
  // Grooved sturdy bark trunk
  tile50.rect(14, 22, 4, 7, '#452817');
  tile50.rect(14, 22, 2, 7, '#633a21');
  tile50.px(15, 23, '#7d4d2f');
  tile50.rect(13, 28, 6, 1, '#382012');
  // 4 lush serrated evergreen needle tiers (bottom -> top)
  const pineTiers = [
    { yTop: 15, yBot: 25, wTop: 4, wBot: 13 },
    { yTop: 10, yBot: 19, wTop: 3, wBot: 10 },
    { yTop: 5, yBot: 13, wTop: 2, wBot: 8 },
    { yTop: 1, yBot: 8, wTop: 0, wBot: 5 },
  ];
  for (let ti = 0; ti < pineTiers.length; ti++) {
    const tr = pineTiers[ti];
    for (let y = tr.yTop; y <= tr.yBot; y++) {
      const f = (y - tr.yTop) / Math.max(1, tr.yBot - tr.yTop);
      const half = Math.round(tr.wTop + (tr.wBot - tr.wTop) * f);
      for (let dx = -half; dx <= half; dx++) {
        // Serrated hanging bough notches on bottom row of each tier
        if (y === tr.yBot && Math.abs(dx) % 3 === 1) continue;
        let col = '#174a32';
        if (dx < -1 && f < 0.65) col = '#2a754c';
        if (dx < -half * 0.45 && f < 0.5) col = '#47a368';
        if (y === tr.yTop + 1 && dx <= 0) col = '#5ec27e';
        if (dx > half * 0.32 || f > 0.82) col = '#0c291e';
        if (dx > half * 0.62 && f > 0.55) col = '#091f17';
        tile50.px(16 + dx, y, col);
      }
    }
  }
  tile50.px(16, 1, '#79d996');
  tile50.applyOutline('#070d0a', 185);

  // [6, 0] Lush broad ancient forest tree sprite (32x32 transparent sprite with outline)
  const tile60 = new PixelCanvas(TILE, TILE);
  tile60.ellipse(16, 28, 10, 2.5, '#07100c', 175);
  // Wide gnarled ancient oak trunk & flared roots
  tile60.rect(13, 18, 6, 10, '#422716');
  tile60.rect(13, 18, 2, 10, '#6b4024');
  tile60.rect(14, 19, 1, 7, '#875433');
  tile60.rect(11, 26, 3, 3, '#52301b');
  tile60.rect(18, 26, 3, 3, '#331d10');
  // Multi-lobed broad oak foliage canopy (deep shadow -> mid -> dappled bright leaf clusters)
  const lobes = [
    [16, 13, 12, 8],
    [9, 14, 7, 6],
    [23, 14, 7, 6],
    [12, 8, 7, 5],
    [20, 8, 7, 5],
    [16, 6, 7, 4.5],
  ];
  // Base shadow silhouette
  for (const [lx, ly, rx, ry] of lobes) tile60.ellipse(lx, ly + 1.5, rx, ry, '#0c261b');
  // Rich mid foliage
  for (const [lx, ly, rx, ry] of lobes) tile60.ellipse(lx - 0.5, ly, rx - 1, ry - 0.8, '#1a4f34');
  // Sunlit emerald upper clusters
  const hiLobes = [
    [11, 7, 5, 3.5],
    [16, 5, 5.5, 3],
    [8, 12, 4.5, 3],
    [19, 8, 4.5, 3],
    [14, 11, 5, 3],
  ];
  for (const [lx, ly, rx, ry] of hiLobes) tile60.ellipse(lx, ly, rx, ry, '#2d7a4c');
  // Crisp dappled pixel leaf highlights on crown
  const leafDots = [
    [10, 5],
    [11, 5],
    [14, 3],
    [15, 3],
    [16, 4],
    [18, 6],
    [7, 10],
    [8, 10],
    [12, 9],
    [13, 9],
    [19, 7],
    [9, 6],
  ];
  for (const [lx, ly] of leafDots) tile60.px(lx, ly, '#5bbf75');
  tile60.px(14, 3, '#8ae09c');
  tile60.px(10, 5, '#8ae09c');
  tile60.applyOutline('#070d0a', 185);

  // [7, 0] Iron-banded crimson/amber alchemical explosive barrel (32x32 transparent sprite)
  const tile70 = new PixelCanvas(TILE, TILE);
  tile70.ellipse(16, 27, 8.5, 2.5, '#070a0d', 170);
  // Barrel bulging body (y=8..27)
  for (let y = 8; y <= 27; y++) {
    const t = (y - 17.5) / 10;
    const hw = Math.round(9 - t * t * 2.2);
    for (let dx = -hw; dx <= hw; dx++) {
      const x = 16 + dx;
      // Vertical stave grooves
      const isGroove = Math.abs(dx) === 3 || Math.abs(dx) === 7;
      let col = '#b91c1c';
      if (isGroove) col = '#5c1015';
      else if (dx < -hw + 3) col = '#ef4444';
      else if (dx < 0) col = '#dc2626';
      else if (dx > hw - 3) col = '#7f1d1d';
      tile70.px(x, y, col);
    }
  }
  // Barrel lid ellipse at top (y=7..10)
  tile70.ellipse(16, 8.5, 7, 2.2, '#7f1d1d');
  tile70.ellipse(16, 8.2, 5.5, 1.5, '#b91c1c');
  // Two riveted forged-iron hoop bands
  for (const hy of [12, 22]) {
    tile70.rect(7, hy, 18, 3, '#334155');
    tile70.rect(7, hy, 18, 1, '#94a3b8');
    tile70.rect(7, hy + 2, 18, 1, '#0f172a');
    for (const rx of [9, 13, 18, 22]) {
      tile70.px(rx, hy + 1, '#e2e8f0');
    }
  }
  // Glowing amber alchemical hazard diamond emblem on center front
  tile70.poly(
    [
      [16, 15],
      [20, 18],
      [16, 21],
      [12, 18],
    ],
    '#f59e0b'
  );
  tile70.rect(15, 17, 2, 2, '#fef08a');
  tile70.px(16, 17, '#ffffff');
  // Cork + sparking alchemical fuse on top!
  tile70.rect(15, 5, 2, 3, '#78350f');
  tile70.line(16, 5, 19, 3, '#d6b48a', 1);
  tile70.px(20, 2, '#f97316');
  tile70.px(20, 3, '#fde047');
  tile70.px(21, 2, '#ffffff');
  tile70.applyOutline('#08090f', 185);

  // [0, 1] Fortress courtyard flagstone floor (seamless X & Y)
  const tile01 = new PixelCanvas(TILE, TILE, { wrapX: true, wrapY: true });
  tile01.fill('#0f141a');
  const flags = [
    [0, 0, 18, 16],
    [18, 0, 14, 16],
    [0, 16, 12, 16],
    [12, 16, 20, 16],
  ];
  for (let i = 0; i < flags.length; i++) {
    const [fx, fy, fw, fh] = flags[i];
    const base = i % 2 === 0 ? '#26303a' : '#2c3742';
    tile01.bevelBlock(fx, fy, fw, fh, base, '#495966', '#192026', '#10151b');
    // Subtle organic weathered stone variation & hairline crack
    for (let dy = 3; dy < fh - 3; dy++) {
      for (let dx = 3; dx < fw - 3; dx++) {
        const g = hash2i((fx + dx) & 31, (fy + dy) & 31, 809 + i);
        if (g > 0.91) tile01.px(fx + dx, fy + dy, '#384652');
        else if (g < 0.08) tile01.px(fx + dx, fy + dy, '#1e272f');
      }
    }
  }
  tile01.line(6, 5, 10, 9, '#192026', 1);
  tile01.line(21, 21, 26, 25, '#192026', 1);
  // Small moss tuft in mortar corner
  tile01.rect(17, 15, 3, 2, '#1f5e37');
  tile01.px(18, 15, '#328550');

  // [1, 1] & [2, 1] Flaming stone brazier frame A & B (32x32 transparent sprites)
  const buildBrazier = (frameB) => {
    const t = new PixelCanvas(TILE, TILE);
    t.ditherGlow(16, 11, 12, 10, '#f97316', 78);
    // Ground shadow
    t.ellipse(16, 28, 9, 2.2, '#070a0d', 165);
    // Carved stone pedestal & stepped base
    t.rect(10, 25, 12, 4, '#334155');
    t.rect(10, 25, 12, 1, '#64748b');
    t.rect(12, 20, 8, 5, '#475569');
    t.rect(12, 20, 3, 5, '#64748b');
    // Wide iron & carved stone fire-bowl
    t.poly(
      [
        [7, 14],
        [25, 14],
        [22, 21],
        [10, 21],
      ],
      '#334155'
    );
    t.rect(7, 14, 18, 2, '#7c8ea3');
    t.rect(8, 16, 16, 2, '#1e293b');
    // Glowing coal bed
    t.rect(9, 13, 14, 2, '#991b1b');
    t.rect(11, 13, 10, 1, '#f97316');
    // Roaring multi-tongued fire!
    const sway = frameB ? 1 : -1;
    t.ellipse(16, 11, 6.2, 4.2, '#dc2626');
    t.poly(
      [
        [10, 13],
        [13 + sway, frameB ? 4 : 5],
        [16, 10],
        [18 + sway, frameB ? 2 : 3],
        [22, 13],
      ],
      '#f97316'
    );
    t.poly(
      [
        [12, 13],
        [15 + sway, frameB ? 5 : 6],
        [17, 10],
        [19 - sway, frameB ? 6 : 5],
        [20, 13],
      ],
      '#fbbf24'
    );
    t.ellipse(16, 11, 3, 2.4, '#fef08a');
    t.px(16, 10, '#ffffff');
    // Rising sparks
    if (!frameB) {
      t.px(11, 4, '#fbbf24');
      t.px(21, 5, '#f97316');
    } else {
      t.px(14, 2, '#fef08a');
      t.px(20, 3, '#fbbf24');
    }
    t.applyOutline('#080a10', 185);
    return t;
  };
  const tile11 = buildBrazier(false);
  const tile21 = buildBrazier(true);

  // [3, 1] Mossy ruined stone rubble / broken pillar prop (32x32 transparent sprite)
  const tile31 = new PixelCanvas(TILE, TILE);
  tile31.ellipse(16, 27, 12, 3, '#070c0c', 165);
  // Stepped broken column plinth + fluted shattered column drum
  tile31.bevelBlock(5, 23, 14, 4, '#2d3947', '#62768f', '#182029', '#0c1117');
  for (let y = 7; y <= 23; y++) {
    for (let x = 7; x <= 16; x++) {
      const topCut = 8 + Math.round((x - 7) * 0.65 + (x % 3 === 0 ? -1 : 1));
      if (y < topCut) continue;
      const flute = (x - 7) % 3;
      let col = '#3e4e61';
      if (y === topCut) col = '#9ab0c9';
      else if (flute === 0) col = '#62768f';
      else if (flute === 2) col = '#232e3a';
      tile31.px(x, y, col);
    }
  }
  // Fallen chiseled blocks & rubble pebbles beside pillar
  tile31.bevelBlock(16, 19, 10, 8, '#354454', '#6e839c', '#1c242e', '#0c1117');
  tile31.bevelBlock(19, 15, 7, 5, '#46576b', '#879db8', '#232e3a', '#0c1117');
  tile31.ellipse(26, 25, 3, 2, '#3e4e61');
  tile31.px(25, 24, '#7c92ad');
  // Draped woodland moss & vine accents
  tile31.rect(8, 13, 5, 3, '#1f6b3c');
  tile31.px(9, 13, '#42a362');
  tile31.rect(18, 19, 5, 3, '#1f6b3c');
  tile31.px(19, 19, '#42a362');
  tile31.applyOutline('#080c10', 185);

  // [4, 1] Steel spike trap prop (32x32 transparent sprite)
  const tile41 = new PixelCanvas(TILE, TILE);
  // Heavy iron trap plate
  tile41.bevelBlock(4, 5, 24, 23, '#1e2530', '#475569', '#0f131a', '#080b10');
  // Recessed dark pit slots
  tile41.rect(7, 8, 18, 17, '#0c1017');
  // Bronze warning corner bolts
  for (const [bx, by] of [
    [6, 7],
    [24, 7],
    [6, 24],
    [24, 24],
  ]) {
    tile41.rect(bx, by, 2, 2, '#d97706');
    tile41.px(bx, by, '#fef08a');
  }
  // 5 gleaming metallic triangular steel spikes!
  const spikes = [
    [11, 13],
    [21, 13],
    [16, 17],
    [11, 22],
    [21, 22],
  ];
  for (const [sx, sy] of spikes) {
    tile41.poly(
      [
        [sx - 3, sy + 2],
        [sx, sy - 6],
        [sx + 3, sy + 2],
      ],
      '#475569'
    );
    tile41.poly(
      [
        [sx - 3, sy + 2],
        [sx, sy - 6],
        [sx, sy + 2],
      ],
      '#cbd5e1'
    );
    tile41.px(sx, sy - 6, '#ffffff');
    tile41.px(sx - 1, sy - 4, '#f8fafc');
  }
  // Subtle glowing amber armed indicator dot
  tile41.rect(15, 23, 2, 2, '#f97316');
  tile41.px(15, 23, '#fef08a');
  tile41.applyOutline('#080a10', 185);

  // [5, 1] Emerald & gold siege banner (32x32 transparent sprite)
  const tile51 = new PixelCanvas(TILE, TILE);
  // Iron spear-pole & crossbar
  tile51.rect(15, 1, 2, 4, '#cbd5e1');
  tile51.px(15, 1, '#ffffff');
  tile51.rect(4, 4, 24, 2, '#475569');
  tile51.rect(5, 4, 22, 1, '#94a3b8');
  tile51.rect(4, 3, 2, 4, '#d97706');
  tile51.rect(26, 3, 2, 4, '#d97706');
  // Draped forest-emerald cloth tapering to pointed pennon
  for (let y = 6; y <= 29; y++) {
    const hw = y > 21 ? Math.max(0, Math.round(7.5 * (1 - (y - 21) / 8.5))) : 7.5;
    for (let dx = -Math.floor(hw); dx <= Math.floor(hw); dx++) {
      const x = 16 + dx;
      const fold = Math.sin((dx + 8) * 0.9);
      let col = fold > 0.35 ? '#10b981' : fold < -0.35 ? '#064e3b' : '#047857';
      // Gold trim border
      if (Math.abs(dx) >= Math.floor(hw) - 1 || y === 7) col = dx <= 0 ? '#fbbf24' : '#b45309';
      tile51.px(x, y, col);
    }
  }
  // Golden bastion shield crest in center
  tile51.rect(13, 11, 6, 6, '#d97706');
  tile51.rect(14, 12, 4, 4, '#fde047');
  tile51.rect(14, 17, 4, 2, '#b45309');
  tile51.rect(15, 13, 2, 2, '#065f46');
  tile51.applyOutline('#070d0a', 185);

  // [6, 1] Cracked fortress wall alt (seamless X & Y)
  const tile61 = new PixelCanvas(TILE, TILE, { wrapX: true, wrapY: true });
  paintAshlarCourses(tile61, castleCourses, castlePal, 319);
  const fCrack = [
    [22, 2],
    [19, 6],
    [16, 10],
    [17, 15],
    [12, 19],
    [9, 25],
    [6, 29],
  ];
  for (let i = 0; i < fCrack.length - 1; i++) {
    tile61.line(fCrack[i][0], fCrack[i][1], fCrack[i + 1][0], fCrack[i + 1][1], '#090e14', 1);
    tile61.line(fCrack[i][0] + 1, fCrack[i][1], fCrack[i + 1][0] + 1, fCrack[i + 1][1], '#7c92ad', 1);
  }
  // Creeping ivy tendril inside fracture
  tile61.rect(15, 10, 3, 3, '#1f6b3c');
  tile61.px(16, 10, '#42a362');
  tile61.rect(11, 19, 3, 2, '#164d2b');

  // [7, 1] Forest fern & stone cluster (32x32 transparent sprite)
  const tile71 = new PixelCanvas(TILE, TILE);
  tile71.ellipse(16, 26, 12, 3, '#070f0c', 165);
  // Radiating graceful emerald fern fronds behind rocks
  const fronds = [
    [16, 24, 5, 11],
    [16, 24, 10, 7],
    [16, 24, 17, 6],
    [16, 24, 24, 10],
    [16, 24, 27, 17],
    [16, 24, 4, 19],
  ];
  for (let i = 0; i < fronds.length; i++) {
    const [x0, y0, x1, y1] = fronds[i];
    tile71.line(x0, y0, x1, y1, i % 2 === 0 ? '#1b5c34' : '#267844', 2);
    // Tiny serrated leaflets along frond
    for (let s = 2; s <= 5; s++) {
      const lx = Math.round(x0 + ((x1 - x0) * s) / 6);
      const ly = Math.round(y0 + ((y1 - y0) * s) / 6);
      tile71.px(lx - 1, ly - 1, '#47a866');
      tile71.px(lx + 1, ly - 1, '#267844');
    }
  }
  // Smooth mossy woodland boulders in front
  tile71.ellipse(12, 23, 6.5, 4.5, '#2b3940');
  tile71.ellipse(11, 21.5, 4.5, 2.5, '#4c6069');
  tile71.ellipse(11, 20.5, 4, 1.5, '#2c7d48');
  tile71.ellipse(21, 24, 5.5, 3.8, '#233036');
  tile71.ellipse(20, 22.8, 3.5, 2, '#41545c');
  tile71.ellipse(20, 22, 3, 1.2, '#23693c');
  // Charming tiny golden woodland mushrooms!
  tile71.rect(16, 24, 1, 3, '#e2e8f0');
  tile71.rect(15, 23, 3, 2, '#f59e0b');
  tile71.px(16, 23, '#fef08a');
  tile71.applyOutline('#070d0a', 185);

  return [
    [tile00, tile10, tile20, tile30, tile40, tile50, tile60, tile70],
    [tile01, tile11, tile21, tile31, tile41, tile51, tile61, tile71],
  ];
}

// ============================================================================
// ATLAS 3: TILES-RUNESLINGER (256x64 = 8 cols x 2 rows of 32x32)
// ============================================================================
function buildRuneslingerTiles() {
  // Helper: Draw a 32x32 carved elemental rune obelisk (transparent sprite with crisp outline)
  const buildObelisk = (pal, style) => {
    const t = new PixelCanvas(TILE, TILE);
    // Soft arcane glow behind obelisk core
    t.ditherGlow(16, 13, 10, 11, pal.glow, 75);
    // Cast base shadow
    t.ellipse(16, 28, 9, 2.5, '#050712', 180);
    // Stepped ancient carved pedestal base (y=23..29)
    t.bevelBlock(7, 25, 18, 4, pal.baseDark, pal.baseHi, pal.shadow, pal.outline);
    t.bevelBlock(9, 22, 14, 4, pal.baseMid, pal.baseHi, pal.baseDark, pal.outline);
    // Tapered carved hexagonal monolith body (y=6..22)
    for (let y = 7; y <= 22; y++) {
      const f = (y - 7) / 15;
      const hw = Math.round(3.5 + f * 2.5);
      for (let dx = -hw; dx <= hw; dx++) {
        let col = pal.baseMid;
        if (dx <= -hw + 1) col = pal.baseHi;
        else if (dx >= hw - 1) col = pal.shadow;
        else if (dx < 0) col = pal.baseMid;
        else col = pal.baseDark;
        t.px(16 + dx, y, col);
      }
    }
    // Pyramidion pointed spire apex (y=2..7)
    t.poly(
      [
        [12, 7],
        [16, 2],
        [20, 7],
      ],
      pal.baseDark
    );
    t.poly(
      [
        [12, 7],
        [16, 2],
        [16, 7],
      ],
      pal.baseHi
    );
    t.px(16, 2, pal.spec);

    // Style-specific accents & glowing elemental runes!
    if (style === 'cyan') {
      // Arcane geometric diamond + vertical conduit runes
      t.rect(15, 7, 2, 14, pal.runeMid);
      t.px(16, 8, '#ffffff');
      t.px(14, 11, pal.runeHi);
      t.px(18, 11, pal.runeHi);
      t.rect(15, 10, 2, 3, pal.runeHi);
      t.px(13, 15, pal.runeMid);
      t.px(19, 15, pal.runeMid);
      t.rect(15, 14, 2, 2, '#ffffff');
      t.px(14, 18, pal.runeHi);
      t.px(18, 18, pal.runeHi);
    } else if (style === 'ember') {
      // Blazing flame crest + jagged molten rune cracks
      t.poly(
        [
          [14, 6],
          [16, 1],
          [18, 6],
        ],
        '#fbbf24'
      );
      t.px(16, 3, '#fef9c3');
      t.line(16, 8, 13, 13, pal.runeMid, 1);
      t.line(13, 13, 18, 17, pal.runeHi, 1);
      t.line(18, 17, 15, 21, pal.runeMid, 1);
      t.rect(15, 11, 2, 4, pal.runeHi);
      t.px(16, 12, '#fef9c3');
      // Ember glow in pedestal seam
      t.rect(11, 23, 10, 1, '#f97316');
    } else if (style === 'frost') {
      // Faceted crystalline side shards + glacial star glyph
      t.poly(
        [
          [9, 22],
          [7, 12],
          [12, 19],
        ],
        '#38bdf8'
      );
      t.line(7, 12, 9, 22, '#e0f2fe', 1);
      t.poly(
        [
          [23, 22],
          [25, 13],
          [20, 19],
        ],
        '#0284c7'
      );
      t.line(25, 13, 22, 19, '#7dd3fc', 1);
      // Snowflake-star rune
      t.starSparkle(16, 13, 3, '#ffffff', '#7dd3fc', 255);
      t.rect(15, 17, 2, 4, '#bae6fd');
    } else if (style === 'amber') {
      // Gilded bronze collar bands & glowing solar monolith eye
      t.rect(12, 8, 8, 2, '#d97706');
      t.rect(12, 8, 5, 1, '#fde047');
      t.rect(11, 19, 10, 2, '#d97706');
      t.rect(11, 19, 6, 1, '#fde047');
      t.circle(16, 14, 3, '#f59e0b');
      t.circle(16, 14, 1.8, '#fef08a');
      t.px(16, 14, '#ffffff');
    }
    t.applyOutline('#060814', 185);
    return t;
  };

  // [0, 0] Ancient rune-carved floating island stone tile (cracks + faint cyan glyph seams, seamless X & Y)
  const tile00 = new PixelCanvas(TILE, TILE, { wrapX: true, wrapY: true });
  const astralCourses = [
    { h: 16, splits: [0, 16] },
    { h: 16, splits: [8, 24] },
  ];
  const astralPal = {
    mortar: '#0c1224',
    lo: '#141d36',
    midLo: '#192442',
    mid: '#1f2c4f',
    midHi: '#26355e',
    edgeHi: '#334675',
    hi: '#40568a',
    spec: '#546ea8',
  };
  paintAshlarCourses(tile00, astralCourses, astralPal, 501);
  // Subtle recessed cyan arcane glyph seams along stone mortar intersections
  const cyanSeams = [
    [16, 0],
    [16, 1],
    [16, 2],
    [15, 16],
    [16, 16],
    [17, 16],
    [8, 16],
    [8, 17],
    [8, 18],
    [24, 16],
    [24, 15],
  ];
  for (const [gx, gy] of cyanSeams) tile00.px(gx, gy, '#0284c7', 175);
  tile00.px(16, 16, '#38bdf8', 225);
  tile00.px(8, 16, '#38bdf8', 205);
  // Subtle carved ancient rune etching inside flagstones
  tile00.rectOutline(4, 5, 7, 7, '#11182e');
  tile00.px(7, 8, '#38bdf8', 180);
  tile00.line(19, 21, 25, 21, '#11182e', 1);
  tile00.line(22, 19, 22, 24, '#11182e', 1);
  tile00.px(22, 21, '#0ea5e9', 170);

  // [1, 0] Floating island craggy cliff-edge stone rim/trim (seamless X)
  const tile10 = new PixelCanvas(TILE, TILE, { wrapX: true, wrapY: false });
  // Bright beveled top rim plateau edge (y=0..8)
  tile10.rect(0, 0, 32, 1, '#090e1c');
  tile10.rect(0, 1, 32, 2, '#6c85b8');
  tile10.rect(0, 3, 32, 2, '#475d8c');
  tile10.rect(0, 5, 32, 3, '#2c3c63');
  // Carved rim joints & tiny cyan inlay dots
  for (let x = 0; x < 32; x += 8) {
    tile10.rect(x, 1, 1, 7, '#121930');
    tile10.px(x + 4, 4, '#38bdf8', 190);
  }
  // Overhanging jagged faceted cliff-face strata tapering into void (y=8..29)
  for (let x = 0; x < 32; x++) {
    const a = (x / 32) * Math.PI * 2;
    const drop = Math.round(22 + Math.sin(a * 2 + 0.5) * 4 + Math.cos(a * 3) * 3);
    for (let y = 8; y <= drop; y++) {
      const f = (y - 8) / Math.max(1, drop - 8);
      const facet = (x + Math.floor(y / 4) * 5) % 9;
      let col = '#1b2645';
      if (y === drop) col = '#080c1a';
      else if (f > 0.65) col = '#0f162b';
      else if (facet < 3) col = '#2a3a63';
      else if (facet > 6) col = '#131b33';
      tile10.px(x, y, col);
    }
  }
  // Embedded glowing cyan astral crystal veins in the cliff strata
  tile10.line(6, 12, 9, 17, '#38bdf8', 1);
  tile10.px(7, 13, '#bae6fd');
  tile10.line(22, 11, 20, 16, '#38bdf8', 1);
  tile10.px(21, 12, '#bae6fd');

  // [2, 0] Glowing astral light-bridge energy tile with geometric runes (seamless X & Y)
  const tile20 = new PixelCanvas(TILE, TILE, { wrapX: true, wrapY: true });
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      // Luminous translucent-look sapphire energy deck with brighter edge rails
      const edgeDist = Math.min(y, 31 - y);
      let col = '#0d3154';
      if (edgeDist === 0) col = '#e0f2fe';
      else if (edgeDist === 1) col = '#7dd3fc';
      else if (edgeDist === 2) col = '#38bdf8';
      else if (edgeDist === 3) col = '#0284c7';
      else {
        const pulse = 0.5 + 0.5 * Math.sin(((x + y) / 32) * Math.PI * 2);
        col = ditherRampColor(x, y, pulse * 0.65, ['#09213b', '#0d355c', '#124d7d', '#1c6ea3']);
      }
      tile20.px(x, y, col, edgeDist <= 2 ? 245 : 225);
    }
  }
  // Repeating geometric astral diamond & chevron runes across bridge center
  for (const cx of [8, 24]) {
    for (let dy = -6; dy <= 6; dy++) {
      for (let dx = -6; dx <= 6; dx++) {
        const m = Math.abs(dx) + Math.abs(dy);
        if (m === 6 || m === 3) {
          tile20.px(cx + dx, 16 + dy, m === 3 ? '#bae6fd' : '#38bdf8', 240);
        }
      }
    }
    tile20.rect(cx - 1, 15, 2, 2, '#ffffff');
  }
  tile20.rect(0, 15, 32, 2, '#7dd3fc', 130);

  // [3, 0] Obsidian & violet astral veined floor (seamless X & Y)
  const tile30 = new PixelCanvas(TILE, TILE, { wrapX: true, wrapY: true });
  const obsPal = {
    mortar: '#080512',
    lo: '#100b21',
    midLo: '#150f2b',
    mid: '#1b1336',
    midHi: '#221842',
    edgeHi: '#2d2057',
    hi: '#3a2a6e',
    spec: '#503b91',
  };
  paintAshlarCourses(tile30, astralCourses, obsPal, 513);
  // Glowing violet-amethyst astral veins lacing through dark obsidian
  const veins = [
    [2, 3],
    [3, 4],
    [4, 5],
    [5, 5],
    [6, 6],
    [19, 10],
    [20, 11],
    [21, 11],
    [22, 12],
    [11, 22],
    [12, 23],
    [13, 24],
    [14, 24],
    [26, 27],
    [27, 28],
    [28, 28],
  ];
  for (let i = 0; i < veins.length; i++) {
    const [vx, vy] = veins[i];
    tile30.px(vx, vy, i % 3 === 0 ? '#e879f9' : '#9333ea');
    tile30.px(vx + 1, vy, '#581c87', 165);
  }

  // [4..7, 0] Four Carved Elemental Rune Obelisks (32x32 transparent sprites)
  const tile40 = buildObelisk(
    {
      outline: '#060814',
      shadow: '#121a30',
      baseDark: '#1c2847',
      baseMid: '#2b3d69',
      baseHi: '#4c679e',
      spec: '#bae6fd',
      glow: '#0284c7',
      runeMid: '#38bdf8',
      runeHi: '#bae6fd',
    },
    'cyan'
  );
  const tile50 = buildObelisk(
    {
      outline: '#0d0609',
      shadow: '#1c0f14',
      baseDark: '#2e181e',
      baseMid: '#45242b',
      baseHi: '#6e3d42',
      spec: '#fef08a',
      glow: '#ea580c',
      runeMid: '#f97316',
      runeHi: '#fde047',
    },
    'ember'
  );
  const tile60 = buildObelisk(
    {
      outline: '#060c1a',
      shadow: '#102542',
      baseDark: '#173b66',
      baseMid: '#245d94',
      baseHi: '#56a3d9',
      spec: '#ffffff',
      glow: '#38bdf8',
      runeMid: '#7dd3fc',
      runeHi: '#e0f2fe',
    },
    'frost'
  );
  const tile70 = buildObelisk(
    {
      outline: '#0f0905',
      shadow: '#241812',
      baseDark: '#3b281c',
      baseMid: '#593e2b',
      baseHi: '#8a6443',
      spec: '#fef08a',
      glow: '#d97706',
      runeMid: '#f59e0b',
      runeHi: '#fef08a',
    },
    'amber'
  );

  // [0, 1] Ornate shrine altar rune pedestal (32x32 transparent sprite)
  const tile01 = new PixelCanvas(TILE, TILE);
  tile01.ditherGlow(16, 15, 13, 13, '#38bdf8', 90);
  // Outer octagonal stepped stone altar dais
  tile01.circle(16, 16, 13.5, '#1d2745');
  tile01.ring(16, 16, 13.5, 11.5, '#4b6196');
  tile01.circle(16, 16, 11, '#263459');
  // Inlaid gilded golden runic ring
  tile01.ring(16, 16, 9.6, 7.8, '#d97706');
  tile01.ring(16, 16, 9.2, 8.4, '#fde047');
  // Inner recessed dark astral well
  tile01.circle(16, 16, 7.2, '#0d1429');
  // 4 cardinal carved gold/stone corner braziers
  for (const [bx, by] of [
    [16, 4],
    [16, 28],
    [4, 16],
    [28, 16],
  ]) {
    tile01.rect(bx - 2, by - 2, 4, 4, '#546b9e');
    tile01.rect(bx - 1, by - 1, 2, 2, '#fbbf24');
    tile01.px(bx, by, '#fef9c3');
  }
  // Floating luminous arcane crystal diamond nexus in center
  tile01.poly(
    [
      [16, 10],
      [21, 16],
      [16, 22],
      [11, 16],
    ],
    '#0284c7'
  );
  tile01.poly(
    [
      [16, 11],
      [19, 16],
      [16, 21],
      [13, 16],
    ],
    '#38bdf8'
  );
  tile01.poly(
    [
      [16, 13],
      [18, 16],
      [16, 19],
      [14, 16],
    ],
    '#e0f2fe'
  );
  tile01.px(16, 15, '#ffffff');
  tile01.applyOutline('#060814', 185);

  // [1, 1] & [2, 1] Glowing Crystal Clusters A (Cyan-Sapphire) & B (Amethyst-Magenta)
  const buildCrystalTile = (pal) => {
    const t = new PixelCanvas(TILE, TILE);
    t.ditherGlow(16, 16, 13, 12, pal.mid, 88);
    // Dark faceted rock base
    t.ellipse(16, 26, 11, 3.5, '#12182b');
    t.ellipse(15, 25, 8, 2.2, '#273557');
    const shards = [
      // Left angled crystal
      [
        [9, 25],
        [5, 13],
        [10, 10],
        [14, 24],
      ],
      // Right angled crystal
      [
        [18, 25],
        [23, 11],
        [27, 14],
        [23, 25],
      ],
      // Tall heroic center crystal
      [
        [12, 25],
        [13, 6],
        [16, 3],
        [20, 7],
        [20, 25],
      ],
    ];
    for (const pts of shards) {
      t.poly(pts, pal.dark);
      // Bright left facet
      const leftPts = [pts[0], pts[1], pts[2], [Math.round((pts[0][0] + pts[pts.length - 1][0]) * 0.5), pts[0][1]]];
      t.poly(leftPts, pal.mid);
      t.line(pts[0][0], pts[0][1], pts[1][0], pts[1][1], pal.hi, 1);
      t.line(pts[1][0], pts[1][1], pts[2][0], pts[2][1], '#ffffff', 1);
    }
    // Crisp specular crystal sparkle dots
    t.px(15, 7, '#ffffff');
    t.px(15, 8, pal.hi);
    t.px(9, 13, '#ffffff');
    t.px(23, 13, pal.hi);
    t.applyOutline('#060814', 185);
    return t;
  };
  const tile11 = buildCrystalTile({ dark: '#0369a1', mid: '#38bdf8', hi: '#bae6fd' });
  const tile21 = buildCrystalTile({ dark: '#6b21a8', mid: '#c084fc', hi: '#f5d0fe' });

  // [3, 1] Weathered broken ancient column (32x32 transparent sprite)
  const tile31 = new PixelCanvas(TILE, TILE);
  tile31.ellipse(16, 28, 10, 2.5, '#060914', 175);
  // Stepped classical plinth base
  tile31.bevelBlock(7, 25, 18, 4, '#243154', '#5871a3', '#12192e', '#070a14');
  tile31.bevelBlock(9, 22, 14, 3, '#2f406b', '#6d88bf', '#172038', '#070a14');
  // Fluted column shaft broken diagonally across top (y=7..22)
  for (let y = 7; y <= 22; y++) {
    for (let x = 10; x <= 21; x++) {
      // Diagonal fractured top profile
      const breakY = 8 + Math.round((x - 10) * 0.55 + Math.sin(x * 1.4) * 1.3);
      if (y < breakY) continue;
      const flute = (x - 10) % 3;
      let col = '#2c3c66';
      if (y === breakY) col = '#8aa5d9';
      else if (x <= 12) col = '#5a74ab';
      else if (x >= 20) col = '#172038';
      else if (flute === 1) col = '#445a8c';
      else if (flute === 2) col = '#1d2847';
      tile31.px(x, y, col);
    }
  }
  // Faint glowing cyan rune band & tiny starlight moss
  tile31.rect(11, 18, 10, 1, '#38bdf8', 210);
  tile31.rect(19, 23, 5, 3, '#1f7a73');
  tile31.px(20, 23, '#3ec4b4');
  tile31.applyOutline('#060814', 185);

  // [4, 1] Ancient mossy starlight flagstones (seamless X & Y)
  const tile41 = new PixelCanvas(TILE, TILE, { wrapX: true, wrapY: true });
  const starPal = {
    mortar: '#09141c',
    lo: '#11222e',
    midLo: '#162b38',
    mid: '#1c3545',
    midHi: '#234254',
    edgeHi: '#2f566b',
    hi: '#3d6d85',
    spec: '#578ea6',
  };
  paintAshlarCourses(tile41, astralCourses, starPal, 527);
  // Soft bioluminescent teal-starlight moss in stone seams
  const starMoss = [
    [0, 15],
    [1, 15],
    [2, 16],
    [15, 0],
    [16, 0],
    [16, 1],
    [7, 16],
    [8, 16],
    [9, 16],
    [8, 17],
    [23, 15],
    [24, 16],
    [25, 16],
  ];
  for (const [mx, my] of starMoss) {
    tile41.px(mx, my, (mx + my) % 2 === 0 ? '#27998d' : '#16635e');
  }
  tile41.px(8, 16, '#5eead4');
  tile41.px(16, 0, '#5eead4');

  // [5, 1] Ember-veined volcanic island stone (seamless X & Y)
  const tile51 = new PixelCanvas(TILE, TILE, { wrapX: true, wrapY: true });
  const volcPal = {
    mortar: '#14090c',
    lo: '#1c1015',
    midLo: '#24151b',
    mid: '#2d1b22',
    midHi: '#38222a',
    edgeHi: '#4a2e36',
    hi: '#5c3b43',
    spec: '#785057',
  };
  paintAshlarCourses(tile51, astralCourses, volcPal, 541);
  // Glowing cooling lava / ember fissures snaking cleanly along cracks
  const lavaCracks = [
    [0, 16],
    [1, 16],
    [2, 16],
    [15, 16],
    [16, 16],
    [17, 16],
    [16, 15],
    [16, 14],
    [16, 0],
    [16, 1],
    [8, 16],
    [8, 17],
    [8, 18],
    [24, 16],
    [24, 17],
  ];
  for (let i = 0; i < lavaCracks.length; i++) {
    const [lx, ly] = lavaCracks[i];
    tile51.px(lx, ly, i % 3 === 0 ? '#f97316' : '#c2410c');
  }
  tile51.px(16, 16, '#fde047');
  tile51.px(8, 16, '#fbbf24');
  // Subtle diagonal basalt fissure
  tile51.line(21, 5, 26, 10, '#9a3412', 1);
  tile51.px(23, 7, '#f97316');

  // [6, 1] Crystalline frost island stone (seamless X & Y)
  const tile61 = new PixelCanvas(TILE, TILE, { wrapX: true, wrapY: true });
  const frostPal = {
    mortar: '#0b1829',
    lo: '#132742',
    midLo: '#183354',
    mid: '#1f4169',
    midHi: '#285282',
    edgeHi: '#3b6fa3',
    hi: '#558fc4',
    spec: '#93c5fd',
  };
  paintAshlarCourses(tile61, astralCourses, frostPal, 557);
  // Glacial crystalline sheen diagonal glints & pale frost cracks
  tile61.line(3, 4, 8, 9, '#7dd3fc', 1, 150);
  tile61.px(5, 6, '#e0f2fe', 195);
  tile61.line(20, 19, 26, 25, '#7dd3fc', 1, 150);
  tile61.px(23, 22, '#e0f2fe', 195);
  tile61.px(16, 16, '#bae6fd', 200);
  tile61.px(8, 16, '#7dd3fc', 180);

  // [7, 1] Boss sanctum golden-inlaid dark stone (seamless X & Y)
  const tile71 = new PixelCanvas(TILE, TILE, { wrapX: true, wrapY: true });
  tile71.fill('#0b0817');
  tile71.bevelBlock(0, 0, 32, 32, '#1a1430', '#382c61', '#110c21', '#090612');
  // Regal ornate double gilded gold inlay border frame
  tile71.rectOutline(2, 2, 28, 28, '#92400e');
  tile71.rectOutline(3, 3, 26, 26, '#d97706');
  // Highlight top-left gold edge
  tile71.rect(3, 3, 26, 1, '#fde047');
  tile71.rect(3, 3, 1, 26, '#fbbf24');
  // Recessed dark royal inner tile with central golden astral compass star!
  tile71.bevelBlock(5, 5, 22, 22, '#161029', '#2b214d', '#0e0a1c', '#090612');
  // Central golden 4-point star compass
  tile71.line(16, 9, 16, 23, '#d97706', 1);
  tile71.line(9, 16, 23, 16, '#d97706', 1);
  tile71.poly(
    [
      [16, 11],
      [21, 16],
      [16, 21],
      [11, 16],
    ],
    '#b45309'
  );
  tile71.poly(
    [
      [16, 13],
      [19, 16],
      [16, 19],
      [13, 16],
    ],
    '#fbbf24'
  );
  tile71.rect(15, 15, 2, 2, '#fef08a');
  // Corner gold stud accents
  for (const [gx, gy] of [
    [6, 6],
    [24, 6],
    [6, 24],
    [24, 24],
  ]) {
    tile71.rect(gx, gy, 2, 2, '#d97706');
    tile71.px(gx, gy, '#fde047');
  }

  return [
    [tile00, tile10, tile20, tile30, tile40, tile50, tile60, tile70],
    [tile01, tile11, tile21, tile31, tile41, tile51, tile61, tile71],
  ];
}

// ============================================================================
// COMPILE ALL 12 PNGs + public/assets/world-art.json
// ============================================================================
function assembleAtlas(grid2x8) {
  const sheet = new PixelCanvas(ATLAS_W, ATLAS_H);
  for (let row = 0; row < ATLAS_ROWS; row++) {
    for (let col = 0; col < ATLAS_COLS; col++) {
      sheet.blit(grid2x8[row][col], col * TILE, row * TILE);
    }
  }
  return sheet;
}

const root = process.cwd();
const assetsDir = path.join(root, 'public', 'assets');
fs.mkdirSync(assetsDir, { recursive: true });

const parallaxBuilders = [
  { theme: 'runeslinger', layer: 'far', file: 'bg-runeslinger-far.png', opaque: true, build: buildRuneslingerFar },
  { theme: 'runeslinger', layer: 'mid', file: 'bg-runeslinger-mid.png', opaque: false, build: buildRuneslingerMid },
  { theme: 'runeslinger', layer: 'near', file: 'bg-runeslinger-near.png', opaque: false, build: buildRuneslingerNear },
  { theme: 'citadel', layer: 'far', file: 'bg-citadel-far.png', opaque: true, build: buildCitadelFar },
  { theme: 'citadel', layer: 'mid', file: 'bg-citadel-mid.png', opaque: false, build: buildCitadelMid },
  { theme: 'citadel', layer: 'near', file: 'bg-citadel-near.png', opaque: false, build: buildCitadelNear },
  { theme: 'siege', layer: 'far', file: 'bg-siege-far.png', opaque: true, build: buildSiegeFar },
  { theme: 'siege', layer: 'mid', file: 'bg-siege-mid.png', opaque: false, build: buildSiegeMid },
  { theme: 'siege', layer: 'near', file: 'bg-siege-near.png', opaque: false, build: buildSiegeNear },
];

const atlasDefs = [
  {
    key: 'citadel',
    file: 'tiles-citadel.png',
    build: buildCitadelTiles,
    tiles: [
      [
        'gothic_stone_wall',
        'gothic_wall_cap',
        'foundry_iron_wall',
        'foundry_wall_cap',
        'brass_grate_platform',
        'phase_gate_pillar',
        'wall_torch_a',
        'wall_torch_b',
      ],
      [
        'cathedral_backdrop_brick',
        'gothic_stone_cracked',
        'molten_lava_a',
        'molten_lava_b',
        'stained_glass_panel',
        'gothic_pillar_trim',
        'crimson_gold_banner',
        'cathedral_flagstone',
      ],
    ],
  },
  {
    key: 'siege',
    file: 'tiles-siege.png',
    build: buildSiegeTiles,
    tiles: [
      [
        'fortress_stone_wall',
        'fortress_battlement_cap',
        'fortress_corner_cap',
        'cobblestone_road',
        'forest_meadow_grass',
        'pixel_pine_tree',
        'broad_forest_tree',
        'explosive_barrel',
      ],
      [
        'courtyard_flagstone',
        'flaming_brazier_a',
        'flaming_brazier_b',
        'ruined_stone_rubble',
        'steel_spike_trap',
        'emerald_gold_banner',
        'fortress_wall_cracked',
        'forest_fern_stones',
      ],
    ],
  },
  {
    key: 'runeslinger',
    file: 'tiles-runeslinger.png',
    build: buildRuneslingerTiles,
    tiles: [
      [
        'island_rune_stone',
        'island_cliff_rim',
        'astral_light_bridge',
        'obsidian_violet_floor',
        'obelisk_cyan',
        'obelisk_ember',
        'obelisk_frost',
        'obelisk_amber',
      ],
      [
        'shrine_altar_pedestal',
        'crystal_cluster_a',
        'crystal_cluster_b',
        'broken_column',
        'mossy_starlight_flagstone',
        'volcanic_ember_stone',
        'crystalline_frost_stone',
        'boss_sanctum_stone',
      ],
    ],
  },
];

const manifest = {
  version: 1,
  parallax: {},
  atlases: {},
};

for (const item of parallaxBuilders) {
  const canvas = item.build();
  const png = encodePng(BG_W, BG_H, canvas.data);
  fs.writeFileSync(path.join(assetsDir, item.file), png);
  if (!manifest.parallax[item.theme]) manifest.parallax[item.theme] = {};
  manifest.parallax[item.theme][item.layer] = {
    path: `./assets/${item.file}`,
    width: BG_W,
    height: BG_H,
    tileableX: true,
    opaque: item.opaque,
  };
  console.log(`Built ${item.file} (${BG_W}x${BG_H}, ${png.length} bytes)`);
}

for (const def of atlasDefs) {
  const grid = def.build();
  const sheet = assembleAtlas(grid);
  const png = encodePng(ATLAS_W, ATLAS_H, sheet.data);
  fs.writeFileSync(path.join(assetsDir, def.file), png);
  const tileIndex = {};
  for (let row = 0; row < ATLAS_ROWS; row++) {
    for (let col = 0; col < ATLAS_COLS; col++) {
      const name = def.tiles[row][col];
      tileIndex[name] = { col, row, x: col * TILE, y: row * TILE, width: TILE, height: TILE };
    }
  }
  manifest.atlases[def.key] = {
    path: `./assets/${def.file}`,
    width: ATLAS_W,
    height: ATLAS_H,
    tileSize: TILE,
    cols: ATLAS_COLS,
    rows: ATLAS_ROWS,
    tiles: tileIndex,
  };
  console.log(`Built ${def.file} (${ATLAS_W}x${ATLAS_H}, ${ATLAS_COLS}x${ATLAS_ROWS} @ ${TILE}px, ${png.length} bytes)`);
}

fs.writeFileSync(path.join(assetsDir, 'world-art.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log('Wrote public/assets/world-art.json (12 PNG assets indexed).');
