import { TEAMS, DEFAULT_SETTINGS, JOBS } from '../engine/constants.js';
import { createGame, rosterError, setJob, teamPlayers } from '../engine/state.js';
import { availableJobs, autoAssign } from '../engine/jobs.js';
import { canChangeJobNow } from '../engine/actions.js';
import { resolveTurn, isGameOver, winners, teamTotals } from '../engine/turn.js';
import { teamView, teamEvents, personalEvents, teamOfMap } from '../engine/views.js';
import { awards } from '../engine/awards.js';
import { botAction } from '../engine/bots.js';
import { paths, randomKey } from '../net/db.js';

// Firebase rejects undefined; JSON round-trip drops undefined fields.
const toDb = v => JSON.parse(JSON.stringify(v));

const TEST_SETTINGS = { turnSec: 20, resultSec: 5, jobPickSec: 15 };
const ONLINE_MS = 70_000;
const LOG_LIMIT = 300;

export class HostController {
  static async createGame(db, { test = false } = {}) {
    const gid = randomKey(10);
    const hk = randomKey(16);
    await db.update(`games/${gid}`, {
      meta: { created: db.now(), test },
      [`hostKeys/${hk}`]: true,
      [`hosts/${db.uid}`]: hk,
    });
    const doc = {
      phase: 'lobby', test, settings: { ...DEFAULT_SETTINGS, ...(test ? TEST_SETTINGS : {}) },
      roster: {}, teamKeys: Object.fromEntries(TEAMS.map(t => [t, randomKey(14)])),
      state: null, events: [], log: [], lastResolvedTurn: 0, deadline: null, paused: false, remainingMs: null,
    };
    await db.set(paths(gid).host, doc);
    await db.set(paths(gid).pub, { phase: 'lobby', test, lobby: [] });
    return { gid, hk };
  }

  constructor(db, gid, rng, { baseUrl = '' } = {}) {
    this.db = db;
    this.gid = gid;
    this.P = paths(gid);
    this.rng = rng;
    this.baseUrl = baseUrl;
    this.id = randomKey(8);
    this.active = false;
    this.acts = {};
    this.presence = {};
    this.queue = Promise.resolve();
    this.listeners = [];
    this.onChange = () => {};
  }

  async load() {
    this.doc = await this.db.get(this.P.host);
    if (!this.doc) throw new Error('게임을 찾을 수 없어요');
    this.doc.roster ||= {};
    this.doc.events ||= [];
    this.doc.log ||= [];
    this.doc.leader = this.id;
    await this.db.set(`${this.P.host}/leader`, this.id);
    this.active = true;
    this.listeners.push(
      this.db.on(`${this.P.host}/leader`, v => { this.active = v === this.id; this.onChange(); }),
      this.db.on(this.P.act(), v => { this.acts = v || {}; this.enqueue(() => this.publishActs()); }),
      this.db.on(this.P.req(), v => { if (v) this.enqueue(() => this.handleRequests(v)); }),
      this.db.on(this.P.presence(), v => { this.presence = v || {}; this.enqueue(() => this.publishLobby()); }),
    );
    return this.doc;
  }

  stop() { for (const off of this.listeners) off(); this.listeners = []; }

  enqueue(fn) {
    this.queue = this.queue.then(fn).catch(err => console.error(err));
    return this.queue;
  }

  drain() { return this.enqueue(() => {}); }

  get phase() { return this.doc.phase; }

  pidToPk() {
    return Object.fromEntries(Object.entries(this.doc.roster).map(([pk, r]) => [r.pid, pk]));
  }

  link(pk) {
    const sep = this.baseUrl.includes('?') ? '&' : '?';
    return `${this.baseUrl}${sep}g=${this.gid}&k=${pk}`;
  }

  links() {
    return Object.entries(this.doc.roster).map(([pk, r]) => ({ pk, name: r.name, team: r.team, bot: !!r.bot, link: this.link(pk) }));
  }

