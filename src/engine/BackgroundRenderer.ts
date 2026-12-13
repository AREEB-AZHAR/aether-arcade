/**
 * Custom Multi-Layer Pixel-Art & Atmospheric Backgrounds for Aether Arcade.
 * Optimized for low-to-mid mobile devices: zero per-frame CanvasGradients, cached offscreen
 * vignettes & Hub sky layers, mobile Hub 30 FPS throttling, and PerformanceProfile gating.
 */

import { performanceProfile } from './PerformanceProfile';
import { isMobilePlatform } from './Platform';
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

// Cached static 256x256 dusk vignette canvas for Chrono-Siege (zero per-frame createRadialGradient)
let valleyVignetteCanvas: HTMLCanvasElement | null = null;
function getValleyVignetteCanvas(): HTMLCanvasElement | null {
  if (valleyVignetteCanvas) return valleyVignetteCanvas;
  if (typeof document === 'undefined') return null;

  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const gctx = c.getContext('2d');
  if (!gctx) return null;

  const grad = gctx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    size * 0.24,
    size * 0.5,
    size * 0.5,
    size * 0.72
  );
  grad.addColorStop(0, 'rgba(8, 16, 12, 0.03)');
  grad.addColorStop(1, 'rgba(5, 10, 8, 0.36)');
  gctx.fillStyle = grad;
  gctx.fillRect(0, 0, size, size);

  valleyVignetteCanvas = c;
  return c;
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
 * Pre-baked static twilight sky + nebula blooms + subtle floor grid on an offscreen canvas
 * (zero per-frame gradient allocations), DPR capped to 1 & 30 FPS throttled on mobile.
 */
