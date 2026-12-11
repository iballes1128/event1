import { createGame, setJob } from '../../js/engine/state.js';

export function roster15() {
  const teams = ['duck', 'hamster', 'squid'];
  return Array.from({ length: 15 }, (_, i) => ({ id: 'p' + i, name: '플레이어' + i, team: teams[Math.floor(i / 5)] }));
}

// Standard jobs: each team = guard, miner, thief, + 2 support.
export const STD_JOBS = {
  p0: 'guard', p1: 'miner', p2: 'thief', p3: 'bomber', p4: 'strategist',
  p5: 'guard', p6: 'thief', p7: 'miner', p8: 'medic', p9: 'bomber',
  p10: 'guard', p11: 'miner', p12: 'thief', p13: 'bomber', p14: 'medic',
};

export function withJobs(state, jobs = STD_JOBS) {
  for (const [id, job] of Object.entries(jobs)) setJob(state, id, job);
  return state;
}

export function place(state, id, loc) {
  state.players[id].loc = loc;
  return state;
}

export function stdGame(settings) {
  return withJobs(createGame(roster15(), settings));
}
