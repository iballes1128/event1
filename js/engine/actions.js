import { TEAMS, FORTRESS, JOBS } from './constants.js';
import { canMove, neighbors } from './map.js';
import { canChangeJobTo } from './jobs.js';
import { teamPlayers } from './state.js';

const OK = { ok: true };
const no = reason => ({ ok: false, reason });

// Which job may use which action type; wait/move/attack are open to all.
const JOB_ACTIONS = {
  guard: ['guard'], miner: ['mine'], thief: ['raid'],
  bomber: ['bomb', 'selfdestruct'], medic: ['heal', 'shield'], strategist: ['bind', 'stealth'],
};
export const COOLDOWN_KEY = { bomb: 'bomb', heal: 'heal', shield: 'shield', bind: 'bind', stealth: 'stealth' };

export function canAct(state, id) {
  const p = state.players[id];
  return !!p && !p.dead && !!p.job;
}

export function visibleEnemyIds(state, team) {
  const locs = new Set(Object.values(state.players).filter(p => p.team === team && !p.dead).map(p => p.loc));
  return Object.values(state.players)
    .filter(p => p.team !== team && !p.dead && !p.stealth && locs.has(p.loc))
    .map(p => p.id);
}

function cooldownOk(state, p, type) {
  const key = COOLDOWN_KEY[type];
  return !key || !p.cd[key] || p.cd[key] <= state.turn;
}

export function validateAction(state, id, action) {
  const p = state.players[id];
  if (!p) return no('없는 플레이어예요');
  if (!canAct(state, id)) return no('지금은 행동할 수 없어요');
  if (!action || !action.type) return no('행동을 골라 주세요');
  const t = action.type;
  if (!['wait', 'move', 'attack'].includes(t) && !(JOB_ACTIONS[p.job] || []).includes(t)) {
    return no(`${JOBS[p.job].name}은(는) 이 능력을 쓸 수 없어요`);
  }
  if (!cooldownOk(state, p, t)) return no(`쿨타임 중이에요 (${p.cd[COOLDOWN_KEY[t]]}턴부터 가능)`);
  const target = action.target ? state.players[action.target] : null;
  const sameLocAlive = x => x && !x.dead && x.loc === p.loc;
  switch (t) {
    case 'wait': return OK;
    case 'move':
      return canMove(p.loc, action.to) ? OK : no('여기서는 그곳으로 바로 갈 수 없어요');
    case 'attack':
    case 'bind':
      if (!target || target.team === p.team) return no('적만 고를 수 있어요');
      if (!sameLocAlive(target) || !visibleEnemyIds(state, p.team).includes(target.id)) return no('같은 장소에 보이는 적이 아니에요');
      if (t === 'bind' && target.job === 'strategist') return no('전략가끼리는 속박할 수 없어요');
      return OK;
    case 'mine':
      return p.loc === 'mine' ? OK : no('광산에서만 채굴할 수 있어요');
    case 'raid':
      if (!TEAMS.includes(action.team) || action.team === p.team) return no('적 팀 금고만 털 수 있어요');
      if (!['A', 'B'].includes(action.vault)) return no('금고 A 또는 B를 골라 주세요');
      return p.loc === FORTRESS[action.team] ? OK : no('그 팀 요새에 있어야 약탈할 수 있어요');
    case 'guard':
      if (!['A', 'B'].includes(action.vault)) return no('금고 A 또는 B를 골라 주세요');
      return p.loc === FORTRESS[p.team] ? OK : no('우리 요새에 있어야 금고를 지킬 수 있어요');
    case 'bomb':
    case 'selfdestruct':
      return OK;
    case 'heal':
    case 'shield':
    case 'stealth':
      if (!target || target.team !== p.team) return no('아군만 고를 수 있어요');
      return sameLocAlive(target) ? OK : no('같은 장소에 있는 아군만 고를 수 있어요');
    default:
      return no('알 수 없는 행동이에요');
  }
}

export function legalActions(state, id) {
  if (!canAct(state, id)) return [];
  const p = state.players[id];
  const cands = [{ type: 'wait' }];
  for (const to of neighbors(p.loc)) cands.push({ type: 'move', to });
  const here = Object.values(state.players).filter(x => !x.dead && x.loc === p.loc);
  for (const x of here) {
    if (x.team !== p.team) cands.push({ type: 'attack', target: x.id }, { type: 'bind', target: x.id });
    else cands.push({ type: 'heal', target: x.id }, { type: 'shield', target: x.id }, { type: 'stealth', target: x.id });
  }
  cands.push({ type: 'mine' }, { type: 'bomb' }, { type: 'selfdestruct' });
  for (const v of ['A', 'B']) {
    cands.push({ type: 'guard', vault: v });
    for (const team of TEAMS) cands.push({ type: 'raid', team, vault: v });
  }
  return cands.filter(a => validateAction(state, id, a).ok);
}

export function isResting(state, id) {
  const p = state.players[id];
  return !!p && p.dead && p.diedTurn === state.turn - 1;
}

export function canChangeJobNow(state, id, newJob) {
  const p = state.players[id];
  if (!p || !JOBS[newJob]) return no('없는 직업이에요');
  if (p.job === newJob) return no('지금 직업과 같아요');
  if (p.jobChangesLeft <= 0) return no('직업변경은 최대 3번까지예요');
  const inFortress = !p.dead && p.loc === FORTRESS[p.team];
  if (!inFortress && !isResting(state, id)) return no('우리 요새에 있거나 쉬는 턴일 때만 바꿀 수 있어요');
  if (!canChangeJobTo(teamPlayers(state, p.team), id, newJob)) return no('팀 구성 제한 때문에 그 직업으로 바꿀 수 없어요');
  return OK;
}
