import '../ui/styles.css';

import { initPlatformDetection } from '../engine/Platform';
import type { GameRegistryEntry } from '../engine/types';
import { mountGameShell } from '../ui/GameShell';
import { showGameLoadingScreen } from '../ui/LoadingScreen';

/**
 * Shared bootstrap for every dedicated standalone game HTML page.
 * 1. Detects Desktop vs. Mobile platform on startup.
 * 2. Displays that game's full-bleed gameplay Loading Screen while preloading the enemy tileset.
 * 3. Mounts the isolated GameShell and routes Exit-to-Menu back to ./index.html?view=menu.
 */
export function bootStandaloneGamePage(entry: GameRegistryEntry): void {
  initPlatformDetection();

  const root = document.getElementById('app');
  if (!root) return;

  const gameContainer = document.createElement('div');
  gameContainer.style.width = '100%';
  gameContainer.style.height = '100%';
  root.appendChild(gameContainer);

  showGameLoadingScreen(root, entry.meta, () => {
    mountGameShell(gameContainer, entry, () => {
      window.location.href = './index.html?view=menu';
    });
  });
}
