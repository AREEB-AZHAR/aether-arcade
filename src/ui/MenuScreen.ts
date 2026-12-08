import { audio } from '../engine/AudioSynth';
import type { GameRegistryEntry } from '../engine/types';
import { saveStore } from '../storage/SaveStore';
import { mountCardArtwork } from './CardArtwork';

export interface MenuScreenCallbacks {
  games: GameRegistryEntry[];
  onBackHome: () => void;
  onPlayGame: (gameId: string) => void;
  onToggleAudio: () => void;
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
    const muted = audio.isMuted();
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
              <div class="brand-sub">Game Library</div>
            </div>
          </div>

          <div class="topbar-actions">
            <div class="platform-pill">
              <span class="pulse-dot"></span>
              <span>Flexible Fixed-Card Grid</span>
            </div>
            <button class="btn btn-glass btn-sm" id="menu-back-home">← Home</button>
            <button class="btn btn-glass icon-btn" id="menu-audio-btn" title="Toggle Sound">
              ${muted ? '🔇' : '🔊'}
            </button>
          </div>
        </header>

        <main class="menu-content">
          <div class="menu-header">
            <div>
              <h1 class="menu-title">Select Your Realm</h1>
              <p class="menu-sub">Fixed-dimension game containers with automatic multi-column coverage across mobile, tablet, laptop &amp; ultrawide screens.</p>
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
                        <button class="btn btn-accent btn-play" data-play-id="${m.id}">
                          <span>▶</span>
                          <span>Play Now</span>
                        </button>
                      </div>
                    </div>
                  </article>
                `;
              })
              .join('')}

            ${
              activeGenre === 'ALL'
                ? `
                  <article class="game-card game-card-upcoming" aria-label="Modular Engine Slot">
                    <div style="font-size:32px;margin-bottom:10px;opacity:0.85;">✦</div>
                    <h2 class="card-title" style="font-size:17px;">Drop-In Engine Slot</h2>
                    <p class="card-desc" style="margin-top:8px;">
                      Built on <strong>AetherEngine</strong>. Register any new title in <code>src/games/registry.ts</code> and it automatically joins this responsive grid on Web, Windows &amp; Android.
                    </p>
                    <div class="card-tags" style="justify-content:center;margin-top:8px;">
                      <span class="mini-tag">IGameModule</span>
                      <span class="mini-tag">60Hz Physics</span>
                      <span class="mini-tag">Auto Touch HUD</span>
                    </div>
                  </article>
                `
                : ''
            }
          </section>
        </main>
      </div>
    `;

    // Mount live procedural canvas artwork inside every card
    root.querySelectorAll<HTMLCanvasElement>('.card-art-canvas').forEach((canvas) => {
      const id = canvas.dataset.previewId;
      if (id) previewCleanups.push(mountCardArtwork(canvas, id));
    });

    // Wire actions
    root.querySelector('#menu-brand-home')?.addEventListener('click', () => {
      audio.playUiClick();
      cb.onBackHome();
    });
    root.querySelector('#menu-back-home')?.addEventListener('click', () => {
      audio.playUiClick();
      cb.onBackHome();
    });

    const audioBtn = root.querySelector('#menu-audio-btn');
    audioBtn?.addEventListener('click', () => {
      cb.onToggleAudio();
      if (audioBtn) audioBtn.textContent = audio.isMuted() ? '🔇' : '🔊';
    });

    root.querySelectorAll<HTMLButtonElement>('.filter-chip').forEach((btn) => {
      btn.addEventListener('mouseenter', () => audio.playUiHover());
      btn.addEventListener('click', () => {
        audio.playUiClick();
        activeGenre = btn.dataset.genre ?? 'ALL';
        render();
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-play-id]').forEach((btn) => {
      btn.addEventListener('mouseenter', () => audio.playUiHover());
      btn.addEventListener('click', () => {
        const id = btn.dataset.playId;
        if (!id) return;
        audio.playLaunch();
        cb.onPlayGame(id);
      });
    });
  };

  render();
  return cleanupPreviews;
}
