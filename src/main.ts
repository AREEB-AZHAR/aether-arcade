import './ui/styles.css';

import { audio } from './engine/AudioSynth';
import { HubBackgroundRenderer } from './engine/BackgroundRenderer';
import { initPlatformDetection } from './engine/Platform';
import { findGameById, GAME_REGISTRY } from './games/registry';
import { saveStore } from './storage/SaveStore';
import { mountGameShell, type GameShellHandle } from './ui/GameShell';
import { renderHomeScreen } from './ui/HomeScreen';
import { renderMenuScreen } from './ui/MenuScreen';

type AppRoute = 'home' | 'menu' | 'play';

class AetherArcadeApp {
  private root: HTMLElement;
  private bgCanvas: HTMLCanvasElement;
  private screenRoot: HTMLElement;
  private hubBg: HubBackgroundRenderer;

  private activeCleanup: (() => void) | null = null;
  private activeShell: GameShellHandle | null = null;

  constructor(root: HTMLElement) {
    this.root = root;
    initPlatformDetection();
    audio.setMuted(saveStore.isMuted());

    this.root.innerHTML = `
      <canvas id="hub-bg-canvas"></canvas>
      <div id="screen-root" style="position:relative;z-index:2;width:100%;height:100%;"></div>
    `;

    this.bgCanvas = this.root.querySelector<HTMLCanvasElement>('#hub-bg-canvas')!;
    this.screenRoot = this.root.querySelector<HTMLElement>('#screen-root')!;
    this.hubBg = new HubBackgroundRenderer(this.bgCanvas);

    this.navigate('home');
  }

  private clearActiveView(): void {
    this.activeCleanup?.();
    this.activeCleanup = null;
    this.activeShell?.destroy();
    this.activeShell = null;
  }

  private toggleAudio = (): void => {
    const muted = audio.toggleMute();
    saveStore.setMuted(muted);
  };

  public navigate(route: AppRoute, gameId?: string): void {
    this.clearActiveView();

    if (route === 'home') {
      this.bgCanvas.style.display = 'block';
      this.hubBg.start();
      renderHomeScreen(this.screenRoot, {
        games: GAME_REGISTRY,
        onOpenMenu: () => this.navigate('menu'),
        onQuickPlay: (id) => this.navigate('play', id),
        onToggleAudio: this.toggleAudio,
      });
      return;
    }

    if (route === 'menu') {
      this.bgCanvas.style.display = 'block';
      this.hubBg.start();
      this.activeCleanup = renderMenuScreen(this.screenRoot, {
        games: GAME_REGISTRY,
        onBackHome: () => this.navigate('home'),
        onPlayGame: (id) => this.navigate('play', id),
        onToggleAudio: this.toggleAudio,
      });
      return;
    }

    if (route === 'play' && gameId) {
      const entry = findGameById(gameId);
      if (!entry) {
        this.navigate('menu');
        return;
      }
      // Pause animated Hub background so 100% of GPU frame budget goes to the active game
      this.hubBg.stop();
      this.bgCanvas.style.display = 'none';
      this.activeShell = mountGameShell(this.screenRoot, entry, () => this.navigate('menu'));
    }
  }
}

const appRoot = document.getElementById('app');
if (appRoot) {
  new AetherArcadeApp(appRoot);
}
