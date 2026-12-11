export const $ = (sel, root = document) => root.querySelector(sel);

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function mount(root, ...children) {
  root.replaceChildren(...children.flat().filter(Boolean));
}

let toastTimer;
export function toast(text, ok = true) {
  let t = document.getElementById('toast');
  if (!t) { t = h('div', { id: 'toast', role: 'status' }); document.body.append(t); }
  t.textContent = text;
  t.className = ok ? 'show' : 'show bad';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = ''; }, 2600);
}

export function longPress(el, ms, fn) {
  let timer = null, fired = false;
  const start = () => { fired = false; timer = setTimeout(() => { fired = true; fn(); }, ms); };
  const cancel = () => clearTimeout(timer);
  el.addEventListener('pointerdown', start);
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(e => el.addEventListener(e, cancel));
  el.addEventListener('click', e => { if (fired) { e.preventDefault(); e.stopImmediatePropagation(); fired = false; } }, true);
  el.addEventListener('contextmenu', e => e.preventDefault());
}

export function fmtClock(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function sheet(title, body, onClose) {
  const close = () => { wrap.remove(); onClose && onClose(); };
  const wrap = h('div', { class: 'sheet-wrap', onclick: e => { if (e.target === wrap) close(); } },
    h('div', { class: 'sheet', role: 'dialog', 'aria-label': title },
      h('div', { class: 'sheet-head' }, h('h2', {}, title), h('button', { class: 'ghost', onclick: close, 'aria-label': '닫기' }, '✕')),
      h('div', { class: 'sheet-body' }, body)));
  document.body.append(wrap);
  return close;
}

export function chatBox(msgs, myUid, onSend, placeholder = '메시지 입력…') {
  const list = h('div', { class: 'chat-list' },
    Object.values(msgs || {}).slice(-80).map(m => h('div', { class: 'msg' + (m.uid === myUid ? ' mine' : '') + (m.name === '진행자' ? ' host' : '') },
      h('b', {}, m.name), ' ', m.text)));
  const input = h('input', { type: 'text', maxlength: 200, placeholder, 'aria-label': placeholder });
  const send = () => { const v = input.value.trim(); if (v) { onSend(v); input.value = ''; } };
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) send(); });
  const box = h('div', { class: 'chat' }, list, h('div', { class: 'chat-input' }, input, h('button', { class: 'btn', onclick: send }, '전송')));
  requestAnimationFrame(() => { list.scrollTop = list.scrollHeight; });
  return box;
}

// True while the user is typing in a form field; used to postpone re-renders.
export function isTyping() {
  const a = document.activeElement;
  return !!a && ['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName);
}

export function deferWhileTyping(state, phase, renderFn) {
  if (isTyping() && state.lastPhase === phase) {
    if (!state.deferred) {
      state.deferred = true;
      document.addEventListener('focusout', () => setTimeout(() => { state.deferred = false; renderFn(); }, 0), { once: true });
    }
    return true;
  }
  state.lastPhase = phase;
  return false;
}
