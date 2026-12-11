import { test } from 'node:test';
import assert from 'node:assert/strict';
import { neighbors, canMove } from '../../js/engine/map.js';
import { makeRng, rngInt } from '../../js/engine/rng.js';

test('fortress connects to mine and its two tunnels', () => {
  assert.deepEqual(new Set(neighbors('F_duck')), new Set(['mine', 'tA', 'tB']));
  assert.deepEqual(new Set(neighbors('F_squid')), new Set(['mine', 'tA', 'tC']));
  assert.deepEqual(new Set(neighbors('F_hamster')), new Set(['mine', 'tB', 'tC']));
});

test('tunnel only reaches its two fortresses', () => {
  assert.equal(canMove('tA', 'F_hamster'), false);
  assert.equal(canMove('tA', 'F_squid'), true);
  assert.equal(canMove('tA', 'tB'), false);
  assert.equal(canMove('mine', 'tA'), false);
  assert.equal(canMove('F_duck', 'F_squid'), false);
  assert.equal(canMove('mine', 'mine'), false);
});

test('rng is deterministic per seed', () => {
  const a = makeRng(7), b = makeRng(7);
  assert.equal(a(), b());
  const r = makeRng(1);
  const seen = new Set();
  for (let i = 0; i < 200; i++) {
    const v = rngInt(r, 1, 3);
    assert.ok(v >= 1 && v <= 3);
    seen.add(v);
  }
  assert.equal(seen.size, 3);
});
