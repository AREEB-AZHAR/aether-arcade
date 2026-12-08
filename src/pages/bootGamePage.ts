import '../ui/styles.css';

import { initPlatformDetection, requestLandscapeOrientation } from '../engine/Platform';
import type { GameRegistryEntry } from '../engine/types';
import { mountGameShell, type GameShellHandle } from '../ui/GameShell';
import { showGameLoadingScreen } from '../ui/LoadingScreen';

/**
 * Shared bootstrap for every dedicated standalone game HTML page.
 * 1. Detects Desktop vs. Mobile platform on startup & requests landscape on mobile.
 * 2. Displays full-bleed gameplay Loading Screen while preloading the enemy tileset.
 * 3. Mounts isolated GameShell and ensures clean unloading on pagehide / exit.
 */
export function bootStandaloneGamePage(entry: GameRegistryEntry): void {
  initPlatformDetection();
  requestLandscapeOrientation();

  const root = document.getElementById('app');
  if (!root) return;

  const gameContainer = document.createElement('div');
  gameContainer.style.width = '100%';
  gameContainer.style.height = '100%';
  root.appendChild(gameContainer);

  let shell: GameShellHandle | null = null;
  const unload = () => {
    shell?.destroy();
    shell = null;
  };
  window.addEventListener('pagehide', unload);

  showGameLoadingScreen(root, entry.meta, () => {
    shell = mountGameShell(gameContainer, entry, () => {
      unload();
      window.location.href = './index.html?view=menu';
    });
  });
}
