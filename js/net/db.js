const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

export function randomKey(len = 12) {
  const bytes = new Uint8Array(len);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, b => ALPHA[b % ALPHA.length]).join('');
}

export function paths(gid) {
  const g = `games/${gid}`;
  return {
    root: g,
    meta: `${g}/meta`,
    hostKeys: hk => `${g}/hostKeys/${hk}`,
    hosts: uid => `${g}/hosts/${uid}`,
    playerKeys: pk => (pk ? `${g}/playerKeys/${pk}` : `${g}/playerKeys`),
    who: uid => `${g}/who/${uid}`,
    host: `${g}/host`,
    pub: `${g}/pub`,
    pv: pk => `${g}/pv/${pk}`,
    tv: tk => `${g}/tv/${tk}`,
    me: pk => `${g}/me/${pk}`,
    act: pk => (pk ? `${g}/act/${pk}` : `${g}/act`),
    req: pk => (pk ? `${g}/req/${pk}` : `${g}/req`),
    presence: pk => (pk ? `${g}/presence/${pk}` : `${g}/presence`),
    chatAll: `${g}/chat/all`,
    chatTeam: tk => `${g}/chat/team/${tk}`,
  };
}

const split = p => p.split('/').filter(Boolean);

function assertNoUndefined(v, where) {
  if (v === undefined) throw new Error(`value contains undefined at ${where}`);
  if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) assertNoUndefined(x, `${where}/${k}`);
}
const copy = v => (v === undefined ? null : structuredClone(v));

function prune(obj) {
  if (obj === null || typeof obj !== 'object') return obj;
  for (const k of Object.keys(obj)) {
    obj[k] = prune(obj[k]);
    if (obj[k] === null || obj[k] === undefined) delete obj[k];
  }
  return Object.keys(obj).length ? obj : null;
}

// In-memory adapter for tests: same surface as the Firebase adapter, no rules.
export function makeMemoryDb(clock = () => Date.now(), uid = 'memory-host') {
  let root = {};
  const listeners = new Set();
  let pushCount = 0;

  const read = path => {
    let cur = root;
    for (const k of split(path)) {
      if (cur === null || typeof cur !== 'object' || !(k in cur)) return null;
      cur = cur[k];
    }
    return copy(cur);
  };
  const write = (path, value) => {
    const keys = split(path);
    if (!keys.length) { root = prune(copy(value)) || {}; return; }
    let cur = root;
    for (const k of keys.slice(0, -1)) {
      if (cur[k] === null || typeof cur[k] !== 'object') cur[k] = {};
      cur = cur[k];
    }
    cur[keys.at(-1)] = copy(value);
    root = prune(root) || {};
  };
  const notify = changed => {
    for (const l of [...listeners]) {
      const a = split(l.path).join('/'), b = split(changed).join('/');
      if (!(a === b || a.startsWith(b + '/') || b.startsWith(a + '/') || !a || !b)) continue;
      const v = read(l.path), j = JSON.stringify(v);
      if (j === l.last) continue; // like Firebase: only fire when the value really changed
      l.last = j;
      l.cb(v);
    }
  };

  return {
    uid,
    now: () => clock(),
    async get(path) { return read(path); },
    async set(path, value) { assertNoUndefined(value, path); write(path, value); notify(path); },
    async update(base, patch) {
      assertNoUndefined(patch, base);
      for (const [k, v] of Object.entries(patch)) write(`${base}/${k}`, v);
      notify(base);
    },
    async remove(path) { write(path, null); notify(path); },
    async push(path, value) {
      const key = `m${String(++pushCount).padStart(8, '0')}`;
      write(`${path}/${key}`, value);
      notify(`${path}/${key}`);
      return key;
    },
    on(path, cb) {
      const v = read(path);
      const l = { path, cb, last: JSON.stringify(v) };
      listeners.add(l);
      cb(v);
      return () => listeners.delete(l);
    },
  };
}

// Firebase compat adapter (browser: window.firebase from vendor/*.js).
export async function makeFirebaseDb(config, { emulator = false, fb = globalThis.firebase } = {}) {
  const app = fb.apps.length ? fb.app() : fb.initializeApp(config);
  const auth = app.auth();
  const database = app.database();
  if (emulator) {
    auth.useEmulator('http://127.0.0.1:9099');
    database.useEmulator('127.0.0.1', 9000);
  }
  const cred = auth.currentUser ? { user: auth.currentUser } : await auth.signInAnonymously();
  let offset = 0;
  database.ref('.info/serverTimeOffset').on('value', s => { offset = s.val() || 0; });
  const ref = p => database.ref(p);
  return {
    uid: cred.user.uid,
    now: () => Date.now() + offset,
    async get(path) { const s = await ref(path).get(); return s.exists() ? s.val() : null; },
    set: (path, value) => ref(path).set(value),
    update: (base, patch) => ref(base).update(patch),
    remove: path => ref(path).remove(),
    async push(path, value) { const r = ref(path).push(); await r.set(value); return r.key; },
    on(path, cb, onError) {
      const r = ref(path);
      const h = s => cb(s.exists() ? s.val() : null);
      r.on('value', h, onError || (() => cb(null)));
      return () => r.off('value', h);
    },
  };
}
