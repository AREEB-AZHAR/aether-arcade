/**
 * Pixel-Art World Background & Tile Atlas Renderer for AetherEngine.
 * Preloads the 9 seamless 320x180 parallax layers and 3 256x64 (8x2 @ 32x32) tile atlases
 * from ./assets/ and renders crisp nearest-neighbor pixel art with cached offscreen
 * CanvasPatterns for zero per-frame allocations at 60 FPS.
 */

export type WorldTheme = 'runeslinger' | 'citadel' | 'siege';
export type TileAtlasKey = WorldTheme;
export type TileCoord = readonly [col: number, row: number];

/** Named 32x32 tile indices inside tiles-citadel.png (8 cols x 2 rows). */
export const CITADEL_TILES = {
  STONE_BODY: [0, 0] as TileCoord,
  STONE_CAP: [1, 0] as TileCoord,
  FOUNDRY_BODY: [2, 0] as TileCoord,
  FOUNDRY_CAP: [3, 0] as TileCoord,
  BRASS_GRATE: [4, 0] as TileCoord,
  PHASE_GATE: [5, 0] as TileCoord,
  TORCH_A: [6, 0] as TileCoord,
  TORCH_B: [7, 0] as TileCoord,
  INTERIOR_BRICK: [0, 1] as TileCoord,
  STONE_ALT: [1, 1] as TileCoord,
  LAVA_A: [2, 1] as TileCoord,
  LAVA_B: [3, 1] as TileCoord,
  STAINED_GLASS: [4, 1] as TileCoord,
  PILLAR_TRIM: [5, 1] as TileCoord,
  WALL_BANNER: [6, 1] as TileCoord,
  FLAGSTONE_FLOOR: [7, 1] as TileCoord,
} as const;

/** Named 32x32 tile indices inside tiles-siege.png (8 cols x 2 rows). */
export const SIEGE_TILES = {
  WALL_BODY: [0, 0] as TileCoord,
  WALL_CAP: [1, 0] as TileCoord,
  TOWER_CAP: [2, 0] as TileCoord,
  COBBLESTONE: [3, 0] as TileCoord,
  MEADOW_GRASS: [4, 0] as TileCoord,
  PINE_TREE: [5, 0] as TileCoord,
  ANCIENT_TREE: [6, 0] as TileCoord,
  BARREL: [7, 0] as TileCoord,
  FLAGSTONE: [0, 1] as TileCoord,
  BRAZIER_A: [1, 1] as TileCoord,
  BRAZIER_B: [2, 1] as TileCoord,
  STONE_RUBBLE: [3, 1] as TileCoord,
  SPIKE_TRAP: [4, 1] as TileCoord,
  SIEGE_BANNER: [5, 1] as TileCoord,
  WALL_ALT: [6, 1] as TileCoord,
  FERN_CLUSTER: [7, 1] as TileCoord,
} as const;

/** Named 32x32 tile indices inside tiles-runeslinger.png (8 cols x 2 rows). */
export const RUNESLINGER_TILES = {
  ISLAND_STONE: [0, 0] as TileCoord,
  CLIFF_RIM: [1, 0] as TileCoord,
  LIGHT_BRIDGE: [2, 0] as TileCoord,
  ASTRAL_FLOOR: [3, 0] as TileCoord,
  OBELISK_ARCANE: [4, 0] as TileCoord,
  OBELISK_FIRE: [5, 0] as TileCoord,
  OBELISK_FROST: [6, 0] as TileCoord,
  OBELISK_STONE: [7, 0] as TileCoord,
  SHRINE_ALTAR: [0, 1] as TileCoord,
  CRYSTAL_A: [1, 1] as TileCoord,
  CRYSTAL_B: [2, 1] as TileCoord,
  BROKEN_COLUMN: [3, 1] as TileCoord,
  STARLIGHT_FLAGSTONE: [4, 1] as TileCoord,
  VOLCANIC_STONE: [5, 1] as TileCoord,
  FROST_STONE: [6, 1] as TileCoord,
  SANCTUM_STONE: [7, 1] as TileCoord,
} as const;

