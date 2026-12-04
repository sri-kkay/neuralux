// DOM overlay: top bar, "Areas of your life" panel, View panel, tooltip,
// time-travel bar. Talks to the engine; host hooks handle open/save.
import { BrainEngine } from './engine.js';
import { FORMS, fmtMonth } from './layouts.js';
import { THEMES, USER_COLORS } from './themes.js';

export const DEFAULTS = {
  theme: 'aurora', form: 'brain', lastLayout: 'clusters', mix: 0, spread: 0,
  clusterBy: 'folder', colorBy: 'area', userColor: 'rainbow',
  showBody: true, showNotes: true, showLabels: true, allLinks: false,
  turning: true, speed: 1, pointSize: 1, glow: 1, brightness: 1,
  panel: true, scan: true,
};

const I = {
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
  back: '<svg viewBox="0 0 24 24"><path d="m15 6-6 6 6 6"/></svg>',
};

const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : document.createTextNode(c));
  return el;
};
const fmtDate = (t) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

export class BrainUI {
  // host: { open(note, newLeaf), save(settings), saveImage(dataUrl),
  //         render(note, el) -> cleanup fn, resolve(linktext, fromPath) -> path, focus(on?) -> bool }
  constructor(container, settings, host) {
    this.s = Object.assign({}, DEFAULTS, settings || {});
    this.host = host;
    this.root = h('div', { class: 'bv-root' });
    container.appendChild(this.root);
    this.engine = new BrainEngine(this.root, this.s, {
      onHover: (i, x, y) => this.tooltip(i, x, y),
      onOpen: (i, e) => (e?.metaKey || e?.ctrlKey ? this.host.open?.(this.d.notes[i], true) : this.read(i)),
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
    this.keys = (e) => this.onKey(e);
    this.root.tabIndex = 0;
    this.root.addEventListener('keydown', this.keys);
  }

  setData(d) {
    this.d = d;
    this.engine.setData(d);
    this.renderLeft();
    this.title.textContent = d.title;
    this.subtitle.textContent = `${d.stats.notes} notes · ${d.stats.links} links`;
    this.time.slider.min = d.oldest;
    this.time.slider.max = d.newest;
    this.time.slider.value = d.newest;
    this.updateTimeLabel(d.newest);
  }

  save() {
    this.host.save?.(this.s);
  }

  // ---- chrome -------------------------------------------------------------
  buildChrome() {
    const s = this.s;
    this.title = h('div', { class: 'bv-title' }, 'Brain View');
    this.subtitle = h('div', { class: 'bv-sub' }, '');
    this.search = h('input', { class: 'bv-search', placeholder: 'Search your brain…  ( / )', spellcheck: 'false' });
    this.search.addEventListener('input', () => this.onSearch());
    this.search.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && this.hits?.length && this.hits[0] >= 0) {
        if (e.metaKey || e.ctrlKey) this.host.open?.(this.d.notes[this.hits[0]], true);
        else this.read(this.hits[0]);
      }
      if (e.key === 'Escape') {
        this.search.value = '';
        this.onSearch();
        this.search.blur();
      }
      e.stopPropagation();
    });
    const btn = (icon, label, on, cls = '') => h('button', { class: 'bv-btn ' + cls, onclick: on, title: label }, h('span', { class: 'bv-ico', html: I[icon] }), label ? h('span', {}, label) : null);
    this.viewBtn = btn('sliders', 'View', () => this.togglePanel(), 'bv-accent-btn');
    this.timeBtn = btn('clock', 'Time travel', () => this.toggleTime());
    const top = h('div', { class: 'bv-top' },
      h('div', { class: 'bv-brand' }, h('div', { class: 'bv-logo', html: I.brain }), h('div', {}, this.title, this.subtitle)),
      h('div', { class: 'bv-search-wrap' }, this.search, this.hitCount = h('span', { class: 'bv-hits' })),
      h('div', { class: 'bv-spacer' }),
      this.timeBtn,
      this.tipBtn(btn('camera', '', () => this.snap(), 'bv-icon-btn'), 'Save screenshot'),
      this.tipBtn(btn('reset', '', () => this.engine.resetCamera(), 'bv-icon-btn'), 'Reset view (or double-click empty space)'),
      this.viewBtn,
      this.focusBtn = btn('eye', '', () => this.toggleFocus(), 'bv-icon-btn bv-focus-btn'),
    );
    this.focusBtn.title = 'Focus (F)';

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
    this.time = { slider, play, date, count };
    this.timebar = h('div', { class: 'bv-timebar' }, play, slider, h('div', { class: 'bv-tinfo' }, date, count), h('button', { class: 'bv-tclose', html: I.x, onclick: () => this.toggleTime(false) }));

