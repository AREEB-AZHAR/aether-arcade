import { livePerfTelemetry } from '../engine/GameLoop';
import { performanceProfile } from '../engine/PerformanceProfile';
import { isMobilePlatform } from '../engine/Platform';
import type { GameRegistryEntry, IGameInstance } from '../engine/types';
import { saveStore } from '../storage/SaveStore';
import {
  applyTouchLayoutToRoot,
  formatKeyLabel,
  GAME_KEYBIND_DEFS,
  settingsStore,
  type GameId,
} from '../storage/SettingsStore';
import { openSettingsModal } from './SettingsModal';
import { openTouchLayoutEditor } from './TouchLayoutEditor';

export interface GameShellHandle {
  destroy(): void;
}

/**
 * Unified In-Game Shell hosting the active game canvas, HUD, touch layer,
 * Pause menu, Settings/Keybinds modal, drag-and-drop Touch Layout Editor,
 * and mobile Portrait-Rotate guard.
 */
export function mountGameShell(
  root: HTMLElement,
  entry: GameRegistryEntry,
  onExitToMenu: () => void
): GameShellHandle {
  const m = entry.meta;
  const gameId = m.id as GameId;
  saveStore.markPlayed(m.id);

  root.innerHTML = `
    <div class="game-shell" id="game-shell">
      <canvas id="game-canvas"></canvas>
      <div class="shell-hud-root" id="shell-hud-root"></div>
      <div class="shell-touch-root" id="shell-touch-root"></div>

      <div class="shell-controls-bar">
        <button class="btn btn-glass btn-sm" id="shell-settings-btn" title="Settings &amp; Controls">⚙</button>
        <button class="btn btn-glass btn-sm" id="shell-pause-btn" title="Pause (Esc)">⏸ Pause</button>
        <button class="btn btn-glass btn-sm" id="shell-menu-btn" title="Return to Menu">✕ Menu</button>
      </div>

      <div class="fps-badge" id="shell-fps-badge" style="display:none;" aria-live="off">60 FPS</div>

      <div class="game-modal-overlay" id="shell-pause-modal" style="display:none;">
        <div class="game-modal-card" style="border-color:${m.accentColor};">
          <h2 class="game-modal-title" style="color:${m.accentColor};">Game Paused</h2>
          <p class="game-modal-sub"><strong>${m.title}</strong> &mdash; ${m.heroName} (${m.heroRole})</p>
          <div class="modal-grid" id="pause-controls-grid"></div>
          <div class="modal-btn-row">
            <button class="btn btn-primary" id="pause-resume-btn">▶ Resume</button>
            <button class="btn btn-glass" id="pause-settings-btn">⚙ Settings &amp; Controls</button>
            <button class="btn btn-glass" id="pause-touch-btn">${isMobilePlatform() ? '✋ Move HUD &amp; Buttons' : '✋ Move Map'}</button>
            <button class="btn btn-glass" id="pause-restart-btn">↻ Restart</button>
            <button class="btn btn-danger" id="pause-exit-btn">← Exit to Menu</button>
          </div>
        </div>
      </div>

      <div class="rotate-landscape-guard" aria-live="polite">
        <div class="rotate-card">
          <div style="font-size:38px;margin-bottom:10px;">📱 ↻</div>
          <h2 class="game-modal-title" style="font-size:20px;">Rotate to Landscape</h2>
          <p class="game-modal-sub" style="margin-bottom:14px;">
            Turn your device sideways for the full widescreen battlefield and thumbstick controls.
          </p>
          <button class="btn btn-glass btn-sm" id="rotate-exit-btn">← Return to Menu</button>
        </div>
      </div>
    </div>
  `;

  const canvas = root.querySelector<HTMLCanvasElement>('#game-canvas')!;
  const ctx = canvas.getContext('2d', { alpha: false })!;
  const hudRoot = root.querySelector<HTMLElement>('#shell-hud-root')!;
  const touchRoot = root.querySelector<HTMLElement>('#shell-touch-root')!;
  const pauseModal = root.querySelector<HTMLElement>('#shell-pause-modal')!;
  const pauseControlsGrid = root.querySelector<HTMLElement>('#pause-controls-grid')!;
  const pauseBtn = root.querySelector<HTMLButtonElement>('#shell-pause-btn')!;
  const fpsBadge = root.querySelector<HTMLElement>('#shell-fps-badge')!;

  const syncFpsVisibility = () => {
    fpsBadge.style.display = settingsStore.getShowFpsCounter() ? 'block' : 'none';
  };
  syncFpsVisibility();

  const unsubFps = livePerfTelemetry.subscribe((snap) => {
    if (!settingsStore.getShowFpsCounter()) return;
    fpsBadge.textContent = `${snap.fps} FPS • ${snap.workMs.toFixed(1)}ms`;
    fpsBadge.classList.toggle('fps-warn', snap.fps < 48 && snap.fps >= 30);
    fpsBadge.classList.toggle('fps-low', snap.fps < 30);
  });

  let instance: IGameInstance | null = null;
  let closeActiveOverlay: (() => void) | null = null;
  let gameplayTouchVisible = false;
  let shellPaused = false;

  const syncTouchVisibility = () => {
    touchRoot.dataset.gameplayActive =
      gameplayTouchVisible && !shellPaused && !closeActiveOverlay ? 'true' : 'false';
  };
  syncTouchVisibility();

  const renderPauseControls = () => {
    if (isMobilePlatform()) {
      pauseControlsGrid.innerHTML = `
        <div class="modal-grid-item"><strong style="color:${m.accentColor};">Touch Controls</strong><br/>Use virtual sticks &amp; buttons in landscape</div>
        <div class="modal-grid-item"><strong style="color:${m.accentColor};">Customize HUD</strong><br/>Tap <em>Move Buttons</em> to drag &amp; resize controls</div>
      `;
      return;
    }
    const defs = GAME_KEYBIND_DEFS[gameId];
    pauseControlsGrid.innerHTML = defs
      .slice(0, 6)
      .map(
        (d) =>
          `<div class="modal-grid-item"><strong style="color:${m.accentColor};">${formatKeyLabel(settingsStore.getKeybind(gameId, d.action))}</strong><br/>${d.label}</div>`
      )
      .join('');
  };

  const resizeCanvas = () => {
    const dpr = performanceProfile.getCanvasDpr();
    const viewW = window.innerWidth;
    const viewH = window.innerHeight;
    canvas.width = Math.max(1, Math.floor(viewW * dpr));
    canvas.height = Math.max(1, Math.floor(viewH * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    instance?.resize(viewW, viewH);
    applyTouchLayoutToRoot(touchRoot, gameId, hudRoot);
  };

  instance = entry.create({
    canvas,
    ctx,
    hudRoot,
    touchRoot,
    onExitToMenu,
    recordRunResult: (won, bestLabel, numericValue, lowerIsBetter) => {
      saveStore.recordResult(m.id, won, bestLabel, numericValue, lowerIsBetter);
    },
    setTouchControlsVisible: (visible: boolean) => {
      gameplayTouchVisible = visible;
      syncTouchVisibility();
    },
  });

  const unsubSettings = settingsStore.subscribe(() => {
    syncFpsVisibility();
    renderPauseControls();
    instance?.refreshSettings();
  });

  const unsubPerf = performanceProfile.subscribe(() => {
    resizeCanvas();
    instance?.refreshSettings();
  });

  renderPauseControls();
  resizeCanvas();
  window.addEventListener('resize', resizeCanvas);
  instance.start();

  const setPauseOverlay = (paused: boolean, showPauseCard = paused) => {
    if (!instance) return;
    shellPaused = paused;
    instance.setPaused(paused);
    pauseModal.style.display = showPauseCard ? 'flex' : 'none';
    pauseBtn.textContent = paused ? '▶ Resume' : '⏸ Pause';
    syncTouchVisibility();
  };

  const launchTouchEditor = () => {
    if (!instance) return;
    closeActiveOverlay?.();
    setPauseOverlay(true, false);
    instance.ensureTouchControlsMounted();
    closeActiveOverlay = openTouchLayoutEditor(gameId, touchRoot, hudRoot, () => {
      closeActiveOverlay = null;
      instance?.refreshSettings();
      setPauseOverlay(true, true);
    });
    syncTouchVisibility();
  };

  const launchSettings = () => {
    closeActiveOverlay?.();
    setPauseOverlay(true, false);
    closeActiveOverlay = openSettingsModal({
      initialGameId: gameId,
      allowTouchEditor: true,
      onOpenTouchEditor: () => {
        closeActiveOverlay = null;
        launchTouchEditor();
      },
      onClose: () => {
        closeActiveOverlay = null;
        instance?.refreshSettings();
        setPauseOverlay(true, true);
      },
    });
    syncTouchVisibility();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      if (closeActiveOverlay) return; // Let Settings modal handle Esc
      e.preventDefault();
      if (instance) setPauseOverlay(!instance.isPaused());
    }
  };
  window.addEventListener('keydown', onKeyDown);

  root.querySelector('#shell-settings-btn')?.addEventListener('click', launchSettings);
  pauseBtn.addEventListener('click', () => {
    if (instance) setPauseOverlay(!instance.isPaused());
  });
  root.querySelector('#shell-menu-btn')?.addEventListener('click', () => onExitToMenu());
  root.querySelector('#rotate-exit-btn')?.addEventListener('click', () => onExitToMenu());
  root.querySelector('#pause-resume-btn')?.addEventListener('click', () => setPauseOverlay(false, false));
  root.querySelector('#pause-settings-btn')?.addEventListener('click', launchSettings);
  root.querySelector('#pause-touch-btn')?.addEventListener('click', launchTouchEditor);
  root.querySelector('#pause-restart-btn')?.addEventListener('click', () => {
    setPauseOverlay(false, false);
    instance?.restart();
  });
  root.querySelector('#pause-exit-btn')?.addEventListener('click', () => onExitToMenu());

  return {
    destroy() {
      closeActiveOverlay?.();
      closeActiveOverlay = null;
      unsubSettings();
      unsubPerf();
      unsubFps();
      window.removeEventListener('resize', resizeCanvas);
      window.removeEventListener('keydown', onKeyDown);
      instance?.destroy();
      instance = null;
    },
  };
}