const PARALLAX_URLS: Record<WorldTheme, readonly [string, string, string]> = {
  runeslinger: [
    './assets/bg-runeslinger-far.png',
    './assets/bg-runeslinger-mid.png',
    './assets/bg-runeslinger-near.png',
  ],
  citadel: [
    './assets/bg-citadel-far.png',
    './assets/bg-citadel-mid.png',
    './assets/bg-citadel-near.png',
  ],
  siege: [
    './assets/bg-siege-far.png',
    './assets/bg-siege-mid.png',
    './assets/bg-siege-near.png',
  ],
};

const ATLAS_URLS: Record<TileAtlasKey, string> = {
  citadel: './assets/tiles-citadel.png',
  siege: './assets/tiles-siege.png',
  runeslinger: './assets/tiles-runeslinger.png',
};

const PARALLAX_X_FACTORS: readonly [number, number, number] = [0.08, 0.22, 0.42];
const PARALLAX_Y_FACTORS: readonly [number, number, number] = [0.025, 0.055, 0.09];
const PARALLAX_DRIFT_SPEEDS: Record<WorldTheme, readonly [number, number, number]> = {
  runeslinger: [1.8, 3.6, 6.2],
  citadel: [0, 0, 0],
  siege: [0.6, 1.8, 3.4],
};

class WorldArtManager {
  public static readonly TILE_SIZE = 32;
  public static readonly PARALLAX_W = 320;
  public static readonly PARALLAX_H = 180;

  private parallaxLayers: Record<WorldTheme, [HTMLImageElement | null, HTMLImageElement | null, HTMLImageElement | null]> = {
    runeslinger: [null, null, null],
    citadel: [null, null, null],
    siege: [null, null, null],
  };

  private atlases: Record<TileAtlasKey, HTMLImageElement | null> = {
    citadel: null,
    siege: null,
    runeslinger: null,
  };

  private tileCanvasCache = new Map<string, HTMLCanvasElement>();
  private patternCache = new WeakMap<CanvasRenderingContext2D, Map<string, CanvasPattern>>();

  private settled = false;
  private pendingCount = 0;
  private loadedCount = 0;
  private readyResolvers: Array<() => void> = [];

  constructor() {
    if (typeof window !== 'undefined' && typeof Image !== 'undefined') {
      this.preloadAll();
    } else {
      this.settled = true;
    }
  }

  private preloadAll(): void {
    const themes: WorldTheme[] = ['runeslinger', 'citadel', 'siege'];
    this.pendingCount = themes.length * 4; // 3 parallax layers + 1 atlas per theme = 12 images

    for (const theme of themes) {
      const urls = PARALLAX_URLS[theme];
      for (let i = 0; i < 3; i++) {
        this.loadImage(urls[i], (img) => {
          this.parallaxLayers[theme][i] = img;
        });
      }
      this.loadImage(ATLAS_URLS[theme], (img) => {
        this.atlases[theme] = img;
      });
    }
  }

  private loadImage(url: string, onSuccess: (img: HTMLImageElement) => void): void {
    const img = new Image();
    img.decoding = 'async';

    const finish = (ok: boolean) => {
      if (ok && img.naturalWidth > 0 && img.naturalHeight > 0) {
        onSuccess(img);
        this.loadedCount++;
      }
      this.pendingCount--;
      if (this.pendingCount <= 0) {
        this.settled = true;
        for (const resolve of this.readyResolvers) resolve();
        this.readyResolvers.length = 0;
      }
    };

    img.onload = () => finish(true);
    img.onerror = () => finish(false);
    img.src = url;
  }

  /**
   * Resolves once all 12 pixel-art assets have finished loading (or failed gracefully).
   * Guaranteed to never hang even if an image is missing.
   */
  public whenReady(): Promise<void> {
    if (this.settled) return Promise.resolve();
    return new Promise((resolve) => {
      this.readyResolvers.push(resolve);
    });
  }

  public isReady(): boolean {
    return this.settled && this.loadedCount > 0;
  }

  public isThemeReady(theme: WorldTheme): boolean {
    return this.parallaxLayers[theme][0] !== null;
  }

  public isAtlasReady(atlas: TileAtlasKey): boolean {
    return this.atlases[atlas] !== null;
  }

