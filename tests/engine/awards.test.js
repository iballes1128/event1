import { test } from 'node:test';
import assert from 'node:assert/strict';
import { awards } from '../../js/engine/awards.js';
import { stdGame } from './helpers.js';

test('awards picks max and ties; zero means no winner', () => {
  const s = stdGame();
  s.stats.p2.stolen = 20; s.stats.p6.stolen = 20; s.stats.p1.mined = 9;
  const a = Object.fromEntries(awards(s).map(x => [x.key, x]));
  assert.deepEqual(new Set(a.stolen.ids), new Set(['p2', 'p6']));
  assert.equal(a.stolen.value, 20);
  assert.equal(a.stolen.label, '💰 약탈왕');
  assert.deepEqual(a.mined.ids, ['p1']);
  assert.deepEqual(a.kills.ids, []);
  assert.deepEqual(awards(s).map(x => x.key), ['stolen', 'mined', 'kills', 'blocks', 'deposited']);
  assert.equal(a.deposited.label, '🏦 배달왕');
});
