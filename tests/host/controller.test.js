import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HostController } from '../../js/host/controller.js';
import { makeMemoryDb, paths } from '../../js/net/db.js';
import { makeRng } from '../../js/engine/rng.js';

const TEAMS = ['duck', 'hamster', 'squid'];
const roster = () => TEAMS.flatMap(t => [1, 2, 3, 4, 5].map(i => ({ name: `${t}${i}`, team: t })));

async function setup(opts = {}) {
  let now = 1_000_000;
  const clock = { get: () => now, add: ms => { now += ms; } };
  const db = makeMemoryDb(() => now);
  const { gid, hk } = await HostController.createGame(db, { test: !!opts.test });
  const c = new HostController(db, gid, makeRng(1), { baseUrl: 'https://x.test/' });
  await c.load();
  const links = await c.setRoster(opts.roster || roster());
  return { db, gid, hk, c, clock, links, P: paths(gid) };
}

const pkOf = (links, name) => links.find(l => l.name === name).pk;

test('setRoster returns personal links and writes pv', async () => {
  const { db, links, P } = await setup();
  assert.equal(links.length, 15);
  assert.match(links[0].link, /^https:\/\/x\.test\/\?g=.+&k=.+/);
  const pv = await db.get(P.pv(links[0].pk));
  assert.equal(pv.name, links[0].name);
  assert.ok(pv.tk && pv.pid);
  assert.notEqual(pv.pid, links[0].pk);
});

test('setRoster rejects invalid roster', async () => {
  const { c } = await setup();
  await assert.rejects(() => c.setRoster(roster().slice(3)), /오리|duck|인원/);
});

test('full flow lobby→jobs→turn1→result→turn2 with fake clock', async () => {
  const { db, c, clock, P } = await setup();
  assert.equal((await db.get(P.pub)).phase, 'lobby');
  await c.startJobs();
  assert.equal((await db.get(P.pub)).phase, 'jobs');
  clock.add(120_000); await c.tick();
  let pub = await db.get(P.pub);
  assert.equal(pub.phase, 'turn');
  assert.equal(pub.turn, 1);
  assert.equal(pub.deadline, clock.get() + 120_000);
  clock.add(120_000); await c.tick();
  pub = await db.get(P.pub);
  assert.equal(pub.phase, 'result');
  clock.add(20_000); await c.tick();
  pub = await db.get(P.pub);
  assert.equal(pub.phase, 'turn');
  assert.equal(pub.turn, 2);
});

test('unpicked players auto-assigned when job timer ends; picks respected', async () => {
  const { db, c, clock, links, P } = await setup();
  await c.startJobs();
  const pk = pkOf(links, 'duck1');
  await db.push(P.req(pk), { type: 'job', job: 'strategist' });
  await c.drain();
  const pv = await db.get(P.pv(pk));
  let tv = await db.get(P.tv(pv.tk));
  assert.equal(tv.picks.find(x => x.pid === pv.pid).job, 'strategist');
  clock.add(120_000); await c.tick();
  tv = await db.get(P.tv(pv.tk));
  assert.ok(tv.view.members.every(m => m.job));
  assert.equal(tv.view.members.find(m => m.id === pv.pid).job, 'strategist');
});

test('invalid job pick is rejected with a notice', async () => {
  const { db, c, links, P } = await setup();
  await c.startJobs();
  await db.push(P.req(pkOf(links, 'duck1')), { type: 'job', job: 'guard' });
  await db.push(P.req(pkOf(links, 'duck2')), { type: 'job', job: 'guard' });
  await c.drain();
  const me = await db.get(P.me(pkOf(links, 'duck2')));
  assert.match(me.notice.text, /고를 수 없/);
  assert.equal(await db.get(P.req(pkOf(links, 'duck2'))), null);
});

async function toTurn1(s) {
  await s.c.startJobs();
  s.clock.add(120_000); await s.c.tick();
}

test('reservation read at deadline; missing = wait; act cleared after', async () => {
  const s = await setup();
  await toTurn1(s);
  const pk = pkOf(s.links, 'duck1');
  await s.db.set(s.P.act(pk), { type: 'move', to: 'mine' });
  s.clock.add(120_000); await s.c.tick();
  const pv = await s.db.get(s.P.pv(pk));
  const tv = await s.db.get(s.P.tv(pv.tk));
  assert.equal(tv.view.members.find(m => m.id === pv.pid).loc, 'mine');
  assert.equal(await s.db.get(s.P.act()), null);
  assert.ok(tv.events.some(e => e.kind === 'move'));
});

test('teammates see each others reservation; other teams do not', async () => {
  const s = await setup();
  await toTurn1(s);
  const pk = pkOf(s.links, 'duck1');
  await s.db.set(s.P.act(pk), { type: 'move', to: 'mine' });
  await s.c.drain();
  const pv = await s.db.get(s.P.pv(pk));
  assert.deepEqual((await s.db.get(s.P.tv(pv.tk))).acts[pv.pid], { type: 'move', to: 'mine' });
  const other = await s.db.get(s.P.pv(pkOf(s.links, 'squid1')));
  assert.equal((await s.db.get(s.P.tv(other.tk))).acts?.[pv.pid], undefined);
});

