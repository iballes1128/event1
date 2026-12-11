import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveTurn } from '../../js/engine/turn.js';
import { setJob } from '../../js/engine/state.js';
import { makeRng } from '../../js/engine/rng.js';
import { stdGame, place } from './helpers.js';

const run = (s, acts, seed = 1) => resolveTurn(s, acts, makeRng(seed));
const kinds = evs => evs.map(e => e.kind);

test('bind stops thief raid in same turn', () => {
  const s = stdGame();
  place(s, 'p6', 'F_duck');
  const { state } = run(s, { p4: { type: 'bind', target: 'p6' }, p6: { type: 'raid', team: 'duck', vault: 'A' } });
  assert.equal(state.vaults.duck.A, 50);
  assert.equal(state.players.p6.wallet, 0);
  assert.equal(state.players.p4.cd.bind, 5);
});

test('guarded vault: raiders lose 1 hp, guard gets block stat', () => {
  const s = stdGame();
  place(s, 'p2', 'F_hamster');
  const { state, events } = run(s, { p2: { type: 'raid', team: 'hamster', vault: 'A' }, p5: { type: 'guard', vault: 'A' } });
  assert.equal(state.players.p2.hp, 3);
  assert.equal(state.vaults.hamster.A, 50);
  assert.equal(state.stats.p5.blocks, 1);
  assert.ok(kinds(events).includes('raidBlocked'));
});

test('guard on the other vault does not protect', () => {
  const s = stdGame();
  place(s, 'p2', 'F_hamster');
  const { state } = run(s, { p2: { type: 'raid', team: 'hamster', vault: 'A' }, p5: { type: 'guard', vault: 'B' } });
  assert.equal(state.vaults.hamster.A, 40);
  assert.equal(state.players.p2.wallet, 10);
});

test('guard outside own fortress does not protect', () => {
  const s = stdGame();
  place(s, 'p2', 'F_hamster'); place(s, 'p5', 'mine');
  const { state, events } = run(s, { p2: { type: 'raid', team: 'hamster', vault: 'A' }, p5: { type: 'guard', vault: 'A' } });
  assert.equal(state.vaults.hamster.A, 40);
  assert.ok(events.some(e => e.kind === 'actionFailed' && e.actor === 'p5'));
});

test('raid split: 2 thieves on 50 → 5 each', () => {
  const s = stdGame();
  place(s, 'p2', 'F_hamster'); place(s, 'p12', 'F_hamster');
  const { state } = run(s, { p2: { type: 'raid', team: 'hamster', vault: 'A' }, p12: { type: 'raid', team: 'hamster', vault: 'A' } });
  assert.equal(state.players.p2.wallet, 5);
  assert.equal(state.players.p12.wallet, 5);
  assert.equal(state.vaults.hamster.A, 40);
  assert.equal(state.stats.p2.stolen, 5);
});

test('raid split: vault 7 with 2 thieves → 3 each', () => {
  const s = stdGame();
  s.vaults.hamster.A = 7;
  place(s, 'p2', 'F_hamster'); place(s, 'p12', 'F_hamster');
  const { state } = run(s, { p2: { type: 'raid', team: 'hamster', vault: 'A' }, p12: { type: 'raid', team: 'hamster', vault: 'A' } });
  assert.equal(state.players.p2.wallet, 3);
  assert.equal(state.vaults.hamster.A, 1);
});

test('raid fails on 1 coin split by 2 and on empty vault', () => {
  const s = stdGame();
  s.vaults.hamster.A = 1;
  place(s, 'p2', 'F_hamster'); place(s, 'p12', 'F_hamster');
  const { state, events } = run(s, { p2: { type: 'raid', team: 'hamster', vault: 'A' }, p12: { type: 'raid', team: 'hamster', vault: 'A' } });
  assert.equal(state.players.p2.hp, 3);
  assert.equal(state.players.p12.hp, 3);
  assert.equal(state.vaults.hamster.A, 1);
  assert.equal(events.filter(e => e.kind === 'raidFail').length, 2);
});

test('vaultRobbed public event carries total and no actor', () => {
  const s = stdGame();
  place(s, 'p2', 'F_hamster');
  const { events } = run(s, { p2: { type: 'raid', team: 'hamster', vault: 'A' } });
  const ev = events.find(e => e.kind === 'vaultRobbed');
  assert.equal(ev.public, true);
  assert.equal(ev.actor, undefined);
  assert.equal(ev.amount, 10);
  assert.equal(ev.team, 'hamster');
  assert.equal(ev.vault, 'A');
});

test('faster target escapes slower attacker', () => {
  const s = stdGame();
  place(s, 'p1', 'mine'); place(s, 'p8', 'mine');
  const { state, events } = run(s, { p8: { type: 'move', to: 'F_hamster' }, p1: { type: 'attack', target: 'p8' } });
  assert.equal(state.players.p8.hp, 3);
  assert.equal(state.players.p8.loc, 'F_hamster');
  assert.ok(kinds(events).includes('attackMiss'));
});

test('guard vs thief damage is 2, thief vs guard is 1.5', () => {
  const s = stdGame();
  place(s, 'p6', 'F_duck');
  const { state } = run(s, { p0: { type: 'attack', target: 'p6' }, p6: { type: 'attack', target: 'p0' } });
  assert.equal(state.players.p6.hp, 2);
  assert.equal(state.players.p0.hp, 5.5);
});

