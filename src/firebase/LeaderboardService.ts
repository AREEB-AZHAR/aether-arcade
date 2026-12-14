/**
 * Cloud Firestore Leaderboard & Anonymous Auth Service for Aether Arcade.
 * Schema: leaderboards/{gameId}/entries/{uid}
 *   { uid, playerName, gameId, bestTimeMs, runsCompleted, updatedAt }
 * Gracefully falls back to localStorage cache when Firebase is unconfigured or offline,
 * guaranteeing zero crashes and zero unhandled promise rejections.
 */

import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, signInAnonymously, type Auth } from 'firebase/auth';
import {
  collection,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  getFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Firestore,
  type Timestamp,
} from 'firebase/firestore';

import { settingsStore, type GameId } from '../storage/SettingsStore';
import { firebaseConfig, isFirebaseConfigured } from './firebaseConfig';

const ALL_GAMES: readonly GameId[] = ['runeslinger', 'aether-clock', 'chrono-siege'];
const MIN_TIME_MS = 3_000;
const MAX_TIME_MS = 3_600_000;
const LOCAL_CACHE_KEY = 'aether_arcade_leaderboard_cache_v1';
const LOCAL_UID_KEY = 'aether_arcade_local_uid_v1';

export interface LeaderboardEntry {
  uid: string;
  playerName: string;
  gameId: GameId;
  bestTimeMs: number;
  runsCompleted: number;
  updatedAtMs: number;
  rank: number;
  isCurrentUser?: boolean;
}

export interface LeaderboardSnapshot {
  gameId: GameId;
  entries: LeaderboardEntry[];
  myEntry: LeaderboardEntry | null;
  myRank: number | null;
  totalPlayers: number;
  source: 'cloud' | 'local';
  offline?: boolean;
}

export interface VictoryRankResult {
  gameId: GameId;
  uid: string;
  playerName: string;
  elapsedMs: number;
  bestTimeMs: number;
  isNewBest: boolean;
  previousRank: number | null;
  newRank: number;
  totalPlayers: number;
  ranksGained: number;
  surpassedNames: string[];
  beforeSlice: LeaderboardEntry[];
  afterSlice: LeaderboardEntry[];
  source: 'cloud' | 'local';
}

interface LocalCacheShape {
  entries: Partial<Record<GameId, Record<string, Omit<LeaderboardEntry, 'rank' | 'isCurrentUser'>>>>;
}

/**
 * Formats completion duration in ms cleanly:
 * - >= 60s -> "1:24.35"
 * - <  60s -> "42.18s"
 */
export function formatDurationMs(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  if (safe >= 60_000) {
    const mins = Math.floor(safe / 60_000);
    const remSec = ((safe % 60_000) / 1000).toFixed(2).padStart(5, '0');
    return `${mins}:${remSec}`;
  }
  return `${(safe / 1000).toFixed(2)}s`;
}

function clampTimeMs(ms: number): number {
  const rounded = Math.round(Number.isFinite(ms) ? ms : MAX_TIME_MS);
  return Math.max(MIN_TIME_MS, Math.min(MAX_TIME_MS, rounded));
}

function resolveDisplayPlayerName(): string {
  const stored = settingsStore.getPlayerName().trim();
  return stored.length >= 2 ? stored.slice(0, 20) : 'Wanderer';
}