  async setRoster(list) {
    if (this.doc.phase !== 'lobby') throw new Error('게임이 시작된 뒤에는 명단을 바꿀 수 없어요');
    const clean = list.map(r => ({ name: (r.name || '').trim(), team: r.team, bot: !!r.bot }));
    const err = rosterError(clean);
    if (err) throw new Error(err);
    const byName = Object.fromEntries(Object.entries(this.doc.roster).map(([pk, r]) => [r.name, { pk, ...r }]));
    let n = Math.max(0, ...Object.values(this.doc.roster).map(r => Number(r.pid.slice(1)))) + 0;
    const roster = {};
    for (const r of clean) {
      const prev = byName[r.name];
      const pk = prev ? prev.pk : randomKey(12);
      const pid = prev ? prev.pid : `u${++n}`;
      roster[pk] = { name: r.name, team: r.team, bot: r.bot, pid, tk: this.doc.teamKeys[r.team] };
    }
    const patch = { playerKeys: null, pv: null };
    for (const [pk, r] of Object.entries(roster)) {
      patch[`playerKeys/${pk}`] = { name: r.name, team: r.team, tk: r.tk };
      patch[`pv/${pk}`] = { pid: r.pid, name: r.name, team: r.team, tk: r.tk, bot: r.bot };
    }
    delete patch.playerKeys; delete patch.pv;
    // remove keys that are no longer in the roster
    for (const pk of Object.keys(this.doc.roster)) if (!roster[pk]) { patch[`playerKeys/${pk}`] = null; patch[`pv/${pk}`] = null; }
    this.doc.roster = roster;
    await this.db.update(this.P.root, patch);
    await this.publish();
    return this.links();
  }

  async setSettings(partial) {
    if (this.doc.phase !== 'lobby') throw new Error('설정은 게임 시작 전에만 바꿀 수 있어요');
    this.doc.settings = { ...this.doc.settings, ...partial };
    await this.publish();
  }

  async startJobs() {
    if (this.doc.phase !== 'lobby') throw new Error('이미 시작했어요');
    const list = Object.values(this.doc.roster).map(r => ({ id: r.pid, name: r.name, team: r.team, bot: r.bot }));
    const err = rosterError(list);
    if (err) throw new Error(err);
    this.doc.state = createGame(list, this.doc.settings);
    this.setPhase('jobs', this.doc.settings.jobPickSec);
    await this.publish();
  }

  setPhase(phase, seconds) {
    this.doc.phase = phase;
    this.doc.deadline = seconds == null ? null : this.db.now() + seconds * 1000;
    this.doc.paused = false;
    this.doc.remainingMs = null;
  }

  async pause() {
    if (this.doc.paused || !this.doc.deadline) return;
    this.doc.paused = true;
    this.doc.remainingMs = Math.max(0, this.doc.deadline - this.db.now());
    await this.publish();
  }

  async resume() {
    if (!this.doc.paused) return;
    this.doc.paused = false;
    this.doc.deadline = this.db.now() + this.doc.remainingMs;
    this.doc.remainingMs = null;
    await this.publish();
  }

  tick() {
    return this.enqueue(() => this.step());
  }

  async step() {
    if (!this.active || this.doc.paused || !this.doc.deadline) return;
    if (this.db.now() < this.doc.deadline) return;
    const s = this.doc.settings;
    switch (this.doc.phase) {
      case 'jobs': {
        for (const t of TEAMS) {
          for (const [id, job] of Object.entries(autoAssign(teamPlayers(this.doc.state, t), this.rng))) setJob(this.doc.state, id, job);
        }
        this.setPhase('turn', s.turnSec);
        break;
      }
      case 'turn':
        await this.resolve();
        break;
      case 'result':
        if (isGameOver(this.doc.state)) this.finish();
        else this.setPhase('turn', s.turnSec);
        break;
      default:
        return;
    }
    await this.publish();
  }

  async resolve() {
    const st = this.doc.state;
    if (this.doc.lastResolvedTurn >= st.turn) { this.setPhase('result', this.doc.settings.resultSec); return; }
    const raw = (await this.db.get(this.P.act())) || {};
    const acts = {};
    for (const [pk, a] of Object.entries(raw)) {
      const r = this.doc.roster[pk];
      if (r) acts[r.pid] = a;
    }
    for (const p of Object.values(st.players)) {
      if (p.bot && !acts[p.id] && !p.dead) acts[p.id] = botAction(st, p.id, this.rng);
    }
    const { state, events } = resolveTurn(st, acts, this.rng);
    this.doc.lastResolvedTurn = st.turn;
    this.doc.state = state;
    this.doc.events = events;
    this.doc.log = [...this.doc.log, ...events].slice(-LOG_LIMIT);
    this.doc.lastActs = acts;
    this.setPhase('result', this.doc.settings.resultSec);
    await this.db.remove(this.P.act());
    this.acts = {};
  }

  finish() {
    this.setPhase('ended', null);
    const names = this.names();
    this.doc.final = {
      winners: winners(this.doc.state),
      scores: teamTotals(this.doc.state),
      awards: awards(this.doc.state).map(a => ({ ...a, names: a.ids.map(id => names[id]) })),
    };
  }

  names() {
    return Object.fromEntries(Object.values(this.doc.roster).map(r => [r.pid, r.name]));
  }

  async notice(pk, text, ok) {
    await this.db.set(`${this.P.me(pk)}/notice`, { text, ok: !!ok, ts: this.db.now() });
  }

