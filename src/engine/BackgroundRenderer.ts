/**
 * Custom Multi-Layer Pixel-Art & Atmospheric Backgrounds for Aether Arcade.
 * Powers the Home/Menu screen and each of the three distinct game worlds.
 */

import { worldArt } from './WorldArt';

export interface StarMote {
  x: number;
  y: number;
  size: number;
  alpha: number;
  twinkleOffset: number;
  color: string;
}

export interface ClockGear {
  x: number;
  y: number;
  r: number;
  teeth: number;
  speed: number;
  angle: number;
  depth: number;
  color: string;
}

export function drawClockworkGear(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  teeth: number,
  angle: number,
  strokeColor: string,
  fillColor?: string
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);

  // Outer toothed rim
  ctx.beginPath();
  const innerR = r * 0.78;
  const step = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    const a1 = a0 + step * 0.28;
    const a2 = a0 + step * 0.45;
    const a3 = a0 + step * 0.73;
    const a4 = a0 + step * 0.9;
    if (i === 0) ctx.moveTo(Math.cos(a0) * innerR, Math.sin(a0) * innerR);
    ctx.lineTo(Math.cos(a1) * r, Math.sin(a1) * r);
    ctx.lineTo(Math.cos(a2) * r, Math.sin(a2) * r);
    ctx.lineTo(Math.cos(a3) * innerR, Math.sin(a3) * innerR);
    ctx.lineTo(Math.cos(a4) * innerR, Math.sin(a4) * innerR);
  }
  ctx.closePath();

  if (fillColor) {
    ctx.fillStyle = fillColor;
    ctx.fill();
  }
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = Math.max(1.5, r * 0.045);
  ctx.stroke();

  // Inner filigree hub & spokes
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.56, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, r * 0.22, 0, Math.PI * 2);
  ctx.stroke();

  const spokes = Math.min(6, Math.max(4, Math.floor(teeth / 2)));
  for (let i = 0; i < spokes; i++) {
    const a = (i * Math.PI * 2) / spokes;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r * 0.22, Math.sin(a) * r * 0.22);
    ctx.lineTo(Math.cos(a) * r * 0.56, Math.sin(a) * r * 0.56);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Custom Animated Hub Background for the Home & Menu Screens:
 * Deep astral twilight sky + drifting nebula blooms + rotating arcane astrolabe rings + floating embers.
 */
