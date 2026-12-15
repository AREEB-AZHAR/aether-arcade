/**
 * Bounded LRU Static World Chunk Cache for AetherEngine (v1.6.0).
 * Pre-bakes static level terrain, walls, pilasters, roads, and clipped courtyards into
 * compact offscreen chunk bitmaps (512x512 world units; 256x256 px = 256KB on mobile 'low'
 * tier, max 8 chunks = ~2MB VRAM total).
 *
 * Eliminates per-frame CanvasPattern churn, ctx.clip(), and dozens of strokeRect/fillText calls
 * inside Android WebView by reducing static world rendering to 2-4 fast ctx.drawImage() blits!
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
    octx.imageSmoothingEnabled = false;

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
   * Blits all static chunks intersecting `bounds` onto `ctx` using crisp nearest-neighbor
   * `drawImage`. Automatically invalidates cleanly if quality tier chunk scale changes.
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

    if (ctx.imageSmoothingEnabled) ctx.imageSmoothingEnabled = false;

    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const key = `${cx},${cy}`;
        let entry = this.cache.get(key);
        if (!entry) {
          const baked = this.bakeChunk(cx, cy, scale, bakeFn);
          if (!baked) continue;
          entry = baked;
        } else {
          entry.lastUsedFrame = this.frameCounter;
        }
        ctx.drawImage(entry.canvas, cx * size, cy * size, size, size);
      }
    }
  }
}
