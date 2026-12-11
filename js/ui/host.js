import { $, h, mount, toast, fmtClock, chatBox, deferWhileTyping } from './dom.js';
import { renderMap } from './mapview.js';
import { makeFirebaseDb, paths } from '../net/db.js';
import { firebaseConfig, isConfigured, USE_EMULATOR } from '../config.js';
import { HostController } from '../host/controller.js';
import { makeRng } from '../engine/rng.js';
import { JOBS, TEAMS, TEAM_NAME, TEAM_EMOJI, LOC_NAME, DEFAULT_SETTINGS } from '../engine/constants.js';
import { formatEvent } from '../engine/format.js';

const app = $('#app');
const q = new URLSearchParams(location.search);
const emu = USE_EMULATOR ? 'emu=1&' : '';
const playerBase = () => location.origin + location.pathname.replace(/host\.html$/, 'index.html') + (USE_EMULATOR ? '?emu=1' : '');
const arr = v => (Array.isArray(v) ? v : v ? Object.values(v) : []);
const BOT_NAMES = TEAMS.flatMap(t => [1, 2, 3, 4, 5].map(i => ({ name: `${TEAM_NAME[t]}${i}`, team: t, bot: true })));

let db, c, P;
const S = { tab: 'all', chat: { all: {}, duck: {}, hamster: {}, squid: {} }, draft: null, links: [] };

function fatal(title, text, extra) {
  mount(app, h('main', { class: 'center-card' }, h('h1', { class: 'display' }, title), h('p', {}, text), extra || null));
}

async function connect() {
  if (!isConfigured()) {
    fatal('Firebase 설정이 필요해요', 'README의 순서대로 js/config.js에 설정값을 넣은 뒤 다시 열어 주세요.');
    return false;
  }
  try {
    db = await makeFirebaseDb(firebaseConfig(), { emulator: USE_EMULATOR });
    return true;
  } catch (e) {
    fatal('연결하지 못했어요', 'Firebase 설정과 인터넷 연결을 확인해 주세요. (익명 로그인이 켜져 있어야 해요)');
    return false;
  }
}

async function landing() {
  if (!(await connect())) return;
  const create = async test => {
    const { gid, hk } = await HostController.createGame(db, { test });
    if (test) {
      const ctl = new HostController(db, gid, makeRng(Date.now()), { baseUrl: playerBase() });
      await ctl.load();
      await ctl.setRoster(BOT_NAMES);
      ctl.stop();
    }
    location.href = `host.html?${emu}g=${gid}&h=${hk}`;
  };
  mount(app, h('main', { class: 'center-card' },
    h('h1', { class: 'display' }, '요새전 진행자'),
    h('p', {}, '새 게임을 만들면 진행자 전용 주소로 이동해요. 그 주소를 즐겨찾기 해 두세요.'),
    h('div', { class: 'stack' },
      h('button', { class: 'btn primary', onclick: () => create(false) }, '새 게임 만들기'),
      h('button', { class: 'btn', onclick: () => create(true) }, '테스트 게임 만들기 (가짜 플레이어 15명)'))));
}

async function hostPage(gid, hk) {
  if (!(await connect())) return;
  P = paths(gid);
  try {
    await db.set(P.hosts(db.uid), hk);
    c = new HostController(db, gid, makeRng(Date.now() & 0xffffffff), { baseUrl: playerBase() });
    await c.load();
  } catch (e) {
    return fatal('게임을 열 수 없어요', '진행자 주소가 맞는지 확인해 주세요.');
  }
  S.links = c.links();
  c.onChange = () => scheduleRender();
  db.on(P.chatAll, v => { S.chat.all = v || {}; scheduleRender(); });
  for (const t of TEAMS) db.on(P.chatTeam(c.doc.teamKeys[t]), v => { S.chat[t] = v || {}; scheduleRender(); });
  setInterval(() => c.tick(), 500);
  setInterval(tickClock, 250);
  try { await navigator.wakeLock?.request('screen'); } catch { /* not critical */ }
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'visible') { try { await navigator.wakeLock?.request('screen'); } catch {} }
  });
  render();
}

