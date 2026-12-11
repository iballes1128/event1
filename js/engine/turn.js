import { TEAMS, FORTRESS, JOBS, COOLDOWN, SELF_DESTRUCT_DMG, BOMB_FUSE } from './constants.js';
import { clone } from './state.js';
import { canAct, validateAction } from './actions.js';
import { rngInt, shuffle } from './rng.js';

const RAID_SHARE = [0, 10, 5, 3]; // by number of raiders; 4+ → 2

function bySpeed(ctx, ids) {
  const P = ctx.st.players;
  return shuffle(ctx.rng, [...ids]).sort((a, b) => JOBS[P[b].job].spd - JOBS[P[a].job].spd);
}

function witnesses(ctx, loc, ...ids) {
  const set = new Set();
  for (const p of Object.values(ctx.st.players)) if (!p.dead && p.loc === loc) set.add(p.team);
  for (const id of ids) if (id && ctx.st.players[id]) set.add(ctx.st.players[id].team);
  return [...set];
}

function emit(ctx, e) {
  const ev = { turn: ctx.T, ...e };
  if (!ev.witnesses) ev.witnesses = witnesses(ctx, ev.loc, ev.actor, ev.target);
  if (ev.actor && ctx.st.players[ev.actor]?.stealth) ev.stealthActor = true;
  ctx.events.push(ev);
  return ev;
}

const ownTeam = (ctx, id) => [ctx.st.players[id].team];

export function damage(ctx, targetId, amount, killerId) {
  const t = ctx.st.players[targetId];
  if (t.dead) return;
  if (t.shield > 0 && amount > 0) {
    amount = Math.max(0, amount - 1);
    t.shield = 0;
    emit(ctx, { kind: 'shieldAbsorb', target: targetId, loc: t.loc });
  }
  t.hp -= amount;
  if (t.hp > 0) return;
  t.hp = 0;
  t.dead = true;
  t.diedTurn = ctx.T;
  t.shield = 0;
  t.stealth = false;
  emit(ctx, { kind: 'death', actor: killerId || undefined, target: targetId, loc: t.loc });
  if (t.wallet > 0) {
    if (killerId) {
      ctx.st.players[killerId].wallet += t.wallet;
      emit(ctx, { kind: 'coinTransfer', actor: killerId, target: targetId, amount: t.wallet, loc: t.loc });
    } else {
      emit(ctx, { kind: 'coinLost', target: targetId, amount: t.wallet, loc: t.loc });
    }
    t.wallet = 0;
  }
  if (killerId) {
    ctx.st.stats[killerId].kills += 1;
    if (ctx.selfdestruct.has(targetId)) {
      emit(ctx, { kind: 'suicideHit', actor: targetId, target: killerId, amount: SELF_DESTRUCT_DMG, loc: t.loc });
      damage(ctx, killerId, SELF_DESTRUCT_DMG, null);
    }
  }
}

function attackDamage(att, def) {
  if (att.job === 'guard' && def.job === 'thief') return 2;
  if (att.job === 'thief' && def.job === 'guard') return 1.5;
  return JOBS[att.job].atk;
}

function useCooldown(ctx, p, key) {
  p.cd[key] = ctx.T + COOLDOWN + 1;
}

function finalizeActions(ctx, actions) {
  const acts = {};
  for (const id of Object.keys(ctx.st.players)) {
    if (!canAct(ctx.st, id)) continue;
    const a = actions[id];
    if (!a) { acts[id] = { type: 'wait', implicit: true }; continue; }
    const v = validateAction(ctx.st, id, a);
    if (v.ok) acts[id] = a;
    else {
      emit(ctx, { kind: 'actionFailed', actor: id, reason: v.reason, loc: ctx.st.players[id].loc, witnesses: ownTeam(ctx, id) });
      acts[id] = { type: 'wait' };
    }
  }
  return acts;
}

function applyStrategists(ctx, acts) {
  const P = ctx.st.players;
  const ids = Object.keys(acts).filter(id => ['bind', 'stealth'].includes(acts[id].type));
  for (const id of bySpeed(ctx, ids)) {
    const p = P[id], a = acts[id], t = P[a.target];
    if (t.dead || t.loc !== p.loc) {
      emit(ctx, { kind: 'actionFailed', actor: id, reason: '대상이 같은 장소에 없어요', loc: p.loc, witnesses: ownTeam(ctx, id) });
      continue;
    }
    useCooldown(ctx, p, a.type);
    if (a.type === 'bind') {
      ctx.bound.add(t.id);
      emit(ctx, { kind: 'bind', actor: id, target: t.id, loc: p.loc });
    } else {
      t.stealth = true;
      emit(ctx, { kind: 'stealth', actor: id, target: t.id, loc: p.loc, witnesses: ownTeam(ctx, id) });
    }
  }
}

