// Every form returns a target position for every particle, plus label anchors
// and a preferred camera. The engine morphs between any two of these.
import { rng, gauss, randDir, sampleBrain, BRAIN_C, SPINE_TOP, SPINE_BOT, spineZ } from './shapes.js';
import { makeShape } from './custom.js';

export const FORMS = [
  { id: 'brain', name: 'Brain' },
  { id: 'clusters', name: 'Clusters' },
  { id: 'timeline', name: 'Timeline' },
  { id: 'blocks', name: 'Blocks' },
  { id: 'orbs', name: 'Orbs' },
  { id: 'year', name: 'Year' },
  { id: 'radial', name: 'Radial' },
  { id: 'galaxy', name: 'Galaxy' },
  { id: 'sphere', name: 'Sphere' },
  { id: 'donut', name: 'Donut' },
  { id: 'helix', name: 'DNA' },
  { id: 'text', name: 'Text' },
];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const fmtMonth = (t) => {
  const d = new Date(t);
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};

const set3 = (a, i, x, y, z) => {
  a[i * 3] = x;
  a[i * 3 + 1] = y;
  a[i * 3 + 2] = z;
};
const puffR = (deg) => Math.min(0.42, 0.14 + 0.04 * Math.sqrt(deg));

// ---- shared pieces -------------------------------------------------------

function writeBody(ctx, pos, dissolve) {
  const { bodyStart, bodyPos, P } = ctx;
  const r = rng(99);
  for (let k = bodyStart; k < P; k++) {
    const j = (k - bodyStart) * 3;
    let x = bodyPos[j], y = bodyPos[j + 1], z = bodyPos[j + 2];
    if (dissolve) {
      const dx = x, dy = y - 0.3, dz = z;
      const d = Math.hypot(dx, dy, dz) + 1e-6;
      const s = 0.9 + r() * 1.6;
      x += (dx / d) * s + gauss(r) * 0.25;
      y += (dy / d) * s * 0.6 - 0.4 + gauss(r) * 0.25;
      z += (dz / d) * s + gauss(r) * 0.25;
    }
    set3(pos, k, x, y, z);
  }
}

// Orbs at note centers, beads tucked in, dust as a glowing puff.
function writePuffs(ctx, pos, notePos, radius = puffR, flatZ = 1) {
  const { N, notes, dustOf } = ctx;
  const r = rng(1234);
  for (let i = 0; i < N; i++) {
    const cx = notePos[i * 3], cy = notePos[i * 3 + 1], cz = notePos[i * 3 + 2];
    set3(pos, i, cx, cy, cz);
    set3(pos, N + i, cx + gauss(r) * 0.03, cy + gauss(r) * 0.03, cz + gauss(r) * 0.03);
    const rad = radius(notes[i].deg) * 0.62;
    const [s, n] = dustOf[i];
    for (let k = 0; k < n; k++) {
      const d = randDir(r);
      const rr = rad * Math.abs(gauss(r)) * 0.85; // soft ball, bright core
      set3(pos, s + k, cx + d[0] * rr, cy + d[1] * rr, cz + d[2] * rr * flatZ);
    }
  }
  writeBody(ctx, pos, true);
}

function bounds(notePos, N) {
  let R = 0;
  for (let i = 0; i < N; i++) R = Math.max(R, Math.hypot(notePos[i * 3], notePos[i * 3 + 1], notePos[i * 3 + 2]));
  return R;
}

function center(notePos, N) {
  let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (let i = 0; i < N; i++) for (let a = 0; a < 3; a++) {
    mn[a] = Math.min(mn[a], notePos[i * 3 + a]);
    mx[a] = Math.max(mx[a], notePos[i * 3 + a]);
  }
  const c = mn.map((v, a) => (v + mx[a]) / 2);
  for (let i = 0; i < N; i++) for (let a = 0; a < 3; a++) notePos[i * 3 + a] -= c[a];
  return c;
}

