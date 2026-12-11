import { $, h, mount, toast, longPress, fmtClock, sheet, chatBox, deferWhileTyping } from './dom.js';
import { renderMap } from './mapview.js';
import { RULES_HTML, ABILITY_HELP } from './rules.js';
import { makeFirebaseDb, paths } from '../net/db.js';
import { firebaseConfig, isConfigured, USE_EMULATOR } from '../config.js';
import { JOBS, JOB_IDS, TEAMS, TEAM_NAME, TEAM_EMOJI, LOC_NAME, MAX_JOB_CHANGES } from '../engine/constants.js';
import { legalActions, canChangeJobNow, isResting } from '../engine/actions.js';
import { availableJobs } from '../engine/jobs.js';
import { stateFromView } from '../engine/views.js';
import { formatEvent, formatPersonal } from '../engine/format.js';

const app = $('#app');
const S = { pub: null, tv: null, me: null, pv: null, chatAll: {}, chatTeam: {}, tab: 'log', picking: null, resultSeen: -1 };
let db, P, pk;

const arr = v => (Array.isArray(v) ? v : v ? Object.values(v) : []);

function fatal(title, text) {
  mount(app, h('main', { class: 'center-card' }, h('h1', { class: 'display' }, title), h('p', {}, text)));
}

async function boot() {
  const q = new URLSearchParams(location.search);
  const gid = q.get('g');
  pk = q.get('k') || localStorage.getItem(`fw:${gid}:k`);
  if (!isConfigured()) return fatal('아직 준비 중이에요', '진행자가 Firebase 설정을 마치면 이 링크로 들어올 수 있어요.');
  if (!gid || !pk) return fatal('링크를 다시 확인해 주세요', '진행자에게 받은 개인 링크로 들어와 주세요.');
  try {
    db = await makeFirebaseDb(firebaseConfig(), { emulator: USE_EMULATOR });
  } catch (e) {
    return fatal('연결하지 못했어요', '인터넷 연결을 확인하고 새로고침해 주세요.');
  }
  P = paths(gid);
  S.pv = await db.get(P.pv(pk)).catch(() => null);
  if (!S.pv) return fatal('링크를 다시 확인해 주세요', '이 링크로는 게임을 찾을 수 없어요. 진행자에게 받은 링크를 그대로 눌러 주세요.');
  localStorage.setItem(`fw:${gid}:k`, pk);
  await db.set(P.who(db.uid), pk);
  const ping = () => db.set(P.presence(pk), db.now()).catch(() => {});
  ping(); setInterval(ping, 30_000);
  db.on(P.pub, v => { S.pub = v; render(); });
  db.on(P.tv(S.pv.tk), v => { S.tv = v; render(); });
  db.on(P.me(pk), v => {
    const old = S.me?.notice?.ts;
    S.me = v;
    if (v?.notice && v.notice.ts !== old && Date.now() - 15000 < (v.notice.ts || 0) + 60000) toast(v.notice.text, v.notice.ok);
    render();
  });
  db.on(P.chatAll, v => { S.chatAll = v || {}; if (S.tab === 'all' || S.pub?.phase === 'lobby') render(); });
  db.on(P.chatTeam(S.pv.tk), v => { S.chatTeam = v || {}; if (S.tab === 'team') render(); });
  setInterval(tickClock, 250);
}

const names = () => Object.fromEntries(Object.entries(S.pub?.names || {}).map(([id, v]) => [id, v.name]));
const myView = () => S.tv?.view;
const me = () => arr(myView()?.members).find(m => m.id === S.pv.pid);

function sendChat(team) {
  return text => db.push(team ? P.chatTeam(S.pv.tk) : P.chatAll, { uid: db.uid, name: S.pv.name, text, ts: db.now() })
    .catch(() => toast('보내지 못했어요', false));
}

function tickClock() {
  const el = $('#clock');
  if (!el || !S.pub) return;
  const { deadline, paused, remainingMs, settings } = S.pub;
  const left = paused ? remainingMs : deadline ? deadline - db.now() : null;
  el.textContent = paused ? `⏸ ${fmtClock(left)}` : left == null ? '' : fmtClock(left);
  const warn = !paused && left != null && left <= (settings?.warnSec || 30) * 1000 && S.pub.phase === 'turn';
  el.classList.toggle('warn', warn);
  if (warn && !S.warned && left > 0) { S.warned = true; if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(200); toast('⏰ 30초 남았어요', false); }
  if (!warn) S.warned = false;
}