let pending = false;
function scheduleRender() {
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => { pending = false; render(); });
}

function tickClock() {
  const el = $('#clock');
  if (!el || !c?.doc) return;
  const d = c.doc;
  const left = d.paused ? d.remainingMs : d.deadline ? d.deadline - db.now() : null;
  el.textContent = left == null ? '' : (d.paused ? '⏸ ' : '') + fmtClock(left);
}

function header() {
  const d = c.doc;
  const st = d.state;
  const label = { lobby: '광장 (대기 중)', jobs: '직업 고르기', turn: `${st?.turn}/${d.settings.turns}턴`, result: `${d.lastResolvedTurn}턴 결과`, ended: '게임 끝' }[d.phase];
  const running = ['jobs', 'turn', 'result'].includes(d.phase);
  return h('header', { class: 'host-top' },
    h('div', {}, h('h1', { class: 'display small' }, '요새전 진행자', d.test ? ' · 테스트' : ''), h('span', { class: 'hint' }, label)),
    h('span', { id: 'clock', class: 'clock' }),
    running ? h('button', { class: 'btn', onclick: () => (d.paused ? c.resume() : c.pause()) }, d.paused ? '▶ 재개' : '⏸ 일시정지') : null);
}

function render() {
  if (!c?.doc) return;
  const d = c.doc;
  if (deferWhileTyping(S, d.phase + d.lastResolvedTurn + c.active, render)) return;
  const banner = c.active ? h('p', { class: 'banner' }, '이 화면이 게임을 진행하고 있어요. 닫거나 잠들면 게임이 멈춰요.')
    : h('p', { class: 'banner bad' }, '다른 창에서 진행하고 있어요. ', h('button', { class: 'btn', onclick: async () => { await c.load(); render(); } }, '여기서 진행하기'));
  const body = d.phase === 'lobby' ? lobby() : d.phase === 'ended' ? ended() : running();
  mount(app, header(), banner, body);
  tickClock();
}

function rosterEditor() {
  if (!S.draft) S.draft = arr(c.doc.roster ? Object.values(c.doc.roster) : []).map(r => ({ name: r.name, team: r.team, bot: !!r.bot }));
  const rows = S.draft.map((r, i) => h('tr', {},
    h('td', {}, h('input', { class: 'keep-focus', value: r.name, 'aria-label': '이름', oninput: e => { r.name = e.target.value; } })),
    h('td', {}, h('select', { 'aria-label': '팀', onchange: e => { r.team = e.target.value; } }, TEAMS.map(t => h('option', { value: t, selected: r.team === t }, `${TEAM_EMOJI[t]} ${TEAM_NAME[t]}`)))),
    h('td', {}, h('button', { class: 'ghost', 'aria-label': '삭제', onclick: () => { S.draft.splice(i, 1); render(); } }, '✕'))));
  const counts = TEAMS.map(t => `${TEAM_EMOJI[t]} ${S.draft.filter(r => r.team === t).length}명`).join('  ');
  return h('section', { class: 'panel' },
    h('h2', {}, '명단'),
    h('p', { class: 'hint' }, '팀마다 3~7명이어야 해요. ', counts),
    h('table', { class: 'roster' }, h('tbody', {}, rows)),
    h('div', { class: 'row' },
      h('button', { class: 'btn', onclick: () => { S.draft.push({ name: '', team: TEAMS[S.draft.length % 3] }); render(); } }, '+ 사람 추가'),
      h('button', { class: 'btn primary', onclick: async () => {
        try { S.links = await c.setRoster(S.draft); S.draft = null; toast('명단을 저장했어요'); render(); }
        catch (e) { toast(e.message, false); }
      } }, '명단 저장')));
}

