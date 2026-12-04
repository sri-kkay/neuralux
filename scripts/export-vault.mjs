// Dev only: read a vault folder from disk into dev/data.json (mimics the plugin's reader).
import fs from 'fs';
import path from 'path';
const root = process.argv[2] || path.join(process.env.HOME, 'Documents/SECOND BRAIN');
const files = [];
const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.name.startsWith('.')) continue; const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name.endsWith('.md')) files.push(p); } };
walk(root);
const rel = files.map((f) => path.relative(root, f)).filter((p) => !p.startsWith('Templates/'));
const byName = new Map(rel.map((p, i) => [path.basename(p, '.md').toLowerCase(), i]));
const firstArea = (v) => { const m = v && v.match(/\[\[([^\]|#]+)/); return m ? m[1].trim() : null; };
const raw = rel.map((p) => fs.readFileSync(path.join(root, p), 'utf8'));
const fmOf = (t) => (t.match(/^---\n([\s\S]*?)\n---/) || [])[1] || '';
const areaNames = new Set(raw.map((t) => firstArea((fmOf(t).match(/^area:(.*)$/m) || [])[1])).filter(Boolean));
const pretty = (f) => f.replace(/^\d+\s+/, '');
const notes = rel.map((p, i) => {
  const fm = fmOf(raw[i]);
  const base = path.basename(p, '.md');
  let area = firstArea((fm.match(/^area:(.*)$/m) || [])[1]);
  if (!area && areaNames.has(base)) area = base;
  const st = fs.statSync(path.join(root, p));
  const c = Date.parse((fm.match(/^created:\s*(.+)$/m) || [])[1]);
  return { name: base, path: p, area: area || 'Core', folder: p.includes('/') ? pretty(p.split('/')[0]) : 'Root', time: isNaN(c) ? st.birthtimeMs : c + (st.birthtimeMs % 86400000) };
});
const links = [];
raw.forEach((t, i) => { for (const m of t.matchAll(/\[\[([^\]|#]+)/g)) { const j = byName.get(path.basename(m[1].trim()).toLowerCase()); if (j !== undefined) links.push([i, j]); } });
fs.writeFileSync(new URL('../dev/data.json', import.meta.url), JSON.stringify({ title: path.basename(root), notes, links }));
console.log(notes.length, 'notes', links.length, 'links');
