import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMemoryDb, randomKey, paths } from '../../js/net/db.js';

test('memory db get/set/update/remove', async () => {
  const db = makeMemoryDb(() => 1000);
  await db.set('a/b', { c: 1 });
  assert.deepEqual(await db.get('a'), { b: { c: 1 } });
  await db.update('a', { 'b/d': 2, 'e': 3 });
  assert.deepEqual(await db.get('a'), { b: { c: 1, d: 2 }, e: 3 });
  await db.update('a', { 'b/c': null });
  assert.deepEqual(await db.get('a/b'), { d: 2 });
  await db.remove('a/b');
  assert.equal(await db.get('a/b'), null);
  assert.equal(db.now(), 1000);
});

test('memory db values are copies', async () => {
  const db = makeMemoryDb(() => 0);
  const v = { x: 1 };
  await db.set('k', v);
  v.x = 2;
  assert.equal((await db.get('k')).x, 1);
});

test('memory db on fires for writes above and below', async () => {
  const db = makeMemoryDb(() => 0);
  const seen = [];
  const off = db.on('g/pub', v => seen.push(v));
  await db.set('g/pub/phase', 'turn');
  await db.update('g', { 'pub/turn': 2 });
  await db.set('g/other', 1);
  off();
  await db.set('g/pub/phase', 'x');
  assert.deepEqual(seen, [null, { phase: 'turn' }, { phase: 'turn', turn: 2 }]);
});

test('push creates ordered unique keys', async () => {
  const db = makeMemoryDb(() => 0);
  const k1 = await db.push('l', 1), k2 = await db.push('l', 2);
  assert.notEqual(k1, k2);
  assert.deepEqual(Object.values(await db.get('l')), [1, 2]);
});

test('randomKey and paths', () => {
  const k = randomKey();
  assert.match(k, /^[A-Za-z0-9]{12}$/);
  assert.notEqual(randomKey(), k);
  const p = paths('g1');
  assert.equal(p.tv('tk'), 'games/g1/tv/tk');
  assert.equal(p.act('pk'), 'games/g1/act/pk');
  assert.equal(p.chatTeam('tk'), 'games/g1/chat/team/tk');
});

test('memory db rejects undefined values like Firebase', async () => {
  const db = makeMemoryDb(() => 0);
  await assert.rejects(() => db.set('a', { x: undefined }), /undefined/);
  await assert.rejects(() => db.update('a', { 'b': { y: [1, undefined] } }), /undefined/);
});