function linkList() {
  const links = c.links();
  if (!links.length) return null;
  const copy = async l => {
    try { await navigator.clipboard.writeText(l.link); toast(`${l.name} 링크를 복사했어요`); }
    catch { prompt('이 링크를 복사해 주세요', l.link); }
  };
  return h('section', { class: 'panel' },
    h('h2', {}, '개인 링크'),
    h('p', { class: 'hint' }, '각자에게 카톡 1:1로 보내 주세요. 다른 사람 링크로 들어가면 그 사람이 돼요.'),
    h('div', { class: 'links' }, TEAMS.map(t => h('div', { class: `link-col ${t}` }, h('h3', {}, TEAM_EMOJI[t], ' ', TEAM_NAME[t]),
      links.filter(l => l.team === t).map(l => h('div', { class: 'link-row' }, h('span', {}, l.name),
        l.bot ? h('a', { class: 'btn', href: l.link, target: '_blank', rel: 'noopener' }, '열기') : h('button', { class: 'btn', onclick: () => copy(l) }, '링크 복사')))))));
}

function settingsForm() {
  const s = c.doc.settings;
  const field = (key, label, unit) => h('label', { class: 'field' }, h('span', {}, label),
    h('input', { class: 'keep-focus', type: 'number', min: 0, value: s[key], onchange: e => c.setSettings({ [key]: Number(e.target.value) }).catch(err => toast(err.message, false)) }), unit ? h('em', {}, unit) : null);
  return h('section', { class: 'panel' }, h('h2', {}, '설정'),
    h('div', { class: 'fields' },
      field('turnSec', '턴 시간', '초'), field('turns', '총 턴 수', '턴'), field('jobPickSec', '직업 고르기', '초'), field('resultSec', '결과 보기', '초'),
      field('mineMin', '채굴 최소', '코인'), field('mineMax', '채굴 최대', '코인'), field('bombDamage', '폭탄 피해'),
      field('vaultA', '금고 A 시작', '코인'), field('vaultB', '금고 B 시작', '코인')),
    h('button', { class: 'ghost', onclick: () => c.setSettings({ ...DEFAULT_SETTINGS }).then(render) }, '기본값으로'));
}

function lobby() {
  const online = arr(c.lobbyList());
  return h('main', { class: 'host-grid' },
    h('div', {}, rosterEditor(), linkList()),
    h('div', {},
      h('section', { class: 'panel' }, h('h2', {}, '접속 현황'),
        h('p', {}, `${online.filter(x => x.online).length} / ${online.length}명 접속`),
        h('div', { class: 'row wrap' }, online.map(x => h('span', { class: `pill ${x.team}${x.online ? ' on' : ''}` }, x.name))),
        h('button', { class: 'btn primary big', onclick: () => c.startJobs().catch(e => toast(e.message, false)) }, '게임 시작')),
      settingsForm(),
      chatPanel()));
}

function running() {
  const d = c.doc, st = d.state;
  const people = Object.values(st.players);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'map');
  renderMap(svg, { people, bombs: st.bombs, showHp: true });
  const names = Object.fromEntries(people.map(p => [p.id, p.name]));
  const pidToPk = c.pidToPk();
  const actOf = pid => c.acts?.[pidToPk[pid]];
  const scores = TEAMS.map(t => h('div', { class: `score ${t}` }, h('span', {}, TEAM_EMOJI[t]), h('b', {}, st.vaults[t].A + st.vaults[t].B),
    h('small', {}, ` A${st.vaults[t].A} B${st.vaults[t].B}`)));
  const table = h('table', { class: 'players' },
    h('thead', {}, h('tr', {}, ['팀', '이름', '직업', '체력', '위치', '지갑', '이번 예약'].map(x => h('th', {}, x)))),
    h('tbody', {}, TEAMS.flatMap(t => people.filter(p => p.team === t).map(p => h('tr', { class: p.dead ? 'dead' : '' },
      h('td', {}, TEAM_EMOJI[t]), h('td', {}, p.name, p.bot ? ' 🤖' : ''), h('td', {}, p.job ? `${JOBS[p.job].emoji} ${JOBS[p.job].name}` : '—'),
      h('td', {}, p.dead ? '💀' : `${p.hp}/${p.maxHp}`), h('td', {}, p.dead ? '—' : LOC_NAME[p.loc]), h('td', {}, p.wallet),
      h('td', {}, describe(actOf(p.id), names)))))));
  const log = arr(d.log).slice().reverse().slice(0, 200).map(e => h('div', { class: 'log-line' + (e.public ? ' public' : '') }, h('i', {}, `${e.turn}턴`), formatEvent(e, names)));
  return h('main', { class: 'host-grid' },
    h('div', {}, h('div', { class: 'scores' }, scores), h('div', { class: 'map-wrap' }, svg), h('section', { class: 'panel' }, h('h2', {}, '전체 로그'), h('div', { class: 'log tall' }, log))),
    h('div', {}, h('section', { class: 'panel scroll-x' }, table), d.test ? linkList() : null, chatPanel()));
}