function guardOf(ctx, acts, team, vault) {
  return Object.values(ctx.st.players).find(p => p.team === team && p.job === 'guard' && !p.dead
    && p.loc === FORTRESS[team] && !ctx.bound.has(p.id) && acts[p.id]?.type === 'guard' && acts[p.id].vault === vault);
}

function applyRaids(ctx, acts) {
  const P = ctx.st.players;
  const groups = {};
  for (const id of Object.keys(acts)) {
    const a = acts[id];
    if (a.type !== 'raid') continue;
    if (ctx.bound.has(id)) { emit(ctx, { kind: 'bound', target: id, loc: P[id].loc }); continue; }
    (groups[`${a.team}|${a.vault}`] ||= []).push(id);
  }
  for (const [key, raiders] of Object.entries(groups)) {
    const [team, vault] = key.split('|');
    const loc = FORTRESS[team];
    const guard = guardOf(ctx, acts, team, vault);
    if (guard) {
      ctx.st.stats[guard.id].blocks += raiders.length;
      for (const r of raiders) {
        emit(ctx, { kind: 'raidBlocked', actor: r, target: guard.id, team, vault, loc });
        damage(ctx, r, 1, null);
      }
      continue;
    }
    const n = raiders.length;
    const bal = ctx.st.vaults[team][vault];
    const share = bal >= 10 ? (RAID_SHARE[n] ?? 2) : Math.floor(bal / n);
    if (share <= 0) {
      for (const r of raiders) {
        emit(ctx, { kind: 'raidFail', actor: r, team, vault, loc });
        damage(ctx, r, 1, null);
      }
      continue;
    }
    ctx.st.vaults[team][vault] -= share * n;
    for (const r of raiders) {
      P[r].wallet += share;
      ctx.st.stats[r].stolen += share;
      emit(ctx, { kind: 'raid', actor: r, team, vault, amount: share, loc });
    }
    emit(ctx, { kind: 'vaultRobbed', team, vault, amount: share * n, public: true, witnesses: [...TEAMS] });
  }
}

function applyRest(ctx, acts) {
  const P = ctx.st.players;
  const ids = Object.keys(acts).filter(id => !['bind', 'stealth', 'raid'].includes(acts[id].type));
  for (const id of bySpeed(ctx, ids)) {
    const p = P[id], a = acts[id];
    if (p.dead) continue;
    if (ctx.bound.has(id)) {
      if (a.type !== 'wait') emit(ctx, { kind: 'bound', target: id, loc: p.loc });
      continue;
    }
    const t = a.target ? P[a.target] : null;
    switch (a.type) {
      case 'wait':
        if (a.implicit) break;
        emit(ctx, { kind: 'wait', actor: id, loc: p.loc, witnesses: ownTeam(ctx, id) });
        break;
      case 'move': {
        const from = p.loc;
        p.loc = a.to;
        emit(ctx, { kind: 'move', actor: id, from, to: a.to, loc: a.to,
          witnesses: [...new Set([...witnesses(ctx, from), ...witnesses(ctx, a.to)])] });
        break;
      }
      case 'attack':
        if (t.dead || t.loc !== p.loc) {
          emit(ctx, { kind: 'attackMiss', actor: id, target: t.id, loc: p.loc, witnesses: ownTeam(ctx, id) });
        } else {
          const dmg = attackDamage(p, t);
          emit(ctx, { kind: 'attack', actor: id, target: t.id, amount: dmg, loc: p.loc });
          damage(ctx, t.id, dmg, id);
        }
        break;
      case 'mine': {
        const amt = rngInt(ctx.rng, ctx.st.settings.mineMin, ctx.st.settings.mineMax);
        p.wallet += amt;
        ctx.st.stats[id].mined += amt;
        emit(ctx, { kind: 'mine', actor: id, amount: amt, loc: p.loc });
        break;
      }
      case 'heal':
        if (t.dead || t.loc !== p.loc) {
          emit(ctx, { kind: 'healFail', actor: id, target: t.id, reason: '대상이 같은 장소에 없어요', loc: p.loc, witnesses: ownTeam(ctx, id) });
        } else if (t.hp >= t.maxHp) {
          emit(ctx, { kind: 'healFail', actor: id, target: t.id, reason: '체력이 이미 가득 차 있어요', loc: p.loc, witnesses: ownTeam(ctx, id) });
        } else {
          t.hp = Math.min(t.maxHp, t.hp + 1);
          useCooldown(ctx, p, 'heal');
          emit(ctx, { kind: 'heal', actor: id, target: t.id, amount: 1, loc: p.loc });
        }
        break;
      case 'shield':
        if (t.dead || t.loc !== p.loc) {
          emit(ctx, { kind: 'actionFailed', actor: id, reason: '대상이 같은 장소에 없어요', loc: p.loc, witnesses: ownTeam(ctx, id) });
        } else {
          t.shield = 1;
          useCooldown(ctx, p, 'shield');
          emit(ctx, { kind: 'shieldOn', actor: id, target: t.id, loc: p.loc, witnesses: ownTeam(ctx, id) });
        }
        break;
      case 'bomb': {
        const bomb = { id: ctx.st.nextBombId++, loc: p.loc, team: p.team, owner: id, explodeTurn: ctx.T + BOMB_FUSE };
        ctx.st.bombs.push(bomb);
        useCooldown(ctx, p, 'bomb');
        emit(ctx, { kind: 'bombPlaced', actor: id, loc: p.loc, team: p.team, explodeTurn: bomb.explodeTurn, witnesses: ownTeam(ctx, id) });
        break;
      }
      case 'selfdestruct':
        emit(ctx, { kind: 'selfdestructReady', actor: id, loc: p.loc, witnesses: ownTeam(ctx, id) });
        break;
      case 'guard':
        emit(ctx, { kind: 'guardOn', actor: id, vault: a.vault, loc: p.loc, witnesses: ownTeam(ctx, id) });
        break;
    }
  }
}

