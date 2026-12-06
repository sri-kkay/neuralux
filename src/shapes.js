// Anatomy: brain, cerebellum, brainstem, spine and a torso of branching nerves.
// Everything is deterministic (seeded) so the body looks the same every open.

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function gauss(r) {
  let u = 0;
  while (u === 0) u = r();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}
export function randDir(r) {
  const z = r() * 2 - 1;
  const t = r() * Math.PI * 2;
  const s = Math.sqrt(1 - z * z);
  return [s * Math.cos(t), z, s * Math.sin(t)];
}

export const BRAIN_C = [0, 3.6, 0.08];
const BS = 1.2;
const HEMI = [0.6 * BS, 0.74 * BS, 1.02 * BS];
const HEMI_OFF = 0.3 * BS;
export const SPINE_TOP = 2.55;
export const SPINE_BOT = -3.85;

// Profiles traced from the reference photos (y, value). Catmull-Rom between points.
function curve(P, y, c = 1) {
  if (y >= P[0][0]) return P[0][c];
  if (y <= P[P.length - 1][0]) return P[P.length - 1][c];
  let i = 0;
  while (!(y <= P[i][0] && y >= P[i + 1][0])) i++;
  // cubic Hermite with spacing-aware slopes, so uneven point spacing stays smooth
  const slope = (k) => {
    const a = P[Math.max(0, k - 1)], b = P[Math.min(P.length - 1, k + 1)];
    return (b[c] - a[c]) / (b[0] - a[0]);
  };
  const h = P[i + 1][0] - P[i][0];
  const t = (y - P[i][0]) / h, t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * P[i][c] + (t3 - 2 * t2 + t) * h * slope(i) + (-2 * t3 + 3 * t2) * P[i + 1][c] + (t3 - t2) * h * slope(i + 1);
}

// Side view: straight neck, upper back bows backward, lower spine comes forward again.
const SPINE_CURVE = [[2.6, 0], [1.67, 0], [0.8, -0.25], [0.01, -0.41], [-0.79, -0.52], [-1.98, -0.27], [-2.77, -0.1], [-3.9, 0.03]];
export const spineZ = (y) => -0.2 + curve(SPINE_CURVE, y);

// Front view half-width: neck column, rounded shoulders, widest low, then straight V sides to the spine's end.
const TORSO = [
  [2.6, 0.47], [2.2, 0.49], [1.69, 0.85], [1.35, 1.18], [0.94, 1.41], [0.52, 1.6], [-0.32, 1.84], [-1.24, 1.95],
  [-2.0, 1.38], [-2.6, 0.93], [-3.2, 0.48], [-3.6, 0.17], [-3.9, 0.03],
];
export const torsoW = (y) => curve(TORSO, y);

// Side view depth from the spine: [y, front (chest), back]. Chest bulges, then the front cuts in below it.
const DEPTH = [
  [2.6, 0.4, 0.3], [2.2, 0.42, 0.28], [1.67, 0.5, 0.3], [1.19, 1.0, 0.58], [0.8, 1.3, 0.62], [0.01, 1.62, 0.58], [-0.79, 1.58, 0.52],
  [-1.27, 1.13, 0.52], [-1.58, 0.86, 0.55], [-1.98, 0.58, 0.52], [-2.77, 0.28, 0.41], [-3.55, 0.07, 0.14], [-3.9, 0.02, 0.04],
];
// how solid the body is at height y: fades out toward the bottom, the spine carries on alone
export const torsoFade = (y) => { const t = Math.min(1, Math.max(0, (y + 3.95) / 1.6)); return t * t * (3 - 2 * t); };
// th: 0 = chest (+z), PI = back, PI/2 = right side. rho: 0 = spine axis, 1 = skin.
export function torsoPt(y, th, rho = 1) {
  const sz = spineZ(y);
  const c = Math.cos(th);
  const ex = torsoW(y) * Math.sin(th);
  const ez = sz + c * curve(DEPTH, y, c >= 0 ? 1 : 2);
  return [ex * rho, y, sz + (ez - sz) * rho];
}

function gyri(u) {
  return (
    Math.sin(12 * u[0] + 3.1 * Math.sin(5 * u[2])) *
    Math.sin(10 * u[1] + 2.7 * Math.sin(6 * u[0] + 1.3)) *
    Math.sin(11 * u[2] + 2.3 * Math.sin(7 * u[1]))
  );
}

