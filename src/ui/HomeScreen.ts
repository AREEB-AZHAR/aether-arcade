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
            <div class="brand-sub">Unified Cross-Platform Engine</div>
          </div>
        </div>
        <div class="topbar-actions">
          <div class="platform-pill">
            <span class="pulse-dot"></span>
            <span>Web &bull; Windows &bull; Android</span>
          </div>
          <button class="btn btn-glass btn-sm" id="home-menu-top-btn">Library</button>
          <button class="btn btn-glass icon-btn" id="home-audio-btn" title="Toggle Sound">
            ${muted ? '🔇' : '🔊'}
          </button>
        </div>
      </header>

      <main class="home-hero">
        <div class="hero-kicker">
          <span>✦</span>
          <span>AetherEngine v1.0 &bull; ${cb.games.length} Playable Worlds${totalWins > 0 ? ` &bull; ${totalWins} Victories` : ''}</span>
        </div>

        <h1 class="hero-heading">One Platform.<br/>Every Realm.</h1>

        <p class="hero-lead">
          Play handcrafted action-RPGs and time-loop adventures powered by a single reusable game engine—engineered for crisp 60 FPS gameplay across <strong>Web browsers</strong>, <strong>Windows desktops</strong>, and <strong>Android touchscreens</strong>.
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

        <section class="hero-pillars" aria-label="Platform Capabilities">
          <div class="pillar-card">
            <div class="pillar-icon">⚙️</div>
            <div class="pillar-title">Shared AetherEngine Core</div>
            <div class="pillar-desc">Fixed 60Hz physics, hit-stop freeze frames, aim-lead camera scaling, pooled FX &amp; procedural audio shared across every game.</div>
          </div>
          <div class="pillar-card">
            <div class="pillar-icon">📱</div>
            <div class="pillar-title">Web, Windows &amp; Android</div>
            <div class="pillar-desc">Unified keyboard, mouse, gamepad, and auto-activating twin-stick touch controls built from one TypeScript codebase.</div>
          </div>
          <div class="pillar-card">
            <div class="pillar-icon">🎨</div>
            <div class="pillar-title">Custom Procedural Art</div>
            <div class="pillar-desc">Bespoke parallax worlds, animated cloaked heroes, elemental telegraph rings, and zero-bloat vector rendering.</div>
          </div>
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
}
