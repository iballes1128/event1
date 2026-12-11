import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';

let env;
const G = 'games/g1';
const HK = 'hostsecret123';

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-fortress',
    database: { rules: readFileSync('database.rules.json', 'utf8'), host: '127.0.0.1', port: 9000 },
  });
});
after(async () => { await env.cleanup(); });

beforeEach(async () => {
  await env.clearDatabase();
  await env.withSecurityRulesDisabled(async ctx => {
    await ctx.database().ref(G).set({
      meta: { created: 1, test: false },
      hostKeys: { [HK]: true },
      hosts: { hostUid: HK },
      playerKeys: { pkA: { name: '반달', team: 'duck', tk: 'tkDuck' }, pkB: { name: '빠곰', team: 'hamster', tk: 'tkHam' } },
      who: { uidA: 'pkA', uidB: 'pkB' },
      host: { state: { secret: 1 } },
      pub: { phase: 'turn', turn: 1 },
      pv: { pkA: { name: '반달', tk: 'tkDuck' }, pkB: { name: '빠곰', tk: 'tkHam' } },
      tv: { tkDuck: { x: 1 }, tkHam: { x: 2 } },
      me: { pkA: { x: 1 } },
      act: { pkB: { type: 'wait' } },
    });
  });
});

const db = uid => env.authenticatedContext(uid).database();
const anon = () => env.unauthenticatedContext().database();

test('player cannot read host state, playerKeys, other act, or games root', async () => {
  const a = db('uidA');
  await assertFails(a.ref(`${G}/host`).get());
  await assertFails(a.ref(`${G}/playerKeys`).get());
  await assertFails(a.ref(`${G}/act/pkB`).get());
  await assertFails(a.ref(G).get());
  await assertFails(a.ref('games').get());
  await assertFails(a.ref(`${G}/who`).get());
});

test('host can read everything under the game', async () => {
  const h = db('hostUid');
  await assertSucceeds(h.ref(`${G}/host`).get());
  await assertSucceeds(h.ref(`${G}/playerKeys`).get());
  await assertSucceeds(h.ref(`${G}/act`).get());
  await assertSucceeds(h.ref(`${G}/tv/tkHam`).set({ y: 1 }));
});

test('player can read own pv and own team tv, cannot list tv/ or pv/', async () => {
  const a = db('uidA');
  await assertSucceeds(a.ref(`${G}/pv/pkA`).get());
  await assertSucceeds(a.ref(`${G}/tv/tkDuck`).get());
  await assertSucceeds(a.ref(`${G}/pub`).get());
  await assertSucceeds(a.ref(`${G}/meta`).get());
  await assertFails(a.ref(`${G}/tv`).get());
  await assertFails(a.ref(`${G}/pv`).get());
  await assertFails(a.ref(`${G}/tv/tkHam`).set({ z: 1 }));
  await assertFails(a.ref(`${G}/pub`).set({ phase: 'ended' }));
});

test('player can write own act only during turn phase', async () => {
  const a = db('uidA');
  await assertSucceeds(a.ref(`${G}/act/pkA`).set({ type: 'wait' }));
  await env.withSecurityRulesDisabled(c => c.database().ref(`${G}/pub/phase`).set('result'));
  await assertFails(a.ref(`${G}/act/pkA`).set({ type: 'move', to: 'mine' }));
});

test('player cannot write act for another pk', async () => {
  await assertFails(db('uidA').ref(`${G}/act/pkB`).set({ type: 'wait' }));
  await assertFails(anon().ref(`${G}/act/pkA`).set({ type: 'wait' }));
});

test('who/{uid} rejected for unknown pk or other uid', async () => {
  await assertSucceeds(db('uidNew').ref(`${G}/who/uidNew`).set('pkA'));
  await assertFails(db('uidNew2').ref(`${G}/who/uidNew2`).set('guess'));
  await assertFails(db('uidNew3').ref(`${G}/who/uidA`).set('pkA'));
});

test('job requests and presence only for own pk', async () => {
  const a = db('uidA');
  await assertSucceeds(a.ref(`${G}/req/pkA`).push({ type: 'job', job: 'thief' }));
  await assertFails(a.ref(`${G}/req/pkB`).push({ type: 'job', job: 'thief' }));
  await assertSucceeds(a.ref(`${G}/presence/pkA`).set(123));
  await assertFails(a.ref(`${G}/req`).get());
});

test('chat/all name spoofing rejected; host may post as 진행자', async () => {
  const a = db('uidA');
  await assertSucceeds(a.ref(`${G}/chat/all`).push({ uid: 'uidA', name: '반달', text: '안녕', ts: 1 }));
  await assertFails(a.ref(`${G}/chat/all`).push({ uid: 'uidA', name: '빠곰', text: '사칭', ts: 1 }));
  await assertFails(a.ref(`${G}/chat/all`).push({ uid: 'uidA', name: '반달', text: '', ts: 1 }));
  await assertFails(a.ref(`${G}/chat/all`).push({ uid: 'uidA', name: '반달', text: 'x'.repeat(201), ts: 1 }));
  await assertSucceeds(db('hostUid').ref(`${G}/chat/all`).push({ uid: 'hostUid', name: '진행자', text: '시작해요', ts: 1 }));
  await assertSucceeds(anon().ref(`${G}/chat/all`).get());
});

test('team chat write rejected for other team tk, readable only by exact tk', async () => {
  const a = db('uidA');
  await assertSucceeds(a.ref(`${G}/chat/team/tkDuck`).push({ uid: 'uidA', name: '반달', text: '광산 가자', ts: 1 }));
  await assertFails(a.ref(`${G}/chat/team/tkHam`).push({ uid: 'uidA', name: '반달', text: '몰래', ts: 1 }));
  await assertFails(a.ref(`${G}/chat/team`).get());
  await assertSucceeds(db('hostUid').ref(`${G}/chat/team/tkHam`).push({ uid: 'hostUid', name: '진행자', text: '공지', ts: 1 }));
});

test('creating a new game works once; second meta write rejected', async () => {
  const u = db('newHost');
  await assertSucceeds(u.ref('games/g2').update({
    meta: { created: 1, test: true }, [`hostKeys/hk2`]: true, [`hosts/newHost`]: 'hk2',
  }));
  await assertSucceeds(u.ref('games/g2/host').set({ ok: 1 }));
  const other = db('intruder');
  await assertFails(other.ref('games/g2/meta').set({ created: 2 }));
  await assertFails(other.ref('games/g2/hostKeys/mine').set(true));
  await assertFails(other.ref('games/g2/hosts/intruder').set('guess'));
  await assertSucceeds(db('secondDevice').ref('games/g2/hosts/secondDevice').set('hk2'));
});
