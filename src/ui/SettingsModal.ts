import { isMobilePlatform } from '../engine/Platform';
import { leaderboardService } from '../firebase/LeaderboardService';
import {
  formatKeyLabel,
  GAME_KEYBIND_DEFS,
  isCompactLandscapeViewport,
  sanitizePlayerName,
  settingsStore,
  type GameId,
  type GraphicsQualityMode,
  type MobileControlStyle,
} from '../storage/SettingsStore';

function escapeAttr(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

const QUALITY_OPTIONS: ReadonlyArray<{ mode: GraphicsQualityMode; label: string }> = [
  { mode: 'auto', label: 'Auto' },
  { mode: 'low', label: 'Performance' },
  { mode: 'balanced', label: 'Balanced' },
  { mode: 'high', label: 'High' },
];

const CONTROL_STYLE_OPTIONS: ReadonlyArray<{ style: MobileControlStyle; label: string }> = [
  { style: 'joystick', label: 'Joystick' },
  { style: 'dpad', label: 'D-Pad' },
];

const GAME_TITLES: Record<GameId, string> = {
  runeslinger: 'Runeslinger',
  'aether-clock': 'Aether-Clock',
  'chrono-siege': 'Chrono-Siege',
};

export interface SettingsModalOptions {
  initialGameId?: GameId;
  allowTouchEditor?: boolean;
  onOpenTouchEditor?: () => void;
  onClose?: () => void;
}

/**
 * Unified Settings & Controls Modal:
 * - Toggle Enemy Detection Range visibility (all games)
 * - Customize per-game Keyboard Keybinds (desktop)
 * - Launch drag-and-drop Touch Layout Editor (mobile / in-game)
 */
export function openSettingsModal(opts: SettingsModalOptions = {}): () => void {
  let activeGame: GameId = opts.initialGameId ?? 'runeslinger';
  let listeningAction: string | null = null;

  const overlay = document.createElement('div');
  overlay.className = 'game-modal-overlay settings-overlay';
  document.body.appendChild(overlay);

  const onCaptureKey = (e: KeyboardEvent) => {
    if (!listeningAction) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') {
      listeningAction = null;
      render();
      return;
    }
    const key = e.key.toLowerCase();
    settingsStore.setKeybind(activeGame, listeningAction, key);
    listeningAction = null;
    render();
  };
  window.addEventListener('keydown', onCaptureKey, true);

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    listeningAction = null;
    window.removeEventListener('keydown', onCaptureKey, true);
    overlay.remove();
    opts.onClose?.();
  };

  const render = () => {
    const playerName = settingsStore.getPlayerName();
    const showRange = settingsStore.getShowEnemyRange();
    const showFps = settingsStore.getShowFpsCounter();
    const aimAssist = settingsStore.getAimAssist();
    const hapticsEnabled = settingsStore.getHapticsEnabled();
    const qualityMode = settingsStore.getGraphicsQuality();
    const controlStyle = settingsStore.getMobileControlStyle();
    const defs = GAME_KEYBIND_DEFS[activeGame];
    const isMobile = isMobilePlatform();

    overlay.innerHTML = `
      <div class="game-modal-card settings-card">
        <div class="settings-head">
          <h2 class="game-modal-title" style="margin:0;font-size:22px;">Settings &amp; Controls</h2>
          <button class="btn btn-glass btn-sm" id="st-close">✕ Close</button>
        </div>

        <div class="settings-section">
          <div class="toggle-title" style="margin-bottom:2px;">Player Game ID</div>
          <div class="toggle-sub" style="margin-bottom:9px;">Displayed on the global Realm Leaderboards</div>
          <div class="player-name-row">
            <input
              type="text"
              id="st-player-name"
              class="player-name-input"
              value="${escapeAttr(playerName)}"
              placeholder="Enter Game ID (2–20 chars)"
              maxlength="20"
              autocomplete="nickname"
              spellcheck="false"
            />
            <button type="button" class="btn btn-primary btn-sm" id="st-save-name">Save Name</button>
            <span id="st-name-status" class="name-save-status" aria-live="polite"></span>
          </div>
        </div>

        <div class="settings-section">
          <div class="toggle-row settings-chip-row">
            <div>
              <div class="toggle-title">Graphics Quality</div>
              <div class="toggle-sub">Adjust visual detail for smooth gameplay on your device</div>
            </div>
            <div class="settings-chips" role="radiogroup" aria-label="Graphics Quality">
              ${QUALITY_OPTIONS.map(
                (q) => `
                  <button
                    type="button"
                    class="filter-chip settings-chip ${qualityMode === q.mode ? 'active' : ''}"
                    data-st-quality="${q.mode}"
                    aria-pressed="${qualityMode === q.mode}"
                  >${q.label}</button>`
              ).join('')}
            </div>
          </div>
        </div>

        <div class="settings-section">
          <div class="toggle-row settings-chip-row">
            <div>
              <div class="toggle-title">Mobile Movement Controls</div>
              <div class="toggle-sub">Choose smooth virtual thumbstick or classic directional D-Pad</div>
            </div>
            <div class="settings-chips" role="radiogroup" aria-label="Mobile Movement Controls">
              ${CONTROL_STYLE_OPTIONS.map(
                (c) => `
                  <button
                    type="button"
                    class="filter-chip settings-chip ${controlStyle === c.style ? 'active' : ''}"
                    data-st-control-style="${c.style}"
                    aria-pressed="${controlStyle === c.style}"
                  >${c.label}</button>`
              ).join('')}
            </div>
          </div>
        </div>

        <div class="settings-section">
          <label class="toggle-row" for="st-range-toggle">
            <div>
              <div class="toggle-title">Show Enemy Detection Range</div>
              <div class="toggle-sub">Display aggro range circles &amp; guard sight cones around enemies</div>
            </div>
            <input type="checkbox" id="st-range-toggle" class="toggle-checkbox" ${showRange ? 'checked' : ''} />
          </label>
        </div>

        <div class="settings-section">
          <label class="toggle-row" for="st-aim-assist-toggle">
            <div>
              <div class="toggle-title">Mobile Aim Assist</div>
              <div class="toggle-sub">Auto-lock onto visible enemies and magnetize touch joystick aim</div>
            </div>
            <input type="checkbox" id="st-aim-assist-toggle" class="toggle-checkbox" ${aimAssist ? 'checked' : ''} />
          </label>
        </div>

        <div class="settings-section">
          <label class="toggle-row" for="st-haptics-toggle">
            <div>
              <div class="toggle-title">Haptic Feedback</div>
              <div class="toggle-sub">Subtle vibration on hits, critical strikes &amp; dashes</div>
            </div>
            <input type="checkbox" id="st-haptics-toggle" class="toggle-checkbox" ${hapticsEnabled ? 'checked' : ''} />
          </label>
        </div>

        <div class="settings-section">
          <label class="toggle-row" for="st-fps-toggle">
            <div>
              <div class="toggle-title">Show FPS Counter</div>
              <div class="toggle-sub">Display live frame rate in the bottom-right corner during play</div>
            </div>
            <input type="checkbox" id="st-fps-toggle" class="toggle-checkbox" ${showFps ? 'checked' : ''} />
          </label>
        </div>

        ${
          opts.allowTouchEditor
            ? `
            <div class="settings-section">
              <div class="toggle-row">
                <div>
                  <div class="toggle-title">${isCompactLandscapeViewport() ? 'HUD, Map &amp; Touch Layout' : 'HUD &amp; Map Layout'}</div>
                  <div class="toggle-sub">${isCompactLandscapeViewport() ? 'Drag, reposition &amp; resize the minimap and touch buttons anywhere on screen' : 'Drag, reposition &amp; resize the minimap anywhere on screen'}</div>
                </div>
                <button class="btn btn-primary btn-sm" id="st-open-touch-editor">Customize HUD</button>
              </div>
            </div>
            `
            : ''
        }

        ${
          !isMobile
            ? `
            <div class="settings-section">
              <div class="keybind-header-row">
                <div class="toggle-title">Keyboard Keybinds</div>
                <div class="keybind-tabs">
                  ${(['runeslinger', 'aether-clock', 'chrono-siege'] as GameId[])
                    .map(
                      (gid) => `
                      <button class="filter-chip ${activeGame === gid ? 'active' : ''}" data-st-game="${gid}">
                        ${GAME_TITLES[gid]}
                      </button>`
                    )
                    .join('')}
                </div>
              </div>

              <div class="keybind-list">
                ${defs
                  .map((d) => {
                    const bound = settingsStore.getKeybind(activeGame, d.action);
                    const isListening = listeningAction === d.action;
                    return `
                      <div class="keybind-row">
                        <span class="keybind-label">${d.label}</span>
                        <button class="keybind-btn ${isListening ? 'listening' : ''}" data-bind-action="${d.action}">
                          ${isListening ? 'Press any key...' : formatKeyLabel(bound)}
                        </button>
                      </div>
                    `;
                  })
                  .join('')}
              </div>

              <div class="keybind-footer">
                <span style="font-size:11px;color:#94a3b8;">Click any key badge to rebind (Esc cancels)</span>
                <button class="btn btn-glass btn-sm" id="st-reset-keys">Reset ${GAME_TITLES[activeGame]} Keys</button>
              </div>
            </div>
            `
            : ''
        }
      </div>
    `;

    overlay.querySelector('#st-close')?.addEventListener('click', close);

    const nameInput = overlay.querySelector<HTMLInputElement>('#st-player-name');
    const saveNameBtn = overlay.querySelector<HTMLButtonElement>('#st-save-name');
    const nameStatusEl = overlay.querySelector<HTMLElement>('#st-name-status');

    const savePlayerName = () => {
      if (!nameInput || !nameStatusEl) return;
      const clean = sanitizePlayerName(nameInput.value);
      if (clean.length < 2) {
        nameStatusEl.textContent = 'Min 2 chars';
        nameStatusEl.className = 'name-save-status error';
        return;
      }
      const saved = settingsStore.setPlayerName(clean);
      if (saved) {
        nameInput.value = saved;
        nameStatusEl.textContent = 'Saved!';
        nameStatusEl.className = 'name-save-status saved';
        void leaderboardService.syncPlayerNameToCloud(saved);
      }
    };

    nameInput?.addEventListener('focus', () => {
      if (listeningAction) {
        listeningAction = null;
        render();
      }
    });
    nameInput?.addEventListener('input', () => {
      if (nameStatusEl && nameStatusEl.textContent) {
        nameStatusEl.textContent = '';
        nameStatusEl.className = 'name-save-status';
      }
    });
    nameInput?.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        savePlayerName();
      }
    });
    saveNameBtn?.addEventListener('click', savePlayerName);

    overlay.querySelectorAll<HTMLButtonElement>('[data-st-quality]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.stQuality as GraphicsQualityMode | undefined;
        if (!mode) return;
        settingsStore.setGraphicsQuality(mode);
        render();
      });
    });

    overlay.querySelectorAll<HTMLButtonElement>('[data-st-control-style]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const style = btn.dataset.stControlStyle as MobileControlStyle | undefined;
        if (!style) return;
        settingsStore.setMobileControlStyle(style);
        render();
      });
    });

    overlay.querySelector<HTMLInputElement>('#st-range-toggle')?.addEventListener('change', (e) => {
      settingsStore.setShowEnemyRange((e.target as HTMLInputElement).checked);
    });

    overlay.querySelector<HTMLInputElement>('#st-aim-assist-toggle')?.addEventListener('change', (e) => {
      settingsStore.setAimAssist((e.target as HTMLInputElement).checked);
    });

    overlay.querySelector<HTMLInputElement>('#st-haptics-toggle')?.addEventListener('change', (e) => {
      settingsStore.setHapticsEnabled((e.target as HTMLInputElement).checked);
    });

    overlay.querySelector<HTMLInputElement>('#st-fps-toggle')?.addEventListener('change', (e) => {
      settingsStore.setShowFpsCounter((e.target as HTMLInputElement).checked);
    });

    overlay.querySelector('#st-open-touch-editor')?.addEventListener('click', () => {
      close();
      opts.onOpenTouchEditor?.();
    });

    overlay.querySelectorAll<HTMLButtonElement>('[data-st-game]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeGame = btn.dataset.stGame as GameId;
        listeningAction = null;
        render();
      });
    });

    overlay.querySelectorAll<HTMLButtonElement>('[data-bind-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        listeningAction = btn.dataset.bindAction ?? null;
        render();
      });
    });

    overlay.querySelector('#st-reset-keys')?.addEventListener('click', () => {
      settingsStore.resetKeybinds(activeGame);
      listeningAction = null;
      render();
    });
  };

  render();
  return close;
}
