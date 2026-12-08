import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/**
 * Deterministic Pixel-Art Enemy Tileset Compiler for AetherEngine.
 * Produces:
 *  - public/assets/enemies-tileset.png  (128x320 transparent RGBA sprite sheet: 10 monsters x 4 frames @ 32x32)
 *  - public/assets/enemies-tileset.json (typed atlas metadata)
 *  - docs/screenshots/enemies-tileset-sheet.png (4x crisp nearest-neighbor showcase sheet for README)
 */

const TILE = 32;
const FRAMES = 4;

const MONSTERS = [
  { key: 'swarmer', name: 'Rift Swarmer', game: 'runeslinger' },
  { key: 'cinder_knight', name: 'Cinder Knight', game: 'runeslinger' },
  { key: 'aegis_construct', name: 'Aegis Construct', game: 'runeslinger' },
  { key: 'shrine_warden', name: 'Shrine Warden', game: 'runeslinger' },
  { key: 'arch_runesmith', name: 'Arch-Runesmith', game: 'runeslinger' },
  { key: 'sentinel', name: 'Clockwork Sentinel', game: 'aether-clock' },
  { key: 'automaton', name: 'Foundry Automaton', game: 'aether-clock' },
  { key: 'raider', name: 'Valley Raider', game: 'chrono-siege' },
  { key: 'bulwark', name: 'Iron Bulwark Knight', game: 'chrono-siege' },
  { key: 'siege_golem', name: 'Siege Golem', game: 'chrono-siege' },
];

const ROWS = MONSTERS.length;
const SHEET_W = TILE * FRAMES;
const SHEET_H = TILE * ROWS;

function hexToRgba(hex, alpha = 255) {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, alpha];
}

class TileCanvas {
  constructor(size = TILE) {
    this.size = size;
    this.data = new Uint8ClampedArray(size * size * 4);
  }

  px(x, y, hex, alpha = 255) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= this.size || iy >= this.size) return;
    const [r, g, b, a] = hexToRgba(hex, alpha);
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
      this.data[idx] = Math.round((r * sa + this.data[idx] * da * (1 - sa)) / outA);
      this.data[idx + 1] = Math.round((g * sa + this.data[idx + 1] * da * (1 - sa)) / outA);
      this.data[idx + 2] = Math.round((b * sa + this.data[idx + 2] * da * (1 - sa)) / outA);
      this.data[idx + 3] = Math.round(outA * 255);
    }
  }

  rect(x, y, w, h, hex, alpha = 255) {
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        this.px(x + dx, y + dy, hex, alpha);
      }
    }
  }

  ellipse(cx, cy, rx, ry, hex, alpha = 255) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const nx = (x - cx) / rx;
        const ny = (y - cy) / ry;
        if (nx * nx + ny * ny <= 1.0) this.px(x, y, hex, alpha);
      }
    }
  }

  line(x0, y0, x1, y1, hex, thickness = 1) {
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = x0 + (x1 - x0) * t;
      const y = y0 + (y1 - y0) * t;
      for (let oy = 0; oy < thickness; oy++) {
        for (let ox = 0; ox < thickness; ox++) {
          this.px(x + ox, y + oy, hex);
        }
      }
    }
  }

  isOpaque(x, y) {
    if (x < 0 || y < 0 || x >= this.size || y >= this.size) return false;
    return this.data[(y * this.size + x) * 4 + 3] > 180;
  }

  /** Professional pixel-art 1px dark outline pass around opaque silhouette */
  applyOutline(outlineHex = '#090b12') {
    const copy = new Uint8ClampedArray(this.data);
    const [r, g, b, a] = hexToRgba(outlineHex, 255);
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (let y = 1; y < this.size - 1; y++) {
      for (let x = 1; x < this.size - 1; x++) {
        const idx = (y * this.size + x) * 4;
        if (copy[idx + 3] > 20) continue;
        let touches = false;
        for (const [dx, dy] of dirs) {
          const nIdx = ((y + dy) * this.size + (x + dx)) * 4;
          if (copy[nIdx + 3] > 190) {
            touches = true;
            break;
          }
        }
        if (touches) {
          this.data[idx] = r;
          this.data[idx + 1] = g;
          this.data[idx + 2] = b;
          this.data[idx + 3] = a;
        }
      }
    }
  }
}

