import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/**
 * Handcrafted 16-bit / 32-bit Pixel-Art Hero Sprite Sheet Compiler for Aether Arcade.
 * Zero external dependencies — deterministic pure-Node RGBA painter + zlib PNG encoder.
 *
 * Generates:
 *  - public/assets/heroes-tileset.png       (192x96 transparent RGBA sheet: 3 heroes x 6 frames @ 32x32)
 *  - public/assets/heroes-tileset.json      (typed atlas metadata)
 *  - docs/screenshots/heroes-tileset-sheet.png (4x crisp nearest-neighbor showcase sheet for README)
 */

const TILE = 32;
const FRAMES = 6;
const FRAME_NAMES = ['idle_0', 'idle_1', 'run_0', 'run_1', 'attack', 'dash'];

const HEROES = [
  { key: 'vaelen', name: 'Vaelen, Oathbound Arcanist', game: 'runeslinger' },
  { key: 'seraphina', name: 'Seraphina, Chrono-Dragoon', game: 'aether-clock' },
  { key: 'kaelen', name: 'Kaelen, Valley Ranger', game: 'chrono-siege' },
];

const ROWS = HEROES.length;
const SHEET_W = TILE * FRAMES; // 192
const SHEET_H = TILE * ROWS;   // 96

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

class TileCanvas {
  constructor(size = TILE) {
    this.size = size;
    this.data = new Uint8ClampedArray(size * size * 4);
  }

  px(x, y, hex, alpha = 255) {
    if (alpha <= 0) return;
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= this.size || iy >= this.size) return;
    const [r, g, b] = hexToRgb(hex);
    const a = Math.max(0, Math.min(255, Math.round(alpha)));
    const idx = (iy * this.size + ix) * 4;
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

  sparkle(cx, cy, arm, coreHex, armHex) {
    this.px(cx, cy, coreHex);
    for (let d = 1; d <= arm; d++) {
      const col = d === 1 ? coreHex : armHex;
      this.px(cx + d, cy, col);
      this.px(cx - d, cy, col);
      this.px(cx, cy + d, col);
      this.px(cx, cy - d, col);
    }
  }