// One point in the cerebrum. Shell-weighted, with sulci carved out as thin grooves.
export function sampleCerebrum(r) {
  for (;;) {
    const side = r() < 0.5 ? -1 : 1;
    const u = randDir(r);
    const g = gyri(u);
    if (Math.abs(g) < 0.1 && r() < 0.85) continue;
    const shell = r() < 0.8;
    const f = shell ? 1 - Math.abs(gauss(r)) * 0.055 : Math.cbrt(r()) * 0.93;
    const bulge = 1 + 0.04 * g;
    let x = u[0] * HEMI[0] * f * bulge;
    let y = u[1] * HEMI[1] * f * bulge;
    const z = u[2] * HEMI[2] * f * bulge;
    if (y < -0.3 * BS) y = -0.3 * BS + (y + 0.3 * BS) * 0.5; // flat base
    // temporal lobes hang a little lower toward the front-sides
    if (y < 0 && z > -0.2) y -= 0.08 * Math.max(0, -u[1]) * Math.abs(u[0]);
    x += side * HEMI_OFF;
    if (x * side < 0.03) continue; // longitudinal fissure
    return [BRAIN_C[0] + x, BRAIN_C[1] + y, BRAIN_C[2] + z];
  }
}

// Cerebellum: striped (folia), tucked under the back of the brain.
export function sampleCerebellum(r) {
  for (;;) {
    const u = randDir(r);
    const f = 1 - Math.abs(gauss(r)) * 0.12;
    const x = u[0] * 0.62 * BS * f;
    const y = u[1] * 0.28 * BS * f;
    const z = u[2] * 0.42 * BS * f;
    const band = (((y + 0.03 * Math.sin(x * 6)) * 13) % 1 + 1) % 1;
    if (band > 0.55 && r() < 0.92) continue;
    if (Math.abs(x) < 0.03 && r() < 0.7) continue;
    return [BRAIN_C[0] + x, BRAIN_C[1] - 0.62 * BS, BRAIN_C[2] - 0.66 * BS + z].map((v, i) => (i === 1 ? v + y : v));
  }
}

export function sampleBrain(r) {
  return r() < 0.88 ? sampleCerebrum(r) : sampleCerebellum(r);
}

// Kinds shared with the shader.
export const K = { DUST: 0, ORB: 1, BEAD: 2, NERVE: 3, SPINE: 4, SKIN: 5, STEM: 6 };

