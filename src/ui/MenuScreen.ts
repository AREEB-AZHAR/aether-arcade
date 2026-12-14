import type { GameRegistryEntry } from '../engine/types';
import { saveStore } from '../storage/SaveStore';
import { APP_VERSION } from '../version';
import { mountCardArtwork } from './CardArtwork';

export interface MenuScreenCallbacks {
  games: GameRegistryEntry[];
  onBackHome: () => void;
  onOpenLeaderboard: () => void;
  onOpenSettings: () => void;
  onLaunchGame: (entry: GameRegistryEntry) => void;
}

export function renderMenuScreen(root: HTMLElement, cb: MenuScreenCallbacks): () => void {
  let activeGenre = 'ALL';
  let previewCleanups: Array<() => void> = [];

  const cleanupPreviews = () => {
    for (const fn of previewCleanups) fn();
    previewCleanups = [];
  };

  const genres = ['ALL', ...Array.from(new Set(cb.games.map((g) => g.meta.genre)))];

  const render = () => {
    cleanupPreviews();
    const filtered =
      activeGenre === 'ALL' ? cb.games : cb.games.filter((g) => g.meta.genre === activeGenre);

    root.innerHTML = `
      <div class="screen-layer">
        <header class="hub-topbar">
          <div class="brand-lockup" id="menu-brand-home">
            <div class="brand-emblem">
              <img src="./icon.svg" alt="Aether Arcade" width="24" height="24" />
            </div>
            <div>
              <div class="brand-title">AETHER ARCADE</div>
              <div class="brand-sub">Realm Selection</div>
            </div>
          </div>

          <div class="topbar-actions">
            <button class="btn btn-glass btn-sm" id="menu-leaderboard-btn">🏆 Leaderboard</button>
            <button class="btn btn-glass btn-sm" id="menu-settings-btn">⚙ Settings</button>
            <button class="btn btn-glass btn-sm" id="menu-back-home">← Home</button>
          </div>
        </header>

        <main class="menu-content">
          <div class="menu-header">
            <div>
              <h1 class="menu-title">Select Your Realm</h1>
              <p class="menu-sub">Choose an adventure to begin your run.</p>
            </div>
            <div class="filter-bar" role="tablist" aria-label="Filter by genre">
              ${genres
                .map(
                  (genre) => `
                  <button class="filter-chip ${activeGenre === genre ? 'active' : ''}" data-genre="${genre}">
                    ${genre === 'ALL' ? 'All Realms' : genre}
                  </button>`
                )
                .join('')}
            </div>
          </div>

          <section class="games-grid" id="games-grid" aria-label="Playable Games">
            ${filtered
              .map((entry) => {
                const m = entry.meta;
                const rec = saveStore.getRecord(m.id);
                const recordBadge = rec.wins > 0
                  ? `★ ${rec.wins} Win${rec.wins > 1 ? 's' : ''}`
                  : rec.plays > 0
                  ? `${rec.plays} Run${rec.plays > 1 ? 's' : ''}`
                  : 'NEW';
                return `
                  <article class="game-card" style="--card-accent: ${m.accentColor}; --btn-accent: ${m.accentColor};">
                    <div class="card-art-wrap">
                      <canvas class="card-art-canvas" data-preview-id="${m.id}"></canvas>
                      <span class="card-genre-pill">${m.genre}</span>
                      <span class="card-record-pill">${recordBadge}</span>
                    </div>
                    <div class="card-body">
                      <h2 class="card-title">${m.title}</h2>
                      <div class="card-hero-tag">${m.heroName} &bull; ${m.heroRole}</div>
                      <p class="card-desc">${m.description}</p>
                      <div class="card-tags">
                        ${m.highlights.map((h) => `<span class="mini-tag">${h}</span>`).join('')}
                      </div>
                      <div class="card-footer">
                        <a class="btn btn-accent btn-play" href="${m.pageUrl}" data-play-id="${m.id}" style="text-decoration:none;">
                          <span>▶</span>
                          <span>Play Now</span>
                        </a>
                      </div>
                    </div>
                  </article>
                `;
              })
              .join('')}
          </section>
        </main>
        <div class="app-version-badge" aria-label="App Version">${APP_VERSION}</div>
      </div>
    `;

    root.querySelectorAll<HTMLCanvasElement>('.card-art-canvas').forEach((canvas) => {
      const id = canvas.dataset.previewId;
      if (id) previewCleanups.push(mountCardArtwork(canvas, id));
    });

    root.querySelector('#menu-brand-home')?.addEventListener('click', () => cb.onBackHome());
    root.querySelector('#menu-back-home')?.addEventListener('click', () => cb.onBackHome());
    root.querySelector('#menu-leaderboard-btn')?.addEventListener('click', () => cb.onOpenLeaderboard());
    root.querySelector('#menu-settings-btn')?.addEventListener('click', () => cb.onOpenSettings());

    root.querySelectorAll<HTMLButtonElement>('.filter-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeGenre = btn.dataset.genre ?? 'ALL';
        render();
      });
    });

    root.querySelectorAll<HTMLAnchorElement>('[data-play-id]').forEach((link) => {
      link.addEventListener('click', (e) => {
        e.preventDefault();
        const entry = cb.games.find((g) => g.meta.id === link.dataset.playId);
        if (entry) cb.onLaunchGame(entry);
      });
    });
  };

  render();
  return cleanupPreviews;
}
