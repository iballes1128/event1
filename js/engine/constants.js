export const TEAMS = ['duck', 'hamster', 'squid'];
export const TEAM_NAME = { duck: '오리', hamster: '햄스터', squid: '오징어' };
export const TEAM_EMOJI = { duck: '🦆', hamster: '🐹', squid: '🦑' };

export const LOCS = ['F_duck', 'F_hamster', 'F_squid', 'mine', 'tA', 'tB', 'tC'];
export const LOC_NAME = {
  F_duck: '오리요새', F_hamster: '햄스터요새', F_squid: '오징어요새',
  mine: '광산', tA: '땅굴A', tB: '땅굴B', tC: '땅굴C',
};
export const FORTRESS = { duck: 'F_duck', hamster: 'F_hamster', squid: 'F_squid' };

export const JOBS = {
  guard: { hp: 7, atk: 1, spd: 1, name: '경비원', emoji: '🛡️' },
  miner: { hp: 5, atk: 2, spd: 2, name: '광부', emoji: '⛏️' },
  thief: { hp: 4, atk: 3, spd: 3, name: '도적', emoji: '🗡️' },
  bomber: { hp: 3, atk: 2, spd: 3, name: '봄버맨', emoji: '💣' },
  medic: { hp: 3, atk: 1, spd: 4, name: '의무병', emoji: '💉' },
  strategist: { hp: 3, atk: 0.5, spd: 5, name: '전략가', emoji: '🧠' },
};
export const JOB_IDS = Object.keys(JOBS);
export const SUPPORT_JOBS = ['bomber', 'medic', 'strategist'];
export const REQUIRED_JOBS = ['guard', 'miner', 'thief'];
export const JOB_MAX = { guard: 1, miner: 2, thief: 2, bomber: 1, medic: 1, strategist: 1 };
export const SUPPORT_MAX = 2;
export const TEAM_MIN = 3;
export const TEAM_MAX = 7;

export const DEFAULT_SETTINGS = {
  turnSec: 120, turns: 15, mineMin: 1, mineMax: 3, bombDamage: 3,
  vaultA: 50, vaultB: 50, jobPickSec: 120, resultSec: 20, warnSec: 30,
};
export const COOLDOWN = 3;
export const BOMB_FUSE = 2;
export const SELF_DESTRUCT_DMG = 3;
export const MAX_JOB_CHANGES = 3;
