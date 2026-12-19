import { performanceProfile } from './PerformanceProfile';
import { settingsStore } from '../storage/SettingsStore';
import { enemyTileset, type EnemySpriteKey } from './EnemyTileset';
import { HERO_FRAMES, heroTileset, type HeroSpriteVariant } from './HeroTileset';

/**
 * Unified Pixel-Art Character, Mob & Weapon Renderer (zero per-frame gradients, zero shadowBlur).
 * Heroes animate from public/assets/heroes-tileset.png with crisp layered weapon/aim cues and
 * flat vector fallbacks; all 10 enemy archetypes animate from public/assets/enemies-tileset.png.
 */

export function drawDropShadow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry = rx * 0.55
): void {
  ctx.save();
  ctx.fillStyle = 'rgba(3, 6, 14, 0.52)';
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Diegetic 0.4s expanding warning telegraph ring before enemy attacks */
export function drawTelegraphRing(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  progress: number, // 0..1
  color: string
): void {
  const p = Math.max(0, Math.min(1, progress));
  ctx.save();
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.25 + p * 0.65;
  ctx.lineWidth = 2.5;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.arc(x, y, radius * (0.45 + 0.55 * p), 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

/**
 * Subtle diegetic detection/aggro range ring around an enemy.
 * Single solid circle + 4 crisp cardinal tick marks (zero dashed-arc overhead on Android Skia).
 */
export function drawDetectionRange(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  range: number,
  alerted: boolean,
  idleColor = '#94a3b8'
): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, range, 0, Math.PI * 2);
  // Skip giant alpha-blended interior fills on mobile 'low' tier to protect TBDR GPU fill-rate
  if (performanceProfile.getTier() !== 'low') {
    ctx.fillStyle = alerted ? 'rgba(244, 63, 94, 0.045)' : 'rgba(148, 163, 184, 0.02)';
    ctx.fill();
  }

  ctx.strokeStyle = alerted ? 'rgba(251, 113, 133, 0.42)' : idleColor;
  ctx.globalAlpha = alerted ? 0.68 : 0.22;
  ctx.lineWidth = alerted ? 1.6 : 1.15;
  ctx.stroke();

  // 4 crisp cardinal tick marks (N, S, E, W)
  const tickIn = Math.max(4, Math.min(8, range * 0.045));
  const tickOut = 3;
  ctx.globalAlpha = alerted ? 0.82 : 0.34;
  ctx.beginPath();
  ctx.moveTo(x, y - range - tickOut);
  ctx.lineTo(x, y - range + tickIn);
  ctx.moveTo(x, y + range - tickIn);
  ctx.lineTo(x, y + range + tickOut);
  ctx.moveTo(x - range - tickOut, y);
  ctx.lineTo(x - range + tickIn, y);
  ctx.moveTo(x + range - tickIn, y);
  ctx.lineTo(x + range + tickOut, y);
  ctx.stroke();
  ctx.restore();
}

/**
 * GAME 1 HERO: Vaelen, Oathbound Arcanist (Runeslinger)
 */
export function drawVaelen(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  aimX: number,
  aimY: number,
  coreColor: string,
  nowSec: number,
  opts: {
    invuln?: number;
    dashing?: boolean;
    moveSpeed?: number;
    attacking?: boolean;
    hitFlash?: boolean;
    scaleX?: number;
    scaleY?: number;
  } = {}
): void {
  const aimAngle = Math.atan2(aimY, aimX);
  const moving = (opts.moveSpeed ?? 0) > 25;
  const bob = opts.dashing ? 0 : Math.sin(nowSec * 9) * (moving ? 1.8 : 0.7);
  const flipX = aimX < -0.02;

  drawDropShadow(ctx, x, y + 14, 16, 8);

  ctx.save();
  ctx.translate(x, y + bob);
  const blinkFlash =
    Boolean(opts.hitFlash) ||
    Boolean(opts.invuln && opts.invuln > 0 && Math.floor(opts.invuln * 20) % 2 === 0);
  if (opts.invuln && opts.invuln > 0 && Math.floor(opts.invuln * 22) % 2 === 0) {
    ctx.globalAlpha = 0.62;
  }

  // Diegetic Aim Sightline (crisp thin solid ray + tip pip, zero dashed-path cost)
  ctx.save();
  ctx.strokeStyle = coreColor;
  ctx.globalAlpha = 0.28;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(aimX * 16, aimY * 16);
  ctx.lineTo(aimX * 102, aimY * 102);
  ctx.stroke();
  ctx.fillStyle = coreColor;
  ctx.globalAlpha = 0.72;
  ctx.beginPath();
  ctx.arc(aimX * 102, aimY * 102, 2.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Select animated hero sprite frame & squash-and-stretch
  const frame = opts.dashing
    ? HERO_FRAMES.DASH
    : opts.attacking
    ? HERO_FRAMES.ATTACK
    : moving
    ? Math.floor(nowSec * 9.5) % 2 === 0
      ? HERO_FRAMES.RUN_0
      : HERO_FRAMES.RUN_1
    : Math.floor(nowSec * 2.6) % 2 === 0
    ? HERO_FRAMES.IDLE_0
    : HERO_FRAMES.IDLE_1;

  const baseSx = opts.dashing ? 1.14 : opts.attacking ? 1.07 : 1;
  const baseSy = opts.dashing ? 0.88 : opts.attacking ? 0.94 : 1;
  const scaleX = (opts.scaleX ?? 1) * baseSx;
  const scaleY = (opts.scaleY ?? 1) * baseSy;
  const variant: HeroSpriteVariant = blinkFlash ? 'flash' : 'normal';

  const drawn = heroTileset.draw(ctx, 'vaelen', {
    x: 0,
    y: -3,
    size: 48,
    frame,
    flipX,
    scaleX,
    scaleY,
    variant,
  });

  if (!drawn) {
    // Clean flat vector fallback (zero gradients)
    ctx.save();
    ctx.rotate(aimAngle + Math.PI);
    const flutter = Math.sin(nowSec * 12) * 3.5;
    ctx.fillStyle = opts.dashing ? '#7dd3fc' : '#1d4ed8';
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-4, -12);
    ctx.quadraticCurveTo(14, -15 + flutter, 22, -7 + flutter);
    ctx.lineTo(18, 0);
    ctx.lineTo(22, 7 - flutter);
    ctx.quadraticCurveTo(14, 15 - flutter, -4, 12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = blinkFlash ? '#ffffff' : '#1e3a8a';
    ctx.beginPath();
    ctx.arc(0, 0, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3b82f6';
    ctx.beginPath();
    ctx.arc(-3, -3, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 15, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(aimX * 3, aimY * 3, 9, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.rotate(aimAngle);
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(6.5, -3, 1.8, 0, Math.PI * 2);
    ctx.arc(6.5, 3, 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Layered Active Core Crystal Cue along Aim Vector (zero shadowBlur, zero gradients)
  ctx.save();
  ctx.rotate(aimAngle);
  const tipX = opts.attacking ? 26 : 22;
  ctx.fillStyle = coreColor;
  ctx.globalAlpha = opts.attacking ? 0.42 : 0.26;
  ctx.beginPath();
  ctx.arc(tipX, 0, opts.attacking ? 10.5 : 7.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = coreColor;
  ctx.beginPath();
  ctx.moveTo(tipX + 5, 0);
  ctx.lineTo(tipX - 2, -3.5);
  ctx.lineTo(tipX - 2, 3.5);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(tipX, 0, 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Orbiting Grimoire Orb (layered flat glow halo)
  const orbAngle = nowSec * 2.8;
  const ox = Math.cos(orbAngle) * 24;
  const oy = Math.sin(orbAngle) * 24;
  ctx.fillStyle = 'rgba(251, 191, 36, 0.28)';
  ctx.beginPath();
  ctx.arc(ox, oy, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fef3c7';
  ctx.beginPath();
  ctx.arc(ox, oy, 3.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/**
 * GAME 2 HERO: Seraphina, Chrono-Dragoon (Aether-Clock Citadel)
 */
export function drawSeraphina(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  facing: number,
  aimX: number,
  aimY: number,
  nowSec: number,
  opts: {
    vx: number;
    vy: number;
    onGround: boolean;
    invuln: number;
    phaseTimer: number;
    slashTimer: number;
    dashTimer: number;
    attacking?: boolean;
    hitFlash?: boolean;
    scaleX?: number;
    scaleY?: number;
  }
): void {
  // Responsive Squash & Stretch based on dash, vertical velocity & caller overrides
  let sx = opts.scaleX ?? 1;
  let sy = opts.scaleY ?? 1;
  if (opts.dashTimer > 0) {
    sx *= 1.14;
    sy *= 0.88;
  } else if (!opts.onGround) {
    const stretch = Math.min(0.14, Math.abs(opts.vy) * 0.00022);
    sx *= 1 - stretch;
    sy *= 1 + stretch;
  }

  ctx.save();
  ctx.translate(x, y);

  const blinkFlash =
    Boolean(opts.hitFlash) ||
    (opts.invuln > 0 && Math.floor(opts.invuln * 20) % 2 === 0);
  if (opts.invuln > 0 && Math.floor(opts.invuln * 22) % 2 === 0) ctx.globalAlpha = 0.56;
  if (opts.phaseTimer > 0) ctx.globalAlpha = 0.68;

  // Diegetic Aim Sightline (crisp solid ray + gold reticle dot)
  ctx.save();
  ctx.strokeStyle = 'rgba(253, 224, 71, 0.28)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(aimX * 14, -2 + aimY * 14);
  ctx.lineTo(aimX * 92, -2 + aimY * 92);
  ctx.stroke();
  ctx.fillStyle = 'rgba(254, 240, 138, 0.72)';
  ctx.beginPath();
  ctx.arc(aimX * 92, -2 + aimY * 92, 2.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const running = opts.onGround && Math.abs(opts.vx) > 20;
  const frame =
    opts.dashTimer > 0 || opts.phaseTimer > 0
      ? HERO_FRAMES.DASH
      : opts.slashTimer > 0 || opts.attacking
      ? HERO_FRAMES.ATTACK
      : running
      ? Math.floor(nowSec * 10.5) % 2 === 0
        ? HERO_FRAMES.RUN_0
        : HERO_FRAMES.RUN_1
      : !opts.onGround
      ? Math.abs(opts.vx) > 150
        ? HERO_FRAMES.DASH
        : HERO_FRAMES.RUN_0
      : Math.floor(nowSec * 2.6) % 2 === 0
      ? HERO_FRAMES.IDLE_0
      : HERO_FRAMES.IDLE_1;

  const variant: HeroSpriteVariant = blinkFlash
    ? 'flash'
    : opts.phaseTimer > 0
    ? 'phase'
    : 'normal';

  const drawn = heroTileset.draw(ctx, 'seraphina', {
    x: 0,
    y: -2,
    size: 50,
    frame,
    flipX: facing < 0,
    scaleX: sx,
    scaleY: sy,
    variant,
  });

  if (!drawn) {
    // Clean flat vector fallback (zero gradients)
    ctx.save();
    ctx.scale(sx, sy);

    const runCycle = Math.abs(opts.vx) > 20 ? Math.sin(nowSec * 16) : Math.sin(nowSec * 3) * 0.3;
    ctx.fillStyle = opts.phaseTimer > 0 ? '#a855f7' : '#be123c';
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-facing * 4, -10);
    ctx.quadraticCurveTo(
      -facing * (18 + Math.abs(opts.vx) * 0.02),
      -2 + runCycle * 4,
      -facing * 20,
      14 + runCycle * 3
    );
    ctx.lineTo(-facing * 6, 12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    const legSwing = opts.onGround && Math.abs(opts.vx) > 20 ? Math.sin(nowSec * 16) * 5 : 2;
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-4, 8);
    ctx.lineTo(-4 - legSwing, h / 2 - 2);
    ctx.moveTo(4, 8);
    ctx.lineTo(4 + legSwing, h / 2 - 2);
    ctx.stroke();

    ctx.fillStyle = blinkFlash ? '#ffffff' : opts.phaseTimer > 0 ? '#9333ea' : '#1e3a8a';
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(-w / 2 + 2, -9, w - 4, 21, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(facing * 2, 0, 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, -15, 9.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(facing > 0 ? 1 : -8, -17, 7, 3);
    ctx.restore();
  }

  // Crisp Ornate Brass Flintlock Cue oriented along exact 360° Aim Vector
  const aimAngle = Math.atan2(aimY, aimX);
  ctx.save();
  ctx.translate(0, -2);
  ctx.rotate(aimAngle);
  ctx.fillStyle = '#78350f';
  ctx.fillRect(6, -2, 8, 4);
  ctx.fillStyle = '#fbbf24';
  ctx.fillRect(13, -1.5, 13, 3);
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(24, -2, 3, 4);
  if (opts.attacking && opts.slashTimer <= 0) {
    ctx.fillStyle = 'rgba(254, 240, 138, 0.5)';
    ctx.beginPath();
    ctx.arc(29, 0, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(28, 0, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Dramatic Wide Multi-Arc Silver & Gold Rapier Cleave Smear (zero shadowBlur)
  if (opts.slashTimer > 0) {
    const progress = Math.max(0, Math.min(1, 1 - opts.slashTimer / 0.16));
    const fade = 1 - progress * 0.45;
    const startA = facing > 0 ? -1.15 : Math.PI - 1.15;
    const endA = facing > 0 ? 1.1 : Math.PI + 1.1;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = `rgba(251, 191, 36, ${(0.34 * fade).toFixed(2)})`;
    ctx.lineWidth = 17 * fade;
    ctx.beginPath();
    ctx.arc(facing * 16, 0, 48, startA, endA);
    ctx.stroke();

    ctx.strokeStyle = `rgba(254, 240, 138, ${(0.92 * fade).toFixed(2)})`;
    ctx.lineWidth = 7 * fade;
    ctx.beginPath();
    ctx.arc(facing * 16, 0, 48, startA + 0.08, endA - 0.08);
    ctx.stroke();

    ctx.strokeStyle = `rgba(248, 250, 252, ${(0.95 * fade).toFixed(2)})`;
    ctx.lineWidth = 3 * fade;
    ctx.beginPath();
    ctx.arc(facing * 16, 0, 40, startA + 0.18, endA - 0.16);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

/**
 * GAME 3 HERO: Kaelen, Valley Ranger (Chrono-Siege)
 */
export function drawKaelen(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  aimX: number,
  aimY: number,
  boltLoaded: boolean,
  nowSec: number,
  opts: {
    invuln?: number;
    rolling?: boolean;
    moveSpeed?: number;
    attacking?: boolean;
    hitFlash?: boolean;
    scaleX?: number;
    scaleY?: number;
  } = {}
): void {
  const aimAngle = Math.atan2(aimY, aimX);
  const moving = (opts.moveSpeed ?? 0) > 25;
  const bob = opts.rolling ? 0 : Math.sin(nowSec * 10) * (moving ? 1.7 : 0.6);
  const flipX = aimX < -0.02;

  drawDropShadow(ctx, x, y + 14, 16, 8);

  ctx.save();
  ctx.translate(x, y + bob);
  const blinkFlash =
    Boolean(opts.hitFlash) ||
    Boolean(opts.invuln && opts.invuln > 0 && Math.floor(opts.invuln * 20) % 2 === 0);
  if (opts.invuln && opts.invuln > 0 && Math.floor(opts.invuln * 22) % 2 === 0) {
    ctx.globalAlpha = 0.62;
  }

  // Crisp Emerald Aim Sightline + Crossbow Aim Reticle (zero dashed-path cost)
  ctx.save();
  ctx.strokeStyle = boltLoaded ? 'rgba(52, 211, 153, 0.34)' : 'rgba(148, 163, 184, 0.24)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(aimX * 16, aimY * 16);
  ctx.lineTo(aimX * 110, aimY * 110);
  ctx.stroke();

  const rx = aimX * 110;
  const ry = aimY * 110;
  ctx.strokeStyle = boltLoaded ? 'rgba(52, 211, 153, 0.78)' : 'rgba(203, 213, 225, 0.45)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(rx, ry, 5, 0, Math.PI * 2);
  ctx.stroke();
  if (boltLoaded) {
    ctx.fillStyle = '#a7f3d0';
    ctx.beginPath();
    ctx.arc(rx, ry, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  const frame = opts.rolling
    ? HERO_FRAMES.DASH
    : opts.attacking
    ? HERO_FRAMES.ATTACK
    : moving
    ? Math.floor(nowSec * 9.5) % 2 === 0
      ? HERO_FRAMES.RUN_0
      : HERO_FRAMES.RUN_1
    : Math.floor(nowSec * 2.6) % 2 === 0
    ? HERO_FRAMES.IDLE_0
    : HERO_FRAMES.IDLE_1;

  const baseSx = opts.rolling ? 1.15 : opts.attacking ? 1.07 : 1;
  const baseSy = opts.rolling ? 0.86 : opts.attacking ? 0.94 : 1;
  const scaleX = (opts.scaleX ?? 1) * baseSx;
  const scaleY = (opts.scaleY ?? 1) * baseSy;
  const variant: HeroSpriteVariant = blinkFlash ? 'flash' : 'normal';

  const drawn = heroTileset.draw(ctx, 'kaelen', {
    x: 0,
    y: -3,
    size: 48,
    frame,
    flipX,
    scaleX,
    scaleY,
    variant,
  });

  if (!drawn) {
    // Clean flat vector fallback (zero gradients)
    ctx.save();
    ctx.rotate(aimAngle);
    const flutter = Math.sin(nowSec * 11) * 2.5;
    ctx.fillStyle = '#065f46';
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-2, -13);
    ctx.quadraticCurveTo(-18, -12 + flutter, -21, 0);
    ctx.quadraticCurveTo(-18, 12 - flutter, -2, 13);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#78350f';
    ctx.beginPath();
    ctx.ellipse(0, -11, 6, 4.5, 0, 0, Math.PI * 2);
    ctx.ellipse(0, 11, 6, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = blinkFlash ? '#ffffff' : '#064e3b';
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#10b981';
    ctx.beginPath();
    ctx.arc(-2, -2, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#d1fae5';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Layered Mechanical Tether-Crossbow Aim Cue + Glowing Emerald Bolt Tip
  ctx.save();
  ctx.rotate(aimAngle);
  ctx.fillStyle = '#92400e';
  ctx.fillRect(8, -2, 13, 4);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(14, -9);
  ctx.quadraticCurveTo(21, 0, 14, 9);
  ctx.stroke();

  if (boltLoaded) {
    ctx.fillStyle = 'rgba(52, 211, 153, 0.34)';
    ctx.beginPath();
    ctx.arc(23, 0, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#34d399';
    ctx.beginPath();
    ctx.moveTo(27, 0);
    ctx.lineTo(20, -3);
    ctx.lineTo(20, 3);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ecfdf5';
    ctx.beginPath();
    ctx.arc(22.5, 0, 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  ctx.restore();
}

/**
 * GAME 1 ENEMIES: Rift Swarmer, Cinder Knight, Aegis Construct, Shrine Warden, Arch-Runesmith
 * Rendered using the unified pixel-art EnemyTileset sprite sheet with visible detection range ring.
 */
export function drawRuneslingerEnemy(
  ctx: CanvasRenderingContext2D,
  e: {
    x: number;
    y: number;
    radius: number;
    type: string;
    element: string;
    hp: number;
    maxHp: number;
    facing: number;
    chillTimer: number;
    hitFlash: number;
    attackCd: number;
    detectRange: number;
    alerted: boolean;
  },
  elColor: string,
  nowSec: number
): void {
  // Optional visible enemy detection/attack radius (user-toggleable in Settings)
  if (settingsStore.getShowEnemyRange()) {
    drawDetectionRange(ctx, e.x, e.y, e.detectRange, e.alerted, elColor);
  }
  drawDropShadow(ctx, e.x, e.y + e.radius * 0.88, e.radius * 0.95, e.radius * 0.45);

  // Attack Telegraph Ring (0.4s before firing while alerted!)
  if (e.alerted && e.attackCd > 0 && e.attackCd < 0.42) {
    drawTelegraphRing(ctx, e.x, e.y, e.radius + 20, 1 - e.attackCd / 0.42, elColor);
  }

  // Subtle Ground Elemental Ring (communicates elemental affinity clearly!)
  ctx.save();
  ctx.translate(e.x, e.y);
  ctx.strokeStyle = e.chillTimer > 0 ? '#7dd3fc' : elColor;
  ctx.globalAlpha = 0.65;
  ctx.lineWidth = e.type === 'BOSS' || e.type === 'WARDEN' ? 3 : 2;
  ctx.beginPath();
  ctx.ellipse(0, e.radius * 0.72, e.radius * 0.95, e.radius * 0.42, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Aegis Frontal Energy Shield Arc (fast layered glow)
  if (e.type === 'AEGIS') {
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.arc(0, 0, e.radius + 11, e.facing - 1.05, e.facing + 1.05);
    ctx.stroke();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.arc(0, 0, e.radius + 11, e.facing - 1.05, e.facing + 1.05);
    ctx.stroke();
  }
  ctx.restore();

  const spriteKey: EnemySpriteKey =
    e.type === 'SWARMER'
      ? 'swarmer'
      : e.type === 'KNIGHT'
      ? 'cinder_knight'
      : e.type === 'AEGIS'
      ? 'aegis_construct'
      : e.type === 'WARDEN'
      ? 'shrine_warden'
      : 'arch_runesmith';

  const spriteSize = e.type === 'BOSS' ? 86 : e.type === 'WARDEN' ? 68 : e.type === 'SWARMER' ? 40 : 52;
  const flipX = Math.cos(e.facing) < 0;

  const drawn = enemyTileset.draw(ctx, spriteKey, {
    x: e.x,
    y: e.y - 3,
    size: spriteSize,
    timeSec: nowSec,
    fps: e.type === 'SWARMER' ? 10 : 6,
    phaseOffset: (e.x + e.y) * 0.01,
    flipX,
    hitFlash: e.hitFlash > 0,
    chilled: e.chillTimer > 0,
  });

  if (!drawn) {
    ctx.fillStyle = elColor;
    ctx.beginPath();
    ctx.arc(e.x, e.y, e.radius, 0, Math.PI * 2);
    ctx.fill();
  }

  // Crisp HP Bar above sprite
  const bw = Math.max(36, e.radius * 2.2);
  const barY = e.y - spriteSize * 0.54 - 8;
  ctx.fillStyle = 'rgba(7, 11, 20, 0.9)';
  ctx.fillRect(e.x - bw / 2, barY, bw, 5);
  ctx.fillStyle = elColor;
  ctx.fillRect(e.x - bw / 2, barY, bw * Math.max(0, e.hp / e.maxHp), 5);
}

/**
 * GAME 2 ENEMIES: Clockwork Sentinel & Foundry Automaton
 * Rendered using the unified pixel-art EnemyTileset sprite sheet with Line-of-Sight vision cone,
 * detection radius ring, windup telegraph, and animated Halberd Cleave / Furnace Slam strikes!
 */
export function drawCitadelEnemy(
  ctx: CanvasRenderingContext2D,
  e: {
    x: number;
    y: number;
    vx: number;
    facing: number;
    hp: number;
    maxHp: number;
    type: 'sentinel' | 'automaton';
    hitFlash: number;
    detectRange: number;
    aiState: 'PATROL' | 'CHASE' | 'WINDUP' | 'ATTACK' | 'COOLDOWN';
    stateTimer: number;
    alerted: boolean;
  },
  nowSec: number
): void {
  const isHeavy = e.type === 'automaton';
  const spriteSize = isHeavy ? 60 : 50;
  const dir = e.facing >= 0 ? 1 : -1;
  const flipX = dir < 0;

  // 1. Optional Detection Range Ring + Directional Line-of-Sight Vision Cone
  if (settingsStore.getShowEnemyRange()) {
    drawDetectionRange(ctx, e.x, e.y, e.detectRange, e.alerted, isHeavy ? '#f59e0b' : '#fb7185');

    ctx.save();
    ctx.translate(e.x, e.y - 6);
    const coneAngle = dir > 0 ? 0 : Math.PI;
    const coneSpread = 0.36;
    const coneR = e.detectRange * 0.85;
    const a1 = coneAngle - coneSpread;
    const a2 = coneAngle + coneSpread;

    // Fast flat translucent vision wedge (zero per-frame gradient)
    ctx.fillStyle = e.alerted ? 'rgba(244, 63, 94, 0.14)' : 'rgba(251, 191, 36, 0.08)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, coneR, a1, a2);
    ctx.closePath();
    ctx.fill();

    // Subtle crisp leading rays
    ctx.strokeStyle = e.alerted ? 'rgba(251, 113, 133, 0.38)' : 'rgba(251, 191, 36, 0.24)';
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a1) * coneR, Math.sin(a1) * coneR);
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a2) * coneR, Math.sin(a2) * coneR);
    ctx.stroke();
    ctx.restore();
  }

  // 2. Windup Telegraph Ring & Recoil Stance
  let offsetX = 0;
  let offsetY = 0;
  if (e.aiState === 'WINDUP') {
    const prog = Math.max(0, Math.min(1, 1 - e.stateTimer / (isHeavy ? 0.48 : 0.36)));
    drawTelegraphRing(ctx, e.x, e.y, isHeavy ? 56 : 44, prog, isHeavy ? '#f97316' : '#fb7185');
    offsetX = -dir * prog * 7; // Pull back before lunge!
    offsetY = isHeavy ? -prog * 6 : 0;
  } else if (e.aiState === 'ATTACK') {
    const prog = Math.max(0, Math.min(1, 1 - e.stateTimer / 0.2));
    offsetX = dir * (1 - prog) * (isHeavy ? 12 : 16); // Forward strike lunge!
  }

  const fps = e.aiState === 'CHASE' ? 11 : e.aiState === 'ATTACK' ? 14 : isHeavy ? 5.5 : 7.5;
  const drawn = enemyTileset.draw(ctx, isHeavy ? 'automaton' : 'sentinel', {
    x: e.x + offsetX,
    y: e.y - 4 + offsetY,
    size: spriteSize,
    timeSec: nowSec,
    fps,
    phaseOffset: e.x * 0.02,
    flipX,
    hitFlash: e.hitFlash > 0,
  });

  if (!drawn) {
    ctx.fillStyle = isHeavy ? '#b45309' : '#991b1b';
    ctx.fillRect(e.x - 14, e.y - 20, 28, 40);
  }

  // 3. Animated Attack FX (Halberd Cleave Arc OR Furnace Ground Slam!)
  if (e.aiState === 'ATTACK') {
    const prog = Math.max(0, Math.min(1, 1 - e.stateTimer / 0.22));
    ctx.save();
    ctx.translate(e.x + offsetX, e.y);
    if (isHeavy) {
      // Foundry Automaton Molten Furnace Slam Shockwave (zero shadowBlur)
      ctx.strokeStyle = 'rgba(249, 115, 22, 0.32)';
      ctx.lineWidth = 14 * (1 - prog * 0.5);
      ctx.beginPath();
      ctx.arc(dir * 18, 12, 22 + prog * 42, Math.PI, 0);
      ctx.stroke();

      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 5.5 * (1 - prog * 0.5);
      ctx.beginPath();
      ctx.arc(dir * 18, 12, 22 + prog * 42, Math.PI, 0);
      ctx.stroke();

      ctx.fillStyle = `rgba(251, 146, 60, ${0.35 * (1 - prog)})`;
      ctx.beginPath();
      ctx.ellipse(dir * 18, 18, 30 + prog * 36, 10, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Clockwork Sentinel Sweeping Halberd Cleave Arc (zero shadowBlur)
      const sA = dir > 0 ? -1.15 : Math.PI - 1.15;
      const eA = dir > 0 ? 1.05 : Math.PI + 1.05;
      ctx.strokeStyle = 'rgba(251, 113, 133, 0.35)';
      ctx.lineWidth = 14 * (1 - prog * 0.45);
      ctx.beginPath();
      ctx.arc(dir * 14, -2, 48, sA, eA);
      ctx.stroke();

      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 6 * (1 - prog * 0.45);
      ctx.beginPath();
      ctx.arc(dir * 14, -2, 48, sA, eA);
      ctx.stroke();

      ctx.strokeStyle = '#fb7185';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(
        dir * 14,
        -2,
        36,
        dir > 0 ? -0.95 : Math.PI - 0.95,
        dir > 0 ? 0.9 : Math.PI + 0.9
      );
      ctx.stroke();
    }
    ctx.restore();
  }

  // 4. Alert Exclamation Badge + HP Bar
  const bw = isHeavy ? 46 : 36;
  const barY = e.y - spriteSize * 0.56 - 6;
  if (e.alerted) {
    ctx.font = '900 13px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = e.aiState === 'WINDUP' || e.aiState === 'ATTACK' ? '#fb7185' : '#fde047';
    ctx.fillText('!', e.x, barY - 6);
  }
  ctx.fillStyle = 'rgba(10, 8, 20, 0.9)';
  ctx.fillRect(e.x - bw / 2, barY, bw, 4.5);
  ctx.fillStyle = isHeavy ? '#f59e0b' : '#ef4444';
  ctx.fillRect(e.x - bw / 2, barY, bw * Math.max(0, e.hp / e.maxHp), 4.5);
}

/**
 * GAME 3 ENEMIES: Valley Raider, Iron Bulwark Knight, Siege Golem Boss
 * Rendered using the unified pixel-art EnemyTileset sprite sheet with visible detection range ring.
 */
export function drawSiegeEnemy(
  ctx: CanvasRenderingContext2D,
  e: {
    x: number;
    y: number;
    r: number;
    hp: number;
    maxHp: number;
    type: 'raider' | 'bulwark' | 'golem';
    facing: number;
    attackCd: number;
    flash: number;
    detectRange: number;
    alerted: boolean;
  },
  nowSec = performance.now() / 1000
): void {
  if (settingsStore.getShowEnemyRange()) {
    drawDetectionRange(ctx, e.x, e.y, e.detectRange, e.alerted, e.type === 'golem' ? '#f59e0b' : '#94a3b8');
  }
  drawDropShadow(ctx, e.x, e.y + e.r * 0.85, e.r * 0.98, e.r * 0.48);

  if (e.alerted && e.type === 'golem' && e.attackCd > 0 && e.attackCd < 0.45) {
    drawTelegraphRing(ctx, e.x, e.y, e.r + 24, 1 - e.attackCd / 0.45, '#f97316');
  }

  const spriteKey: EnemySpriteKey =
    e.type === 'golem' ? 'siege_golem' : e.type === 'bulwark' ? 'bulwark' : 'raider';
  const spriteSize = e.type === 'golem' ? 76 : e.type === 'bulwark' ? 54 : 46;
  const flipX = Math.cos(e.facing) < 0;

  const drawn = enemyTileset.draw(ctx, spriteKey, {
    x: e.x,
    y: e.y - 3,
    size: spriteSize,
    timeSec: nowSec,
    fps: e.type === 'raider' ? 8.5 : 5.5,
    phaseOffset: (e.x - e.y) * 0.015,
    flipX,
    hitFlash: e.flash > 0,
  });

  if (!drawn) {
    ctx.fillStyle = e.type === 'golem' ? '#78350f' : '#991b1b';
    ctx.beginPath();
    ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Iron Bulwark Directional Golden Tower Shield Arc (zero shadowBlur)
  if (e.type === 'bulwark') {
    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.32)';
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.arc(0, 0, e.r + 9, e.facing - 1.0, e.facing + 1.0);
    ctx.stroke();
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.arc(0, 0, e.r + 9, e.facing - 1.0, e.facing + 1.0);
    ctx.stroke();
    ctx.restore();
  }

  // HP Bar
  const bw = Math.max(36, e.r * 2.2);
  const barY = e.y - spriteSize * 0.56 - 6;
  ctx.fillStyle = 'rgba(10, 16, 12, 0.9)';
  ctx.fillRect(e.x - bw / 2, barY, bw, 4.5);
  ctx.fillStyle = e.type === 'golem' ? '#f59e0b' : '#ef4444';
  ctx.fillRect(e.x - bw / 2, barY, bw * Math.max(0, e.hp / e.maxHp), 4.5);
}
