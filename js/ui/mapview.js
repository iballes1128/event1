import { LOC_NAME, TEAM_EMOJI, JOBS } from '../engine/constants.js';

export const NODE_POS = {
  F_duck: [180, 46], mine: [180, 158], tA: [64, 118], tB: [296, 118],
  F_squid: [58, 262], F_hamster: [302, 262], tC: [180, 286],
};
const EDGES = [['F_duck', 'mine'], ['F_hamster', 'mine'], ['F_squid', 'mine'], ['F_duck', 'tA'], ['F_squid', 'tA'],
  ['F_duck', 'tB'], ['F_hamster', 'tB'], ['F_squid', 'tC'], ['F_hamster', 'tC']];
const NS = 'http://www.w3.org/2000/svg';

function s(tag, attrs = {}, text) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
  if (text != null) el.textContent = text;
  return el;
}

// people: [{id,name,team,job,loc,dead,stealth,enemy}]; bombs: [{loc}]
export function renderMap(svg, { people = [], bombs = [], myId = null, selectable = [], showHp = false }, onPick) {
  svg.replaceChildren();
  svg.setAttribute('viewBox', '0 0 360 320');
  for (const [a, b] of EDGES) {
    const [x1, y1] = NODE_POS[a], [x2, y2] = NODE_POS[b];
    const tunnel = a.startsWith('t') || b.startsWith('t');
    svg.append(s('line', { x1, y1, x2, y2, class: tunnel ? 'edge tunnel' : 'edge' }));
  }
  for (const [loc, [x, y]] of Object.entries(NODE_POS)) {
    const fort = loc.startsWith('F_');
    const team = fort ? loc.slice(2) : null;
    const pickable = selectable.includes(loc);
    const g = s('g', { class: `node ${fort ? 'fort ' + team : loc === 'mine' ? 'mine' : 'tunnel'}${pickable ? ' pick' : ''}`, tabindex: pickable ? 0 : null, role: pickable ? 'button' : null, 'aria-label': pickable ? `${LOC_NAME[loc]}으로 이동` : LOC_NAME[loc] });
    if (fort) g.append(s('rect', { x: x - 44, y: y - 24, width: 88, height: 48, rx: 10 }));
    else if (loc === 'mine') g.append(s('polygon', { points: `${x},${y - 30} ${x + 40},${y + 22} ${x - 40},${y + 22}` }));
    else g.append(s('ellipse', { cx: x, cy: y, rx: 34, ry: 20 }));
    g.append(s('text', { x, y: fort ? y - 9 : loc === 'mine' ? y + 2 : y - 4, class: 'node-label' }, (fort ? TEAM_EMOJI[team] + ' ' : loc === 'mine' ? '⛏️ ' : '') + LOC_NAME[loc]));
    if (pickable && onPick) {
      g.addEventListener('click', () => onPick(loc));
      g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') onPick(loc); });
    }
    svg.append(g);
    const here = people.filter(p => p.loc === loc && !p.dead);
    here.forEach((p, i) => {
      const cols = Math.min(here.length, 5);
      const tx = x - ((cols - 1) * 17) / 2 + (i % 5) * 17;
      const ty = y + (fort ? 10 : 22) + Math.floor(i / 5) * 18;
      const tok = s('g', { class: `token ${p.team}${p.enemy ? ' enemy' : ''}${p.id === myId ? ' me' : ''}${p.stealth ? ' stealth' : ''}` });
      tok.append(s('circle', { cx: tx, cy: ty, r: 8 }));
      tok.append(s('text', { x: tx, y: ty + 3.5, class: 'tok-label' }, (p.name || '?').slice(0, 1)));
      tok.append(s('title', {}, `${p.name} · ${JOBS[p.job]?.name || ''}${showHp && p.hp != null ? ` · 체력 ${p.hp}` : ''}${p.stealth ? ' · 은신' : ''}`));
      svg.append(tok);
    });
    const nb = bombs.filter(b => b.loc === loc).length;
    if (nb) svg.append(s('text', { x: x + (fort ? 40 : 30), y: y - 16, class: 'bomb' }, '💣' + (nb > 1 ? nb : '')));
  }
}
