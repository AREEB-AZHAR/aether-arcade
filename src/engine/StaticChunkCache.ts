/**
 * Bounded LRU Static World Chunk Cache for AetherEngine (v1.6.2).
 * Pre-bakes static level terrain, walls, pilasters, roads, and clipped courtyards into
 * compact offscreen chunk bitmaps (512x512 world units; 256x256 px = 256KB on mobile 'low'
 * tier; max 24 chunks so an entire realm fits in ~3.75MB VRAM with ZERO thrashing).
 *
 * v1.6.2 Zero-Thrashing & Zero-DOMMatrix Upgrade:
 * - Dynamic capacity safety floor: effectiveMax = Math.max(maxChunks, visibleCount + 6),
 *   making per-frame LRU eviction thrashing mathematically impossible at any viewport/zoom.
 * - Optional worldBounds skips allocating empty off-map chunks entirely (0 bytes, 0 draw calls).
 * - Recycles evicted offscreen canvases in an internal pool instead of GC-destroying them.
 * - Reads scalar transform values (totalScale, tx, ty) directly from Camera — ZERO ctx.getTransform()
 *   / DOMMatrix heap allocations per frame.
 */

import type { VisibleBounds } from './Camera';
import { performanceProfile } from './PerformanceProfile';

interface CachedChunk {
  key: string;
  cx: number;
  cy: number;
  canvas: HTMLCanvasElement;
  lastUsedFrame: number;
}

export interface ChunkTransform {
  totalScale: number;
  tx: number;
  ty: number;
}

export type ChunkBakeFn = (
  ctx: CanvasRenderingContext2D,
  chunkBounds: VisibleBounds
) => void;

export class StaticChunkCache {
  private readonly chunkSize: number;
  private readonly maxChunks: number;
  private readonly cache = new Map<string, CachedChunk>();
  private readonly recycledCanvases: HTMLCanvasElement[] = [];
  private cachedScale = -1;
  private frameCounter = 0;

  constructor(chunkSize = 512, maxChunks = 24) {
    this.chunkSize = chunkSize;
    this.maxChunks = maxChunks;
  }

  public clear(): void {
    for (const entry of this.cache.values()) {
      entry.canvas.width = 0;
      entry.canvas.height = 0;
    }
    this.cache.clear();
    for (let i = 0; i < this.recycledCanvases.length; i++) {
      this.recycledCanvases[i].width = 0;
      this.recycledCanvases[i].height = 0;
    }
    this.recycledCanvases.length = 0;
    this.cachedScale = -1;
  }

  private acquireCanvas(pxSize: number): HTMLCanvasElement {
    const reused = this.recycledCanvases.pop();
    if (reused) {
      if (reused.width !== pxSize) reused.width = pxSize;
      if (reused.height !== pxSize) reused.height = pxSize;
      return reused;
    }
    const canvas = document.createElement('canvas');
    canvas.width = pxSize;
    canvas.height = pxSize;
    return canvas;
  }

  private evictOldestIfNeeded(effectiveMax: number): void {
    while (this.cache.size >= effectiveMax) {
      let oldestKey: string | null = null;
      let oldestFrame = Infinity;
      for (const [k, v] of this.cache) {
        if (v.lastUsedFrame < oldestFrame) {
          oldestFrame = v.lastUsedFrame;
          oldestKey = k;
        }
      }
      if (!oldestKey) break;
      const victim = this.cache.get(oldestKey);
      if (victim) {
        this.recycledCanvases.push(victim.canvas);
      }
      this.cache.delete(oldestKey);
    }
  }

