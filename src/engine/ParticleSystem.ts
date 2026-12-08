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

/**
 * Reusable visual FX engine: glowing particles, expanding shockwaves, and crisp floating callouts.
 */
export class ParticleSystem {
  private particles: Particle[] = [];
  private rings: ShockwaveRing[] = [];
  private texts: FloatingText[] = [];

  public clear(): void {
    this.particles.length = 0;
    this.rings.length = 0;
    this.texts.length = 0;
  }

  public spawnBurst(
    x: number,
    y: number,
    color: string,
    count: number,
    maxSpeed: number,
    gravity = 0
  ): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (0.25 + Math.random() * 0.75) * maxSpeed;
      const life = 0.22 + Math.random() * 0.28;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life,
        maxLife: life,
        color,
        size: 2.2 + Math.random() * 3.4,
        gravity,
      });
    }
    if (this.particles.length > 420) {
      this.particles.splice(0, this.particles.length - 420);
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
    for (let i = 0; i < count; i++) {
      const a = dirAngle + (Math.random() - 0.5) * spread;
      const spd = (0.45 + Math.random() * 0.55) * speed;
      const life = 0.18 + Math.random() * 0.22;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life,
        maxLife: life,
        color,
        size: 2 + Math.random() * 2.8,
        gravity: 160,
      });
    }
  }

  public spawnRing(x: number, y: number, maxRadius: number, color: string, duration = 0.35, lineWidth = 4): void {
    this.rings.push({
      x,
      y,
      radius: 8,
      maxRadius,
      life: duration,
      maxLife: duration,
      color,
      lineWidth,
    });
  }

  public spawnText(x: number, y: number, text: string, color: string, scale = 1): void {
    this.texts.push({
      x,
      y,
      text,
      color,
      life: 0.85,
      maxLife: 0.85,
      scale,
    });
  }

  public update(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      pt.vy += pt.gravity * dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 0.96;
      pt.vy *= 0.96;
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.rings.splice(i, 1);
        continue;
      }
      const p = 1 - r.life / r.maxLife;
      r.radius = 8 + (r.maxRadius - 8) * (1 - Math.pow(1 - p, 3));
    }

    for (let i = this.texts.length - 1; i >= 0; i--) {
      const ft = this.texts[i];
      ft.life -= dt;
      if (ft.life <= 0) {
        this.texts.splice(i, 1);
        continue;
      }
      ft.y -= 36 * dt;
    }
  }

  public render(
    ctx: CanvasRenderingContext2D,
    bounds?: { minX: number; maxX: number; minY: number; maxY: number }
  ): void {
    // Shockwave rings (frustum culled)
    for (const r of this.rings) {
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
      ctx.save();
      ctx.globalAlpha = alpha * 0.85;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = Math.max(1, r.lineWidth * alpha);
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Particles (frustum culled)
    for (const pt of this.particles) {
      if (
        bounds &&
        (pt.x < bounds.minX || pt.x > bounds.maxX || pt.y < bounds.minY || pt.y > bounds.maxY)
      ) {
        continue;
      }
      const alpha = Math.max(0, pt.life / pt.maxLife);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size * (0.45 + 0.55 * alpha), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Floating callouts
    ctx.textAlign = 'center';
    for (const ft of this.texts) {
      if (
        bounds &&
        (ft.x < bounds.minX || ft.x > bounds.maxX || ft.y < bounds.minY || ft.y > bounds.maxY)
      ) {
        continue;
      }
      const alpha = Math.min(1, (ft.life / ft.maxLife) * 1.6);
      const fontSize = Math.round(13 * ft.scale);
      ctx.font = `900 ${fontSize}px Inter, sans-serif`;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = 'rgba(4, 7, 15, 0.85)';
      ctx.fillText(ft.text, ft.x + 1.5, ft.y + 1.5);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.globalAlpha = 1;
  }
}