function topBar() {
  const p = S.pub;
  const label = { lobby: '광장', jobs: '직업 고르기', turn: `${p.turn}/${p.totalTurns}턴`, result: `${p.resolvedTurn}턴 결과`, ended: '게임 끝' }[p.phase] || '';
  return h('header', { class: `top ${S.pv.team}` },
    h('div', { class: 'who' }, h('span', { class: 'chip' }, TEAM_EMOJI[S.pv.team], ' ', TEAM_NAME[S.pv.team]), h('b', {}, S.pv.name)),
    h('div', { class: 'phase' }, label, h('span', { id: 'clock', class: 'clock' })),
    h('button', { class: 'ghost', onclick: openRules, 'aria-label': '규칙 보기' }, '📖 규칙'));
}

function openRules() { sheet('규칙', h('div', { class: 'rules', html: RULES_HTML })); }

function scores() {
  const sc = S.pub?.scores;
  if (!sc) return null;
  return h('div', { class: 'scores', 'aria-label': '팀별 금고 합계' },
    TEAMS.map(t => h('div', { class: `score ${t}${t === S.pv.team ? ' mine' : ''}` }, h('span', {}, TEAM_EMOJI[t]), h('b', {}, sc[t]))));
}

function render() {
  if (!S.pub || !S.pv) return;
  const phase = S.pub.phase;
  if (deferWhileTyping(S, phase + S.pub.resolvedTurn, render)) return;
  const body = phase === 'lobby' ? lobby() : phase === 'jobs' ? jobs() : phase === 'ended' ? ended() : game();
  mount(app, topBar(), body);
  if (phase === 'result' && S.resultSeen !== S.pub.resolvedTurn) showResult();
  tickClock();
}

function lobby() {
  const list = arr(S.pub.lobby);
  return h('main', { class: 'lobby' },
    h('section', { class: 'roll' }, TEAMS.map(t => h('div', { class: `roll-team ${t}` },
      h('h3', {}, TEAM_EMOJI[t], ' ', TEAM_NAME[t]),
      h('ul', {}, list.filter(x => x.team === t).map(x => h('li', { class: x.online ? 'on' : '' }, x.online ? '●' : '○', ' ', x.name)))))),
    h('p', { class: 'hint' }, '진행자가 게임을 시작하면 바로 직업 고르기로 넘어가요.'),
    chatBox(S.chatAll, db.uid, sendChat(false), '모두에게 한마디'));
}

function jobs() {
  const picks = arr(S.tv?.picks);
  const mine = picks.find(p => p.pid === S.pv.pid);
  const team = picks.map(p => ({ id: p.pid, team: S.pv.team, job: p.job }));
  const avail = team.length ? availableJobs(team, S.pv.pid) : [];
  return h('main', { class: 'jobs-pick' },
    h('p', { class: 'hint' }, '직업을 하나 골라요. 시간이 끝날 때까지 안 고르면 자동으로 정해져요.'),
    h('div', { class: 'cards' }, JOB_IDS.map(j => {
      const J = JOBS[j];
      const on = mine?.job === j, ok = avail.includes(j);
      return h('button', { class: `job-card${on ? ' on' : ''}`, disabled: !ok && !on, onclick: () => db.push(P.req(pk), { type: 'job', job: j }) },
        h('span', { class: 'job-emoji' }, J.emoji), h('b', {}, J.name),
        h('span', { class: 'stats' }, `체력 ${J.hp} · 공격 ${J.atk} · 속도 ${J.spd}`),
        h('span', { class: 'desc' }, jobBlurb(j)));
    })),
    h('section', { class: 'team-picks' }, h('h3', {}, '우리 팀'), h('ul', {}, picks.map(p => h('li', {}, p.name, ' — ', p.job ? `${JOBS[p.job].emoji} ${JOBS[p.job].name}` : '고르는 중…')))),
    chatBox(S.chatTeam, db.uid, sendChat(true), '팀에게 한마디'));
}

