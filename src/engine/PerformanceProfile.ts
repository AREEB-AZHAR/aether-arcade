/**
 * Adaptive Cross-Platform Performance Profile for AetherEngine.
 * Detects low-to-mid mobile hardware, tracks rolling frame-time with zero GC allocations,
 * automatically steps down quality tiers if average frame time exceeds 22ms (<45 FPS),
 * and exposes DPR, parallax, particle, ambient vector, and minimap cadence budgets.
 */

import { getRuntimePlatform, isMobilePlatform, type RuntimePlatform } from './Platform';

export type GraphicsQualityMode = 'auto' | 'low' | 'balanced' | 'high';
export type PerformanceTier = 'low' | 'balanced' | 'high';

const FRAME_WINDOW = 90;
const STEP_DOWN_AVG_MS = 22;
const STEP_DOWN_COOLDOWN_FRAMES = 180;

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

  private listeners = new Set<() => void>();

  constructor() {
    this.detectBaseline();
  }

  private detectBaseline(): void {
    const platform = getRuntimePlatform();
    this.detectedForPlatform = platform;

    if (platform === 'desktop') {
      this.autoTier = 'high';
      return;
    }

    const cores = typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency ?? 4) : 4;
    const deviceMem =
      typeof navigator !== 'undefined'
        ? ((navigator as { deviceMemory?: number }).deviceMemory ?? 4)
        : 4;

    this.autoTier = cores <= 4 || deviceMem <= 4 ? 'low' : 'balanced';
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
   * Zero-allocation rolling 90-frame monitor.
   * In 'auto' mode, if average frame interval exceeds 22ms (<45 FPS), steps down
   * high -> balanced -> low with a 180-frame cooldown to prevent oscillation.
   */
  public recordFrameMs(frameMs: number): void {
    if (this.mode !== 'auto') return;
    this.ensurePlatformSynced();
    if (this.autoTier === 'low') return;
    if (frameMs <= 0 || frameMs > 250) return;

    if (this.cooldownFrames > 0) {
      this.cooldownFrames--;
      return;
    }

    if (this.ringFilled < FRAME_WINDOW) {
      this.frameRing[this.ringIndex] = frameMs;
      this.ringSum += frameMs;
      this.ringFilled++;
    } else {
      this.ringSum += frameMs - this.frameRing[this.ringIndex];
      this.frameRing[this.ringIndex] = frameMs;
    }
    this.ringIndex = (this.ringIndex + 1) % FRAME_WINDOW;

    if (this.ringFilled < FRAME_WINDOW) return;

    const avgMs = this.ringSum / FRAME_WINDOW;
    if (avgMs > STEP_DOWN_AVG_MS) {
      this.autoTier = this.autoTier === 'high' ? 'balanced' : 'low';
      this.ringIndex = 0;
      this.ringFilled = 0;
      this.ringSum = 0;
      this.cooldownFrames = STEP_DOWN_COOLDOWN_FRAMES;
      this.emit();
    }
  }

  public getCanvasDpr(): number {
    const tier = this.getTier();
    const nativeDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    if (tier === 'low') return 1.0;
    if (tier === 'balanced') {
      return isMobilePlatform() ? Math.min(nativeDpr, 1.25) : Math.min(nativeDpr, 1.5);
    }
    return Math.min(nativeDpr, 2);
  }

  public getParallaxLayerCount(): number {
    return this.getTier() === 'low' ? 2 : 3;
  }

  public getMaxParticles(): number {
    const tier = this.getTier();
    if (tier === 'low') return 90;
    if (tier === 'balanced') return 170;
    return 300;
  }

  public getParticleScale(): number {
    const tier = this.getTier();
    if (tier === 'low') return 0.55;
    if (tier === 'balanced') return 0.8;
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
    if (tier === 'low') return 6;
    if (tier === 'balanced') return 5;
    return 3;
  }
}

export const performanceProfile = new PerformanceProfileManager();
