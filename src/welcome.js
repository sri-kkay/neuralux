// The welcome screen shown when Neuralux opens: greeting, a one-line recap of
// the week, a note worth revisiting, the edit streak and brain stats. With the
// lock on, it asks for Touch ID, a PIN or a password before showing any of it.
import { h } from './dom.js';
import { Assistant } from './assistant.js';

const DAY = 864e5;
const LOCK = 'neuralux-lock';
const LINE = 'neuralux-welcome-line';

const sod = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const daysBack = (k) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - k); return d.getTime(); };
const ago = (t) => {
  const d = Math.max(0, (Date.now() - t) / DAY);
  if (d < 1) return 'today';
  if (d < 2) return 'yesterday';
  if (d < 14) return `${Math.floor(d)} days ago`;
  if (d < 60) return `${Math.floor(d / 7)} weeks ago`;
  if (d < 365) return `${Math.floor(d / 30)} months ago`;
  const y = Math.floor(d / 365);
  return y === 1 ? 'a year ago' : `${y} years ago`;
};

const ICON = {
  arrow: '<svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  lock: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  finger: '<svg viewBox="0 0 24 24"><path d="M12 11v3.5a6 6 0 0 1-1.2 3.6M8.5 7.2A5 5 0 0 1 17 11v2.5M7 11a5 5 0 0 1 .4-2M17 16.5c-.2 1.2-.6 2.3-1.1 3.3M14.5 11v3a9 9 0 0 1-1.6 5.2M9.5 11a2.5 2.5 0 0 1 5 0M9.5 11v2.5a6 6 0 0 1-1.3 3.7M5.2 8.5A8 8 0 0 1 19 9.5"/></svg>',
};

// PIN boxes keep digits only, whatever is typed or pasted.
export const digitsOnly = (e) => { const v = e.target.value.replace(/\D/g, ''); if (v !== e.target.value) e.target.value = v; };

// ---- lock storage: this device only, never in the vault ---------------------
const getS = (host, k) => { try { return host.getSecret ? host.getSecret(k) : localStorage.getItem(k); } catch { return null; } };
const setS = (host, k, v) => {
  try {
    if (host.setSecret) host.setSecret(k, v ?? null);
    else if (v != null) localStorage.setItem(k, v);
    else localStorage.removeItem(k);
  } catch { /* storage blocked */ }
};
export const lockGet = (host) => { try { return JSON.parse(getS(host, LOCK) || 'null'); } catch { return null; } };
export const lockSet = (host, v) => setS(host, LOCK, v ? JSON.stringify(v) : null);

const b64 = (u8) => btoa(String.fromCharCode(...u8));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function derive(code, salt, iter) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256));
}
// Only a salted PBKDF2 hash is kept; the PIN or password itself never is.
export async function makeLock(kind, code, touch) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iter = 210000;
  return { kind, iter, salt: b64(salt), hash: b64(await derive(code, salt, iter)), touch: !!touch };
}
async function checkCode(lock, code) {
  const got = await derive(code, unb64(lock.salt), lock.iter);
  const want = unb64(lock.hash);
  let diff = got.length ^ want.length;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i];
  return diff === 0;
}

// Touch ID through Obsidian's Electron on a Mac. Null on phones, Windows,
// Linux, Macs without Touch ID, and in the browser preview.
export function touchId() {
  if (window.__bvTouch) return window.__bvTouch; // dev preview only
  try {
    if (typeof process === 'undefined' || process.platform !== 'darwin') return null;
    const req = window.require;
    const remote = req?.('electron')?.remote || (() => { try { return req?.('@electron/remote'); } catch { return null; } })();
    const sp = remote?.systemPreferences;
    return sp?.canPromptTouchID?.() ? sp : null;
  } catch { return null; }
}

