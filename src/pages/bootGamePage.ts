import '../ui/styles.css';

import { enemyTileset } from '../engine/EnemyTileset';
import { initPlatformDetection, requestLandscapeOrientation } from '../engine/Platform';
import type { GameRegistryEntry } from '../engine/types';
import { worldArt } from '../engine/WorldArt';
import { mountGameShell, type GameShellHandle } from '../ui/GameShell';
import { showGameLoadingScreen } from '../ui/LoadingScreen';

/**
 * Shared bootstrap for every dedicated standalone game HTML page.
 * 1. Detects Desktop vs. Mobile platform on startup & requests landscape on mobile.
 * 2. Preloads both enemy sprites and world pixel-art assets during the Loading Screen
 *    so parallax backdrops and tile atlases are guaranteed ready on frame 1.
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
  let disposed = false;
  const unload = () => {
    disposed = true;
    shell?.destroy();
    shell = null;
  };
  window.addEventListener('pagehide', unload);

  let assetsReady = false;
  const preloadPromise = Promise.all([enemyTileset.whenReady(), worldArt.whenReady()]).then(() => {
    assetsReady = true;
  });

  showGameLoadingScreen(root, entry.meta, () => {
    const mount = () => {
      if (disposed) return;
      shell = mountGameShell(gameContainer, entry, () => {
        unload();
        window.location.href = './index.html?view=menu';
      });
    };

    if (assetsReady) {
      mount();
    } else {
      void preloadPromise.then(mount);
    }
  });
}