test('shield absorbs 1 then disappears', () => {
  const s = stdGame();
  place(s, 'p1', 'mine'); place(s, 'p7', 'mine'); place(s, 'p8', 'mine');
  const { state, events } = run(s, { p8: { type: 'shield', target: 'p7' }, p1: { type: 'attack', target: 'p7' } });
  assert.equal(state.players.p7.hp, 4);
  assert.equal(state.players.p7.shield, 0);
  assert.ok(kinds(events).includes('shieldAbsorb'));
  assert.equal(state.players.p8.cd.shield, 5);
});

test('heal on full hp fails without using cooldown, heals hurt ally by 1', () => {
  const s = stdGame();
  let r = run(s, { p8: { type: 'heal', target: 'p5' } });
  assert.ok(kinds(r.events).includes('healFail'));
  assert.equal(r.state.players.p8.cd.heal, undefined);
  s.players.p5.hp = 5;
  r = run(s, { p8: { type: 'heal', target: 'p5' } });
  assert.equal(r.state.players.p5.hp, 6);
  assert.equal(r.state.players.p8.cd.heal, 5);
});

test('selfdestruct triggers even when attacker is slower', () => {
  const s = stdGame();
  place(s, 'p13', 'mine'); place(s, 'p0', 'mine');
  s.players.p13.hp = 1;
  const { state, events } = run(s, { p13: { type: 'selfdestruct' }, p0: { type: 'attack', target: 'p13' } });
  assert.equal(state.players.p13.dead, true);
  assert.equal(state.players.p0.hp, 4);
  assert.ok(kinds(events).includes('suicideHit'));
});

test('kill transfers wallet to killer', () => {
  const s = stdGame();
  place(s, 'p2', 'mine'); place(s, 'p7', 'mine');
  s.players.p7.wallet = 6; s.players.p7.hp = 2;
  const { state, events } = run(s, { p2: { type: 'attack', target: 'p7' } });
  assert.equal(state.players.p7.dead, true);
  assert.equal(state.players.p7.diedTurn, 1);
  assert.equal(state.players.p7.wallet, 0);
  assert.equal(state.players.p2.wallet, 6);
  assert.equal(state.stats.p2.kills, 1);
  assert.ok(kinds(events).includes('coinTransfer'));
});

test('raid-fail death loses wallet', () => {
  const s = stdGame();
  place(s, 'p2', 'F_hamster');
  s.vaults.hamster.A = 0; s.players.p2.hp = 1; s.players.p2.wallet = 5;
  const { state, events } = run(s, { p2: { type: 'raid', team: 'hamster', vault: 'A' } });
  assert.equal(state.players.p2.dead, true);
  assert.equal(state.players.p2.wallet, 0);
  assert.ok(kinds(events).includes('coinLost'));
});

test('dead mid-turn actor does not act', () => {
  const s = stdGame();
  place(s, 'p2', 'mine'); place(s, 'p7', 'mine');
  s.players.p7.hp = 2;
  const { state, events } = run(s, { p2: { type: 'attack', target: 'p7' }, p7: { type: 'mine' } });
  assert.equal(state.stats.p7.mined, 0);
  assert.ok(!kinds(events).includes('mine'));
});

test('dead target is not attacked twice and coins move once', () => {
  const s = stdGame();
  place(s, 'p2', 'mine'); place(s, 'p12', 'mine'); place(s, 'p7', 'mine');
  s.players.p7.hp = 2; s.players.p7.wallet = 4;
  const { state, events } = run(s, { p2: { type: 'attack', target: 'p7' }, p12: { type: 'attack', target: 'p7' } });
  assert.equal(state.players.p2.wallet + state.players.p12.wallet, 4);
  assert.equal(events.filter(e => e.kind === 'death').length, 1);
});

test('stale action after job change becomes failed wait', () => {
  const s = stdGame();
  place(s, 'p1', 'mine');
  const acts = { p1: { type: 'mine' } };
  setJob(s, 'p1', 'thief');
  const { state, events } = run(s, acts);
  assert.ok(events.some(e => e.kind === 'actionFailed' && e.actor === 'p1'));
  assert.equal(state.players.p1.loc, 'mine');
  assert.equal(state.players.p1.wallet, 0);
});

test('stealthed actor flagged and stays hidden after resolution', () => {
  const s = stdGame();
  const { state, events } = run(s, { p4: { type: 'stealth', target: 'p1' }, p1: { type: 'move', to: 'mine' } });
  const mv = events.find(e => e.kind === 'move' && e.actor === 'p1');
  assert.equal(mv.stealthActor, true);
  assert.equal(state.players.p1.stealth, true);
  const next = run(state, {});
  assert.equal(next.state.players.p1.stealth, false);
});

test('mining adds settings range to wallet', () => {
  const s = stdGame({ mineMin: 4, mineMax: 4 });
  place(s, 'p1', 'mine');
  const { state } = run(s, { p1: { type: 'mine' } });
  assert.equal(state.players.p1.wallet, 4);
  assert.equal(state.stats.p1.mined, 4);
});

test('witnesses include teams present at the location', () => {
  const s = stdGame();
  place(s, 'p1', 'mine'); place(s, 'p7', 'mine'); place(s, 'p11', 'mine');
  const { events } = run(s, { p1: { type: 'attack', target: 'p7' } });
  const ev = events.find(e => e.kind === 'attack');
  assert.deepEqual(new Set(ev.witnesses), new Set(['duck', 'hamster', 'squid']));
});

test('resolveTurn does not mutate input and advances turn', () => {
  const s = stdGame();
  place(s, 'p1', 'mine');
  const before = JSON.stringify(s);
  const acts = { p1: { type: 'mine' } };
  const { state } = run(s, acts);
  assert.equal(JSON.stringify(s), before);
  assert.equal(state.turn, 2);
});
