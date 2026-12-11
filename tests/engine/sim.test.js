import { test } from 'node:test';
import assert from 'node:assert/strict';
import { botAction } from '../../js/engine/bots.js';
import { resolveTurn, isGameOver } from '../../js/engine/turn.js';
import { validateAction } from '../../js/engine/actions.js';
import { autoAssign } from '../../js/engine/jobs.js';
import { createGame, setJob, teamPlayers } from '../../js/engine/state.js';
import { makeRng } from '../../js/engine/rng.js';
import { stdGame, place } from './helpers.js';

const TEAMS = ['duck', 'hamster', 'squid'];
const total = s => Object.values(s.vaults).reduce((n, v) => n + v.A + v.B, 0) + Object.values(s.players).reduce((n, p) => n + p.wallet, 0);

function rosterFor(seed) {
  const r = [];
  let k = 0;
  TEAMS.forEach((team, i) => {
    const size = 3 + ((seed + i * 2) % 5);
    for (let j = 0; j < size; j++) r.push({ id: 'p' + k, name: 'n' + k++, team });
  });
  return r;
}

test('botAction always returns a valid action', () => {
  const s = stdGame();
  place(s, 'p2', 'F_hamster'); place(s, 'p1', 'mine'); place(s, 'p7', 'mine');
  const rng = makeRng(5);
  for (let i = 0; i < 50; i++) for (const id of Object.keys(s.players)) {
    assert.ok(validateAction(s, id, botAction(s, id, rng)).ok);
  }
});

test('300 random full games run to the end without throwing and keep invariants', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const rng = makeRng(seed);
    let s = createGame(rosterFor(seed));
    for (const t of TEAMS) for (const [id, job] of Object.entries(autoAssign(teamPlayers(s, t), rng))) setJob(s, id, job);
    while (!isGameOver(s)) {
      const acts = {};
      for (const id of Object.keys(s.players)) if (!s.players[id].dead) acts[id] = botAction(s, id, rng);
      const before = total(s);
      const { state, events } = resolveTurn(s, acts, rng);
      const mined = events.filter(e => e.kind === 'mine').reduce((n, e) => n + e.amount, 0);
      const lost = events.filter(e => e.kind === 'coinLost').reduce((n, e) => n + e.amount, 0);
      assert.equal(total(state), before + mined - lost, `seed ${seed} turn ${s.turn}`);
      for (const p of Object.values(state.players)) {
        assert.ok(p.hp <= p.maxHp && p.hp >= 0);
        assert.ok(p.wallet >= 0);
        if (p.dead) assert.equal(typeof p.diedTurn, 'number');
        else assert.ok(p.hp > 0);
      }
      for (const v of Object.values(state.vaults)) assert.ok(v.A >= 0 && v.B >= 0);
      s = state;
    }
    assert.equal(s.turn, 16);
  }
});