function getOrCreateLocalUid(): string {
  try {
    const existing = localStorage.getItem(LOCAL_UID_KEY);
    if (existing && existing.length >= 6) return existing;
    const generated = `local_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
    localStorage.setItem(LOCAL_UID_KEY, generated);
    return generated;
  } catch {
    return 'local_player';
  }
}

function readLocalCache(): LocalCacheShape {
  try {
    const raw = localStorage.getItem(LOCAL_CACHE_KEY);
    if (!raw) return { entries: {} };
    const parsed = JSON.parse(raw) as Partial<LocalCacheShape>;
    return { entries: parsed.entries ?? {} };
  } catch {
    return { entries: {} };
  }
}

function writeLocalCache(cache: LocalCacheShape): void {
  try {
    localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Ignore storage quota restrictions
  }
}

function timestampToMs(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as Timestamp).toMillis === 'function') {
    return (val as Timestamp).toMillis();
  }
  return Date.now();
}

/**
 * Builds crisp 5-row beforeSlice & afterSlice windows around the player's new rank
 * so VictoryOverlay's FLIP animation cleanly glides the player UP past overtaken rivals.
 */
function buildFlipSlices(
  rankedAfter: LeaderboardEntry[],
  uid: string,
  playerName: string,
  previousRank: number | null,
  previousBestMs: number | null,
  newRank: number,
  totalPlayers: number
): { beforeSlice: LeaderboardEntry[]; afterSlice: LeaderboardEntry[]; ranksGained: number; surpassedNames: string[] } {
  const myIndex = rankedAfter.findIndex((e) => e.uid === uid);
  const windowSize = 5;

  let sliceStart = 0;
  if (myIndex >= 0) {
    // Place the player near the top of the 5-row window (slot 0 or 1) so overtaken players appear right beneath them
    sliceStart = Math.max(0, Math.min(myIndex - 1, Math.max(0, rankedAfter.length - windowSize)));
  }
  const afterSlice = rankedAfter.slice(sliceStart, sliceStart + windowSize).map((e) => ({
    ...e,
    isCurrentUser: e.uid === uid,
  }));

  const ranksGained =
    previousRank !== null
      ? Math.max(0, previousRank - newRank)
      : Math.max(0, totalPlayers - newRank);

  if (ranksGained <= 0 || myIndex < 0) {
    return {
      beforeSlice: afterSlice.map((e) => ({ ...e })),
      afterSlice,
      ranksGained: 0,
      surpassedNames: [],
    };
  }

  // Entries strictly below the player's new rank inside the visible window (and above old rank if returning)
  const overtakenInWindow = afterSlice.filter(
    (e) => e.uid !== uid && e.rank > newRank && (previousRank === null || e.rank <= previousRank)
  );
  const surpassedNames = overtakenInWindow.map((e) => e.playerName);

  // Build beforeSlice: everyone except self at their pre-run rank (overtaken players were 1 rank higher before!),
  // then self positioned cleanly at the bottom of the slice so FLIP glides them upward past every overtaken rival.
  const myAfter = afterSlice.find((e) => e.uid === uid)!;
  const othersBefore = afterSlice
    .filter((e) => e.uid !== uid)
    .map((e) => ({
      ...e,
      rank: e.rank > newRank ? e.rank - 1 : e.rank,
      isCurrentUser: false,
    }));

  const selfBefore: LeaderboardEntry = {
    ...myAfter,
    playerName,
    bestTimeMs: previousBestMs ?? myAfter.bestTimeMs,
    rank: previousRank ?? Math.max(newRank + overtakenInWindow.length, totalPlayers),
    isCurrentUser: true,
  };

  const beforeSlice = [...othersBefore, selfBefore];
  return { beforeSlice, afterSlice, ranksGained, surpassedNames };
}

class LeaderboardService {
  private app: FirebaseApp | null = null;
  private auth: Auth | null = null;
  private db: Firestore | null = null;
  private signInPromise: Promise<string | null> | null = null;
  private cachedUid: string | null = null;

  private ensureInitialized(): boolean {
    if (!isFirebaseConfigured()) return false;
    if (this.app && this.auth && this.db) return true;
    try {
      const existing = getApps();
      this.app = existing.length > 0 ? existing[0] : initializeApp(firebaseConfig);
      this.auth = getAuth(this.app);
      this.db = getFirestore(this.app);
      return true;
    } catch {
      return false;
    }
  }

  public isCloudEnabled(): boolean {
    return isFirebaseConfigured();
  }

  /**
   * Signs in anonymously via Firebase Auth (idempotent). Returns uid or null if unconfigured/offline.
   */
  public async ensureSignedIn(): Promise<string | null> {
    if (!this.ensureInitialized() || !this.auth) return null;
    if (this.auth.currentUser?.uid) {
      this.cachedUid = this.auth.currentUser.uid;
      return this.cachedUid;
    }
    if (this.cachedUid) return this.cachedUid;

    if (!this.signInPromise) {
      this.signInPromise = signInAnonymously(this.auth)
        .then((cred) => {
          this.cachedUid = cred.user.uid;
          return this.cachedUid;
        })
        .catch(() => null)
        .finally(() => {
          this.signInPromise = null;
        });
    }
    return this.signInPromise;
  }

  private getLocalEntriesSorted(gameId: GameId, currentUid: string): LeaderboardEntry[] {
    const cache = readLocalCache();
    const map = cache.entries[gameId] ?? {};
    const list = Object.values(map).sort((a, b) =>
      a.bestTimeMs !== b.bestTimeMs ? a.bestTimeMs - b.bestTimeMs : a.updatedAtMs - b.updatedAtMs
    );
    return list.map((item, idx) => ({
      ...item,
      rank: idx + 1,
      isCurrentUser: item.uid === currentUid,
    }));
  }

  private upsertLocalEntry(
    gameId: GameId,
    uid: string,
    playerName: string,
    clampedMs: number,
    overrideBestMs?: number,
    overrideRuns?: number
  ): { entry: Omit<LeaderboardEntry, 'rank' | 'isCurrentUser'>; isNewBest: boolean; prevBestMs: number | null } {
    const cache = readLocalCache();
    const gameMap = { ...(cache.entries[gameId] ?? {}) };
    const prev = gameMap[uid];
    const prevBestMs = prev ? prev.bestTimeMs : null;
    const nextBest = overrideBestMs !== undefined ? overrideBestMs : prev ? Math.min(prev.bestTimeMs, clampedMs) : clampedMs;
    const isNewBest = !prev || clampedMs < prev.bestTimeMs;
    const nextRuns = overrideRuns !== undefined ? overrideRuns : (prev?.runsCompleted ?? 0) + 1;

    const updated: Omit<LeaderboardEntry, 'rank' | 'isCurrentUser'> = {
      uid,
      playerName,
      gameId,
      bestTimeMs: nextBest,
      runsCompleted: nextRuns,
      updatedAtMs: Date.now(),
    };
    gameMap[uid] = updated;
    cache.entries[gameId] = gameMap;
    writeLocalCache(cache);
    return { entry: updated, isNewBest, prevBestMs };
  }

  private buildLocalSnapshot(gameId: GameId, topN: number, offline: boolean): LeaderboardSnapshot {
    const uid = this.cachedUid ?? getOrCreateLocalUid();
    const sorted = this.getLocalEntriesSorted(gameId, uid);
    const myEntry = sorted.find((e) => e.uid === uid) ?? null;
    return {
      gameId,
      entries: sorted.slice(0, topN),
      myEntry,
      myRank: myEntry ? myEntry.rank : null,
      totalPlayers: sorted.length,
      source: 'local',
      offline,
    };
  }

  /**
   * Fetches top-N cloud leaderboard entries plus exact global rank & total players via getCountFromServer.
   * Falls back cleanly to local cache if Firebase is unconfigured or offline.
   */
  public async fetchLeaderboard(gameId: GameId, topN = 50): Promise<LeaderboardSnapshot> {
    if (!this.ensureInitialized() || !this.db) {
      return this.buildLocalSnapshot(gameId, topN, false);
    }

    try {
      const uid = await this.ensureSignedIn();
      const entriesCol = collection(this.db, 'leaderboards', gameId, 'entries');
      const topQuery = query(
        entriesCol,
        orderBy('bestTimeMs', 'asc'),
        orderBy('updatedAt', 'asc'),
        limit(topN)
      );

      const [topSnap, totalCountSnap, myDocSnap] = await Promise.all([
        getDocs(topQuery),
        getCountFromServer(entriesCol),
        uid ? getDoc(doc(entriesCol, uid)) : Promise.resolve(null),
      ]);

      const entries: LeaderboardEntry[] = topSnap.docs.map((d, idx) => {
        const data = d.data();
        const entryUid = typeof data.uid === 'string' ? data.uid : d.id;
        return {
          uid: entryUid,
          playerName: typeof data.playerName === 'string' ? data.playerName : 'Wanderer',
          gameId,
          bestTimeMs: typeof data.bestTimeMs === 'number' ? data.bestTimeMs : MAX_TIME_MS,
          runsCompleted: typeof data.runsCompleted === 'number' ? data.runsCompleted : 1,
          updatedAtMs: timestampToMs(data.updatedAt),
          rank: idx + 1,
          isCurrentUser: uid !== null && entryUid === uid,
        };
      });

      let totalPlayers = totalCountSnap.data().count;
      let myEntry: LeaderboardEntry | null = entries.find((e) => e.isCurrentUser) ?? null;
      let myRank: number | null = myEntry ? myEntry.rank : null;

      if (!myEntry && uid && myDocSnap && myDocSnap.exists()) {
        const data = myDocSnap.data();
        const myBest = typeof data.bestTimeMs === 'number' ? data.bestTimeMs : MAX_TIME_MS;
        const fasterSnap = await getCountFromServer(
          query(entriesCol, where('bestTimeMs', '<', myBest))
        );
        myRank = fasterSnap.data().count + 1;
        totalPlayers = Math.max(totalPlayers, myRank);
        myEntry = {
          uid,
          playerName: typeof data.playerName === 'string' ? data.playerName : resolveDisplayPlayerName(),
          gameId,
          bestTimeMs: myBest,
          runsCompleted: typeof data.runsCompleted === 'number' ? data.runsCompleted : 1,
          updatedAtMs: timestampToMs(data.updatedAt),
          rank: myRank,
          isCurrentUser: true,
        };
      }

      // Refresh local cache with top cloud entries for smooth offline fallback
      const cache = readLocalCache();
      const mergedMap = { ...(cache.entries[gameId] ?? {}) };
      for (const e of entries) {
        mergedMap[e.uid] = {
          uid: e.uid,
          playerName: e.playerName,
          gameId: e.gameId,
          bestTimeMs: e.bestTimeMs,
          runsCompleted: e.runsCompleted,
          updatedAtMs: e.updatedAtMs,
        };
      }
      if (myEntry) {
        mergedMap[myEntry.uid] = {
          uid: myEntry.uid,
          playerName: myEntry.playerName,
          gameId: myEntry.gameId,
          bestTimeMs: myEntry.bestTimeMs,
          runsCompleted: myEntry.runsCompleted,
          updatedAtMs: myEntry.updatedAtMs,
        };
      }
      cache.entries[gameId] = mergedMap;
      writeLocalCache(cache);

      return {
        gameId,
        entries,
        myEntry,
        myRank,
        totalPlayers: Math.max(totalPlayers, entries.length),
        source: 'cloud',
        offline: false,
      };
    } catch {
      return this.buildLocalSnapshot(gameId, topN, true);
    }
  }

  /**
   * Submits a stage victory completion time, updates Firestore + local cache, and computes
   * exact previousRank, newRank, totalPlayers, surpassedNames, and FLIP beforeSlice/afterSlice.
   */
  public async submitStageCompletion(gameId: GameId, timeMs: number): Promise<VictoryRankResult> {
    const clampedMs = clampTimeMs(timeMs);
    const playerName = resolveDisplayPlayerName();

    if (this.ensureInitialized() && this.db) {
      try {
        const uid = await this.ensureSignedIn();
        if (uid) {
          const entriesCol = collection(this.db, 'leaderboards', gameId, 'entries');
          const myRef = doc(entriesCol, uid);

          // 1. Capture pre-submission state & previous global rank
          const existingSnap = await getDoc(myRef);
          let previousRank: number | null = null;
          let previousBestMs: number | null = null;
          let prevRuns = 0;

          if (existingSnap.exists()) {
            const d = existingSnap.data();
            previousBestMs = typeof d.bestTimeMs === 'number' ? d.bestTimeMs : null;
            prevRuns = typeof d.runsCompleted === 'number' ? d.runsCompleted : 0;
            if (previousBestMs !== null) {
              const fasterBefore = await getCountFromServer(
                query(entriesCol, where('bestTimeMs', '<', previousBestMs))
              );
              previousRank = fasterBefore.data().count + 1;
            }
          }

          // 2. Compute new best time & write to Firestore (matching firestore.rules exactly)
          const isNewBest = previousBestMs === null || clampedMs < previousBestMs;
          const nextBestMs = Math.round(previousBestMs !== null ? Math.min(previousBestMs, clampedMs) : clampedMs);
          const nextRuns = Math.min(100_000, Math.max(1, Math.round(prevRuns) + 1));

          await setDoc(myRef, {
            uid,
            playerName,
            gameId,
            bestTimeMs: nextBestMs,
            runsCompleted: nextRuns,
            updatedAt: serverTimestamp(),
          });

          // Mirror locally as backup
          this.upsertLocalEntry(gameId, uid, playerName, clampedMs, nextBestMs, nextRuns);

          // 3. Query exact post-submission global rank, total players, and surrounding leaderboard slice
          const [fasterAfterSnap, totalAfterSnap, topSnap] = await Promise.all([
            getCountFromServer(query(entriesCol, where('bestTimeMs', '<', nextBestMs))),
            getCountFromServer(entriesCol),
            getDocs(
              query(entriesCol, orderBy('bestTimeMs', 'asc'), orderBy('updatedAt', 'asc'), limit(50))
            ),
          ]);

          const newRank = fasterAfterSnap.data().count + 1;
          const totalPlayers = Math.max(newRank, totalAfterSnap.data().count);

          let rankedAfter: LeaderboardEntry[] = topSnap.docs.map((docSnap, idx) => {
            const data = docSnap.data();
            const entryUid = typeof data.uid === 'string' ? data.uid : docSnap.id;
            return {
              uid: entryUid,
              playerName: typeof data.playerName === 'string' ? data.playerName : 'Wanderer',
              gameId,
              bestTimeMs: typeof data.bestTimeMs === 'number' ? data.bestTimeMs : MAX_TIME_MS,
              runsCompleted: typeof data.runsCompleted === 'number' ? data.runsCompleted : 1,
              updatedAtMs: timestampToMs(data.updatedAt),
              rank: idx + 1,
              isCurrentUser: entryUid === uid,
            };
          });

          // If player ranks outside Top 50, construct a clean surrounding slice around newRank
          if (!rankedAfter.some((e) => e.uid === uid)) {
            const [aboveSnap, belowSnap] = await Promise.all([
              getDocs(
                query(
                  entriesCol,
                  where('bestTimeMs', '<', nextBestMs),
                  orderBy('bestTimeMs', 'desc'),
                  limit(2)
                )
              ),
              getDocs(
                query(
                  entriesCol,
                  where('bestTimeMs', '>', nextBestMs),
                  orderBy('bestTimeMs', 'asc'),
                  limit(3)
                )
              ),
            ]);

            const above = aboveSnap.docs
              .map((docSnap) => {
                const data = docSnap.data();
                return {
                  uid: typeof data.uid === 'string' ? data.uid : docSnap.id,
                  playerName: typeof data.playerName === 'string' ? data.playerName : 'Wanderer',
                  gameId,
                  bestTimeMs: typeof data.bestTimeMs === 'number' ? data.bestTimeMs : MAX_TIME_MS,
                  runsCompleted: typeof data.runsCompleted === 'number' ? data.runsCompleted : 1,
                  updatedAtMs: timestampToMs(data.updatedAt),
                  rank: 0,
                  isCurrentUser: false,
                };
              })
              .reverse();
            above.forEach((e, idx) => {
              e.rank = Math.max(1, newRank - (above.length - idx));
            });

            const selfRow: LeaderboardEntry = {
              uid,
              playerName,
              gameId,
              bestTimeMs: nextBestMs,
              runsCompleted: nextRuns,
              updatedAtMs: Date.now(),
              rank: newRank,
              isCurrentUser: true,
            };

            const below = belowSnap.docs.map((docSnap, idx) => {
              const data = docSnap.data();
              return {
                uid: typeof data.uid === 'string' ? data.uid : docSnap.id,
                playerName: typeof data.playerName === 'string' ? data.playerName : 'Wanderer',
                gameId,
                bestTimeMs: typeof data.bestTimeMs === 'number' ? data.bestTimeMs : MAX_TIME_MS,
                runsCompleted: typeof data.runsCompleted === 'number' ? data.runsCompleted : 1,
                updatedAtMs: timestampToMs(data.updatedAt),
                rank: newRank + idx + 1,
                isCurrentUser: false,
              };
            });

            rankedAfter = [...above, selfRow, ...below];
          }

          const { beforeSlice, afterSlice, ranksGained, surpassedNames } = buildFlipSlices(
            rankedAfter,
            uid,
            playerName,
            previousRank,
            previousBestMs,
            newRank,
            totalPlayers
          );

          return {
            gameId,
            uid,
            playerName,
            elapsedMs: clampedMs,
            bestTimeMs: nextBestMs,
            isNewBest,
            previousRank,
            newRank,
            totalPlayers,
            ranksGained,
            surpassedNames,
            beforeSlice,
            afterSlice,
            source: 'cloud',
          };
        }
      } catch {
        // Fall through cleanly to local fallback
      }
    }

    // Offline / unconfigured local fallback
    const localUid = this.cachedUid ?? getOrCreateLocalUid();
    const sortedBefore = this.getLocalEntriesSorted(gameId, localUid);
    const prevEntry = sortedBefore.find((e) => e.uid === localUid) ?? null;
    const previousRank = prevEntry ? prevEntry.rank : null;
    const { entry, isNewBest, prevBestMs } = this.upsertLocalEntry(gameId, localUid, playerName, clampedMs);
    const sortedAfter = this.getLocalEntriesSorted(gameId, localUid);
    const myAfter = sortedAfter.find((e) => e.uid === localUid)!;

    const { beforeSlice, afterSlice, ranksGained, surpassedNames } = buildFlipSlices(
      sortedAfter,
      localUid,
      playerName,
      previousRank,
      prevBestMs,
      myAfter.rank,
      sortedAfter.length
    );

    return {
      gameId,
      uid: localUid,
      playerName,
      elapsedMs: clampedMs,
      bestTimeMs: entry.bestTimeMs,
      isNewBest,
      previousRank,
      newRank: myAfter.rank,
      totalPlayers: sortedAfter.length,
      ranksGained,
      surpassedNames,
      beforeSlice,
      afterSlice,
      source: 'local',
    };
  }

  /**
   * Propagates a renamed Player Game ID to all existing Cloud Firestore leaderboard entries
   * owned by this user (without altering bestTimeMs or runsCompleted) and local cache.
   */
  public async syncPlayerNameToCloud(newName: string): Promise<void> {
    const clean = newName.trim().slice(0, 20);
    if (clean.length < 2) return;

    // 1. Update local cache immediately
    const localUid = this.cachedUid ?? getOrCreateLocalUid();
    const cache = readLocalCache();
    let localTouched = false;
    for (const gameId of ALL_GAMES) {
      const gameMap = cache.entries[gameId];
      if (gameMap && gameMap[localUid]) {
        gameMap[localUid] = { ...gameMap[localUid], playerName: clean, updatedAtMs: Date.now() };
        localTouched = true;
      }
    }
    if (localTouched) writeLocalCache(cache);

    // 2. Propagate to Cloud Firestore if configured & online
    if (!this.ensureInitialized() || !this.db) return;
    try {
      const uid = await this.ensureSignedIn();
      if (!uid) return;
      await Promise.all(
        ALL_GAMES.map(async (gameId) => {
          const ref = doc(this.db!, 'leaderboards', gameId, 'entries', uid);
          const snap = await getDoc(ref);
          if (snap.exists()) {
            await updateDoc(ref, {
              playerName: clean,
              updatedAt: serverTimestamp(),
            });
          }
        })
      );
    } catch {
      // Silently ignore offline/network errors
    }
  }
}

export const leaderboardService = new LeaderboardService();
