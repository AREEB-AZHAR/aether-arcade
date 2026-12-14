/**
 * Global Realm Leaderboard Screen (`🏆 Leaderboard` tab).
 * Displays per-game Top 50 speedrun standings, current player's global rank & best time,
 * quick Edit Name trigger, live Refresh, and clean loading/empty/offline states.
 */

import {
  formatDurationMs,
  leaderboardService,
  type LeaderboardSnapshot,
} from '../firebase/LeaderboardService';
import { settingsStore, type GameId } from '../storage/SettingsStore';
import { APP_VERSION } from '../version';

export interface LeaderboardScreenCallbacks {
  initialGameId?: GameId;
  onBackHome: () => void;
  onOpenMenu: () => void;
  onOpenSettings: () => void;
}

const REALM_TABS: ReadonlyArray<{ id: GameId; title: string; shortTitle: string; accent: string }> = [
  { id: 'runeslinger', title: 'Runeslinger: Shattered Isles', shortTitle: 'Runeslinger', accent: '#38bdf8' },
  { id: 'aether-clock', title: 'Aether-Clock Citadel', shortTitle: 'Aether-Clock Citadel', accent: '#f59e0b' },
  { id: 'chrono-siege', title: 'Chrono-Siege: The Last Bastion', shortTitle: 'Chrono-Siege', accent: '#34d399' },
];

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function rankCell(rank: number): string {
  if (rank === 1) return '<span class="lb-medal">🥇</span>';
  if (rank === 2) return '<span class="lb-medal">🥈</span>';
  if (rank === 3) return '<span class="lb-medal">🥉</span>';
  return `<span class="lb-rank-num">#${rank}</span>`;
}