// Relax group centres so their spheres don't overlap; linked groups drift together.
function placeGroups(groups, radii, linkW, spread, seed) {
  const G = groups.length;
  const r = rng(seed);
  const R0 = 1.0 + 0.8 * Math.sqrt(G);
  const p = groups.map((_, i) => {
    const y = 1 - ((i + 0.5) / G) * 2;
    const rr = Math.sqrt(1 - y * y);
    const t = i * 2.399963;
    return [Math.cos(t) * rr * R0, y * R0 * 0.75, Math.sin(t) * rr * R0 * 0.6];
  });
  if (G === 1) p[0] = [0, 0, 0];
  for (let it = 0; it < 220; it++) {
    for (let i = 0; i < G; i++) {
      for (let j = i + 1; j < G; j++) {
        const d = [p[j][0] - p[i][0], p[j][1] - p[i][1], p[j][2] - p[i][2]];
        const dist = Math.hypot(...d) + 1e-6;
        const min = (radii[i] + radii[j]) * 1.3 + 0.4;
        if (dist < min) {
          const f = ((min - dist) / dist) * 0.5;
          for (let a = 0; a < 3; a++) {
            p[i][a] -= d[a] * f;
            p[j][a] += d[a] * f;
          }
        } else if (linkW[i][j] > 0) {
          const f = Math.min(0.02, 0.0015 * linkW[i][j]) * ((dist - min) / dist);
          for (let a = 0; a < 3; a++) {
            p[i][a] += d[a] * f;
            p[j][a] -= d[a] * f;
          }
        }
      }
      for (let a = 0; a < 3; a++) p[i][a] *= 0.996;
    }
  }
  void r;
  const s = 1 + spread * 1.6;
  return p.map((q) => q.map((v) => v * s));
}

function groupLinkMatrix(ctx, groups) {
  const G = groups.length;
  const gi = new Int32Array(ctx.N);
  groups.forEach((g, k) => g.notes.forEach((i) => (gi[i] = k)));
  const W = Array.from({ length: G }, () => new Float32Array(G));
  for (const [a, b] of ctx.links) {
    if (gi[a] !== gi[b]) {
      W[gi[a]][gi[b]]++;
      W[gi[b]][gi[a]]++;
    }
  }
  return W;
}

// ---- forms ---------------------------------------------------------------

