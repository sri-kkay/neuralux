// Shape forms (Sphere, Donut, DNA, Text): each returns sample(r) -> [x, y, z], a point on or in the shape,
// sized to sit where the brain sits (about 6 units tall, centred on the origin).
import { gauss, randDir } from './shapes.js';

function sphere(r) {
  const d = randDir(r);
  const rad = 2.6 * (1 - Math.abs(gauss(r)) * 0.06);
  return [d[0] * rad, d[1] * rad, d[2] * rad];
}

function donut(r) {
  const u = r() * Math.PI * 2, v = r() * Math.PI * 2;
  const R = 2.1, t = 0.85 * (1 - Math.abs(gauss(r)) * 0.08);
  return [(R + t * Math.cos(v)) * Math.cos(u), t * Math.sin(v), (R + t * Math.cos(v)) * Math.sin(u)];
}

function helix(r) {
  const y = (r() * 2 - 1) * 3.2, a = y * 1.55;
  const j = () => gauss(r) * 0.09;
  if (r() < 0.22) {
    // rung between the strands
    const t = r() * 2 - 1;
    return [Math.cos(a) * 1.25 * t + j(), y + j() * 0.5, Math.sin(a) * 1.25 * t + j()];
  }
  const s = r() < 0.5 ? 0 : Math.PI;
  return [Math.cos(a + s) * 1.25 + j(), y + j(), Math.sin(a + s) * 1.25 + j()];
}

// Flat shapes from a pixel mask (text): sample a lit pixel, add depth.
function maskSampler(mask) {
  const { w, h, pts } = mask;
  const scale = 6.4 / Math.max(w, h * 1.2);
  return (r) => {
    const p = pts[Math.floor(r() * pts.length)];
    const x = (p % w) + r() - w / 2, y = h / 2 - (Math.floor(p / w) + r());
    return [x * scale, y * scale, gauss(r) * 0.16];
  };
}

// Pixels of `canvas` that count as "inside": opaque ones, or, with no
// transparency, the ones that differ from the background (the corner colour).
export function maskFromCanvas(cv) {
  const { width: w, height: h } = cv;
  const px = cv.getContext('2d').getImageData(0, 0, w, h).data;
  let transparent = false;
  for (let i = 3; i < px.length; i += 4) if (px[i] < 200) { transparent = true; break; }
  const bg = [0, 1, 2].map((c) => (px[c] + px[(w - 1) * 4 + c] + px[(h - 1) * w * 4 + c] + px[((h - 1) * w + w - 1) * 4 + c]) / 4);
  const pts = [];
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    const on = transparent ? px[o + 3] > 128 : Math.abs(px[o] - bg[0]) + Math.abs(px[o + 1] - bg[1]) + Math.abs(px[o + 2] - bg[2]) > 90;
    if (on) pts.push(i);
  }
  return pts.length > 30 ? { w, h, pts } : null;
}

export function textMask(text) {
  const t = (text || 'Brain').trim().slice(0, 24) || 'Brain';
  const cv = document.createElement('canvas');
  const fs = 140;
  const ctx = cv.getContext('2d');
  ctx.font = `800 ${fs}px Inter, -apple-system, 'Segoe UI', sans-serif`;
  cv.width = Math.ceil(ctx.measureText(t).width + 40);
  cv.height = Math.ceil(fs * 1.35);
  ctx.font = `800 ${fs}px Inter, -apple-system, 'Segoe UI', sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  ctx.fillText(t, 20, cv.height / 2);
  return maskFromCanvas(cv);
}

// spec: { kind, mask } -> { sample, flat }
export function makeShape(kind, mask) {
  if (kind === 'text' && mask) return { sample: maskSampler(mask), flat: true };
  return { sample: { sphere, donut, helix }[kind] || sphere, flat: false };
}