export class HubBackgroundRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private backdropCanvas: HTMLCanvasElement | null = null;
  private rafId: number | null = null;
  private lastDrawMs = 0;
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
    const context = canvas.getContext('2d', { alpha: false });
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
      // Throttle Hub background to ~30 FPS on mobile to preserve battery & UI smoothness
      const minInterval = isMobilePlatform() ? 33 : 0;
      if (minInterval === 0 || now - this.lastDrawMs >= minInterval) {
        this.lastDrawMs = now;
        this.draw(now / 1000);
      }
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
    this.motes = Array.from({ length: 72 }, (_, i) => ({
      x: Math.random(),
      y: Math.random(),
      size: 1 + Math.random() * 2.2,
      alpha: 0.22 + Math.random() * 0.62,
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

  private bakeStaticBackdrop(): void {
    if (typeof document === 'undefined') return;
    const w = Math.max(1, Math.round(this.width));
    const h = Math.max(1, Math.round(this.height));

    if (!this.backdropCanvas) {
      this.backdropCanvas = document.createElement('canvas');
    }
    this.backdropCanvas.width = w;
    this.backdropCanvas.height = h;
    const bctx = this.backdropCanvas.getContext('2d', { alpha: false });
    if (!bctx) return;

    // 1. Deep Twilight Observatory Gradient
    const sky = bctx.createLinearGradient(0, 0, w * 0.35, h);
    sky.addColorStop(0, '#070914');
    sky.addColorStop(0.45, '#111026');
    sky.addColorStop(1, '#08121a');
    bctx.fillStyle = sky;
    bctx.fillRect(0, 0, w, h);

    // 2. Soft Arcane Nebula Clouds (baked once on resize)
    const drawGlow = (gx: number, gy: number, r: number, color: string) => {
      const grad = bctx.createRadialGradient(gx, gy, 0, gx, gy, r);
      grad.addColorStop(0, color);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      bctx.fillStyle = grad;
      bctx.fillRect(gx - r, gy - r, r * 2, r * 2);
    };
    const span = Math.max(w, h);
    drawGlow(w * 0.22, h * 0.24, span * 0.45, 'rgba(245, 158, 11, 0.09)');
    drawGlow(w * 0.78, h * 0.3, span * 0.48, 'rgba(56, 189, 248, 0.10)');
    drawGlow(w * 0.52, h * 0.88, span * 0.42, 'rgba(16, 185, 129, 0.09)');

    // 3. Subtle Perspective Grid Horizon (baked once on resize)
    bctx.strokeStyle = 'rgba(148, 163, 184, 0.035)';
    bctx.lineWidth = 1;
    const gridGap = 64;
    bctx.beginPath();
    for (let x = 0; x < w; x += gridGap) {
      bctx.moveTo(x, 0);
      bctx.lineTo(x, h);
    }
    for (let y = 0; y < h; y += gridGap) {
      bctx.moveTo(0, y);
      bctx.lineTo(w, y);
    }
    bctx.stroke();
  }

  public resize(): void {
    const dpr = isMobilePlatform() ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.max(1, Math.floor(this.width * dpr));
    this.canvas.height = Math.max(1, Math.floor(this.height * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.bakeStaticBackdrop();
  }

  public start(): void {
    this.active = true;
    this.lastDrawMs = 0;
    this.scheduleFrame();
  }

  public stop(): void {
    this.active = false;
    this.cancelFrame();
  }

  public destroy(): void {
    this.stop();
    if (this.backdropCanvas) {
      this.backdropCanvas.width = 0;
      this.backdropCanvas.height = 0;
      this.backdropCanvas = null;
    }
    window.removeEventListener('resize', this.onResizeBound);
    window.removeEventListener('mousemove', this.onMoveBound);
    document.removeEventListener('visibilitychange', this.onVisBound);
  }

  private draw(t: number): void {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const mobile = isMobilePlatform();
    const px = mobile ? 0 : (this.pointerX - 0.5) * 32;
    const py = mobile ? 0 : (this.pointerY - 0.5) * 24;

    // 1. Pre-baked Twilight Sky + Nebula + Grid (1 fast blit, 0 gradients per frame)
    if (this.backdropCanvas) {
      ctx.drawImage(this.backdropCanvas, 0, 0, w, h);
    } else {
      ctx.fillStyle = '#090b18';
      ctx.fillRect(0, 0, w, h);
    }

    // 2. Central Arcane Astrolabe Watermark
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

    // 3. Parallax Clockwork Gears (fewer on mobile)
    const gearCount = mobile ? 2 : this.gears.length;
    for (let i = 0; i < gearCount; i++) {
      const g = this.gears[i];
      const gx = g.x * w - px * g.depth;
      const gy = g.y * h - py * g.depth;
      drawClockworkGear(ctx, gx, gy, g.r, g.teeth, g.angle + t * g.speed, g.color);
    }

    // 4. Drifting Starlight & Arcane Motes (fast integer fillRect)
    const moteStep = mobile ? 2 : 1;
    const wWrap = w + 40;
    const hWrap = h + 40;
    for (let i = 0; i < this.motes.length; i += moteStep) {
      const m = this.motes[i];
      const mx = (((m.x * w + t * 8 * m.size - px * 0.35) % wWrap) + wWrap) % wWrap - 20;
      const my = (((m.y * h - t * 6 * m.size - py * 0.35) % hWrap) + hWrap) % hWrap - 20;
      const twinkle = 0.45 + 0.55 * Math.sin(t * 2.2 + m.twinkleOffset);
      const sz = Math.max(2, Math.round(m.size * 1.5));
      ctx.globalAlpha = m.alpha * twinkle;
      ctx.fillStyle = m.color;
      ctx.fillRect(Math.round(mx), Math.round(my), sz, sz);
    }
    ctx.globalAlpha = 1;
  }
}

/**
 * Custom Backdrop for Aether-Clock Citadel:
 * Scaling pixel-art gothic cathedral parallax; skips heavy per-frame gradient beams and
 * vector gear loops on mobile/low-balanced tiers where the handcrafted pixel art shines on its own.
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
    ctx.fillStyle = '#120d22';
    ctx.fillRect(0, 0, viewW, viewH);
  }

  // On low tier & mobile balanced, skip expensive vector moonbeam/gear overlays (pixel art already has rose windows & gears!)
  if (drewArt && !performanceProfile.allowAmbientVectors()) {
    return;
  }

  // Lightweight flat translucent moonbeam polygons (zero per-frame createLinearGradient)
  const wrapSpan = viewW + 500;
  for (let i = 0; i < 3; i++) {
    const beamX = (((i * 460 - camX * 0.14) % wrapSpan) + wrapSpan) % wrapSpan - 200;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(251, 191, 36, 0.028)' : 'rgba(168, 85, 247, 0.025)';
    ctx.beginPath();
    ctx.moveTo(beamX, 0);
    ctx.lineTo(beamX + 115, 0);
    ctx.lineTo(beamX + 245, viewH);
    ctx.lineTo(beamX + 85, viewH);
    ctx.closePath();
    ctx.fill();
  }

  // Parallax Brass Clockwork Gears (desktop high/balanced only)
  for (let i = 0; i < gears.length; i++) {
    const g = gears[i];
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
      drewArt ? 'rgba(217, 119, 6, 0.016)' : 'rgba(217, 119, 6, 0.025)'
    );
  }
}

/**
 * Custom Backdrop for Runeslinger: Shattered Isles:
 * Scaling pixel-art astral sky-isles parallax layered with lean bucketed twinkling starlight.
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
    ctx.fillStyle = '#070c1b';
    ctx.fillRect(0, 0, viewW, viewH);
  }

  // On 'low' tier, bg-runeslinger-far.png already contains crisp pixel constellations — skip extra star pass
  const tier = performanceProfile.getTier();
  if (drewArt && tier === 'low') {
    return;
  }

  // Lean two-bucket starfield pass (avoids per-star globalAlpha state churn)
  const span = 2200;
  const step = tier === 'balanced' ? 2 : 1;
  const alphaBase = drewArt ? 0.55 : 0.85;

  ctx.globalAlpha = alphaBase;
  let lastColor = '';
  for (let i = 0; i < stars.length; i += step) {
    const s = stars[i];
    const sx = (((s.x - camX * 0.22) % span) + span) % span - 300;
    const sy = (((s.y - camY * 0.22) % span) + span) % span - 300;
    if (sx < -10 || sx > viewW + 10 || sy < -10 || sy > viewH + 10) continue;
    // Skip dimmer phase half of cycle instead of mutating ctx.globalAlpha per star
    if (Math.sin(nowSec * 2.2 + s.twinkleOffset) < -0.35) continue;
    if (s.color !== lastColor) {
      ctx.fillStyle = s.color;
      lastColor = s.color;
    }
    const sz = Math.max(2, Math.round(s.size * 1.3));
    ctx.fillRect(Math.round(sx), Math.round(sy), sz, sz);
  }
  ctx.globalAlpha = 1;
}

/**
 * Custom World Backdrop for Chrono-Siege: The Last Bastion:
 * Scaling multi-layer pixel-art dusk forest valley parallax + cached static vignette + lean fireflies.
 * ZERO per-frame CanvasGradient allocations.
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
    ctx.fillStyle = '#0e1a13';
    ctx.fillRect(0, 0, viewW, viewH);
    return;
  }

  const tier = performanceProfile.getTier();

  // Cached static edge vignette (skipped on 'low' tier; zero per-frame createRadialGradient)
  if (tier !== 'low') {
    const vig = getValleyVignetteCanvas();
    if (vig) {
      ctx.drawImage(vig, 0, 0, viewW, viewH);
    }
  }

  // Lean drifting golden twilight fireflies (single globalAlpha + fillStyle batch)
  const fireflyCount = performanceProfile.allowAmbientVectors() ? 12 : tier === 'low' ? 4 : 6;
  const wSpan = Math.max(1, viewW + 40);
  const hSpan = Math.max(1, viewH + 40);
  ctx.fillStyle = '#fde68a';
  ctx.globalAlpha = 0.58;
  for (let i = 0; i < fireflyCount; i++) {
    if (Math.sin(nowSec * 2.8 + i * 2.3) < -0.25) continue;
    const seedX = (i * 197.3) % wSpan;
    const seedY = (i * 113.7) % hSpan;
    const fx = (((seedX - camX * 0.16 + nowSec * (8 + (i % 4) * 3)) % wSpan) + wSpan) % wSpan - 20;
    const fy =
      (((seedY - camY * 0.12 + Math.sin(nowSec * 1.4 + i * 1.7) * 14) % hSpan) + hSpan) % hSpan - 20;
    ctx.fillRect(Math.round(fx), Math.round(fy), 2, 2);
  }
  ctx.globalAlpha = 1;
}