// ============================================================================
// INDIVIDUAL MONSTER PIXEL-ART PAINTERS (10 Archetypes x 4 Animation Frames)
// ============================================================================

function drawSwarmer(t, f) {
  const bob = f === 1 ? -1 : f === 3 ? 1 : 0;
  const wingUp = f === 0 ? -4 : f === 1 ? -1 : f === 2 ? 3 : -1;

  // Translucent crystalline wings
  t.line(14, 15 + bob, 6, 9 + bob + wingUp, '#a855f7', 2);
  t.line(14, 16 + bob, 5, 13 + bob + wingUp, '#e879f9', 2);
  t.line(18, 15 + bob, 26, 9 + bob + wingUp, '#a855f7', 2);
  t.line(18, 16 + bob, 27, 13 + bob + wingUp, '#e879f9', 2);

  // Segmented crystal abdomen + glowing stinger
  t.ellipse(16, 21 + bob, 4.5, 4, '#581c87');
  t.ellipse(16, 20 + bob, 3, 2.5, '#9333ea');
  t.rect(15, 24 + bob, 2, 3, '#f0abfc');
  t.px(16, 27 + bob, '#ffffff');

  // Thorax & Head
  t.ellipse(16, 15 + bob, 5.5, 4.5, '#6b21a8');
  t.ellipse(16, 14 + bob, 3.8, 3, '#c084fc');
  t.rect(14, 11 + bob, 4, 2, '#f5d0fe');

  // Mandibles
  const bite = f % 2 === 0 ? 0 : 1;
  t.line(12, 13 + bob, 9 + bite, 10 + bob, '#f8fafc', 1);
  t.line(20, 13 + bob, 23 - bite, 10 + bob, '#f8fafc', 1);

  // Glowing Crimson Eyes
  t.rect(13, 14 + bob, 2, 2, '#fb7185');
  t.rect(17, 14 + bob, 2, 2, '#fb7185');
  t.px(14, 14 + bob, '#fff1f2');
  t.px(18, 14 + bob, '#fff1f2');
}

function drawCinderKnight(t, f) {
  const step = f === 1 ? 1 : f === 3 ? -1 : 0;
  const bob = f % 2 === 1 ? -1 : 0;

  // Blazing Flame Plume
  const fx = f % 2 === 0 ? 0 : 1;
  t.rect(14 + fx, 3 + bob, 4, 3, '#f97316');
  t.rect(15 - fx, 2 + bob, 2, 3, '#fde047');
  t.px(16, 1 + bob, '#fef9c3');

  // Armored Legs
  t.rect(11, 22, 4, 6 + (step > 0 ? 1 : 0), '#334155');
  t.rect(17, 22, 4, 6 + (step < 0 ? 1 : 0), '#1e293b');
  t.rect(10, 27, 5, 2, '#475569');
  t.rect(17, 27, 5, 2, '#334155');

  // Armored Torso & Fiery Chest Rift
  t.rect(10, 13 + bob, 12, 10, '#3f2021');
  t.rect(11, 14 + bob, 10, 8, '#7f1d1d');
  t.rect(14, 15 + bob, 4, 6, '#ea580c');
  t.rect(15, 16 + bob, 2, 4, '#fde047');

  // Spiked Shoulder Pauldrons
  t.rect(7, 13 + bob, 4, 5, '#475569');
  t.rect(21, 13 + bob, 4, 5, '#475569');
  t.px(7, 12 + bob, '#cbd5e1');
  t.px(24, 12 + bob, '#cbd5e1');

  // Horned Greathelm
  t.rect(11, 6 + bob, 10, 7, '#1e293b');
  t.rect(12, 7 + bob, 8, 5, '#334155');
  t.line(11, 7 + bob, 8, 4 + bob, '#e2e8f0', 1);
  t.line(21, 7 + bob, 24, 4 + bob, '#e2e8f0', 1);
  t.rect(13, 9 + bob, 2, 2, '#fde047');
  t.rect(17, 9 + bob, 2, 2, '#fde047');

  // Blazing Greatsword (Right hand)
  const swY = f === 2 ? -2 : 0;
  t.rect(25, 6 + bob + swY, 2, 14, '#f97316');
  t.rect(26, 7 + bob + swY, 1, 12, '#fef08a');
  t.rect(23, 19 + bob + swY, 6, 2, '#fbbf24');
  t.rect(25, 21 + bob + swY, 2, 3, '#78350f');
}

