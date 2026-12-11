import { JOB_IDS, JOB_MAX, SUPPORT_JOBS, SUPPORT_MAX, REQUIRED_JOBS, TEAM_MIN, TEAM_MAX, JOBS } from './constants.js';
import { shuffle, pick } from './rng.js';

export function teamJobCounts(players) {
  const c = {};
  for (const p of players) if (p.job) c[p.job] = (c[p.job] || 0) + 1;
  return c;
}

function withJob(team, id, job) {
  return team.map(p => (p.id === id ? { ...p, job } : p));
}

function exceedsMax(counts) {
  for (const j of JOB_IDS) if ((counts[j] || 0) > JOB_MAX[j]) return true;
  const support = SUPPORT_JOBS.reduce((n, j) => n + (counts[j] || 0), 0);
  return support > SUPPORT_MAX;
}

function missingRequired(counts) {
  return REQUIRED_JOBS.filter(j => !counts[j]);
}

export function availableJobs(team, playerId) {
  return JOB_IDS.filter(job => {
    const t = withJob(team, playerId, job);
    const counts = teamJobCounts(t);
    if (exceedsMax(counts)) return false;
    const unassigned = t.filter(p => !p.job).length;
    return unassigned >= missingRequired(counts).length;
  });
}

export function autoAssign(team, rng) {
  let t = team.map(p => ({ ...p }));
  const result = {};
  for (const p of shuffle(rng, t.filter(x => !x.job))) {
    const avail = availableJobs(t, p.id);
    const missing = missingRequired(teamJobCounts(t)).filter(j => avail.includes(j));
    const job = missing.length ? pick(rng, missing) : pick(rng, avail);
    result[p.id] = job;
    t = withJob(t, p.id, job);
  }
  return result;
}

export function compositionError(players) {
  if (players.length < TEAM_MIN) return `팀 인원이 ${TEAM_MIN}명보다 적어요`;
  if (players.length > TEAM_MAX) return `팀 인원이 ${TEAM_MAX}명보다 많아요`;
  if (players.some(p => !p.job)) return '직업이 정해지지 않은 사람이 있어요';
  const counts = teamJobCounts(players);
  for (const j of JOB_IDS) {
    if ((counts[j] || 0) > JOB_MAX[j]) return `${JOBS[j].name}은(는) 최대 ${JOB_MAX[j]}명이에요`;
  }
  const support = SUPPORT_JOBS.reduce((n, j) => n + (counts[j] || 0), 0);
  if (support > SUPPORT_MAX) return `지원 직업은 합쳐서 최대 ${SUPPORT_MAX}명이에요`;
  const miss = missingRequired(counts);
  if (miss.length) return `${miss.map(j => JOBS[j].name).join(', ')}이(가) 꼭 있어야 해요`;
  return null;
}

export function canChangeJobTo(team, playerId, newJob) {
  return compositionError(withJob(team, playerId, newJob)) === null;
}
