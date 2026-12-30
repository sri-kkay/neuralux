// Small tactile extras: soft click sounds (off by default), number count-ups
// and the ring that spreads from a note you click.
import { h } from './dom.js';

let ctx = null;
// A short, quiet, pitched tick. Also a tiny buzz on phones that support it.
export function tick(on, pitch = 1, vol = 1) {
  if (!on) return;
  navigator.vibrate?.(6);
  try {
    ctx ||= new AudioContext();
    if (ctx.state === 'suspended') ctx.resume();
    const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(1500 * pitch, t);
    o.frequency.exponentialRampToValueAtTime(700 * pitch, t + 0.03);
    g.gain.setValueAtTime(0.05 * vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + 0.06);
  } catch { /* no audio here */ }
}

export const calm = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function countUp(el, to, digits = 0, ms = 900) {
  if (calm()) return void (el.textContent = to.toFixed(digits));
  const t0 = performance.now();
  const step = (now) => {
    const p = Math.max(0, Math.min(1, (now - t0) / ms));
    el.textContent = (to * (1 - Math.pow(1 - p, 4))).toFixed(digits);
    if (p < 1 && el.isConnected) requestAnimationFrame(step);
    else el.textContent = to.toFixed(digits);
  };
  requestAnimationFrame(step);
}

export function ring(root, x, y, color) {
  if (calm()) return;
  const el = h('div', { class: 'bv-ring', style: `left:${x}px;top:${y}px;--c:${color}` });
  el.addEventListener('animationend', () => el.remove());
  root.append(el);
}
