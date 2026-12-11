import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatEvent, formatPersonal } from '../../js/engine/format.js';

const names = { a: '빠곰', b: '반달' };

test('formatEvent uses 누군가 for null actor', () => {
  assert.equal(formatEvent({ kind: 'attack', actor: null, target: 'b', amount: 3 }, names), '⚔️ 누군가 → 반달 공격 (−3)');
  assert.equal(formatEvent({ kind: 'attack', actor: 'a', target: 'b', amount: 1.5 }, names), '⚔️ 빠곰 → 반달 공격 (−1.5)');
});

test('formatEvent public and misc texts', () => {
  assert.equal(formatEvent({ kind: 'vaultRobbed', team: 'duck', vault: 'A', amount: 10 }, names), '🚨 오리 금고 A가 털렸어요 (−10)');
  assert.equal(formatEvent({ kind: 'deposit', actor: 'b', vault: 'B', amount: 12 }, names), '🏦 반달 입금 +12 (금고 B)');
  assert.equal(formatEvent({ kind: 'bombExplode', loc: 'mine' }, names), '💥 광산에서 폭탄이 터졌어요');
  assert.equal(formatEvent({ kind: 'move', actor: 'a', from: 'F_duck', to: 'mine' }, names), '🏃 빠곰 오리요새 → 광산');
});

test('every known kind formats to a non-empty string', () => {
  const kinds = ['move', 'wait', 'attack', 'attackMiss', 'death', 'suicideHit', 'mine', 'raid', 'raidBlocked', 'raidFail',
    'coinTransfer', 'coinLost', 'deposit', 'bombPlaced', 'bombExplode', 'bombHit', 'heal', 'healFail', 'shieldOn',
    'shieldAbsorb', 'bind', 'bound', 'stealth', 'respawn', 'actionFailed', 'jobChanged', 'vaultRobbed', 'guardOn', 'selfdestructReady'];
  for (const kind of kinds) {
    const s = formatEvent({ kind, actor: 'a', target: 'b', amount: 2, team: 'duck', vault: 'A', loc: 'mine', to: 'mine', from: 'tA', reason: '이유', job: 'thief' }, names);
    assert.ok(s && !s.includes('undefined'), `${kind}: ${s}`);
  }
});

test('formatPersonal speaks from my point of view', () => {
  assert.equal(formatPersonal({ kind: 'attack', actor: 'a', target: 'b', amount: 3 }, 'b', names), '⚔️ 빠곰에게 공격당했어요 (−3)');
  assert.equal(formatPersonal({ kind: 'bind', actor: null, target: 'b' }, 'b', names), '🔒 누군가에게 속박당했어요');
  assert.equal(formatPersonal({ kind: 'deposit', actor: 'b', amount: 12, vault: 'A' }, 'b', names), '💰 입금 +12');
  assert.equal(formatPersonal({ kind: 'death', actor: 'a', target: 'b' }, 'b', names), '💀 빠곰에게 쓰러졌어요');
});
