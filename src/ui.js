// DOM overlay: top bar, "Areas of your life" panel, View panel, tooltip,
// time-travel bar. Talks to the engine; host hooks handle open/save.
import { BrainEngine } from './engine.js';
import { FORMS, fmtMonth } from './layouts.js';
import { THEMES } from './themes.js';
import { textMask } from './custom.js';
import { Assistant, renderAnswer } from './assistant.js';
import { PROVIDERS, provider, listModels, explain, CLAUDE_DEFAULT, LOCAL_URL } from './providers.js';
import { h } from './dom.js';
import { Welcome, lockGet, lockSet, makeLock, touchId, digitsOnly } from './welcome.js';
import { Recorder, transcribe } from './voice.js';
import { tick, countUp, ring } from './feel.js';

export const DEFAULTS = {
  theme: 'cosmos', form: 'brain', lastLayout: 'clusters', mix: 0, spread: 0,
  clusterBy: 'folder', colorBy: 'area', userColor: 'rainbow', matchTheme: false,
  showBody: true, showNotes: true, showLabels: true, allLinks: false,
  turning: true, speed: 1, pointSize: 1, glow: 1, brightness: 1,
  panel: true, scan: true, askOpen: true,
  activity: true, clickOpens: 'reader', lapse: 20,
  quality: 'auto', sounds: false,
  shapeText: '',
  name: '', welcome: true,
  aiProvider: 'anthropic', aiModels: {}, // aiModels: provider id -> { id, name }
  filters: { tags: [], folders: [], created: 'all', edited: 'any', links: 'all' },
};
const NO_FILTERS = DEFAULTS.filters;
const DAY = 864e5;
const CREATED = [['all', 'Any time'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 3 months'], ['365', 'Last year']];
const EDITED = [['any', 'Any time'], ['1', 'Today'], ['7', 'This week'], ['30', 'This month']];
const QUALITY = [['auto', 'Auto'], ['best', 'Best looking'], ['balanced', 'Balanced'], ['fast', 'Fastest']];
const LINKS = [['all', 'All notes'], ['orphans', 'No links yet'], ['hubs', 'Hubs (most linked)']];
const LAPSE = [[8, 'Fast'], [20, 'Normal'], [45, 'Slow']];

// Markdown -> short plain text for the hover card.
function plain(md) {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^#+\s.*$/gm, '')
    .replace(/!\[\[[^\]]*\]\]|!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`>]|^\s*[-+]\s+|^\s*\d+\.\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const I = {
  lock: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  list: '<svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h10"/></svg>',
  brain: '<svg viewBox="0 0 24 24"><path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z"/><path d="M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z"/><path d="M12 5v13"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  camera: '<svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  reset: '<svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
  sliders: '<svg viewBox="0 0 24 24"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M7 5h3v14H7zM14 5h3v14h-3z" fill="currentColor"/></svg>',
  chevron: '<svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg>',
  eye: '<svg viewBox="0 0 24 24"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff: '<svg viewBox="0 0 24 24"><path d="M10.7 5.1A10.4 10.4 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-2.2 3.1M6.6 6.6C3.8 8.4 2 12 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18"/></svg>',
  open: '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  filter: '<svg viewBox="0 0 24 24"><path d="M4 5h16l-6 7.5V19l-4 1.5v-8z"/></svg>',
  rec: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="6" fill="currentColor"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="m15 6-6 6 6 6"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/></svg>',
  send: '<svg viewBox="0 0 24 24"><path d="M12 19V5M5 12l7-7 7 7"/></svg>',
  mic: '<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
  stop: '<svg viewBox="0 0 24 24"><rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor"/></svg>',
  spark: '<svg viewBox="0 0 24 24"><path d="M12 3Q13.3 10.7 21 12 13.3 13.3 12 21 10.7 13.3 3 12 10.7 10.7 12 3Z"/><circle cx="19" cy="5" r="1.6"/><circle cx="5.5" cy="18.5" r="1.1"/></svg>',
};

const fmtDate = (t) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

export class BrainUI {
  // host: { open(note, newLeaf), save(settings), saveImage(dataUrl),
  //         render(note, el) -> cleanup fn, resolve(linktext, fromPath) -> path, focus(on?) -> bool,
  //         getSecret(key), setSecret(key, value) for the API key on this device }
  constructor(container, settings, host) {
    this.s = Object.assign({}, DEFAULTS, settings || {});
    // 1.1 had one "Shape" form with a sub-picker; those shapes are forms now.
    const fix = (f) => (f === 'shape' ? (['sphere', 'donut', 'helix', 'text'].includes(this.s.shape) ? this.s.shape : 'brain') : f);
    this.s.form = fix(this.s.form);
    this.s.lastLayout = fix(this.s.lastLayout) === 'brain' ? 'clusters' : fix(this.s.lastLayout);
    if (!FORMS.some((f) => f.id === this.s.form)) this.s.form = 'brain';
    delete this.s.shape;
    delete this.s.shapeImage;
    if (!THEMES[this.s.theme]) this.s.theme = 'cosmos'; // Aurora and Classic were retired in 1.2
    this.s.filters = Object.assign({}, NO_FILTERS, this.s.filters || {});
    // Up to 1.4 only Claude could answer, and its model was a plain id.
    if (this.s.aiModel) {
      const id = this.s.aiModel;
      if (!this.s.aiModels.anthropic) this.s.aiModels = { ...this.s.aiModels, anthropic: id === CLAUDE_DEFAULT.id ? CLAUDE_DEFAULT : { id, name: id.replace(/^claude-(\w)(\w*)-(\d+)-(\d+)$/, (m, a, b, x, y) => `Claude ${a.toUpperCase()}${b} ${x}.${y}`) } };
      delete this.s.aiModel;
    }
    this.modelLists = new Map(); // provider id -> models, loaded once
    this.excerpts = new Map();
    this.host = host;
    this.assistant = new Assistant(host);
    this.aiLit = null;
    this.root = h('div', { class: 'bv-root' });
    container.appendChild(this.root);
    this.engine = new BrainEngine(this.root, this.s, {
      onHover: (i, x, y) => this.tooltip(i, x, y),
      onOpen: (i, e) => {
        const [x, y] = this.engine.screenPos(i);
        ring(this.root, x, y, this.engine.areaColorHex(this.d.notes[i].area));
        tick(this.s.sounds, 1.25);
        return ((e?.metaKey || e?.ctrlKey) !== (this.s.clickOpens === 'tab') ? this.host.open?.(this.d.notes[i], true) : this.read(i));
      },
      onBackground: () => {
        if (this.reading >= 0) this.closeReader();
        else if (this.area !== null) this.isolate(null);
      },
      onResize: () => this.updateInsets(),
      onSettle: () => this.syncForm(),
    });
    this.area = null;
    this.sub = null;
    this.reading = -1;
    this.history = [];
    this.query = '';
    this.buildChrome();
    this.updateAskState();
    this.modelLabel.textContent = this.modelName();
    this.keys = (e) => this.onKey(e);
    this.root.tabIndex = 0;
    this.root.addEventListener('keydown', this.keys);
    this.root.addEventListener('click', (e) => {
      const b = e.target.closest?.('button, .bv-ai-logo, .bv-area, .bv-subarea, .bv-topn, .bv-res');
      if (b) tick(this.s.sounds, b.classList.contains('bv-toggle') ? (b.classList.contains('on') ? 1.3 : 0.85) : 1);
    });
    if (this.s.welcome !== false || lockGet(host)) {
      this.engine.holdIntro(true);
      this.welcome = new Welcome(this);
    }
    this.setFocusState(false);
    this.keysUp = (e) => {
      if ((e.key === 'm' || e.key === 'M') && this.rec && this.heldM) this.stopVoice();
    };
    window.addEventListener('keyup', this.keysUp);
    this.loadShape();
  }

  setData(d) {
    this.d = d;
    this.engine.setData(d);
    this.freshStats = !this.welcome; // behind the welcome screen, wait until it's gone
    this.renderLeft();
    this.subtitle.textContent = `${d.stats.notes} notes · ${d.stats.links} links`;
    this.time.slider.min = d.oldest;
    this.time.slider.max = d.newest;
    this.time.slider.value = d.newest;
    this.updateTimeLabel(d.newest);
    this.applyFilter();
    this.renderFilters();
    if (!this.s.shapeText) this.loadShape();
    this.welcome?.setData();
  }

  // ---- activity -----------------------------------------------------------
  // Edit times moved but the graph didn't: refresh the glow only.
  updateTimes(raw) {
    if (!this.d) return;
    const by = new Map(raw.map((n) => [n.path, n.mtime]));
    this.d.notes.forEach((n) => by.has(n.path) && (n.mtime = by.get(n.path)));
    this.engine.computeActivity();
    if (this.s.scan) this.renderLeft();
  }
  // A note is being edited right now: full glow.
  touch(path) {
    const i = this.d?.notes.findIndex((n) => n.path === path) ?? -1;
    if (i < 0) return;
    this.d.notes[i].mtime = Date.now();
    this.excerpts.delete(path);
    this.assistant.forget(path);
    this.nameIdx = null;
    this.engine.glow(i);
  }

  save() {
    this.host.save?.(this.s);
  }

  // ---- chrome -------------------------------------------------------------
  buildChrome() {
    const s = this.s;
    this.title = h('div', { class: 'bv-title' }, 'Neuralux');
    this.subtitle = h('div', { class: 'bv-sub' }, '');
    // Assistant box (replaces search): type to jump to a note, Enter asks the AI.
    this.ask = h('input', { class: 'bv-ask-in', placeholder: 'Ask your brain anything…', spellcheck: 'false' });
    this.search = this.ask;
    this.ask.addEventListener('input', () => this.onSearch());
    this.ask.addEventListener('focus', () => { this.renderResults(); if (this.chat.childElementCount) this.openChat(true); });
    this.ask.addEventListener('blur', () => setTimeout(() => this.results.classList.remove('on'), 150));
    this.ask.addEventListener('keydown', (e) => {
      const list = this.shownHits || [];
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && list.length) {
        e.preventDefault();
        const n = list.length;
        this.selHit(this.sel < 0 ? (e.key === 'ArrowDown' ? 0 : n - 1) : (this.sel + (e.key === 'ArrowDown' ? 1 : -1) + n) % n);
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        if (this.sel >= 0 && list[this.sel] != null) this.goTo(list[this.sel], e.metaKey || e.ctrlKey);
        else this.send();
      }
      if (e.key === 'Escape') {
        if (this.ask.value) { this.ask.value = ''; this.onSearch(); } else this.ask.blur();
      }
      e.stopPropagation();
    });
    this.results = h('div', { class: 'bv-results' });
    const btn = (icon, label, on, cls = '') => h('button', { class: `bv-btn bv-i-${icon} ${cls}`, onclick: on, title: label }, h('span', { class: 'bv-ico', html: I[icon] }), label ? h('span', {}, label) : null);
    this.viewBtn = btn('sliders', 'View', () => this.togglePanel(), 'bv-accent-btn');
    this.timeBtn = btn('clock', 'Time travel', () => this.toggleTime());
    this.gearBtn = h('button', { class: 'bv-gear', title: 'Settings', html: I.gear, onclick: () => this.togglePop('ai') });
    const top = h('div', { class: 'bv-top' },
      h('div', { class: 'bv-brand' }, h('div', { class: 'bv-logo', html: I.brain }), h('div', { class: 'bv-brand-txt' }, this.title, this.subtitle), this.gearBtn),
      h('div', { class: 'bv-spacer' }),
      this.scanBtn = btn('list', '', () => this.toggleLeft(), 'bv-icon-btn bv-phone-only'),
      this.filterBtn = btn('filter', 'Filter', () => this.togglePop('filter')),
      this.timeBtn,
      this.camBtn = btn('camera', '', () => this.togglePop('export'), 'bv-icon-btn'),
      this.resetBtn = btn('reset', '', () => this.engine.resetCamera(), 'bv-icon-btn bv-desk-only'),
      this.viewBtn,
      this.focusBtn = btn('eye', '', () => this.toggleFocus(), 'bv-icon-btn bv-focus-btn'),
    );
    this.scanBtn.title = 'Areas and brain scan';
    this.camBtn.title = 'Export picture or video';
    this.resetBtn.title = 'Reset the view';
    for (const b of [this.scanBtn, this.camBtn, this.resetBtn]) b.setAttribute('aria-label', b.title);
    this.filterPop = h('div', { class: 'bv-pop bv-filter-pop' });
    this.exportPop = h('div', { class: 'bv-pop bv-export-pop' });
    this.aiPop = h('div', { class: 'bv-pop bv-ai-pop' });
    this.renderExport();

    this.micBtn = h('button', { class: 'bv-mic', title: 'Ask by voice (hold M)', html: I.mic, onclick: () => (this.rec ? this.stopVoice() : this.startVoice()) });
    this.askBtn = h('button', { class: 'bv-ask-go', title: 'Ask (Enter)', html: I.send, onclick: () => (this.busy ? this.assistant.stop() : this.send()) });
    this.chat = h('div', { class: 'bv-chat' });
    this.chat.addEventListener('click', (e) => {
      const a = e.target.closest?.('[data-i]');
      if (a) this.read(+a.dataset.i, undefined, true);
    });
    this.chat.addEventListener('mouseover', (e) => {
      const a = e.target.closest?.('[data-i]');
      this.engine.setPinned(a ? +a.dataset.i : this.reading);
    });
    this.modelLabel = h('span', { class: 'bv-chat-model' });
    // The sparkle opens and closes the ask box.
    this.askLogo = h('div', { class: 'bv-ai-logo', role: 'button', tabindex: 0, html: I.spark, onclick: () => this.openAsk(!this.s.askOpen, true) });
    this.askLogo.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      e.stopPropagation();
      this.openAsk(!this.s.askOpen, true);
    });
    this.aiDock = h('div', { class: 'bv-ai' },
      this.askBar = h('div', { class: 'bv-ask' }, this.askLogo, this.askBody = h('div', { class: 'bv-ask-body' }, this.ask, this.micBtn, this.askBtn), this.results),
      h('div', { class: 'bv-chat-card' },
        h('div', { class: 'bv-rhead bv-chat-head' }, h('span', {}, 'Assistant'), this.modelLabel,
          h('button', { class: 'bv-link', onclick: () => this.newChat() }, 'New chat'),
          h('button', { class: 'bv-x', html: I.x, title: 'Close (Esc)', onclick: () => this.openChat(false) })),
        this.chat));

    this.left = h('div', { class: 'bv-panel bv-left' });
    this.right = h('div', { class: 'bv-panel bv-right' });
    this.tip = h('div', { class: 'bv-tip' });
    this.toast = h('div', { class: 'bv-toast' });

    // time travel bar
    const slider = h('input', { type: 'range', class: 'bv-range', step: 1 });
    const play = h('button', { class: 'bv-play', html: I.play, onclick: () => this.playTime() });
    const date = h('div', { class: 'bv-tdate' });
    const count = h('div', { class: 'bv-tcount' });
    slider.addEventListener('input', () => {
      this.stopTime();
      this.setTime(+slider.value);
    });
    const speed = h('button', { class: 'bv-tspeed', title: 'Playback speed', onclick: () => {
      const k = LAPSE.findIndex(([v]) => v === this.s.lapse);
      this.s.lapse = LAPSE[(k + 1) % LAPSE.length][0];
      speed.textContent = LAPSE.find(([v]) => v === this.s.lapse)[1];
      this.save();
    } }, (LAPSE.find(([v]) => v === this.s.lapse) || LAPSE[1])[1]);
    const rec = h('button', { class: 'bv-trec', title: 'Record the time-lapse as a video', html: I.rec, onclick: () => this.recordLapse() });
    this.time = { slider, play, date, count, speed, rec };
    this.timebar = h('div', { class: 'bv-timebar' }, play, slider, h('div', { class: 'bv-tinfo' }, date, count), speed, rec, h('button', { class: 'bv-tclose', html: I.x, onclick: () => this.toggleTime(false) }));
    this.bigDate = h('div', { class: 'bv-bigdate' }, h('b'), h('span'));
    this.recBadge = h('button', { class: 'bv-recbadge', onclick: () => this.stopRecording() }, h('i'), h('span', {}, 'Recording · click to stop'));

    this.reader = h('div', { class: 'bv-reader' });
    this.paintAsk();
    this.root.append(top, this.left, this.right, this.aiDock, this.reader, this.timebar, this.bigDate, this.filterPop, this.exportPop, this.aiPop, this.recBadge, this.tip, this.toast);
    this.renderRight();
    this.root.classList.toggle('bv-panel-open', s.panel);
    this.updateInsets(true);
  }

  // Phones: the side panels become bottom sheets, and only one is open at a time.
  phone() {
    return !!this.root?.classList.contains("bv-phone");
  }
  toggleLeft(v) {
    const on = v ?? !this.root.classList.contains('bv-left-open');
    if (on) { this.togglePanel(false); this.togglePop(null); this.closeReader(); }
    this.root.classList.toggle('bv-left-open', on);
    this.scanBtn.classList.toggle('on', on);
  }
  togglePanel(v) {
    this.s.panel = v ?? !this.s.panel;
    if (this.s.panel && this.phone()) { this.toggleLeft(false); this.togglePop(null); }
    this.root.classList.toggle('bv-panel-open', this.s.panel);
    this.updateInsets();
    this.save();
  }

  // Tell the engine how much of each side is covered so the form re-centers.
  updateInsets(instant = false) {
    if (!this.reader || !this.root.clientWidth) return;
    const phone = this.root.clientWidth <= 760;
    if (phone !== this.phone()) {
      this.root.classList.toggle('bv-phone', phone);
      if (!phone) this.toggleLeft(false);
      this.updateAskState();
    }
    this.reader.style.width = phone ? '' : `${this.readerWidth()}px`;
    if (phone) return this.engine.setInsets(0, 0, instant);
    const gap = 14;
    let l = this.left.offsetParent ? this.left.offsetWidth + gap : 0;
    if (this.chatOn && this.aiDock.offsetParent) l = this.aiDock.offsetLeft - 14 + this.aiDock.offsetWidth + gap;
    let r = 0;
    if (this.reading >= 0) r = this.readerWidth() + gap;
    else if (this.s.panel) r = this.right.offsetWidth + gap;
    this.engine.setInsets(l, r, instant);
  }
  readerWidth() {
    const W = this.root.clientWidth || 1200;
    return Math.round(Math.max(300, Math.min(480, W * 0.36)));
  }

  toggleFocus(v) {
    const on = this.host.focus ? this.host.focus(v) : this.domFullscreen(v);
    this.setFocusState(on);
  }
  setFocusState(on) {
    this.focusOn = !!on;
    this.focusBtn.classList.toggle('on', this.focusOn);
    this.focusBtn.querySelector('.bv-ico').innerHTML = this.focusOn ? I.eyeOff : I.eye;
    this.focusBtn.title = this.focusOn ? 'Leave focus (F / Esc)' : 'Focus (F)';
  }
  domFullscreen(v) {
    const on = v ?? !document.fullscreenElement;
    if (on && !document.fullscreenElement) this.root.requestFullscreen?.();
    else if (!on && document.fullscreenElement) document.exitFullscreen?.();
    return on;
  }

  // ---- note reader --------------------------------------------------------
  // Slides in from the right, renders the note, lights its links in the brain.
  // mode: 'link' pushes history, 'back' keeps it, anything else starts fresh.
  read(i, mode, fly) {
    const d = this.d, n = d.notes[i];
    if (!n) return;
    if (mode === 'link' && this.reading >= 0 && this.reading !== i) this.history.push(this.reading);
    else if (mode !== 'back') this.history = [];
    this.reading = i;
    this.engine.setPinned(i);
    this.engine.flash(i);
    if (fly) {
      this.engine.focusNote(i);
    } else this.engine.peek(i);
    const c = this.engine.areaColorHex(n.area);
    const R = this.reader;
    this.cleanup?.();
    this.cleanup = null;
    R.innerHTML = '';
    R.style.setProperty('--c', c);
    const ib = (icon, title, on) => h('button', { class: 'bv-rbtn', title, html: I[icon], onclick: on });
    const head = h('div', { class: 'bv-rd-head' },
      this.history.length ? ib('back', 'Back', () => this.read(this.history.pop(), 'back')) : null,
      h('div', { class: 'bv-rd-meta' }, h('i', { style: `background:${c};box-shadow:0 0 8px ${c}` }), n.area, h('span', {}, ` · ${n.folder}`)),
      h('div', { class: 'bv-spacer' }),
      ib('open', 'Open in a tab (⌘-click)', () => { this.host.open?.(n, true); this.closeReader(); }),
      ib('x', 'Close (Esc / ⌘W)', () => this.closeReader()),
    );
    const title = h('div', { class: 'bv-rd-title' }, n.name);
    const sub = h('div', { class: 'bv-rd-sub' }, `${fmtDate(n.time)} · ${n.deg} link${n.deg === 1 ? '' : 's'}`);
    const body = h('div', { class: 'bv-rd-body markdown-rendered' });
    body.addEventListener('click', (e) => {
      const a = e.target.closest?.('a');
      if (!a) return;
      const href = a.getAttribute('data-href') || (a.classList.contains('internal-link') ? a.getAttribute('href') : null);
      if (!href) return;
      e.preventDefault();
      e.stopPropagation();
      const path = this.host.resolve?.(href, n.path);
      const j = path ? d.notes.findIndex((q) => q.path === path) : -1;
      if (j >= 0 && !(e.metaKey || e.ctrlKey)) this.read(j, 'link');
      else if (path) this.host.open?.({ path }, true);
    }, true);
    const nb = [...d.neighbors[i]].sort((a, b) => d.notes[b].deg - d.notes[a].deg);
    const links = nb.length ? h('div', { class: 'bv-rd-links' },
      h('div', { class: 'bv-h' }, `Connected · ${nb.length}`),
      h('div', { class: 'bv-chips' }, ...nb.map((j) => {
        const q = d.notes[j], cc = this.engine.areaColorHex(q.area);
        return h('button', { class: 'bv-chip', onclick: () => this.read(j, 'link'), onmouseenter: () => this.engine.setPinned(j), onmouseleave: () => this.engine.setPinned(this.reading) },
          h('i', { style: `background:${cc}` }), q.name);
      }))) : null;
    const scroll = h('div', { class: 'bv-rd-scroll' }, title, sub, body, links);
    R.append(head, scroll);
    if (this.host.render) {
      Promise.resolve(this.host.render(n, body)).then((fn) => {
        if (this.reading === i) this.cleanup = fn;
        else fn?.();
      });
    } else body.append(h('p', { class: 'bv-muted' }, 'Note preview shows inside Obsidian.'));
    this.root.classList.add('bv-reading');
    if (this.phone()) { this.toggleLeft(false); this.togglePop(null); this.ask.blur(); }
    this.updateInsets();
    this.root.focus({ preventScroll: true });
  }
  closeReader() {
    if (this.reading < 0) return false;
    this.reading = -1;
    this.history = [];
    this.engine.setPinned(-1);
    this.root.classList.remove('bv-reading');
    this.updateInsets();
    this.engine.resetCamera();
    setTimeout(() => {
      if (this.reading < 0) {
        this.cleanup?.();
        this.cleanup = null;
      }
    }, 450);
    return true;
  }

  // ---- left panel ---------------------------------------------------------
  renderLeft() {
    const d = this.d, st = d.stats;
    const L = this.left;
    L.innerHTML = '';
    L.append(h('div', { class: 'bv-h' }, 'Areas of your life'));
    const list = h('div', { class: 'bv-areas' });
    for (const a of d.areaInfo) {
      const color = this.engine.areaColorHex(a.name);
      const active = this.area === a.name;
      const row = h('div', { class: 'bv-area' + (active ? ' on' : '') + (this.area && !active ? ' dim' : ''), onclick: () => this.isolate(active ? null : a.name) },
        h('i', { style: `background:${color};box-shadow:0 0 8px ${color}` }), h('span', {}, a.name), h('em', {}, a.count));
      list.append(row);
      if (active && a.sub.length > 1) {
        for (const [f, c] of a.sub) {
          list.append(h('div', { class: 'bv-subarea' + (this.sub === f ? ' on' : ''), onclick: (e) => { e.stopPropagation(); this.isolate(a.name, this.sub === f ? null : f); } }, h('span', {}, f), h('em', {}, c)));
        }
      }
    }
    L.append(list);

    const scan = h('div', { class: 'bv-scan' + (this.s.scan ? '' : ' hidden') });
    L.append(h('div', { class: 'bv-h bv-row' }, h('span', {}, 'Brain scan'), h('button', { class: 'bv-link', onclick: () => { this.s.scan = !this.s.scan; this.save(); this.renderLeft(); } }, this.s.scan ? 'Hide' : 'Show')));
    scan.append(h('div', { class: 'bv-stats' },
      ...[[st.notes, 'Notes', 0], [st.links, 'Links', 0], [st.avg, 'Avg links', 1]].map(([v, l, dg]) => {
        const b = h('b', {}, v.toFixed(dg));
        if (this.freshStats) countUp(b, v, dg);
        return h('div', { class: 'bv-stat' }, b, h('span', {}, l));
      })));
    this.freshStats = false;
    scan.append(h('div', { class: 'bv-h' }, 'Most connected'));
    const top = h('div', { class: 'bv-top5' });
    st.top.forEach((i, k) => {
      const n = d.notes[i];
      top.append(h('div', { class: 'bv-topn', onclick: (e) => (e.metaKey || e.ctrlKey ? this.host.open?.(n, true) : this.read(i)) }, h('i', {}, String(k + 1)), h('span', {}, n.name), h('em', {}, n.deg)));
    });
    scan.append(top);
    const recent = [...d.notes.keys()].filter((i) => this.ago(d.notes[i].mtime)).sort((a, b) => d.notes[b].mtime - d.notes[a].mtime).slice(0, 4);
    if (recent.length) {
      scan.append(h('div', { class: 'bv-h bv-row' }, h('span', {}, 'Recently active'),
        h('button', { class: 'bv-link bv-recap', title: 'Light up this week and sum it up', onclick: () => this.recap() }, 'Recap week')));
      const ra = h('div', { class: 'bv-top5' });
      for (const i of recent) {
        const n = d.notes[i];
        ra.append(h('div', { class: 'bv-topn bv-recent', onclick: (e) => (e.metaKey || e.ctrlKey ? this.host.open?.(n, true) : this.read(i, undefined, true)) }, h('i', { class: 'bv-pulse' }), h('span', {}, n.name), h('em', {}, this.ago(n.mtime))));
      }
      scan.append(ra);
    }
    scan.append(h('div', { class: 'bv-h' }, 'Insights'));
    const ins = h('div', { class: 'bv-insights' });
    ins.append(h('p', {}, st.orphans ? `${st.orphans} note${st.orphans > 1 ? 's' : ''} with no links yet.` : 'Every note is connected. Nice.'));
    if (st.busiest) ins.append(h('p', {}, 'Busiest month: ', h('b', {}, st.busiest.label), ` · ${st.busiest.count} notes`));
    const up = st.thisMonth >= st.lastMonth;
    ins.append(h('p', {}, 'This month: ', h('b', {}, String(st.thisMonth)), ' new notes ', h('span', { class: up ? 'bv-up' : 'bv-down' }, `${up ? '▲' : '▼'} vs ${st.lastMonth} last month`)));
    scan.append(ins);
    L.append(scan);
    L.append(h('div', { class: 'bv-hint' }, h('b', {}, 'Click'), ' a dot to read it · ', h('b', {}, '⌘-click'), ' opens a tab · ', h('b', {}, 'Drag'), ' to turn · Scroll to zoom', h('br'), h('b', {}, 'Spine'), ' = your timeline (top = newest)'));
    if (this.area || this.aiLit) L.append(h('button', { class: 'bv-wide', onclick: () => { this.aiLit = null; this.isolate(null); } }, 'Show everything'));
  }

  isolate(area, sub = null) {
    this.area = area;
    this.sub = sub;
    this.applyFilter();
    this.renderLeft();
  }

  applyFilter() {
    this.applyKeep();
    let set = null;
    if (this.area) {
      set = new Set();
      this.d.notes.forEach((n, i) => n.area === this.area && (!this.sub || n.folder === this.sub) && set.add(i));
    }
    if (this.aiLit) set = this.aiLit;
    this.engine.setFilter(set);
  }

  // Typing shows notes whose title matches, to jump straight to one.
  // It no longer dims the brain: the box is for questions first.
  onSearch() {
    const q = this.ask.value.trim().toLowerCase();
    this.askBtn.classList.toggle('ready', !!q);
    this.hits = null;
    if (q.length < 2) {
      this.shownHits = [];
      this.sel = -1;
      this.results.classList.remove('on');
      return;
    }
    const tag = q.startsWith('#') ? q.slice(1) : null;
    const score = (n) => {
      if (tag !== null) return (n.tags || []).some((t) => t.toLowerCase().startsWith(tag)) ? 1 : 0;
      const nm = n.name.toLowerCase();
      return nm === q ? 4 : nm.startsWith(q) ? 3 : nm.includes(q) ? 2 : 0;
    };
    const sc = this.d.notes.map(score);
    this.hits = [];
    sc.forEach((v, i) => v && this.hits.push(i));
    this.hits.sort((a, b) => sc[b] - sc[a] || this.d.notes[b].deg - this.d.notes[a].deg);
    this.renderResults();
  }

  renderResults() {
    const R = this.results;
    R.innerHTML = '';
    const list = (this.hits || []).slice(0, 5);
    this.shownHits = list;
    this.sel = -1;
    if (!list.length) return R.classList.remove('on');
    R.append(h('div', { class: 'bv-res-more' }, 'Jump to a note  ·  ↓ to pick'));
    list.forEach((i, k) => {
      const n = this.d.notes[i], c = this.engine.areaColorHex(n.area);
      R.append(h('div', {
        class: 'bv-res',
        onmousedown: (e) => { e.preventDefault(); this.goTo(i, e.metaKey || e.ctrlKey); },
        onmouseenter: () => this.selHit(k),
      }, h('i', { style: `background:${c};box-shadow:0 0 6px ${c}` }), h('span', {}, n.name), h('em', {}, n.folder)));
    });
    R.append(h('div', { class: 'bv-res-more' }, 'Enter asks the assistant'));
    R.classList.add('on');
  }
  selHit(k) {
    this.sel = k;
    [...this.results.querySelectorAll('.bv-res')].forEach((el, j) => el.classList.toggle('on', j === k));
    this.engine.setPinned(this.shownHits[k]);
  }
  // Fly the camera to a note, then open it.
  goTo(i, tab) {
    if (i < 0 || i == null) return;
    this.ask.value = '';
    this.onSearch();
    this.ask.blur();
    this.results.classList.remove('on');
    if (tab) return this.host.open?.(this.d.notes[i], true);
    this.read(i, undefined, true);
  }

  focusNote(i) {
    this.engine.focusNote(i);
    this.engine.flash(i);
  }

  // ---- filters (hide what doesn't match) ----------------------------------
  activeFilters() {
    const f = this.s.filters;
    return f.tags.length + f.folders.length + (f.created !== 'all') + (f.edited !== 'any') + (f.links !== 'all');
  }
  applyKeep() {
    if (!this.d) return;
    const f = this.s.filters, d = this.d;
    let keep = null;
    if (this.activeFilters()) {
      const now = Date.now();
      const hubMin = Math.max(3, [...d.notes].map((n) => n.deg).sort((a, b) => b - a)[Math.floor(d.notes.length * 0.1)] || 0);
      const tags = new Set(f.tags), folders = new Set(f.folders);
      keep = new Set();
      d.notes.forEach((n, i) => {
        if (tags.size && !(n.tags || []).some((t) => tags.has(t))) return;
        if (folders.size && !folders.has(n.folder)) return;
        if (f.created !== 'all' && now - n.time > +f.created * DAY) return;
        if (f.edited !== 'any' && now - (n.mtime ?? n.time) > +f.edited * DAY) return;
        if (f.links === 'orphans' && n.deg > 0) return;
        if (f.links === 'hubs' && n.deg < hubMin) return;
        keep.add(i);
      });
    }
    this.keep = keep;
    this.engine.setKeep(keep);
    const k = this.activeFilters();
    this.filterBtn.classList.toggle('on', !!k);
    this.filterBtn.querySelector('span:last-child').textContent = k ? `Filter · ${keep.size}` : 'Filter';
  }
  setFilterKey(key, v) {
    this.s.filters = { ...this.s.filters, [key]: v };
    this.applyFilter();
    this.renderFilters();
    this.save();
  }
  renderFilters() {
    const P = this.filterPop, f = this.s.filters, d = this.d;
    if (!d) return;
    P.innerHTML = '';
    P.append(h('div', { class: 'bv-rhead' }, h('span', {}, 'Filter'),
      this.activeFilters() ? h('button', { class: 'bv-link', onclick: () => { this.s.filters = { ...NO_FILTERS }; this.applyFilter(); this.renderFilters(); this.save(); } }, 'Clear all') : null,
      h('button', { class: 'bv-x', html: I.x, onclick: () => this.togglePop(null) })));
    const shown = this.keep ? this.keep.size : d.notes.length;
    P.append(h('div', { class: 'bv-pop-sub' }, `Showing ${shown} of ${d.notes.length} notes`));
    const chips = (label, key, items) => {
      if (!items.length) return;
      const on = new Set(f[key]);
      P.append(h('div', { class: 'bv-h' }, label));
      P.append(h('div', { class: 'bv-chips bv-fchips' }, ...items.map(([v, c]) => h('button', {
        class: 'bv-chip' + (on.has(v) ? ' on' : ''),
        onclick: () => this.setFilterKey(key, on.has(v) ? f[key].filter((x) => x !== v) : [...f[key], v]),
      }, key === 'tags' ? `#${v}` : v, h('em', {}, String(c))))));
    };
    const count = (arr) => {
      const m = new Map();
      for (const v of arr) m.set(v, (m.get(v) || 0) + 1);
      return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    };
    chips('Tags', 'tags', count(d.notes.flatMap((n) => n.tags || [])).slice(0, 40));
    chips('Folders', 'folders', count(d.notes.map((n) => n.folder)));
    const seg = (label, key, opts) => {
      P.append(h('div', { class: 'bv-h' }, label));
      P.append(h('div', { class: 'bv-seg' }, ...opts.map(([v, l]) => h('button', { class: f[key] === v ? 'on' : '', onclick: () => this.setFilterKey(key, v) }, l))));
    };
    seg('Created', 'created', CREATED);
    seg('Last edited', 'edited', EDITED);
    seg('Links', 'links', LINKS);
  }

  togglePop(which) {
    const cur = this.pop || null;
    const next = which === cur ? null : which;
    this.pop = next;
    if (next && this.phone()) { this.toggleLeft(false); this.togglePanel(false); }
    this.filterPop.classList.toggle('on', next === 'filter');
    this.exportPop.classList.toggle('on', next === 'export');
    this.aiPop.classList.toggle('on', next === 'ai');
    this.gearBtn.classList.toggle('on', next === 'ai');
    if (next === 'filter') this.renderFilters();
    if (next === 'ai') this.renderAiPop();
  }

  // ---- assistant ----------------------------------------------------------
  // Keys live on this device only (Obsidian local storage), never in the vault,
  // so they can't end up in a synced or committed settings file. Each provider has
  // its own slot, so a key is only ever sent to the company it belongs to.
  secret(name, v) {
    try {
      if (v === undefined) return (this.host.getSecret ? this.host.getSecret(name) : localStorage.getItem(name)) || '';
      if (this.host.setSecret) this.host.setSecret(name, v || null);
      else if (v) localStorage.setItem(name, v);
      else localStorage.removeItem(name);
    } catch { /* storage blocked */ }
    return '';
  }
  keySlot(p) { return p === 'anthropic' ? 'neuralux-api-key' : `neuralux-api-key-${p}`; }
  // The server address stays next to the key, so synced settings can't point a key elsewhere.
  aiUrl(p) { return p === 'custom' ? this.secret('neuralux-api-url') : provider(p).url; }
  connected(p = this.s.aiProvider) { return !!(p === 'custom' ? this.aiUrl(p) : this.secret(this.keySlot(p))); }
  pickedModel(p = this.s.aiProvider) { return this.s.aiModels[p] || (p === 'anthropic' ? CLAUDE_DEFAULT : null); }
  // Everything needed to ask a question, or null while a key or model is missing.
  ai() {
    const p = provider(this.s.aiProvider).id, m = this.pickedModel(p);
    return this.connected(p) && m ? { provider: p, key: this.secret(this.keySlot(p)), url: this.aiUrl(p), model: m.id } : null;
  }
  modelName() {
    return this.pickedModel()?.name || '';
  }

  // Provider, then key, then model: each step shows once the one before is done.
  renderAiPop() {
    const P = this.aiPop;
    const top = P.scrollTop;
    P.innerHTML = '';
    const lockNow = h('button', { class: 'bv-x bv-lock-now' + (lockGet(this.host) ? '' : ' off'), html: I.lock, onclick: () => this.lockNow() });
    lockNow.title = lockGet(this.host) ? 'Lock now' : 'Set a PIN or password below to lock';
    P.append(h('div', { class: 'bv-rhead' }, h('span', {}, 'Settings'), lockNow, h('button', { class: 'bv-x', html: I.x, onclick: () => this.togglePop(null) })));
    this.renderGeneral(P);
    this.aiBox = h('div');
    P.append(this.aiBox);
    this.renderAi();
    P.scrollTop = top;
  }
  renderAi(focus = true) {
    const B = this.aiBox, p = provider(this.s.aiProvider), has = this.connected(p.id), local = p.id === 'custom';
    B.innerHTML = '';
    const input = (attrs) => {
      const el = h('input', { class: 'bv-key', spellcheck: 'false', autocomplete: 'off', ...attrs });
      el.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') save(); if (e.key === 'Escape') this.togglePop(null); });
      return el;
    };
    const key = input({ type: 'password', placeholder: has && this.secret(this.keySlot(p.id)) ? '••••••••••••  (saved)' : p.hint, 'aria-label': `${p.by} API key` });
    const url = local ? input({ value: this.aiUrl('custom') || LOCAL_URL, 'aria-label': 'Server address' }) : null;
    const status = h('div', { class: 'bv-pop-sub' + (has ? ' ok' : ''), role: 'status' }, has ? 'Connected. Saved on this device.' : local ? 'Not connected yet.' : 'No key yet.');
    const say = (cls, t) => { status.className = 'bv-pop-sub ' + cls; status.textContent = t; };
    const save = async () => {
      const k = key.value.trim();
      let base = p.url;
      if (local) {
        base = url.value.trim().replace(/\/+(chat\/completions)?\/*$/, '');
        if (!/^https?:\/\/[^\s/]+/.test(base)) return say('bad', 'Start the address with http:// or https://');
      } else if (!k) return;
      say('', 'Checking…');
      go.disabled = true;
      try {
        // A new address never gets the old one's key.
        const use = k || (local && base === this.aiUrl('custom') ? this.secret(this.keySlot('custom')) : '');
        const list = await listModels({ provider: p.id, key: use, url: base });
        this.secret(this.keySlot(p.id), use);
        if (local) this.secret('neuralux-api-url', base);
        this.modelLists.set(p.id, list);
        this.updateAskState();
        if (this.s.aiProvider === p.id && B.isConnected) this.renderAi(false);
      } catch (err) {
        go.disabled = false;
        say('bad', explain(err, p.id).replace(/ Check it in settings.*$/, ' Check it and paste it again.'));
      }
    };
    const go = h('button', { class: 'bv-btn bv-accent-btn', onclick: save }, local ? 'Connect' : 'Save');
    const forget = () => {
      this.secret(this.keySlot(p.id), '');
      if (local) this.secret('neuralux-api-url', '');
      this.modelLists.delete(p.id);
      this.updateAskState();
      this.renderAi();
    };
    B.append(
      h('div', { class: 'bv-h bv-h-sec' }, 'Assistant'),
      h('div', { class: 'bv-h' }, 'AI provider'),
      h('div', { class: 'bv-seg bv-provs' }, ...PROVIDERS.map((q) => h('button', {
        class: q.id === p.id ? 'on' : '', 'aria-pressed': String(q.id === p.id), title: q.id === 'custom' ? 'Ollama, LM Studio or any OpenAI-compatible server' : q.by,
        onclick: () => { this.s.aiProvider = q.id; this.save(); this.updateAskState(); this.renderAi(); },
      }, q.name))),
      h('div', { class: 'bv-h' }, local ? 'Server address' : `${p.by} API key`),
      url || '',
      h('div', { class: 'bv-keyrow' }, key, go),
      status,
      has ? h('button', { class: 'bv-link bv-forget', onclick: forget }, local ? 'Disconnect' : 'Remove key') : '',
    );
    if (has) this.renderModels(B, p);
    B.append(h('div', { class: 'bv-ai-note' }, ...(local
      ? ['Works with Ollama, LM Studio and any OpenAI-compatible server. Each question sends the few notes that match it to this address.']
      : ['Get a key at ', h('a', { href: p.keys, target: '_blank' }, new URL(p.keys).host),
        `. Each question sends the few notes that match it to ${p.by}, billed to your key. The key is stored on this device only, not in your vault.`])));
    if (focus && !has && !this.welcome) setTimeout(() => key.isConnected && key.focus(), 60);
  }

  // The provider's own list, with a search box when it's long.
  async renderModels(B, p) {
    const box = h('div', { class: 'bv-models bv-models-live' });
    const find = h('input', { class: 'bv-key bv-model-find', placeholder: 'Search models…', spellcheck: 'false', 'aria-label': 'Search models' });
    find.hidden = true;
    B.append(h('div', { class: 'bv-h' }, this.pickedModel(p.id) ? 'Model' : 'Pick a model'), find, box);
    let list = this.modelLists.get(p.id);
    const paint = () => {
      const cur = this.pickedModel(p.id), q = find.value.trim().toLowerCase().split(/\s+/);
      const hits = list.filter((m) => q.every((w) => `${m.name} ${m.id}`.toLowerCase().includes(w)));
      hits.sort((a, b) => (b.id === cur?.id) - (a.id === cur?.id)); // the picked one stays on top
      box.innerHTML = '';
      hits.slice(0, 60).forEach((m) => box.append(h('button', {
        class: 'bv-model' + (cur?.id === m.id ? ' on' : ''), title: m.id, 'aria-pressed': String(cur?.id === m.id),
        onclick: () => {
          this.s.aiModels = { ...this.s.aiModels, [p.id]: { id: m.id, name: m.name } };
          this.save();
          this.updateAskState();
          this.modelLabel.textContent = this.modelName();
          box.querySelectorAll('.bv-model').forEach((el) => { const on = el.title === m.id; el.classList.toggle('on', on); el.setAttribute('aria-pressed', String(on)); });
        },
      }, h('b', {}, m.name), m.note ? h('span', {}, m.note) : '')));
      if (!hits.length) box.append(h('div', { class: 'bv-pop-sub' }, list.length ? 'No model by that name.' : 'This account has no chat models.'));
      else if (hits.length > 60) box.append(h('div', { class: 'bv-pop-sub' }, `${hits.length - 60} more: search to find them.`));
    };
    find.addEventListener('input', paint);
    find.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') this.togglePop(null); });
    if (!list) {
      box.append(h('div', { class: 'bv-pop-sub' }, 'Loading models…'));
      try {
        list = await listModels({ provider: p.id, key: this.secret(this.keySlot(p.id)), url: this.aiUrl(p.id) });
        this.modelLists.set(p.id, list);
      } catch (err) {
        box.innerHTML = '';
        const cur = this.pickedModel(p.id);
        if (cur) box.append(h('button', { class: 'bv-model on' }, h('b', {}, cur.name)));
        box.append(h('div', { class: 'bv-pop-sub bad' }, explain(err, p.id).replace(/ Check it in settings.*$/, ' Paste it again above.')));
        return;
      }
    }
    find.hidden = list.length < 9;
    paint();
  }

  // Lock button in the settings header: brings the lock screen back up right away.
  lockNow() {
    if (!lockGet(this.host)) return this.flashToast('Set a PIN or password first');
    this.togglePop(null);
    if (this.reading >= 0) this.closeReader();
    if (this.welcome) { this.welcome.destroy(); this.welcome.el.remove(); }
    this.welcome = new Welcome(this);
  }

  // Name, welcome screen and lock: the top of the settings pop-over.
  renderGeneral(P) {
    const s = this.s;
    const name = h('input', { class: 'bv-key', placeholder: 'What should Neuralux call you?', value: s.name || '', maxlength: 40, spellcheck: 'false' });
    name.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') name.blur(); });
    name.addEventListener('change', () => { s.name = name.value.trim(); this.save(); this.welcome?.tick(); });
    const seg = (opts, cur, pick) => h('div', { class: 'bv-seg' }, ...opts.map(([v, l]) => h('button', { class: cur === v ? 'on' : '', onclick: () => pick(v) }, l)));
    P.append(
      h('div', { class: 'bv-h' }, 'Your name'), name,
      h('div', { class: 'bv-h' }, 'Welcome screen'),
      seg([[true, 'Show'], [false, 'Skip']], s.welcome !== false, (v) => { s.welcome = v; this.save(); this.renderAiPop(); }),
      h('div', { class: 'bv-h' }, 'Lock'),
    );
    const lock = lockGet(this.host);
    const tid = touchId();
    const cur = lock ? lock.kind : 'off';
    const box = h('div', { class: 'bv-lockset' });
    const setForm = (kind) => {
      box.innerHTML = '';
      if (kind === 'off') {
        if (lock) { lockSet(this.host, null); this.flashToast('Lock off'); this.renderAiPop(); }
        return;
      }
      const pin = kind === 'pin';
      const mk = (ph) => h('input', { class: 'bv-key', type: 'password', placeholder: ph, autocomplete: 'off', inputmode: pin ? 'numeric' : null, maxlength: pin ? 12 : 128, oninput: pin ? digitsOnly : null });
      const a = mk(pin ? 'New PIN (4+ digits)' : 'New password (6+ characters)');
      const b = mk(pin ? 'Type it again' : 'Type it again');
      const msg = h('div', { class: 'bv-pop-sub' }, 'Kept as a scrambled hash on this device only.');
      const save = async () => {
        const v = a.value;
        if (pin ? !/^\d{4,12}$/.test(v) : v.length < 6) { msg.className = 'bv-pop-sub bad'; msg.textContent = pin ? 'Use 4 to 12 digits.' : 'Use at least 6 characters.'; return; }
        if (v !== b.value) { msg.className = 'bv-pop-sub bad'; msg.textContent = 'They don\u2019t match.'; return; }
        lockSet(this.host, await makeLock(kind, v, lock?.touch ?? !!tid));
        this.flashToast(pin ? 'PIN lock on' : 'Password lock on');
        this.renderAiPop();
      };
      for (const el of [a, b]) el.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') save(); });
      box.append(a, b, h('div', { class: 'bv-keyrow' }, h('button', { class: 'bv-btn bv-accent-btn', onclick: save }, lock?.kind === kind ? 'Change' : 'Turn on')), msg);
      setTimeout(() => a.focus(), 30);
    };
    const lockSeg = seg([['off', 'Off'], ['pin', 'PIN'], ['password', 'Password']], cur, (v) => {
      lockSeg.querySelectorAll('button').forEach((b, k) => b.classList.toggle('on', ['off', 'pin', 'password'][k] === v));
      setForm(v);
    });
    lockSeg.classList.add('bv-lockseg');
    P.append(lockSeg);
    if (lock) {
      P.append(h('div', { class: 'bv-pop-sub ok' }, `${lock.kind === 'pin' ? 'PIN' : 'Password'} asked each time Neuralux opens. Tap it again to change it.`));
      if (tid) P.append(h('div', { class: 'bv-h' }, 'Touch ID'), seg([[true, 'On'], [false, 'Off']], !!lock.touch, (v) => { lockSet(this.host, { ...lock, touch: v }); this.renderAiPop(); }));
    } else if (tid) P.append(h('div', { class: 'bv-pop-sub' }, 'Touch ID can unlock it too, once a PIN or password is set.'));
    P.append(box);
  }

  updateAskState() {
    const has = !!this.ai();
    this.ask.placeholder = !has ? `Ask your brain… (${this.connected() ? 'pick a model' : 'add key'} in ⚙)` : this.phone() ? 'Ask anything, or tap the mic…' : 'Ask anything, or hold M to talk…';
    this.gearBtn.classList.toggle('need', !has);
  }

  // Collapse the ask box into its sparkle, or roll it back out.
  openAsk(v, focus = false) {
    const was = this.s.askOpen;
    // keep focus in the view, so the shortcuts still work once the input is hidden
    if (!v && this.askBody.contains(document.activeElement)) this.askLogo.focus();
    this.s.askOpen = v;
    this.paintAsk();
    if (v) {
      if (focus) this.ask.focus();
    } else {
      this.cancelVoice();
      this.results.classList.remove('on');
      if (this.chatOn) this.openChat(false);
    }
    if (was !== v) this.save();
  }
  paintAsk() {
    const v = this.s.askOpen;
    this.askBar.classList.toggle('shut', !v);
    this.askBody.inert = !v; // no tabbing into a hidden box
    this.askLogo.title = v ? 'Close the ask box' : 'Ask your brain (/)';
    this.askLogo.setAttribute('aria-label', this.askLogo.title);
    this.askLogo.setAttribute('aria-expanded', String(v));
  }

  openChat(v) {
    if (v && !this.s.askOpen) this.openAsk(true);
    this.chatOn = v;
    this.root.classList.toggle('bv-chat-on', v);
    this.updateInsets();
    if (!v) {
      this.aiLit = null;
      this.applyFilter();
      this.renderLeft();
    }
  }
  newChat() {
    this.assistant.reset();
    this.chat.innerHTML = '';
    this.aiLit = null;
    this.applyFilter();
    this.renderLeft();
    this.openChat(false);
    this.ask.focus();
  }

  findNote(name) {
    if (!this.nameIdx) {
      this.nameIdx = new Map();
      this.d.notes.forEach((n, i) => {
        const k = n.name.toLowerCase();
        if (!this.nameIdx.has(k)) this.nameIdx.set(k, i);
      });
    }
    const k = name.toLowerCase().replace(/\.md$/, '');
    if (this.nameIdx.has(k)) return this.nameIdx.get(k);
    const last = k.split('/').pop();
    return this.nameIdx.get(last) ?? -1;
  }

  // Light up every note edited in the last 7 days and have the assistant
  // sum up the week from them.
  recap() {
    if (!this.d || this.busy) return;
    const since = Date.now() - 7 * 864e5;
    const week = [...this.d.notes.keys()].filter((i) => (this.d.notes[i].mtime ?? 0) >= since)
      .sort((a, b) => this.d.notes[b].mtime - this.d.notes[a].mtime);
    this.aiLit = new Set(week);
    this.applyFilter();
    this.renderLeft();
    week.slice(0, 12).forEach((i) => this.engine.flash(i));
    if (!week.length) {
      this.openChat(true);
      this.chat.append(h('div', { class: 'bv-msg bv-bot' }, h('div', { class: 'bv-ans' }, h('p', {}, 'Nothing was edited in the last 7 days.'))));
      return;
    }
    this.send({
      show: `Recap my week (${week.length} note${week.length === 1 ? '' : 's'} edited)`,
      question: `Recap my last 7 days from the notes I edited (newest first). Give exactly 3 short bullets on what I worked on, each citing the notes it comes from. Then one line starting with "Unfinished:" naming anything that looks left open. ${week.length > 20 ? `Only the ${20} most recent of ${week.length} edited notes are included.` : ''}`,
      notes: week.slice(0, 20),
      chars: 2500,
      keepLit: true,
    });
  }

  async send(opt = {}) {
    const q = opt.question || this.ask.value.trim();
    if (!q || this.busy || !this.d) return;
    const ai = this.ai();
    if (!ai) {
      this.togglePop(this.pop === 'ai' ? 'ai' : 'ai');
      return;
    }
    if (!opt.question) this.ask.value = '';
    this.onSearch();
    this.results.classList.remove('on');
    this.openChat(true);
    const you = h('div', { class: 'bv-msg bv-you' }, opt.show || q);
    const body = h('div', { class: 'bv-ans' }, h('div', { class: 'bv-typing' }, h('i'), h('i'), h('i')));
    const used = h('div', { class: 'bv-used' });
    const bot = h('div', { class: 'bv-msg bv-bot' }, body, used);
    this.chat.append(you, bot);
    this.chat.scrollTop = this.chat.scrollHeight;
    this.busy = true;
    this.askBtn.classList.add('busy');
    this.askBtn.innerHTML = I.stop;
    this.modelLabel.textContent = this.modelName();
    let raf = 0, latest = '';
    const paint = () => {
      raf = 0;
      const stick = this.chat.scrollHeight - this.chat.scrollTop - this.chat.clientHeight < 40;
      body.innerHTML = renderAnswer(latest, (n) => this.findNote(n));
      if (stick) this.chat.scrollTop = this.chat.scrollHeight;
    };
    try {
      const res = await this.assistant.ask(this.d, q, {
        open: opt.notes ? -1 : this.reading,
        notes: opt.notes,
        chars: opt.chars,
        ai,
        on: {
          picked: (ids) => {
            if (opt.keepLit) return;
            // Light up what's being read while the answer streams.
            this.aiLit = new Set(ids);
            this.applyFilter();
            ids.slice(0, 4).forEach((i) => this.engine.flash(i));
          },
          text: (t) => { latest = t; if (!raf) raf = requestAnimationFrame(paint); },
        },
      });
      latest = res.text;
      cancelAnimationFrame(raf); // a late redraw would wipe the lines added below
      paint();
      if (res.stop === 'refusal') body.append(h('p', { class: 'bv-ai-err' }, `${provider(ai.provider).name === 'Other' ? 'The AI' : provider(ai.provider).name} declined to answer this one.`));
      else if (res.stop === 'max_tokens') body.append(h('p', { class: 'bv-ai-err' }, 'Answer cut off (too long).'));
      else if (!res.text.trim()) body.append(h('p', { class: 'bv-ai-err' }, 'The answer came back empty. Try again or pick another model.'));
      // Cited notes win; if none were cited, keep the notes it read lit.
      const cited = [...new Set([...body.querySelectorAll('.bv-ai-link')].map((a) => +a.dataset.i))];
      const lit = cited.length ? cited : res.picked;
      if (!opt.keepLit) this.aiLit = new Set(lit);
      this.applyFilter();
      this.renderLeft();
      lit.forEach((i) => this.engine.flash(i));
      if (cited.length && !opt.keepLit) this.engine.peek(cited[0]);
      used.append(h('span', {}, cited.length ? 'From' : 'Read'),
        ...lit.slice(0, 6).map((i) => {
          const n = this.d.notes[i], c = this.engine.areaColorHex(n.area);
          return h('button', { class: 'bv-chip', 'data-i': i }, h('i', { style: `background:${c};box-shadow:0 0 6px ${c}` }), n.name);
        }));
    } catch (err) {
      if (err?.name === 'APIUserAbortError' || /abort/i.test(err?.message || '')) {
        latest += latest ? '\n\n*(stopped)*' : '*(stopped)*';
        paint();
      } else {
        body.innerHTML = '';
        body.append(h('p', { class: 'bv-ai-err' }, explain(err, ai.provider)));
      }
    } finally {
      cancelAnimationFrame(raf);
      this.busy = false;
      this.assistant.stream = null;
      this.askBtn.classList.remove('busy');
      this.askBtn.innerHTML = I.send;
      this.chat.scrollTop = this.chat.scrollHeight;
    }
  }

  // ---- voice ask ------------------------------------------------------------
  // Click the mic (or hold M) and speak; on stop it's transcribed on this
  // device and asked like a typed question.
  async startVoice() {
    if (this.rec || this.voiceBusy) return;
    this.openAsk(true);
    const rec = (this.rec = new Recorder());
    this.micBtn.classList.add('rec');
    this.ask.value = '';
    this.onSearch();
    this.ask.placeholder = this.heldM ? 'Listening… let go of M to ask' : 'Listening… click the mic to ask';
    try {
      await rec.start((v) => this.micBtn.style.setProperty('--lvl', v.toFixed(2)));
      // Let go before the mic was ready: shut it again, or it would record forever.
      if (this.rec !== rec) return void rec.stop();
      this.recAt = performance.now();
    } catch (err) {
      rec.stop().catch(() => {});
      if (this.rec !== rec) return;
      this.rec = null;
      this.heldM = false;
      this.micBtn.classList.remove('rec');
      this.updateAskState();
      this.voiceNote(err?.name === 'NotAllowedError' ? 'Microphone access was blocked. Allow it in your system settings.' : 'No microphone found.');
    }
  }
  // Stop listening and throw the recording away.
  cancelVoice() {
    const rec = this.rec;
    if (!rec) return;
    this.rec = null;
    this.heldM = false;
    this.micBtn.classList.remove('rec');
    this.micBtn.style.removeProperty('--lvl');
    rec.stop().catch(() => {});
    this.updateAskState();
  }
  async stopVoice() {
    const rec = this.rec;
    if (!rec) return;
    this.rec = null;
    this.heldM = false;
    this.micBtn.classList.remove('rec');
    this.micBtn.style.removeProperty('--lvl');
    const samples = await rec.stop();
    if (samples.length < 16000 * 0.4) { this.updateAskState(); return; } // under 0.4 s: a tap, not speech
    this.voiceBusy = true;
    this.micBtn.classList.add('busy');
    this.ask.placeholder = 'Transcribing…';
    try {
      const text = await transcribe(samples, (f, total) => {
        this.ask.placeholder = `Getting the voice model (one time, ~41 MB)… ${Math.round(f * 100)}%`;
      });
      this.updateAskState();
      if (!text) return this.voiceNote("Didn't catch that. Try again a little closer to the mic.");
      this.ask.value = text;
      this.onSearch();
      if (this.ai()) this.send();
      else this.ask.focus();
    } catch (err) {
      this.updateAskState();
      this.voiceNote('Voice failed: ' + (err?.message || err));
    } finally {
      this.voiceBusy = false;
      this.micBtn.classList.remove('busy');
    }
  }
  voiceNote(msg) {
    this.ask.placeholder = msg;
    clearTimeout(this.voiceT);
    this.voiceT = setTimeout(() => this.updateAskState(), 4000);
  }

  // ---- right panel --------------------------------------------------------
  renderRight() {
    const s = this.s, R = this.right;
    R.innerHTML = '';
    R.append(h('div', { class: 'bv-rhead' }, h('span', {}, 'View'), h('button', { class: 'bv-x', html: I.x, onclick: () => this.togglePanel(false) })));

    R.append(h('div', { class: 'bv-h' }, 'Theme'));
    const themes = h('div', { class: 'bv-grid3' });
    for (const [id, th] of Object.entries(THEMES)) {
      const [a, b, c] = th.swatch;
      themes.append(h('button', { class: 'bv-theme' + (s.theme === id ? ' on' : '') + (this.picked === id ? ' pop' : ''), onclick: () => this.set('theme', id) },
        h('span', { class: 'bv-swatch', style: `background: radial-gradient(circle at 30% 35%, ${a} 0 22%, transparent 60%), radial-gradient(circle at 72% 40%, ${b} 0 20%, transparent 62%), radial-gradient(circle at 50% 78%, ${c} 0 22%, transparent 62%), #111; box-shadow: 0 0 14px ${a}55` }),
        h('span', {}, th.name)));
    }
    R.append(themes);

    R.append(h('div', { class: 'bv-h' }, 'Form'));
    const forms = h('div', { class: 'bv-grid4' });
    FORMS.forEach((f, k) => forms.append(h('button', { class: 'bv-form' + (s.form === f.id ? ' on' : '') + (this.picked === f.id ? ' pop' : ''), 'data-form': f.id, onclick: () => this.setForm(f.id) }, f.name, k < 10 ? h('sup', {}, String((k + 1) % 10)) : '')));
    R.append(forms);
    if (s.form === 'text' || (s.form === 'brain' && s.lastLayout === 'text')) {
      const inp = h('input', { class: 'bv-input', placeholder: 'Your name, a word…', value: s.shapeText, maxlength: 24, spellcheck: 'false' });
      inp.addEventListener('keydown', (e) => e.stopPropagation());
      inp.addEventListener('change', () => { s.shapeText = inp.value.trim(); this.save(); this.loadShape(); });
      R.append(h('div', { class: 'bv-shape-opt' }, inp));
    }

    this.picked = null;
    const altName = () => FORMS.find((f) => f.id === (s.form === 'brain' ? s.lastLayout : s.form)).name;
    this.mixSlider = this.slider('Brain', altName(), 0, 1, s.form === 'brain' ? s.mix : 1, (v) => {
      this.s.mix = v;
      this.engine.setMix(v);
    }, null, true);
    R.append(this.mixSlider.el);
    R.append(this.slider('Spread', null, 0, 1, s.spread, (v) => { this.s.spread = v; }, (v) => `${Math.round(v * 100)}%`, false, () => { this.engine.relayout(1.1); this.save(); }, 0).el);

    R.append(h('div', { class: 'bv-h' }, 'Groups'));
    R.append(this.select('Clusters by', 'clusterBy', [['folder', 'Folder'], ['area', 'Area']]));
    R.append(this.select('Color by', 'colorBy', [['area', 'Area'], ['folder', 'Folder'], ['one', 'One color'], ['age', 'Age'], ['links', 'Links']]));
    // Body color: one rainbow button that opens the colour picker (wheel + hex)
    const custom = s.userColor !== 'rainbow';
    const pick = h('input', { type: 'color', value: custom ? s.userColor : '#ffffff', title: 'Pick a body color' });
    pick.addEventListener('change', () => this.set('userColor', pick.value));
    const dot = h('label', { class: 'bv-dot rainbow bv-pick' + (custom ? ' on' : ''), style: custom ? `--c:${s.userColor}` : '' }, pick);
    R.append(h('div', { class: 'bv-kv bv-togrow' }, h('span', {}, 'Body color'), dot));
    const mt = h('button', { class: 'bv-toggle' + (s.matchTheme ? ' on' : ''), title: "Color the body with this theme's gradient", onclick: () => { mt.classList.toggle('on', !this.s.matchTheme); this.set('matchTheme', !this.s.matchTheme); } }, h('i'));
    R.append(h('div', { class: 'bv-kv bv-togrow' }, h('span', {}, 'Match theme'), mt));

    R.append(h('div', { class: 'bv-h' }, 'Show'));
    for (const [k, l] of [['showBody', 'Body'], ['showNotes', 'Notes'], ['showLabels', 'Labels'], ['allLinks', 'All links'], ['activity', 'Activity glow']]) R.append(this.toggle(l, k));
    R.append(this.select('Click opens', 'clickOpens', [['reader', 'Preview here'], ['tab', 'The note']]));

    R.append(h('div', { class: 'bv-h' }, 'Motion'));
    R.append(this.toggle('Turning', 'turning'));
    R.append(this.slider('Speed', null, 0.1, 3, s.speed, (v) => (this.s.speed = v), (v) => `${Math.round(v * 100)}%`, false, null, 1).el);

    R.append(h('div', { class: 'bv-h' }, 'Drawn'));
    R.append(this.slider('Point size', null, 0.3, 2.5, s.pointSize, (v) => (this.s.pointSize = v), (v) => `${Math.round(v * 100)}%`, false, null, 1).el);
    R.append(this.slider('Glow', null, 0, 2.5, s.glow, (v) => (this.s.glow = v), (v) => `${Math.round(v * 100)}%`, false, null, 1).el);
    R.append(this.slider('Brightness', null, 0.3, 2.5, s.brightness, (v) => (this.s.brightness = v), (v) => `${Math.round(v * 100)}%`, false, null, 1).el);
    R.append(this.select('Quality', 'quality', QUALITY));
    R.append(this.toggle('Click sounds', 'sounds'));
    R.append(h('div', { class: 'bv-keys' }, `Keys: 1–9, 0 forms · / ask · hold M speak · T time travel · V view · F focus · Esc close`));
  }

  // home: the default value. The thumb sticks to it a little, and a double-click goes back to it.
  slider(label, right, min, max, val, on, fmt, accent = false, onEnd, home = null) {
    const input = h('input', { type: 'range', class: 'bv-range' + (accent ? ' accent' : ''), min, max, step: (max - min) / 400, value: val, title: home !== null ? 'Double-click to reset' : null });
    let athome = home !== null && +val === home;
    const out = h('em', {}, fmt ? fmt(val) : right || '');
    const paint = () => input.style.setProperty('--r', (input.value - min) / (max - min));
    paint();
    const apply = (v) => {
      paint();
      on(v);
      if (fmt) out.textContent = fmt(v);
    };
    let keys = false; // arrow keys move in tiny steps: no magnet, or they'd get stuck
    input.addEventListener('keydown', () => (keys = true));
    input.addEventListener('pointerdown', () => (keys = false));
    input.addEventListener('input', () => {
      const near = home !== null && !keys && Math.abs(input.value - home) < (max - min) * 0.02;
      if (near) input.value = home;
      if (near && !athome) tick(this.s.sounds, 1.5, 0.6);
      athome = near;
      apply(near ? home : +input.value);
    });
    if (home !== null) input.addEventListener('dblclick', () => {
      input.value = home;
      apply(home);
      tick(this.s.sounds, 1.5);
      if (onEnd) onEnd(); else this.save();
    });
    input.addEventListener('change', () => (onEnd ? onEnd() : this.save()));
    const el = h('div', { class: 'bv-slider' }, h('div', { class: 'bv-kv' }, h('span', {}, label), out), input);
    return { el, input, out, set: (v) => { input.value = v; paint(); }, label: (t) => (out.textContent = t) };
  }

  select(label, key, opts) {
    const sel = h('select', { class: 'bv-select', onchange: () => this.set(key, sel.value) }, ...opts.map(([v, l]) => h('option', { value: v, selected: this.s[key] === v }, l)));
    return h('div', { class: 'bv-kv bv-selrow' }, h('span', {}, label), sel);
  }

  toggle(label, key) {
    const t = h('button', { class: 'bv-toggle' + (this.s[key] ? ' on' : ''), onclick: () => { this.s[key] = !this.s[key]; t.classList.toggle('on', this.s[key]); this.save(); } }, h('i'));
    return h('div', { class: 'bv-kv bv-togrow' }, h('span', {}, label), t);
  }

  set(key, v) {
    this.s[key] = v;
    if (key === 'theme') this.engine.applyTheme();
    if (key === 'userColor' && v !== 'rainbow') this.s.matchTheme = false;
    if (key === 'matchTheme' && v) this.s.userColor = 'rainbow';
    if (key === 'matchTheme') this.engine.recolor();
    if (key === 'colorBy' || key === 'userColor') {
      if (key === 'userColor' && v !== 'rainbow' && this.s.colorBy === 'area' && this._oneHint !== false) this._oneHint = true;
      this.engine.recolor();
    }
    if (key === 'clusterBy') this.engine.relayout(1.6);
    this.save();
    if (key === 'theme') this.picked = v;
    if (key === 'quality') this.engine.applyQuality();
    // A toggle finishes its slide before the panel is redrawn.
    clearTimeout(this._rr);
    if (key === 'matchTheme') this._rr = setTimeout(() => this.renderRight(), 280);
    else this.renderRight();
    if (key === 'theme' || key === 'colorBy' || key === 'userColor' || key === 'matchTheme') this.renderLeft();
  }

  setForm(id) {
    const s = this.s;
    if (id !== 'brain') s.lastLayout = id;
    s.form = id;
    s.mix = id === 'brain' ? 0 : 1;
    this.engine.morphTo(id);
    this.save();
    this.picked = id;
    this.renderRight();
  }

  syncForm() {
    const s = this.s;
    this.mixSlider?.set(s.form === 'brain' ? s.mix : 1);
    this.mixSlider?.label(FORMS.find((f) => f.id === (s.form === 'brain' ? s.lastLayout : s.form)).name);
  }

  // ---- tooltip ------------------------------------------------------------
  tooltip(i, x, y) {
    if (i < 0) {
      if (this._tip !== -1) {
        this.tip.classList.remove('on');
        this._tip = -1;
      }
      return;
    }
    const n = this.d.notes[i];
    if (this._tip !== i) {
      this._tip = i;
      const c = this.engine.areaColorHex(n.area);
      this.tip.innerHTML = '';
      const ex = h('div', { class: 'bv-tip-x' });
      const tags = (n.tags || []).slice(0, 4);
      const ago = this.ago(n.mtime);
      const tab = this.s.clickOpens === 'tab';
      this.tip.append(
        h('div', { class: 'bv-tip-t' }, n.name),
        h('div', { class: 'bv-tip-m' }, h('i', { style: `background:${c};box-shadow:0 0 6px ${c}` }), n.area, h('span', {}, ` · ${n.folder}`)),
        h('div', { class: 'bv-tip-m' }, `${n.deg} link${n.deg === 1 ? '' : 's'} · ${fmtDate(n.time)}`, ago ? h('span', { class: 'bv-tip-act' }, ` · edited ${ago}`) : null),
        ex,
        tags.length ? h('div', { class: 'bv-tip-tags' }, ...tags.map((t) => h('span', {}, `#${t}`))) : null,
        h('div', { class: 'bv-tip-h' }, tab ? 'Click opens the note · ⌘-click to read here' : 'Click to read · ⌘-click opens a tab'),
      );
      this.tip.classList.add('on');
      this.fillExcerpt(n, ex, i);
    }
    const W = this.root.clientWidth;
    const left = x + 18 + 240 > W ? x - 18 - this.tip.offsetWidth : x + 18;
    this.tip.style.transform = `translate3d(${left}px,${y - 14}px,0)`;
  }

  // First lines of the note, cached; only fetched while the card still shows it.
  fillExcerpt(n, el, i) {
    const put = (txt) => {
      if (this._tip !== i) return;
      el.textContent = txt ? (txt.length > 230 ? txt.slice(0, 230).replace(/\s\S*$/, '') + '…' : txt) : '';
      el.classList.toggle('on', !!txt);
    };
    if (this.excerpts.has(n.path)) return put(this.excerpts.get(n.path));
    const get = this.host.excerpt ? () => this.host.excerpt(n) : n.excerpt != null ? () => n.excerpt : null;
    if (!get) return;
    clearTimeout(this._exT);
    this._exT = setTimeout(async () => {
      if (this._tip !== i) return;
      const txt = plain((await get()) || '');
      this.excerpts.set(n.path, txt);
      put(txt);
    }, 120);
  }
  ago(t) {
    if (!t) return '';
    const m = (Date.now() - t) / 6e4;
    if (m < 0 || m > 60 * 24 * 21) return '';
    if (m < 2) return 'just now';
    if (m < 60) return `${Math.round(m)} min ago`;
    if (m < 60 * 24) return `${Math.round(m / 60)} h ago`;
    const dd = Math.round(m / 1440);
    return dd === 1 ? 'yesterday' : `${dd} days ago`;
  }

  // ---- text form ----------------------------------------------------------
  loadShape() {
    const t = this.s.shapeText || (this.d?.title ?? 'Brain');
    this.engine.setTextShape(textMask(t), 'text:' + t);
  }

  // ---- time travel --------------------------------------------------------
  toggleTime(v) {
    const on = v ?? !this.root.classList.contains('bv-time-on');
    this.root.classList.toggle('bv-time-on', on);
    this.timeBtn.classList.toggle('on', on);
    if (!on) {
      this.stopTime();
      this.setTime(this.d.newest);
      this.time.slider.value = this.d.newest;
    }
  }
  setTime(t) {
    this.engine.setTimeCut(t);
    this.updateTimeLabel(t);
  }
  updateTimeLabel(t) {
    const n = this.d.notes.filter((q) => q.time <= t).length;
    this.time.date.textContent = fmtDate(Math.max(t, this.d.oldest));
    this.time.count.textContent = `${n} of ${this.d.notes.length} notes`;
    this.bigDate.children[0].textContent = new Date(Math.max(t, this.d.oldest)).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
    this.bigDate.children[1].textContent = `${n} note${n === 1 ? '' : 's'}`;
    const sl = this.time.slider;
    sl.style.setProperty('--r', (t - sl.min) / (sl.max - sl.min || 1));
  }
  playTime() {
    if (this.timer) return this.stopTime();
    const d = this.d;
    const order = [...d.notes.keys()].sort((a, b) => d.notes[a].time - d.notes[b].time);
    let k = 0;
    // Time runs evenly by calendar date (quiet months pass quickly but visibly),
    // eased so the start and the end breathe.
    const dur = this.s.lapse || 20;
    const span = Math.max(1, d.newest - d.oldest);
    const t0 = performance.now() + 700;
    this.time.play.innerHTML = I.pause;
    this.root.classList.add('bv-lapse-on');
    this.setTime(d.oldest - 1);
    this.time.slider.value = d.oldest;
    const step = () => {
      const p = Math.max(0, Math.min(1, (performance.now() - t0) / (dur * 1000)));
      const e = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
      const t = d.oldest + span * e;
      while (k < order.length && d.notes[order[k]].time <= t) this.engine.flash(order[k++]);
      this.time.slider.value = t;
      this.setTime(p === 0 ? d.oldest - 1 : t);
      if (p < 1) this.timer = requestAnimationFrame(step);
      else {
        this.stopTime(true);
        if (this.lapseRec) setTimeout(() => this.stopRecording(), 2000);
      }
    };
    this.timer = requestAnimationFrame(step);
  }
  stopTime(finished) {
    if (this.timer) cancelAnimationFrame(this.timer);
    this.timer = null;
    this.time.play.innerHTML = I.play;
    clearTimeout(this._lapseOff);
    this._lapseOff = setTimeout(() => this.root.classList.remove('bv-lapse-on'), finished ? 2600 : 0);
    if (!finished && this.lapseRec) {
      this.lapseRec = false;
      this.stopRecording();
    }
    if (finished) this.lapseRec = false;
  }

  // ---- misc ---------------------------------------------------------------
  snap(scale = 1) {
    this.togglePop(null);
    const url = this.engine.screenshot(scale);
    Promise.resolve(this.host.saveImage?.(url)).then((msg) => this.flashToast(msg || 'Screenshot saved'));
  }

  // ---- export -------------------------------------------------------------
  renderExport() {
    const P = this.exportPop;
    P.innerHTML = '';
    P.append(h('div', { class: 'bv-rhead' }, h('span', {}, 'Export'), h('button', { class: 'bv-x', html: I.x, onclick: () => this.togglePop(null) })));
    const item = (title, sub, on) => P.append(h('button', { class: 'bv-exp', onclick: on }, h('b', {}, title), h('span', {}, sub)));
    P.append(h('div', { class: 'bv-h' }, 'Picture'));
    item('Screenshot', 'PNG at screen size', () => this.snap(1));
    item('Poster', 'PNG at 4× size, for printing or wallpapers', () => this.snap(4));
    P.append(h('div', { class: 'bv-h' }, 'Video'));
    item('Spin', 'One slow 360° turn, 20 seconds', () => this.recordSpin());
    item('Time-lapse', 'Your brain growing from the first note to today', () => { this.togglePop(null); this.toggleTime(true); this.recordLapse(); });
    item('Record', 'Start now, click the red badge to stop', () => { this.togglePop(null); this.startRecording(); });
    P.append(h('div', { class: 'bv-pop-sub' }, 'Saved to your attachments folder. Labels and panels are not in the picture.'));
  }

  startRecording(seconds) {
    if (this.recording) return false;
    const done = this.engine.startRecording();
    if (!done) {
      this.flashToast('Video recording is not supported here');
      return false;
    }
    this.recording = done;
    this.root.classList.add('bv-rec-on');
    this.recT0 = performance.now();
    if (seconds) this.recTimer = setTimeout(() => this.stopRecording(), seconds * 1000);
    return true;
  }
  async stopRecording() {
    if (!this.recording) return;
    clearTimeout(this.recTimer);
    this.recording = null;
    this.root.classList.remove('bv-rec-on');
    if (this.spinRestore) {
      this.spinRestore();
      this.spinRestore = null;
    }
    const res = await this.engine.stopRecording();
    if (!res || !res.blob.size) return this.flashToast('Nothing was recorded');
    this.flashToast('Saving video…');
    const name = `Neuralux ${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.${res.ext}`;
    const buf = await res.blob.arrayBuffer();
    if (this.host.saveFile) this.flashToast(await this.host.saveFile(name, buf));
    else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(res.blob);
      a.download = name;
      a.click();
      this.flashToast('Video downloaded');
    }
  }
  // One full turn: speed is set so 2π radians take `secs` (the camera turns 0.1·speed rad/s).
  recordSpin(secs = 20) {
    this.togglePop(null);
    if (this.reading >= 0) this.closeReader();
    const was = { turning: this.s.turning, speed: this.s.speed };
    this.engine.resetCamera();
    setTimeout(() => {
      this.s.turning = true;
      this.s.speed = (Math.PI * 2) / (0.1 * secs);
      this.engine.userTouch = -99;
      this.spinRestore = () => Object.assign(this.s, was);
      if (!this.startRecording(secs)) this.spinRestore();
    }, 1500);
  }
  recordLapse() {
    if (this.recording) return this.stopRecording();
    this.stopTime();
    if (this.reading >= 0) this.closeReader();
    if (!this.startRecording()) return;
    this.lapseRec = true;
    this.playTime();
  }
  flashToast(t) {
    this.toast.textContent = t;
    this.toast.classList.add('on');
    clearTimeout(this._tt);
    this._tt = setTimeout(() => this.toast.classList.remove('on'), 2200);
  }

  onKey(e) {
    if (this.welcome) {
      if (this.welcome.focusKey(e)) return;
      if (e.key === 'Enter' && !this.welcome.locked) this.welcome.enter();
      return;
    }
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === '/') {
      e.preventDefault();
      this.openAsk(true, true);
    } else if (/^[0-9]$/.test(e.key) && FORMS[(+e.key + 9) % 10]) {
      this.setForm(FORMS[(+e.key + 9) % 10].id);
    } else if (e.key === 't' || e.key === 'T') this.toggleTime();
    else if (e.key === 'v' || e.key === 'V') this.togglePanel();
    else if (e.key === 'm' || e.key === 'M') {
      if (!e.repeat && !this.rec && !this.voiceBusy) { this.heldM = true; this.startVoice(); }
    }
    else if (e.key === 'f' || e.key === 'F') this.toggleFocus();
    else if (e.key === 'Escape') {
      if (this.pop) this.togglePop(null);
      else if (this.recording) this.stopRecording();
      else if (this.reading >= 0) this.closeReader();
      else if (this.chatOn) this.openChat(false);
      else if (this.focusOn) this.toggleFocus(false);
      else if (this.root.classList.contains('bv-time-on')) this.toggleTime(false);
      else this.isolate(null);
    }
    else return;
    e.stopPropagation();
  }

  setVisible(v) {
    this.engine.paused = !v;
  }
  destroy() {
    this.welcome?.destroy();
    this.assistant.stop();
    window.removeEventListener('keyup', this.keysUp);
    this.rec?.stop();
    this.cleanup?.();
    this.stopTime();
    this.engine.destroy();
    this.root.remove();
  }
}
void fmtMonth;
