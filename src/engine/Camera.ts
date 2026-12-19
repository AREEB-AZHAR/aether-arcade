import { performanceProfile } from './PerformanceProfile';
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
 * - Zero-allocation scalar transform tracking (zero ctx.getTransform() / DOMMatrix allocations)
 * - Zero-allocation frustum bounds helper for off-screen rendering & AI culling
 */
export class Camera {
  public x = 0;
  public y = 0;
  public prevX = 0;
  public prevY = 0;
  public zoom = 1;
  /** Scalar transform values written by applyTransform() for zero-allocation consumers */
  public lastDpr = 1;
  public lastTotalScale = 1;
  public lastTx = 0;
  public lastTy = 0;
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
    this.prevX = x;
    this.prevY = y;
    this.shakeTrauma = 0;
    this.offsetX = 0;
    this.offsetY = 0;
  }

  /** Capture current camera coordinates as previous-tick state for render interpolation */
  public capturePrev(): void {
    this.prevX = this.x;
    this.prevY = this.y;
  }

  public getRenderX(alpha = 1): number {
    return this.prevX + (this.x - this.prevX) * alpha;
  }

  public getRenderY(alpha = 1): number {
    return this.prevY + (this.y - this.prevY) * alpha;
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
    this.prevX = this.x;
    this.prevY = this.y;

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

  public applyTransform(
    ctx: CanvasRenderingContext2D,
    viewW: number,
    viewH: number,
    alpha = 1
  ): number {
    const scale = this.computeScale(viewW, viewH);
    const rx = this.getRenderX(alpha);
    const ry = this.getRenderY(alpha);
    const dpr = performanceProfile.getCanvasDpr();
    const totalScale = scale * dpr;
    // Snap world-to-device-pixel translation to exact whole physical pixels so floor tiles
    // and static chunks shift cleanly without subpixel shimmering or seam jitter.
    const tx = Math.round(dpr * (viewW * 0.5 + this.offsetX - rx * scale));
    const ty = Math.round(dpr * (viewH * 0.5 + this.offsetY - ry * scale));
    this.lastDpr = dpr;
    this.lastTotalScale = totalScale;
    this.lastTx = tx;
    this.lastTy = ty;
    ctx.setTransform(totalScale, 0, 0, totalScale, tx, ty);
    return scale;
  }

  /** Reuses an internal bounds object (zero GC) for fast camera frustum culling */
  public getVisibleBounds(
    viewW: number,
    viewH: number,
    padding = 120,
    alpha = 1
  ): VisibleBounds {
    const scale = this.computeScale(viewW, viewH);
    const halfW = viewW / (2 * scale) + padding;
    const halfH = viewH / (2 * scale) + padding;
    const rx = this.getRenderX(alpha);
    const ry = this.getRenderY(alpha);
    this.boundsOut.minX = rx - halfW;
    this.boundsOut.maxX = rx + halfW;
    this.boundsOut.minY = ry - halfH;
    this.boundsOut.maxY = ry + halfH;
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