function jobBlurb(j) {
  return { guard: '금고 A/B 하나를 지켜요', miner: '광산에서 코인을 캐요', thief: '적 금고를 털어요', bomber: '숨은 폭탄, 자폭', medic: '회복, 방어막', strategist: '속박, 은신' }[j];
}

function describe(a) {
  if (!a) return '예약 없음 (대기)';
  const n = names();
  switch (a.type) {
    case 'wait': return '⏳ 대기';
    case 'move': return `🏃 ${LOC_NAME[a.to]}(으)로 이동`;
    case 'attack': return `⚔️ ${n[a.target]} 공격`;
    case 'guard': return `🛡️ 금고 ${a.vault} 수비`;
    case 'mine': return '⛏️ 채굴';
    case 'raid': return `💰 ${TEAM_NAME[a.team]} 금고 ${a.vault} 약탈`;
    case 'bomb': return '💣 폭탄 설치';
    case 'selfdestruct': return '💣 자폭 대기';
    case 'heal': return `💉 ${n[a.target]} 회복`;
    case 'shield': return `🔰 ${n[a.target]} 방어막`;
    case 'bind': return `🔒 ${n[a.target]} 속박`;
    case 'stealth': return `👤 ${n[a.target]} 은신`;
    default: return a.type;
  }
}

function reserve(a) {
  if (S.pub.phase !== 'turn') return toast('지금은 예약할 수 없어요', false);
  db.set(P.act(pk), a).then(() => toast('📌 ' + describe(a))).catch(() => toast('예약하지 못했어요. 시간이 끝났을 수 있어요', false));
  S.picking = null;
}

function game() {
  const v = myView();
  if (!v) return h('main', {}, h('p', { class: 'hint' }, '불러오는 중…'));
  const m = me();
  const pseudo = stateFromView({ ...v, members: arr(v.members), enemies: arr(v.enemies) }, S.pub.settings);
  const legal = S.pub.phase === 'turn' ? legalActions(pseudo, S.pv.pid) : [];
  const resting = isResting(pseudo, S.pv.pid);
  const myAct = (S.tv.acts || {})[S.pv.pid];
  const people = [...arr(v.members), ...arr(v.enemies).map(e => ({ ...e, enemy: true }))];
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'map');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', '지도');
  const moveTargets = S.picking === 'move' ? legal.filter(a => a.type === 'move').map(a => a.to) : [];
  renderMap(svg, { people, bombs: arr(v.bombs), myId: S.pv.pid, selectable: moveTargets }, loc => reserve({ type: 'move', to: loc }));
  return h('main', { class: 'game' },
    scores(),
    h('div', { class: 'map-wrap' + (S.picking === 'move' ? ' picking' : '') }, svg,
      S.picking === 'move' ? h('div', { class: 'map-hint' }, '반짝이는 장소를 눌러요', h('button', { class: 'ghost', onclick: () => { S.picking = null; render(); } }, '취소')) : null),
    status(m, pseudo, resting),
    resting ? h('p', { class: 'rest' }, '💤 이번 턴은 쉬어요. 턴이 끝나면 우리 요새에서 살아나요.') :
      m?.dead ? h('p', { class: 'rest' }, '💀 쓰러졌어요. 다음 턴은 쉬고, 그다음 턴에 살아나요.') :
        h('section', { class: 'actions' },
          h('div', { class: 'reserved' + (myAct ? ' set' : '') }, '📌 ', describe(myAct)),
          S.pub.phase === 'turn' ? actionButtons(legal) : h('p', { class: 'hint' }, '결과를 보는 중이에요. 곧 다음 턴이 시작돼요.')),
    tabs());
}

