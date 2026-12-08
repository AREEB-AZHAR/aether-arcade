import { RUNESLINGER_META, RuneslingerGame } from '../games/runeslinger/RuneslingerGame';
import { bootStandaloneGamePage } from './bootGamePage';

bootStandaloneGamePage({
  meta: RUNESLINGER_META,
  create: (ctx) => new RuneslingerGame(ctx),
});