// Split a shape into one region per area (sized by how much each area holds),
// then hand each note and its dust points from its area's region.
function fillRegions(ctx, sample, r) {
  const { N, notes, dustOf, areas } = ctx;
  const A = areas.length;
  const areaOf = notes.map((n) => n.areaIdx);
  const need = new Float64Array(A);
  for (let i = 0; i < N; i++) need[areaOf[i]] += dustOf[i][1] + 1;
  const total = need.reduce((a, b) => a + b, 0);
  const M = Math.ceil(total * 1.1) + A * 30;
  const cand = new Float32Array(M * 3);
  for (let m = 0; m < M; m++) {
    const q = sample(r);
    cand[m * 3] = q[0];
    cand[m * 3 + 1] = q[1];
    cand[m * 3 + 2] = q[2];
  }
  // area centres: farthest-point sampling on the surface, starting front-top
  const centres = [];
  let best = 0, bv = -1e9;
  for (let m = 0; m < Math.min(M, 6000); m++) {
    const v = cand[m * 3 + 1] + cand[m * 3 + 2] * 1.2;
    if (v > bv) { bv = v; best = m; }
  }
  centres.push(best);
  const dmin = new Float32Array(Math.min(M, 6000)).fill(1e9);
  while (centres.length < A) {
    const c = centres[centres.length - 1];
    let far = 0, fv = -1;
    for (let m = 0; m < dmin.length; m++) {
      const d = (cand[m * 3] - cand[c * 3]) ** 2 + (cand[m * 3 + 1] - cand[c * 3 + 1]) ** 2 + (cand[m * 3 + 2] - cand[c * 3 + 2]) ** 2;
      if (d < dmin[m]) dmin[m] = d;
      if (dmin[m] > fv) { fv = dmin[m]; far = m; }
    }
    centres.push(far);
  }
  // biggest area gets the first (front-top) centre
  const order = [...areas.keys()].sort((a, b) => need[b] - need[a]);
  const cx = new Float32Array(A * 3);
  order.forEach((a, k) => {
    const c = centres[k];
    cx[a * 3] = cand[c * 3];
    cx[a * 3 + 1] = cand[c * 3 + 1];
    cx[a * 3 + 2] = cand[c * 3 + 2];
  });
  // power diagram: adjust weights until each area owns its share of the shape
  const w = new Float32Array(A);
  const fitN = Math.min(M, 16000);
  const target = [...need].map((v) => (v / total) * fitN);
  const nearest = (m) => {
    let ba = 0, bd = 1e9;
    for (let a = 0; a < A; a++) {
      const d = (cand[m * 3] - cx[a * 3]) ** 2 + (cand[m * 3 + 1] - cx[a * 3 + 1]) ** 2 + (cand[m * 3 + 2] - cx[a * 3 + 2]) ** 2 - w[a];
      if (d < bd) { bd = d; ba = a; }
    }
    return ba;
  };
  for (let it = 0; it < 40; it++) {
    const cnt = new Float32Array(A);
    for (let m = 0; m < fitN; m++) cnt[nearest(m)]++;
    for (let a = 0; a < A; a++) w[a] += 0.25 * (target[a] - cnt[a]) / Math.max(target[a], 1);
  }
  const lists = Array.from({ length: A }, () => []);
  for (let m = 0; m < M; m++) lists[nearest(m)].push(m);
  const cursor = new Int32Array(A);
  const take = (a) => {
    const L = lists[a];
    if (!L.length) return sample(r);
    const m = L[cursor[a]++ % L.length];
    const j = cursor[a] > L.length ? 0.03 : 0;
    return [cand[m * 3] + gauss(r) * j, cand[m * 3 + 1] + gauss(r) * j, cand[m * 3 + 2] + gauss(r) * j];
  };
  return { cand, lists, take, areaOf };
}

// One label per area, on the outermost point of its region as seen from `C`.
function regionAnchors(ctx, { cand, lists }, C) {
  const anchors = [];
  ctx.areas.forEach((name, a) => {
    const L = lists[a];
    if (!L.length) return;
    let c = [0, 0, 0];
    const S = Math.min(L.length, 600);
    for (let q = 0; q < S; q++) for (let d = 0; d < 3; d++) c[d] += cand[L[q] * 3 + d] / S;
    const dir = c.map((v, d) => v - C[d]);
    const dl = Math.hypot(...dir) || 1;
    let bm = L[0], bd = -1e9;
    for (let q = 0; q < S; q++) {
      const m = L[q];
      const v = ((cand[m * 3] - C[0]) * dir[0] + (cand[m * 3 + 1] - C[1]) * dir[1] + (cand[m * 3 + 2] - C[2]) * dir[2]) / dl;
      if (v > bd) { bd = v; bm = m; }
    }
    anchors.push({ text: name, group: name, area: true, pos: [cand[bm * 3], cand[bm * 3 + 1], cand[bm * 3 + 2]], leader: true });
  });
  return anchors;
}

