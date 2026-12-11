import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveTurn, isGameOver, winners } from '../../js/engine/turn.js';
import { canAct } from '../../js/engine/actions.js';
import { makeRng } from '../../js/engine/rng.js';
import { stdGame, place } from './helpers.js';

const run = (s, acts, seed = 1) => resolveTurn(s, acts, makeRng(seed));

test('bomb placed turn 3 explodes at end of turn 5, enemies only, damage from settings', () => {
  let s = stdGame({ bombDamage: 3 });
  s.turn = 3;
  place(s, 'p3', 'mine'); place(s, 'p1', 'mine'); place(s, 'p7', 'mine');
  let r = run(s, { p3: { type: 'bomb' } });
  assert.equal(r.state.bombs.length, 1);
  assert.ok(!r.events.some(e => e.kind === 'bombExplode'));
  r = run(r.state, {});
  assert.ok(!r.events.some(e => e.kind === 'bombExplode'));
  r = run(r.state, {});
  assert.equal(r.state.turn, 6);
  assert.ok(r.events.some(e => e.kind === 'bombExplode' && e.loc === 'mine'));
  assert.equal(r.state.players.p7.hp, 2);
  assert.equal(r.state.players.p1.hp, 5);
  assert.equal(r.state.players.p3.hp, 3);
  assert.equal(r.state.bombs.length, 0);
});

test('bomb damage setting is used', () => {
  const s = stdGame({ bombDamage: 5 });
  place(s, 'p7', 'mine');
  s.bombs.push({ id: 9, loc: 'mine', team: 'duck', owner: 'p3', explodeTurn: 1 });
  s.players.p7.wallet = 3;
  const r = run(s, {});
  assert.equal(r.state.players.p7.dead, true);
  assert.equal(r.state.players.p7.wallet, 0);
});

test('cooldown 3: used on turn 1, usable again on turn 5', () => {
  let s = stdGame();
  let r = run(s, { p3: { type: 'bomb' } });
  assert.equal(r.state.players.p3.cd.bomb, 5);
});

test('died turn N rests N+1, respawns end of N+1, can act N+2', () => {
  let s = stdGame();
  place(s, 'p2', 'mine'); place(s, 'p7', 'mine');
  s.players.p7.hp = 2;
  let r = run(s, { p2: { type: 'attack', target: 'p7' } }); // turn 1
  assert.equal(r.state.turn, 2);
  assert.equal(canAct(r.state, 'p7'), false);
  r = run(r.state, {}); // turn 2 (rest)
  assert.ok(r.events.some(e => e.kind === 'respawn' && e.target === 'p7'));
  const p7 = r.state.players.p7;
  assert.equal(p7.dead, false);
  assert.equal(p7.loc, 'F_hamster');
  assert.equal(p7.hp, 5);
  assert.equal(r.state.turn, 3);
  assert.equal(canAct(r.state, 'p7'), true);
});

test('deposit goes to lower vault, tie to A', () => {
  const s = stdGame();
  s.players.p1.wallet = 7;
  let r = run(s, {});
  assert.deepEqual(r.state.vaults.duck, { A: 57, B: 50 });
  assert.equal(r.state.players.p1.wallet, 0);
  assert.equal(r.state.stats.p1.deposited, 7);
  assert.ok(r.events.some(e => e.kind === 'deposit' && e.vault === 'A' && e.amount === 7));
  r.state.players.p2.wallet = 3;
  r = run(r.state, {});
  assert.deepEqual(r.state.vaults.duck, { A: 57, B: 53 });
});

test('carrying coins outside fortress does not deposit', () => {
  const s = stdGame();
  place(s, 'p1', 'mine');
  s.players.p1.wallet = 7;
  const r = run(s, {});
  assert.equal(r.state.players.p1.wallet, 7);
});

test('player dying in own fortress to bomb does not deposit', () => {
  const s = stdGame();
  s.players.p6.wallet = 4; s.players.p6.hp = 1;
  place(s, 'p6', 'F_hamster');
  s.bombs.push({ id: 1, loc: 'F_hamster', team: 'duck', owner: 'p3', explodeTurn: 1 });
  const r = run(s, {});
  assert.equal(r.state.players.p6.dead, true);
  assert.deepEqual(r.state.vaults.hamster, { A: 50, B: 50 });
});

test('isGameOver after resolving turn 15 with turns=15', () => {
  let s = stdGame();
  s.turn = 14;
  let r = run(s, {});
  assert.equal(isGameOver(r.state), false);
  r = run(r.state, {});
  assert.equal(isGameOver(r.state), true);
});

test('winners returns all tied teams', () => {
  const s = stdGame();
  assert.deepEqual(new Set(winners(s)), new Set(['duck', 'hamster', 'squid']));
  s.vaults.squid.A = 80;
  assert.deepEqual(winners(s), ['squid']);
});
