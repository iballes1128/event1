import { TEAM_NAME, LOC_NAME, JOBS } from './constants.js';

const n = (names, id) => (id ? names[id] || '?' : '누군가');
const num = v => String(Math.round(v * 10) / 10);

export function formatEvent(e, names) {
  const A = n(names, e.actor), B = n(names, e.target), amt = num(e.amount || 0);
  const loc = LOC_NAME[e.loc] || '';
  switch (e.kind) {
    case 'move': return `🏃 ${A} ${LOC_NAME[e.from]} → ${LOC_NAME[e.to]}`;
    case 'wait': return `⏳ ${A} 제자리 대기`;
    case 'attack': return `⚔️ ${A} → ${B} 공격 (−${amt})`;
    case 'attackMiss': return `💨 ${A}의 공격이 빗나갔어요 (${B}이(가) 자리에 없음)`;
    case 'death': return e.actor ? `💀 ${B}이(가) ${A}에게 쓰러졌어요` : `💀 ${B}이(가) 쓰러졌어요`;
    case 'suicideHit': return `💥 ${A}의 자폭! ${B}에게 ${amt} 피해`;
    case 'mine': return `⛏️ ${A} 채굴 +${amt}`;
    case 'raid': return `💰 ${A} ${TEAM_NAME[e.team]} 금고 ${e.vault} 약탈 +${amt}`;
    case 'raidBlocked': return `🛡️ ${A}의 ${TEAM_NAME[e.team]} 금고 ${e.vault} 약탈을 ${B}이(가) 막았어요 (−1)`;
    case 'raidFail': return `❌ ${A} ${TEAM_NAME[e.team]} 금고 ${e.vault} 약탈 실패 (잔고 부족, −1)`;
    case 'coinTransfer': return `🪙 ${A}이(가) ${B}의 코인 ${amt}개를 가져갔어요`;
    case 'coinLost': return `🪙 ${B}이(가) 들고 있던 코인 ${amt}개가 사라졌어요`;
    case 'deposit': return `🏦 ${A} 입금 +${amt} (금고 ${e.vault})`;
    case 'bombPlaced': return `💣 ${A} ${loc}에 폭탄 설치 (${e.explodeTurn ?? '?'}턴 끝에 폭발)`;
    case 'bombExplode': return `💥 ${loc}에서 폭탄이 터졌어요`;
    case 'bombHit': return `💥 ${B} 폭탄 피해 (−${amt})`;
    case 'heal': return `💉 ${A} → ${B} 체력 +1`;
    case 'healFail': return `💉 ${A}의 회복 실패 (${e.reason || ''})`;
    case 'shieldOn': return `🔰 ${A} → ${B} 방어막`;
    case 'shieldAbsorb': return `🔰 ${B}의 방어막이 피해를 1 막았어요`;
    case 'bind': return `🔒 ${A}이(가) ${B}을(를) 속박했어요`;
    case 'bound': return `🔒 ${B}은(는) 속박되어 행동하지 못했어요`;
    case 'stealth': return `👤 ${A} → ${B} 은신`;
    case 'respawn': return `♻️ ${B} 요새에서 부활`;
    case 'actionFailed': return `⚠️ ${A}의 행동 실패: ${e.reason || ''}`;
    case 'jobChanged': return `🔄 ${A} 직업변경 → ${JOBS[e.job]?.name || ''}`;
    case 'vaultRobbed': return `🚨 ${TEAM_NAME[e.team]} 금고 ${e.vault}가 털렸어요 (−${amt})`;
    case 'guardOn': return `🛡️ ${A} 금고 ${e.vault} 수비`;
    case 'selfdestructReady': return `💣 ${A} 자폭 대기`;
    default: return `• ${e.kind}`;
  }
}

export function formatPersonal(e, myId, names) {
  const A = n(names, e.actor), amt = num(e.amount || 0);
  const mine = e.actor === myId;
  switch (e.kind) {
    case 'attack': return mine ? formatEvent(e, names) : `⚔️ ${A}에게 공격당했어요 (−${amt})`;
    case 'death': return e.target === myId ? (e.actor ? `💀 ${A}에게 쓰러졌어요` : '💀 쓰러졌어요') : `⚔️ ${n(names, e.target)}을(를) 쓰러뜨렸어요!`;
    case 'bind': return e.target === myId ? `🔒 ${A}에게 속박당했어요` : formatEvent(e, names);
    case 'bound': return '🔒 속박되어 이번 턴 행동을 못 했어요';
    case 'deposit': return `💰 입금 +${amt}`;
    case 'mine': return `⛏️ 채굴 +${amt}`;
    case 'raid': return `💰 약탈 성공 +${amt}`;
    case 'bombHit': return `💥 폭탄에 맞았어요 (−${amt})`;
    case 'coinTransfer': return mine ? `🪙 코인 ${amt}개를 빼앗았어요` : `🪙 ${A}에게 코인 ${amt}개를 빼앗겼어요`;
    case 'respawn': return '♻️ 요새에서 부활했어요';
    case 'heal': return e.target === myId && !mine ? `💉 ${A}이(가) 체력을 1 회복해 줬어요` : formatEvent(e, names);
    case 'suicideHit': return e.target === myId ? `💥 자폭에 휘말렸어요 (−${amt})` : formatEvent(e, names);
    default: return formatEvent(e, names);
  }
}
