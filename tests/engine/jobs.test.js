import { test } from 'node:test';
import assert from 'node:assert/strict';
import { availableJobs, autoAssign, compositionError, canChangeJobTo, teamJobCounts } from '../../js/engine/jobs.js';
import { makeRng } from '../../js/engine/rng.js';

const mk = (id, job = null) => ({ id, team: 'duck', job });

test('teamJobCounts counts assigned jobs only', () => {
  assert.deepEqual(teamJobCounts([mk('a', 'guard'), mk('b'), mk('c', 'guard')]), { guard: 2 });
});

test('only one guard per team', () => {
  const t = [mk('a', 'guard'), mk('b'), mk('c'), mk('d')];
  assert.ok(!availableJobs(t, 'b').includes('guard'));
});

test('availableJobs blocks support when required slots would be lost', () => {
  const t = [mk('a', 'medic'), mk('b'), mk('c'), mk('d')];
  assert.deepEqual(new Set(availableJobs(t, 'b')), new Set(['guard', 'miner', 'thief']));
});

test('same support job at most once, support total at most 2', () => {
  const t = [mk('a', 'medic'), mk('b'), mk('c'), mk('d'), mk('e'), mk('f')];
  assert.ok(!availableJobs(t, 'b').includes('medic'));
  const t2 = [mk('a', 'medic'), mk('b', 'bomber'), mk('c'), mk('d'), mk('e'), mk('f')];
  const av = availableJobs(t2, 'c');
  assert.ok(!av.includes('strategist') && !av.includes('medic') && !av.includes('bomber'));
});

test('player re-picking keeps own current job available', () => {
  const t = [mk('a', 'guard'), mk('b'), mk('c'), mk('d')];
  assert.ok(availableJobs(t, 'a').includes('guard'));
});

test('autoAssign fills required first and yields valid composition', () => {
  for (let s = 1; s <= 50; s++) for (const n of [3, 4, 5, 6, 7]) {
    const t = Array.from({ length: n }, (_, i) => mk('p' + i));
    const a = autoAssign(t, makeRng(s));
    const done = t.map(p => ({ ...p, job: a[p.id] }));
    assert.equal(compositionError(done), null, `seed ${s} n ${n}: ${JSON.stringify(a)}`);
  }
});

test('autoAssign keeps existing picks', () => {
  const t = [mk('a', 'strategist'), mk('b'), mk('c'), mk('d')];
  const a = autoAssign(t, makeRng(3));
  assert.equal(a.a, undefined);
  assert.equal(compositionError(t.map(p => ({ ...p, job: p.job || a[p.id] }))), null);
});

test('compositionError rejects 2 players, 8 players and missing required', () => {
  assert.match(compositionError([mk('a', 'guard'), mk('b', 'miner')]), /3/);
  const eight = ['guard', 'miner', 'miner', 'thief', 'thief', 'medic', 'bomber', 'miner'].map((j, i) => mk('p' + i, j));
  assert.match(compositionError(eight), /7/);
  assert.match(compositionError([mk('a', 'guard'), mk('b', 'miner'), mk('c', 'miner')]), /도적/);
});

test('sole guard cannot change away', () => {
  const t = [mk('a', 'guard'), mk('b', 'miner'), mk('c', 'thief')];
  assert.equal(canChangeJobTo(t, 'a', 'miner'), false);
  assert.equal(canChangeJobTo(t, 'b', 'thief'), false);
  const t4 = [mk('a', 'guard'), mk('b', 'miner'), mk('c', 'thief'), mk('d', 'miner')];
  assert.equal(canChangeJobTo(t4, 'b', 'thief'), true);
});