function brain(ctx) {
  const { N, P, dustOf, timeRank } = ctx;
  const pos = new Float32Array(P * 3);
  const r = rng(11);
  const reg = fillRegions(ctx, sampleBrain, r);
  const { take, areaOf } = reg;
  const H = SPINE_TOP - SPINE_BOT - 0.5;
  for (let i = 0; i < N; i++) {
    const a = areaOf[i];
    const o = take(a);
    const k = 0.86 + 0.08 * r();
    set3(pos, i, BRAIN_C[0] + (o[0] - BRAIN_C[0]) * k, BRAIN_C[1] + (o[1] - BRAIN_C[1]) * k, BRAIN_C[2] + (o[2] - BRAIN_C[2]) * k);
    const y = SPINE_BOT + 0.25 + timeRank[i] * H;
    const ang = r() * 6.283, rad = 0.04 + r() * 0.07;
    set3(pos, N + i, Math.cos(ang) * rad, y, spineZ(y) + Math.sin(ang) * rad);
    const [s, n] = dustOf[i];
    for (let q = 0; q < n; q++) {
      const p = take(a);
      set3(pos, s + q, p[0], p[1], p[2]);
    }
  }
  writeBody(ctx, pos, false);

  const anchors = regionAnchors(ctx, reg, BRAIN_C);
  if (ctx.newest) {
    anchors.push({ text: `${fmtMonth(ctx.newest)} · newest`, tick: true, side: -1, pos: [0, SPINE_TOP - 0.35, spineZ(SPINE_TOP - 0.35)] });
    anchors.push({ text: `${fmtMonth(ctx.oldest)} · oldest`, tick: true, side: 1, pos: [0, SPINE_BOT + 0.3, spineZ(SPINE_BOT + 0.3)] });
  }
  return { pos, anchors, camera: { target: [0, 0.45, 0], dist: 14.2, polar: 1.5 }, linkAlpha: 0.05, labelCenter: BRAIN_C };
}

// A shape (sphere, donut, DNA, your own words), split into areas like the brain.
function shape(ctx, sh) {
  const { N, P, dustOf } = ctx;
  const pos = new Float32Array(P * 3);
  const r = rng(13);
  const reg = fillRegions(ctx, sh.sample, r);
  const { take, areaOf } = reg;
  for (let i = 0; i < N; i++) {
    const a = areaOf[i];
    const o = take(a);
    set3(pos, i, o[0], o[1], o[2]);
    set3(pos, N + i, o[0] + gauss(r) * 0.03, o[1] + gauss(r) * 0.03, o[2] + gauss(r) * 0.03);
    const [s, n] = dustOf[i];
    for (let q = 0; q < n; q++) {
      const p = take(a);
      set3(pos, s + q, p[0], p[1], p[2]);
    }
  }
  writeBody(ctx, pos, true);
  const C = [0, 0, 0];
  const anchors = regionAnchors(ctx, reg, C);
  const camera = sh.flat ? { target: [0, 0, 0], dist: 11.5, polar: 1.5, azimuth: 0 } : { target: [0, 0, 0], dist: 12, polar: 1.4 };
  return { pos, anchors, camera, linkAlpha: 0.06, labelCenter: C, faceCamera: !!sh.flat };
}

function clusters(ctx) {
  const { N, notes, groups, spread } = ctx;
  const radii = groups.map((g) => 0.2 + 0.2 * Math.cbrt(g.notes.length));
  const cents = placeGroups(groups, radii, groupLinkMatrix(ctx, groups), spread, 5);
  const np = new Float32Array(N * 3);
  const r = rng(21);
  groups.forEach((g, k) => {
    const sorted = [...g.notes].sort((a, b) => notes[b].deg - notes[a].deg);
    sorted.forEach((i, q) => {
      const d = randDir(r);
      const rr = radii[k] * Math.cbrt((q + 0.5) / sorted.length) * (1 + spread * 0.8);
      set3(np, i, cents[k][0] + d[0] * rr, cents[k][1] + d[1] * rr, cents[k][2] + d[2] * rr);
    });
  });
  const pos = new Float32Array(ctx.P * 3);
  writePuffs(ctx, pos, np);
  const anchors = groups.map((g, k) => ({ text: g.key, group: g.key, pos: [cents[k][0], cents[k][1] + radii[k] * (1 + spread * 0.8) + 0.15, cents[k][2]] }));
  const R = bounds(np, N);
  return { pos, anchors, camera: { target: [0, 0, 0], dist: Math.max(8, R * 3.1 + 2), polar: 1.4 }, linkAlpha: 0.12 };
}

