/**
 * Zero-GC Pooled Visual FX Engine for AetherEngine:
 * Pre-allocated fixed-capacity pools with O(1) swap-pop removal, integer fillRect particles,
 * frustum culling, and adaptive particle scaling driven by PerformanceProfile.
 */

import { performanceProfile } from './PerformanceProfile';

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
  gravity: number;
}

export interface ShockwaveRing {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  life: number;
  maxLife: number;
  color: string;
  lineWidth: number;
}

export interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  scale: number;
}

const MAX_PARTICLE_POOL = 300;
const MAX_RING_POOL = 48;
const MAX_TEXT_POOL = 40;

export class ParticleSystem {
  private particles: Particle[];
  private rings: ShockwaveRing[];
  private texts: FloatingText[];

  private particleCount = 0;
  private ringCount = 0;
  private textCount = 0;
  private particleOverwriteCursor = 0;

  constructor() {
    this.particles = new Array<Particle>(MAX_PARTICLE_POOL);
    for (let i = 0; i < MAX_PARTICLE_POOL; i++) {
      this.particles[i] = {
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        life: 0,
        maxLife: 1,
        color: '#ffffff',
        size: 3,
        gravity: 0,
      };
    }

    this.rings = new Array<ShockwaveRing>(MAX_RING_POOL);
    for (let i = 0; i < MAX_RING_POOL; i++) {
      this.rings[i] = {
        x: 0,
        y: 0,
        radius: 8,
        maxRadius: 48,
        life: 0,
        maxLife: 0.35,
        color: '#ffffff',
        lineWidth: 4,
      };
    }

    this.texts = new Array<FloatingText>(MAX_TEXT_POOL);
    for (let i = 0; i < MAX_TEXT_POOL; i++) {
      this.texts[i] = {
        x: 0,
        y: 0,
        text: '',
        color: '#ffffff',
        life: 0,
        maxLife: 0.85,
        scale: 1,
      };
    }
  }

  public clear(): void {
    this.particleCount = 0;
    this.ringCount = 0;
    this.textCount = 0;
    this.particleOverwriteCursor = 0;
  }

  private acquireParticle(cap: number): Particle {
    if (this.particleCount < cap) {
      return this.particles[this.particleCount++];
    }
    const idx = this.particleOverwriteCursor % cap;
    this.particleOverwriteCursor = idx + 1;
    return this.particles[idx];
  }

  public spawnBurst(
    x: number,
    y: number,
    color: string,
    count: number,
    maxSpeed: number,
    gravity = 0
  ): void {
    if (count <= 0) return;
    const scaledCount = Math.max(1, Math.round(count * performanceProfile.getParticleScale()));
    const cap = Math.min(MAX_PARTICLE_POOL, performanceProfile.getMaxParticles());
    if (this.particleCount > cap) this.particleCount = cap;

    for (let i = 0; i < scaledCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (0.25 + Math.random() * 0.75) * maxSpeed;
      const life = 0.22 + Math.random() * 0.28;
      const pt = this.acquireParticle(cap);
      pt.x = x;
      pt.y = y;
      pt.vx = Math.cos(a) * spd;
      pt.vy = Math.sin(a) * spd;
      pt.life = life;
      pt.maxLife = life;
      pt.color = color;
      pt.size = 2.2 + Math.random() * 3.4;
      pt.gravity = gravity;
    }
  }

  public spawnDirectionalSparks(
    x: number,
    y: number,
    dirAngle: number,
    spread: number,
    color: string,
    count: number,
    speed: number
  ): void {
    if (count <= 0) return;
    const scaledCount = Math.max(1, Math.round(count * performanceProfile.getParticleScale()));
    const cap = Math.min(MAX_PARTICLE_POOL, performanceProfile.getMaxParticles());
    if (this.particleCount > cap) this.particleCount = cap;

    for (let i = 0; i < scaledCount; i++) {
      const a = dirAngle + (Math.random() - 0.5) * spread;
      const spd = (0.45 + Math.random() * 0.55) * speed;
      const life = 0.18 + Math.random() * 0.22;
      const pt = this.acquireParticle(cap);
      pt.x = x;
      pt.y = y;
      pt.vx = Math.cos(a) * spd;
      pt.vy = Math.sin(a) * spd;
      pt.life = life;
      pt.maxLife = life;
      pt.color = color;
      pt.size = 2 + Math.random() * 2.8;
      pt.gravity = 160;
    }
  }

  public spawnRing(
    x: number,
    y: number,
    maxRadius: number,
    color: string,
    duration = 0.35,
    lineWidth = 4
  ): void {
    const r =
      this.ringCount < MAX_RING_POOL
        ? this.rings[this.ringCount++]
        : this.rings[0];
    r.x = x;
    r.y = y;
    r.radius = 8;
    r.maxRadius = maxRadius;
    r.life = duration;
    r.maxLife = duration;
    r.color = color;
    r.lineWidth = lineWidth;
  }

