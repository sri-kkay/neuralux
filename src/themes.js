// Six looks. Each theme sets the background, the UI accent, the body glow and
// a palette that is handed out to groups in order.
export const THEMES = {
  aurora: {
    name: 'Aurora',
    bg: ['#06201d', '#020807'],
    accent: '#2ee6b0',
    body: '#cdeee6',
    stars: '#9fe8d8',
    swatch: ['#16e0a0', '#7c4dff', '#ff4fa8'],
    palette: ['#1de9a6', '#4d8bff', '#a35cff', '#d7f542', '#ff4fae', '#ffa23a', '#22d8ff', '#ff4d6a', '#f2f7ff', '#7cf2c8', '#c08bff', '#ffe066'],
  },
  ember: {
    name: 'Ember',
    bg: ['#241006', '#070302'],
    accent: '#ff7a3d',
    body: '#ffc6a8',
    stars: '#ffb38a',
    swatch: ['#ff3b1f', '#ff8a2a', '#c2185b'],
    palette: ['#ff6a2b', '#ffb52e', '#ff3b3b', '#ffd27a', '#ff7f6b', '#ff4f8b', '#ffc04d', '#e8503a', '#fff0e0', '#ff9a5c', '#ffde9e', '#ff5e3a'],
  },
  ice: {
    name: 'Ice',
    bg: ['#0a1f3d', '#030915'],
    accent: '#6ab8ff',
    body: '#d4e7ff',
    stars: '#a9cfff',
    swatch: ['#4aa3ff', '#bfe3ff', '#3a5bff'],
    palette: ['#7dd3fc', '#4f9dff', '#a5b4fc', '#e0f2fe', '#38bdf8', '#93c5fd', '#c7d2fe', '#22d3ee', '#ffffff', '#60a5fa', '#bae6fd', '#818cf8'],
  },
  synthwave: {
    name: 'Synthwave',
    bg: ['#2a0838', '#08020f'],
    accent: '#ff4fd8',
    body: '#f5c2ff',
    stars: '#ff9ef0',
    swatch: ['#ff2fb3', '#7b2cff', '#22e5ff'],
    palette: ['#ff2fb3', '#22e5ff', '#b84dff', '#ff7ad9', '#7c5cff', '#ff3d81', '#00f0d0', '#ff9de2', '#ffffff', '#ffd166', '#9b8cff', '#ff6bb5'],
  },
  classic: {
    name: 'Classic',
    bg: ['#11131c', '#040407'],
    accent: '#8b93ff',
    body: '#dde3ef',
    stars: '#c9d2ff',
    swatch: ['#3b6bff', '#9a4dff', '#ff3d5a'],
    palette: ['#3ddc97', '#4c8dff', '#9b6bff', '#f5d142', '#ff5c8a', '#ff9f43', '#2ec8e6', '#ff4757', '#ffffff', '#7bed9f', '#a29bfe', '#ffd32a'],
  },
  mono: {
    name: 'Mono',
    bg: ['#141414', '#030303'],
    accent: '#e8e8e8',
    body: '#e6e6e6',
    stars: '#d0d0d0',
    swatch: ['#ffffff', '#8a8a8a', '#3a3a3a'],
    palette: ['#ffffff', '#d6d6d6', '#b0b0b0', '#eeeeee', '#c4c4c4', '#9e9e9e', '#e2e2e2', '#bcbcbc', '#f7f7f7', '#a8a8a8', '#dadada', '#8c8c8c'],
  },
};

export const USER_COLORS = ['#ff3b30', '#ff8a1f', '#ffcc33', '#2fd27a', '#1fd0e0', '#3b82ff', '#9b5cff', '#ff4fa8', '#ffffff', 'rainbow'];

export function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function hsl(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const f = (n) => {
    const k = (n + h * 12) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
}

// Age / heat ramps, keyed by theme so they stay on-palette.
export function ramp(theme, t) {
  const p = THEMES[theme].palette;
  const a = hexToRgb(p[1]);
  const b = hexToRgb(p[4]);
  const c = hexToRgb(p[3]);
  if (t < 0.5) return lerp3(a, b, t * 2);
  return lerp3(b, c, (t - 0.5) * 2);
}

export const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