  /**
   * Renders the 3-layer seamless horizontal pixel-art parallax backdrop for a realm.
   * Uses crisp integer nearest-neighbor scaling covering viewH with smooth clamped vertical
   * parallax headroom so top/bottom edges never show bare gaps on landscape or ultrawide screens.
   */
  public drawScalingParallax(
    ctx: CanvasRenderingContext2D,
    theme: WorldTheme,
    viewW: number,
    viewH: number,
    camX: number,
    camY: number,
    nowSec = 0
  ): boolean {
    const layers = this.parallaxLayers[theme];
    const farImg = layers[0];
    if (!farImg) return false;

    const srcW = farImg.naturalWidth || WorldArtManager.PARALLAX_W;
    const srcH = farImg.naturalHeight || WorldArtManager.PARALLAX_H;

    // Integer scaling guarantees razor-sharp uniform pixel texels with zero shimmer.
    // Ensure at least 24px vertical overscan headroom so gentle vertical parallax never exposes edges.
    let scale = Math.max(1, Math.ceil(viewH / srcH));
    if (scale * srcH < viewH + 24) {
      scale += 1;
    }

    const drawW = srcW * scale;
    const drawH = srcH * scale;
    const slackY = Math.max(0, drawH - viewH);
    const halfSlackY = slackY * 0.5;
    const drifts = PARALLAX_DRIFT_SPEEDS[theme];

    ctx.save();
    ctx.imageSmoothingEnabled = false;

    for (let i = 0; i < 3; i++) {
      const img = layers[i];
      if (!img) continue;

      const xFactor = PARALLAX_X_FACTORS[i];
      const yFactor = PARALLAX_Y_FACTORS[i];
      const drift = drifts[i];

      const scrollX = Math.floor(camX * xFactor + nowSec * drift);
      const wrappedX = ((scrollX % drawW) + drawW) % drawW;
      const startX = -wrappedX;

      let drawY = 0;
      if (halfSlackY > 0.5) {
        const offsetY = Math.tanh((-camY * yFactor) / halfSlackY) * halfSlackY;
        const clampedY = Math.max(-slackY, Math.min(0, -halfSlackY + offsetY));
        drawY = Math.floor(clampedY);
      }

      for (let x = startX; x < viewW; x += drawW) {
        ctx.drawImage(img, 0, 0, srcW, srcH, x, drawY, drawW, drawH);
      }
    }

    ctx.restore();
    return true;
  }

