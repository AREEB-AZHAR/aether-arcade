/**
 * First-Launch Player Game ID Modal (Startup Only).
 * Lets players pick or randomize their 2–20 character Game ID for Realm Leaderboards
 * without ever prompting for names on victory/defeat screens.
 */

import { leaderboardService } from '../firebase/LeaderboardService';
import { sanitizePlayerName, settingsStore } from '../storage/SettingsStore';

const HEROIC_PRESETS = [
  'AetherVanguard',
  'ChronoDragoon',
  'RiftArcanist',
  'BastionWarden',
  'StarlightSage',
  'ClockworkAce',
  'DawnSlinger',
  'IronSentinel',
  'VoidStrider',
  'Runeblade',
  'GildedRanger',
  'Skyforged',
];

function pickRandomGameId(): string {
  const base = HEROIC_PRESETS[Math.floor(Math.random() * HEROIC_PRESETS.length)];
  const num = 10 + Math.floor(Math.random() * 89);
  return `${base}${num}`.slice(0, 20);
}

export function openPlayerNameModal(onSaved: (name: string) => void): () => void {
  const overlay = document.createElement('div');
  overlay.className = 'game-modal-overlay player-name-overlay';
  overlay.innerHTML = `
    <div class="game-modal-card player-name-card">
      <div class="hero-kicker" style="margin-bottom:12px;">
        <span>✦</span>
        <span>Welcome to Aether Arcade</span>
      </div>
      <h2 class="game-modal-title" style="margin-bottom:6px;">Choose Your Game ID</h2>
      <p class="game-modal-sub" style="margin-bottom:16px;">
        Your Game ID appears on the Realm Leaderboards when you conquer a realm. You can change it anytime in Settings.
      </p>

      <div class="player-name-input-group">
        <input
          type="text"
          id="pn-input"
          class="player-name-input"
          placeholder="Enter Game ID (2–20 chars)"
          maxlength="20"
          autocomplete="nickname"
          spellcheck="false"
        />
        <button type="button" class="btn btn-glass btn-sm" id="pn-random">🎲 Random</button>
      </div>

      <div id="pn-error" class="player-name-error" aria-live="polite"></div>

      <div class="modal-btn-row" style="margin-top:14px;">
        <button type="button" class="btn btn-primary btn-lg" id="pn-save">Save &amp; Continue</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);

  const input = overlay.querySelector<HTMLInputElement>('#pn-input')!;
  const errorEl = overlay.querySelector<HTMLElement>('#pn-error')!;
  const randomBtn = overlay.querySelector<HTMLButtonElement>('#pn-random')!;
  const saveBtn = overlay.querySelector<HTMLButtonElement>('#pn-save')!;

  const existing = settingsStore.getPlayerName();
  if (existing) input.value = existing;

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    overlay.remove();
  };

  const commit = () => {
    const clean = sanitizePlayerName(input.value);
    if (clean.length < 2) {
      errorEl.textContent = 'Please enter at least 2 characters (or tap Random).';
      input.focus();
      return;
    }
    const saved = settingsStore.setPlayerName(clean);
    if (!saved) {
      errorEl.textContent = 'Please enter a valid Game ID (2–20 characters).';
      return;
    }
    void leaderboardService.syncPlayerNameToCloud(saved);
    close();
    onSaved(saved);
  };

  randomBtn.addEventListener('click', () => {
    input.value = pickRandomGameId();
    errorEl.textContent = '';
    input.focus();
  });

  saveBtn.addEventListener('click', commit);

  input.addEventListener('input', () => {
    if (errorEl.textContent) errorEl.textContent = '';
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
    }
  });

  window.setTimeout(() => input.focus(), 40);
  return close;
}