function drawAegisConstruct(t, f) {
  const bob = f % 2 === 1 ? -1 : 0;
  const step = f === 1 ? 1 : f === 3 ? -1 : 0;

  // Heavy Stone Legs
  t.rect(10, 22, 5, 6 + (step > 0 ? 1 : 0), '#475569');
  t.rect(17, 22, 5, 6 + (step < 0 ? 1 : 0), '#334155');

  // Wide Beveled Stone Chassis
  t.rect(8, 12 + bob, 16, 11, '#475569');
  t.rect(9, 13 + bob, 14, 9, '#64748b');
  t.rect(10, 14 + bob, 12, 2, '#94a3b8');

  // Glowing Runic Aegis Core
  const glow = f % 2 === 0 ? '#38bdf8' : '#7dd3fc';
  t.rect(14, 16 + bob, 4, 4, '#0284c7');
  t.rect(15, 17 + bob, 2, 2, glow);

  // Broad Shoulder Blocks
  t.rect(5, 12 + bob, 4, 8, '#334155');
  t.rect(6, 13 + bob, 2, 6, '#94a3b8');
  t.rect(23, 12 + bob, 4, 8, '#334155');

  // Monolith Helm + Visor
  t.rect(11, 5 + bob, 10, 7, '#334155');
  t.rect(12, 6 + bob, 8, 5, '#64748b');
  t.rect(13, 8 + bob, 6, 2, glow);
  t.rect(15, 8 + bob, 2, 2, '#f0f9ff');

  // Runic Tower Shield (Left side)
  t.rect(3, 14 + bob, 4, 12, '#cbd5e1');
  t.rect(4, 15 + bob, 2, 10, '#38bdf8');
}

function drawShrineWarden(t, f) {
  const hover = f === 0 ? 0 : f === 1 ? -2 : f === 2 ? -1 : 1;

  // Floating Golden Arcane Crown/Halo
  t.rect(11, 3 + hover, 10, 2, '#fbbf24');
  t.px(16, 2 + hover, '#fef08a');
  t.px(10, 4 + hover, '#f59e0b');
  t.px(21, 4 + hover, '#f59e0b');

  // Flowing Tattered Robes
  t.rect(10, 13 + hover, 12, 12, '#1e1b4b');
  t.rect(11, 14 + hover, 10, 10, '#312e81');
  t.rect(13, 15 + hover, 6, 9, '#fbbf24');
  t.rect(14, 16 + hover, 4, 7, '#4338ca');
  // Floating hem wisps
  const sway = f % 2 === 0 ? 0 : 1;
  t.rect(10 + sway, 25 + hover, 3, 3, '#312e81');
  t.rect(15, 25 + hover, 3, 4, '#4338ca');
  t.rect(19 - sway, 25 + hover, 3, 3, '#312e81');

  // Deep Hood & Glowing Mask Eyes
  t.ellipse(16, 10 + hover, 5.5, 4.5, '#312e81');
  t.ellipse(16, 10 + hover, 3.8, 3, '#090814');
  t.rect(13, 10 + hover, 2, 2, '#fde047');
  t.rect(17, 10 + hover, 2, 2, '#fde047');

  // Raised Runic Staff & Orb
  t.rect(25, 8 + hover, 2, 17, '#d97706');
  t.ellipse(26, 7 + hover, 3, 3, f % 2 === 0 ? '#38bdf8' : '#f472b6');
  t.px(26, 6 + hover, '#ffffff');
}