// Static body. Returns flat arrays.
export function buildBody(seed = 7, density = 1) {
  const r = rng(seed);
  const pos = [], kind = [], path = [], phase = [];
  const push = (x, y, z, k, pa = -1, ph = 0) => {
    pos.push(x, y, z);
    kind.push(k);
    path.push(pa);
    phase.push(ph);
  };

  // spinal cord
  for (let i = 0; i < 1800 * density; i++) {
    const y = SPINE_BOT + (SPINE_TOP - SPINE_BOT) * r();
    push(gauss(r) * 0.012, y, spineZ(y) + gauss(r) * 0.012, K.SPINE, (SPINE_TOP - y), 0.5);
  }
  // vertebrae
  for (let v = 0; v < 31; v++) {
    const y = SPINE_TOP - 0.14 - v * 0.203;
    const z = spineZ(y);
    const sc = 0.75 + 0.55 * (v / 30);
    for (let i = 0; i < 95 * density; i++) {
      const a = r() * 6.283, rr = Math.sqrt(r()) * 0.085 * sc;
      push(Math.cos(a) * rr, y + (r() - 0.5) * 0.11, z + 0.05 + Math.sin(a) * rr * 0.8, K.SPINE);
    }
    for (const s of [-1, 1]) {
      for (let i = 0; i < 36 * density; i++) {
        const t = r();
        push(s * (0.05 + t * 0.26 * sc), y - 0.02 - t * 0.06 + gauss(r) * 0.008, z - 0.03 - t * 0.04 + gauss(r) * 0.008, K.SPINE);
      }
    }
    for (let i = 0; i < 16 * density; i++) {
      const t = r();
      push(gauss(r) * 0.008, y - 0.03 - t * 0.08, z - 0.06 - t * 0.13 * sc, K.SPINE);
    }
  }
  // brainstem
  for (let i = 0; i < 1300 * density; i++) {
    const t = r();
    const y = SPINE_TOP - 0.1 + t * 0.85;
    const rad = (0.07 + t * 0.11) * Math.sqrt(r());
    const a = r() * 6.283;
    push(Math.cos(a) * rad, y, -0.16 - t * 0.06 + Math.sin(a) * rad * 0.9, K.STEM);
  }

  // nerves: random walks around the torso surface, starting at the spine
  const walk = (th, y, rho, side, rate, drop, steps, depth, ph, start) => {
    let len = start;
    let prev = torsoPt(y, th, rho);
    for (let s = 0; s < steps; s++) {
      th += -side * rate * (0.8 + 0.4 * r()) + 0.012 * gauss(r);
      y -= drop * (0.6 + 0.8 * r());
      rho = Math.min(1, rho + 0.085);
      if (y < SPINE_BOT + 0.15) break;
      if (side > 0 ? th < 0.04 : th > 2 * Math.PI - 0.04) break;
      const p = torsoPt(y, th, rho);
      const seg = Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]);
      const n = Math.max(1, Math.round((seg / 0.011) * density * (depth ? 0.8 : 1)));
      const j = depth ? 0.004 : 0.005;
      const keep = torsoFade(p[1]);
      for (let i = 0; i < n; i++) {
        const t = r();
        if (r() > keep) continue;
        push(
          prev[0] + (p[0] - prev[0]) * t + gauss(r) * j,
          prev[1] + (p[1] - prev[1]) * t + gauss(r) * j,
          prev[2] + (p[2] - prev[2]) * t + gauss(r) * j,
          K.NERVE, len + seg * t, ph,
        );
      }
      len += seg;
      prev = p;
      if (depth < 2 && r() < 0.06) {
        walk(th, y, rho, side, rate * (0.25 + 0.5 * r()), drop * (1.8 + r() * 1.6), Math.floor(steps * 0.3 * (0.5 + r())), depth + 1, ph, len);
      }
    }
  };
  for (let L = 0; L < 21; L++) {
    const y0 = 1.35 - L * (4.95 / 20);
    for (const side of [-1, 1]) {
      for (let k = 0; k < 2; k++) {
        walk(Math.PI, y0 + (r() - 0.5) * 0.06, 0, side, 0.028 + 0.016 * k, 0.004 + 0.007 * k + 0.005 * (L / 29), 150, 0, r(), 0);
      }
    }
  }

  // neck strands: hang from under the brain down to the shoulders
  for (let k = 0; k < 40; k++) {
    const a = (k / 40) * 6.283 + r() * 0.15;
    const rad = 0.4 + r() * 0.06;
    const p0 = [rad * Math.cos(a), 2.92, -0.22 + rad * 0.85 * Math.sin(a)];
    const th = Math.atan2(Math.cos(a), Math.sin(a));
    const p3 = torsoPt(0.75 - r() * 0.5, th, 1);
    const p1 = [p0[0] * 1.02, 1.95, p0[2]];
    const p2 = [p0[0] * 1.2, 1.45, p0[2] + (p3[2] - p0[2]) * 0.2];
    const ph = r();
    let len = 0, prev = p0;
    const n = Math.round(110 * density);
    for (let i = 0; i < n; i++) {
      const t = i / n, u = 1 - t;
      const b0 = u * u * u, b1 = 3 * u * u * t, b2 = 3 * u * t * t, b3 = t * t * t;
      const p = [0, 1, 2].map((d) => b0 * p0[d] + b1 * p1[d] + b2 * p2[d] + b3 * p3[d]);
      len += Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]);
      prev = p;
      push(p[0] + gauss(r) * 0.006, p[1] + gauss(r) * 0.006, p[2] + gauss(r) * 0.006, K.NERVE, len, ph);
    }
  }

  // faint skin, so the silhouette reads even between nerves
  for (let i = 0; i < 6500 * density; i++) {
    let y;
    for (;;) {
      y = SPINE_BOT + r() * (1.75 - SPINE_BOT);
      if (r() < (torsoW(y) / 2.0) * torsoFade(y)) break;
    }
    const p = torsoPt(y, r() * Math.PI * 2, 1 + gauss(r) * 0.01);
    push(p[0], p[1], p[2], K.SKIN);
  }

  return { pos: new Float32Array(pos), kind: new Uint8Array(kind), path: new Float32Array(path), phase: new Float32Array(phase) };
}
