import { audio } from '../engine/AudioSynth';
import type { GameRegistryEntry, IGameInstance } from '../engine/types';
import { saveStore } from '../storage/SaveStore';

export interface GameShellHandle {
  destroy(): void;
}

/**
 * Unified In-Game Shell that hosts the active game canvas, HUD, touch layer,
 * pause overlay, sound toggle, restart, and clean Return-to-Menu navigation.
 */
export function mountGameShell(
  root: HTMLElement,
  entry: GameRegistryEntry,
  onExitToMenu: () => void
): GameShellHandle {
  const m = entry.meta;
  saveStore.markPlayed(m.id);

  root.innerHTML = `
    <div class="game-shell" id="game-shell">
      <canvas id="game-canvas"></canvas>
      <div class="shell-hud-root" id="shell-hud-root"></div>
      <div class="shell-touch-root" id="shell-touch-root"></div>

      <div class="shell-controls-bar">
        <button class="btn btn-glass btn-sm icon-btn" id="shell-audio-btn" title="Toggle Audio">
          ${audio.isMuted() ? '🔇' : '🔊'}
        </button>
        <button class="btn btn-glass btn-sm" id="shell-pause-btn" title="Pause (Esc)">⏸ Pause</button>
        <button class="btn btn-glass btn-sm" id="shell-menu-btn" title="Return to Menu">✕ Menu</button>
      </div>

      <div class="game-modal-overlay" id="shell-pause-modal" style="display:none;">
        <div class="game-modal-card" style="border-color:${m.accentColor};">
          <h2 class="game-modal-title" style="color:${m.accentColor};">Game Paused</h2>
          <p class="game-modal-sub"><strong>${m.title}</strong> &mdash; ${m.heroName} (${m.heroRole})</p>
          <div class="modal-grid">
            ${m.controls
              .map(
                (c) => `<div class="modal-grid-item"><strong style="color:${m.accentColor};">${c.keys}</strong><br/>${c.action}</div>`
              )
              .join('')}
          </div>
          <div class="modal-btn-row">
            <button class="btn btn-primary" id="pause-resume-btn">▶ Resume</button>
            <button class="btn btn-glass" id="pause-restart-btn">↻ Restart</button>
            <button class="btn btn-danger" id="pause-exit-btn">← Exit to Menu</button>
          </div>
        </div>
      </div>
    </div>
  `;

  const canvas = root.querySelector<HTMLCanvasElement>('#game-canvas')!;
  const ctx = canvas.getContext('2d')!;
  const hudRoot = root.querySelector<HTMLElement>('#shell-hud-root')!;
  const touchRoot = root.querySelector<HTMLElement>('#shell-touch-root')!;
  const pauseModal = root.querySelector<HTMLElement>('#shell-pause-modal')!;
  const pauseBtn = root.querySelector<HTMLButtonElement>('#shell-pause-btn')!;
  const audioBtn = root.querySelector<HTMLButtonElement>('#shell-audio-btn')!;

  let instance: IGameInstance | null = null;

  const resizeCanvas = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const viewW = window.innerWidth;
    const viewH = window.innerHeight;
    canvas.width = Math.floor(viewW * dpr);
    canvas.height = Math.floor(viewH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    instance?.resize(viewW, viewH);
  };

  instance = entry.create({
    canvas,
    ctx,
    hudRoot,
    touchRoot,
    onExitToMenu: () => {
      audio.playUiClick();
      onExitToMenu();
    },
    recordRunResult: (won, bestLabel, numericValue, lowerIsBetter) => {
      saveStore.recordResult(m.id, won, bestLabel, numericValue, lowerIsBetter);
    },
  });

  resizeCanvas();
  window.addEventListener('resize', resizeCanvas);
  instance.start();

  const togglePause = (force?: boolean) => {
    if (!instance) return;
    const next = force !== undefined ? force : !instance.isPaused();
    instance.setPaused(next);
    pauseModal.style.display = next ? 'flex' : 'none';
    pauseBtn.textContent = next ? '▶ Resume' : '⏸ Pause';
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      audio.playUiClick();
      togglePause();
    }
  };
  window.addEventListener('keydown', onKeyDown);

  audioBtn.addEventListener('click', () => {
    const muted = audio.toggleMute();
    saveStore.setMuted(muted);
    audioBtn.textContent = muted ? '🔇' : '🔊';
  });

  pauseBtn.addEventListener('click', () => {
    audio.playUiClick();
    togglePause();
  });

  root.querySelector('#shell-menu-btn')?.addEventListener('click', () => {
    audio.playUiClick();
    onExitToMenu();
  });

  root.querySelector('#pause-resume-btn')?.addEventListener('click', () => {
    audio.playUiClick();
    togglePause(false);
  });

  root.querySelector('#pause-restart-btn')?.addEventListener('click', () => {
    audio.playLaunch();
    togglePause(false);
    instance?.restart();
  });

  root.querySelector('#pause-exit-btn')?.addEventListener('click', () => {
    audio.playUiClick();
    onExitToMenu();
  });

  return {
    destroy() {
      window.removeEventListener('resize', resizeCanvas);
      window.removeEventListener('keydown', onKeyDown);
      instance?.destroy();
      instance = null;
    },
  };
}
