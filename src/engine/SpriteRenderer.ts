import { settingsStore } from '../storage/SettingsStore';
import { enemyTileset, type EnemySpriteKey } from './EnemyTileset';

/**
 * Custom Procedural Character, Mob & Weapon Renderer.
 * Heroes use layered vector illustrations; all 10 enemy archetypes render
 * from the unified pixel-art EnemyTileset sprite sheet (public/assets/enemies-tileset.png).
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
 * Soft & translucent while idle; shifts to bright alert amber/crimson when engaged!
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
  ctx.fillStyle = alerted ? 'rgba(244, 63, 94, 0.045)' : 'rgba(148, 163, 184, 0.02)';
  ctx.fill();
  ctx.strokeStyle = alerted ? 'rgba(251, 113, 133, 0.36)' : idleColor;
  ctx.globalAlpha = alerted ? 0.72 : 0.16;
  ctx.lineWidth = alerted ? 1.8 : 1.25;
  ctx.setLineDash(alerted ? [10, 6] : [6, 10]);
  ctx.stroke();
  ctx.setLineDash([]);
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
  opts: { invuln?: number; dashing?: boolean; moveSpeed?: number } = {}
): void {
  const aimAngle = Math.atan2(aimY, aimX);
  const bob = Math.sin(nowSec * 9) * (opts.moveSpeed && opts.moveSpeed > 25 ? 2.2 : 0.8);

  drawDropShadow(ctx, x, y + 12, 16, 9);

  ctx.save();
  ctx.translate(x, y + bob);
  if (opts.invuln && opts.invuln > 0 && Math.floor(opts.invuln * 22) % 2 === 0) {
    ctx.globalAlpha = 0.48;
  }

  // Diegetic Aim Sightline
  ctx.save();
  ctx.strokeStyle = `${coreColor}50`;
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 6]);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(aimX * 105, aimY * 105);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // Flowing Cobalt & Gold Astral Cloak Trail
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

  // Shoulders / Tunic
  const bodyGrad = ctx.createRadialGradient(-4, -4, 2, 0, 0, 17);
  bodyGrad.addColorStop(0, '#60a5fa');
  bodyGrad.addColorStop(0.65, '#1e3a8a');
  bodyGrad.addColorStop(1, '#0f172a');
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.arc(0, 0, 15, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Hooded Crown & Glowing Arcane Eyes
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

  // Tri-Socketed Aether Wand + Glowing Crystal Tip
  ctx.strokeStyle = '#d97706';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(8, 8);
  ctx.lineTo(25, 5);
  ctx.stroke();

  // Zero-blur translucent glow halo + crystal tip
  ctx.fillStyle = coreColor;
  ctx.globalAlpha = 0.28;
  ctx.beginPath();
  ctx.arc(27, 5, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.moveTo(31, 4);
  ctx.lineTo(24, 1);
  ctx.lineTo(24, 9);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Orbiting Grimoire Orb (layered glow halo, zero shadowBlur)
  const orbAngle = nowSec * 2.8;
  const ox = Math.cos(orbAngle) * 23;
  const oy = Math.sin(orbAngle) * 23;
  ctx.fillStyle = 'rgba(251, 191, 36, 0.3)';
  ctx.beginPath();
  ctx.arc(ox, oy, 7.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fef3c7';
  ctx.beginPath();
  ctx.arc(ox, oy, 3.6, 0, Math.PI * 2);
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
  }
): void {
  // Subtle Squash & Stretch based on vertical velocity
  let sx = 1;
  let sy = 1;
  if (!opts.onGround) {
    const stretch = Math.min(0.14, Math.abs(opts.vy) * 0.00022);
    sx = 1 - stretch;
    sy = 1 + stretch;
  }

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(sx, sy);

  if (opts.invuln > 0 && Math.floor(opts.invuln * 22) % 2 === 0) ctx.globalAlpha = 0.45;
  if (opts.phaseTimer > 0) ctx.globalAlpha = 0.55;

  // Flowing Crimson Half-Cape (reacts to movement)
  const runCycle = Math.abs(opts.vx) > 20 ? Math.sin(nowSec * 16) : Math.sin(nowSec * 3) * 0.3;
  ctx.fillStyle = opts.phaseTimer > 0 ? '#a855f7' : '#be123c';
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-facing * 4, -10);
  ctx.quadraticCurveTo(-facing * (18 + Math.abs(opts.vx) * 0.02), -2 + runCycle * 4, -facing * 20, 14 + runCycle * 3);
  ctx.lineTo(-facing * 6, 12);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Brass Greaves & Animated Legs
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

  // Armored Torso (Cobalt & Clockwork Brass)
  const armorGrad = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
  armorGrad.addColorStop(0, opts.phaseTimer > 0 ? '#d8b4fe' : '#38bdf8');
  armorGrad.addColorStop(1, opts.phaseTimer > 0 ? '#6b21a8' : '#1e3a8a');
  ctx.fillStyle = armorGrad;
  ctx.strokeStyle = '#fde68a';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.roundRect(-w / 2 + 2, -9, w - 4, 21, 6);
  ctx.fill();
  ctx.stroke();

  // Clockwork Chest Core
  ctx.fillStyle = '#fbbf24';
  ctx.beginPath();
  ctx.arc(facing * 2, 0, 3.2, 0, Math.PI * 2);
  ctx.fill();

  // Plumed Dragoon Helm
  ctx.fillStyle = '#0f172a';
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(0, -15, 9.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Glowing Visor Slit
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(facing > 0 ? 1 : -8, -17, 7, 3);

  // Aim Sightline + Ornate Brass Flintlock Musket
  ctx.strokeStyle = 'rgba(253, 224, 71, 0.34)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 5]);
  ctx.beginPath();
  ctx.moveTo(0, -2);
  ctx.lineTo(aimX * 92, aimY * 92);
  ctx.stroke();
  ctx.setLineDash([]);

  const aimAngle = Math.atan2(aimY, aimX);
  ctx.save();
  ctx.translate(0, -2);
  ctx.rotate(aimAngle);
  // Stock & Brass Barrel
  ctx.fillStyle = '#78350f';
  ctx.fillRect(2, -2.5, 10, 5);
  ctx.fillStyle = '#fbbf24';
  ctx.fillRect(10, -2, 16, 4);
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(24, -2.5, 3, 5);
  ctx.restore();

  // Silver Rapier Cleave Arc (fast layered stroke glow, zero shadowBlur)
  if (opts.slashTimer > 0) {
    const progress = 1 - opts.slashTimer / 0.16;
    const startA = facing > 0 ? -1.0 : Math.PI - 1.0;
    const endA = facing > 0 ? 1.0 : Math.PI + 1.0;
    ctx.save();
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.35)';
    ctx.lineWidth = 14 * (1 - progress * 0.4);
    ctx.beginPath();
    ctx.arc(facing * 16, 0, 46, startA, endA);
    ctx.stroke();

    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 5.5 * (1 - progress * 0.4);
    ctx.beginPath();
    ctx.arc(facing * 16, 0, 46, startA, endA);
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
  opts: { invuln?: number; rolling?: boolean; moveSpeed?: number } = {}
): void {
  const aimAngle = Math.atan2(aimY, aimX);
  const bob = Math.sin(nowSec * 10) * (opts.moveSpeed && opts.moveSpeed > 25 ? 2 : 0.6);

  drawDropShadow(ctx, x, y + 12, 16, 9);

  ctx.save();
  ctx.translate(x, y + bob);
  if (opts.invuln && opts.invuln > 0 && Math.floor(opts.invuln * 22) % 2 === 0) {
    ctx.globalAlpha = 0.48;
  }

  // Aim Sightline
  ctx.save();
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.34)';
  ctx.lineWidth = 1.8;
  ctx.setLineDash([6, 6]);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(aimX * 112, aimY * 112);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // Emerald Hooded Cloak & Leather Pauldrons
  ctx.save();
  ctx.rotate(aimAngle);

  // Flowing cloak back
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

  // Leather Shoulder Pauldrons
  ctx.fillStyle = '#78350f';
  ctx.beginPath();
  ctx.ellipse(0, -11, 6, 4.5, 0, 0, Math.PI * 2);
  ctx.ellipse(0, 11, 6, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Hood
  const hoodGrad = ctx.createRadialGradient(-2, -2, 2, 0, 0, 13);
  hoodGrad.addColorStop(0, '#34d399');
  hoodGrad.addColorStop(1, '#064e3b');
  ctx.fillStyle = hoodGrad;
  ctx.beginPath();
  ctx.arc(0, 0, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#d1fae5';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // Mechanical Tether-Crossbow
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(11, -13);
  ctx.quadraticCurveTo(21, 0, 11, 13);
  ctx.stroke();

  ctx.strokeStyle = '#34d399';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(11, -12);
  ctx.lineTo(boltLoaded ? 7 : 13, 0);
  ctx.lineTo(11, 12);
  ctx.stroke();

  ctx.fillStyle = '#92400e';
  ctx.fillRect(6, -2.5, 16, 5);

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
    const coneGrad = ctx.createRadialGradient(0, 0, 8, 0, 0, e.detectRange * 0.85);
    coneGrad.addColorStop(0, e.alerted ? 'rgba(244, 63, 94, 0.22)' : 'rgba(251, 191, 36, 0.13)');
    coneGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = coneGrad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, e.detectRange * 0.85, coneAngle - coneSpread, coneAngle + coneSpread);
    ctx.closePath();
    ctx.fill();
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