export class HubBackgroundRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private rafId: number | null = null;
  private width = window.innerWidth;
  private height = window.innerHeight;
  private motes: StarMote[] = [];
  private gears: ClockGear[] = [];
  private pointerX = 0.5;
  private pointerY = 0.5;
  private active = false;
  private onResizeBound: () => void;
  private onMoveBound: (e: MouseEvent) => void;
  private onVisBound: () => void;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Failed to acquire 2D context for HubBackground');
    this.ctx = context;

    this.seedDecor();
    this.onResizeBound = () => this.resize();
    this.onMoveBound = (e: MouseEvent) => {
      this.pointerX = e.clientX / Math.max(1, window.innerWidth);
      this.pointerY = e.clientY / Math.max(1, window.innerHeight);
    };
    this.onVisBound = () => {
      if (document.hidden) this.cancelFrame();
      else if (this.active) this.scheduleFrame();
    };
    window.addEventListener('resize', this.onResizeBound);
    window.addEventListener('mousemove', this.onMoveBound);
    document.addEventListener('visibilitychange', this.onVisBound);
    this.resize();
  }

  private scheduleFrame(): void {
    if (this.rafId !== null || !this.active || document.hidden) return;
    const render = (now: number) => {
      this.rafId = null;
      if (!this.active || document.hidden) return;
      this.draw(now / 1000);
      this.scheduleFrame();
    };
    this.rafId = requestAnimationFrame(render);
  }

  private cancelFrame(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private seedDecor(): void {
    const palette = ['#fbbf24', '#38bdf8', '#34d399', '#c084fc', '#f8fafc'];
    this.motes = Array.from({ length: 85 }, (_, i) => ({
      x: Math.random(),
      y: Math.random(),
      size: 0.9 + Math.random() * 2.4,
      alpha: 0.2 + Math.random() * 0.65,
      twinkleOffset: Math.random() * Math.PI * 2,
      color: palette[i % palette.length],
    }));

    this.gears = [
      { x: 0.12, y: 0.18, r: 135, teeth: 14, speed: 0.08, angle: 0.4, depth: 0.5, color: 'rgba(245, 158, 11, 0.10)' },
      { x: 0.21, y: 0.31, r: 78, teeth: 10, speed: -0.14, angle: 1.1, depth: 0.7, color: 'rgba(56, 189, 248, 0.08)' },
      { x: 0.88, y: 0.22, r: 160, teeth: 16, speed: -0.06, angle: 2.0, depth: 0.4, color: 'rgba(192, 132, 252, 0.08)' },
      { x: 0.82, y: 0.82, r: 120, teeth: 12, speed: 0.1, angle: 0.9, depth: 0.6, color: 'rgba(52, 211, 153, 0.09)' },
      { x: 0.14, y: 0.84, r: 95, teeth: 10, speed: -0.11, angle: 0.2, depth: 0.55, color: 'rgba(251, 191, 36, 0.08)' },
    ];
  }

  public resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = this.width * dpr;
    this.canvas.height = this.height * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  public start(): void {
    this.active = true;
    this.scheduleFrame();
  }

  public stop(): void {
    this.active = false;
    this.cancelFrame();
  }

  public destroy(): void {
    this.stop();
    window.removeEventListener('resize', this.onResizeBound);
    window.removeEventListener('mousemove', this.onMoveBound);
    document.removeEventListener('visibilitychange', this.onVisBound);
  }

  private draw(t: number): void {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const px = (this.pointerX - 0.5) * 32;
    const py = (this.pointerY - 0.5) * 24;

    // 1. Deep Twilight Observatory Gradient
    const sky = ctx.createLinearGradient(0, 0, w * 0.35, h);
    sky.addColorStop(0, '#070914');
    sky.addColorStop(0.45, '#111026');
    sky.addColorStop(1, '#08121a');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // 2. Soft Arcane Nebula Clouds
    const drawGlow = (gx: number, gy: number, r: number, color: string) => {
      const grad = ctx.createRadialGradient(gx, gy, 0, gx, gy, r);
      grad.addColorStop(0, color);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(gx - r, gy - r, r * 2, r * 2);
    };
    drawGlow(w * 0.22 - px * 0.5, h * 0.24 - py * 0.5, Math.max(w, h) * 0.45, 'rgba(245, 158, 11, 0.09)');
    drawGlow(w * 0.78 - px * 0.4, h * 0.3 - py * 0.4, Math.max(w, h) * 0.48, 'rgba(56, 189, 248, 0.10)');
    drawGlow(w * 0.52 - px * 0.3, h * 0.88 - py * 0.3, Math.max(w, h) * 0.42, 'rgba(16, 185, 129, 0.09)');

    // 3. Central Arcane Astrolabe Watermark
    ctx.save();
    ctx.translate(w * 0.5 - px * 0.25, h * 0.5 - py * 0.25);
    const astroR = Math.min(w, h) * 0.42;
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.06)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, astroR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.rotate(t * 0.04);
    ctx.setLineDash([12, 16]);
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.07)';
    ctx.beginPath();
    ctx.arc(0, 0, astroR * 0.78, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // 4. Parallax Clockwork Gears
    for (const g of this.gears) {
      const gx = g.x * w - px * g.depth;
      const gy = g.y * h - py * g.depth;
      drawClockworkGear(ctx, gx, gy, g.r, g.teeth, g.angle + t * g.speed, g.color);
    }

    // 5. Drifting Starlight & Arcane Motes
    for (const m of this.motes) {
      const mx = ((m.x * w + t * 8 * m.size - px * 0.35) % (w + 40) + (w + 40)) % (w + 40) - 20;
      const my = ((m.y * h - t * 6 * m.size - py * 0.35) % (h + 40) + (h + 40)) % (h + 40) - 20;
      const twinkle = 0.45 + 0.55 * Math.sin(t * 2.2 + m.twinkleOffset);
      ctx.globalAlpha = m.alpha * twinkle;
      ctx.fillStyle = m.color;
      ctx.beginPath();
      ctx.arc(mx, my, m.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 6. Subtle Perspective Floor Grid Horizon
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.035)';
    ctx.lineWidth = 1;
    const gridGap = 64;
    const offset = (t * 14) % gridGap;
    for (let x = -gridGap; x < w + gridGap; x += gridGap) {
      ctx.beginPath();
      ctx.moveTo(x + offset * 0.3, 0);
      ctx.lineTo(x + offset * 0.3, h);
      ctx.stroke();
    }
    for (let y = -gridGap; y < h + gridGap; y += gridGap) {
      ctx.beginPath();
      ctx.moveTo(0, y + offset * 0.3);
      ctx.lineTo(w, y + offset * 0.3);
      ctx.stroke();
    }
    ctx.restore();
  }
}

