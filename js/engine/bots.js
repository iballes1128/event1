import { legalActions } from './actions.js';
import { FORTRESS } from './constants.js';
import { pick } from './rng.js';

export function botAction(state, id, rng) {
  const acts = legalActions(state, id);
  if (!acts.length) return { type: 'wait' };
  const p = state.players[id];
  const of = type => acts.filter(a => a.type === type);
  const attacks = of('attack');
  if (attacks.length && rng() < 0.5) return pick(rng, attacks);
  if (of('mine').length) return of('mine')[0];
  if (of('raid').length) return pick(rng, of('raid'));
  if (p.job === 'guard' && p.loc === FORTRESS[p.team] && rng() < 0.7) return pick(rng, of('guard'));
  return pick(rng, acts);
}
