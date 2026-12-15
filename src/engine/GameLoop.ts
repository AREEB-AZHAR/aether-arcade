/**
 * Fixed-timestep 60Hz game loop with:
 * - True wall-clock unpaused delta callback (onWallTick) so stage countdowns & speedrun
 *   timers remain 100% accurate even during frame hitches or low-FPS mobile throttling
 * - Anti-spiral physics substep cap (max 2 substeps normally, max 1 when avg frame > 35ms)
 * - True requestAnimationFrame halting while paused or tab is hidden (0% idle CPU/GPU)
 * - Zero-GC live FPS / frame-ms telemetry snapshot for the optional Settings FPS readout
 */
import { performanceProfile } from './PerformanceProfile';

export interface LivePerfSnapshot {
  fps: number;
  frameMs: number;
  workMs: number;
}

class LivePerfTelemetry {
  public fps = 60;
  public frameMs = 16.7;
  public workMs = 0;

  private frames = 0;
  private workSum = 0;
  private windowStartMs = 0;
  private listeners = new Set<(snap: LivePerfSnapshot) => void>();

  public reset(nowMs: number): void {
    this.frames = 0;
    this.workSum = 0;
    this.windowStartMs = nowMs;
  }

  public record(nowMs: number, workMs: number): void {
    if (this.windowStartMs === 0) {
      this.windowStartMs = nowMs;
      return;
    }
    this.frames++;
    this.workSum += workMs;
    const elapsed = nowMs - this.windowStartMs;
    if (elapsed >= 500) {
      this.fps = Math.round((this.frames * 1000) / elapsed);
      this.frameMs = elapsed / Math.max(1, this.frames);
      this.workMs = this.workSum / Math.max(1, this.frames);
      this.frames = 0;
      this.workSum = 0;
      this.windowStartMs = nowMs;
      if (this.listeners.size > 0) {
        const snap: LivePerfSnapshot = {
          fps: this.fps,
          frameMs: this.frameMs,
          workMs: this.workMs,
        };
        for (const cb of this.listeners) cb(snap);
      }
    }
  }

  public subscribe(cb: (snap: LivePerfSnapshot) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
}

export const livePerfTelemetry = new LivePerfTelemetry();

export class GameLoop {
  public static readonly FIXED_DT = 1 / 60;
  private static readonly WARMUP_FRAMES = 6;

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
  private onWallTick?: (wallDt: number) => void;
  private onVisibilityBound: () => void;

  constructor(
    onStep: (dt: number, rawDt: number) => void,
    onRender: (nowSec: number, renderAlpha: number) => void,
    onWallTick?: (wallDt: number) => void
  ) {
    this.onStep = onStep;
    this.onRender = onRender;
    this.onWallTick = onWallTick;
    this.onVisibilityBound = () => {
      this.hidden = document.hidden;
      if (this.hidden) {
        this.cancelFrame();
      } else if (this.running && !this.paused) {
        const now = performance.now();
        this.lastTime = now;
        this.accumulator = 0;
        this.warmupFrames = GameLoop.WARMUP_FRAMES;
        livePerfTelemetry.reset(now);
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
    const now = performance.now();
    this.lastTime = now;
    this.accumulator = 0;
    this.warmupFrames = GameLoop.WARMUP_FRAMES;
    livePerfTelemetry.reset(now);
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
      const now = performance.now();
      this.lastTime = now;
      this.accumulator = 0;
      this.warmupFrames = GameLoop.WARMUP_FRAMES;
      livePerfTelemetry.reset(now);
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

    const workStart = performance.now();
    const rawFrameMs = Math.max(0, now - this.lastTime);
    this.lastTime = now;

    // True unpaused wall-clock delta (clamped only against extreme tab-switch stalls)
    const wallDt = Math.min(0.25, rawFrameMs / 1000);
    // Physics delta clamped to avoid tunneling
    const frameDt = Math.min(0.05, wallDt);

    if (this.warmupFrames > 0) {
      this.warmupFrames--;
    } else {
      performanceProfile.recordFrameMs(rawFrameMs);
    }

    // Advance wall-clock stage countdowns & run timers at exact 1.0x real-world speed
    if (this.onWallTick && wallDt > 0) {
      this.onWallTick(wallDt);
    }

    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - frameDt);
      this.accumulator = 0;
    } else {
      // Anti-spiral substep cap: max 1 physics step per frame on struggling mobile GPUs (< 28 FPS),
      // max 2 substeps normally so CPU AI/collision never snowballs into a spiral of death!
      const maxSubSteps = performanceProfile.getRollingAvgFrameMs() > 35 ? 1 : 2;
      this.accumulator = Math.min(this.accumulator + frameDt, GameLoop.FIXED_DT * maxSubSteps);
      let steps = 0;
      while (this.accumulator >= GameLoop.FIXED_DT && steps < maxSubSteps) {
        const rawDt = GameLoop.FIXED_DT;
        let timeScale = 1.0;
        if (this.slowMoTimer > 0) {
          this.slowMoTimer = Math.max(0, this.slowMoTimer - rawDt);
          timeScale = this.slowMoScale;
        }
        this.onStep(rawDt * timeScale, rawDt);
        this.accumulator -= GameLoop.FIXED_DT;
        steps++;
      }
      if (steps >= maxSubSteps && this.accumulator >= GameLoop.FIXED_DT) {
        this.accumulator = 0;
      }
    }

    const alpha =
      this.hitstopTimer > 0
        ? 1
        : Math.max(0, Math.min(1, this.accumulator / GameLoop.FIXED_DT));
    this.onRender(now / 1000, alpha);

    const workMs = performance.now() - workStart;
    livePerfTelemetry.record(now, workMs);
    this.scheduleFrame();
  };
}