function describe(a, names) {
  if (!a) return '—';
  const n = id => names[id] || '?';
  return {
    wait: '대기', move: `→ ${LOC_NAME[a.to]}`, attack: `⚔️ ${n(a.target)}`, guard: `🛡️ 금고 ${a.vault}`, mine: '⛏️ 채굴',
    raid: `💰 ${TEAM_NAME[a.team]} ${a.vault}`, bomb: '💣 폭탄', selfdestruct: '💥 자폭', heal: `💉 ${n(a.target)}`,
    shield: `🔰 ${n(a.target)}`, bind: `🔒 ${n(a.target)}`, stealth: `👤 ${n(a.target)}`,
  }[a.type] || a.type;
}

function chatPanel() {
  const t = S.tab;
  const tab = (k, label) => h('button', { class: t === k ? 'on' : '', onclick: () => { S.tab = k; render(); } }, label);
  const send = text => db.push(t === 'all' ? P.chatAll : P.chatTeam(c.doc.teamKeys[t]), { uid: db.uid, name: '진행자', text, ts: db.now() })
    .catch(() => toast('보내지 못했어요', false));
  return h('section', { class: 'panel' }, h('h2', {}, '채팅'),
    h('div', { class: 'tab-row' }, tab('all', '📢 전체'), TEAMS.map(x => tab(x, `${TEAM_EMOJI[x]} ${TEAM_NAME[x]}`))),
    h('div', { class: 'keep-focus-wrap' }, chatBox(S.chat[t], db.uid, send, t === 'all' ? '진행자로 전체에 말하기' : `${TEAM_NAME[t]}팀에 말하기`)));
}

function ended() {
  const f = c.doc.final || {};
  const sc = f.scores || {};
  const order = [...TEAMS].sort((a, b) => (sc[b] || 0) - (sc[a] || 0));
  const win = arr(f.winners);
  return h('main', { class: 'ended' },
    h('h1', { class: 'display' }, win.length > 1 ? '공동 우승!' : `${TEAM_EMOJI[win[0]]} ${TEAM_NAME[win[0]]}팀 우승!`),
    h('ol', { class: 'podium' }, order.map(t => h('li', { class: `${t}${win.includes(t) ? ' win' : ''}` }, h('span', {}, TEAM_EMOJI[t], ' ', TEAM_NAME[t]), h('b', {}, sc[t])))),
    h('section', { class: 'awards' }, arr(f.awards).map(a => h('div', { class: 'award' }, h('b', {}, a.label), h('span', {}, arr(a.names).length ? `${arr(a.names).join(', ')} (${a.value})` : '없음')))),
    h('a', { class: 'btn primary', href: `host.html${USE_EMULATOR ? '?emu=1' : ''}` }, '새 게임 만들기'),
    chatPanel());
}

const gid = q.get('g'), hk = q.get('h');
if (gid && hk) hostPage(gid, hk); else landing();