export function renderLeaderboardScreen(
  root: HTMLElement,
  cb: LeaderboardScreenCallbacks
): () => void {
  let activeGame: GameId = cb.initialGameId ?? 'runeslinger';
  let snapshot: LeaderboardSnapshot | null = null;
  let loading = true;
  let disposed = false;
  let fetchSeq = 0;

  const loadTab = async (gameId: GameId) => {
    const seq = ++fetchSeq;
    activeGame = gameId;
    loading = true;
    render();

    const data = await leaderboardService.fetchLeaderboard(gameId, 50);
    if (disposed || seq !== fetchSeq) return;
    snapshot = data;
    loading = false;
    render();
  };

  const render = () => {
    const activeMeta = REALM_TABS.find((t) => t.id === activeGame) ?? REALM_TABS[0];
    const playerName = settingsStore.getPlayerName() || 'Wanderer';
    const myRankLabel =
      snapshot && snapshot.myRank !== null
        ? `#${snapshot.myRank} of ${snapshot.totalPlayers}`
        : 'Unranked';
    const myBestLabel =
      snapshot?.myEntry ? formatDurationMs(snapshot.myEntry.bestTimeMs) : '—';
    const myWinsLabel = snapshot?.myEntry ? String(snapshot.myEntry.runsCompleted) : '0';

    let tableBodyHtml = '';
    if (loading) {
      tableBodyHtml = `
        <div class="lb-state-box">
          <div class="lb-spinner" aria-hidden="true"></div>
          <div class="lb-state-title">Loading Realm Standings...</div>
        </div>
      `;
    } else if (!snapshot || snapshot.entries.length === 0) {
      tableBodyHtml = `
        <div class="lb-state-box">
          <div class="lb-state-icon">🏆</div>
          <div class="lb-state-title">No Victories Recorded Yet</div>
          <div class="lb-state-sub">Conquer ${escapeHtml(activeMeta.title)} to claim the #1 spot on the leaderboard!</div>
          <button type="button" class="btn btn-primary btn-sm" id="lb-empty-play" style="margin-top:12px;">▶ Choose Realm</button>
        </div>
      `;
    } else {
      tableBodyHtml = `
        <div class="lb-table-head">
          <span>Rank</span>
          <span>Game ID</span>
          <span style="text-align:right;">Best Time</span>
          <span style="text-align:right;">Wins</span>
        </div>
        <div class="lb-table-body">
          ${snapshot.entries
            .map(
              (entry) => `
              <div class="lb-row ${entry.isCurrentUser ? 'is-you' : ''}">
                <span class="lb-col-rank">${rankCell(entry.rank)}</span>
                <span class="lb-col-name">
                  <span class="lb-name-text">${escapeHtml(entry.playerName)}</span>
                  ${entry.isCurrentUser ? '<span class="lb-you-pill">YOU</span>' : ''}
                </span>
                <span class="lb-col-time">${formatDurationMs(entry.bestTimeMs)}</span>
                <span class="lb-col-wins">${entry.runsCompleted}</span>
              </div>
            `
            )
            .join('')}
        </div>
      `;
    }

    const sourceNotice =
      !loading && snapshot && snapshot.source === 'local'
        ? `<div class="lb-notice-pill">${
            snapshot.offline
              ? 'Offline — showing saved local standings'
              : 'Showing local standings'
          }</div>`
        : '';

    root.innerHTML = `
      <div class="screen-layer">
        <header class="hub-topbar">
          <div class="brand-lockup" id="lb-brand-home">
            <div class="brand-emblem">
              <img src="./icon.svg" alt="Aether Arcade" width="24" height="24" />
            </div>
            <div>
              <div class="brand-title">AETHER ARCADE</div>
              <div class="brand-sub">Realm Leaderboards</div>
            </div>
          </div>

          <div class="topbar-actions">
            <button type="button" class="btn btn-glass btn-sm" id="lb-play-btn">▶ Realms</button>
            <button type="button" class="btn btn-glass btn-sm" id="lb-settings-btn">⚙ Settings</button>
            <button type="button" class="btn btn-glass btn-sm" id="lb-back-home">← Home</button>
          </div>
        </header>

        <main class="leaderboard-content" style="--lb-accent:${activeMeta.accent};">
          <div class="lb-header-row">
            <div>
              <h1 class="menu-title">🏆 Realm Leaderboards</h1>
              <p class="menu-sub">Fastest realm completions ranked worldwide.</p>
            </div>

            <div class="lb-tabs" role="tablist" aria-label="Select Realm">
              ${REALM_TABS.map(
                (t) => `
                <button
                  type="button"
                  role="tab"
                  aria-selected="${activeGame === t.id}"
                  class="filter-chip lb-tab ${activeGame === t.id ? 'active' : ''}"
                  data-lb-game="${t.id}"
                >${t.shortTitle}</button>`
              ).join('')}
            </div>
          </div>

          <section class="lb-summary-card" aria-label="Your Standing">
            <div class="lb-summary-identity">
              <div class="lb-summary-label">Your Game ID</div>
              <div class="lb-summary-name-row">
                <strong class="lb-summary-name">${escapeHtml(playerName)}</strong>
                <button type="button" class="btn btn-glass btn-sm lb-edit-name-btn" id="lb-edit-name">Edit Name</button>
              </div>
            </div>

            <div class="lb-summary-metrics">
              <div class="lb-metric">
                <span class="lb-summary-label">Rank</span>
                <strong class="lb-metric-val">${myRankLabel}</strong>
              </div>
              <div class="lb-metric">
                <span class="lb-summary-label">Best Time</span>
                <strong class="lb-metric-val" style="color:${activeMeta.accent};">${myBestLabel}</strong>
              </div>
              <div class="lb-metric">
                <span class="lb-summary-label">Wins</span>
                <strong class="lb-metric-val">${myWinsLabel}</strong>
              </div>
            </div>

            <button type="button" class="btn btn-glass btn-sm" id="lb-refresh-btn" ${loading ? 'disabled' : ''}>
              ↻ Refresh
            </button>
          </section>

          <section class="lb-table-card" aria-label="Top 50 Standings">
            <div class="lb-table-toolbar">
              <span class="lb-table-realm-title" style="color:${activeMeta.accent};">${escapeHtml(activeMeta.title)} &mdash; Top 50</span>
              ${sourceNotice}
            </div>
            ${tableBodyHtml}
          </section>
        </main>

        <div class="app-version-badge" aria-label="App Version">${APP_VERSION}</div>
      </div>
    `;

    root.querySelector('#lb-brand-home')?.addEventListener('click', () => cb.onBackHome());
    root.querySelector('#lb-back-home')?.addEventListener('click', () => cb.onBackHome());
    root.querySelector('#lb-play-btn')?.addEventListener('click', () => cb.onOpenMenu());
    root.querySelector('#lb-empty-play')?.addEventListener('click', () => cb.onOpenMenu());
    root.querySelector('#lb-settings-btn')?.addEventListener('click', () => cb.onOpenSettings());
    root.querySelector('#lb-edit-name')?.addEventListener('click', () => cb.onOpenSettings());
    root.querySelector('#lb-refresh-btn')?.addEventListener('click', () => {
      void loadTab(activeGame);
    });

    root.querySelectorAll<HTMLButtonElement>('[data-lb-game]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const gid = btn.dataset.lbGame as GameId | undefined;
        if (gid && gid !== activeGame) {
          void loadTab(gid);
        }
      });
    });
  };

  void loadTab(activeGame);

  return () => {
    disposed = true;
  };
}