  /** Crisp unbroken 4-neighbor 1px dark silhouette outline around solid sprite */
  applyOutline(outlineHex = '#090b12', threshold = 185) {
    const copy = new Uint8ClampedArray(this.data);
    const [r, g, b] = hexToRgb(outlineHex);
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (let y = 0; y < this.size; y++) {
      for (let x = 0; x < this.size; x++) {
        const idx = (y * this.size + x) * 4;
        if (copy[idx + 3] > 28) continue;
        let touches = false;
        for (const [dx, dy] of dirs) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= this.size || ny >= this.size) continue;
          if (copy[(ny * this.size + nx) * 4 + 3] >= threshold) {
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
// ROW 0: VAELEN — OATHBOUND ARCANIST (Runeslinger: Shattered Isles)
// Deep royal-cobalt hooded mage mantle + bright gold trim, shadowed hood with
// two luminous pale-gold arcane eyes, flowing cobalt cape, oak/gold rune staff
// topped with a radiant cyan diamond crystal. All frames face RIGHT.
// ============================================================================
function drawVaelen(t, f) {
  const isIdle1 = f === 1;
  const isRun0 = f === 2;
  const isRun1 = f === 3;
  const isAtk = f === 4;
  const isDash = f === 5;

  const bob = isIdle1 || isRun1 ? -1 : 0;
  const leanX = isDash ? 3 : isAtk ? 0 : isRun0 ? 1 : 0;

  if (isDash) {
    // --- DASH: Aerodynamic forward Astral Surge! ---
    // Billowing horizontal cobalt-and-gold comet cape streaming left
    t.poly(
      [
        [15, 11],
        [4, 9],
        [2, 13],
        [6, 17],
        [3, 20],
        [14, 21],
      ],
      '#1e3a8a'
    );
    t.poly(
      [
        [15, 11],
        [5, 10],
        [4, 14],
        [14, 16],
      ],
      '#2563eb'
    );
    t.line(5, 10, 15, 11, '#60a5fa', 1);
    t.line(3, 19, 13, 20, '#fbbf24', 1); // Gold cape trim

    // Swept tucked legs & boots trailing back-left
    t.poly(
      [
        [14, 21],
        [7, 25],
        [10, 27],
        [17, 23],
      ],
      '#1e293b'
    );
    t.rect(7, 24, 4, 3, '#334155');
    t.px(8, 24, '#fbbf24');

    // Streamlined forward-leaning robe torso + gold sash
    t.poly(
      [
        [14, 11],
        [22, 13],
        [21, 22],
        [12, 21],
      ],
      '#1d4ed8'
    );
    t.poly(
      [
        [16, 12],
        [22, 14],
        [21, 18],
        [15, 17],
      ],
      '#3b82f6'
    );
    t.line(18, 13, 19, 21, '#fbbf24', 2);
    t.px(19, 14, '#fef08a');

    // Forward-angled pointed mage hood & glowing arcane eyes
    t.poly(
      [
        [14, 9],
        [20, 6],
        [26, 9],
        [25, 15],
        [16, 15],
      ],
      '#1e40af'
    );
    t.poly(
      [
        [16, 8],
        [20, 6],
        [25, 9],
        [22, 11],
      ],
      '#3b82f6'
    );
    t.line(17, 8, 24, 9, '#fbbf24', 1);
    // Deep shadowed face cavity + luminous gold eyes
    t.rect(20, 10, 5, 5, '#090b12');
    t.px(21, 12, '#fde047');
    t.px(22, 12, '#ffffff');
    t.px(24, 12, '#fde047');

    // Rune staff swept cleanly back-underarm with trailing cyan crystal
    t.line(6, 22, 23, 18, '#92400e', 2);
    t.line(8, 21, 22, 17, '#d97706', 1);
    t.poly(
      [
        [2, 23],
        [5, 20],
        [8, 22],
        [5, 25],
      ],
      '#38bdf8'
    );
    t.px(4, 22, '#ffffff');
    t.px(5, 21, '#bae6fd');

    t.applyOutline('#090b12');
    // Crisp cyan aerodynamic speed lines outside silhouette!
    t.line(1, 7, 7, 7, '#7dd3fc', 1);
    t.line(2, 28, 11, 28, '#38bdf8', 1);
    t.px(28, 11, '#e0f2fe');
    return;
  }

  // --- 1. Flowing Cobalt & Gold Cape behind body (Left side) ---
  const capePts = isRun0
    ? [
        [12, 12 + bob],
        [3, 14 + bob],
        [2, 22 + bob],
        [7, 25 + bob],
        [13, 23 + bob],
      ]
    : isRun1
      ? [
          [12, 11 + bob],
          [2, 16 + bob],
          [4, 24 + bob],
          [9, 25 + bob],
          [13, 22 + bob],
        ]
      : isAtk
        ? [
            [13, 12],
            [2, 11],
            [3, 20],
            [8, 25],
            [13, 23],
          ]
        : isIdle1
          ? [
              [12, 12 + bob],
              [5, 16 + bob],
              [4, 26 + bob],
              [10, 27 + bob],
              [13, 24 + bob],
            ]
          : [
              [12, 13],
              [6, 17],
              [5, 27],
              [10, 27],
              [13, 25],
            ];
  t.poly(capePts, '#0f1d4a');
  // Deep indigo-cobalt cape shading with crisp gold hem (separates cleanly from brighter royal-cobalt robe!)
  t.poly(
    [
      capePts[0],
      [capePts[1][0] + 1, capePts[1][1] + 1],
      [capePts[2][0] + 2, capePts[2][1] - 2],
      capePts[4],
    ],
    '#1e3a8a'
  );
  t.line(capePts[1][0] + 1, capePts[1][1] + 1, capePts[0][0], capePts[0][1], '#3b82f6', 1);
  t.line(capePts[2][0] + 1, capePts[2][1], capePts[3][0], capePts[3][1], '#fbbf24', 1);
  // Crisp shadow fold separating cape from robe torso
  t.line(capePts[0][0] - 1, capePts[0][1] + 1, capePts[4][0] - 1, capePts[4][1], '#090b12', 1);

  // --- 2. Grounded Boots & Striding Legs (baseline y = 28..29) ---
  if (isRun0) {
    // Wide dynamic stride with connected thighs: back leg pushing left, front leg reaching right
    t.line(13, 22, 10, 26, '#1e293b', 3);
    t.rect(8, 27, 4, 2, '#334155');
    t.line(17, 22, 20, 26, '#1e293b', 3);
    t.rect(18, 27, 5, 2, '#475569');
    t.px(21, 27, '#fbbf24');
  } else if (isRun1) {
    // Opposite cross-stride with bouncy lift
    t.rect(11, 22, 4, 7, '#1e293b');
    t.rect(11, 27, 5, 2, '#475569');
    t.rect(16, 22, 4, 5, '#1e293b');
    t.rect(17, 26, 4, 2, '#334155');
  } else if (isAtk) {
    // Wide braced casting lunge with solidly connected legs
    t.line(13, 22, 10, 26, '#1e293b', 3);
    t.rect(8, 27, 5, 2, '#334155');
    t.line(17, 22, 20, 26, '#1e293b', 3);
    t.rect(19, 27, 5, 2, '#475569');
    t.px(22, 27, '#fbbf24');
  } else {
    // Confident heroic combat stance
    t.rect(11, 22, 4, 7, '#1e293b');
    t.rect(11, 27, 4, 2, '#334155');
    t.rect(16, 22, 4, 7, '#1e293b');
    t.rect(16, 27, 5, 2, '#475569');
    t.px(19, 27, '#fbbf24');
  }

  // --- 3. Royal-Cobalt Mage Mantle & Gold-Trimmed Robes ---
  const tx = 11 + leanX;
  const ty = 13 + bob;
  t.poly(
    [
      [tx + 1, ty],
      [tx + 9, ty],
      [tx + 10, ty + 12],
      [tx - 1, ty + 12],
    ],
    '#1e3a8a'
  );
  t.poly(
    [
      [tx + 2, ty + 1],
      [tx + 8, ty + 1],
      [tx + 9, ty + 11],
      [tx + 1, ty + 11],
    ],
    '#2563eb'
  );
  // Bright sunlit right-shoulder highlight fold
  t.rect(tx + 5, ty + 1, 3, 5, '#3b82f6');
  // Ornate gilded vertical center tabard & shoulder mantle trim
  t.rect(tx + 4, ty + 1, 2, 11, '#d97706');
  t.rect(tx + 4, ty + 2, 1, 9, '#fde047');
  t.rect(tx, ty + 11, 10, 1, '#f59e0b'); // Gold hem
  t.rect(tx + 1, ty + 6, 8, 2, '#92400e'); // Belt
  t.rect(tx + 4, ty + 6, 3, 2, '#fbbf24'); // Belt clasp
  t.px(tx + 5, ty + 6, '#fef9c3');

  // --- 4. Pointed Shadowed Arcanist Hood + Luminous Pale-Gold Eyes ---
  const hx = 11 + leanX;
  const hy = 4 + bob;
  // Swept pointed hood silhouette facing RIGHT
  t.poly(
    [
      [hx - 2, hy + 4], // Pointed hood tail to the left
      [hx + 3, hy],
      [hx + 8, hy + 1],
      [hx + 10, hy + 5],
      [hx + 9, hy + 10],
      [hx, hy + 10],
    ],
    '#1e3a8a'
  );
  t.poly(
    [
      [hx, hy + 3],
      [hx + 4, hy],
      [hx + 8, hy + 1],
      [hx + 9, hy + 5],
      [hx + 3, hy + 6],
    ],
    '#2563eb'
  );
  t.line(hx + 3, hy + 1, hx + 8, hy + 2, '#60a5fa', 1);
  // Gold embroidered hood brow rim
  t.line(hx + 6, hy + 1, hx + 9, hy + 5, '#fbbf24', 1);
  t.px(hx + 7, hy + 2, '#fef08a');
  // Deep dark hood opening + two luminous pale-gold arcane eyes!
  t.rect(hx + 4, hy + 4, 5, 5, '#090b12');
  t.px(hx + 5, hy + 6, '#fde047');
  t.px(hx + 6, hy + 6, '#ffffff');
  t.px(hx + 8, hy + 6, isIdle1 ? '#ffffff' : '#fde047');

  // --- 5. Forward Arm & Carved Oak/Gold Rune Staff + Glowing Cyan Crystal ---
  if (isAtk) {
    // Dramatic forward spell-thrust (crystal positioned cleanly forward of hood!)
    t.rect(tx + 7, ty + 2, 5, 3, '#2563eb');
    t.rect(tx + 10, ty + 2, 2, 3, '#fde047'); // Gold cuff
    // Staff angled boldly forward-right
    t.line(19, 26, 26, 12, '#78350f', 2);
    t.line(20, 25, 26, 13, '#d97706', 1);
    // Gold staff collar prongs
    t.rect(24, 12, 4, 2, '#fbbf24');
    // Radiant cyan crystal blazing with spell burst!
    t.poly(
      [
        [27, 6],
        [30, 10],
        [27, 14],
        [24, 10],
      ],
      '#0284c7'
    );
    t.poly(
      [
        [27, 7],
        [29, 10],
        [27, 13],
        [25, 10],
      ],
      '#38bdf8'
    );
    t.rect(26, 9, 2, 2, '#ffffff');
    t.applyOutline('#090b12');
    // Crisp outer arcane spark burst around staff crystal!
    t.sparkle(27, 10, 3, '#ffffff', '#7dd3fc');
    t.px(30, 5, '#fde047');
    t.px(30, 15, '#38bdf8');
    return;
  }

  // Poised staff in right hand (idle & run)
  const sx = isRun0 ? 23 : isRun1 ? 22 : 23;
  const sy = (isIdle1 ? 7 : isRun1 ? 7 : 8);
  // Extended sleeve & gloved hand gripping shaft
  t.rect(tx + 6, ty + 3, 5, 3, '#2563eb');
  t.rect(tx + 9, ty + 3, 2, 3, '#fbbf24');
  // Vertical carved oak & gold staff shaft
  t.rect(sx, sy + 5, 2, 23 - sy, '#78350f');
  t.rect(sx, sy + 6, 1, 20 - sy, '#b45309');
  t.rect(sx - 1, sy + 5, 4, 2, '#fbbf24'); // Ornate gold crystal cradle
  t.px(sx, sy + 5, '#fef08a');
  // Glowing cyan diamond crystal atop staff
  t.poly(
    [
      [sx + 1, sy - 1],
      [sx + 4, sy + 2],
      [sx + 1, sy + 5],
      [sx - 2, sy + 2],
    ],
    '#0284c7'
  );
  t.poly(
    [
      [sx + 1, sy],
      [sx + 3, sy + 2],
      [sx + 1, sy + 4],
      [sx - 1, sy + 2],
    ],
    '#38bdf8'
  );
  t.px(sx + 1, sy + 1, '#e0f2fe');
  t.px(sx + 1, sy + 2, isIdle1 ? '#ffffff' : '#bae6fd');

  t.applyOutline('#090b12');
  if (isIdle1) {
    t.px(sx + 1, sy - 3, '#bae6fd'); // Subtle crystal shimmer pixel on idle_1
  }
}

// ============================================================================
// ROW 1: SERAPHINA — CHRONO-DRAGOON (Aether-Clock Citadel)
// Plumed dark-steel dragoon helm with glowing cyan visor slit & crimson crest
// feather, flowing crimson half-cape with gold edge, cobalt-and-brass armored
// cuirass, gleaming brass greaves, brass flintlock / silver rapier. Faces RIGHT.
// ============================================================================
function drawSeraphina(t, f) {
  const isIdle1 = f === 1;
  const isRun0 = f === 2;
  const isRun1 = f === 3;
  const isAtk = f === 4;
  const isDash = f === 5;

  const bob = isIdle1 || isRun1 ? -1 : 0;
  const leanX = isDash ? 3 : isAtk ? 0 : isRun0 ? 1 : 0;

  if (isDash) {
    // --- DASH: Razor-flat Chrono-Dragoon Air-Dash! ---
    // Snapping horizontal crimson half-cape + gold trim trailing straight left
    t.poly(
      [
        [15, 11],
        [2, 9],
        [4, 15],
        [2, 18],
        [14, 19],
      ],
      '#991b1b'
    );
    t.poly(
      [
        [15, 11],
        [4, 10],
        [5, 14],
        [14, 15],
      ],
      '#dc2626'
    );
    t.line(3, 17, 13, 18, '#fbbf24', 1);

    // Swept gleaming brass greaves trailing behind
    t.line(15, 21, 7, 25, '#92400e', 3);
    t.line(15, 20, 8, 24, '#f59e0b', 1);
    t.px(11, 22, '#fef08a');

    // Forward-pitched cobalt & brass armored torso
    t.poly(
      [
        [13, 11],
        [21, 13],
        [20, 21],
        [12, 20],
      ],
      '#1e3a8a'
    );
    t.rect(15, 13, 6, 4, '#2563eb');
    t.line(14, 12, 21, 14, '#fbbf24', 2); // Brass chest trim
    t.rect(14, 11, 4, 4, '#d97706'); // Brass pauldron
    t.px(15, 11, '#fef08a');

    // Sweeping crimson plume streaming left off dragoon helm
    t.poly(
      [
        [20, 7],
        [11, 4],
        [9, 7],
        [17, 9],
      ],
      '#dc2626'
    );
    t.line(11, 5, 19, 7, '#f87171', 1);

    // Sleek dark-steel dragoon helm with bright cyan visor slit
    t.poly(
      [
        [17, 7],
        [24, 7],
        [26, 11],
        [24, 15],
        [17, 14],
      ],
      '#334155'
    );
    t.rect(18, 8, 6, 2, '#94a3b8');
    t.px(21, 8, '#e2e8f0');
    t.rect(21, 10, 5, 2, '#090b12');
    t.rect(22, 10, 4, 2, '#38bdf8');
    t.px(24, 10, '#ffffff');

    // Silver rapier swept back diagonally
    t.line(16, 17, 4, 24, '#cbd5e1', 1);
    t.line(16, 18, 5, 24, '#ffffff', 1);
    t.rect(16, 16, 3, 3, '#fbbf24'); // Basket guard

    t.applyOutline('#090b12');
    // Golden & cyan chrono speed streaks
    t.line(1, 6, 8, 6, '#fde047', 1);
    t.line(1, 27, 10, 27, '#38bdf8', 1);
    t.px(28, 11, '#ffffff');
    return;
  }

  // --- 1. Flowing Crimson Half-Cape with Gold Edge ---
  const capePts = isRun0
    ? [
        [12, 12 + bob],
        [3, 13 + bob],
        [2, 20 + bob],
        [7, 22 + bob],
        [12, 20 + bob],
      ]
    : isRun1
      ? [
          [12, 11 + bob],
          [2, 15 + bob],
          [4, 22 + bob],
          [8, 22 + bob],
          [12, 19 + bob],
        ]
      : isAtk
        ? [
            [13, 12],
            [2, 9],
            [3, 18],
            [8, 21],
            [13, 19],
          ]
        : isIdle1
          ? [
              [12, 12 + bob],
              [5, 15 + bob],
              [4, 23 + bob],
              [9, 24 + bob],
              [12, 21 + bob],
            ]
          : [
              [12, 13],
              [6, 16],
              [5, 24],
              [9, 24],
              [12, 22],
            ];
  t.poly(capePts, '#7f1d1d');
  t.poly(
    [
      capePts[0],
      [capePts[1][0] + 1, capePts[1][1] + 1],
      [capePts[2][0] + 2, capePts[2][1] - 2],
      capePts[4],
    ],
    '#dc2626'
  );
  t.line(capePts[1][0] + 1, capePts[1][1] + 1, capePts[0][0], capePts[0][1], '#f87171', 1);
  t.line(capePts[2][0] + 1, capePts[2][1], capePts[3][0], capePts[3][1], '#fbbf24', 1);

  // --- 2. Gleaming Brass Armored Greaves (solidly joined at hips, baseline y = 28..29) ---
  if (isRun0) {
    t.line(13, 21, 10, 26, '#92400e', 3);
    t.rect(8, 27, 4, 2, '#b45309');
    t.line(17, 21, 20, 26, '#b45309', 3);
    t.line(17, 22, 19, 25, '#fbbf24', 1);
    t.rect(18, 27, 5, 2, '#d97706');
    t.px(19, 24, '#fef08a');
  } else if (isRun1) {
    t.rect(11, 21, 4, 8, '#b45309');
    t.rect(12, 22, 2, 5, '#fbbf24');
    t.rect(11, 27, 5, 2, '#d97706');
    t.rect(16, 21, 3, 6, '#92400e');
    t.rect(17, 26, 4, 2, '#b45309');
  } else if (isAtk) {
    // Explosive fencer lunge legs (solidly attached to waist tassets!)
    t.line(12, 21, 9, 26, '#92400e', 3);
    t.line(12, 22, 9, 25, '#d97706', 1);
    t.rect(7, 27, 5, 2, '#b45309');
    t.line(16, 21, 19, 26, '#b45309', 3);
    t.line(17, 22, 19, 25, '#fbbf24', 1);
    t.rect(18, 27, 5, 2, '#d97706');
    t.px(19, 24, '#fef08a');
  } else {
    t.rect(11, 21, 4, 8, '#92400e');
    t.rect(12, 22, 2, 6, '#d97706');
    t.rect(16, 21, 4, 8, '#b45309');
    t.rect(17, 22, 2, 6, '#fbbf24');
    t.px(17, 23, '#fef08a');
    t.rect(16, 27, 5, 2, '#d97706');
  }

  // --- 3. Cobalt-and-Brass Armored Cuirass & Pauldron ---
  const tx = 11 + leanX;
  const ty = 13 + bob;
  t.rect(tx, ty, 9, 10, '#1e3a8a');
  t.rect(tx + 1, ty + 1, 7, 8, '#2563eb');
  t.rect(tx + 4, ty + 1, 4, 5, '#3b82f6');
  // Ornate brass breastplate collar, center crest & waist tassets
  t.rect(tx, ty, 9, 2, '#d97706');
  t.rect(tx + 2, ty, 5, 1, '#fde047');
  t.rect(tx + 4, ty + 2, 2, 5, '#fbbf24');
  t.px(tx + 5, ty + 3, '#fef9c3');
  t.rect(tx, ty + 8, 9, 2, '#92400e');
  t.rect(tx + 3, ty + 8, 3, 2, '#fbbf24');
  // Sculpted brass shoulder pauldron
  t.rect(tx - 1, ty, 4, 4, '#b45309');
  t.rect(tx, ty, 3, 2, '#fbbf24');
  t.px(tx + 1, ty, '#fef9c3');

  // --- 4. Plumed Dark-Steel Dragoon Greathelm + Glowing Cyan Visor Slit ---
  const hx = 11 + leanX;
  const hy = 5 + bob;
  // Sweeping crimson crest feather plume curving back-left
  const plumeLift = isIdle1 || isRun1 ? -1 : 0;
  t.poly(
    [
      [hx + 4, hy],
      [hx, hy - 2 + plumeLift],
      [hx - 4, hy + 1 + plumeLift],
      [hx - 3, hy + 4 + plumeLift],
      [hx + 3, hy + 2],
    ],
    '#991b1b'
  );
  t.poly(
    [
      [hx + 4, hy],
      [hx, hy - 2 + plumeLift],
      [hx - 3, hy + 1 + plumeLift],
      [hx + 2, hy + 1],
    ],
    '#ef4444'
  );
  t.px(hx, hy - 1 + plumeLift, '#fca5a5');
  // Steel helmet dome & angled knightly visor
  t.poly(
    [
      [hx + 1, hy + 1],
      [hx + 7, hy + 1],
      [hx + 9, hy + 4],
      [hx + 8, hy + 8],
      [hx + 1, hy + 8],
    ],
    '#334155'
  );
  t.rect(hx + 2, hy + 1, 5, 3, '#64748b');
  t.rect(hx + 3, hy + 1, 4, 1, '#cbd5e1');
  t.px(hx + 5, hy + 1, '#f8fafc');
  // Brass helmet brow band
  t.rect(hx + 1, hy + 3, 8, 1, '#d97706');
  // Glowing cyan visor slit!
  t.rect(hx + 4, hy + 4, 5, 2, '#090b12');
  t.rect(hx + 5, hy + 4, 4, 2, '#0284c7');
  t.rect(hx + 6, hy + 4, 3, 1, '#38bdf8');
  t.px(hx + 7, hy + 4, isIdle1 ? '#ffffff' : '#e0f2fe');

  // --- 5. Ornate Brass Flintlock & Gleaming Silver Rapier ---
  if (isAtk) {
    // Dramatic forward silver rapier thrust (full gleaming blade x=21..30!)
    t.rect(tx + 6, ty + 2, 4, 3, '#2563eb');
    t.rect(tx + 9, ty + 1, 3, 5, '#d97706'); // Ornate brass basket-hilt
    t.rect(tx + 10, ty + 2, 1, 3, '#fde047');
    // Razor-sharp gleaming silver rapier blade thrusting horizontally right (x=22..30)
    t.rect(tx + 11, ty + 3, 9, 2, '#94a3b8');
    t.rect(tx + 11, ty + 3, 9, 1, '#ffffff');
    t.applyOutline('#090b12');
    // Golden-cyan thrust flash right at the rapier tip!
    t.sparkle(29, ty + 3, 2, '#ffffff', '#fde047');
    t.px(25, ty + 1, '#7dd3fc');
    t.px(25, ty + 6, '#fbbf24');
    return;
  }

  // Idle / Run: Sculpted Ornate Steampunk Brass-and-Steel Flintlock Pistol + Sheathed Rapier
  const gx = tx + 7;
  const gy = ty + 3 + (isRun0 ? 1 : 0);
  t.rect(tx + 6, gy, 3, 3, '#2563eb'); // Forearm
  // Carved walnut grip & brass trigger guard
  t.rect(gx + 1, gy + 2, 2, 3, '#78350f');
  t.px(gx + 3, gy + 2, '#b45309');
  // Steel flintlock hammer + ornate brass barrel + flared steel-gold muzzle ring
  t.px(gx + 2, gy - 1, '#cbd5e1'); // Flintlock hammer cock
  t.rect(gx + 1, gy, 8, 2, '#b45309');
  t.rect(gx + 2, gy, 6, 1, '#fbbf24');
  t.rect(gx + 7, gy, 2, 2, '#64748b'); // Steel muzzle collar
  t.px(gx + 8, gy, '#f8fafc');
  // Sheathed silver rapier angled subtly behind hip
  t.line(tx + 1, ty + 8, tx - 5, ty + 12, '#94a3b8', 1);
  t.px(tx + 1, ty + 7, '#fbbf24');

  t.applyOutline('#090b12');
}

// ============================================================================
// ROW 2: KAELEN — VALLEY RANGER (Chrono-Siege: The Last Bastion)
// Rich emerald hooded ranger cloak with mint-silver trim, warm chestnut leather
// shoulder pauldrons, sturdy dark-leather boots, mechanical steel-and-oak
// tether-crossbow with glowing emerald energy bolt tip. All frames face RIGHT.
// ============================================================================
function drawKaelen(t, f) {
  const isIdle1 = f === 1;
  const isRun0 = f === 2;
  const isRun1 = f === 3;
  const isAtk = f === 4;
  const isDash = f === 5;

  const bob = isIdle1 || isRun1 ? -1 : 0;
  const leanX = isDash ? 3 : isAtk ? 1 : isRun0 ? 1 : 0;

  if (isDash) {
    // --- DASH: Agile Low Ranger Evade-Surge! ---
    // Whipping horizontal emerald cloak with bright mint-silver trim streaming left
    t.poly(
      [
        [15, 12],
        [2, 11],
        [4, 17],
        [2, 21],
        [14, 21],
      ],
      '#064e3b'
    );
    t.poly(
      [
        [15, 12],
        [4, 12],
        [5, 16],
        [14, 17],
      ],
      '#10b981'
    );
    t.line(3, 20, 13, 20, '#a7f3d0', 1); // Mint-silver hem

    // Tucked vaulting dark-leather boots
    t.poly(
      [
        [14, 21],
        [7, 26],
        [11, 27],
        [17, 23],
      ],
      '#3b2314'
    );
    t.rect(17, 23, 5, 4, '#4a2c18');
    t.px(19, 23, '#7c4d2f');

    // Low crouched ranger tunic + chestnut leather pauldron
    t.poly(
      [
        [13, 12],
        [21, 14],
        [21, 22],
        [12, 21],
      ],
      '#047857'
    );
    t.rect(14, 12, 5, 4, '#92400e');
    t.rect(15, 12, 3, 2, '#d97706');

    // Forward-angled ranger hood & focused glowing eyes
    t.poly(
      [
        [14, 10],
        [20, 7],
        [26, 10],
        [25, 16],
        [16, 16],
      ],
      '#065f46'
    );
    t.poly(
      [
        [16, 9],
        [20, 7],
        [25, 10],
        [22, 12],
      ],
      '#10b981'
    );
    t.line(18, 9, 25, 10, '#a7f3d0', 1);
    t.rect(20, 11, 5, 4, '#090b12');
    t.px(21, 13, '#fef08a');
    t.px(24, 13, '#fef08a');

    // Mechanical tether-crossbow tucked tight with crisp steel prod & emerald bolt
    t.rect(15, 18, 9, 2, '#92400e');
    t.rect(22, 15, 2, 8, '#64748b');
    t.rect(23, 16, 1, 6, '#e2e8f0');
    t.rect(24, 18, 4, 2, '#10b981');
    t.px(27, 18, '#ffffff');

    t.applyOutline('#090b12');
    // Mint-emerald ranger dodge speed streaks
    t.line(1, 8, 8, 8, '#6ee7b7', 1);
    t.line(2, 28, 12, 28, '#34d399', 1);
    t.px(28, 12, '#a7f3d0');
    return;
  }

  // --- 1. Rich Emerald Hooded Ranger Cloak with Mint-Silver Trim ---
  const capePts = isRun0
    ? [
        [12, 12 + bob],
        [3, 14 + bob],
        [2, 22 + bob],
        [7, 24 + bob],
        [12, 22 + bob],
      ]
    : isRun1
      ? [
          [12, 11 + bob],
          [2, 16 + bob],
          [4, 23 + bob],
          [8, 24 + bob],
          [12, 21 + bob],
        ]
      : isAtk
        ? [
            [12, 12],
            [2, 12],
            [3, 21],
            [8, 24],
            [12, 22],
          ]
        : isIdle1
          ? [
              [12, 12 + bob],
              [5, 16 + bob],
              [4, 25 + bob],
              [9, 26 + bob],
              [12, 23 + bob],
            ]
          : [
              [12, 13],
              [6, 17],
              [5, 26],
              [9, 26],
              [12, 24],
            ];
  t.poly(capePts, '#064e3b');
  t.poly(
    [
      capePts[0],
      [capePts[1][0] + 1, capePts[1][1] + 1],
      [capePts[2][0] + 2, capePts[2][1] - 2],
      capePts[4],
    ],
    '#059669'
  );
  t.line(capePts[1][0] + 1, capePts[1][1] + 1, capePts[0][0], capePts[0][1], '#34d399', 1);
  t.line(capePts[2][0] + 1, capePts[2][1], capePts[3][0], capePts[3][1], '#a7f3d0', 1); // Mint-silver edge!

  // --- 2. Sturdy Dark-Leather Cuffed Ranger Boots (connected legs, baseline y = 28..29) ---
  if (isRun0) {
    t.line(13, 21, 10, 26, '#3b2314', 3);
    t.rect(8, 27, 4, 2, '#5c3820');
    t.line(17, 21, 20, 26, '#4a2c18', 3);
    t.rect(18, 23, 4, 1, '#92400e'); // Boot cuff
    t.rect(18, 27, 5, 2, '#6b4226');
  } else if (isRun1) {
    t.rect(11, 21, 4, 8, '#4a2c18');
    t.rect(11, 23, 4, 1, '#92400e');
    t.rect(11, 27, 5, 2, '#6b4226');
    t.rect(16, 21, 3, 6, '#3b2314');
    t.rect(17, 26, 4, 2, '#5c3820');
  } else if (isAtk) {
    // Firm sharpshooter firing stance
    t.line(13, 21, 10, 26, '#3b2314', 3);
    t.rect(8, 27, 5, 2, '#5c3820');
    t.line(17, 21, 20, 26, '#4a2c18', 3);
    t.rect(18, 24, 4, 1, '#92400e');
    t.rect(18, 27, 5, 2, '#6b4226');
  } else {
    t.rect(11, 21, 4, 8, '#3b2314');
    t.rect(11, 23, 4, 1, '#78350f');
    t.rect(16, 21, 4, 8, '#4a2c18');
    t.rect(16, 23, 4, 1, '#92400e');
    t.rect(16, 27, 5, 2, '#6b4226');
  }

  // --- 3. Forest-Emerald Tunic, Chestnut Leather Pauldrons & Utility Belt ---
  const tx = 11 + leanX;
  const ty = 13 + bob;
  t.rect(tx, ty, 9, 10, '#065f46');
  t.rect(tx + 1, ty + 1, 7, 8, '#059669');
  t.rect(tx + 4, ty + 1, 4, 5, '#10b981');
  // Mint-silver V-lapel trim
  t.line(tx + 2, ty + 1, tx + 5, ty + 5, '#a7f3d0', 1);
  t.line(tx + 7, ty + 1, tx + 5, ty + 5, '#d1fae5', 1);
  // Warm chestnut leather shoulder pauldron & belt
  t.rect(tx - 1, ty, 4, 4, '#78350f');
  t.rect(tx, ty, 3, 2, '#b45309');
  t.px(tx + 1, ty, '#f59e0b');
  t.rect(tx, ty + 7, 9, 2, '#78350f');
  t.rect(tx + 3, ty + 7, 3, 2, '#d97706'); // Belt buckle
  t.px(tx + 4, ty + 7, '#fef08a');

  // --- 4. Pointed Emerald Ranger Hood with Mint-Silver Rim & Bright Focused Eyes ---
  const hx = 11 + leanX;
  const hy = 4 + bob;
  t.poly(
    [
      [hx - 2, hy + 5],
      [hx + 3, hy],
      [hx + 8, hy + 1],
      [hx + 10, hy + 5],
      [hx + 9, hy + 10],
      [hx, hy + 10],
    ],
    '#065f46'
  );
  t.poly(
    [
      [hx, hy + 3],
      [hx + 4, hy],
      [hx + 8, hy + 1],
      [hx + 9, hy + 5],
      [hx + 3, hy + 6],
    ],
    '#10b981'
  );
  t.line(hx + 3, hy + 1, hx + 8, hy + 2, '#6ee7b7', 1);
  // Crisp mint-silver hood edge highlight (pops sharply off dark green forest!)
  t.line(hx + 6, hy + 1, hx + 9, hy + 5, '#d1fae5', 1);
  // Shadowed hood face + sharp pale-gold eyes & dark scarf mask
  t.rect(hx + 4, hy + 4, 5, 5, '#090b12');
  t.px(hx + 5, hy + 6, '#fef08a');
  t.px(hx + 6, hy + 6, '#ffffff');
  t.px(hx + 8, hy + 6, '#fef08a');
  t.rect(hx + 4, hy + 8, 5, 1, '#334155'); // Subtle ranger face scarf

  // --- 5. Mechanical Steel-and-Oak Tether-Crossbow + Glowing Emerald Energy Bolt ---
  const cx = tx + 6 + (isAtk ? 1 : 0);
  const cy = ty + 3 + (isRun0 ? 1 : 0);
  // Braced ranger arm
  t.rect(tx + 5, cy, 4, 3, '#059669');
  t.rect(tx + 8, cy, 2, 3, '#92400e'); // Leather bracer
  // Carved oak stock & rail
  t.rect(cx + 1, cy + 1, 9, 2, '#78350f');
  t.rect(cx + 2, cy + 1, 7, 1, '#b45309');
  // Gleaming steel bow prod (curved mechanical arms)
  t.rect(cx + 7, cy - 3, 2, 10, '#64748b');
  t.rect(cx + 8, cy - 2, 1, 8, '#e2e8f0');
  t.px(cx + 6, cy - 3, '#cbd5e1');
  t.px(cx + 6, cy + 6, '#cbd5e1');
  // Tensioned bowstring
  t.line(cx + 6, cy - 2, cx + 3, cy + 1, '#94a3b8', 1);
  t.line(cx + 6, cy + 5, cx + 3, cy + 2, '#94a3b8', 1);

  if (isAtk) {
    // Blazing emerald energy tether-bolt discharge!
    t.rect(cx + 8, cy + 1, 6, 2, '#10b981');
    t.rect(cx + 9, cy + 1, 5, 1, '#ffffff');
    t.applyOutline('#090b12');
    t.sparkle(29, cy + 1, 3, '#ffffff', '#34d399');
    t.px(26, cy - 2, '#a7f3d0');
    t.px(26, cy + 4, '#10b981');
    return;
  }

  // Loaded glowing emerald energy bolt tip gleaming at front of crossbow!
  t.rect(cx + 8, cy + 1, 4, 2, '#10b981');
  t.rect(cx + 9, cy + 1, 3, 1, isIdle1 ? '#ffffff' : '#6ee7b7');
  t.px(cx + 11, cy + 1, '#ffffff');

  t.applyOutline('#090b12');
  if (isIdle1) {
    t.px(cx + 12, cy - 1, '#a7f3d0'); // Subtle emerald bolt glint on idle_1
  }
}

const PAINTERS = {
  vaelen: drawVaelen,
  seraphina: drawSeraphina,
  kaelen: drawKaelen,
};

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

function encodePng(width, height, rgbaBuffer) {
  const rows = [];
  const stride = width * 4;
  for (let y = 0; y < height; y++) {
    rows.push(Buffer.from([0]), Buffer.from(rgbaBuffer.subarray(y * stride, (y + 1) * stride)));
  }
  const raw = Buffer.concat(rows);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 8-bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ============================================================================
// COMPILE MASTER HERO SPRITE SHEET, JSON ATLAS & 4x README SHOWCASE
// ============================================================================
const master = new Uint8ClampedArray(SHEET_W * SHEET_H * 4);
const atlasEntries = {};

HEROES.forEach((h, rowIdx) => {
  const paint = PAINTERS[h.key];
  atlasEntries[h.key] = {
    name: h.name,
    game: h.game,
    row: rowIdx,
    y: rowIdx * TILE,
    tileSize: TILE,
    frames: FRAMES,
  };

  for (let f = 0; f < FRAMES; f++) {
    const tc = new TileCanvas(TILE);
    paint(tc, f);
    const dstX0 = f * TILE;
    const dstY0 = rowIdx * TILE;
    for (let y = 0; y < TILE; y++) {
      for (let x = 0; x < TILE; x++) {
        const sIdx = (y * TILE + x) * 4;
        const dIdx = ((dstY0 + y) * SHEET_W + (dstX0 + x)) * 4;
        master[dIdx] = tc.data[sIdx];
        master[dIdx + 1] = tc.data[sIdx + 1];
        master[dIdx + 2] = tc.data[sIdx + 2];
        master[dIdx + 3] = tc.data[sIdx + 3];
      }
    }
  }
});

// Build crisp 4x nearest-neighbor showcase sheet on themed dark realm backdrops for README!
const SCALE = 4;
const PREV_W = SHEET_W * SCALE; // 768
const PREV_H = SHEET_H * SCALE; // 384
const preview = new Uint8ClampedArray(PREV_W * PREV_H * 4);
const ROW_BGS = [
  [11, 20, 44], // Astral blue (Vaelen)
  [24, 14, 42], // Gothic violet (Seraphina)
  [12, 30, 22], // Forest emerald (Kaelen)
];

for (let y = 0; y < PREV_H; y++) {
  const rowIdx = Math.min(ROWS - 1, Math.floor(y / (TILE * SCALE)));
  const [r0, g0, b0] = ROW_BGS[rowIdx];
  for (let x = 0; x < PREV_W; x++) {
    const sx = Math.floor(x / SCALE);
    const sy = Math.floor(y / SCALE);
    const sIdx = (sy * SHEET_W + sx) * 4;
    const pIdx = (y * PREV_W + x) * 4;
    const isGridLine = x % (TILE * SCALE) === 0 || y % (TILE * SCALE) === 0;
    const chk = ((Math.floor(x / 16) + Math.floor(y / 16)) % 2) * 4;
    const bgR = isGridLine ? 46 : r0 + chk;
    const bgG = isGridLine ? 58 : g0 + chk;
    const bgB = isGridLine ? 88 : b0 + chk;

    const sa = master[sIdx + 3] / 255;
    preview[pIdx] = Math.round(master[sIdx] * sa + bgR * (1 - sa));
    preview[pIdx + 1] = Math.round(master[sIdx + 1] * sa + bgG * (1 - sa));
    preview[pIdx + 2] = Math.round(master[sIdx + 2] * sa + bgB * (1 - sa));
    preview[pIdx + 3] = 255;
  }
}

const root = process.cwd();
const assetsDir = path.join(root, 'public', 'assets');
const shotsDir = path.join(root, 'docs', 'screenshots');
fs.mkdirSync(assetsDir, { recursive: true });
fs.mkdirSync(shotsDir, { recursive: true });

const sheetPng = encodePng(SHEET_W, SHEET_H, master);
const prevPng = encodePng(PREV_W, PREV_H, preview);

fs.writeFileSync(path.join(assetsDir, 'heroes-tileset.png'), sheetPng);
fs.writeFileSync(
  path.join(assetsDir, 'heroes-tileset.json'),
  JSON.stringify(
    {
      image: './assets/heroes-tileset.png',
      tileSize: TILE,
      framesPerRow: FRAMES,
      sheetWidth: SHEET_W,
      sheetHeight: SHEET_H,
      frames: FRAME_NAMES,
      heroes: atlasEntries,
    },
    null,
    2
  ) + '\n'
);
fs.writeFileSync(path.join(shotsDir, 'heroes-tileset-sheet.png'), prevPng);

console.log(
  `Generated heroes-tileset.png (${SHEET_W}x${SHEET_H}, ${ROWS} heroes x ${FRAMES} frames, ${sheetPng.length}B) + JSON + 4x showcase (${PREV_W}x${PREV_H}, ${prevPng.length}B).`
);
