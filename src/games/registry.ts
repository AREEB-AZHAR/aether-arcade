import type { GameRegistryEntry } from '../engine/types';
import { AETHER_CLOCK_META, AetherClockGame } from './aether-clock/AetherClockGame';
import { CHRONO_SIEGE_META, ChronoSiegeGame } from './chrono-siege/ChronoSiegeGame';
import { RUNESLINGER_META, RuneslingerGame } from './runeslinger/RuneslingerGame';

/**
 * Pluggable Game Registry.
 * Add any new AetherEngine game here and it automatically appears in the
 * Home showcase and flexible Menu Grid across Web, Windows & Android.
 */
export const GAME_REGISTRY: GameRegistryEntry[] = [
  {
    meta: RUNESLINGER_META,
    create: (ctx) => new RuneslingerGame(ctx),
  },
  {
    meta: AETHER_CLOCK_META,
    create: (ctx) => new AetherClockGame(ctx),
  },
  {
    meta: CHRONO_SIEGE_META,
    create: (ctx) => new ChronoSiegeGame(ctx),
  },
];

export function findGameById(id: string): GameRegistryEntry | undefined {
  return GAME_REGISTRY.find((entry) => entry.meta.id === id);
}