// ---- numbers for the cards ------------------------------------------------
function brainStats(d) {
  const now = Date.now();
  const active = new Map(); // day start -> notes created or edited that day
  const bump = (t) => { if (t) active.set(sod(t), (active.get(sod(t)) || 0) + 1); };
  for (const n of d.notes) {
    bump(n.time);
    if (n.mtime && sod(n.mtime) !== sod(n.time)) bump(n.mtime);
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(n.name); // a daily note counts for its day
    if (m) { const t = new Date(+m[1], +m[2] - 1, +m[3]).getTime(); if (!active.has(t)) active.set(t, 1); }
  }
  // Streak: days in a row with activity, counting from today (or yesterday if today is still empty).
  let k = active.has(daysBack(0)) ? 0 : 1, streak = 0;
  while (active.has(daysBack(k))) { streak++; k++; }
  const week = [];
  for (let i = 6; i >= 0; i--) {
    const t = daysBack(i);
    week.push({ t, n: active.get(t) || 0, label: new Date(t).toLocaleDateString(undefined, { weekday: 'narrow' }), today: i === 0 });
  }
  const since = now - 7 * DAY;
  const weekIds = [...d.notes.keys()].filter((i) => Math.max(d.notes[i].mtime || 0, d.notes[i].time || 0) >= since)
    .sort((a, b) => (d.notes[b].mtime || 0) - (d.notes[a].mtime || 0));
  const ac = new Map();
  for (const i of weekIds) ac.set(d.notes[i].area, (ac.get(d.notes[i].area) || 0) + 1);
  const areas = [...ac.entries()].sort((a, b) => (a[0] === 'Core') - (b[0] === 'Core') || b[1] - a[1]);
  return { streak, week, weekIds, topArea: areas[0]?.[0] || null };
}

// An older, well-linked note, a different one each day.
function revisit(d) {
  const old = Date.now() - 30 * DAY;
  const skip = (n) => /^\d{4}-\d{2}-\d{2}$/.test(n.name) || /^(06 Chats|Templates|05 Archive)\//.test(n.path);
  let pool = [...d.notes.keys()].filter((i) => !skip(d.notes[i]) && (d.notes[i].mtime || d.notes[i].time) < old);
  if (!pool.length) pool = [...d.notes.keys()].filter((i) => !skip(d.notes[i]));
  if (!pool.length) return -1;
  pool.sort((a, b) => d.notes[b].deg - d.notes[a].deg || a - b);
  pool = pool.slice(0, 30);
  const day = Math.floor(sod(Date.now()) / DAY);
  return pool[(day * 2654435761 >>> 0) % pool.length];
}

export class Welcome {
  constructor(ui) {
    this.ui = ui;
    this.lock = lockGet(ui.host);
    this.locked = !!this.lock;
    this.tries = 0;
    this.build();
    ui.root.classList.add('bv-welcome-on');
    ui.root.classList.toggle('bv-locked', this.locked);
    ui.root.append(this.el);
    this.tick();
    this.clock = setInterval(() => this.tick(), 15000);
    if (this.locked) this.showLock();
    else this.showCards();
  }

