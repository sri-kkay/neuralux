// Turns raw notes + links into everything the views need: degree, areas,
// time rank, months and the left-panel stats.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function prepare(raw) {
  const notes = raw.notes.map((n) => ({ ...n, deg: 0 }));
  const N = notes.length;
  const seen = new Set();
  const links = [];
  for (const [a, b] of raw.links) {
    if (a === b || a < 0 || b < 0 || a >= N || b >= N) continue;
    const k = a < b ? `${a}-${b}` : `${b}-${a}`;
    if (seen.has(k)) continue;
    seen.add(k);
    links.push([a, b]);
    notes[a].deg++;
    notes[b].deg++;
  }
  const neighbors = notes.map(() => []);
  for (const [a, b] of links) {
    neighbors[a].push(b);
    neighbors[b].push(a);
  }

  // areas: biggest first, "Core" last
  const ac = new Map();
  for (const n of notes) ac.set(n.area, (ac.get(n.area) || 0) + 1);
  const areas = [...ac.keys()].sort((a, b) => (a === 'Core') - (b === 'Core') || ac.get(b) - ac.get(a) || a.localeCompare(b));
  notes.forEach((n) => (n.areaIdx = areas.indexOf(n.area)));

  const folders = [...new Set(notes.map((n) => n.folder))].sort();
  notes.forEach((n) => (n.folderIdx = folders.indexOf(n.folder)));

  // time rank: evenly spread by order, so a burst of same-day notes still fans out
  const order = [...notes.keys()].sort((a, b) => notes[a].time - notes[b].time || a - b);
  const timeRank = new Float32Array(N);
  order.forEach((i, k) => (timeRank[i] = N > 1 ? k / (N - 1) : 0.5));
  const oldest = N ? notes[order[0]].time : 0;
  const newest = N ? notes[order[N - 1]].time : 0;

  const monthStarts = [];
  let last = -1;
  order.forEach((i) => {
    const d = new Date(notes[i].time);
    const key = d.getFullYear() * 12 + d.getMonth();
    if (key !== last) {
      monthStarts.push({ t: new Date(d.getFullYear(), d.getMonth(), 1).getTime(), rank: timeRank[i] });
      last = key;
    }
  });

  // stats
  const monthCount = new Map();
  for (const n of notes) {
    const d = new Date(n.time);
    const k = d.getFullYear() * 12 + d.getMonth();
    monthCount.set(k, (monthCount.get(k) || 0) + 1);
  }
  let busiest = null;
  for (const [k, c] of monthCount) if (!busiest || c > busiest.c) busiest = { k, c };
  const now = new Date();
  const thisK = now.getFullYear() * 12 + now.getMonth();
  const fmtK = (k) => `${MONTHS[k % 12]} ${Math.floor(k / 12)}`;
  const orphans = notes.filter((n) => n.deg === 0).length;
  const top = [...notes.keys()].sort((a, b) => notes[b].deg - notes[a].deg).slice(0, 5);

  const areaInfo = areas.map((name) => {
    const ids = [];
    notes.forEach((n, i) => n.area === name && ids.push(i));
    const sub = new Map();
    for (const i of ids) sub.set(notes[i].folder, (sub.get(notes[i].folder) || 0) + 1);
    return { name, count: ids.length, ids, sub: [...sub.entries()].sort((a, b) => b[1] - a[1]) };
  });

  return {
    title: raw.title || 'Brain View',
    notes,
    links,
    neighbors,
    areas,
    areaInfo,
    folders,
    timeRank,
    oldest,
    newest,
    monthStarts,
    stats: {
      notes: N,
      links: links.length,
      avg: N ? (2 * links.length) / N : 0,
      orphans,
      busiest: busiest ? { label: fmtK(busiest.k), count: busiest.c } : null,
      thisMonth: monthCount.get(thisK) || 0,
      lastMonth: monthCount.get(thisK - 1) || 0,
      top,
    },
  };
}