function status(m, pseudo, resting) {
  if (!m) return null;
  const cds = Object.entries(m.cd || {}).filter(([, t]) => t > myView().turn).map(([k, t]) => `${({ bomb: '폭탄', heal: '회복', shield: '방어막', bind: '속박', stealth: '은신' })[k]} ${t}턴부터`);
  const canSwitch = JOB_IDS.some(j => canChangeJobNow(pseudo, S.pv.pid, j).ok);
  return h('section', { class: 'status' },
    h('div', { class: 'me-line' },
      h('span', { class: 'job' }, JOBS[m.job]?.emoji, ' ', JOBS[m.job]?.name),
      h('span', { class: 'hp', 'aria-label': `체력 ${m.hp}/${m.maxHp}` }, hpBar(m.hp, m.maxHp)),
      h('span', { class: 'wallet' }, '🪙 ', m.wallet),
      m.shield ? h('span', { class: 'tag' }, '🔰 방어막') : null,
      m.stealth ? h('span', { class: 'tag' }, '👤 은신') : null),
    h('div', { class: 'me-line small' },
      h('span', {}, '📍 ', m.dead ? '쓰러짐' : LOC_NAME[m.loc]),
      cds.length ? h('span', {}, '⏳ ', cds.join(', ')) : null,
      h('button', { class: 'linkish', disabled: !canSwitch || !['turn', 'result'].includes(S.pub.phase), onclick: () => openJobChange(pseudo) },
        `🔄 직업변경 ${m.jobChangesLeft}/${MAX_JOB_CHANGES} 남음`)));
}

function hpBar(hp, max) {
  return h('span', { class: 'hpbar' }, h('span', { style: `width:${Math.max(0, (hp / max) * 100)}%` }), h('em', {}, `${hp}/${max}`));
}

function openJobChange(pseudo) {
  let close;
  const body = h('div', { class: 'cards' }, JOB_IDS.map(j => {
    const v = canChangeJobNow(pseudo, S.pv.pid, j);
    return h('button', { class: 'job-card', disabled: !v.ok, title: v.ok ? '' : v.reason, onclick: () => { db.push(P.req(pk), { type: 'job', job: j }); close(); } },
      h('span', { class: 'job-emoji' }, JOBS[j].emoji), h('b', {}, JOBS[j].name), h('span', { class: 'desc' }, v.ok ? jobBlurb(j) : v.reason));
  }));
  close = sheet('직업변경', body);
}

function actionButtons(legal) {
  const n = names();
  const of = t => legal.filter(a => a.type === t);
  const btn = (key, label, onclick, enabled = true) => {
    const b = h('button', { class: 'act', disabled: !enabled, onclick }, label);
    longPress(b, 500, () => sheet(label, h('p', {}, ABILITY_HELP[key] || '')));
    return b;
  };
  const choose = (title, opts) => sheet(title, h('div', { class: 'choices' }, opts.map(([label, a]) => h('button', { class: 'act wide', onclick: e => { reserve(a); e.target.closest('.sheet-wrap').remove(); } }, label))));
  const m = me();
  const rows = [
    btn('move', '🏃 이동', () => { S.picking = 'move'; render(); }, of('move').length > 0),
    btn('wait', '⏳ 대기', () => reserve({ type: 'wait' })),
    btn('attack', '⚔️ 공격', () => choose('누구를 공격할까요?', of('attack').map(a => [`${n[a.target]} (${JOBS[arr(myView().enemies).find(e => e.id === a.target)?.job]?.name || '?'})`, a])), of('attack').length > 0),
  ];
  const job = m?.job;
  if (job === 'guard') rows.push(btn('guard', '🛡️ 금고방어', () => choose('어느 금고를 지킬까요?', of('guard').map(a => [`금고 ${a.vault}`, a])), of('guard').length > 0));
  if (job === 'miner') rows.push(btn('mine', '⛏️ 채굴', () => reserve({ type: 'mine' }), of('mine').length > 0));
  if (job === 'thief') rows.push(btn('raid', '💰 약탈', () => choose('어느 금고를 털까요?', of('raid').map(a => [`${TEAM_NAME[a.team]} 금고 ${a.vault}`, a])), of('raid').length > 0));
  if (job === 'bomber') {
    rows.push(btn('bomb', '💣 폭탄', () => reserve({ type: 'bomb' }), of('bomb').length > 0));
    rows.push(btn('selfdestruct', '💥 자폭', () => reserve({ type: 'selfdestruct' })));
  }
  if (job === 'medic') {
    rows.push(btn('heal', '💉 회복', () => choose('누구를 회복할까요?', of('heal').map(a => [n[a.target], a])), of('heal').length > 0));
    rows.push(btn('shield', '🔰 방어막', () => choose('누구에게 씌울까요?', of('shield').map(a => [n[a.target], a])), of('shield').length > 0));
  }
  if (job === 'strategist') {
    rows.push(btn('bind', '🔒 속박', () => choose('누구를 묶을까요?', of('bind').map(a => [n[a.target], a])), of('bind').length > 0));
    rows.push(btn('stealth', '👤 은신', () => choose('누구를 숨길까요?', of('stealth').map(a => [n[a.target], a])), of('stealth').length > 0));
  }
  return h('div', {}, h('div', { class: 'act-grid' }, rows), h('p', { class: 'hint small' }, '버튼을 길게 누르면 설명이 나와요.'));
}