test('pause freezes deadline; resume restores remaining time', async () => {
  const s = await setup();
  await toTurn1(s);
  s.clock.add(30_000);
  await s.c.pause();
  s.clock.add(500_000); await s.c.tick();
  assert.equal((await s.db.get(s.P.pub)).phase, 'turn');
  await s.c.resume();
  assert.equal((await s.db.get(s.P.pub)).deadline, s.clock.get() + 90_000);
});

test('test_resume_after_reload_does_not_double_resolve', async () => {
  const s = await setup();
  await toTurn1(s);
  s.clock.add(120_000);
  await s.c.tick();
  const b = new HostController(s.db, s.gid, makeRng(2), { baseUrl: 'https://x.test/' });
  await b.load();
  await b.tick();
  const host = await s.db.get(s.P.host);
  assert.equal(host.state.turn, 2);
  assert.equal(host.lastResolvedTurn, 1);
  await s.c.tick();
  assert.equal(s.c.active, false);
});

test('job change request during turn consumes one of 3 and applies immediately', async () => {
  const s = await setup();
  await toTurn1(s);
  const host = await s.db.get(s.P.host);
  const team = Object.values(host.state.players).filter(p => p.team === 'duck');
  const sup = team.find(p => ['bomber', 'medic', 'strategist'].includes(p.job)) || team.find(p => p.job === 'miner' && team.filter(x => x.job === 'miner').length > 1) || team.find(p => p.job === 'thief' && team.filter(x => x.job === 'thief').length > 1);
  const pk = Object.entries(host.roster).find(([, r]) => r.pid === sup.id)[0];
  const counts = j => team.filter(p => p.job === j).length;
  const target = ['miner', 'thief'].find(j => counts(j) < 2 && j !== sup.job);
  await s.db.push(s.P.req(pk), { type: 'job', job: target });
  await s.c.drain();
  const after = (await s.db.get(s.P.host)).state.players[sup.id];
  assert.equal(after.job, target);
  assert.equal(after.jobChangesLeft, 2);
});

test('job change request rejected when not in own fortress; notice written', async () => {
  const s = await setup();
  await toTurn1(s);
  const pk = pkOf(s.links, 'duck1');
  await s.db.set(s.P.act(pk), { type: 'move', to: 'mine' });
  s.clock.add(120_000); await s.c.tick();
  s.clock.add(20_000); await s.c.tick();
  const pv = await s.db.get(s.P.pv(pk));
  const cur = (await s.db.get(s.P.host)).state.players[pv.pid].job;
  const other = ['guard', 'miner', 'thief', 'bomber', 'medic', 'strategist'].find(j => j !== cur);
  await s.db.push(s.P.req(pk), { type: 'job', job: other });
  await s.c.drain();
  assert.match((await s.db.get(s.P.me(pk))).notice.text, /요새/);
});

test('after last turn phase becomes ended with winners and awards', async () => {
  const s = await setup();
  await s.c.setSettings({ turns: 2 });
  await toTurn1(s);
  for (let i = 0; i < 2; i++) { s.clock.add(120_000); await s.c.tick(); s.clock.add(20_000); await s.c.tick(); }
  const pub = await s.db.get(s.P.pub);
  assert.equal(pub.phase, 'ended');
  assert.deepEqual(new Set(pub.final.winners), new Set(TEAMS));
  assert.equal(pub.final.awards.length, 5);
});

test('settings cannot change after lobby', async () => {
  const s = await setup();
  await s.c.startJobs();
  await assert.rejects(() => s.c.setSettings({ turns: 3 }));
});

test('test game bots act on their own', async () => {
  const s = await setup({ test: true, roster: roster().map(r => ({ ...r, bot: true })) });
  await toTurn1(s);
  s.clock.add(120_000); await s.c.tick();
  const host = await s.db.get(s.P.host);
  assert.ok(host.events.filter(e => e.kind !== 'vaultRobbed').length > 0);
});

test('tv for duck never contains other teams private fields after publish', async () => {
  const s = await setup();
  await toTurn1(s);
  const pv = await s.db.get(s.P.pv(pkOf(s.links, 'duck1')));
  const tv = await s.db.get(s.P.tv(pv.tk));
  const json = JSON.stringify(tv);
  for (const m of tv.view.members) assert.equal(m.team, 'duck');
  for (const e of tv.view.enemies || []) assert.equal('hp' in e, false);
  const host = await s.db.get(s.P.host);
  for (const pk of Object.keys(host.roster)) assert.ok(!json.includes(pk), 'no personal keys in team view');
});

test('pub carries public name map for event text', async () => {
  const s = await setup();
  await toTurn1(s);
  const pub = await s.db.get(s.P.pub);
  const pv = await s.db.get(s.P.pv(pkOf(s.links, 'squid3')));
  assert.deepEqual(pub.names[pv.pid], { name: 'squid3', team: 'squid' });
});

test('links join correctly when baseUrl already has a query', async () => {
  const s = await setup();
  s.c.baseUrl = 'http://h/index.html?emu=1';
  assert.match(s.c.link('abc'), /^http:\/\/h\/index\.html\?emu=1&g=.+&k=abc$/);
});
