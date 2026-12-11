// Runs a HostController in Node against the local Firebase emulator.
import firebase from 'firebase/compat/app';
import 'firebase/compat/auth';
import 'firebase/compat/database';
import { makeFirebaseDb } from '../../js/net/db.js';
import { HostController } from '../../js/host/controller.js';
import { makeRng } from '../../js/engine/rng.js';
import { EMULATOR_CONFIG } from '../../js/config.js';

export async function startNodeHost({ test = true, roster, settings = {}, base = 'http://127.0.0.1:8080/index.html' } = {}) {
  const db = await makeFirebaseDb(EMULATOR_CONFIG, { emulator: true, fb: firebase });
  const { gid, hk } = await HostController.createGame(db, { test });
  const c = new HostController(db, gid, makeRng(42), { baseUrl: base });
  await c.load();
  const TEAMS = ['duck', 'hamster', 'squid'];
  const KO = { duck: '오리', hamster: '햄스터', squid: '오징어' };
  const list = roster || TEAMS.flatMap(t => [1, 2, 3, 4, 5].map(i => ({ name: `${KO[t]}${i}`, team: t, bot: true })));
  const links = await c.setRoster(list);
  if (Object.keys(settings).length) await c.setSettings(settings);
  const timer = setInterval(() => c.tick(), 200);
  const playerUrl = pk => `${base}?emu=1&g=${gid}&k=${pk}`;
  return { db, c, gid, hk, links, playerUrl, stop: () => { clearInterval(timer); c.stop(); } };
}
