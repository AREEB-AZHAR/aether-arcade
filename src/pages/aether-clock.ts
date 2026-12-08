import { AETHER_CLOCK_META, AetherClockGame } from '../games/aether-clock/AetherClockGame';
import { bootStandaloneGamePage } from './bootGamePage';

bootStandaloneGamePage({
  meta: AETHER_CLOCK_META,
  create: (ctx) => new AetherClockGame(ctx),
});