/**
 * Custom Backdrop for Aether-Clock Citadel:
 * Twilit Gothic Cathedral sky, volumetric stained-glass shafts, distant spires, parallax clockwork gears.
 */
export function drawCitadelBackdrop(
  ctx: CanvasRenderingContext2D,
  viewW: number,
  viewH: number,
  camX: number,
  camY: number,
  gears: ClockGear[],
  nowSec: number
): void {
  const drewArt = worldArt.drawScalingParallax(ctx, 'citadel', viewW, viewH, camX, camY, nowSec);

  if (!drewArt) {
    const sky = ctx.createLinearGradient(0, 0, 0, viewH);
    sky.addColorStop(0, '#090714');
    sky.addColorStop(0.55, '#151029');
    sky.addColorStop(1, '#1d1326');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, viewW, viewH);
  }

  // Volumetric Stained-Glass Moonbeams
  ctx.save();
  const beamAlphaAmber = drewArt ? 0.042 : 0.06;
  const beamAlphaViolet = drewArt ? 0.038 : 0.055;
  for (let i = 0; i < 4; i++) {
    const beamX = ((i * 420 - camX * 0.14) % (viewW + 500) + (viewW + 500)) % (viewW + 500) - 200;
    const grad = ctx.createLinearGradient(beamX, 0, beamX + 180, viewH);
    grad.addColorStop(
      0,
      i % 2 === 0 ? `rgba(251, 191, 36, ${beamAlphaAmber})` : `rgba(168, 85, 247, ${beamAlphaViolet})`
    );
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(beamX, 0);
    ctx.lineTo(beamX + 120, 0);
    ctx.lineTo(beamX + 260, viewH);
    ctx.lineTo(beamX + 90, viewH);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Parallax Brass Clockwork Gears
  for (const g of gears) {
    const gx = g.x - camX * g.depth + viewW / 2;
    const gy = g.y - camY * g.depth + viewH / 2;
    if (gx + g.r < -80 || gx - g.r > viewW + 80 || gy + g.r < -80 || gy - g.r > viewH + 80) continue;
    drawClockworkGear(
      ctx,
      gx,
      gy,
      g.r,
      g.teeth,
      g.angle + nowSec * g.speed,
      g.color,
      drewArt ? 'rgba(217, 119, 6, 0.018)' : 'rgba(217, 119, 6, 0.025)'
    );
  }
}

/**
 * Custom Backdrop for Runeslinger: Shattered Isles:
 * Multi-layer pixel-art astral sky-isles parallax layered with animated twinkling starlight.
 */