function timeline(ctx) {
  const { N, notes, groups, spread, timeRank } = ctx;
  const G = groups.length;
  const lane = Math.min(0.85, 6 / Math.max(G, 1)) * (1 + spread * 0.6);
  const Wd = 5.2 * (1 + spread * 0.8);
  const np = new Float32Array(N * 3);
  const r = rng(31);
  groups.forEach((g, k) => {
    for (const i of g.notes) {
      set3(np, i, -Wd + 2 * Wd * timeRank[i] + gauss(r) * 0.03, ((G - 1) / 2 - k) * lane + gauss(r) * lane * 0.12, gauss(r) * 0.18);
    }
  });
  const pos = new Float32Array(ctx.P * 3);
  writePuffs(ctx, pos, np, (d) => Math.min(0.26, 0.09 + 0.025 * Math.sqrt(d)));
  const anchors = groups.map((g, k) => ({ text: g.key, group: g.key, align: 'left', pos: [-Wd - 0.35, ((G - 1) / 2 - k) * lane, 0] }));
  const yb = -((G - 1) / 2) * lane - lane * 0.9;
  let lastRank = -1;
  for (const m of ctx.monthStarts) {
    if (m.rank - lastRank < 0.1) continue;
    lastRank = m.rank;
    anchors.push({ text: fmtMonth(m.t), tick: true, pos: [-Wd + 2 * Wd * m.rank, yb, 0] });
  }
  return { pos, anchors, camera: { target: [-0.9, 0, 0], dist: Wd * 2.75 + 1.5, polar: 1.52, azimuth: 0 }, linkAlpha: 0.1, faceCamera: true };
}

function blocks(ctx) {
  const { N, notes, groups, spread, dustOf } = ctx;
  const r = rng(41);
  const cards = groups.map((g) => {
    const s = 0.5 + 0.3 * Math.sqrt(g.notes.length);
    return { w: s * 1.25, h: s * 0.95, g };
  });
  const area = cards.reduce((a, c) => a + c.w * c.h, 0);
  const rowMax = Math.max(4, Math.sqrt(area) * 1.55);
  const gap = 0.32 + spread * 1.2;
  let x = 0, y = 0, rowH = 0;
  const rows = [[]];
  for (const c of cards) {
    if (x > 0 && x + c.w > rowMax) {
      y -= rowH + gap;
      x = 0;
      rowH = 0;
      rows.push([]);
    }
    c.x = x + c.w / 2;
    c.y = y - c.h / 2;
    x += c.w + gap;
    rowH = Math.max(rowH, c.h);
    rows[rows.length - 1].push(c);
  }
  // centre each row, then the whole stack
  for (const row of rows) {
    const rw = row.reduce((a, c) => a + c.w, 0) + gap * (row.length - 1);
    const off = row[0].x - row[0].w / 2 + rw / 2;
    for (const c of row) c.x -= off;
  }
  const totalH = -y + rowH;
  for (const c of cards) {
    c.y += totalH / 2;
    c.tilt = (r() - 0.5) * 0.55;
    c.z = (r() - 0.5) * 0.7;
  }
  const pos = new Float32Array(ctx.P * 3);
  const place = (c, lx, ly, lz) => {
    const cs = Math.cos(c.tilt), sn = Math.sin(c.tilt);
    return [c.x + lx * cs + lz * sn, c.y + ly, c.z - lx * sn + lz * cs];
  };
  for (const c of cards) {
    const ids = [...c.g.notes].sort((a, b) => notes[b].deg - notes[a].deg);
    const n = ids.length;
    const cols = Math.max(1, Math.ceil(Math.sqrt((n * c.w) / c.h)));
    const rowsN = Math.ceil(n / cols);
    const cw = c.w / cols, ch = c.h / rowsN;
    ids.forEach((i, q) => {
      const cx = -c.w / 2 + cw * ((q % cols) + 0.5);
      const cy = c.h / 2 - ch * (Math.floor(q / cols) + 0.5);
      const p = place(c, cx, cy, 0.03);
      set3(pos, i, ...p);
      set3(pos, N + i, ...place(c, cx + gauss(r) * 0.03, cy + gauss(r) * 0.03, 0.02));
      const [s, m] = dustOf[i];
      for (let k = 0; k < m; k++) {
        set3(pos, s + k, ...place(c, cx + (r() - 0.5) * cw, cy + (r() - 0.5) * ch, gauss(r) * 0.012));
      }
    });
  }
  writeBody(ctx, pos, true);
  const anchors = cards.map((c) => ({ text: c.g.key, group: c.g.key, align: 'start', pos: place(c, -c.w / 2 + 0.05, c.h / 2 + 0.16, 0) }));
  let R = 0;
  for (const c of cards) R = Math.max(R, Math.hypot(c.x, c.y) + Math.max(c.w, c.h) / 2);
  return { pos, anchors, camera: { target: [0, 0, 0], dist: R * 2.9 + 2, polar: 1.5, azimuth: 0.0 }, linkAlpha: 0.06, faceCamera: true };
}