function tabs() {
  const t = S.tab;
  const tab = (k, label) => h('button', { role: 'tab', 'aria-selected': String(t === k), class: t === k ? 'on' : '', onclick: () => { S.tab = k; render(); } }, label);
  const n = names();
  let body;
  if (t === 'log') {
    const log = arr(S.tv?.log).slice().reverse();
    body = h('div', { class: 'log' }, log.length ? log.map(e => h('div', { class: 'log-line' + (e.public ? ' public' : '') }, h('i', {}, `${e.turn}턴`), formatEvent(e, n))) : h('p', { class: 'hint' }, '아직 일어난 일이 없어요.'));
  } else if (t === 'team') body = chatBox(S.chatTeam, db.uid, sendChat(true), '팀에게 한마디');
  else body = chatBox(S.chatAll, db.uid, sendChat(false), '모두에게 한마디 (거짓말도 OK)');
  return h('section', { class: 'tabs' }, h('div', { class: 'tab-row', role: 'tablist' }, tab('log', '📜 결과 로그'), tab('team', '💬 팀 채팅'), tab('all', '📢 전체 채팅')), body);
}

function showResult() {
  S.resultSeen = S.pub.resolvedTurn;
  const n = names();
  const mineEv = arr(S.me?.events);
  const teamEv = arr(S.tv?.events).filter(e => !e.public);
  const notices = arr(S.pub.notices);
  const close = sheet(`${S.pub.resolvedTurn}턴 결과`, h('div', { class: 'result' },
    h('section', { class: 'mine' }, h('h3', {}, '나에게 일어난 일'),
      mineEv.length ? mineEv.map(e => h('p', { class: 'big' }, formatPersonal(e, S.pv.pid, n))) : h('p', {}, '특별한 일은 없었어요.')),
    notices.length ? h('section', { class: 'notices' }, h('h3', {}, '전체 소식'), notices.map(e => h('p', {}, formatEvent(e, n)))) : null,
    h('section', {}, h('h3', {}, '우리 팀 소식'), teamEv.length ? teamEv.map(e => h('p', {}, formatEvent(e, n))) : h('p', {}, '조용한 턴이었어요.')),
    scores()));
  const watch = setInterval(() => { if (S.pub?.phase !== 'result') { close(); clearInterval(watch); } }, 500);
}

function ended() {
  const f = S.pub.final || {};
  const sc = f.scores || {};
  const order = [...TEAMS].sort((a, b) => (sc[b] || 0) - (sc[a] || 0));
  const win = arr(f.winners);
  return h('main', { class: 'ended' },
    h('h1', { class: 'display' }, win.length > 1 ? '공동 우승!' : `${TEAM_EMOJI[win[0]] || ''} ${TEAM_NAME[win[0]] || ''}팀 우승!`),
    h('ol', { class: 'podium' }, order.map(t => h('li', { class: `${t}${win.includes(t) ? ' win' : ''}` }, h('span', {}, TEAM_EMOJI[t], ' ', TEAM_NAME[t]), h('b', {}, sc[t])))),
    h('section', { class: 'awards' }, arr(f.awards).map(a => h('div', { class: 'award' }, h('b', {}, a.label), h('span', {}, arr(a.names).length ? `${arr(a.names).join(', ')} (${a.value})` : '없음')))),
    chatBox(S.chatAll, db.uid, sendChat(false), '수고했어요!'));
}

boot();
