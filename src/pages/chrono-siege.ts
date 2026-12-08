import { CHRONO_SIEGE_META, ChronoSiegeGame } from '../games/chrono-siege/ChronoSiegeGame';
import { bootStandaloneGamePage } from './bootGamePage';

bootStandaloneGamePage({
  meta: CHRONO_SIEGE_META,
  create: (ctx) => new ChronoSiegeGame(ctx),
});