function orbs(ctx) {
  const { N, groups, spread, dustOf } = ctx;
  const radii = groups.map((g) => 0.32 + 0.3 * Math.cbrt(g.notes.length));
  const cents = placeGroups(groups, radii, groupLinkMatrix(ctx, groups), spread, 9);
  const pos = new Float32Array(ctx.P * 3);
  const r = rng(51);
  const np = new Float32Array(N * 3);
  groups.forEach((g, k) => {
    const n = g.notes.length;
    const R = radii[k];
    const sig = Math.min(0.9, Math.max(0.1, 1.3 / Math.sqrt(n)));
    g.notes.forEach((i, q) => {
      const y = 1 - ((q + 0.5) / n) * 2;
      const rr = Math.sqrt(1 - y * y);
      const t = q * 2.399963;
      const d = n === 1 ? [0, 1, 0] : [Math.cos(t) * rr, y, Math.sin(t) * rr];
      set3(pos, i, cents[k][0] + d[0] * R, cents[k][1] + d[1] * R, cents[k][2] + d[2] * R);
      set3(np, i, cents[k][0] + d[0] * R, cents[k][1] + d[1] * R, cents[k][2] + d[2] * R);
      set3(pos, N + i, cents[k][0] + d[0] * R * 0.97, cents[k][1] + d[1] * R * 0.97, cents[k][2] + d[2] * R * 0.97);
      const [s, m] = dustOf[i];
      for (let c = 0; c < m; c++) {
        const v = [d[0] + gauss(r) * sig, d[1] + gauss(r) * sig, d[2] + gauss(r) * sig];
        const l = Math.hypot(...v) || 1;
        const rad = R * (1 + gauss(r) * 0.018);
        set3(pos, s + c, cents[k][0] + (v[0] / l) * rad, cents[k][1] + (v[1] / l) * rad, cents[k][2] + (v[2] / l) * rad);
      }
    });
  });
  writeBody(ctx, pos, true);
  const anchors = groups.map((g, k) => ({ text: g.key, group: g.key, pos: [cents[k][0], cents[k][1] + radii[k] + 0.2, cents[k][2]] }));
  return { pos, anchors, camera: { target: [0, 0, 0], dist: Math.max(7.5, bounds(np, N) * 2.95 + 2.4), polar: 1.4, azimuth: 0 }, linkAlpha: 0.1, faceCamera: true };
}