function drawArchRunesmith(t, f) {
  const hover = f === 1 ? -1 : f === 3 ? 1 : 0;

  // Royal Horned Crown
  t.rect(10, 4 + hover, 12, 3, '#d97706');
  t.rect(10, 2 + hover, 2, 3, '#fde047');
  t.rect(15, 1 + hover, 2, 4, '#fef08a');
  t.rect(20, 2 + hover, 2, 3, '#fde047');

  // Billowing Grand Mantle
  t.rect(6, 12 + hover, 20, 14, '#581c87');
  t.rect(8, 13 + hover, 16, 13, '#7e22ce');
  t.rect(11, 13 + hover, 10, 13, '#1e1b2e');
  t.rect(12, 14 + hover, 8, 2, '#fbbf24');
  t.rect(12, 18 + hover, 8, 2, '#fbbf24');
  t.rect(12, 22 + hover, 8, 2, '#fbbf24');

  // Elemental Chest Core (Cycles colors!)
  const coreCol = ['#f97316', '#38bdf8', '#e879f9', '#fde047'][f];
  t.ellipse(16, 18 + hover, 3, 3, coreCol);
  t.px(16, 18 + hover, '#ffffff');

  // Masked Face + Glowing Eyes
  t.rect(11, 7 + hover, 10, 6, '#0f172a');
  t.rect(13, 9 + hover, 2, 2, '#f43f5e');
  t.rect(17, 9 + hover, 2, 2, '#f43f5e');

  // Orbiting Elemental Rune Tablets (Left & Right)
  const orbY = f % 2 === 0 ? -1 : 1;
  t.rect(2, 10 + hover + orbY, 4, 6, '#38bdf8');
  t.rect(3, 11 + hover + orbY, 2, 4, '#e0f2fe');
  t.rect(26, 10 + hover - orbY, 4, 6, '#f97316');
  t.rect(27, 11 + hover - orbY, 2, 4, '#ffedd5');
}

function drawSentinel(t, f) {
  const step = f === 1 ? 1 : f === 3 ? -1 : 0;
  const bob = f % 2 === 1 ? -1 : 0;

  // Marching Brass Greaves
  t.rect(11, 22, 3, 6 + (step > 0 ? 1 : 0), '#b45309');
  t.rect(17, 22, 3, 6 + (step < 0 ? 1 : 0), '#92400e');
  t.rect(10, 27, 4, 2, '#78350f');
  t.rect(17, 27, 4, 2, '#78350f');

  // Crimson Tabard & Brass Armor
  t.rect(10, 13 + bob, 11, 10, '#991b1b');
  t.rect(11, 14 + bob, 9, 8, '#b91c1c');
  t.rect(13, 14 + bob, 5, 8, '#d97706');
  t.rect(14, 15 + bob, 3, 3, '#fbbf24');

  // Shoulder Pauldrons
  t.rect(8, 13 + bob, 3, 4, '#f59e0b');
  t.rect(20, 13 + bob, 3, 4, '#f59e0b');

  // Porcelain & Brass Plumed Helm
  t.rect(14, 3 + bob, 3, 3, '#dc2626');
  t.rect(11, 6 + bob, 9, 7, '#e2e8f0');
  t.rect(12, 7 + bob, 7, 5, '#cbd5e1');
  t.rect(11, 6 + bob, 9, 2, '#d97706');
  t.rect(14, 9 + bob, 6, 2, '#0f172a');
  t.rect(16, 9 + bob, 3, 2, '#fde047');

  // Tall Clockwork Halberd
  t.rect(24, 5 + bob, 2, 23, '#92400e');
  t.rect(23, 3 + bob, 5, 6, '#cbd5e1');
  t.rect(26, 4 + bob, 2, 4, '#f8fafc');
}

function drawAutomaton(t, f) {
  const bob = f % 2 === 1 ? -1 : 0;
  const step = f === 1 ? 1 : f === 3 ? -1 : 0;

  // Twin Steam Exhaust Pipes on Back
  t.rect(7, 4 + bob, 3, 8, '#475569');
  t.rect(22, 4 + bob, 3, 8, '#475569');
  if (f % 2 === 0) {
    t.rect(7, 2 + bob, 3, 2, '#cbd5e1', 180);
    t.rect(22, 1 + bob, 3, 2, '#cbd5e1', 180);
  }

  // Heavy Treads / Legs
  t.rect(9, 23, 5, 5 + (step > 0 ? 1 : 0), '#451a03');
  t.rect(18, 23, 5, 5 + (step < 0 ? 1 : 0), '#451a03');

  // Massive Riveted Brass Torso
  t.rect(7, 11 + bob, 18, 13, '#92400e');
  t.rect(8, 12 + bob, 16, 11, '#b45309');
  t.rect(9, 12 + bob, 14, 2, '#f59e0b');

  // Blazing Furnace Belly Grate
  t.rect(11, 15 + bob, 10, 6, '#451a03');
  const fireCol = f % 2 === 0 ? '#f97316' : '#fbbf24';
  t.rect(12, 16 + bob, 8, 4, fireCol);
  t.rect(14, 16 + bob, 1, 4, '#292524');
  t.rect(17, 16 + bob, 1, 4, '#292524');

  // Domed Iron Head + Glowing Eye Slit
  t.ellipse(16, 9 + bob, 5.5, 4, '#78350f');
  t.rect(12, 8 + bob, 8, 2, '#fde047');

  // Hydraulic Piston Fists
  const fistY = f === 2 ? 2 : 0;
  t.rect(3, 15 + bob + fistY, 5, 8, '#d97706');
  t.rect(4, 16 + bob + fistY, 3, 6, '#fbbf24');
  t.rect(24, 15 + bob - fistY, 5, 8, '#d97706');
  t.rect(25, 16 + bob - fistY, 3, 6, '#fbbf24');
}