    this.reader = h('div', { class: 'bv-reader' });
    this.root.append(top, this.left, this.right, this.reader, this.timebar, this.tip, this.toast);
    this.renderRight();
    this.root.classList.toggle('bv-panel-open', s.panel);
    this.updateInsets(true);
  }

  tipBtn(b, t) {
    b.title = t;
    return b;
  }

  togglePanel(v) {
    this.s.panel = v ?? !this.s.panel;
    this.root.classList.toggle('bv-panel-open', this.s.panel);
    this.updateInsets();
    this.save();
  }

  // Tell the engine how much of each side is covered so the form re-centers.
  updateInsets(instant = false) {
    if (!this.reader || !this.root.clientWidth) return;
    const gap = 14;
    const l = this.left.offsetParent ? this.left.offsetWidth + gap : 0;
    let r = 0;
    if (this.reading >= 0) r = this.readerWidth() + gap;
    else if (this.s.panel) r = this.right.offsetWidth + gap;
    this.reader.style.width = `${this.readerWidth()}px`;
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
  read(i, mode) {
    const d = this.d, n = d.notes[i];
    if (!n) return;
    if (mode === 'link' && this.reading >= 0 && this.reading !== i) this.history.push(this.reading);
    else if (mode !== 'back') this.history = [];
    this.reading = i;
    this.engine.setPinned(i);
    this.engine.flash(i);
    this.engine.peek(i);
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
      ...[[st.notes, 'Notes'], [st.links, 'Links'], [st.avg.toFixed(1), 'Avg links']].map(([v, l]) => h('div', { class: 'bv-stat' }, h('b', {}, String(v)), h('span', {}, l)))));
    scan.append(h('div', { class: 'bv-h' }, 'Most connected'));
    const top = h('div', { class: 'bv-top5' });
    st.top.forEach((i, k) => {
      const n = d.notes[i];
      top.append(h('div', { class: 'bv-topn', onclick: (e) => (e.metaKey || e.ctrlKey ? this.host.open?.(n, true) : this.read(i)) }, h('i', {}, String(k + 1)), h('span', {}, n.name), h('em', {}, n.deg)));
    });
    scan.append(top);
    scan.append(h('div', { class: 'bv-h' }, 'Insights'));
    const ins = h('div', { class: 'bv-insights' });
    ins.append(h('p', {}, st.orphans ? `${st.orphans} note${st.orphans > 1 ? 's' : ''} with no links yet.` : 'Every note is connected. Nice.'));
    if (st.busiest) ins.append(h('p', {}, 'Busiest month: ', h('b', {}, st.busiest.label), ` · ${st.busiest.count} notes`));
    const up = st.thisMonth >= st.lastMonth;
    ins.append(h('p', {}, 'This month: ', h('b', {}, String(st.thisMonth)), ' new notes ', h('span', { class: up ? 'bv-up' : 'bv-down' }, `${up ? '▲' : '▼'} vs ${st.lastMonth} last month`)));
    scan.append(ins);
    L.append(scan);
    L.append(h('div', { class: 'bv-hint' }, h('b', {}, 'Click'), ' a dot to read it · ', h('b', {}, '⌘-click'), ' opens a tab · ', h('b', {}, 'Drag'), ' to turn · Scroll to zoom', h('br'), h('b', {}, 'Spine'), ' = your timeline (top = newest)'));
    if (this.area || this.query) L.append(h('button', { class: 'bv-wide', onclick: () => { this.search.value = ''; this.onSearch(); this.isolate(null); } }, 'Show everything'));
  }

  isolate(area, sub = null) {
    this.area = area;
    this.sub = sub;
    this.applyFilter();
    this.renderLeft();
  }

  applyFilter() {
    let set = null;
    if (this.area) {
      set = new Set();
      this.d.notes.forEach((n, i) => n.area === this.area && (!this.sub || n.folder === this.sub) && set.add(i));
    }
    if (this.hits) {
      const hs = new Set(this.hits);
      set = set ? new Set([...set].filter((i) => hs.has(i))) : hs;
    }
    this.engine.setFilter(set);
  }

  onSearch() {
    const q = this.search.value.trim().toLowerCase();
    this.query = q;
    if (!q) {
      this.hits = null;
      this.hitCount.textContent = '';
    } else {
      this.hits = [];
      this.d.notes.forEach((n, i) => (n.name.toLowerCase().includes(q) || n.path.toLowerCase().includes(q)) && this.hits.push(i));
      this.hits.sort((a, b) => this.d.notes[b].deg - this.d.notes[a].deg);
      this.hitCount.textContent = String(this.hits.length);
      if (!this.hits.length) this.hits = [-1];
    }
    this.applyFilter();
  }

  focusNote(i) {
    this.engine.focusNote(i);
    this.engine.flash(i);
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
      themes.append(h('button', { class: 'bv-theme' + (s.theme === id ? ' on' : ''), onclick: () => this.set('theme', id) },
        h('span', { class: 'bv-swatch', style: `background: radial-gradient(circle at 30% 35%, ${a} 0 22%, transparent 60%), radial-gradient(circle at 72% 40%, ${b} 0 20%, transparent 62%), radial-gradient(circle at 50% 78%, ${c} 0 22%, transparent 62%), #111; box-shadow: 0 0 14px ${a}55` }),
        h('span', {}, th.name)));
    }
    R.append(themes);

    R.append(h('div', { class: 'bv-h' }, 'Form'));
    const forms = h('div', { class: 'bv-grid4' });
    FORMS.forEach((f, k) => forms.append(h('button', { class: 'bv-form' + (s.form === f.id ? ' on' : ''), 'data-form': f.id, onclick: () => this.setForm(f.id) }, f.name, h('sup', {}, String(k + 1)))));
    R.append(forms);

    const altName = () => FORMS.find((f) => f.id === (s.form === 'brain' ? s.lastLayout : s.form)).name;
    this.mixSlider = this.slider('Brain', altName(), 0, 1, s.form === 'brain' ? s.mix : 1, (v) => {
      this.s.mix = v;
      this.engine.setMix(v);
    }, null, true);
    R.append(this.mixSlider.el);
    R.append(this.slider('Spread', null, 0, 1, s.spread, (v) => { this.s.spread = v; }, (v) => `${Math.round(v * 100)}%`, false, () => { this.engine.relayout(1.1); this.save(); }).el);

    R.append(h('div', { class: 'bv-h' }, 'Groups'));
    R.append(this.select('Clusters by', 'clusterBy', [['folder', 'Folder'], ['area', 'Area']]));
    R.append(this.select('Color by', 'colorBy', [['area', 'Area'], ['folder', 'Folder'], ['one', 'One color'], ['age', 'Age'], ['links', 'Links']]));
    const sw = h('div', { class: 'bv-swatches' });
    for (const c of USER_COLORS) {
      sw.append(h('button', {
        class: 'bv-dot' + (s.userColor === c ? ' on' : '') + (c === 'rainbow' ? ' rainbow' : ''),
        style: c === 'rainbow' ? '' : `background:${c}`, title: c === 'rainbow' ? 'Theme colors' : c,
        onclick: () => this.set('userColor', c),
      }));
    }
    R.append(h('div', { class: 'bv-kv' }, h('span', {}, 'Your color'), h('em', {}, s.userColor === 'rainbow' ? 'theme' : s.colorBy === 'one' ? s.userColor.toUpperCase() : 'body glow')), sw);

    R.append(h('div', { class: 'bv-h' }, 'Show'));
    for (const [k, l] of [['showBody', 'Body'], ['showNotes', 'Notes'], ['showLabels', 'Labels'], ['allLinks', 'All links']]) R.append(this.toggle(l, k));

    R.append(h('div', { class: 'bv-h' }, 'Motion'));
    R.append(this.toggle('Turning', 'turning'));
    R.append(this.slider('Speed', null, 0.1, 3, s.speed, (v) => (this.s.speed = v), (v) => `${Math.round(v * 100)}%`).el);

    R.append(h('div', { class: 'bv-h' }, 'Drawn'));
    R.append(this.slider('Point size', null, 0.3, 2.5, s.pointSize, (v) => (this.s.pointSize = v), (v) => `${Math.round(v * 100)}%`).el);
    R.append(this.slider('Glow', null, 0, 2.5, s.glow, (v) => (this.s.glow = v), (v) => `${Math.round(v * 100)}%`).el);
    R.append(this.slider('Brightness', null, 0.3, 2.5, s.brightness, (v) => (this.s.brightness = v), (v) => `${Math.round(v * 100)}%`).el);
    R.append(h('div', { class: 'bv-keys' }, 'Keys: 1–8 forms · / search · T time travel · V view · F focus · Esc close'));
  }

  slider(label, right, min, max, val, on, fmt, accent = false, onEnd) {
    const input = h('input', { type: 'range', class: 'bv-range' + (accent ? ' accent' : ''), min, max, step: (max - min) / 400, value: val });
    const out = h('em', {}, fmt ? fmt(val) : right || '');
    const paint = () => input.style.setProperty('--p', `${((input.value - min) / (max - min)) * 100}%`);
    paint();
    input.addEventListener('input', () => {
      paint();
      on(+input.value);
      if (fmt) out.textContent = fmt(+input.value);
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
    if (key === 'colorBy' || key === 'userColor') {
      if (key === 'userColor' && v !== 'rainbow' && this.s.colorBy === 'area' && this._oneHint !== false) this._oneHint = true;
      this.engine.recolor();
    }
    if (key === 'clusterBy') this.engine.relayout(1.6);
    this.save();
    this.renderRight();
    if (key === 'theme' || key === 'colorBy' || key === 'userColor') this.renderLeft();
  }

  setForm(id) {
    const s = this.s;
    if (id !== 'brain') s.lastLayout = id;
    s.form = id;
    s.mix = id === 'brain' ? 0 : 1;
    this.engine.morphTo(id);
    this.save();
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
      this.tip.append(
        h('div', { class: 'bv-tip-t' }, n.name),
        h('div', { class: 'bv-tip-m' }, h('i', { style: `background:${c};box-shadow:0 0 6px ${c}` }), n.area, h('span', {}, ` · ${n.folder}`)),
        h('div', { class: 'bv-tip-m' }, `${n.deg} link${n.deg === 1 ? '' : 's'} · ${fmtDate(n.time)}`),
        h('div', { class: 'bv-tip-h' }, 'Click to read · ⌘-click opens a tab'),
      );
      this.tip.classList.add('on');
    }
    const W = this.root.clientWidth;
    const left = x + 18 + 240 > W ? x - 18 - this.tip.offsetWidth : x + 18;
    this.tip.style.transform = `translate3d(${left}px,${y - 14}px,0)`;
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
    this.time.date.textContent = fmtDate(t);
    this.time.count.textContent = `${n} of ${this.d.notes.length} notes`;
    const sl = this.time.slider;
    sl.style.setProperty('--p', `${((t - sl.min) / (sl.max - sl.min || 1)) * 100}%`);
  }
  playTime() {
    if (this.timer) return this.stopTime();
    const d = this.d;
    const order = [...d.notes.keys()].sort((a, b) => d.notes[a].time - d.notes[b].time);
    let k = 0;
    const dur = Math.min(14, Math.max(6, order.length * 0.05));
    const t0 = performance.now();
    this.time.play.innerHTML = I.pause;
    this.setTime(d.oldest - 1);
    const step = () => {
      const p = Math.min(1, (performance.now() - t0) / (dur * 1000));
      const tgt = Math.floor(p * order.length);
      while (k < tgt) this.engine.flash(order[k++]);
      const t = tgt >= order.length ? d.newest : d.notes[order[Math.max(0, tgt - 1)]].time;
      this.time.slider.value = t;
      this.setTime(tgt === 0 ? d.oldest - 1 : t);
      if (p < 1) this.timer = requestAnimationFrame(step);
      else this.stopTime();
    };
    this.timer = requestAnimationFrame(step);
  }
  stopTime() {
    if (this.timer) cancelAnimationFrame(this.timer);
    this.timer = null;
    this.time.play.innerHTML = I.play;
  }

  // ---- misc ---------------------------------------------------------------
  snap() {
    const url = this.engine.screenshot();
    Promise.resolve(this.host.saveImage?.(url)).then((msg) => this.flashToast(msg || 'Screenshot saved'));
  }
  flashToast(t) {
    this.toast.textContent = t;
    this.toast.classList.add('on');
    clearTimeout(this._tt);
    this._tt = setTimeout(() => this.toast.classList.remove('on'), 2200);
  }

  onKey(e) {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === '/') {
      e.preventDefault();
      this.search.focus();
    } else if (/^[1-8]$/.test(e.key)) {
      this.setForm(FORMS[+e.key - 1].id);
    } else if (e.key === 't' || e.key === 'T') this.toggleTime();
    else if (e.key === 'v' || e.key === 'V') this.togglePanel();
    else if (e.key === 'f' || e.key === 'F') this.toggleFocus();
    else if (e.key === 'Escape') {
      if (this.reading >= 0) this.closeReader();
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
    this.cleanup?.();
    this.stopTime();
    this.engine.destroy();
    this.root.remove();
  }
}
void fmtMonth;