function year(ctx) {
  const { N, notes, spread } = ctx;
  const byMonth = new Map();
  notes.forEach((n, i) => {
    const d = new Date(n.time);
    const key = d.getFullYear() * 12 + d.getMonth();
    if (!byMonth.has(key)) byMonth.set(key, { key, t: new Date(d.getFullYear(), d.getMonth(), 1).getTime(), notes: [] });
    byMonth.get(key).notes.push(i);
  });
  const months = [...byMonth.values()].sort((a, b) => a.key - b.key);
  const M = months.length;
  const cols = Math.max(1, Math.ceil(Math.sqrt(M * 1.4)));
  const rowsN = Math.ceil(M / cols);
  const sp = 2.9 * (1 + spread);
  const r = rng(61);
  const np = new Float32Array(N * 3);
  const rad = months.map((m) => 0.35 + 0.3 * Math.cbrt(m.notes.length) * (1 + spread * 0.5));
  const maxR = Math.max(...rad);
  const cell = Math.max(sp, maxR * 2.4);
  months.forEach((m, k) => {
    const cx = (k % cols - (cols - 1) / 2) * cell;
    const cy = ((rowsN - 1) / 2 - Math.floor(k / cols)) * cell * 0.85;
    m.c = [cx, cy, 0];
    const sorted = [...m.notes].sort((a, b) => notes[b].deg - notes[a].deg);
    sorted.forEach((i, q) => {
      const d = randDir(r);
      const rr = rad[k] * Math.cbrt((q + 0.5) / sorted.length);
      set3(np, i, cx + d[0] * rr, cy + d[1] * rr, d[2] * rr * 0.45);
    });
  });
  const pos = new Float32Array(ctx.P * 3);
  writePuffs(ctx, pos, np, (d) => Math.min(0.32, 0.11 + 0.03 * Math.sqrt(d)));
  const anchors = months.map((m, k) => ({ text: fmtMonth(m.t), count: m.notes.length, pos: [m.c[0] - rad[k] * 0.9, m.c[1] + rad[k] + 0.25, 0], align: 'start' }));
  const W = cols * cell, Hh = rowsN * cell;
  return { pos, anchors, camera: { target: [0, 0, 0], dist: Math.max(W, Hh * 1.4) * 1.25 + 2, polar: 1.5, azimuth: 0 }, linkAlpha: 0.42, faceCamera: true };
}

function radial(ctx) {
  const { N, notes, groups, spread, timeRank } = ctx;
  const total = groups.reduce((a, g) => a + g.notes.length, 0);
  const G = groups.length;
  const minSpan = 0.18;
  const free = Math.max(0.1, Math.PI * 2 - minSpan * G - 0.08 * G);
  let a0 = Math.PI / 2;
  const np = new Float32Array(N * 3);
  const r = rng(71);
  const R1 = 4.2 * (1 + spread * 0.9);
  const anchors = [];
  groups.forEach((g) => {
    const span = minSpan + (free * g.notes.length) / total;
    const ids = [...g.notes].sort((a, b) => timeRank[a] - timeRank[b]);
    ids.forEach((i, q) => {
      const t = (q + 0.5) / ids.length;
      const rad = 0.75 + (R1 - 0.75) * t;
      const ang = a0 - span * (0.12 + 0.76 * ((q * 0.618034) % 1));
      set3(np, i, Math.cos(ang) * rad, Math.sin(ang) * rad, gauss(r) * 0.22);
    });
    const mid = a0 - span / 2;
    anchors.push({ text: g.key, group: g.key, pos: [Math.cos(mid) * (R1 + 0.55), Math.sin(mid) * (R1 + 0.55), 0] });
    a0 -= span + 0.08;
  });
  const pos = new Float32Array(ctx.P * 3);
  writePuffs(ctx, pos, np, (d) => Math.min(0.3, 0.1 + 0.03 * Math.sqrt(d)));
  return { pos, anchors, camera: { target: [0, 0, 0], dist: R1 * 3.4 + 2, polar: 1.5, azimuth: 0 }, linkAlpha: 0.28, faceCamera: true };
}

// Galaxy is Nebula: a bright core, one tilted orbit ring per group, every note a
// star on its ring, and the ring's most-linked note sitting under its label.
// Built in Nebula's own units, then scaled down to Neuralux's.
const hashStr = (t) => {
  let h = 2166136261;
  for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619);
  return h >>> 0;
};
// Euler XYZ with y = 0, as Nebula applies it (z first, then x).
const tilt = (x, y, z, ex, ez) => {
  const cz = Math.cos(ez), sz = Math.sin(ez), cx = Math.cos(ex), sx = Math.sin(ex);
  const x1 = x * cz - y * sz, y1 = x * sz + y * cz;
  return [x1, y1 * cx - z * sx, y1 * sx + z * cx];
};