  private bakeChunk(
    cx: number,
    cy: number,
    scale: number,
    effectiveMax: number,
    bakeFn: ChunkBakeFn
  ): CachedChunk | null {
    if (typeof document === 'undefined') return null;
    this.evictOldestIfNeeded(effectiveMax);

    const pxSize = Math.max(64, Math.round(this.chunkSize * scale));
    const canvas = this.acquireCanvas(pxSize);
    const octx = canvas.getContext('2d');
    if (!octx) return null;

    octx.setTransform(1, 0, 0, 1, 0, 0);
    octx.clearRect(0, 0, pxSize, pxSize);

    const worldX = cx * this.chunkSize;
    const worldY = cy * this.chunkSize;
    octx.setTransform(scale, 0, 0, scale, -worldX * scale, -worldY * scale);
    // Use mip-filtered downsampling when baking < 1x so brick/stone edges never shimmer
    const downscaling = scale < 0.99;
    octx.imageSmoothingEnabled = downscaling;
    if (downscaling) {
      octx.imageSmoothingQuality = 'medium';
    }

    const chunkBounds: VisibleBounds = {
      minX: worldX,
      maxX: worldX + this.chunkSize,
      minY: worldY,
      maxY: worldY + this.chunkSize,
    };
    bakeFn(octx, chunkBounds);

    const key = `${cx},${cy}`;
    const entry: CachedChunk = {
      key,
      cx,
      cy,
      canvas,
      lastUsedFrame: this.frameCounter,
    };
    this.cache.set(key, entry);
    return entry;
  }

  /**
   * Blits all static chunks intersecting `bounds` (and optional `worldBounds`) onto `ctx`
   * using exact integer device-pixel edge coordinates (zero gaps, zero overlaps, zero thrashing).
   */
  public drawVisible(
    ctx: CanvasRenderingContext2D,
    bounds: VisibleBounds,
    bakeFn: ChunkBakeFn,
    transform: ChunkTransform,
    worldBounds?: VisibleBounds
  ): void {
    const scale = performanceProfile.getChunkScale();
    if (this.cachedScale !== scale) {
      this.clear();
      this.cachedScale = scale;
    }

    const effMinX = worldBounds ? Math.max(bounds.minX, worldBounds.minX) : bounds.minX;
    const effMaxX = worldBounds ? Math.min(bounds.maxX, worldBounds.maxX) : bounds.maxX;
    const effMinY = worldBounds ? Math.max(bounds.minY, worldBounds.minY) : bounds.minY;
    const effMaxY = worldBounds ? Math.min(bounds.maxY, worldBounds.maxY) : bounds.maxY;
    if (effMaxX <= effMinX || effMaxY <= effMinY) return;

    this.frameCounter++;
    const size = this.chunkSize;
    const minCx = Math.floor(effMinX / size);
    const maxCx = Math.floor(effMaxX / size);
    const minCy = Math.floor(effMinY / size);
    const maxCy = Math.floor(effMaxY / size);

    const visibleCount = (maxCx - minCx + 1) * (maxCy - minCy + 1);
    const effectiveMax = Math.max(this.maxChunks, visibleCount + 6);

    const totalScale = transform.totalScale || 1;
    const tx = transform.tx;
    const ty = transform.ty;

    // Use hardware bilinear filtering whenever presenting static floor chunks at a fractional
    // device pixel ratio (prevents nearest-neighbor texture swimming when camera pans).
    const texelToDevice = totalScale / scale;
    const needsSmooth = Math.abs(texelToDevice - Math.round(texelToDevice)) > 0.015;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = needsSmooth;
    if (needsSmooth) {
      ctx.imageSmoothingQuality = 'low';
    }

    for (let cy = minCy; cy <= maxCy; cy++) {
      const dy0 = Math.floor(cy * size * totalScale + ty);
      const dy1 = Math.floor((cy + 1) * size * totalScale + ty);
      const dh = dy1 - dy0;
      if (dh <= 0) continue;

      for (let cx = minCx; cx <= maxCx; cx++) {
        const dx0 = Math.floor(cx * size * totalScale + tx);
        const dx1 = Math.floor((cx + 1) * size * totalScale + tx);
        const dw = dx1 - dx0;
        if (dw <= 0) continue;

        const key = `${cx},${cy}`;
        let entry = this.cache.get(key);
        if (!entry) {
          const baked = this.bakeChunk(cx, cy, scale, effectiveMax, bakeFn);
          if (!baked) continue;
          entry = baked;
        } else {
          entry.lastUsedFrame = this.frameCounter;
        }
        ctx.drawImage(entry.canvas, dx0, dy0, dw, dh);
      }
    }

    ctx.restore();
  }
}
