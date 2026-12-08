import { enemyTileset } from '../engine/EnemyTileset';
import type { GameMetadata } from '../engine/types';

/**
 * Full-bleed Loading Screen shown when entering any dedicated game page.
 * Displays an animated live gameplay screenshot of that realm while preloading
 * the enemy tileset and preparing the world, then fades smoothly into play.
 */
export function showGameLoadingScreen(
  parent: HTMLElement,
  meta: GameMetadata,
  onReady: () => void
): void {
  const overlay = document.createElement('div');
  overlay.className = 'loading-screen';
  overlay.style.setProperty('--load-accent', meta.accentColor);
  overlay.innerHTML = `
    <div class="loading-backdrop">
      <img class="loading-bg-img" src="${meta.loadingImage}" alt="${meta.title}" />
      <div class="loading-vignette"></div>
    </div>

    <div class="loading-foreground">
      <div class="loading-badge">${meta.genre}</div>
      <h1 class="loading-title">${meta.title}</h1>
      <div class="loading-hero">${meta.heroName} &bull; ${meta.heroRole}</div>

      <div class="loading-progress-wrap">
        <div class="loading-progress-meta">
          <span id="loading-stage">Entering Realm...</span>
          <span id="loading-pct">0%</span>
        </div>
        <div class="loading-bar-track">
          <div class="loading-bar-fill" id="loading-bar-fill"></div>
        </div>
      </div>

      <p class="loading-tip">${meta.loadingTip}</p>
    </div>
  `;

  parent.appendChild(overlay);

  const bar = overlay.querySelector<HTMLElement>('#loading-bar-fill');
  const pctEl = overlay.querySelector<HTMLElement>('#loading-pct');
  const stageEl = overlay.querySelector<HTMLElement>('#loading-stage');

  const preloadImage = (url: string) =>
    new Promise<void>((resolve) => {
      const img = new Image();
      img.onload = () => resolve();
      img.onerror = () => resolve();
      img.src = url;
    });

  let assetsDone = false;
  Promise.all([preloadImage(meta.loadingImage), enemyTileset.whenReady()]).then(() => {
    assetsDone = true;
  });

  const minDurationMs = 900;
  const startMs = performance.now();

  const tick = (now: number) => {
    const elapsed = now - startMs;
    const rawProgress = Math.min(1, elapsed / minDurationMs);
    const displayProgress = assetsDone ? rawProgress : Math.min(0.88, rawProgress);
    const pct = Math.round(displayProgress * 100);

    if (bar) bar.style.width = `${pct}%`;
    if (pctEl) pctEl.textContent = `${pct}%`;
    if (stageEl) {
      if (pct < 38) stageEl.textContent = 'Charting the Realm...';
      else if (pct < 78) stageEl.textContent = 'Awakening Guardians...';
      else stageEl.textContent = 'Ready';
    }

    if (assetsDone && rawProgress >= 1) {
      onReady();
      overlay.classList.add('fade-out');
      window.setTimeout(() => overlay.remove(), 340);
      return;
    }

    requestAnimationFrame(tick);
  };

  requestAnimationFrame(tick);
}