function galaxy(ctx) {
  const { N, notes, groups, spread, dustOf } = ctx;
  let M = 28;
  const rings = groups.map((g, it) => {
    const mt = 1 + Math.sqrt(g.notes.length) * 0.42;
    M += 5 + mt * 1.1;
    const R = M;
    M += mt * 1.1;
    const ex = (it % 2 ? 1 : -1) * (0.16 + 0.07 * (it % 5)) * 0.5;
    const ez = (0.11 * (it % 7) - 0.25) * 0.5;
    return { key: g.key, R, mt, ex, ez, slot: it * 2.39996, g };
  });
  const S = (5.6 * (1 + spread * 0.9)) / Math.max(M, 1);
  const pos = new Float32Array(ctx.P * 3);
  const r = rng(81);
  const anchors = [];
  for (const ring of rings) {
    const { R, mt, ex, ez, g } = ring;
    const nr = rng(hashStr(ring.key));
    let hub = g.notes[0];
    for (const i of g.notes) if (notes[i].deg > notes[hub].deg) hub = i;
    g.notes.forEach((i, me) => {
      let ang, rad, y;
      if (i === hub) {
        ang = ring.slot;
        rad = R;
        y = 0;
        nr(); nr(); nr();
      } else {
        ang = (me / g.notes.length) * Math.PI * 2 + (nr() - 0.5) * 0.35;
        rad = R + (nr() - 0.5) * mt * 2;
        y = (nr() - 0.5) * mt * 0.7;
      }
      const p = tilt(Math.cos(ang) * rad * S, y * S, Math.sin(ang) * rad * S, ex, ez);
      set3(pos, i, ...p);
      set3(pos, N + i, p[0] + gauss(r) * 0.02, p[1] + gauss(r) * 0.02, p[2] + gauss(r) * 0.02);
      // star dust: a soft glow on the star, the rest strewn along its ring
      const [s0, n] = dustOf[i];
      const rr = Math.min(0.3, 0.1 + 0.03 * Math.sqrt(notes[i].deg));
      for (let k = 0; k < n; k++) {
        if (k % 5 < 2) {
          const d = randDir(r), q = rr * Math.abs(gauss(r)) * 0.5;
          set3(pos, s0 + k, p[0] + d[0] * q, p[1] + d[1] * q, p[2] + d[2] * q);
        } else {
          const a2 = ang + gauss(r) * 0.22;
          const r2 = R + gauss(r) * mt * 0.45;
          set3(pos, s0 + k, ...tilt(Math.cos(a2) * r2 * S, gauss(r) * mt * 0.16 * S, Math.sin(a2) * r2 * S, ex, ez));
        }
      }
    });
    const hp = tilt(Math.cos(ring.slot) * R * S, 0, Math.sin(ring.slot) * R * S, ex, ez);
    anchors.push({ text: ring.key, group: ring.key, pos: [hp[0], hp[1] + 0.16, hp[2]] });
  }
  writeBody(ctx, pos, true);
  const nebula = { M: M * S, core: 16 * Math.max(12, M * 0.085) * S, rings: rings.map((q) => ({ key: q.key, R: q.R * S, ex: q.ex, ez: q.ez })) };
  return { pos, anchors, camera: { target: [0, 0, 0], dist: M * S * 2.2, polar: 1.17 }, linkAlpha: 0.3, nebula };
}

const FNS = {
  brain, clusters, timeline, blocks, orbs, year, radial, galaxy,
  sphere: (ctx) => shape(ctx, makeShape('sphere')),
  donut: (ctx) => shape(ctx, makeShape('donut')),
  helix: (ctx) => shape(ctx, makeShape('helix')),
  text: (ctx) => shape(ctx, ctx.textShape || makeShape('sphere')),
};
export function layout(id, ctx) {
  return (FNS[id] || brain)(ctx);
}
void center;
