import { clamp } from './Physics';

/**
 * Decoupled World-Space Camera implementing the Master Design Bible architecture:
 * - Aim-Lead smooth interpolation
 * - Virtual 720p viewport scaling for Web / Windows / Android parity
 * - Exponential spring-damper trauma shake
 */
export class Camera {
  public x = 0;
  public y = 0;
  public zoom = 1;
  private shakeTrauma = 0;
  private offsetX = 0;
  private offsetY = 0;
  private referenceHeight: number;

  constructor(referenceHeight = 720) {
    this.referenceHeight = referenceHeight;
  }

  public snapTo(x: number, y: number): void {
    this.x = x;
    this.y = y;
    this.shakeTrauma = 0;
    this.offsetX = 0;
    this.offsetY = 0;
  }

  public addShake(amount: number): void {
    this.shakeTrauma = Math.min(24, Math.max(this.shakeTrauma, amount));
  }

  public follow(
    targetX: number,
    targetY: number,
    aimX: number,
    aimY: number,
    lookAhead: number,
    dt: number,
    damping = 8.0
  ): void {
    const tx = targetX + aimX * lookAhead;
    const ty = targetY + aimY * lookAhead;
    const factor = Math.min(1, dt * damping);
    this.x += (tx - this.x) * factor;
    this.y += (ty - this.y) * factor;

    // Exponential trauma decay (from Design Bible: shake *= 0.88 per 60Hz tick)
    if (this.shakeTrauma > 0.05) {
      this.offsetX = (Math.random() - 0.5) * 2 * this.shakeTrauma;
      this.offsetY = (Math.random() - 0.5) * 2 * this.shakeTrauma;
      this.shakeTrauma *= Math.pow(0.86, dt * 60);
    } else {
      this.shakeTrauma = 0;
      this.offsetX = 0;
      this.offsetY = 0;
    }
  }

  public computeScale(viewW: number, viewH: number): number {
    // Keep consistent tactical visibility on phones, tablets, laptops & 4K monitors
    const raw = Math.min(viewH / this.referenceHeight, viewW / (this.referenceHeight * 1.15));
    return clamp(raw * 1.08, 0.58, 1.32) * this.zoom;
  }

  public applyTransform(ctx: CanvasRenderingContext2D, viewW: number, viewH: number): number {
    const scale = this.computeScale(viewW, viewH);
    ctx.translate(
      Math.round(viewW / 2 + this.offsetX),
      Math.round(viewH / 2 + this.offsetY)
    );
    ctx.scale(scale, scale);
    ctx.translate(-this.x, -this.y);
    return scale;
  }

  public screenToWorld(
    screenX: number,
    screenY: number,
    viewW: number,
    viewH: number
  ): { x: number; y: number } {
    const scale = this.computeScale(viewW, viewH);
    return {
      x: (screenX - viewW / 2) / scale + this.x,
      y: (screenY - viewH / 2) / scale + this.y,
    };
  }
}
