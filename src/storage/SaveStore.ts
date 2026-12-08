import type { GameSaveRecord } from '../engine/types';

const STORAGE_KEY = 'aether_arcade_save_v1';

interface PlatformSaveData {
  muted: boolean;
  lastGameId?: string;
  records: Record<string, GameSaveRecord>;
}

const DEFAULT_SAVE: PlatformSaveData = {
  muted: false,
  records: {},
};

class SaveStore {
  private data: PlatformSaveData;

  constructor() {
    this.data = this.load();
  }

  private load(): PlatformSaveData {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_SAVE, records: {} };
      const parsed = JSON.parse(raw) as Partial<PlatformSaveData>;
      return {
        muted: !!parsed.muted,
        lastGameId: parsed.lastGameId,
        records: parsed.records ?? {},
      };
    } catch {
      return { ...DEFAULT_SAVE, records: {} };
    }
  }

  private persist(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // Ignore storage quota / private mode restrictions
    }
  }

  public isMuted(): boolean {
    return this.data.muted;
  }

  public setMuted(muted: boolean): void {
    this.data.muted = muted;
    this.persist();
  }

  public getLastGameId(): string | undefined {
    return this.data.lastGameId;
  }

  public markPlayed(gameId: string): void {
    this.data.lastGameId = gameId;
    const rec = this.data.records[gameId] ?? { plays: 0, wins: 0 };
    rec.plays += 1;
    rec.lastPlayedAt = Date.now();
    this.data.records[gameId] = rec;
    this.persist();
  }

  public recordResult(
    gameId: string,
    won: boolean,
    bestLabel?: string,
    numericValue?: number,
    lowerIsBetter = false
  ): void {
    const rec = this.data.records[gameId] ?? { plays: 1, wins: 0 };
    if (won) rec.wins += 1;
    if (bestLabel && numericValue !== undefined) {
      const hasBest = rec.bestNumeric !== undefined;
      const isBetter =
        !hasBest ||
        (lowerIsBetter ? numericValue < (rec.bestNumeric as number) : numericValue > (rec.bestNumeric as number));
      if (isBetter) {
        rec.bestNumeric = numericValue;
        rec.bestScoreLabel = bestLabel;
      }
    }
    this.data.records[gameId] = rec;
    this.persist();
  }

  public getRecord(gameId: string): GameSaveRecord {
    return this.data.records[gameId] ?? { plays: 0, wins: 0 };
  }

  public getTotalWins(): number {
    return Object.values(this.data.records).reduce((sum, r) => sum + r.wins, 0);
  }
}

export const saveStore = new SaveStore();
