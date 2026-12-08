/**
 * Fixed-timestep 60Hz game loop with built-in Hit-Stop and Bullet-Time support.
 */
export class GameLoop {
  public static readonly FIXED_DT = 1 / 60;

  private rafId: number | null = null;
  private lastTime = 0;
  private accumulator = 0;
  private running = false;
  private paused = false;

  private hitstopTimer = 0;
  private slowMoTimer = 0;
  private slowMoScale = 1.0;

  private onStep: (dt: number, rawDt: number) => void;
  private onRender: (nowSec: number) => void;

  constructor(
    onStep: (dt: number, rawDt: number) => void,
    onRender: (nowSec: number) => void
  ) {
    this.onStep = onStep;
    this.onRender = onRender;
  }

  public start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    this.accumulator = 0;
    this.rafId = requestAnimationFrame(this.tick);
  }

  public stop(): void {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    if (!paused) {
      this.lastTime = performance.now();
      this.accumulator = 0;
    }
  }

  public isPaused(): boolean {
    return this.paused;
  }

  /** Freeze simulation updates for 25-45ms on heavy hits (game juice) */
  public triggerHitstop(durationSec = 0.035): void {
    this.hitstopTimer = Math.max(this.hitstopTimer, durationSec);
  }

  /** Activate temporary bullet-time / slow-motion scaling */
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
    if (!this.running) return;

    const frameDt = Math.min(0.05, Math.max(0, (now - this.lastTime) / 1000));
    this.lastTime = now;

    if (!this.paused) {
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
    }

    this.onRender(now / 1000);
    this.rafId = requestAnimationFrame(this.tick);
  };
}