export function drawArchipelagoBackdrop(
  ctx: CanvasRenderingContext2D,
  viewW: number,
  viewH: number,
  camX: number,
  camY: number,
  stars: StarMote[],
  nowSec: number
): void {
  const drewArt = worldArt.drawScalingParallax(ctx, 'runeslinger', viewW, viewH, camX, camY, nowSec);

  if (!drewArt) {
    const sky = ctx.createRadialGradient(
      viewW * 0.5,
      viewH * 0.45,
      40,
      viewW * 0.5,
      viewH * 0.5,
      Math.max(viewW, viewH) * 0.85
    );
    sky.addColorStop(0, '#0e172c');
    sky.addColorStop(0.55, '#090f20');
    sky.addColorStop(1, '#040710');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, viewW, viewH);

    // Soft Parallax Nebula Clouds (fallback when art is not yet loaded)
    const drawNebula = (ox: number, oy: number, r: number, color: string) => {
      const nx = viewW / 2 + ox - camX * 0.08;
      const ny = viewH / 2 + oy - camY * 0.08;
      const grad = ctx.createRadialGradient(nx, ny, 0, nx, ny, r);
      grad.addColorStop(0, color);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(nx - r, ny - r, r * 2, r * 2);
    };
    drawNebula(-240, -160, 420, 'rgba(56, 189, 248, 0.09)');
    drawNebula(280, -210, 390, 'rgba(217, 70, 239, 0.08)');
    drawNebula(90, 220, 440, 'rgba(249, 115, 22, 0.065)');
  }

  // Twinkling Starfield & Sky-Dust Motes
  const span = 2200;
  const starScale = drewArt ? 0.68 : 1;
  for (const s of stars) {
    const sx = ((s.x - camX * 0.22) % span + span) % span - 300;
    const sy = ((s.y - camY * 0.22) % span + span) % span - 300;
    if (sx < -10 || sx > viewW + 10 || sy < -10 || sy > viewH + 10) continue;
    const tw = 0.55 + 0.45 * Math.sin(nowSec * 2.4 + s.twinkleOffset);
    ctx.globalAlpha = s.alpha * tw * starScale;
    ctx.fillStyle = s.color;
    const px = Math.round(sx);
    const py = Math.round(sy);
    const sz = Math.max(1.5, Math.round(s.size * 1.4));
    ctx.fillRect(px, py, sz, sz);
  }
  ctx.globalAlpha = 1;
}

/**
 * Custom World Backdrop for Chrono-Siege: The Last Bastion:
 * Scaling multi-layer pixel-art dusk forest valley parallax with subtle vignette & fireflies.
 */
export function drawValleyScreenBackdrop(
  ctx: CanvasRenderingContext2D,
  viewW: number,
  viewH: number,
  camX = 0,
  camY = 0,
  nowSec = 0
): void {
  const drewArt = worldArt.drawScalingParallax(ctx, 'siege', viewW, viewH, camX, camY, nowSec);

  if (!drewArt) {
    const grad = ctx.createRadialGradient(
      viewW * 0.5,
      viewH * 0.5,
      80,
      viewW * 0.5,
      viewH * 0.5,
      Math.max(viewW, viewH) * 0.78
    );
    grad.addColorStop(0, '#132219');
    grad.addColorStop(1, '#09110c');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, viewW, viewH);
    return;
  }

  // Subtle dusk atmospheric edge vignette so foreground stone walls & actors pop cleanly
  const vignette = ctx.createRadialGradient(
    viewW * 0.5,
    viewH * 0.5,
    Math.min(viewW, viewH) * 0.26,
    viewW * 0.5,
    viewH * 0.5,
    Math.max(viewW, viewH) * 0.78
  );
  vignette.addColorStop(0, 'rgba(8, 16, 12, 0.04)');
  vignette.addColorStop(1, 'rgba(5, 10, 8, 0.36)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, viewW, viewH);

  // Lightweight drifting golden twilight fireflies (zero shadowBlur, zero allocations)
  const wSpan = Math.max(1, viewW + 40);
  const hSpan = Math.max(1, viewH + 40);
  ctx.fillStyle = '#fde68a';
  for (let i = 0; i < 14; i++) {
    const seedX = (i * 197.3) % wSpan;
    const seedY = (i * 113.7) % hSpan;
    const fx = (((seedX - camX * 0.16 + nowSec * (8 + (i % 4) * 3)) % wSpan) + wSpan) % wSpan - 20;
    const fy =
      (((seedY - camY * 0.12 + Math.sin(nowSec * 1.4 + i * 1.7) * 14) % hSpan) + hSpan) % hSpan - 20;
    const pulse = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(nowSec * 3.1 + i * 2.3));
    ctx.globalAlpha = pulse;
    ctx.fillRect(Math.round(fx), Math.round(fy), 2, 2);
  }
  ctx.globalAlpha = 1;
}
