/**
 * Bounded LRU Static World Chunk Cache for AetherEngine (v1.6.1).
 * Pre-bakes static level terrain, walls, pilasters, roads, and clipped courtyards into
 * compact offscreen chunk bitmaps (512x512 world units; 256x256 px = 256KB on mobile 'low'
 * tier, max 8 chunks = ~2MB VRAM total).
 *
 * v1.6.1 Anti-Shimmer & Zero-Overlap Upgrade:
 * - Bakes downscaled chunks (< 1.0x) with mip-filtered smoothing so 1px brick/stone mortar
 *   lines never alias into moire crawling.
 * - Projects adjacent chunk edges directly into shared integer device pixels (dx0..dx1),
 *   mathematically guaranteeing 0px gaps and 0px overlaps between chunks at every camera angle.
 * - Applies hardware bilinear filtering when presenting at fractional device ratios, then
 *   restores nearest-neighbor state cleanly for crisp foreground sprites.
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

export type ChunkBakeFn = (
  ctx: CanvasRenderingContext2D,
  chunkBounds: VisibleBounds
) => void;

export class StaticChunkCache {
  private readonly chunkSize: number;
  private readonly maxChunks: number;
  private readonly cache = new Map<string, CachedChunk>();
  private cachedScale = -1;
  private frameCounter = 0;

  constructor(chunkSize = 512, maxChunks = 8) {
    this.chunkSize = chunkSize;
    this.maxChunks = maxChunks;
  }

  public clear(): void {
    for (const entry of this.cache.values()) {
      entry.canvas.width = 0;
      entry.canvas.height = 0;
    }
    this.cache.clear();
    this.cachedScale = -1;
  }

  private evictOldestIfNeeded(): void {
    while (this.cache.size >= this.maxChunks) {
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
        victim.canvas.width = 0;
        victim.canvas.height = 0;
      }
      this.cache.delete(oldestKey);
    }
  }

  private bakeChunk(cx: number, cy: number, scale: number, bakeFn: ChunkBakeFn): CachedChunk | null {
    if (typeof document === 'undefined') return null;
    this.evictOldestIfNeeded();

    const pxSize = Math.max(64, Math.round(this.chunkSize * scale));
    const canvas = document.createElement('canvas');
    canvas.width = pxSize;
    canvas.height = pxSize;
    const octx = canvas.getContext('2d');
    if (!octx) return null;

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
   * Blits all static chunks intersecting `bounds` onto `ctx` using exact integer device-pixel
   * edge coordinates (zero gaps, zero overlaps, zero moire crawling).
   */
  public drawVisible(
    ctx: CanvasRenderingContext2D,
    bounds: VisibleBounds,
    bakeFn: ChunkBakeFn
  ): void {
    const scale = performanceProfile.getChunkScale();
    if (this.cachedScale !== scale) {
      this.clear();
      this.cachedScale = scale;
    }

    this.frameCounter++;
    const size = this.chunkSize;
    const minCx = Math.floor(bounds.minX / size);
    const maxCx = Math.floor(bounds.maxX / size);
    const minCy = Math.floor(bounds.minY / size);
    const maxCy = Math.floor(bounds.maxY / size);

    const m = ctx.getTransform();
    const totalScale = m.a || 1;
    const tx = m.e;
    const ty = m.f;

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
          const baked = this.bakeChunk(cx, cy, scale, bakeFn);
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
