import './ui/styles.css';

import { HubBackgroundRenderer } from './engine/BackgroundRenderer';
import { performanceProfile } from './engine/PerformanceProfile';
import { initPlatformDetection } from './engine/Platform';
import type { GameRegistryEntry } from './engine/types';
import { leaderboardService } from './firebase/LeaderboardService';
import { GAME_REGISTRY } from './games/registry';
import { settingsStore, type GameId } from './storage/SettingsStore';
import { renderHomeScreen } from './ui/HomeScreen';
import { renderLeaderboardScreen } from './ui/LeaderboardScreen';
import { renderMenuScreen } from './ui/MenuScreen';
import { openPlayerNameModal } from './ui/PlayerNameModal';
import { openSettingsModal } from './ui/SettingsModal';

type HubView = 'home' | 'menu' | 'leaderboard';

const VALID_GAME_IDS: readonly GameId[] = ['runeslinger', 'aether-clock', 'chrono-siege'];

function parseGameIdParam(raw: string | null): GameId | undefined {
  if (!raw) return undefined;
  return VALID_GAME_IDS.includes(raw as GameId) ? (raw as GameId) : undefined;
}

class AetherArcadeHub {
  private bgCanvas: HTMLCanvasElement;
  private screenRoot: HTMLElement;
  private hubBg: HubBackgroundRenderer;
  private currentView: HubView = 'home';
  private leaderboardGameId: GameId = 'runeslinger';
  private activeCleanup: (() => void) | null = null;
  private closeSettings: (() => void) | null = null;
  private closeNameModal: (() => void) | null = null;

  constructor(root: HTMLElement) {
    initPlatformDetection();
    performanceProfile.refreshPlatform();
    void leaderboardService.ensureSignedIn();

    root.innerHTML = `
      <canvas id="hub-bg-canvas"></canvas>
      <div id="screen-root" style="position:relative;z-index:2;width:100%;height:100%;"></div>
    `;

    this.bgCanvas = root.querySelector<HTMLCanvasElement>('#hub-bg-canvas')!;
    this.screenRoot = root.querySelector<HTMLElement>('#screen-root')!;
    this.hubBg = new HubBackgroundRenderer(this.bgCanvas);
    this.hubBg.start();

    const params = new URLSearchParams(window.location.search);
    const viewParam = params.get('view');
    const gameParam = parseGameIdParam(params.get('game'));
    if (gameParam) {
      this.leaderboardGameId = gameParam;
    }

    const initialView: HubView =
      viewParam === 'leaderboard'
        ? 'leaderboard'
        : viewParam === 'menu'
        ? 'menu'
        : 'home';
    this.showView(initialView);

    // First-launch Player Game ID prompt (startup only — never shown on game-end screens)
    if (!settingsStore.hasPlayerName()) {
      this.hubBg.stop();
      this.closeNameModal = openPlayerNameModal(() => {
        this.closeNameModal = null;
        this.hubBg.start();
        this.showView(this.currentView);
      });
    }

    window.addEventListener('pagehide', () => this.destroy());
  }

  private launchGamePage = (entry: GameRegistryEntry): void => {
    this.destroy();
    window.location.href = entry.meta.pageUrl;
  };

  private openSettings = (): void => {
    this.hubBg.stop();
    this.closeSettings?.();
    const prevName = settingsStore.getPlayerName();
    this.closeSettings = openSettingsModal({
      allowTouchEditor: false,
      onClose: () => {
        this.closeSettings = null;
        this.hubBg.start();
        if (settingsStore.getPlayerName() !== prevName) {
          this.showView(this.currentView);
        }
      },
    });
  };

  public showView(view: HubView, leaderboardGame?: GameId): void {
    this.activeCleanup?.();
    this.activeCleanup = null;
    this.currentView = view;
    if (leaderboardGame) {
      this.leaderboardGameId = leaderboardGame;
    }

    if (view === 'home') {
      renderHomeScreen(this.screenRoot, {
        onOpenMenu: () => this.showView('menu'),
        onOpenLeaderboard: () => this.showView('leaderboard'),
        onOpenSettings: this.openSettings,
      });
      return;
    }

    if (view === 'leaderboard') {
      this.activeCleanup = renderLeaderboardScreen(this.screenRoot, {
        initialGameId: this.leaderboardGameId,
        onBackHome: () => this.showView('home'),
        onOpenMenu: () => this.showView('menu'),
        onOpenSettings: this.openSettings,
      });
      return;
    }

    this.activeCleanup = renderMenuScreen(this.screenRoot, {
      games: GAME_REGISTRY,
      onBackHome: () => this.showView('home'),
      onOpenLeaderboard: () => this.showView('leaderboard'),
      onOpenSettings: this.openSettings,
      onLaunchGame: this.launchGamePage,
    });
  }

  public destroy(): void {
    this.closeNameModal?.();
    this.closeNameModal = null;
    this.closeSettings?.();
    this.closeSettings = null;
    this.activeCleanup?.();
    this.activeCleanup = null;
    this.hubBg.destroy();
  }
}

const appRoot = document.getElementById('app');
if (appRoot) {
  new AetherArcadeHub(appRoot);
}
