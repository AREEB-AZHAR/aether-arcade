import { clamp } from './Physics';

export interface VisibleBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/**
 * Decoupled World-Space Camera:
 * - Aim-Lead smooth interpolation
 * - Virtual 720p viewport scaling for Web / Windows / Android landscape parity
 * - Exponential spring-damper trauma shake
 * - Zero-allocation frustum bounds helper for off-screen rendering & AI culling
 */
export class Camera {
  public x = 0;
  public y = 0;
  public zoom = 1;
  private shakeTrauma = 0;
  private offsetX = 0;
  private offsetY = 0;
  private referenceHeight: number;
  private boundsOut: VisibleBounds = { minX: 0, maxX: 0, minY: 0, maxY: 0 };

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
    const raw = Math.min(viewH / this.referenceHeight, viewW / (this.referenceHeight * 1.15));
    return clamp(raw * 1.08, 0.52, 1.32) * this.zoom;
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

  /** Reuses an internal bounds object (zero GC) for fast camera frustum culling */
  public getVisibleBounds(viewW: number, viewH: number, padding = 120): VisibleBounds {
    const scale = this.computeScale(viewW, viewH);
    const halfW = viewW / (2 * scale) + padding;
    const halfH = viewH / (2 * scale) + padding;
    this.boundsOut.minX = this.x - halfW;
    this.boundsOut.maxX = this.x + halfW;
    this.boundsOut.minY = this.y - halfH;
    this.boundsOut.maxY = this.y + halfH;
    return this.boundsOut;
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
