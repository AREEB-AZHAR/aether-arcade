/**
 * Custom Procedural Character, Mob & Weapon Renderer.
 * Implements the silhouette & lighting language from the Master Game Design Bible:
 * - Vaelen (Runeslinger): Cobalt-gold astral cloak, hood, orbiting grimoire, crystal Aether Wand
 * - Seraphina (Chrono-Dragoon): Clockwork armor, flowing crimson cape, brass flintlock & silver rapier
 * - Kaelen (Valley Ranger): Hooded emerald cloak, leather pauldrons, mechanical Tether-Crossbow
 * - Illustrated Enemies & Diegetic Attack Telegraphs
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

  ctx.shadowColor = coreColor;
  ctx.shadowBlur = 14;
  ctx.fillStyle = coreColor;
  ctx.beginPath();
  ctx.moveTo(31, 4);
  ctx.lineTo(24, 1);
  ctx.lineTo(24, 9);
  ctx.closePath();
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.restore();

  // Orbiting Grimoire Orb
  const orbAngle = nowSec * 2.8;
  const ox = Math.cos(orbAngle) * 23;
  const oy = Math.sin(orbAngle) * 23;
  ctx.fillStyle = '#fef3c7';
  ctx.shadowColor = '#fbbf24';
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.arc(ox, oy, 3.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;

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

  // Silver Rapier Cleave Arc
  if (opts.slashTimer > 0) {
    const progress = 1 - opts.slashTimer / 0.16;
    ctx.save();
    ctx.strokeStyle = '#fef08a';
    ctx.shadowColor = '#fbbf24';
    ctx.shadowBlur = 14;
    ctx.lineWidth = 6 * (1 - progress * 0.4);
    ctx.beginPath();
    ctx.arc(
      facing * 16,
      0,
      46,
      facing > 0 ? -1.0 : Math.PI - 1.0,
      facing > 0 ? 1.0 : Math.PI + 1.0
    );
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
  },
  elColor: string,
  nowSec: number
): void {
  drawDropShadow(ctx, e.x, e.y + e.radius * 0.72, e.radius * 0.95, e.radius * 0.5);

  // Attack Telegraph Ring (0.4s before firing!)
  if (e.attackCd > 0 && e.attackCd < 0.42) {
    drawTelegraphRing(ctx, e.x, e.y, e.radius + 18, 1 - e.attackCd / 0.42, elColor);
  }

  ctx.save();
  ctx.translate(e.x, e.y);

  // Elemental Aura
  ctx.strokeStyle = e.chillTimer > 0 ? '#7dd3fc' : elColor;
  ctx.lineWidth = e.type === 'BOSS' || e.type === 'WARDEN' ? 3.5 : 2;
  ctx.beginPath();
  ctx.arc(0, 0, e.radius + 5, 0, Math.PI * 2);
  ctx.stroke();

  const fill = e.hitFlash > 0 ? '#ffffff' : elColor;

  if (e.type === 'SWARMER') {
    // Crystalline Mite Diamond
    ctx.rotate(e.facing);
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(e.radius + 3, 0);
    ctx.lineTo(-4, -e.radius * 0.85);
    ctx.lineTo(-e.radius, 0);
    ctx.lineTo(-4, e.radius * 0.85);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  } else if (e.type === 'WARDEN' || e.type === 'BOSS') {
    // Rotating Octagonal Arcane Core + Floating Runic Petals
    const spin = nowSec * (e.type === 'BOSS' ? 1.4 : 0.8);
    ctx.save();
    ctx.rotate(spin);
    const sides = e.type === 'BOSS' ? 8 : 6;
    ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : '#1e1b2e';
    ctx.strokeStyle = elColor;
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i < sides; i++) {
      const a = (i * Math.PI * 2) / sides;
      const rx = Math.cos(a) * e.radius;
      const ry = Math.sin(a) * e.radius;
      if (i === 0) ctx.moveTo(rx, ry);
      else ctx.lineTo(rx, ry);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Glowing Inner Core
    ctx.fillStyle = fill;
    ctx.shadowColor = elColor;
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.arc(0, 0, e.radius * 0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  } else {
    // Armored Knight / Aegis Construct
    ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : '#1e293b';
    ctx.strokeStyle = elColor;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, e.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Inner crest
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(Math.cos(e.facing) * 4, Math.sin(e.facing) * 4, e.radius * 0.45, 0, Math.PI * 2);
    ctx.fill();

    // Aegis Frontal Energy Shield Arc
    if (e.type === 'AEGIS') {
      ctx.strokeStyle = '#e2e8f0';
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 10;
      ctx.lineWidth = 5.5;
      ctx.beginPath();
      ctx.arc(0, 0, e.radius + 9, e.facing - 1.05, e.facing + 1.05);
      ctx.stroke();
      ctx.shadowBlur = 0;
    }
  }

  // Crisp HP Bar
  const bw = e.radius * 2.3;
  ctx.fillStyle = 'rgba(7, 11, 20, 0.88)';
  ctx.fillRect(-bw / 2, -e.radius - 17, bw, 5);
  ctx.fillStyle = elColor;
  ctx.fillRect(-bw / 2, -e.radius - 17, bw * Math.max(0, e.hp / e.maxHp), 5);
  ctx.restore();
}

/**
 * GAME 2 ENEMIES: Clockwork Sentinel & Foundry Automaton
 */
