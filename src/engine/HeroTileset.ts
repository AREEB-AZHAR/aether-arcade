/**
 * Reusable Pixel-Art Hero Sprite Sheet Loader & Animator for AetherEngine.
 * Loads public/assets/heroes-tileset.png (192x96: 3 heroes x 6 frames @ 32x32)
 * and pre-bakes offscreen tinted variants once at load time for zero-allocation,
 * nearest-neighbor 60/90/120 FPS rendering and dash afterimage trails.
 */

export type HeroSpriteKey = 'vaelen' | 'seraphina' | 'kaelen';

export const HERO_FRAMES = {
  IDLE_0: 0,
  IDLE_1: 1,
  RUN_0: 2,
  RUN_1: 3,
  ATTACK: 4,
  DASH: 5,
} as const;

export type HeroSpriteVariant =
  | 'normal'
  | 'flash'
  | 'phase'
  | 'ghost_cyan'
  | 'ghost_gold'
  | 'ghost_emerald'
  | 'ghost_violet';

export interface DrawHeroTileOptions {
  x: number;
  y: number;
  size: number;
  frame: number;
  flipX?: boolean;
  scaleX?: number;
  scaleY?: number;
  rotation?: number;
  alpha?: number;
  variant?: HeroSpriteVariant;
}

const ROW_INDEX: Record<HeroSpriteKey, number> = {
  vaelen: 0,
  seraphina: 1,
  kaelen: 2,
};

class HeroTilesetManager {
  public static readonly TILE_SIZE = 32;
  public static readonly FRAMES_PER_ROW = 6;

  private baseImage: HTMLImageElement | null = null;
  private variants: Partial<Record<Exclude<HeroSpriteVariant, 'normal'>, HTMLCanvasElement>> = {};
  private ready = false;
  private readyResolvers: Array<() => void> = [];

  constructor() {
    if (typeof window !== 'undefined' && typeof Image !== 'undefined') {
      this.load('./assets/heroes-tileset.png');
    }
  }

  public load(url: string): void {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      this.baseImage = img;
      this.variants.flash = this.bakeTintedSheet(img, '#ffffff', 1.0, 'source-in');
      this.variants.phase = this.bakeTintedSheet(img, '#c084fc', 0.62, 'source-atop');
      this.variants.ghost_cyan = this.bakeTintedSheet(img, '#38bdf8', 1.0, 'source-in');
      this.variants.ghost_gold = this.bakeTintedSheet(img, '#fbbf24', 1.0, 'source-in');
      this.variants.ghost_emerald = this.bakeTintedSheet(img, '#34d399', 1.0, 'source-in');
      this.variants.ghost_violet = this.bakeTintedSheet(img, '#c084fc', 1.0, 'source-in');
      this.ready = true;
      for (const resolve of this.readyResolvers) resolve();
      this.readyResolvers.length = 0;
    };
    img.onerror = () => {
      for (const resolve of this.readyResolvers) resolve();
      this.readyResolvers.length = 0;
    };
    img.src = url;
  }

  public whenReady(): Promise<void> {
    if (this.ready) return Promise.resolve();
    return new Promise((resolve) => {
      this.readyResolvers.push(resolve);
    });
  }

  public isReady(): boolean {
    return this.ready && this.baseImage !== null;
  }

  private bakeTintedSheet(
    img: HTMLImageElement,
    color: string,
    alpha: number,
    op: GlobalCompositeOperation
  ): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = img.naturalWidth || img.width;
    c.height = img.naturalHeight || img.height;
    const cctx = c.getContext('2d');
    if (!cctx) return c;

    cctx.imageSmoothingEnabled = false;
    cctx.drawImage(img, 0, 0);
    cctx.globalCompositeOperation = op;
    cctx.globalAlpha = alpha;
    cctx.fillStyle = color;
    cctx.fillRect(0, 0, c.width, c.height);
    cctx.globalAlpha = 1;
    cctx.globalCompositeOperation = 'source-over';
    return c;
  }

  /**
   * Draw an animated hero sprite frame centered at (x, y) with crisp nearest-neighbor scaling.
   * Zero per-frame allocations. Returns false if the sprite sheet is not loaded yet.
   */
  public draw(
    ctx: CanvasRenderingContext2D,
    hero: HeroSpriteKey,
    opts: DrawHeroTileOptions
  ): boolean {
    if (!this.ready || !this.baseImage) return false;

    const row = ROW_INDEX[hero];
    const frameCount = HeroTilesetManager.FRAMES_PER_ROW;
    const frame = ((Math.floor(opts.frame) % frameCount) + frameCount) % frameCount;
    const sx = frame * HeroTilesetManager.TILE_SIZE;
    const sy = row * HeroTilesetManager.TILE_SIZE;

    const variant = opts.variant ?? 'normal';
    const source: CanvasImageSource =
      variant !== 'normal' && this.variants[variant] ? this.variants[variant]! : this.baseImage;

    const drawSize = Math.round(opts.size);
    const half = Math.floor(drawSize / 2);
    const scaleX = (opts.scaleX ?? 1) * (opts.flipX ? -1 : 1);
    const scaleY = opts.scaleY ?? 1;

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    if (opts.alpha !== undefined && opts.alpha < 1) {
      ctx.globalAlpha *= Math.max(0, opts.alpha);
    }
    ctx.translate(Math.round(opts.x), Math.round(opts.y));
    if (opts.rotation) {
      ctx.rotate(opts.rotation);
    }
    if (scaleX !== 1 || scaleY !== 1) {
      ctx.scale(scaleX, scaleY);
    }
    ctx.drawImage(
      source,
      sx,
      sy,
      HeroTilesetManager.TILE_SIZE,
      HeroTilesetManager.TILE_SIZE,
      -half,
      -half,
      drawSize,
      drawSize
    );
    ctx.restore();
    return true;
  }
}

export const heroTileset = new HeroTilesetManager();
