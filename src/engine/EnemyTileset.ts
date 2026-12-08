/**
 * Reusable Pixel-Art Enemy Tileset Loader & Animator for AetherEngine.
 * Loads public/assets/enemies-tileset.png (10 monsters x 4 frames @ 32x32)
 * and pre-bakes Offscreen Hit-Flash & Frost-Chill variants once at load time
 * for zero-allocation, nearest-neighbor 60 FPS sprite rendering.
 */

export type EnemySpriteKey =
  | 'swarmer'
  | 'cinder_knight'
  | 'aegis_construct'
  | 'shrine_warden'
  | 'arch_runesmith'
  | 'sentinel'
  | 'automaton'
  | 'raider'
  | 'bulwark'
  | 'siege_golem';

const ROW_INDEX: Record<EnemySpriteKey, number> = {
  swarmer: 0,
  cinder_knight: 1,
  aegis_construct: 2,
  shrine_warden: 3,
  arch_runesmith: 4,
  sentinel: 5,
  automaton: 6,
  raider: 7,
  bulwark: 8,
  siege_golem: 9,
};

export interface DrawEnemyTileOptions {
  x: number;
  y: number;
  size: number;
  timeSec: number;
  fps?: number;
  phaseOffset?: number;
  flipX?: boolean;
  hitFlash?: boolean;
  chilled?: boolean;
}

class EnemyTilesetManager {
  public static readonly TILE_SIZE = 32;
  public static readonly FRAMES_PER_ROW = 4;

  private baseImage: HTMLImageElement | null = null;
  private flashSheet: HTMLCanvasElement | null = null;
  private chillSheet: HTMLCanvasElement | null = null;
  private ready = false;
  private readyResolvers: Array<() => void> = [];

  constructor() {
    if (typeof window !== 'undefined' && typeof Image !== 'undefined') {
      this.load('./assets/enemies-tileset.png');
    }
  }

  public load(url: string): void {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      this.baseImage = img;
      this.flashSheet = this.bakeTintedSheet(img, '#ffffff', 1.0, 'source-in');
      this.chillSheet = this.bakeTintedSheet(img, '#7dd3fc', 0.55, 'source-atop');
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
   * Draw an animated monster tile centered at (x, y) with crisp nearest-neighbor pixel scaling.
   */
  public draw(ctx: CanvasRenderingContext2D, key: EnemySpriteKey, opts: DrawEnemyTileOptions): boolean {
    if (!this.ready || !this.baseImage) return false;

    const row = ROW_INDEX[key];
    const fps = opts.fps ?? 6.5;
    const phase = opts.phaseOffset ?? 0;
    const frame = Math.floor((opts.timeSec * fps + phase) % EnemyTilesetManager.FRAMES_PER_ROW);
    const sx = frame * EnemyTilesetManager.TILE_SIZE;
    const sy = row * EnemyTilesetManager.TILE_SIZE;

    const source: CanvasImageSource = opts.hitFlash && this.flashSheet
      ? this.flashSheet
      : opts.chilled && this.chillSheet
      ? this.chillSheet
      : this.baseImage;

    const drawSize = Math.round(opts.size);
    const half = Math.floor(drawSize / 2);

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(Math.round(opts.x), Math.round(opts.y));
    if (opts.flipX) {
      ctx.scale(-1, 1);
    }
    ctx.drawImage(
      source,
      sx,
      sy,
      EnemyTilesetManager.TILE_SIZE,
      EnemyTilesetManager.TILE_SIZE,
      -half,
      -half,
      drawSize,
      drawSize
    );
    ctx.restore();
    return true;
  }
}

export const enemyTileset = new EnemyTilesetManager();
