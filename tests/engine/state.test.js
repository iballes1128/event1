import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, rosterError, setJob, teamPlayers, teamScore, clone } from '../../js/engine/state.js';
import { roster15 } from './helpers.js';

test('createGame places everyone at own fortress with default vaults', () => {
  const s = createGame(roster15());
  assert.equal(s.turn, 1);
  assert.equal(s.players.p0.loc, 'F_duck');
  assert.equal(s.players.p7.loc, 'F_hamster');
  assert.deepEqual(s.vaults.squid, { A: 50, B: 50 });
  assert.equal(s.players.p0.jobChangesLeft, 3);
  assert.equal(s.players.p0.job, null);
  assert.equal(s.players.p0.wallet, 0);
  assert.deepEqual(s.stats.p0, { stolen: 0, mined: 0, kills: 0, blocks: 0, deposited: 0 });
});

test('settings override vaults and are stored', () => {
  const s = createGame(roster15(), { vaultA: 10, bombDamage: 5 });
  assert.equal(s.vaults.duck.A, 10);
  assert.equal(s.vaults.duck.B, 50);
  assert.equal(s.settings.bombDamage, 5);
  assert.equal(s.settings.turns, 15);
});

test('rosterError: team of 2, duplicate names, empty name', () => {
  assert.equal(rosterError(roster15()), null);
  const small = roster15().filter(p => !['p0', 'p1', 'p2'].includes(p.id));
  assert.match(rosterError(small), /오리/);
  const dup = roster15(); dup[1].name = dup[0].name;
  assert.match(rosterError(dup), /이름/);
  const empty = roster15(); empty[0].name = '  ';
  assert.match(rosterError(empty), /이름/);
});

test('setJob sets hp to max', () => {
  const s = createGame(roster15());
  setJob(s, 'p0', 'guard');
  assert.equal(s.players.p0.hp, 7);
  assert.equal(s.players.p0.maxHp, 7);
});

test('teamPlayers and teamScore', () => {
  const s = createGame(roster15());
  assert.equal(teamPlayers(s, 'hamster').length, 5);
  s.vaults.duck.B = 20;
  assert.equal(teamScore(s, 'duck'), 70);
  const c = clone(s); c.vaults.duck.A = 0;
  assert.equal(s.vaults.duck.A, 50);
});
