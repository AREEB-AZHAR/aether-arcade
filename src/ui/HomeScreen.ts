import { settingsStore } from '../storage/SettingsStore';
import { APP_VERSION } from '../version';

export interface HomeScreenCallbacks {
  onOpenMenu: () => void;
  onOpenLeaderboard: () => void;
  onOpenSettings: () => void;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderHomeScreen(root: HTMLElement, cb: HomeScreenCallbacks): void {
  const playerName = settingsStore.getPlayerName();

  root.innerHTML = `
    <div class="screen-layer home-minimal-layer">
      <header class="hub-topbar home-minimal-topbar">
        <div class="brand-lockup" id="home-brand">
          <div class="brand-emblem">
            <img src="./icon.svg" alt="Aether Arcade" width="24" height="24" />
          </div>
          <div>
            <div class="brand-title">AETHER ARCADE</div>
            <div class="brand-sub">Chronicles of the Shattered Realms</div>
          </div>
        </div>
        ${
          playerName
            ? `<div class="player-id-pill" title="Current Game ID">
                 <span class="pulse-dot"></span>
                 <span>${escapeHtml(playerName)}</span>
               </div>`
            : ''
        }
      </header>

      <main class="home-hero home-hero-minimal">
        <div class="hero-kicker">
          <span>✦</span>
          <span>Aether Arcade</span>
        </div>

        <h1 class="hero-heading">Three Realms.<br/>One Legend.</h1>

        <div class="home-menu-stack" role="navigation" aria-label="Main Menu">
          <button type="button" class="btn btn-primary btn-lg home-menu-btn" id="home-play-btn">
            <span>▶</span>
            <span>Play</span>
          </button>
          <button type="button" class="btn btn-glass btn-lg home-menu-btn" id="home-leaderboard-btn">
            <span>🏆</span>
            <span>Leaderboard</span>
          </button>
          <button type="button" class="btn btn-glass btn-lg home-menu-btn" id="home-settings-btn">
            <span>⚙</span>
            <span>Settings</span>
          </button>
        </div>
      </main>

      <div class="app-version-badge" aria-label="App Version">${APP_VERSION}</div>
    </div>
  `;

  root.querySelector('#home-play-btn')?.addEventListener('click', () => cb.onOpenMenu());
  root.querySelector('#home-leaderboard-btn')?.addEventListener('click', () => cb.onOpenLeaderboard());
  root.querySelector('#home-settings-btn')?.addEventListener('click', () => cb.onOpenSettings());
}
