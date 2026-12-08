import { Capacitor } from '@capacitor/core';

export type RuntimePlatform = 'desktop' | 'mobile';

let detectedPlatform: RuntimePlatform = 'desktop';

function evaluatePlatform(): RuntimePlatform {
  if (typeof window === 'undefined') return 'desktop';

  // 1. Native Android/iOS Capacitor shell is always mobile
  if (Capacitor.isNativePlatform()) {
    return 'mobile';
  }

  // 2. Mobile browser / touch-primary tablet without desktop hover mouse
  const isTouchPrimary = window.matchMedia('(hover: none) and (pointer: coarse)').matches;
  const isMobileUA = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  const hasDesktopMouse = window.matchMedia('(pointer: fine) and (hover: hover)').matches;

  if (isTouchPrimary || (isMobileUA && !hasDesktopMouse)) {
    return 'mobile';
  }
  return 'desktop';
}

/**
 * Runs once on app startup to classify the user's platform ('desktop' vs 'mobile')
 * and tag the root document so desktop browsers never show mobile touch controls.
 */
export function initPlatformDetection(): RuntimePlatform {
  const apply = () => {
    detectedPlatform = evaluatePlatform();
    document.documentElement.dataset.platform = detectedPlatform;
  };

  apply();

  if (typeof window !== 'undefined' && window.matchMedia) {
    const mq = window.matchMedia('(hover: none) and (pointer: coarse)');
    if (mq.addEventListener) {
      mq.addEventListener('change', apply);
    }
  }

  return detectedPlatform;
}

export function getRuntimePlatform(): RuntimePlatform {
  return detectedPlatform;
}

export function isMobilePlatform(): boolean {
  return detectedPlatform === 'mobile';
}

/**
 * Best-effort landscape orientation lock for mobile browsers & PWA shells.
 * (Native Android is already locked via android:screenOrientation="sensorLandscape".)
 */
export function requestLandscapeOrientation(): void {
  if (!isMobilePlatform() || typeof screen === 'undefined') return;
  const orientation = screen.orientation as ScreenOrientation & {
    lock?: (orientation: string) => Promise<void>;
  };
  if (orientation && typeof orientation.lock === 'function') {
    orientation.lock('landscape').catch(() => {
      // Browsers require fullscreen/gesture for orientation.lock; portrait rotate prompt handles fallback
    });
  }
}
