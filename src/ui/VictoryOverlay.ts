/**
 * Dramatic Two-Phase Victory Sequence for Aether Arcade:
 * Phase 1 (~2.4s): Slow-motion live battlefield + crisp pixel-art CONQUERED crest banner
 *   while submitting completion time to Cloud Firestore in parallel (4s timeout guard).
 * Phase 2: Sculpted Victory Modal showing Total Time, New Personal Best, Global Rank,
 *   and a true FLIP (First -> Last -> Invert -> Play) animated moving-up leaderboard!
 *   (Read-only Player Game ID badge — never prompts for name entry on game end.)
 */

import type { GameLoop } from '../engine/GameLoop';
import {
  formatDurationMs,
  leaderboardService,
  type LeaderboardEntry,
  type VictoryRankResult,
} from '../firebase/LeaderboardService';
import { settingsStore, type GameId } from '../storage/SettingsStore';

export interface VictoryOverlayOptions {
  gameId: GameId;
  realmTitle: string;
  accentColor: string;
  elapsedMs: number;
  subtitle?: string;
  loop: GameLoop;
  setTouchVisible: (v: boolean) => void;
  onPlayAgain: () => void;
  onExitToMenu: () => void;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatRankBadge(rank: number): string {
  if (rank === 1) return '🥇';
  if (rank === 2) return '🥈';
  if (rank === 3) return '🥉';
  return `#${rank}`;
}

function buildFallbackResult(gameId: GameId, elapsedMs: number): VictoryRankResult {
  const playerName = settingsStore.getPlayerName() || 'Wanderer';
  const clamped = Math.max(3000, Math.round(elapsedMs));
  const row: LeaderboardEntry = {
    uid: 'local_fallback',
    playerName,
    gameId,
    bestTimeMs: clamped,
    runsCompleted: 1,
    updatedAtMs: Date.now(),
    rank: 1,
    isCurrentUser: true,
  };
  return {
    gameId,
    uid: row.uid,
    playerName,
    elapsedMs: clamped,
    bestTimeMs: clamped,
    isNewBest: true,
    previousRank: null,
    newRank: 1,
    totalPlayers: 1,
    ranksGained: 0,
    surpassedNames: [],
    beforeSlice: [row],
    afterSlice: [row],
    source: 'local',
  };
}

function renderSliceRows(entries: LeaderboardEntry[], currentUid: string): string {
  return entries
    .map((row) => {
      const isMe = row.isCurrentUser || row.uid === currentUid;
      return `
        <div class="victory-lb-row ${isMe ? 'is-you' : ''}" data-lb-uid="${escapeHtml(row.uid)}">
          <span class="victory-lb-rank">${formatRankBadge(row.rank)}</span>
          <span class="victory-lb-name">
            ${escapeHtml(row.playerName)}
            ${isMe ? '<span class="lb-you-pill">YOU</span>' : ''}
          </span>
          <span class="victory-lb-time">${formatDurationMs(row.bestTimeMs)}</span>
        </div>
      `;
    })
    .join('');
}

export function runVictorySequence(opts: VictoryOverlayOptions): () => void {
  let disposed = false;
  const timers: number[] = [];
  const rafIds: number[] = [];

  let bannerEl: HTMLElement | null = null;
  let modalEl: HTMLElement | null = null;

  const scheduleTimer = (fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      if (!disposed) fn();
    }, ms);
    timers.push(id);
  };

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    for (const t of timers) window.clearTimeout(t);
    timers.length = 0;
    for (const r of rafIds) cancelAnimationFrame(r);
    rafIds.length = 0;
    bannerEl?.remove();
    bannerEl = null;
    modalEl?.remove();
    modalEl = null;
  };

  // Phase 1: Slow-motion live battlefield + non-blocking pixel-art CONQUERED crest banner
  opts.setTouchVisible(false);
  opts.loop.triggerSlowMo(2.4, 0.2);

  bannerEl = document.createElement('div');
  bannerEl.className = 'victory-banner-layer';
  bannerEl.style.setProperty('--victory-accent', opts.accentColor);
  bannerEl.innerHTML = `
    <div class="victory-banner-inner">
      <img
        src="./assets/victory-conquered.png"
        class="victory-conquered-img"
        alt="Realm Conquered"
      />
      <div class="victory-banner-realm">${escapeHtml(opts.realmTitle)}</div>
    </div>
  `;
  document.body.appendChild(bannerEl);

  // Submit completion concurrently with a 4s race fallback so slow networks never stall Phase 2
  const submitPromise: Promise<VictoryRankResult> = Promise.race([
    leaderboardService.submitStageCompletion(opts.gameId, opts.elapsedMs),
    new Promise<VictoryRankResult>((resolve) => {
      scheduleTimer(() => resolve(buildFallbackResult(opts.gameId, opts.elapsedMs)), 4000);
    }),
  ]).catch(() => buildFallbackResult(opts.gameId, opts.elapsedMs));

  const slowMoWaitPromise = new Promise<void>((resolve) => {
    scheduleTimer(resolve, 2400);
  });

  void Promise.all([slowMoWaitPromise, submitPromise]).then(([, result]) => {
    if (disposed) return;

    // Phase 2: Pause game loop, fade out crest banner, mount sculpted Victory & FLIP Rank-Up Modal
    opts.loop.setPaused(true);

    if (bannerEl) {
      bannerEl.classList.add('fade-out');
      const oldBanner = bannerEl;
      scheduleTimer(() => oldBanner.remove(), 340);
      bannerEl = null;
    }

    const canAnimateClimb = result.ranksGained > 0 && result.beforeSlice.length > 0;
    const initialRows = canAnimateClimb ? result.beforeSlice : result.afterSlice;

    modalEl = document.createElement('div');
    modalEl.className = 'game-modal-overlay victory-modal-overlay';
    modalEl.style.setProperty('--victory-accent', opts.accentColor);
    modalEl.innerHTML = `
      <div class="game-modal-card victory-modal-card" style="border-color:${opts.accentColor};">
        <div class="victory-header-top">
          <div class="victory-realm-pill" style="border-color:${opts.accentColor};color:${opts.accentColor};">
            ✦ ${escapeHtml(opts.realmTitle)}
          </div>
          <div class="victory-player-pill" title="Player Game ID">
            ${escapeHtml(result.playerName)}
          </div>
        </div>

        <h2 class="game-modal-title" style="color:${opts.accentColor};margin-bottom:4px;">Realm Conquered</h2>
        ${opts.subtitle ? `<p class="game-modal-sub victory-sub">${escapeHtml(opts.subtitle)}</p>` : ''}

        <div class="victory-stats-row">
          <div class="victory-stat-box">
            <div class="victory-stat-label">Total Time Taken</div>
            <div class="victory-stat-value">${formatDurationMs(opts.elapsedMs)}</div>
            ${
              result.isNewBest
                ? '<div class="victory-badge-best">★ NEW PERSONAL BEST</div>'
                : `<div class="victory-stat-sub">Best: ${formatDurationMs(result.bestTimeMs)}</div>`
            }
          </div>

          <div class="victory-stat-box">
            <div class="victory-stat-label">Leaderboard Position</div>
            <div class="victory-stat-value">#${result.newRank} <span class="victory-stat-of">of ${result.totalPlayers}</span></div>
            ${
              result.ranksGained > 0
                ? `<div class="victory-badge-climb">▲ Climbed +${result.ranksGained} Rank${result.ranksGained > 1 ? 's' : ''}!</div>`
                : `<div class="victory-stat-sub">${result.source === 'cloud' ? 'Global Ranking' : 'Local Record'}</div>`
            }
          </div>
        </div>

        <div class="victory-lb-panel">
          <div class="victory-lb-head">
            <span>Realm Standings</span>
            ${
              result.surpassedNames.length > 0
                ? `<span class="victory-surpassed-pill" id="v-surpassed" style="opacity:0;">Surpassed: ${escapeHtml(
                    result.surpassedNames.slice(0, 3).join(', ') +
                      (result.surpassedNames.length > 3 ? ` +${result.surpassedNames.length - 3}` : '')
                  )}</span>`
                : ''
            }
          </div>
          <div class="victory-lb-list" id="v-lb-list">
            ${renderSliceRows(initialRows, result.uid)}
          </div>
        </div>

        <div class="modal-btn-row victory-actions">
          <button type="button" class="btn btn-primary" id="v-play-again">▶ Play Again</button>
          <a class="btn btn-glass" id="v-full-lb" href="./index.html?view=leaderboard&game=${opts.gameId}" style="text-decoration:none;">🏆 Full Leaderboard</a>
          <button type="button" class="btn btn-glass" id="v-exit-menu">← Back to Menu</button>
        </div>
      </div>
    `;
    document.body.appendChild(modalEl);

    modalEl.querySelector('#v-play-again')?.addEventListener('click', () => {
      cleanup();
      opts.onPlayAgain();
    });

    modalEl.querySelector('#v-exit-menu')?.addEventListener('click', () => {
      cleanup();
      opts.onExitToMenu();
    });

    // Execute True FLIP (First -> Last -> Invert -> Play) when the player climbed ranks!
    if (canAnimateClimb) {
      const listEl = modalEl.querySelector<HTMLElement>('#v-lb-list');
      const surpassedEl = modalEl.querySelector<HTMLElement>('#v-surpassed');

      scheduleTimer(() => {
        if (disposed || !listEl) return;

        // FIRST: Measure starting vertical positions of every visible row
        const firstRects = new Map<string, number>();
        let sampleRowHeight = 36;
        listEl.querySelectorAll<HTMLElement>('[data-lb-uid]').forEach((el) => {
          const rect = el.getBoundingClientRect();
          if (rect.height > 0) sampleRowHeight = rect.height + 5;
          const uid = el.dataset.lbUid;
          if (uid) firstRects.set(uid, rect.top);
        });

        // LAST: Swap DOM rows to post-climb afterSlice
        listEl.innerHTML = renderSliceRows(result.afterSlice, result.uid);

        const nextRows = Array.from(listEl.querySelectorAll<HTMLElement>('[data-lb-uid]'));
        const deltas: Array<{ el: HTMLElement; dy: number; isMe: boolean }> = [];

        // INVERT: Compute deltaY for each row and apply instantaneous inverse transform
        for (const el of nextRows) {
          const uid = el.dataset.lbUid ?? '';
          const lastTop = el.getBoundingClientRect().top;
          const prevTop = firstRects.get(uid);
          const isMe = uid === result.uid;
          const dy = prevTop !== undefined ? prevTop - lastTop : sampleRowHeight;

          el.style.transition = 'none';
          el.style.transform = isMe
            ? `translate3d(0, ${dy}px, 0) scale(1.04)`
            : `translate3d(0, ${dy}px, 0)`;
          if (isMe) {
            el.classList.add('climbing');
          }
          deltas.push({ el, dy, isMe });
        }

        // Force layout reflow so browser commits inverted start positions
        void listEl.offsetHeight;

        // PLAY: Smoothly animate every row to its final resting slot
        const rafId = requestAnimationFrame(() => {
          if (disposed) return;
          for (const { el, isMe } of deltas) {
            el.style.transition =
              'transform 900ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 500ms ease';
            el.style.transform = isMe
              ? 'translate3d(0, 0, 0) scale(1.03)'
              : 'translate3d(0, 0, 0)';
          }

          if (surpassedEl) {
            surpassedEl.style.transition = 'opacity 420ms ease';
            surpassedEl.style.opacity = '1';
          }

          // Settle elevated player row smoothly back to scale(1)
          scheduleTimer(() => {
            for (const { el, isMe } of deltas) {
              if (isMe) {
                el.style.transition = 'transform 260ms ease, box-shadow 360ms ease';
                el.style.transform = 'translate3d(0, 0, 0) scale(1)';
                el.classList.remove('climbing');
              }
            }
          }, 920);
        });
        rafIds.push(rafId);
      }, 500);
    }
  });

  return cleanup;
}