  /**
   * Draws a single 32x32 pixel-art tile from one of the three world atlases with nearest-neighbor filtering.
   */
  public drawTile(
    ctx: CanvasRenderingContext2D,
    atlas: TileAtlasKey,
    col: number,
    row: number,
    dx: number,
    dy: number,
    dw = WorldArtManager.TILE_SIZE,
    dh = WorldArtManager.TILE_SIZE
  ): boolean {
    const img = this.atlases[atlas];
    if (!img) return false;

    const tileSize = WorldArtManager.TILE_SIZE;
    const sx = col * tileSize;
    const sy = row * tileSize;

    const prevSmooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      img,
      sx,
      sy,
      tileSize,
      tileSize,
      Math.round(dx),
      Math.round(dy),
      Math.round(dw),
      Math.round(dh)
    );
    ctx.imageSmoothingEnabled = prevSmooth;
    return true;
  }

  /**
   * Returns a cached CanvasPattern baked from a single 32x32 tile at the given pixel scale.
   * Zero per-frame canvas or pattern allocations — safe to call every frame in 60 FPS loops.
   */
  public getPattern(
    ctx: CanvasRenderingContext2D,
    atlas: TileAtlasKey,
    col: number,
    row: number,
    scale = 1
  ): CanvasPattern | null {
    const img = this.atlases[atlas];
    if (!img) return null;

    const tileW = Math.max(8, Math.round(WorldArtManager.TILE_SIZE * scale));
    const key = `${atlas}:${col}:${row}:${tileW}`;

    let ctxMap = this.patternCache.get(ctx);
    if (!ctxMap) {
      ctxMap = new Map<string, CanvasPattern>();
      this.patternCache.set(ctx, ctxMap);
    }

    const cached = ctxMap.get(key);
    if (cached) return cached;

    let tileCanvas = this.tileCanvasCache.get(key);
    if (!tileCanvas) {
      tileCanvas = document.createElement('canvas');
      tileCanvas.width = tileW;
      tileCanvas.height = tileW;
      const tctx = tileCanvas.getContext('2d');
      if (!tctx) return null;
      tctx.imageSmoothingEnabled = false;
      const tileSize = WorldArtManager.TILE_SIZE;
      tctx.drawImage(img, col * tileSize, row * tileSize, tileSize, tileSize, 0, 0, tileW, tileW);
      this.tileCanvasCache.set(key, tileCanvas);
    }

    const pattern = ctx.createPattern(tileCanvas, 'repeat');
    if (!pattern) return null;
    ctxMap.set(key, pattern);
    return pattern;
  }

  /**
   * Draws a crisp nearest-neighbor pixel-art tiled wall filling exact rect bounds (x, y, w, h)
   * with an optional beveled top-cap row along the top edge. Partial edge tiles are cleanly
   * clipped to the exact hitbox rect with zero spill and zero internal seam lines.
   */
  public drawTiledWall(
    ctx: CanvasRenderingContext2D,
    atlas: TileAtlasKey,
    x: number,
    y: number,
    w: number,
    h: number,
    bodyTile: TileCoord,
    topCapTile?: TileCoord,
    tileDrawSize = WorldArtManager.TILE_SIZE
  ): boolean {
    const img = this.atlases[atlas];
    if (!img || w <= 0 || h <= 0) return false;

    const rx = Math.round(x);
    const ry = Math.round(y);
    const rw = Math.round(x + w) - rx;
    const rh = Math.round(y + h) - ry;
    if (rw <= 0 || rh <= 0) return false;

    const step = Math.max(8, Math.round(tileDrawSize));
    const scale = step / WorldArtManager.TILE_SIZE;

    const bodyPat = this.getPattern(ctx, atlas, bodyTile[0], bodyTile[1], scale);
    const capPat = topCapTile ? this.getPattern(ctx, atlas, topCapTile[0], topCapTile[1], scale) : null;

    if (bodyPat && (!topCapTile || capPat)) {
      ctx.save();
      ctx.imageSmoothingEnabled = false;

      let bodyStartY = ry;
      let bodyH = rh;

      if (capPat) {
        const capH = Math.min(step, rh);
        ctx.save();
        ctx.translate(rx, ry);
        ctx.fillStyle = capPat;
        ctx.fillRect(0, 0, rw, capH);
        ctx.restore();

        bodyStartY = ry + capH;
        bodyH = rh - capH;
      }

      if (bodyH > 0) {
        ctx.translate(rx, bodyStartY);
        ctx.fillStyle = bodyPat;
        ctx.fillRect(0, 0, rw, bodyH);
      }

      ctx.restore();
      return true;
    }

    // Fallback clipped tile blit if createPattern is unavailable
    const tileSize = WorldArtManager.TILE_SIZE;
    ctx.save();
    ctx.beginPath();
    ctx.rect(rx, ry, rw, rh);
    ctx.clip();
    ctx.imageSmoothingEnabled = false;

    let bodyStartY = ry;
    if (topCapTile) {
      const capSx = topCapTile[0] * tileSize;
      const capSy = topCapTile[1] * tileSize;
      for (let tx = rx; tx < rx + rw; tx += step) {
        ctx.drawImage(img, capSx, capSy, tileSize, tileSize, tx, ry, step, step);
      }
      bodyStartY = ry + step;
    }

    const bodySx = bodyTile[0] * tileSize;
    const bodySy = bodyTile[1] * tileSize;
    for (let ty = bodyStartY; ty < ry + rh; ty += step) {
      for (let tx = rx; tx < rx + rw; tx += step) {
        ctx.drawImage(img, bodySx, bodySy, tileSize, tileSize, tx, ty, step, step);
      }
    }

    ctx.restore();
    return true;
  }
}

export const worldArt = new WorldArtManager();
