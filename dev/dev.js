import { BrainUI } from '../src/ui.js';
import { prepare } from '../src/data.js';
const key = 'bv-dev-settings';
const ui = new BrainUI(document.getElementById('app'), JSON.parse(localStorage.getItem(key) || '{}'), {
  open: (n) => console.log('open', n.path),
  render: (n, el) => { el.innerHTML = `<p>${n.path}</p><h2>Preview</h2><p>In Obsidian this panel renders the full note. Links like <a class="internal-link" data-href="Home">Home</a> open here.</p>`; return () => {}; },
  resolve: (link) => ui.d.notes.find((q) => q.name === link)?.path || null,
  save: (s) => localStorage.setItem(key, JSON.stringify(s)),
  saveImage: (url) => { const a = document.createElement('a'); a.href = url; a.download = 'brain.png'; a.click(); return 'Downloaded'; },
});
const src = new URLSearchParams(location.search).get('data') || 'data.json';
(window.__BV_DATA ? Promise.resolve(window.__BV_DATA) : fetch(src).then((r) => r.json())).then((raw) => ui.setData(prepare(raw)));
window.ui = ui;
