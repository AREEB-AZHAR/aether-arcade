import '../ui/styles.css';

import { enemyTileset } from '../engine/EnemyTileset';
import { heroTileset } from '../engine/HeroTileset';
import { performanceProfile } from '../engine/PerformanceProfile';
import { initPlatformDetection, requestLandscapeOrientation } from '../engine/Platform';
import type { GameRegistryEntry } from '../engine/types';
import { worldArt, type WorldTheme } from '../engine/WorldArt';
import { leaderboardService } from '../firebase/LeaderboardService';
import { mountGameShell, type GameShellHandle } from '../ui/GameShell';
import { showGameLoadingScreen } from '../ui/LoadingScreen';

const THEME_BY_GAME_ID: Record<string, WorldTheme> = {
  runeslinger: 'runeslinger',
  'aether-clock': 'citadel',
  'chrono-siege': 'siege',
};

function preloadOptionalImage(url: string): Promise<void> {
  if (typeof window === 'undefined' || typeof Image === 'undefined') {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve();
    img.onerror = () => resolve();
    img.src = url;
  });
}

/**
 * Shared bootstrap for every dedicated standalone game HTML page.
 * 1. Detects Desktop vs. Mobile platform, locks adaptive PerformanceProfile baseline,
 *    requests landscape on mobile, and warms up anonymous leaderboard auth silently.
 * 2. Lazily loads ONLY the active game's 4 world pixel-art PNGs + enemy sprites + victory crest
 *    during the Loading Screen so frame 1 and victories have zero pop-in or wasted VRAM.
 * 3. Mounts isolated GameShell and unloads textures cleanly on pagehide / exit.
 */
export function bootStandaloneGamePage(entry: GameRegistryEntry): void {
  initPlatformDetection();
  performanceProfile.refreshPlatform();
  requestLandscapeOrientation();
  void leaderboardService.ensureSignedIn();

  const root = document.getElementById('app');
  if (!root) return;

  const gameContainer = document.createElement('div');
  gameContainer.style.width = '100%';
  gameContainer.style.height = '100%';
  root.appendChild(gameContainer);

  let shell: GameShellHandle | null = null;
  let disposed = false;
  const unload = () => {
    if (disposed) return;
    disposed = true;
    shell?.destroy();
    shell = null;
    worldArt.unloadAll();
  };
  window.addEventListener('pagehide', unload);

  const theme = THEME_BY_GAME_ID[entry.meta.id];
  if (theme) {
    void worldArt.loadTheme(theme);
  }

  let assetsReady = false;
  const preloadPromise = Promise.all([
    enemyTileset.whenReady(),
    heroTileset.whenReady(),
    worldArt.whenReady(),
    preloadOptionalImage('./assets/victory-conquered.png'),
  ]).then(() => {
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
