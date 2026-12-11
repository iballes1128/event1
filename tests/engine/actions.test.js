import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateAction, legalActions, canAct, canChangeJobNow, visibleEnemyIds } from '../../js/engine/actions.js';
import { stdGame, place } from './helpers.js';

test('move must follow map', () => {
  const s = stdGame();
  place(s, 'p1', 'tA');
  assert.equal(validateAction(s, 'p1', { type: 'move', to: 'F_squid' }).ok, true);
  const r = validateAction(s, 'p1', { type: 'move', to: 'F_hamster' });
  assert.equal(r.ok, false);
  assert.ok(r.reason.length > 0);
});

test('raid requires standing in that enemy fortress', () => {
  const s = stdGame();
  assert.equal(validateAction(s, 'p2', { type: 'raid', team: 'hamster', vault: 'A' }).ok, false);
  place(s, 'p2', 'F_hamster');
  assert.equal(validateAction(s, 'p2', { type: 'raid', team: 'hamster', vault: 'A' }).ok, true);
  assert.equal(validateAction(s, 'p2', { type: 'raid', team: 'hamster', vault: 'C' }).ok, false);
  place(s, 'p2', 'F_duck');
  assert.equal(validateAction(s, 'p2', { type: 'raid', team: 'duck', vault: 'A' }).ok, false);
});

test('ability must match job', () => {
  const s = stdGame();
  assert.equal(validateAction(s, 'p1', { type: 'guard', vault: 'A' }).ok, false);
  assert.equal(validateAction(s, 'p0', { type: 'guard', vault: 'A' }).ok, true);
});

test('guard only selectable inside own fortress', () => {
  const s = stdGame();
  place(s, 'p0', 'mine');
  assert.equal(validateAction(s, 'p0', { type: 'guard', vault: 'B' }).ok, false);
});

test('mine only in mine', () => {
  const s = stdGame();
  assert.equal(validateAction(s, 'p1', { type: 'mine' }).ok, false);
  place(s, 'p1', 'mine');
  assert.equal(validateAction(s, 'p1', { type: 'mine' }).ok, true);
});

test('attack needs visible enemy in same place, never ally', () => {
  const s = stdGame();
  place(s, 'p1', 'mine'); place(s, 'p7', 'mine');
  assert.equal(validateAction(s, 'p1', { type: 'attack', target: 'p7' }).ok, true);
  assert.equal(validateAction(s, 'p1', { type: 'attack', target: 'p0' }).ok, false);
  assert.equal(validateAction(s, 'p1', { type: 'attack', target: 'p11' }).ok, false);
});

test('cannot attack or bind stealthed enemy', () => {
  const s = stdGame();
  place(s, 'p4', 'mine'); place(s, 'p7', 'mine');
  s.players.p7.stealth = true;
  assert.equal(validateAction(s, 'p4', { type: 'attack', target: 'p7' }).ok, false);
  assert.equal(validateAction(s, 'p4', { type: 'bind', target: 'p7' }).ok, false);
  assert.ok(!visibleEnemyIds(s, 'duck').includes('p7'));
});

test('bind cannot target strategist', () => {
  const s = stdGame({});
  s.players.p9.job = 'strategist';
  place(s, 'p4', 'mine'); place(s, 'p9', 'mine');
  assert.equal(validateAction(s, 'p4', { type: 'bind', target: 'p9' }).ok, false);
});

test('heal target must be same location living ally', () => {
  const s = stdGame();
  assert.equal(validateAction(s, 'p8', { type: 'heal', target: 'p5' }).ok, true);
  assert.equal(validateAction(s, 'p8', { type: 'heal', target: 'p8' }).ok, true);
  place(s, 'p5', 'mine');
  assert.equal(validateAction(s, 'p8', { type: 'heal', target: 'p5' }).ok, false);
  assert.equal(validateAction(s, 'p8', { type: 'shield', target: 'p0' }).ok, false);
});

test('stealth target same location ally including self', () => {
  const s = stdGame();
  assert.equal(validateAction(s, 'p4', { type: 'stealth', target: 'p4' }).ok, true);
  assert.equal(validateAction(s, 'p4', { type: 'stealth', target: 'p0' }).ok, true);
  assert.equal(validateAction(s, 'p4', { type: 'stealth', target: 'p5' }).ok, false);
});

test('cooldown blocks until readyTurn', () => {
  const s = stdGame();
  s.players.p3.cd.bomb = 5; s.turn = 4;
  assert.equal(validateAction(s, 'p3', { type: 'bomb' }).ok, false);
  s.turn = 5;
  assert.equal(validateAction(s, 'p3', { type: 'bomb' }).ok, true);
});

test('dead player cannot act; resting player may change job', () => {
  const s = stdGame();
  s.players.p3.dead = true; s.players.p3.diedTurn = 3; s.players.p3.loc = 'mine'; s.turn = 4;
  assert.equal(canAct(s, 'p3'), false);
  assert.equal(validateAction(s, 'p3', { type: 'wait' }).ok, false);
  assert.equal(canChangeJobNow(s, 'p3', 'medic').ok, true);
  s.turn = 3; // died this very turn (resolution not yet passed) — not resting yet
  assert.equal(canChangeJobNow(s, 'p3', 'medic').ok, false);
});

test('job change: own fortress only, limited count, composition kept', () => {
  const s = stdGame();
  assert.equal(canChangeJobNow(s, 'p3', 'medic').ok, true);
  assert.equal(canChangeJobNow(s, 'p0', 'miner').ok, false); // sole guard
  place(s, 'p3', 'mine');
  assert.equal(canChangeJobNow(s, 'p3', 'medic').ok, false);
  place(s, 'p3', 'F_duck');
  s.players.p3.jobChangesLeft = 0;
  const r = canChangeJobNow(s, 'p3', 'medic');
  assert.equal(r.ok, false);
  assert.match(r.reason, /3/);
});

test('legalActions only contains actions that validate', () => {
  const s = stdGame();
  place(s, 'p1', 'mine'); place(s, 'p7', 'mine'); place(s, 'p2', 'F_hamster');
  for (const id of Object.keys(s.players)) {
    const acts = legalActions(s, id);
    assert.ok(acts.some(a => a.type === 'wait'));
    for (const a of acts) assert.ok(validateAction(s, id, a).ok, `${id} ${JSON.stringify(a)}`);
  }
  assert.ok(legalActions(s, 'p1').some(a => a.type === 'mine'));
  assert.ok(legalActions(s, 'p1').some(a => a.type === 'attack' && a.target === 'p7'));
  assert.ok(legalActions(s, 'p2').some(a => a.type === 'raid' && a.vault === 'B'));
});