export function drawCitadelEnemy(
  ctx: CanvasRenderingContext2D,
  e: {
    x: number;
    y: number;
    vx: number;
    hp: number;
    maxHp: number;
    type: 'sentinel' | 'automaton';
    hitFlash: number;
  },
  nowSec: number
): void {
  const isHeavy = e.type === 'automaton';
  const dir = e.vx >= 0 ? 1 : -1;
  const w = isHeavy ? 36 : 28;
  const h = isHeavy ? 46 : 38;
  const bob = Math.sin(nowSec * 8 + e.x * 0.05) * 1.6;

  ctx.save();
  ctx.translate(e.x, e.y + bob);

  // Brass Chassis
  const bodyColor = e.hitFlash > 0 ? '#ffffff' : isHeavy ? '#92400e' : '#7f1d1d';
  const trimColor = isHeavy ? '#fbbf24' : '#fca5a5';
  ctx.fillStyle = bodyColor;
  ctx.strokeStyle = trimColor;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(-w / 2, -h / 2 + 4, w, h - 6, 7);
  ctx.fill();
  ctx.stroke();

  // Shoulder Pauldrons
  ctx.fillStyle = isHeavy ? '#d97706' : '#991b1b';
  ctx.beginPath();
  ctx.arc(-w / 2 + 3, -h / 2 + 12, isHeavy ? 8 : 6, 0, Math.PI * 2);
  ctx.arc(w / 2 - 3, -h / 2 + 12, isHeavy ? 8 : 6, 0, Math.PI * 2);
  ctx.fill();

  // Furnace Core / Glowing Visor
  ctx.fillStyle = '#fde047';
  ctx.shadowColor = '#f59e0b';
  ctx.shadowBlur = 8;
  ctx.fillRect(dir > 0 ? 2 : -11, -h / 2 + 11, 9, 4);
  if (isHeavy) {
    ctx.beginPath();
    ctx.arc(0, 4, 5.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.shadowBlur = 0;

  // HP Bar
  const bw = w + 10;
  ctx.fillStyle = 'rgba(10, 8, 20, 0.9)';
  ctx.fillRect(-bw / 2, -h / 2 - 11, bw, 4.5);
  ctx.fillStyle = isHeavy ? '#f59e0b' : '#ef4444';
  ctx.fillRect(-bw / 2, -h / 2 - 11, bw * Math.max(0, e.hp / e.maxHp), 4.5);
  ctx.restore();
}

/**
 * GAME 3 ENEMIES: Valley Raider, Iron Bulwark Knight, Siege Golem Boss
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
  }
): void {
  drawDropShadow(ctx, e.x, e.y + e.r * 0.72, e.r * 0.98, e.r * 0.55);

  if (e.type === 'golem' && e.attackCd > 0 && e.attackCd < 0.45) {
    drawTelegraphRing(ctx, e.x, e.y, e.r + 22, 1 - e.attackCd / 0.45, '#f97316');
  }

  ctx.save();
  ctx.translate(e.x, e.y);

  // Body
  if (e.type === 'golem') {
    ctx.fillStyle = e.flash > 0 ? '#ffffff' : '#78350f';
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8 + e.facing * 0.2;
      const rx = Math.cos(a) * e.r;
      const ry = Math.sin(a) * e.r;
      if (i === 0) ctx.moveTo(rx, ry);
      else ctx.lineTo(rx, ry);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Glowing Molten Rune Eyes
    ctx.save();
    ctx.rotate(e.facing);
    ctx.fillStyle = '#fde047';
    ctx.shadowColor = '#f97316';
    ctx.shadowBlur = 10;
    ctx.fillRect(10, -8, 6, 4);
    ctx.fillRect(10, 4, 6, 4);
    ctx.shadowBlur = 0;
    ctx.restore();
  } else {
    ctx.fillStyle = e.flash > 0 ? '#ffffff' : e.type === 'bulwark' ? '#334155' : '#991b1b';
    ctx.strokeStyle = e.type === 'bulwark' ? '#cbd5e1' : '#fca5a5';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, e.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Helm + Eye direction
    ctx.save();
    ctx.rotate(e.facing);
    ctx.fillStyle = e.type === 'bulwark' ? '#94a3b8' : '#450a0a';
    ctx.beginPath();
    ctx.arc(3, 0, e.r * 0.48, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fde047';
    ctx.fillRect(e.r * 0.4, -3, 4, 6);
    ctx.restore();

    // Iron Bulwark Curved Golden Tower Shield
    if (e.type === 'bulwark') {
      ctx.strokeStyle = '#fbbf24';
      ctx.shadowColor = '#f59e0b';
      ctx.shadowBlur = 8;
      ctx.lineWidth = 6.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, e.r + 6.5, e.facing - 1.0, e.facing + 1.0);
      ctx.stroke();
      ctx.shadowBlur = 0;
    }
  }

  // HP Bar
  const bw = e.r * 2.3;
  ctx.fillStyle = 'rgba(10, 16, 12, 0.9)';
  ctx.fillRect(-bw / 2, -e.r - 16, bw, 4.5);
  ctx.fillStyle = e.type === 'golem' ? '#f59e0b' : '#ef4444';
  ctx.fillRect(-bw / 2, -e.r - 16, bw * Math.max(0, e.hp / e.maxHp), 4.5);
  ctx.restore();
}