function drawRaider(t, f) {
  const step = f === 1 ? 2 : f === 3 ? -2 : 0;
  const bob = f % 2 === 1 ? -1 : 0;

  // Agile Striding Boots
  t.rect(11 + (step > 0 ? 1 : 0), 22, 3, 6, '#292524');
  t.rect(18 + (step < 0 ? -1 : 0), 22, 3, 6, '#1c1917');

  // Dark Cloak & Crimson Brigandine
  t.rect(9, 14 + bob, 14, 9, '#7f1d1d');
  t.rect(11, 14 + bob, 10, 8, '#b91c1c');
  t.rect(12, 17 + bob, 8, 2, '#78350f'); // Belt
  t.rect(15, 17 + bob, 2, 2, '#fbbf24'); // Buckle

  // Pointed Bandit Hood & Scarf Mask
  t.ellipse(16, 10 + bob, 5.5, 5, '#991b1b');
  t.rect(14, 4 + bob, 4, 3, '#7f1d1d');
  t.rect(12, 9 + bob, 8, 4, '#1c1917');
  t.rect(13, 10 + bob, 2, 2, '#fde047');
  t.rect(17, 10 + bob, 2, 2, '#fde047');

  // Dual Curved Steel Daggers
  const slash = f === 2 ? -2 : 0;
  t.line(8, 18 + bob, 4, 13 + bob + slash, '#e2e8f0', 2);
  t.line(24, 18 + bob, 28, 13 + bob - slash, '#e2e8f0', 2);
}

function drawBulwark(t, f) {
  const step = f === 1 ? 1 : f === 3 ? -1 : 0;
  const bob = f % 2 === 1 ? -1 : 0;

  // Plated Greaves
  t.rect(11, 22, 4, 6 + (step > 0 ? 1 : 0), '#334155');
  t.rect(17, 22, 4, 6 + (step < 0 ? 1 : 0), '#1e293b');

  // Heavy Steel Cuirass
  t.rect(9, 13 + bob, 13, 10, '#475569');
  t.rect(10, 14 + bob, 11, 8, '#64748b');
  t.rect(14, 14 + bob, 3, 8, '#fbbf24');

  // Crested Knight Greathelm
  t.rect(14, 3 + bob, 4, 3, '#fbbf24');
  t.rect(11, 6 + bob, 10, 7, '#475569');
  t.rect(12, 7 + bob, 8, 5, '#94a3b8');
  t.rect(13, 9 + bob, 6, 2, '#0f172a');
  t.rect(14, 9 + bob, 2, 2, '#fde047');
  t.rect(17, 9 + bob, 2, 2, '#fde047');

  // Gilded Tower Shield (Front-Right)
  t.rect(20, 11 + bob, 7, 15, '#b45309');
  t.rect(21, 12 + bob, 5, 13, '#fbbf24');
  t.rect(22, 14 + bob, 3, 9, '#475569');
  t.rect(23, 16 + bob, 1, 5, '#fef08a');

  // Steel Spear (Left)
  t.rect(6, 5 + bob, 2, 21, '#78350f');
  t.rect(5, 3 + bob, 4, 4, '#e2e8f0');
}

