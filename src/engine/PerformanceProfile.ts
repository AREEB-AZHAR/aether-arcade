/**
 * Adaptive Cross-Platform Performance Profile for AetherEngine (v1.6.0).
 * - Defaults ALL mobile devices in 'auto' mode to 'low' (Performance) tier so budget/mid
 *   8-core Android phones with weak GPUs start at silky-smooth 60 FPS immediately.
 * - Caps mobile 'low' DPR to 0.75x (crisp nearest-neighbor pixel art via CSS pixelated scaling),
 *   cutting GPU fill-rate by 44% vs 1.0x and 64% vs 1.25x.
 * - Tracks rolling frame-time over a responsive 24-frame window with zero GC allocations,
 *   clamping slow frames instead of discarding them.
 */

import { getRuntimePlatform, isMobilePlatform, type RuntimePlatform } from './Platform';

export type GraphicsQualityMode = 'auto' | 'low' | 'balanced' | 'high';
export type PerformanceTier = 'low' | 'balanced' | 'high';

const FRAME_WINDOW = 24;
const STEP_DOWN_AVG_MS = 23;
const STEP_DOWN_COOLDOWN_FRAMES = 90;

class PerformanceProfileManager {
  private mode: GraphicsQualityMode = 'auto';
  private autoTier: PerformanceTier = 'high';
  private detectedForPlatform: RuntimePlatform | null = null;

  // Zero-allocation rolling frame-time ring buffer
  private frameRing = new Float32Array(FRAME_WINDOW);
  private ringIndex = 0;
  private ringFilled = 0;
  private ringSum = 0;
  private cooldownFrames = 0;
  private lastAvgFrameMs = 16.67;

  private listeners = new Set<() => void>();

  constructor() {
    this.detectBaseline();
  }

  private detectBaseline(): void {
    const platform = getRuntimePlatform();
    this.detectedForPlatform = platform;

    // Desktop defaults to crisp 'high'; ALL mobile devices default to ultra-lean 'low' (Performance)
    // in 'auto' mode because budget/mid 8-core Android phones often have fill-rate-limited GPUs.
    this.autoTier = platform === 'desktop' ? 'high' : 'low';
  }

  private ensurePlatformSynced(): void {
    const current = getRuntimePlatform();
    if (this.detectedForPlatform !== current) {
      this.detectBaseline();
      this.resetFrameMonitor();
    }
  }

  private emit(): void {
    for (const cb of this.listeners) cb();
  }

  public resetFrameMonitor(): void {
    this.ringIndex = 0;
    this.ringFilled = 0;
    this.ringSum = 0;
    this.cooldownFrames = 0;
    this.lastAvgFrameMs = 16.67;
  }

  /**
   * Call once after initPlatformDetection() on page startup so 'auto' picks the exact
   * mobile vs. desktop baseline immediately.
   */
  public refreshPlatform(): void {
    const prevTier = this.getEffectiveTierRaw();
    const prevPlatform = this.detectedForPlatform;
    this.detectBaseline();
    this.resetFrameMonitor();
    if (this.mode === 'auto' && (prevPlatform !== this.detectedForPlatform || prevTier !== this.autoTier)) {
      this.emit();
    }
  }

  private getEffectiveTierRaw(): PerformanceTier {
    return this.mode === 'auto' ? this.autoTier : this.mode;
  }

  public syncFromSetting(mode: GraphicsQualityMode): void {
    const prevTier = this.getTier();
    const prevMode = this.mode;
    this.mode = mode;
    if (mode === 'auto') {
      this.detectBaseline();
    }
    this.resetFrameMonitor();
    const nextTier = this.getTier();
    if (prevMode !== mode || prevTier !== nextTier) {
      this.emit();
    }
  }

  public getMode(): GraphicsQualityMode {
    return this.mode;
  }

  public getTier(): PerformanceTier {
    if (this.mode === 'auto') {
      this.ensurePlatformSynced();
      return this.autoTier;
    }
    return this.mode;
  }

  public subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /**
   * Zero-allocation rolling 24-frame monitor.
   * Tracks real avg frame time for all modes (for anti-spiral substep cap + FPS meter),
   * and in 'auto' mode steps down high -> balanced -> low if avg > 23ms (< 43 FPS).
   */
  public recordFrameMs(frameMs: number): void {
    if (frameMs <= 0) return;
    // Clamp severe lag spikes (e.g. 120-200ms) rather than discarding them so auto step-down works!
    const sample = frameMs > 200 ? 200 : frameMs;

    if (this.ringFilled < FRAME_WINDOW) {
      this.frameRing[this.ringIndex] = sample;
      this.ringSum += sample;
      this.ringFilled++;
    } else {
      this.ringSum += sample - this.frameRing[this.ringIndex];
      this.frameRing[this.ringIndex] = sample;
    }
    this.ringIndex = (this.ringIndex + 1) % FRAME_WINDOW;
    this.lastAvgFrameMs = this.ringSum / Math.max(1, this.ringFilled);

    if (this.mode !== 'auto') return;
    this.ensurePlatformSynced();
    if (this.autoTier === 'low') return;

    if (this.cooldownFrames > 0) {
      this.cooldownFrames--;
      return;
    }

    if (this.ringFilled < FRAME_WINDOW) return;

    if (this.lastAvgFrameMs > STEP_DOWN_AVG_MS) {
      this.autoTier = this.autoTier === 'high' ? 'balanced' : 'low';
      this.ringIndex = 0;
      this.ringFilled = 0;
      this.ringSum = 0;
      this.cooldownFrames = STEP_DOWN_COOLDOWN_FRAMES;
      this.emit();
    }
  }

  public getRollingAvgFrameMs(): number {
    return this.lastAvgFrameMs;
  }

  public getCanvasDpr(): number {
    const tier = this.getTier();
    const nativeDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const mobile = isMobilePlatform();
    if (tier === 'low') return mobile ? 0.75 : 1.0;
    if (tier === 'balanced') {
      return mobile ? 1.0 : Math.min(nativeDpr, 1.5);
    }
    return mobile ? Math.min(nativeDpr, 1.5) : Math.min(nativeDpr, 2);
  }

  public getParallaxLayerCount(): number {
    const tier = this.getTier();
    if (tier === 'low') return 1;
    if (tier === 'balanced') return 2;
    return 3;
  }

  /** Offscreen static world chunk resolution scale (0.5x = 256KB/chunk on mobile low tier). */
  public getChunkScale(): number {
    const tier = this.getTier();
    if (tier === 'low') return 0.5;
    if (tier === 'balanced') return isMobilePlatform() ? 0.75 : 1.0;
    return 1.0;
  }

  public getMaxParticles(): number {
    const tier = this.getTier();
    if (tier === 'low') return 55;
    if (tier === 'balanced') return 140;
    return 260;
  }

  public getParticleScale(): number {
    const tier = this.getTier();
    if (tier === 'low') return 0.45;
    if (tier === 'balanced') return 0.75;
    return 1.0;
  }

  public allowAmbientVectors(): boolean {
    const tier = this.getTier();
    if (tier === 'low') return false;
    if (tier === 'balanced') return !isMobilePlatform();
    return true;
  }

  public getMinimapInterval(): number {
    const tier = this.getTier();
    if (tier === 'low') return 12;
    if (tier === 'balanced') return 6;
    return 3;
  }
}

export const performanceProfile = new PerformanceProfileManager();
