import { audio } from '../engine/AudioSynth';
import type { GameRegistryEntry } from '../engine/types';
import { saveStore } from '../storage/SaveStore';

export interface HomeScreenCallbacks {
  games: GameRegistryEntry[];
  onOpenMenu: () => void;
  onQuickPlay: (gameId: string) => void;
  onToggleAudio: () => void;
}

export function renderHomeScreen(root: HTMLElement, cb: HomeScreenCallbacks): void {
  const lastId = saveStore.getLastGameId();
  const featured = cb.games.find((g) => g.meta.id === lastId) ?? cb.games[0];
  const totalWins = saveStore.getTotalWins();
  const muted = audio.isMuted();

  root.innerHTML = `
    <div class="screen-layer">
      <header class="hub-topbar">
        <div class="brand-lockup" id="home-brand">
          <div class="brand-emblem">
            <img src="./icon.svg" alt="Aether Arcade" width="24" height="24" />
          </div>
          <div>
            <div class="brand-title">AETHER ARCADE</div>
            <div class="brand-sub">Chronicles of the Shattered Realms</div>
          </div>
        </div>
        <div class="topbar-actions">
          <button class="btn btn-glass btn-sm" id="home-menu-top-btn">Games</button>
          <button class="btn btn-glass icon-btn" id="home-audio-btn" title="Toggle Sound">
            ${muted ? '🔇' : '🔊'}
          </button>
        </div>
      </header>

      <main class="home-hero">
        <div class="hero-kicker">
          <span>✦</span>
          <span>${cb.games.length} Playable Realms${totalWins > 0 ? ` &bull; ${totalWins} Victories` : ''}</span>
        </div>

        <h1 class="hero-heading">Three Realms.<br/>One Legend.</h1>

        <p class="hero-lead">
          Forge arcane spells across drifting sky-islands, race a collapsing clockwork cathedral, and reclaim a besieged valley with a single enchanted tether-bolt.
        </p>

        <div class="hero-cta-row">
          <button class="btn btn-primary btn-lg" id="home-enter-library">
            <span>⚔️</span>
            <span>Enter Game Menu</span>
          </button>
          ${
            featured
              ? `<button class="btn btn-glass btn-lg" id="home-quick-play">
                   <span>▶</span>
                   <span>${lastId ? 'Continue:' : 'Quick Play:'} ${featured.meta.title}</span>
                 </button>`
              : ''
          }
        </div>

        <section class="hero-pillars" aria-label="Featured Realms">
          ${cb.games
            .map(
              (g) => `
              <button class="pillar-card" data-home-play="${g.meta.id}" style="cursor:pointer;font-family:inherit;border-color:color-mix(in srgb, ${g.meta.accentColor} 35%, rgba(148,163,184,0.2));">
                <div class="pillar-title" style="color:${g.meta.accentColor};">${g.meta.title}</div>
                <div style="font-size:11px;font-weight:700;color:#fde68a;margin-bottom:6px;">${g.meta.heroName} &bull; ${g.meta.heroRole}</div>
                <div class="pillar-desc">${g.meta.subtitle}</div>
              </button>`
            )
            .join('')}
        </section>
      </main>
    </div>
  `;

  const bindHover = (el: Element | null) => {
    el?.addEventListener('mouseenter', () => audio.playUiHover());
  };

  const enterBtn = root.querySelector('#home-enter-library');
  const topMenuBtn = root.querySelector('#home-menu-top-btn');
  const quickBtn = root.querySelector('#home-quick-play');
  const audioBtn = root.querySelector('#home-audio-btn');

  [enterBtn, topMenuBtn, quickBtn, audioBtn].forEach(bindHover);

  enterBtn?.addEventListener('click', () => {
    audio.playUiClick();
    cb.onOpenMenu();
  });
  topMenuBtn?.addEventListener('click', () => {
    audio.playUiClick();
    cb.onOpenMenu();
  });
  quickBtn?.addEventListener('click', () => {
    if (!featured) return;
    audio.playLaunch();
    cb.onQuickPlay(featured.meta.id);
  });
  audioBtn?.addEventListener('click', () => {
    cb.onToggleAudio();
    if (audioBtn) audioBtn.textContent = audio.isMuted() ? '🔇' : '🔊';
  });

  root.querySelectorAll<HTMLButtonElement>('[data-home-play]').forEach((card) => {
    card.addEventListener('mouseenter', () => audio.playUiHover());
    card.addEventListener('click', () => {
      const id = card.dataset.homePlay;
      if (!id) return;
      audio.playLaunch();
      cb.onQuickPlay(id);
    });
  });
}