function drawSiegeGolem(t, f) {
  const bob = f % 2 === 1 ? -1 : 0;
  const slam = f === 2 ? 2 : 0;

  // Massive Stone Legs
  t.rect(8, 22, 6, 7, '#57534e');
  t.rect(18, 22, 6, 7, '#44403c');

  // Hulking Cracked-Stone Torso
  t.rect(6, 10 + bob, 20, 13, '#57534e');
  t.rect(7, 11 + bob, 18, 11, '#78716c');
  t.rect(8, 11 + bob, 16, 2, '#a8a29e');

  // Glowing Molten Rune Core & Cracks
  const lava = f % 2 === 0 ? '#f97316' : '#fbbf24';
  t.ellipse(16, 16 + bob, 3.5, 3.5, '#dc2626');
  t.ellipse(16, 16 + bob, 2, 2, lava);
  t.line(16, 16 + bob, 11, 20 + bob, lava, 1);
  t.line(16, 16 + bob, 21, 13 + bob, lava, 1);

  // Bronze Crown-Brow & Glowing Eyes
  t.rect(10, 4 + bob, 12, 7, '#44403c');
  t.rect(11, 5 + bob, 10, 2, '#d97706');
  t.rect(12, 7 + bob, 3, 2, '#fde047');
  t.rect(17, 7 + bob, 3, 2, '#fde047');

  // Colossal Boulder Fists
  t.rect(2, 13 + bob + slam, 5, 11, '#44403c');
  t.rect(3, 14 + bob + slam, 3, 9, '#78716c');
  t.rect(25, 13 + bob - slam, 5, 11, '#44403c');
  t.rect(26, 14 + bob - slam, 3, 9, '#78716c');
  // Mossy shoulder tufts
  t.rect(6, 9 + bob, 4, 2, '#15803d');
  t.rect(22, 9 + bob, 4, 2, '#15803d');
}

const PAINTERS = {
  swarmer: drawSwarmer,
  cinder_knight: drawCinderKnight,
  aegis_construct: drawAegisConstruct,
  shrine_warden: drawShrineWarden,
  arch_runesmith: drawArchRunesmith,
  sentinel: drawSentinel,
  automaton: drawAutomaton,
  raider: drawRaider,
  bulwark: drawBulwark,
  siege_golem: drawSiegeGolem,
};

// ============================================================================
// PNG ENCODER (Zero Dependencies — Pure Node zlib)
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
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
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
// COMPILE MASTER SPRITE SHEET & ATLAS
// ============================================================================
const master = new Uint8ClampedArray(SHEET_W * SHEET_H * 4);
const atlasEntries = {};

MONSTERS.forEach((m, rowIdx) => {
  const paint = PAINTERS[m.key];
  atlasEntries[m.key] = {
    name: m.name,
    game: m.game,
    row: rowIdx,
    y: rowIdx * TILE,
    tileSize: TILE,
    frames: FRAMES,
  };

  for (let f = 0; f < FRAMES; f++) {
    const tc = new TileCanvas(TILE);
    paint(tc, f);
    tc.applyOutline('#080a12');

    // Blit tile into master sheet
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

// Build a crisp 3x preview sheet on a dark slate grid backdrop for README showcase
const SCALE = 3;
const PREV_W = SHEET_W * SCALE;
const PREV_H = SHEET_H * SCALE;
const preview = new Uint8ClampedArray(PREV_W * PREV_H * 4);

for (let y = 0; y < PREV_H; y++) {
  for (let x = 0; x < PREV_W; x++) {
    const sx = Math.floor(x / SCALE);
    const sy = Math.floor(y / SCALE);
    const sIdx = (sy * SHEET_W + sx) * 4;
    const pIdx = (y * PREV_W + x) * 4;
    const isGridLine = x % (TILE * SCALE) === 0 || y % (TILE * SCALE) === 0;
    const bgR = isGridLine ? 34 : 15;
    const bgG = isGridLine ? 42 : 20;
    const bgB = isGridLine ? 66 : 36;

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

fs.writeFileSync(path.join(assetsDir, 'enemies-tileset.png'), encodePng(SHEET_W, SHEET_H, master));
fs.writeFileSync(
  path.join(assetsDir, 'enemies-tileset.json'),
  JSON.stringify(
    {
      image: './assets/enemies-tileset.png',
      tileSize: TILE,
      framesPerRow: FRAMES,
      sheetWidth: SHEET_W,
      sheetHeight: SHEET_H,
      enemies: atlasEntries,
    },
    null,
    2
  )
);
fs.writeFileSync(path.join(shotsDir, 'enemies-tileset-sheet.png'), encodePng(PREV_W, PREV_H, preview));

console.log(`Generated enemies-tileset.png (${SHEET_W}x${SHEET_H}, ${ROWS} enemies x ${FRAMES} frames) + JSON atlas + preview sheet.`);
