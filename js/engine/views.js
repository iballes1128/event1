import { TEAMS, DEFAULT_SETTINGS } from './constants.js';
import { visibleEnemyIds } from './actions.js';
import { teamTotals } from './turn.js';

const MEMBER_FIELDS = ['id', 'name', 'team', 'job', 'hp', 'maxHp', 'loc', 'wallet', 'dead', 'diedTurn', 'cd', 'shield', 'stealth', 'jobChangesLeft', 'bot'];

export function teamOfMap(state) {
  return Object.fromEntries(Object.values(state.players).map(p => [p.id, p.team]));
}

export function teamView(state, team) {
  const members = Object.values(state.players).filter(p => p.team === team)
    .map(p => Object.fromEntries(MEMBER_FIELDS.map(f => [f, structuredClone(p[f])])));
  const enemies = visibleEnemyIds(state, team).map(id => {
    const p = state.players[id];
    return { id: p.id, name: p.name, team: p.team, job: p.job, loc: p.loc };
  });
  const bombs = state.bombs.filter(b => b.team === team).map(b => ({ loc: b.loc, explodeTurn: b.explodeTurn }));
  return { turn: state.turn, team, members, enemies, bombs, scores: teamTotals(state) };
}

function forTeam(e, team, teamOf) {
  const out = { ...e };
  if (e.stealthActor && e.actor && teamOf[e.actor] !== team) out.actor = null;
  return out;
}

export function teamEvents(events, team, teamOf) {
  return events.filter(e => e.public || (e.witnesses || []).includes(team)).map(e => forTeam(e, team, teamOf));
}

export function personalEvents(events, id, teamOf) {
  return events.filter(e => e.actor === id || e.target === id).map(e => forTeam(e, teamOf[id], teamOf));
}

export function publicView(state) {
  return { turn: state.turn, scores: teamTotals(state) };
}

// Rebuild a partial GameState from what one team can see, so the browser can
// reuse validateAction/legalActions without receiving hidden data.
export function stateFromView(view, settings = DEFAULT_SETTINGS) {
  const players = {};
  for (const m of view.members) players[m.id] = structuredClone(m);
  for (const e of view.enemies || []) {
    players[e.id] = { ...e, hp: 1, maxHp: 1, dead: false, stealth: false, cd: {}, shield: 0, wallet: 0 };
  }
  const vaults = Object.fromEntries(TEAMS.map(t => [t, { A: 0, B: 0 }]));
  return { turn: view.turn, settings, players, vaults, bombs: [], stats: {} };
}