  public spawnText(x: number, y: number, text: string, color: string, scale = 1): void {
    const ft =
      this.textCount < MAX_TEXT_POOL
        ? this.texts[this.textCount++]
        : this.texts[0];
    ft.x = x;
    ft.y = y;
    ft.text = text;
    ft.color = color;
    ft.life = 0.85;
    ft.maxLife = 0.85;
    ft.scale = scale;
  }

  public update(dt: number): void {
    // O(1) swap-pop particle update
    let i = 0;
    while (i < this.particleCount) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.particleCount--;
        if (i < this.particleCount) {
          const tail = this.particles[this.particleCount];
          this.particles[this.particleCount] = pt;
          this.particles[i] = tail;
        }
        continue;
      }
      pt.vy += pt.gravity * dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 0.96;
      pt.vy *= 0.96;
      i++;
    }

    // O(1) swap-pop ring update
    i = 0;
    while (i < this.ringCount) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.ringCount--;
        if (i < this.ringCount) {
          const tail = this.rings[this.ringCount];
          this.rings[this.ringCount] = r;
          this.rings[i] = tail;
        }
        continue;
      }
      const p = 1 - r.life / r.maxLife;
      const inv = 1 - p;
      r.radius = 8 + (r.maxRadius - 8) * (1 - inv * inv * inv);
      i++;
    }

    // O(1) swap-pop floating text update
    i = 0;
    while (i < this.textCount) {
      const ft = this.texts[i];
      ft.life -= dt;
      if (ft.life <= 0) {
        this.textCount--;
        if (i < this.textCount) {
          const tail = this.texts[this.textCount];
          this.texts[this.textCount] = ft;
          this.texts[i] = tail;
        }
        continue;
      }
      ft.y -= 36 * dt;
      i++;
    }
  }

  public render(
    ctx: CanvasRenderingContext2D,
    bounds?: { minX: number; maxX: number; minY: number; maxY: number }
  ): void {
    // 1. Shockwave rings (frustum culled, zero per-ring ctx.save/restore)
    if (this.ringCount > 0) {
      for (let i = 0; i < this.ringCount; i++) {
        const r = this.rings[i];
        if (
          bounds &&
          (r.x + r.radius < bounds.minX ||
            r.x - r.radius > bounds.maxX ||
            r.y + r.radius < bounds.minY ||
            r.y - r.radius > bounds.maxY)
        ) {
          continue;
        }
        const alpha = Math.max(0, r.life / r.maxLife);
        ctx.globalAlpha = alpha * 0.85;
        ctx.strokeStyle = r.color;
        ctx.lineWidth = Math.max(1, r.lineWidth * alpha);
        ctx.beginPath();
        ctx.arc(Math.round(r.x), Math.round(r.y), r.radius, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // 2. Particles (frustum culled, crisp integer fillRect — zero arc() overhead)
    if (this.particleCount > 0) {
      let lastColor = '';
      for (let i = 0; i < this.particleCount; i++) {
        const pt = this.particles[i];
        if (
          bounds &&
          (pt.x < bounds.minX || pt.x > bounds.maxX || pt.y < bounds.minY || pt.y > bounds.maxY)
        ) {
          continue;
        }
        const alpha = Math.max(0, pt.life / pt.maxLife);
        ctx.globalAlpha = alpha;
        if (pt.color !== lastColor) {
          ctx.fillStyle = pt.color;
          lastColor = pt.color;
        }
        const sz = Math.max(2, Math.round(pt.size * (0.45 + 0.55 * alpha) * 1.75));
        const half = sz >> 1;
        ctx.fillRect(Math.round(pt.x) - half, Math.round(pt.y) - half, sz, sz);
      }
      ctx.globalAlpha = 1;
    }

    // 3. Floating callouts
    if (this.textCount > 0) {
      ctx.textAlign = 'center';
      let lastFontSize = -1;
      for (let i = 0; i < this.textCount; i++) {
        const ft = this.texts[i];
        if (
          bounds &&
          (ft.x < bounds.minX || ft.x > bounds.maxX || ft.y < bounds.minY || ft.y > bounds.maxY)
        ) {
          continue;
        }
        const alpha = Math.min(1, (ft.life / ft.maxLife) * 1.6);
        const fontSize = Math.round(13 * ft.scale);
        if (fontSize !== lastFontSize) {
          ctx.font = `900 ${fontSize}px Inter, sans-serif`;
          lastFontSize = fontSize;
        }
        const tx = Math.round(ft.x);
        const ty = Math.round(ft.y);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = 'rgba(4, 7, 15, 0.85)';
        ctx.fillText(ft.text, tx + 1, ty + 1);
        ctx.fillStyle = ft.color;
        ctx.fillText(ft.text, tx, ty);
      }
      ctx.globalAlpha = 1;
    }
  }
}