  async handleRequests(all) {
    if (!this.active) return;
    let changed = false;
    for (const [pk, reqs] of Object.entries(all || {})) {
      for (const [id, req] of Object.entries(reqs || {})) {
        await this.db.remove(`${this.P.req(pk)}/${id}`);
        const r = this.doc.roster[pk];
        if (!r || req?.type !== 'job' || !JOBS[req.job]) continue;
        changed = (await this.applyJob(pk, r.pid, req.job)) || changed;
      }
    }
    if (changed) await this.publish();
  }

  async applyJob(pk, pid, job) {
    const st = this.doc.state;
    const name = JOBS[job].name;
    if (this.doc.phase === 'jobs') {
      if (!availableJobs(teamPlayers(st, st.players[pid].team), pid).includes(job)) {
        await this.notice(pk, `${name}은(는) 지금 고를 수 없어요 (팀 구성 제한)`);
        return false;
      }
      setJob(st, pid, job);
      await this.notice(pk, `${name}을(를) 골랐어요`, true);
      return true;
    }
    if (this.doc.phase !== 'turn' && this.doc.phase !== 'result') {
      await this.notice(pk, '지금은 직업을 바꿀 수 없어요');
      return false;
    }
    const v = canChangeJobNow(st, pid, job);
    if (!v.ok) { await this.notice(pk, v.reason); return false; }
    const p = st.players[pid];
    const wasDead = p.dead;
    setJob(st, pid, job);
    if (wasDead) p.hp = 0;
    p.jobChangesLeft -= 1;
    const ev = { kind: 'jobChanged', turn: st.turn, actor: pid, job, witnesses: [p.team] };
    this.doc.log = [...this.doc.log, ev].slice(-LOG_LIMIT);
    await this.notice(pk, `${name}(으)로 바꿨어요 (남은 횟수 ${p.jobChangesLeft})`, true);
    return true;
  }

  lobbyList() {
    const now = this.db.now();
    return Object.entries(this.doc.roster).map(([pk, r]) => ({
      name: r.name, team: r.team, online: !!r.bot || now - (this.presence[pk] || 0) < ONLINE_MS,
    }));
  }

  async publishLobby() {
    if (!this.doc || !this.active) return;
    await this.db.set(`${this.P.pub}/lobby`, this.lobbyList());
  }

  teamActs(team) {
    const out = {};
    for (const [pk, a] of Object.entries(this.acts || {})) {
      const r = this.doc.roster[pk];
      if (r && r.team === team) out[r.pid] = a;
    }
    return out;
  }

  async publishActs() {
    if (!this.doc || !this.active || this.doc.phase !== 'turn') return;
    const patch = {};
    for (const t of TEAMS) patch[`tv/${this.doc.teamKeys[t]}/acts`] = this.teamActs(t);
    await this.db.update(this.P.root, toDb(patch));
    this.onChange();
  }

  async publish() {
    if (!this.active) return;
    const d = this.doc, st = d.state;
    const pub = {
      phase: d.phase, test: !!d.test, turn: st ? Math.min(st.turn, d.settings.turns) : 0, totalTurns: d.settings.turns,
      deadline: d.deadline, paused: d.paused, remainingMs: d.remainingMs, settings: d.settings,
      scores: st ? teamTotals(st) : null,
      notices: (d.events || []).filter(e => e.public),
      lobby: this.lobbyList(),
      final: d.final || null,
      names: Object.fromEntries(Object.values(d.roster).map(r => [r.pid, { name: r.name, team: r.team }])),
    };
    if (st && d.phase !== 'jobs') pub.resolvedTurn = d.lastResolvedTurn;
    const patch = { pub, host: d };
    if (st) {
      const teamOf = teamOfMap(st);
      for (const t of TEAMS) {
        const tk = d.teamKeys[t];
        patch[`tv/${tk}`] = {
          view: teamView(st, t),
          events: teamEvents(d.events || [], t, teamOf),
          log: teamEvents(d.log || [], t, teamOf).slice(-150),
          picks: d.phase === 'jobs' ? teamPlayers(st, t).map(p => ({ pid: p.id, name: p.name, job: p.job })) : null,
          acts: d.phase === 'turn' ? this.teamActs(t) : null,
          lastActs: Object.fromEntries(Object.entries(d.lastActs || {}).filter(([pid]) => st.players[pid]?.team === t)),
        };
      }
      for (const [pk, r] of Object.entries(d.roster)) {
        patch[`me/${pk}/events`] = personalEvents(d.events || [], r.pid, teamOf);
      }
    }
    await this.db.update(this.P.root, toDb(patch));
    this.onChange();
  }
}
