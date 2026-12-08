import './ui/styles.css';

import { HubBackgroundRenderer } from './engine/BackgroundRenderer';
import { initPlatformDetection } from './engine/Platform';
import type { GameRegistryEntry } from './engine/types';
import { GAME_REGISTRY } from './games/registry';
import { renderHomeScreen } from './ui/HomeScreen';
import { renderMenuScreen } from './ui/MenuScreen';

type HubView = 'home' | 'menu';

class AetherArcadeHub {
  private bgCanvas: HTMLCanvasElement;
  private screenRoot: HTMLElement;
  private hubBg: HubBackgroundRenderer;
  private activeCleanup: (() => void) | null = null;

  constructor(root: HTMLElement) {
    initPlatformDetection();

    root.innerHTML = `
      <canvas id="hub-bg-canvas"></canvas>
      <div id="screen-root" style="position:relative;z-index:2;width:100%;height:100%;"></div>
    `;

    this.bgCanvas = root.querySelector<HTMLCanvasElement>('#hub-bg-canvas')!;
    this.screenRoot = root.querySelector<HTMLElement>('#screen-root')!;
    this.hubBg = new HubBackgroundRenderer(this.bgCanvas);
    this.hubBg.start();

    const params = new URLSearchParams(window.location.search);
    const initialView: HubView = params.get('view') === 'menu' ? 'menu' : 'home';
    this.showView(initialView);
  }

  private launchGamePage = (entry: GameRegistryEntry): void => {
    window.location.href = entry.meta.pageUrl;
  };

  public showView(view: HubView): void {
    this.activeCleanup?.();
    this.activeCleanup = null;

    if (view === 'home') {
      renderHomeScreen(this.screenRoot, {
        games: GAME_REGISTRY,
        onOpenMenu: () => this.showView('menu'),
        onLaunchGame: this.launchGamePage,
      });
      return;
    }

    this.activeCleanup = renderMenuScreen(this.screenRoot, {
      games: GAME_REGISTRY,
      onBackHome: () => this.showView('home'),
      onLaunchGame: this.launchGamePage,
    });
  }
}

const appRoot = document.getElementById('app');
if (appRoot) {
  new AetherArcadeHub(appRoot);
}
