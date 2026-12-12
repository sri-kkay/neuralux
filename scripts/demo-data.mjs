// Writes dev/demo.json: a made-up vault for previews and screenshots,
// so nobody has to share their own notes. Open dev/index.html?data=demo.json
import fs from 'fs';

let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = (a) => a[Math.floor(rnd() * a.length)];

const AREAS = {
  Work: { folder: 'Projects', w: 0.26, tags: ['work', 'meeting', 'roadmap'], words: ['Launch Plan', 'Quarterly Goals', 'Client Notes', 'Design Review', 'Hiring', 'Pricing', 'Retro', 'Sprint', 'Onboarding', 'Metrics', 'Roadmap', 'Postmortem'] },
  Learning: { folder: 'Resources', w: 0.24, tags: ['book', 'course', 'idea'], words: ['Spaced Repetition', 'Systems Thinking', 'Linear Algebra', 'Stoicism', 'Writing Well', 'Memory Palace', 'First Principles', 'Game Theory', 'Habits', 'Deep Work', 'Mental Models', 'Note Taking'] },
  Creative: { folder: 'Projects', w: 0.16, tags: ['music', 'writing', 'photo'], words: ['Song Sketch', 'Short Story', 'Photo Walk', 'Chord Ideas', 'Poem Draft', 'Film Notes', 'Synth Patch', 'Color Study', 'Mixing Tips', 'Moodboard'] },
  Health: { folder: 'Areas', w: 0.12, tags: ['fitness', 'sleep', 'food'], words: ['Running Log', 'Sleep Tracking', 'Meal Prep', 'Strength Program', 'Stretch Routine', 'Recipes', 'Hiking', 'Meditation'] },
  Travel: { folder: 'Areas', w: 0.1, tags: ['travel', 'city'], words: ['Lisbon', 'Kyoto', 'Packing List', 'Road Trip', 'Iceland', 'Mexico City', 'Train Routes', 'Seoul'] },
  Home: { folder: 'Areas', w: 0.07, tags: ['home', 'money'], words: ['Budget', 'Garden', 'Reading List', 'Gift Ideas', 'Apartment', 'Subscriptions'] },
};
const names = Object.keys(AREAS);
const N = 220, now = Date.UTC(2026, 11, 10), span = 420 * 864e5;
const notes = [], seen = new Set();

for (const a of names) notes.push({ name: a, path: `Areas/${a}.md`, area: a, folder: 'Areas', time: now - span, tags: ['area'] });
notes.push({ name: 'Home', path: 'Home.md', area: 'Core', folder: 'Root', time: now - span, tags: [] });

while (notes.length < N) {
  let r = rnd(), area = names[0];
  for (const a of names) { if ((r -= AREAS[a].w) < 0) { area = a; break; } }
  const A = AREAS[area];
  let name = pick(A.words);
  if (seen.has(name)) name += ' ' + pick(['Notes', 'Ideas', 'v2', 'Log', 'Draft', 'Review', 'Q' + (1 + Math.floor(rnd() * 4))]);
  if (seen.has(name)) continue;
  seen.add(name);
  const t = now - span * Math.pow(rnd(), 1.8); // more notes lately, like a real vault
  notes.push({ name, path: `${A.folder}/${name}.md`, area, folder: A.folder, time: t, tags: [pick(A.tags), ...(rnd() < 0.3 ? [pick(A.tags)] : [])].filter((x, i, s) => s.indexOf(x) === i) });
}
for (const n of notes) {
  n.mtime = Math.min(now, n.time + rnd() * (now - n.time) * (rnd() < 0.15 ? 1 : 0.3));
  n.excerpt = `# ${n.name}\n\n- A note about ${n.name.toLowerCase()} in ${n.area}.\n- Demo data: replace it with your own vault.`;
}

const links = [], key = new Set();
const link = (a, b) => { if (a === b) return; const k = a < b ? a + ',' + b : b + ',' + a; if (!key.has(k)) { key.add(k); links.push([a, b]); } };
const idx = (name) => notes.findIndex((n) => n.name === name);
const home = idx('Home');
names.forEach((a) => link(home, idx(a)));
notes.forEach((n, i) => {
  if (i <= names.length) return;
  link(i, idx(n.area));
  const same = notes.map((m, j) => (m.area === n.area && j !== i ? j : -1)).filter((j) => j > names.length);
  const k = 1 + Math.floor(rnd() * 3);
  for (let c = 0; c < k; c++) link(i, same[Math.floor(Math.pow(rnd(), 2) * same.length)]); // a few become hubs
  if (rnd() < 0.25) link(i, Math.floor(rnd() * notes.length));
});

fs.writeFileSync('dev/demo.json', JSON.stringify({ title: 'DEMO VAULT', notes, links }));
console.log('dev/demo.json:', notes.length, 'notes,', links.length, 'links');
