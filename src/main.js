// Obsidian entry: a "Neuralux" tab that reads the vault and hands it to BrainUI.
import { Plugin, ItemView, PluginSettingTab, Setting, TFile, debounce, MarkdownRenderer, Component, Scope, getAllTags } from 'obsidian';
import { BrainUI, DEFAULTS } from './ui.js';
import { prepare } from './data.js';

const VIEW = 'neuralux';
const PLUGIN_DEFAULTS = { areaProp: 'area', exclude: 'Templates', view: {} };

function firstArea(v) {
  if (Array.isArray(v)) v = v[0];
  if (typeof v !== 'string') return null;
  const m = v.match(/\[\[([^\]|#]+)/);
  return (m ? m[1] : v).trim() || null;
}
const prettyFolder = (f) => f.replace(/^\d+\s+/, '');

export function vaultData(app, cfg) {
  const ex = cfg.exclude.split(',').map((s) => s.trim()).filter(Boolean);
  const files = app.vault.getMarkdownFiles().filter((f) => !ex.some((e) => f.path === e || f.path.startsWith(e + '/')));
  const fm = files.map((f) => app.metadataCache.getFileCache(f)?.frontmatter || {});
  const areaNames = new Set(fm.map((m) => firstArea(m[cfg.areaProp])).filter(Boolean));
  const idx = new Map(files.map((f, i) => [f.path, i]));
  const notes = files.map((f, i) => {
    const m = fm[i];
    let area = firstArea(m[cfg.areaProp]);
    if (!area && areaNames.has(f.basename)) area = f.basename;
    if (!area) area = areaNames.size ? 'Core' : prettyFolder(f.path.split('/')[0] || 'Core');
    const top = f.path.includes('/') ? prettyFolder(f.path.split('/')[0]) : 'Root';
    let time = f.stat.ctime;
    const c = m.created ? Date.parse(m.created) : NaN;
    if (!isNaN(c)) time = c + (f.stat.ctime % 86400000);
    const cache = app.metadataCache.getFileCache(f);
    const tags = cache ? [...new Set((getAllTags(cache) || []).map((t) => t.replace(/^#/, '')))] : [];
    return { name: f.basename, path: f.path, area, folder: top, time, mtime: f.stat.mtime, tags };
  });
  const links = [];
  for (const [src, dests] of Object.entries(app.metadataCache.resolvedLinks)) {
    const a = idx.get(src);
    if (a === undefined) continue;
    for (const d of Object.keys(dests)) {
      const b = idx.get(d);
      if (b !== undefined) links.push([a, b]);
    }
  }
  return { title: app.vault.getName(), notes, links };
}

class BrainLeaf extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    if (!this.scope) this.scope = new Scope(this.app.scope);
    // ⌘W closes the note reader first; with no reader open it closes the tab as usual.
    this.scope.register(['Mod'], 'w', () => (this.ui?.reading >= 0 ? (this.ui.closeReader(), false) : true));
    this.scope.register([], 'Escape', () => {
      if (this.ui?.reading >= 0) return this.ui.closeReader(), false;
      if (document.body.classList.contains('bv-focus')) return this.plugin.toggleFocus(false), this.ui?.setFocusState(false), false;
      return true;
    });
  }
  getViewType() { return VIEW; }
  getDisplayText() { return 'Neuralux'; }
  getIcon() { return 'brain-circuit'; }
  async onOpen() {
    const el = this.contentEl;
    el.empty();
    const p = this.plugin;
    this.ui = new BrainUI(el, p.cfg.view, {
      open: (n) => {
        const f = this.app.vault.getAbstractFileByPath(n.path);
        if (!(f instanceof TFile)) return;
        if (document.body.classList.contains('bv-focus')) {
          p.toggleFocus(false);
          this.ui?.setFocusState(false);
        }
        this.app.workspace.getLeaf('tab').openFile(f);
      },
      render: async (n, el) => {
        const f = this.app.vault.getAbstractFileByPath(n.path);
        if (!(f instanceof TFile)) return null;
        let md = await this.app.vault.cachedRead(f);
        const fp = this.app.metadataCache.getFileCache(f)?.frontmatterPosition;
        if (fp) md = md.slice(fp.end.offset).replace(/^\s+/, '');
        const comp = new Component();
        comp.load();
        await MarkdownRenderer.render(this.app, md || '*Empty note.*', el, f.path, comp);
        return () => comp.unload();
      },
      resolve: (link, from) => {
        const path = link.split('#')[0].split('|')[0];
        return this.app.metadataCache.getFirstLinkpathDest(path, from)?.path || null;
      },
      focus: (v) => p.toggleFocus(v),
      save: (s) => {
        p.cfg.view = { ...s };
        p.saveSettings();
      },
      saveImage: async (url) => {
        const bin = Uint8Array.from(atob(url.split(',')[1]), (c) => c.charCodeAt(0));
        const name = `Neuralux ${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.png`;
        const path = await this.app.fileManager.getAvailablePathForAttachment(name);
        await this.app.vault.createBinary(path, bin.buffer);
        return `Saved ${path}`;
      },
      // Videos and big images: saved next to your other attachments.
      saveFile: async (name, buf) => {
        const path = await this.app.fileManager.getAvailablePathForAttachment(name);
        await this.app.vault.createBinary(path, buf);
        return `Saved ${path}`;
      },
      // Assistant API key: Obsidian's per-device local storage, never data.json
      // (data.json lives in the vault and gets synced and committed).
      getSecret: (k) => (this.app.loadLocalStorage ? this.app.loadLocalStorage(k) : localStorage.getItem(k)),
      setSecret: (k, v) => (this.app.saveLocalStorage ? this.app.saveLocalStorage(k, v) : v ? localStorage.setItem(k, v) : localStorage.removeItem(k)),
      // Plain-text start of a note for the hover card.
      excerpt: async (n) => {
        const f = this.app.vault.getAbstractFileByPath(n.path);
        if (!(f instanceof TFile)) return '';
        let md = await this.app.vault.cachedRead(f);
        const fp = this.app.metadataCache.getFileCache(f)?.frontmatterPosition;
        if (fp) md = md.slice(fp.end.offset);
        return md;
      },
    });
    // Rebuild only when notes, links, areas or folders actually changed; plain text edits
    // used to replay the fly-in intro and interrupt whatever morph was running.
    let lastSig = null;
    const load = () => {
      const raw = vaultData(this.app, p.cfg);
      const sig = JSON.stringify([raw.notes.map((n) => [n.path, n.area, n.folder, n.tags]), raw.links]);
      if (sig === lastSig) {
        // Same graph: only edit times moved, so just refresh the activity glow.
        this.ui.updateTimes(raw.notes);
        return;
      }
      lastSig = sig;
      this.ui.setData(prepare(raw));
    };
    if (this.app.metadataCache.resolvedLinks && Object.keys(this.app.metadataCache.resolvedLinks).length) load();
    const refresh = debounce(() => this.ui && this.ui.d && load(), 4000, true);
    // Right after launch Obsidian is still finding links, so the first load can hold only
    // some of them. 'resolved' means it's done: catch up at once, later ones can wait.
    let caughtUp = false;
    this.registerEvent(this.app.metadataCache.on('resolved', () => {
      if (!this.ui) return;
      if (caughtUp) return refresh();
      caughtUp = true;
      load();
    }));
    this.registerEvent(this.app.vault.on('create', refresh));
    this.registerEvent(this.app.vault.on('delete', refresh));
    this.registerEvent(this.app.vault.on('rename', refresh));
    this.registerEvent(this.app.metadataCache.on('changed', refresh));
    // The note you're typing in lights up right away, without waiting for the refresh.
    this.registerEvent(this.app.vault.on('modify', (f) => this.ui?.touch(f.path)));
    this.registerEvent(this.app.workspace.on('active-leaf-change', () => this.ui?.setVisible(this.containerEl.isShown())));
  }
  async onClose() {
    if (document.body.classList.contains('bv-focus')) this.plugin.toggleFocus(false);
    this.ui?.destroy();
    this.ui = null;
  }
}

class BrainSettings extends PluginSettingTab {
  constructor(app, plugin) { super(app, plugin); this.plugin = plugin; }
  display() {
    const { containerEl: c } = this;
    c.empty();
    new Setting(c).setName('Area property').setDesc('Frontmatter key that names the area of life a note belongs to.')
      .addText((t) => t.setValue(this.plugin.cfg.areaProp).onChange(async (v) => { this.plugin.cfg.areaProp = v.trim() || 'area'; await this.plugin.saveSettings(); }));
    new Setting(c).setName('Excluded folders').setDesc('Comma-separated.')
      .addText((t) => t.setValue(this.plugin.cfg.exclude).onChange(async (v) => { this.plugin.cfg.exclude = v; await this.plugin.saveSettings(); }));
    const locked = !!(this.app.loadLocalStorage ? this.app.loadLocalStorage('neuralux-lock') : localStorage.getItem('neuralux-lock'));
    new Setting(c).setName('Lock').setDesc(locked ? 'Neuralux asks for a PIN, password or Touch ID when it opens. Forgot it? Turn it off here.' : 'Off. Turn it on from the ⚙ in the top-left corner of Neuralux.')
      .addButton((b) => b.setButtonText('Turn lock off').setDisabled(!locked).onClick(() => {
        if (this.app.saveLocalStorage) this.app.saveLocalStorage('neuralux-lock', null); else localStorage.removeItem('neuralux-lock');
        this.display();
      }));
    new Setting(c).setName('Reset view settings').addButton((b) => b.setButtonText('Reset').onClick(async () => { this.plugin.cfg.view = { ...DEFAULTS }; await this.plugin.saveSettings(); }));
  }
}

export default class NeuraluxPlugin extends Plugin {
  async onload() {
    this.cfg = Object.assign({}, PLUGIN_DEFAULTS, await this.loadData());
    this.registerView(VIEW, (leaf) => new BrainLeaf(leaf, this));
    this.addRibbonIcon('brain-circuit', 'Open Neuralux', () => this.open());
    this.addCommand({ id: 'open', name: 'Open Neuralux', callback: () => this.open() });
    this.addCommand({ id: 'focus', name: 'Toggle focus mode', callback: async () => {
      await this.open();
      const on = this.toggleFocus();
      this.app.workspace.getLeavesOfType(VIEW).forEach((l) => l.view.ui?.setFocusState(on));
    } });
    this.addSettingTab(new BrainSettings(this.app, this));
  }
  async open() {
    const ex = this.app.workspace.getLeavesOfType(VIEW)[0];
    if (ex) return this.app.workspace.revealLeaf(ex);
    const leaf = this.app.workspace.getLeaf('tab');
    await leaf.setViewState({ type: VIEW, active: true });
    this.app.workspace.revealLeaf(leaf);
  }
  async saveSettings() { await this.saveData(this.cfg); }
  // Same idea as Nebula's focus: hide Obsidian's chrome and fold both sidebars.
  toggleFocus(v) {
    const ws = this.app.workspace, body = document.body;
    const on = v ?? !body.classList.contains('bv-focus');
    if (on === body.classList.contains('bv-focus')) return on;
    body.classList.toggle('bv-focus', on);
    if (on) {
      this._ls = !ws.leftSplit.collapsed;
      this._rs = !ws.rightSplit.collapsed;
      ws.leftSplit.collapse();
      ws.rightSplit.collapse();
    } else {
      if (this._ls) ws.leftSplit.expand();
      if (this._rs) ws.rightSplit.expand();
    }
    return on;
  }
  onunload() { document.body.classList.remove('bv-focus'); }
}