export function resolveTurn(input, actions, rng) {
  const st = clone(input);
  const ctx = { st, T: st.turn, events: [], rng, bound: new Set(), selfdestruct: new Set() };
  for (const p of Object.values(st.players)) p.stealth = false;
  const acts = finalizeActions(ctx, actions || {});
  for (const id of Object.keys(acts)) if (acts[id].type === 'selfdestruct') ctx.selfdestruct.add(id);
  applyStrategists(ctx, acts);
  applyRaids(ctx, acts);
  applyRest(ctx, acts);
  endOfTurn(ctx);
  st.turn += 1;
  return { state: st, events: ctx.events };
}

function endOfTurn(ctx) {
  const { st, T } = ctx;
  // 4. bombs
  const remaining = [];
  for (const b of st.bombs) {
    if (b.explodeTurn !== T) { remaining.push(b); continue; }
    emit(ctx, { kind: 'bombExplode', loc: b.loc, team: b.team, witnesses: witnesses(ctx, b.loc, b.owner) });
    for (const p of Object.values(st.players)) {
      if (p.dead || p.loc !== b.loc || p.team === b.team) continue;
      emit(ctx, { kind: 'bombHit', target: p.id, amount: st.settings.bombDamage, loc: b.loc });
      damage(ctx, p.id, st.settings.bombDamage, null);
    }
  }
  st.bombs = remaining;
  // 5. respawn those who rested this turn
  for (const p of Object.values(st.players)) {
    if (!p.dead || p.diedTurn !== T - 1) continue;
    p.dead = false;
    p.diedTurn = null;
    p.loc = FORTRESS[p.team];
    p.hp = p.maxHp;
    p.shield = 0;
    emit(ctx, { kind: 'respawn', target: p.id, loc: p.loc, witnesses: [p.team] });
  }
  // 6. deposit
  for (const p of Object.values(st.players)) {
    if (p.dead || p.wallet <= 0 || p.loc !== FORTRESS[p.team]) continue;
    const v = st.vaults[p.team];
    const vault = v.B < v.A ? 'B' : 'A';
    v[vault] += p.wallet;
    st.stats[p.id].deposited += p.wallet;
    emit(ctx, { kind: 'deposit', actor: p.id, vault, amount: p.wallet, loc: p.loc, witnesses: [p.team] });
    p.wallet = 0;
  }
}

export function isGameOver(state) {
  return state.turn > state.settings.turns;
}

export function teamTotals(state) {
  return Object.fromEntries(TEAMS.map(t => [t, state.vaults[t].A + state.vaults[t].B]));
}

export function winners(state) {
  const tot = teamTotals(state);
  const max = Math.max(...Object.values(tot));
  return TEAMS.filter(t => tot[t] === max);
}
