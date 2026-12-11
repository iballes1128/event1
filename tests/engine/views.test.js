import { test } from 'node:test';
import assert from 'node:assert/strict';
import { teamView, teamEvents, personalEvents, publicView, stateFromView, teamOfMap } from '../../js/engine/views.js';
import { resolveTurn } from '../../js/engine/turn.js';
import { legalActions, validateAction, visibleEnemyIds } from '../../js/engine/actions.js';
import { autoAssign } from '../../js/engine/jobs.js';
import { createGame, setJob, teamPlayers } from '../../js/engine/state.js';
import { makeRng, pick } from '../../js/engine/rng.js';
import { stdGame, place, roster15 } from './helpers.js';

const run = (s, acts, seed = 1) => resolveTurn(s, acts, makeRng(seed));

test('teamView never contains enemy hp, wallet, cd, or action', () => {
  const s = stdGame();
  place(s, 'p1', 'mine'); place(s, 'p7', 'mine');
  const v = teamView(s, 'duck');
  assert.equal(v.enemies.length, 1);
  for (const e of v.enemies) assert.deepEqual(Object.keys(e).sort(), ['id', 'job', 'loc', 'name', 'team']);
  assert.equal(v.members.length, 5);
  assert.equal(v.members[0].hp, 7);
});

test('enemy at location with no teammate is not visible', () => {
  const s = stdGame();
  place(s, 'p7', 'mine');
  assert.ok(!teamView(s, 'duck').enemies.some(e => e.id === 'p7'));
});

test('stealthed enemy hidden; stealthed teammate still in members', () => {
  const s = stdGame();
  place(s, 'p1', 'mine'); place(s, 'p7', 'mine');
  s.players.p7.stealth = true;
  assert.equal(teamView(s, 'duck').enemies.length, 0);
  assert.ok(teamView(s, 'hamster').members.some(m => m.id === 'p7' && m.stealth));
});

test('enemy bombs never appear in teamView', () => {
  const s = stdGame();
  s.bombs.push({ id: 1, loc: 'mine', team: 'hamster', owner: 'p9', explodeTurn: 3 });
  assert.equal(teamView(s, 'duck').bombs.length, 0);
  assert.deepEqual(teamView(s, 'hamster').bombs, [{ loc: 'mine', explodeTurn: 3 }]);
});

test('teamEvents hides stealth actor as null for other teams only', () => {
  const s = stdGame();
  place(s, 'p1', 'mine'); place(s, 'p7', 'mine');
  s.players.p1.stealth = true;
  const ev = [{ kind: 'attack', actor: 'p1', target: 'p7', loc: 'mine', witnesses: ['duck', 'hamster'], stealthActor: true }];
  const tm = teamOfMap(s);
  assert.equal(teamEvents(ev, 'hamster', tm)[0].actor, null);
  assert.equal(teamEvents(ev, 'duck', tm)[0].actor, 'p1');
  assert.equal(personalEvents(ev, 'p7', tm)[0].actor, null);
});

test('kill in a place we are not at is not shown to us', () => {
  const s = stdGame();
  place(s, 'p2', 'mine'); place(s, 'p7', 'mine');
  s.players.p7.hp = 1;
  const { state, events } = run(s, { p2: { type: 'attack', target: 'p7' } });
  const sq = teamEvents(events, 'squid', teamOfMap(state));
  assert.ok(!sq.some(e => e.kind === 'death' || e.kind === 'attack'));
  assert.ok(teamEvents(events, 'hamster', teamOfMap(state)).some(e => e.kind === 'death'));
});

test('vaultRobbed visible to all teams without actor', () => {
  const s = stdGame();
  place(s, 'p2', 'F_hamster');
  const { state, events } = run(s, { p2: { type: 'raid', team: 'hamster', vault: 'A' } });
  const sq = teamEvents(events, 'squid', teamOfMap(state));
  assert.equal(sq.length, 1);
  assert.equal(sq[0].kind, 'vaultRobbed');
  assert.equal(sq[0].actor, undefined);
});

test('publicView has scores only', () => {
  const s = stdGame();
  s.vaults.duck.A = 70;
  assert.deepEqual(publicView(s), { turn: 1, scores: { duck: 120, hamster: 100, squid: 100 } });
});

test('stateFromView supports validation of the same actions', () => {
  const s = stdGame();
  place(s, 'p1', 'mine'); place(s, 'p7', 'mine'); place(s, 'p2', 'F_hamster');
  const pseudo = stateFromView(teamView(s, 'duck'));
  for (const id of ['p0', 'p1', 'p2', 'p3', 'p4']) {
    assert.deepEqual(legalActions(pseudo, id), legalActions(s, id), id);
  }
});

test('fuzz: team views only expose visible enemies with public fields', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const rng = makeRng(seed);
    let s = createGame(roster15());
    for (const t of ['duck', 'hamster', 'squid']) {
      const a = autoAssign(teamPlayers(s, t), rng);
      for (const [id, job] of Object.entries(a)) setJob(s, id, job);
    }
    for (let turn = 0; turn < 10; turn++) {
      const acts = {};
      for (const id of Object.keys(s.players)) {
        const la = legalActions(s, id);
        if (la.length) acts[id] = pick(rng, la);
      }
      s = resolveTurn(s, acts, rng).state;
      for (const team of ['duck', 'hamster', 'squid']) {
        const v = teamView(s, team);
        assert.deepEqual(new Set(v.enemies.map(e => e.id)), new Set(visibleEnemyIds(s, team)));
        for (const e of v.enemies) assert.equal('hp' in e, false);
        for (const m of v.members) assert.equal(m.team, team);
        for (const b of v.bombs) assert.ok(s.bombs.some(x => x.team === team && x.loc === b.loc));
      }
    }
  }
});