  build() {
    this.date = h('div', { class: 'bv-wl-date' });
    this.hi = h('h1', { class: 'bv-wl-hi' });
    this.sub = h('div', { class: 'bv-wl-sub' });
    this.cards = h('div', { class: 'bv-wl-cards' });
    this.lockBox = h('div', { class: 'bv-wl-lock' });
    this.go = h('button', { class: 'bv-wl-go', onclick: () => this.enter() }, 'Enter your brain', h('span', { html: ICON.arrow }));
    this.hint = h('div', { class: 'bv-wl-hint' }, 'Press Enter');
    this.el = h('div', { class: 'bv-welcome' },
      h('div', { class: 'bv-wl-glow' }),
      h('div', { class: 'bv-wl-inner' }, this.date, this.hi, this.sub, this.lockBox, this.cards, h('div', { class: 'bv-wl-foot' }, this.go, this.hint)));
    this.el.addEventListener('keydown', (e) => {
      if (this.focusKey(e)) return;
      if (e.key === 'Enter' && !this.locked && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); this.enter(); }
      e.stopPropagation();
    });
  }

  // F toggles focus (full screen), Esc leaves it. PINs are digits only, so F is free
  // there; in a password box F is a letter, so it types.
  focusKey(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    const inPw = e.target instanceof HTMLInputElement && e.target.inputMode !== 'numeric';
    if ((e.key === 'f' || e.key === 'F') && !inPw) this.ui.toggleFocus();
    else if (e.key === 'Escape' && this.ui.focusOn) this.ui.toggleFocus(false);
    else return false;
    e.preventDefault(); e.stopPropagation();
    return true;
  }

  tick() {
    const now = new Date();
    const hr = now.getHours();
    const part = hr < 5 ? 'Good evening' : hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
    const name = (this.ui.s.name || '').trim();
    this.hi.textContent = name ? `${part}, ${name}` : part;
    const wd = now.toLocaleDateString(undefined, { weekday: 'short' });
    const md = now.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const tm = now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    this.date.textContent = `${wd} · ${md} · ${tm}`.toUpperCase();
  }

  // ---- lock ---------------------------------------------------------------
  showLock() {
    const L = this.lock;
    const B = this.lockBox;
    B.innerHTML = '';
    this.sub.textContent = 'Neuralux is locked.';
    const pin = L.kind === 'pin';
    const inp = h('input', {
      class: 'bv-wl-code', type: 'password', autocomplete: 'off', spellcheck: 'false',
      placeholder: pin ? 'Enter PIN' : 'Enter password', inputmode: pin ? 'numeric' : null, maxlength: pin ? 12 : 128, oninput: pin ? digitsOnly : null,
    });
    const err = h('div', { class: 'bv-wl-err' });
    const tryCode = async () => {
      if (!inp.value || this.waitUntil > Date.now()) return;
      const ok = await checkCode(L, inp.value);
      if (ok) return this.unlock();
      inp.value = '';
      this.tries++;
      B.classList.remove('shake'); void B.offsetWidth; B.classList.add('shake');
      if (this.tries >= 5) {
        this.waitUntil = Date.now() + 30000;
        this.tries = 0;
        err.textContent = 'Too many tries. Wait 30 seconds.';
        inp.disabled = true;
        setTimeout(() => { inp.disabled = false; err.textContent = ''; inp.focus(); }, 30000);
      } else err.textContent = pin ? 'Wrong PIN.' : 'Wrong password.';
    };
    inp.addEventListener('keydown', (e) => { if (this.focusKey(e)) return; e.stopPropagation(); if (e.key === 'Enter') tryCode(); });
    const tid = L.touch ? touchId() : null;
    const touchBtn = tid ? h('button', { class: 'bv-wl-touch', onclick: () => this.askTouch(tid, err) }, h('span', { html: ICON.finger }), 'Unlock with Touch ID') : null;
    B.append(...[
      h('div', { class: 'bv-wl-lockico', html: ICON.lock }),
      touchBtn,
      h('div', { class: 'bv-wl-coderow' }, inp, h('button', { class: 'bv-wl-enter', title: 'Unlock', html: ICON.arrow, onclick: tryCode })),
      err,
      h('div', { class: 'bv-wl-forgot' }, 'Forgot it? Turn the lock off in Obsidian: Settings → Neuralux.'),
    ].filter(Boolean));
    if (tid) setTimeout(() => this.askTouch(tid, err), 350);
    else setTimeout(() => inp.focus(), 120);
  }
  async askTouch(sp, err) {
    if (this.touching) return;
    this.touching = true;
    try {
      await sp.promptTouchID('unlock Neuralux');
      this.unlock();
    } catch {
      err.textContent = 'Touch ID didn’t work. Use your ' + (this.lock.kind === 'pin' ? 'PIN.' : 'password.');
      this.lockBox.querySelector('input')?.focus();
    } finally { this.touching = false; }
  }
  unlock() {
    this.locked = false;
    this.ui.root.classList.remove('bv-locked');
    this.lockBox.innerHTML = '';
    if (this.ui.s.welcome === false) return this.enter();
    this.showCards();
  }

  // ---- cards --------------------------------------------------------------
  showCards() {
    this.el.classList.add('bv-wl-open');
    this.sub.textContent = 'Here’s your brain today.';
    this.render();
    setTimeout(() => this.go.focus({ preventScroll: true }), 80);
  }

  setData() {
    if (!this.locked) this.render();
  }

  render() {
    const d = this.ui.d;
    const C = this.cards;
    C.innerHTML = '';
    if (!d) { C.append(h('div', { class: 'bv-wl-card bv-wl-wait' }, 'Reading your vault…')); return; }
    const st = brainStats(d);
    const card = (label, ...kids) => h('div', { class: 'bv-wl-card' }, h('div', { class: 'bv-wl-label' }, label), ...kids);

    // This week: one line from Claude, or a plain count without a key.
    this.line = h('div', { class: 'bv-wl-line' });
    C.append(card('This week', this.line));
    this.fillLine(d, st);

    // Worth revisiting
    const r = revisit(d);
    if (r >= 0) {
      const n = d.notes[r];
      C.append(card('Worth revisiting',
        h('div', { class: 'bv-wl-big' }, n.name),
        h('div', { class: 'bv-wl-muted' }, `You wrote this ${ago(n.time)}`),
        h('button', { class: 'bv-wl-pill', onclick: () => this.enter(() => this.ui.read(r)) }, 'Open note')));
    }

    // Streak
    const max = Math.max(1, ...st.week.map((w) => w.n));
    C.append(card('Streak',
      h('div', { class: 'bv-wl-num' }, h('b', {}, String(st.streak)), h('span', {}, st.streak === 1 ? 'day in a row' : 'days in a row')),
      h('div', { class: 'bv-wl-bars' }, ...st.week.map((w) => h('div', { class: 'bv-wl-bar' + (w.today ? ' today' : '') + (w.n ? '' : ' none'), title: `${w.n} note${w.n === 1 ? '' : 's'}` },
        h('i', { style: `height:${Math.round(4 + 40 * Math.sqrt(w.n / max))}px` }), h('span', {}, w.label)))),
      h('div', { class: 'bv-wl-muted' }, `${st.weekIds.length} note${st.weekIds.length === 1 ? '' : 's'} this week`)));

    // Your brain
    C.append(card('Your brain',
      h('div', { class: 'bv-wl-num' }, h('b', {}, String(d.stats.notes)), h('span', {}, 'notes')),
      h('div', { class: 'bv-wl-muted' }, `${d.stats.links} links`, st.topArea ? [' · most active this week: ', h('strong', {}, st.topArea)] : '')));
  }

  async fillLine(d, st) {
    const el = this.line;
    const plain = () => {
      el.textContent = st.weekIds.length
        ? `You touched ${st.weekIds.length} note${st.weekIds.length === 1 ? '' : 's'} this week${st.topArea ? `, mostly in ${st.topArea}` : ''}.`
        : 'A quiet week: nothing edited in the last 7 days.';
    };
    const key = this.ui.getKey();
    if (!key || !st.weekIds.length) {
      plain();
      if (!key && st.weekIds.length) el.append(h('div', { class: 'bv-wl-muted bv-wl-tip' }, 'Add an API key in ⚙ for an AI recap.'));
      return;
    }
    // One call a day at most: the line is kept on this device until tomorrow.
    const today = new Date().toDateString();
    let cached = null;
    try { cached = JSON.parse(getS(this.ui.host, LINE) || 'null'); } catch { /* ignore */ }
    if (cached?.day === today && cached.text) { el.textContent = cached.text; return; }
    el.append(h('div', { class: 'bv-typing' }, h('i'), h('i'), h('i')));
    try {
      const ids = st.weekIds.slice(0, 12);
      const parts = [];
      for (const i of ids) {
        const n = d.notes[i];
        parts.push(`<note title="${n.name.replace(/"/g, "'")}" area="${n.area}">\n${(await this.ui.assistant.body(n)).slice(0, 700)}\n</note>`);
      }
      const text = await Assistant.oneLine(key, this.ui.s.aiModel,
        `${parts.join('\n\n')}\n\nThese are the notes I edited in the last 7 days. In one sentence of at most 22 words, tell me what I mostly worked on this week. Talk to me as "you". No preamble, no quotes, no markdown.`);
      if (!text) throw new Error('empty');
      if (el.isConnected) el.textContent = text;
      setS(this.ui.host, LINE, JSON.stringify({ day: today, text }));
    } catch {
      if (el.isConnected) plain();
    }
  }

  // ---- leave --------------------------------------------------------------
  enter(then) {
    if (this.locked || this.leaving) return;
    this.leaving = true;
    clearInterval(this.clock);
    this.el.classList.add('bv-wl-leave');
    this.ui.root.classList.remove('bv-welcome-on');
    this.ui.engine.holdIntro(false);
    this.ui.welcome = null;
    if (this.ui.d) { this.ui.freshStats = true; this.ui.renderLeft(); } // numbers count up as the panel appears
    this.ui.root.focus({ preventScroll: true });
    setTimeout(() => { this.el.remove(); then?.(); }, then ? 450 : 600);
  }
  destroy() {
    clearInterval(this.clock);
  }
}
