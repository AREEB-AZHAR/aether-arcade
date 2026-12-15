/**
 * Fixed-timestep 60Hz game loop with:
 * - True requestAnimationFrame halting while paused or tab is hidden (0% idle CPU/GPU)
 * - Automatic visibilitychange suspension & clean delta-time anchor reset
 * - Built-in Bullet-Time dilation, single-frame repaint, and frame-time telemetry
 */
import { performanceProfile } from './PerformanceProfile';

export class GameLoop {
  public static readonly FIXED_DT = 1 / 60;
  private static readonly WARMUP_FRAMES = 10;

  private rafId: number | null = null;
  private lastTime = 0;
  private accumulator = 0;
  private warmupFrames = GameLoop.WARMUP_FRAMES;
  private running = false;
  private paused = false;
  private hidden = typeof document !== 'undefined' ? document.hidden : false;

  private hitstopTimer = 0;
  private slowMoTimer = 0;
  private slowMoScale = 1.0;

  private onStep: (dt: number, rawDt: number) => void;
  private onRender: (nowSec: number, renderAlpha: number) => void;
  private onVisibilityBound: () => void;

  constructor(
    onStep: (dt: number, rawDt: number) => void,
    onRender: (nowSec: number, renderAlpha: number) => void
  ) {
    this.onStep = onStep;
    this.onRender = onRender;
    this.onVisibilityBound = () => {
      this.hidden = document.hidden;
      if (this.hidden) {
        this.cancelFrame();
      } else if (this.running && !this.paused) {
        this.lastTime = performance.now();
        this.accumulator = 0;
        this.warmupFrames = GameLoop.WARMUP_FRAMES;
        this.scheduleFrame();
      }
    };
  }

  private scheduleFrame(): void {
    if (this.rafId !== null || !this.running || this.paused || this.hidden) return;
    this.rafId = requestAnimationFrame(this.tick);
  }

  private cancelFrame(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  public start(): void {
    if (this.running) return;
    this.running = true;
    this.hidden = typeof document !== 'undefined' ? document.hidden : false;
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibilityBound);
    }
    this.lastTime = performance.now();
    this.accumulator = 0;
    this.warmupFrames = GameLoop.WARMUP_FRAMES;
    this.renderOnce();
    this.scheduleFrame();
  }

  public stop(): void {
    this.running = false;
    this.cancelFrame();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityBound);
    }
  }

  public setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    if (paused) {
      this.cancelFrame();
    } else if (this.running && !this.hidden) {
      this.lastTime = performance.now();
      this.accumulator = 0;
      this.warmupFrames = GameLoop.WARMUP_FRAMES;
      this.scheduleFrame();
    }
  }

  public isPaused(): boolean {
    return this.paused;
  }

  /** Repaint one static frame while paused (e.g. toggling detection range in Settings) */
  public renderOnce(): void {
    this.onRender(performance.now() / 1000, 1);
  }

  public triggerHitstop(durationSec = 0.025): void {
    this.hitstopTimer = Math.max(this.hitstopTimer, durationSec);
  }

  public triggerSlowMo(durationSec: number, timeScale = 0.25): void {
    this.slowMoTimer = Math.max(this.slowMoTimer, durationSec);
    this.slowMoScale = timeScale;
  }

  public isSlowMoActive(): boolean {
    return this.slowMoTimer > 0;
  }

  public resetEffects(): void {
    this.hitstopTimer = 0;
    this.slowMoTimer = 0;
    this.slowMoScale = 1.0;
  }

  private tick = (now: number): void => {
    this.rafId = null;
    if (!this.running || this.paused || this.hidden) return;

    const rawFrameMs = Math.max(0, now - this.lastTime);
    const frameDt = Math.min(0.05, rawFrameMs / 1000);
    this.lastTime = now;

    if (this.warmupFrames > 0) {
      this.warmupFrames--;
    } else {
      performanceProfile.recordFrameMs(rawFrameMs);
    }

    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - frameDt);
      this.accumulator = 0;
    } else {
      this.accumulator = Math.min(this.accumulator + frameDt, GameLoop.FIXED_DT * 3);
      while (this.accumulator >= GameLoop.FIXED_DT) {
        const rawDt = GameLoop.FIXED_DT;
        let timeScale = 1.0;
        if (this.slowMoTimer > 0) {
          this.slowMoTimer = Math.max(0, this.slowMoTimer - rawDt);
          timeScale = this.slowMoScale;
        }
        this.onStep(rawDt * timeScale, rawDt);
        this.accumulator -= GameLoop.FIXED_DT;
      }
    }

    const alpha =
      this.hitstopTimer > 0
        ? 1
        : Math.max(0, Math.min(1, this.accumulator / GameLoop.FIXED_DT));
    this.onRender(now / 1000, alpha);
    this.scheduleFrame();
  };
}
