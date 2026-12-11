import { TEAMS, TEAM_NAME, FORTRESS, JOBS, DEFAULT_SETTINGS, MAX_JOB_CHANGES, TEAM_MIN, TEAM_MAX } from './constants.js';

export function emptyStats() {
  return { stolen: 0, mined: 0, kills: 0, blocks: 0, deposited: 0 };
}

export function createGame(roster, settings = {}) {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  const players = {};
  const stats = {};
  for (const r of roster) {
    players[r.id] = {
      id: r.id, name: r.name, team: r.team, job: null, hp: 0, maxHp: 0,
      loc: FORTRESS[r.team], wallet: 0, dead: false, diedTurn: null,
      cd: {}, shield: 0, stealth: false, jobChangesLeft: MAX_JOB_CHANGES, bot: !!r.bot,
    };
    stats[r.id] = emptyStats();
  }
  const vaults = {};
  for (const t of TEAMS) vaults[t] = { A: s.vaultA, B: s.vaultB };
  return { turn: 1, settings: s, players, vaults, bombs: [], stats, nextBombId: 1 };
}

export function rosterError(roster) {
  const names = new Set();
  for (const r of roster) {
    const n = (r.name || '').trim();
    if (!n) return '이름이 비어 있는 사람이 있어요';
    if (names.has(n)) return `이름이 겹쳐요: ${n}`;
    names.add(n);
    if (!TEAMS.includes(r.team)) return `${n}의 팀이 정해지지 않았어요`;
  }
  for (const t of TEAMS) {
    const n = roster.filter(r => r.team === t).length;
    if (n < TEAM_MIN || n > TEAM_MAX) return `${TEAM_NAME[t]}팀 인원이 ${n}명이에요 (${TEAM_MIN}~${TEAM_MAX}명이어야 해요)`;
  }
  return null;
}

export function setJob(state, id, job) {
  const p = state.players[id];
  p.job = job;
  p.maxHp = JOBS[job].hp;
  p.hp = p.maxHp;
}

export function teamPlayers(state, team) {
  return Object.values(state.players).filter(p => p.team === team);
}

export function clone(state) {
  return structuredClone(state);
}

export function teamScore(state, team) {
  return state.vaults[team].A + state.vaults[team].B;
}
