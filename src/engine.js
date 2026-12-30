// WebGL renderer: one big additive point cloud (dust, notes, spine, nerves),
// glowing link lines with travelling pulses, bloom, morphs between forms.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GlowComposer } from './glow.js';
import { buildBody, rng, gauss, randDir, K, BRAIN_C } from './shapes.js';
import { layout, FORMS } from './layouts.js';
import { makeShape } from './custom.js';
import { THEMES, hexToRgb, ramp, lerp3, flowColor } from './themes.js';

const STAGGER = 0.5;
const FLY = 0.45;
// Quality steps, sharpest first: pixel density, and the share of dots drawn (the
// ones left get slightly bigger and brighter). Pixels cost far more than dots, so
// the fine lines stay until the very end, and the glow is the same at every step.
const LEVELS = [
  { pr: 2, dots: 1 },
  { pr: 1.5, dots: 1 },
  { pr: 1.25, dots: 1 },
  { pr: 1, dots: 0.85 },
  { pr: 0.9, dots: 0.7 },
  { pr: 0.75, dots: 0.5 },
];
const FIXED = { best: 0, balanced: 2, fast: 4 }; // the Quality setting; anything else = auto
const SWEEP = 0.5; // colour changes travel up the body instead of switching all at once
const sweep = (mix, delay) => smooth(Math.min(1, Math.max(0, mix * (1 + SWEEP) - delay * SWEEP)));
const smooth = (t) => t * t * (3 - 2 * t);
const lin = (c) => c.map((v) => Math.pow(v, 2.2));
const LIN = Float32Array.from({ length: 4096 }, (_, i) => Math.pow(i / 4095, 2.2));
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

const COMMON_GLSL = /* glsl */ `
uniform float uMix, uTime, uColorMix, uFocus, uBright, uCurve;
uniform sampler2D uState; uniform vec2 uStateSize;
float easeIO(float t){ return t < 0.5 ? 4.0*t*t*t : 1.0 - pow(-2.0*t + 2.0, 3.0) / 2.0; }
float progress(float delay){ return easeIO(clamp((uMix - delay * ${STAGGER.toFixed(2)}) / ${(1 - STAGGER).toFixed(2)}, 0.0, 1.0)); }
float sweep(float delay){ return smoothstep(0.0, 1.0, clamp(uColorMix * ${(1 + SWEEP).toFixed(2)} - delay * ${SWEEP.toFixed(2)}, 0.0, 1.0)); }
vec3 flyOff(float ph, float e){ return sin(e * 3.14159265) * vec3(sin(ph*40.0), cos(ph*31.0), sin(ph*17.0)) * ${FLY.toFixed(2)}; }
// Galaxy (Nebula) bends links into arcs that bow away from the centre; uCurve = 0 keeps them straight.
vec3 curveAt(vec3 p1, vec3 p2, float t){
  vec3 m = (p1 + p2) * 0.5; float r = length(m);
  vec3 d = r < 0.001 ? vec3(0.0, 1.0, 0.0) : m / r; d.y += 0.35;
  vec3 c = m + normalize(d) * length(p2 - p1) * 0.28 * uCurve;
  float u = 1.0 - t; return u * u * p1 + 2.0 * t * u * c + t * t * p2;
}
vec4 noteState(float idx){
  if (idx < 0.0) return vec4(0.0, 1.0, 0.0, 0.0);
  vec2 uv = vec2((mod(idx, uStateSize.x) + 0.5) / uStateSize.x, (floor(idx / uStateSize.x) + 0.5) / uStateSize.y);
  return texture2D(uState, uv);
}
`;

const POINT_VERT = /* glsl */ `
${COMMON_GLSL}
uniform float uPx, uSize, uBodyVis, uNotesVis, uDust, uGlow, uAct, uDotSize, uDotGain;
attribute vec3 posA; attribute vec3 posB; attribute vec3 colA; attribute vec3 colB;
attribute vec4 seed; attribute float noteIdx; attribute float extra;
varying vec3 vColor; varying float vAlpha; varying float vKind;
void main(){
  float kind = seed.w;
  float e = progress(seed.x);
  vec3 p = mix(posA, posB, e) + flyOff(seed.y, e);
  float ph = seed.y * 6.2831853;
  float jig = kind < 0.5 ? 0.007 : 0.003;
  p += vec3(sin(uTime*0.9 + ph + p.y*2.0), cos(uTime*0.8 + ph*1.3 + p.x*2.0), sin(uTime*0.7 + ph*0.7 + p.z*2.0)) * jig;

  vec3 col = mix(colA, colB, sweep(seed.x));
  float size = 1.0, alpha = 1.0;
  float sj = 0.6 + 0.8 * fract(seed.y * 7.13);
  if (kind < 0.5)      { size = 1.8 * sj; alpha = 0.34 * uDust; }
  else if (kind < 1.5) { size = extra; alpha = 1.0 * uNotesVis; }
  else if (kind < 2.5) { size = 3.4; alpha = 0.9; }
  else if (kind < 3.5) { size = 1.6 * sj; alpha = 0.36;
      float w = fract(extra * 0.55 - uTime * 0.32 + seed.z * 7.0);
      float pulse = smoothstep(0.86, 1.0, w) * 2.2;
      alpha *= 1.0 + pulse; size *= 1.0 + pulse * 0.35; }
  else if (kind < 4.5) { size = 1.9 * sj; alpha = 0.6;
      float w = fract(extra * 0.25 - uTime * 0.18);
      alpha *= 1.0 + smoothstep(0.9, 1.0, w) * 1.5; }
  else if (kind < 5.5) { size = 1.6 * sj; alpha = 0.08; }
  else                 { size = 1.8 * sj; alpha = 0.5; }

  if (kind < 0.5 || kind > 2.5) { size *= uDotSize; alpha *= uDotGain; } // fewer dots: make each count for more

  float tw = 0.72 + 0.28 * sin(uTime * (1.3 + seed.z * 3.0) + ph * 3.0);
  if (kind > 0.5 && kind < 1.5) tw = 0.88 + 0.12 * sin(uTime * 1.7 + ph);
  alpha *= tw;

  vec4 st = noteState(noteIdx);
  if (noteIdx < 0.0) {
    alpha *= uBodyVis * mix(1.0, 0.4, uFocus);
  } else {
    float emph = st.r, vis = st.g;
    alpha *= vis * mix(1.0, 0.1 + 0.9 * emph, uFocus) * (1.0 + st.b * 2.5);
    size *= (0.25 + 0.75 * vis) * (1.0 + uFocus * emph * 0.45) * (1.0 + st.b * 0.8);
    col = mix(col, vec3(1.0), st.b * 0.5);
    // activity glow: recently edited notes breathe; st.a = how recent (1 = just now)
    float act = st.a * uAct;
    if (act > 0.003) {
      float br = 0.5 + 0.5 * sin(uTime * 2.4 + seed.y * 6.2831853 * 0.15);
      alpha *= 1.0 + act * (0.6 + 1.4 * br);
      size *= 1.0 + act * (0.2 + 0.45 * br) * (kind > 0.5 ? 1.0 : 0.5);
      col = mix(col, vec3(1.0), act * br * 0.25);
    }
  }

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = max(size * uSize * uPx * (10.0 / -mv.z), 0.0);
  if (alpha < 0.002) gl_PointSize = 0.0;
  vColor = col; vAlpha = alpha * uBright; vKind = kind;
}`;

const POINT_FRAG = /* glsl */ `
uniform float uGlow;
varying vec3 vColor; varying float vAlpha; varying float vKind;
void main(){
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float d2 = dot(c, c);
  if (d2 > 1.0) discard;
  if (vKind > 0.5 && vKind < 1.5) {
    float a = exp(-d2 * 22.0) * 1.6 + exp(-d2 * 5.0) * 0.55 * uGlow + (1.0 - d2) * 0.07 * uGlow;
    vec3 col = mix(vColor, vec3(1.0), exp(-d2 * 40.0) * 0.85);
    gl_FragColor = vec4(col * a * vAlpha, 1.0);
    return;
  }
  float g = exp(-d2 * 3.0), a = g * g * g + g * 0.28 * uGlow;
  gl_FragColor = vec4(vColor * a * vAlpha, 1.0);
}`;

const LINE_VERT = /* glsl */ `
${COMMON_GLSL}
uniform float uLinkAlpha;
attribute vec3 aA; attribute vec3 aB; attribute vec3 bA; attribute vec3 bB;
attribute vec3 caA; attribute vec3 caB; attribute vec3 cbA; attribute vec3 cbB;
attribute vec4 dd; attribute vec2 ends; attribute float lt;
varying vec3 vColor; varying float vAlpha;
void main(){
  float e1 = progress(dd.x), e2 = progress(dd.y);
  vec3 p1 = mix(aA, aB, e1) + flyOff(dd.z, e1);
  vec3 p2 = mix(bA, bB, e2) + flyOff(dd.w, e2);
  vec3 p = curveAt(p1, p2, lt);
  vec4 s1 = noteState(ends.x), s2 = noteState(ends.y);
  float hl = min(s1.r, s2.r) * uFocus;
  vAlpha = (uLinkAlpha * 1.5 * mix(1.0, 0.25, uFocus) + hl * 1.6) * s1.g * s2.g * uBright;
  vColor = mix(mix(caA, caB, sweep(dd.x)), mix(cbA, cbB, sweep(dd.y)), lt);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const LINE_FRAG = /* glsl */ `
varying vec3 vColor; varying float vAlpha;
void main(){ gl_FragColor = vec4(vColor * vAlpha, 1.0); }`;

const PULSE_VERT = /* glsl */ `
${COMMON_GLSL}
uniform float uLinkAlpha, uPx, uSize;
attribute vec3 aA; attribute vec3 aB; attribute vec3 bA; attribute vec3 bB;
attribute vec4 dd; attribute vec3 c1; attribute vec3 c2; attribute vec2 ends; attribute vec2 sp;
varying vec3 vColor; varying float vAlpha;
void main(){
  float e1 = progress(dd.x), e2 = progress(dd.y);
  vec3 p1 = mix(aA, aB, e1) + flyOff(dd.z, e1);
  vec3 p2 = mix(bA, bB, e2) + flyOff(dd.w, e2);
  float u = fract(uTime * sp.y + sp.x);
  vec3 p = curveAt(p1, p2, u);
  vec4 s1 = noteState(ends.x), s2 = noteState(ends.y);
  float hl = min(s1.r, s2.r) * uFocus;
  float a = (uLinkAlpha * 2.2 * mix(1.0, 0.2, uFocus) + hl * 1.4) * sin(u * 3.14159) * s1.g * s2.g;
  vColor = mix(c1, c2, u); vAlpha = a * uBright;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = 4.5 * uSize * uPx * (10.0 / -mv.z);
}`;
const PULSE_FRAG = /* glsl */ `
varying vec3 vColor; varying float vAlpha;
void main(){ vec2 c = gl_PointCoord*2.0-1.0; float d2 = dot(c,c); if (d2>1.0) discard;
  gl_FragColor = vec4(mix(vColor, vec3(1.0), exp(-d2*20.0)*0.6) * (exp(-d2*10.0) + exp(-d2*3.0)*0.3) * vAlpha, 1.0); }`;

const BG_FRAG = /* glsl */ `
uniform vec3 uBg0, uBg1; uniform vec2 uRes; varying vec2 vUv;
float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  vec2 p = (vUv - vec2(0.52, 0.56)) * vec2(uRes.x / uRes.y, 1.0);
  float r = length(p);
  vec3 c = mix(uBg0, uBg1, smoothstep(0.0, 0.95, r));
  c += (h(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(c, 1.0);
}`;

const STAR_VERT = /* glsl */ `
uniform float uTime, uPx; uniform vec3 uStar; attribute vec2 st; varying float vA; varying vec3 vC;
void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
  vA = (0.35 + 0.65 * (0.5 + 0.5 * sin(uTime * st.y + st.x * 6.28))) * 0.55; vC = uStar;
  gl_PointSize = (1.0 + st.x * 1.6) * uPx; }`;
const STAR_FRAG = /* glsl */ `
varying float vA; varying vec3 vC;
void main(){ vec2 c = gl_PointCoord*2.0-1.0; float d2 = dot(c,c); if (d2>1.0) discard; gl_FragColor = vec4(vC * exp(-d2*4.0) * vA, 1.0); }`;

// ---- Nebula (the Galaxy form) --------------------------------------------
// Ported from the Nebula plugin with its default settings: the glaring core
// star, one orbit ring per group with a comet running round it, and faint
// nebula clouds. Colours come from the Neuralux theme.
const CORE_VERT = 'varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const CORE_FRAG = /* glsl */ `
  uniform vec3 uColor; uniform float uTime, uOp; varying vec2 vUv;
  float h1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
  // value noise around the circle: x in [0,1), N cells, wraps seamlessly
  float ring(float x, float N, float seed) {
    float f = x * N, i = floor(f), t = fract(f); t = t * t * (3.0 - 2.0 * t);
    return mix(h1(mod(i, N) + seed), h1(mod(i + 1.0, N) + seed), t);
  }
  float spike(vec2 p, vec2 d, float len, float width) {
    float along = abs(dot(p, d)), across = abs(p.x * d.y - p.y * d.x);
    return exp(-across / (width * (1.0 + along * 6.0))) * exp(-along / len);
  }
  float h2(vec2 q) { q = mod(q, 1024.0); return fract(sin(dot(q, vec2(12.9898, 78.233))) * 43758.5453); }
  float n2(vec2 q) { vec2 i = floor(q), f = fract(q); f = f * f * (3.0 - 2.0 * f);
    float a = h2(i), b = h2(i + vec2(1.0, 0.0)), c = h2(i + vec2(0.0, 1.0)), d = h2(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }
  void main() {
    vec2 p = vUv; float r = length(p);
    float x = atan(p.y, p.x) / 6.2831853 + 0.5;
    vec3 white = vec3(1.0), tint = mix(uColor, white, 0.45);
    float drift = uTime * 0.035;
    // lopsided glow: real glare is never a perfect circle
    float lop = 0.6 + 0.8 * ring(x + drift * 0.05, 7.0, 5.0) * ring(x - drift * 0.04, 3.0, 9.0);
    float core = exp(-r * r / 0.00003) * 3.2;
    float glare = (0.0012 / (0.0012 + r * r) * 0.5 + exp(-r * 9.0) * 0.035) * mix(1.0, lop, smoothstep(0.01, 0.06, r));
    // every streak gets its own length, and a few rare ones run far, so the outline is jagged instead of round
    float lenA = mix(0.025, 0.11, pow(ring(x, 97.0, 11.0), 1.6)) + pow(ring(x + drift * 0.1, 41.0, 23.0), 9.0) * 0.45;
    float lenB = mix(0.02, 0.07, ring(x, 53.0, 31.0));
    float fine = pow(ring(x + drift * 0.3, 360.0, 1.0) * ring(x - drift * 0.2, 211.0, 7.0), 3.0) * 3.2;
    float hair = pow(ring(x - drift * 0.25, 720.0, 13.0), 10.0) * 2.0;           // single-pixel hairs
    float soft = pow(ring(x - drift * 0.15, 64.0, 3.0), 2.5);
    float streaks = (fine * exp(-r / lenA) + hair * exp(-r / (lenA * 1.4)) + soft * exp(-r / lenB) * 0.5)
                  * smoothstep(0.0, 0.015, r) * (0.85 + 0.15 * sin(uTime * 1.7));
    // streaks disperse like a prism: bluish near the core, warm toward the tips
    vec3 spec = mix(vec3(0.75, 0.88, 1.0), vec3(1.0, 0.82, 0.62), smoothstep(0.02, 0.2, r));
    vec3 scol = mix(spec, tint, 0.45);
    // diffraction speckle grain close to the core
    float speck = pow(n2(vec2(x * 1400.0, r * 160.0 - uTime * 0.6)), 7.0) * exp(-r * 20.0) * smoothstep(0.004, 0.02, r) * 0.7;   // polar, so grains stretch along the rays
    vec3 halo = vec3(exp(-pow((r - 0.135) / 0.012, 2.0)), exp(-pow((r - 0.128) / 0.012, 2.0)), exp(-pow((r - 0.121) / 0.012, 2.0))) * 0.035 * lop;
    float sp = spike(p, vec2(0.0, 1.0), 0.06, 0.0012) + spike(p, vec2(1.0, 0.0), 0.06, 0.0012)
             + 0.35 * (spike(p, vec2(0.7071, 0.7071), 0.03, 0.001) + spike(p, vec2(0.7071, -0.7071), 0.03, 0.001));
    vec3 col = white * core + tint * glare + scol * streaks * 0.36 + mix(white, tint, smoothstep(0.0, 0.25, r)) * sp * 0.6 + white * speck + halo;
    gl_FragColor = vec4(col * smoothstep(1.0, 0.75, r) * uOp, 1.0);
  }`;
const RING_PTS = 220;
const COMET_LEN = 34;

function cloudTex(seed) {
  const S = 192, c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d'), img = x.createImageData(S, S), r = rng(seed), o = 32;
  const l = Array.from({ length: o * o }, r);
  const at = (p, q) => l[((q % o) + o) % o * o + ((p % o) + o) % o];
  const noise = (p, q) => {
    const y = Math.floor(p), f = Math.floor(q), d = p - y, E = q - f, A = d * d * (3 - 2 * d), M = E * E * (3 - 2 * E);
    return (at(y, f) * (1 - A) + at(y + 1, f) * A) * (1 - M) + (at(y, f + 1) * (1 - A) + at(y + 1, f + 1) * A) * M;
  };
  const m = r() * 100, h = r() * 100;
  for (let p = 0; p < S; p++) for (let q = 0; q < S; q++) {
    let y = 0, f = 0.5, d = 3.2 / S;
    for (let k = 0; k < 5; k++) { y += f * noise(m + q * d, h + p * d); d *= 2.05; f *= 0.5; }
    const E = q / S - 0.5, A = p / S - 0.5, M = Math.sqrt(E * E + A * A) * 2;
    const b = Math.min(1, Math.max(0, (y - 0.33) * 2.4)) * Math.pow(Math.max(0, 1 - M), 1.8);
    const C = (p * S + q) * 4;
    img.data[C] = img.data[C + 1] = img.data[C + 2] = 255;
    img.data[C + 3] = b * 255;
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const ringPoint = (R, ex, ez, a, out, o) => {
  const x = Math.cos(a) * R, z = Math.sin(a) * R;
  const cz = Math.cos(ez), sz = Math.sin(ez), cx = Math.cos(ex), sx = Math.sin(ex);
  const x1 = x * cz, y1 = x * sz;
  out[o] = x1;
  out[o + 1] = y1 * cx - z * sx;
  out[o + 2] = y1 * sx + z * cx;
};

export class BrainEngine {
  constructor(root, settings, hooks = {}) {
    this.root = root;
    this.s = settings;
    this.hooks = hooks;
    this.clock = new THREE.Clock();
    this.t = 0;

    const canvas = document.createElement('canvas');
    canvas.className = 'bv-canvas';
    root.appendChild(canvas);
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    // Phones and tablets: a little less resolution (the dots are tiny there anyway).
    this.lite = !!window.matchMedia?.('(pointer: coarse)').matches;
    this.prMax = Math.min(window.devicePixelRatio || 1, this.lite ? 1.5 : 2);
    this.renderer.setPixelRatio(this.prMax);
    this.quality = 0; // index into LEVELS; see govern()
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.05, 400);
    this.camera.position.set(6, 1.2, 10.5);
    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.07, rotateSpeed: 0.55, zoomSpeed: 0.7, panSpeed: 0.6, minDistance: 2, maxDistance: 60 });
    this.controls.target.set(0, 0.3, 0);
    this.controls.addEventListener('start', () => {
      this.camAnim = null;
      this.userTouch = this.t;
    });

    this.uni = {
      uMix: { value: 0 }, uTime: { value: 0 }, uColorMix: { value: 1 }, uFocus: { value: 0 }, uBright: { value: 1 },
      uState: { value: null }, uStateSize: { value: new THREE.Vector2(1, 1) },
      uPx: { value: 1 }, uSize: { value: 1 }, uBodyVis: { value: 1 }, uNotesVis: { value: 1 }, uDust: { value: 1 }, uGlow: { value: 1 },
      uDotSize: { value: 1 }, uDotGain: { value: 1 },
      uLinkAlpha: { value: 0.05 }, uCurve: { value: 0 }, uAct: { value: 0 },
    };

    // background + stars
    this.bgUni = { uBg0: { value: new THREE.Color() }, uBg1: { value: new THREE.Color() }, uRes: { value: new THREE.Vector2(1, 1) } };
    const bg = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        uniforms: this.bgUni, depthTest: false, depthWrite: false,
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.9999, 1.0); }',
        fragmentShader: BG_FRAG,
      }),
    );
    bg.frustumCulled = false;
    bg.renderOrder = -10;
    this.scene.add(bg);
    this.starUni = { uTime: this.uni.uTime, uPx: this.uni.uPx, uStar: { value: new THREE.Color() } };
    {
      const r = rng(3);
      const n = 2200, p = new Float32Array(n * 3), st = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) {
        const d = randDir(r), rad = 25 + r() * 40;
        p.set([d[0] * rad, d[1] * rad, d[2] * rad], i * 3);
        st.set([Math.pow(r(), 3), 0.4 + r() * 1.8], i * 2);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(p, 3));
      g.setAttribute('st', new THREE.BufferAttribute(st, 2));
      this.stars = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: this.starUni, vertexShader: STAR_VERT, fragmentShader: STAR_FRAG, ...additive() }));
      this.stars.frustumCulled = false;
      this.scene.add(this.stars);
    }

    this.initNebula();

    this.composer = new GlowComposer(this.renderer, this.scene, this.camera);

    // labels
    this.labelLayer = document.createElement('div');
    this.labelLayer.className = 'bv-labels';
    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svg.classList.add('bv-leaders');
    this.labelLayer.appendChild(this.svg);
    root.appendChild(this.labelLayer);
    this.labelPool = [];
    this.linePool = [];

    this.mouse = { x: -1e4, y: -1e4, down: null };
    this.hover = -1;
    canvas.addEventListener('pointermove', (e) => {
      const b = canvas.getBoundingClientRect();
      this.mouse.x = e.clientX - b.left;
      this.mouse.y = e.clientY - b.top;
    });
    canvas.addEventListener('pointerleave', () => (this.mouse.x = -1e4));
    canvas.addEventListener('pointerdown', (e) => {
      // Touch has no hover: work out what's under the finger right now, with a bigger target.
      const b = canvas.getBoundingClientRect();
      this.mouse.x = e.clientX - b.left;
      this.mouse.y = e.clientY - b.top;
      this.touch = e.pointerType !== 'mouse';
      this.mouse.down = null;
      this.updateHover();
      this.mouse.down = [e.clientX, e.clientY];
      this.mouse.downHover = this.hover;
    });
    canvas.addEventListener('pointerup', (e) => {
      const d = this.mouse.down;
      this.mouse.down = null;
      if (!d || Math.hypot(e.clientX - d[0], e.clientY - d[1]) > (this.touch ? 12 : 5)) return;
      const i = this.mouse.downHover ?? -1;
      if (i >= 0) this.hooks.onOpen?.(i, e);
      else this.hooks.onBackground?.(e);
    });
    canvas.addEventListener('dblclick', () => {
      if ((this.mouse.downHover ?? -1) < 0) this.resetCamera();
    });

    // Is the person looking at / using the brain right now? If not, draw at 30 fps.
    this.hot = false;
    this.lastInput = 0;
    const poke = () => (this.lastInput = performance.now());
    root.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') this.hot = true; poke(); });
    root.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') this.hot = false; });
    for (const ev of ['pointerdown', 'pointermove', 'wheel', 'keydown']) root.addEventListener(ev, poke, { passive: true });
    this.ro = new ResizeObserver((es) => {
      const r = es[es.length - 1]?.contentRect;
      this.offscreen = !!r && (r.width < 2 || r.height < 2); // hidden tab: nothing to draw
      this.resize();
    });
    this.ro.observe(root);
    this.resize();

    this.themeCur = null;
    this.applyTheme(true);
    this.startQuality();
    this.running = true;
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  // ---- data ---------------------------------------------------------------
  setData(d) {
    this.d = d;
    this.colorOf = new Map();
    const N = d.notes.length;
    this.N = N;
    const body = buildBody(7, 0.7);
    const B = body.kind.length;
    const DUST_BUDGET = Math.max(30000, Math.min(80000, N * 420));
    const w = d.notes.map((n) => 1 + 0.6 * Math.sqrt(n.deg));
    const ws = w.reduce((a, b) => a + b, 0) || 1;
    const dustOf = [];
    let s = 2 * N;
    for (let i = 0; i < N; i++) {
      const c = Math.max(14, Math.round((DUST_BUDGET * w[i]) / ws));
      dustOf.push([s, c]);
      s += c;
    }
    const bodyStart = s;
    const P = s + B;
    this.P = P;
    this.bodyStart = bodyStart;
    this.dustOf = dustOf;
    const owner = new Float32Array(P).fill(-1);
    const kind = new Uint8Array(P);
    const extra = new Float32Array(P);
    for (let i = 0; i < N; i++) {
      owner[i] = i;
      kind[i] = K.ORB;
      extra[i] = Math.min(24, 5 + 2.6 * Math.sqrt(d.notes[i].deg));
      owner[N + i] = i;
      kind[N + i] = K.BEAD;
      const [a, c] = dustOf[i];
      for (let k = a; k < a + c; k++) {
        owner[k] = i;
        kind[k] = K.DUST;
      }
    }
    kind.set(body.kind, bodyStart);
    extra.set(body.path, bodyStart);
    this.kind = kind;
    this.owner = owner;

    this.ctxBase = {
      N, P, notes: d.notes, links: d.links, dustOf, bodyStart, bodyPos: body.pos, areas: d.areas,
      timeRank: d.timeRank, newest: d.newest, oldest: d.oldest, monthStarts: d.monthStarts,
    };
    this.layoutCache = new Map();
    const brain = this.getLayout('brain');

    // per-particle seeds; delay sweeps bottom -> top so the body builds upward
    const r = rng(17);
    const seed = new Float32Array(P * 4);
    let ymin = 1e9, ymax = -1e9;
    for (let k = 0; k < P; k++) {
      ymin = Math.min(ymin, brain.pos[k * 3 + 1]);
      ymax = Math.max(ymax, brain.pos[k * 3 + 1]);
    }
    for (let k = 0; k < P; k++) {
      const yn = (brain.pos[k * 3 + 1] - ymin) / (ymax - ymin || 1);
      seed[k * 4] = Math.min(1, 0.5 * r() + 0.5 * yn);
      seed[k * 4 + 1] = r();
      seed[k * 4 + 2] = k >= bodyStart ? body.phase[k - bodyStart] : r();
      seed[k * 4 + 3] = kind[k];
    }
    this.seed = seed;

    // intro start: a wide nebula the body condenses out of
    const start = new Float32Array(P * 3);
    for (let k = 0; k < P; k++) {
      const dd = randDir(r);
      const rad = 7 + r() * 9;
      start.set([dd[0] * rad, dd[1] * rad * 0.7 + 0.5, dd[2] * rad], k * 3);
    }

    // geometry
    this.disposeGeo();
    const g = new THREE.BufferGeometry();
    this.attr = {
      posA: new THREE.BufferAttribute(start, 3),
      posB: new THREE.BufferAttribute(brain.pos.slice(), 3),
      colA: new THREE.BufferAttribute(new Float32Array(P * 3), 3),
      colB: new THREE.BufferAttribute(new Float32Array(P * 3), 3),
    };
    for (const [k, v] of Object.entries(this.attr)) {
      v.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(k, v);
    }
    g.setAttribute('position', this.attr.posB);
    g.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
    g.setAttribute('noteIdx', new THREE.BufferAttribute(owner, 1));
    g.setAttribute('extra', new THREE.BufferAttribute(extra, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
    // Two draws share these buffers: notes + dust, and the body (skipped when it's
    // hidden). Each one's index lists every 16th dot, then the next 16th, and so on,
    // so drawing just the first part thins the cloud evenly.
    const thin = (from, to, lead) => {
      const ix = new Uint32Array(lead + to - from);
      let q = 0;
      for (; q < lead; q++) ix[q] = q;
      for (let st = 0; st < 16; st++) for (let k = from + ((st * 7) % 16); k < to; k += 16) ix[q++] = k;
      return new THREE.BufferAttribute(ix, 1);
    };
    g.setIndex(thin(2 * N, bodyStart, 2 * N));
    const bg = new THREE.BufferGeometry();
    for (const [k, v] of Object.entries(g.attributes)) bg.setAttribute(k, v);
    bg.setIndex(thin(bodyStart, P, 0));
    const mat = new THREE.ShaderMaterial({ uniforms: this.uni, vertexShader: POINT_VERT, fragmentShader: POINT_FRAG, ...additive() });
    this.points = new THREE.Points(g, mat);
    this.bodyPts = new THREE.Points(bg, mat);
    this.points.frustumCulled = this.bodyPts.frustumCulled = false;
    this.scene.add(this.points, this.bodyPts);
    this.setDots(LEVELS[this.quality].dots);

    this.buildLinks();

    // note state texture: r = emphasis, g = visible, b = flash
    const W = Math.min(1024, Math.max(1, N));
    const H = Math.max(1, Math.ceil(N / W));
    this.stateData = new Uint8Array(W * H * 4);
    this.stateTex = new THREE.DataTexture(this.stateData, W, H, THREE.RGBAFormat);
    this.stateTex.magFilter = this.stateTex.minFilter = THREE.NearestFilter;
    this.uni.uState.value = this.stateTex;
    this.uni.uStateSize.value.set(W, H);
    this.cur = { e: new Float32Array(N), v: new Float32Array(N).fill(0), f: new Float32Array(N) };
    this.filter = null;
    this.keep = null;
    this.timeCut = Infinity;
    this.computeActivity();

    this.orbCur = new Float32Array(N * 3);
    this.colorTarget = this.computeColors();
    this.attr.colB.array.set(this.colorTarget);
    this.attr.colA.array.fill(0);
    this.uni.uColorMix.value = 0;
    this.colorAnim = { t0: this.t, dur: 2.6 };
    this.attr.colA.needsUpdate = this.attr.colB.needsUpdate = true;
    this.writeLinkColors();
    this.neb.dirty = true;

    // intro morph into the brain
    const first = this.getLayout(this.s.form);
    this.A = { pos: start, lay: null, body: 1 };
    this.Bl = { pos: first.pos, lay: first, body: this.s.form === 'brain' ? 1 : 0, id: this.s.form };
    this.uni.uMix.value = 0;
    this.trans = { t0: this.t + 0.15, dur: 3.4, after: () => this.settle(this.s.form) };
    this.mixTarget = null;
    this.camera.position.set(9, 3.5, 15);
    this.camAnim = null;
    this.flyCamera(first.camera, 3.6);
    this.upload(); // fly the dots to the saved form, not always the brain
    this.warmUp();
  }

  // After the intro, quietly precompute every form's layout and compile the Galaxy
  // shaders, one piece per idle moment, so the first switch to a form doesn't stall.
  warmUp() {
    clearTimeout(this.warmTimer);
    const idle = window.requestIdleCallback || ((f) => setTimeout(f, 30));
    const jobs = FORMS.map((f) => () => this.getLayout(f.id));
    jobs.push(() => this.warmNebula());
    const next = () => {
      if (!this.running || !jobs.length) return;
      if (this.trans && !this.hold) { this.warmTimer = setTimeout(next, 400); return; } // never compete with a morph
      jobs.shift()();
      idle(next, { timeout: 1500 });
    };
    // Behind the welcome screen nothing is moving, so get it done there.
    this.warmTimer = setTimeout(next, this.hold ? 900 : 4000);
  }

  warmNebula() {
    const nb = this.neb;
    const g = this.getLayout('galaxy');
    for (let k = 0; k < (g.nebula?.rings.length ?? 0); k++) this.nebulaRing(k);
    const was = nb.group.visible;
    nb.group.visible = true;
    this.renderer.compile(this.scene, this.camera);
    for (const c of nb.clouds) this.renderer.initTexture?.(c.material.map);
    nb.group.visible = was;
  }

  getLayout(id) {
    const key = `${id}|${this.s.clusterBy}|${this.s.spread.toFixed(3)}${id === 'text' ? '|' + (this.shapeKey || '') : ''}`;
    if (!this.layoutCache.has(key)) {
      const ctx = { ...this.ctxBase, spread: this.s.spread, groups: this.groups(), textShape: this.textShape };
      this.layoutCache.set(key, layout(id, ctx));
    }
    return this.layoutCache.get(key);
  }

  groups() {
    const by = this.s.clusterBy === 'area' ? 'area' : 'folder';
    const m = new Map();
    this.d.notes.forEach((n, i) => {
      const k = n[by] || 'Other';
      if (!m.has(k)) m.set(k, { key: k, notes: [] });
      m.get(k).notes.push(i);
    });
    return [...m.values()].sort((a, b) => b.notes.length - a.notes.length || a.key.localeCompare(b.key));
  }

  // Draw this share of the dust and body dots (0..1). Fewer dots are drawn a bit
  // bigger and brighter, so the shape keeps the same weight.
  setDots(f) {
    if (!this.points) return;
    const lead = 2 * this.N, dust = this.bodyStart - lead;
    this.points.geometry.setDrawRange(0, lead + Math.ceil(dust * f));
    this.bodyPts.geometry.setDrawRange(0, Math.ceil((this.P - this.bodyStart) * f));
    this.uni.uDotSize.value = Math.pow(f, -0.15);
    this.uni.uDotGain.value = Math.pow(f, -0.6);
  }

  buildLinks() {
    const L = this.d.links;
    const n = L.length;
    // One instance per link, drawn as LSEG short segments so it can bend into an arc.
    const LSEG = 10;
    const lt = new Float32Array(LSEG * 2);
    for (let q = 0; q < LSEG; q++) {
      lt[q * 2] = q / LSEG;
      lt[q * 2 + 1] = (q + 1) / LSEG;
    }
    const mk = (size) => new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, n) * size), size);
    const g = new THREE.InstancedBufferGeometry();
    g.instanceCount = n;
    this.lAttr = { aA: mk(3), aB: mk(3), bA: mk(3), bB: mk(3), caA: mk(3), caB: mk(3), cbA: mk(3), cbB: mk(3), dd: mk(4), ends: mk(2) };
    L.forEach(([a, b], k) => {
      this.lAttr.dd.array.set([this.seed[a * 4], this.seed[b * 4], this.seed[a * 4 + 1], this.seed[b * 4 + 1]], k * 4);
      this.lAttr.ends.array.set([a, b], k * 2);
    });
    for (const [k, v] of Object.entries(this.lAttr)) g.setAttribute(k, v);
    g.setAttribute('lt', new THREE.BufferAttribute(lt, 1));
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(LSEG * 2 * 3), 3));
    this.lines = new THREE.LineSegments(g, new THREE.ShaderMaterial({ uniforms: this.uni, vertexShader: LINE_VERT, fragmentShader: LINE_FRAG, ...additive() }));
    this.lines.frustumCulled = false;
    this.scene.add(this.lines);

    const m = Math.min(n, 6000);
    const mk2 = (size) => new THREE.BufferAttribute(new Float32Array(m * size), size);
    const pg = new THREE.BufferGeometry();
    this.pAttr = { aA: mk2(3), aB: mk2(3), bA: mk2(3), bB: mk2(3), c1: mk2(3), c2: mk2(3), dd: mk2(4), ends: mk2(2), sp: mk2(2) };
    const r = rng(5);
    for (let k = 0; k < m; k++) {
      const [a, b] = L[k];
      const fw = r() < 0.5;
      const [x, y] = fw ? [a, b] : [b, a];
      this.pAttr.dd.array.set([this.seed[x * 4], this.seed[y * 4], this.seed[x * 4 + 1], this.seed[y * 4 + 1]], k * 4);
      this.pAttr.ends.array.set([x, y], k * 2);
      this.pAttr.sp.array.set([r(), 0.12 + r() * 0.25], k * 2);
    }
    this.pulseLinks = L.slice(0, m).map(([a, b], k) => (this.pAttr.ends.array[k * 2] === a ? [a, b] : [b, a]));
    for (const [k, v] of Object.entries(this.pAttr)) pg.setAttribute(k, v);
    pg.setAttribute('position', this.pAttr.aB);
    this.pulses = new THREE.Points(pg, new THREE.ShaderMaterial({ uniforms: this.uni, vertexShader: PULSE_VERT, fragmentShader: PULSE_FRAG, ...additive() }));
    this.pulses.frustumCulled = false;
    this.scene.add(this.pulses);
  }

  writeLinkTargets() {
    const A = this.A.pos, B = this.Bl.pos;
    const la = this.lAttr;
    this.d.links.forEach(([a, b], k) => {
      la.aA.array.set(A.subarray(a * 3, a * 3 + 3), k * 3);
      la.aB.array.set(B.subarray(a * 3, a * 3 + 3), k * 3);
      la.bA.array.set(A.subarray(b * 3, b * 3 + 3), k * 3);
      la.bB.array.set(B.subarray(b * 3, b * 3 + 3), k * 3);
    });
    la.aA.needsUpdate = la.aB.needsUpdate = la.bA.needsUpdate = la.bB.needsUpdate = true;
    const pa = this.pAttr;
    this.pulseLinks.forEach(([x, y], k) => {
      pa.aA.array.set(A.subarray(x * 3, x * 3 + 3), k * 3);
      pa.aB.array.set(B.subarray(x * 3, x * 3 + 3), k * 3);
      pa.bA.array.set(A.subarray(y * 3, y * 3 + 3), k * 3);
      pa.bB.array.set(B.subarray(y * 3, y * 3 + 3), k * 3);
    });
    pa.aA.needsUpdate = pa.aB.needsUpdate = pa.bA.needsUpdate = pa.bB.needsUpdate = true;
  }

  writeLinkColors() {
    const ca = this.attr.colA.array, cb = this.attr.colB.array;
    const la = this.lAttr, pa = this.pAttr;
    this.d.links.forEach(([a, b], k) => {
      la.caA.array.set(ca.subarray(a * 3, a * 3 + 3), k * 3);
      la.caB.array.set(cb.subarray(a * 3, a * 3 + 3), k * 3);
      la.cbA.array.set(ca.subarray(b * 3, b * 3 + 3), k * 3);
      la.cbB.array.set(cb.subarray(b * 3, b * 3 + 3), k * 3);
    });
    this.pulseLinks.forEach(([x, y], k) => {
      pa.c1.array.set(cb.subarray(x * 3, x * 3 + 3), k * 3);
      pa.c2.array.set(cb.subarray(y * 3, y * 3 + 3), k * 3);
    });
    la.caA.needsUpdate = la.caB.needsUpdate = la.cbA.needsUpdate = la.cbB.needsUpdate = pa.c1.needsUpdate = pa.c2.needsUpdate = true;
  }

  // ---- colours ------------------------------------------------------------
  noteColor(i) {
    const th = THEMES[this.s.theme];
    const n = this.d.notes[i];
    const pal = th.palette;
    const by = this.s.colorBy;
    const uc = this.s.userColor;
    if (by === 'one' && uc !== 'rainbow') return hexToRgb(uc);
    if (by === 'age') return ramp(this.s.theme, this.d.timeRank[i]);
    if (by === 'links') {
      const mx = Math.max(1, this.d.notes[this.d.stats.top[0]]?.deg || 1);
      return ramp(this.s.theme, Math.sqrt(n.deg / mx));
    }
    if (by === 'folder') return hexToRgb(pal[n.folderIdx % pal.length]);
    if (n.area === 'Core') return hexToRgb(pal[8]);
    const idx = n.areaIdx >= 8 ? n.areaIdx + 1 : n.areaIdx;
    return hexToRgb(pal[idx % pal.length]);
  }
  groupColor(key) {
    const id = this.s.clusterBy + '|' + key;
    let c = this.colorOf.get(id);
    if (!c) this.colorOf.set(id, (c = this.findGroupColor(key)));
    return c;
  }
  findGroupColor(key) {
    const by = this.s.clusterBy === 'area' ? 'area' : 'folder';
    const i = this.d.notes.findIndex((n) => n[by] === key || n.area === key);
    return i < 0 ? [1, 1, 1] : this.noteColor(i);
  }
  areaColorHex(name) {
    const i = this.d.notes.findIndex((n) => n.area === name);
    const c = i < 0 ? [1, 1, 1] : this.noteColor(i);
    return '#' + c.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
  }

  computeColors() {
    const th = THEMES[this.s.theme];
    const P = this.P, N = this.N;
    const out = new Float32Array(P * 3);
    const r = rng(23);
    // 145,000 dots: plain numbers and a lookup table here, no arrays per dot, so
    // switching theme doesn't stall a slow CPU. w = how far to wash toward white.
    const put = (k, c, dim, w) => {
      for (let q = 0; q < 3; q++) {
        const v = c[q] * dim;
        out[k * 3 + q] = LIN[Math.max(0, Math.min(4095, ((v + (1 - v) * w) * 4095 + 0.5) | 0))];
      }
    };
    const nc = this.d.notes.map((_, i) => this.noteColor(i));
    const uc = this.s.userColor;
    const bodyBase = uc === 'rainbow' ? hexToRgb(th.body) : lerp3(hexToRgb(uc), [1, 1, 1], 0.18);
    const skin = uc === 'rainbow' ? hexToRgb(th.accent) : bodyBase;
    for (let k = 0; k < N; k++) put(k, nc[k], 1, 0.25);
    for (let k = N; k < 2 * N; k++) put(k, nc[k - N], 1, 0.35);
    for (let k = 2 * N; k < this.bodyStart; k++) {
      const x = r();
      put(k, nc[this.owner[k]], 1, x < 0.05 ? 0.75 : x * x * x * x * 0.45);
    }
    // Match theme: body takes the theme's gradient, flowing from the brain down
    const flow = this.s.matchTheme;
    const bp = this.ctxBase.bodyPos;
    let y0 = 1e9, y1 = -1e9;
    let grad;
    if (flow) {
      for (let j = 1; j < bp.length; j += 3) { y0 = Math.min(y0, bp[j]); y1 = Math.max(y1, bp[j]); }
      // pastel like the brain: wash toward white, dim only a little
      grad = Array.from({ length: 256 }, (_, i) => lerp3(flowColor(this.s.theme, i / 255), [1, 1, 1], 0.4));
    }
    for (let k = this.bodyStart; k < P; k++) {
      const kd = this.kind[k];
      const v = 0.7 + 0.3 * r();
      if (flow) {
        const yt = (y1 - bp[(k - this.bodyStart) * 3 + 1]) / (y1 - y0 || 1) + (r() - 0.5) * 0.08;
        const fc = grad[Math.max(0, Math.min(255, Math.round(yt * 255)))];
        if (kd === K.SPINE) put(k, fc, 1, 0.45);
        else put(k, fc, kd === K.SKIN ? 0.92 : 0.85 + 0.15 * r(), 0);
      } else if (kd === K.SPINE) put(k, bodyBase, 1, 0.55);
      else if (kd === K.SKIN) put(k, skin, 0.8, 0);
      else put(k, bodyBase, v, 0);
    }
    return out;
  }

  recolor(dur = 1.1) {
    if (!this.d) return;
    this.colorOf = new Map();
    const cm = this.uni.uColorMix.value;
    const a = this.attr.colA.array, b = this.attr.colB.array;
    for (let k = 0; k < this.P; k++) {
      const m = sweep(cm, this.seed[k * 4]);
      for (let c = k * 3; c < k * 3 + 3; c++) a[c] += (b[c] - a[c]) * m;
    }
    b.set(this.computeColors());
    this.uni.uColorMix.value = 0;
    this.colorAnim = { t0: this.t, dur };
    this.attr.colA.needsUpdate = this.attr.colB.needsUpdate = true;
    this.writeLinkColors();
    this.neb.dirty = true;
  }

  applyTheme(instant) {
    const th = THEMES[this.s.theme];
    this.themeTarget = { bg0: lin(hexToRgb(th.bg[0])), bg1: lin(hexToRgb(th.bg[1])), star: lin(hexToRgb(th.stars)) };
    if (instant || !this.themeCur) this.themeCur = JSON.parse(JSON.stringify(this.themeTarget));
    this.root.style.setProperty('--bv-accent', th.accent);
    this.root.style.setProperty('--bv-accent2', th.swatch[1]);
    this.root.style.setProperty('--bv-accent3', th.swatch[2]);
    this.root.dataset.theme = this.s.theme;
    this.neb.dirty = true;
    this.recolor(1.4);
  }

  // ---- nebula (galaxy form) -----------------------------------------------
  initNebula() {
    const nb = (this.neb = { group: new THREE.Group(), rings: [], ringCol: new Map(), dirty: true, sig: '' });
    this.scene.add(nb.group);
    nb.coreU = { uColor: { value: new THREE.Color() }, uTime: this.uni.uTime, uOp: { value: 0 } };
    nb.core = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ vertexShader: CORE_VERT, fragmentShader: CORE_FRAG, uniforms: nb.coreU, ...additive() }));
    nb.core.frustumCulled = false;
    nb.core.renderOrder = 10;
    nb.group.add(nb.core);
    const tex = [17, 18, 19].map(cloudTex);
    const r = rng(29);
    nb.clouds = [];
    for (let k = 0; k < 7; k++) {
      const m = new THREE.SpriteMaterial({ map: tex[k % 3], transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, opacity: 0, rotation: r() * 6.283 });
      const sp = new THREE.Sprite(m);
      sp.renderOrder = -1;
      sp.frustumCulled = false;
      sp.userData = { a: (k / 7) * 6.283 + r() * 0.6, rk: 1.05 + r() * 0.9, yk: r() - 0.5, sk: 1.3 + r() * 1.1, hue: [0, 0.07, 0.14][k % 3], spin: (r() - 0.5) * 0.03, op: 0.04 + r() * 0.04 };
      nb.group.add(sp);
      nb.clouds.push(sp);
    }
    nb.accent = new THREE.Color();
    nb.group.visible = false;
  }

  // One ring object (orbit line + comet) per group, made on demand.
  nebulaRing(k) {
    const nb = this.neb;
    while (nb.rings.length <= k) {
      const i = nb.rings.length;
      const lg = new THREE.BufferGeometry();
      lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(RING_PTS * 3), 3));
      const line = new THREE.LineLoop(lg, new THREE.LineBasicMaterial({ transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }));
      const cg = new THREE.BufferGeometry();
      cg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(COMET_LEN * 3), 3));
      cg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(COMET_LEN * 3), 3));
      const comet = new THREE.Line(cg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }));
      line.frustumCulled = comet.frustumCulled = false;
      nb.group.add(line, comet);
      const r = rng(100 + i);
      nb.rings.push({ line, comet, pts: lg.attributes.position.array, ph: r(), sp: (0.025 + r() * 0.05) * (r() < 0.5 ? -1 : 1), col: null, sig: '' });
    }
    return nb.rings[k];
  }

  updateNebula(dt) {
    const nb = this.neb;
    const la = this.A?.lay?.nebula, lb = this.Bl?.lay?.nebula;
    const e = ease(this.uni.uMix.value);
    const w = this.d ? (la ? 1 : 0) + ((lb ? 1 : 0) - (la ? 1 : 0)) * e : 0;
    this.uni.uCurve.value = w;
    nb.group.visible = w > 0.002;
    if (!nb.group.visible) return;
    // rings glide between two galaxy layouts (spread changes); otherwise use the one showing
    let src = lb || la;
    if (la && lb && la !== lb && la.rings.length === lb.rings.length && la.rings.every((q, i) => q.key === lb.rings[i].key)) {
      const L = (x, y) => x + (y - x) * e;
      src = { M: L(la.M, lb.M), core: L(la.core, lb.core), rings: la.rings.map((q, i) => ({ key: q.key, R: L(q.R, lb.rings[i].R), ex: L(q.ex, lb.rings[i].ex), ez: L(q.ez, lb.rings[i].ez) })) };
    }
    const kc = 1 - Math.exp(-dt * 3);
    if (nb.dirty) {
      nb.dirty = false;
      const th = THEMES[this.s.theme];
      const first = !nb.accentT;
      nb.accentT = new THREE.Color().setRGB(...hexToRgb(th.accent), THREE.SRGBColorSpace);
      if (first) nb.accent.copy(nb.accentT);
      for (const [key, c] of nb.ringCol) c.t = this.nebulaSoft(key);
    }
    nb.accent.lerp(nb.accentT, kc);
    const dim = (1 - 0.8 * this.uni.uFocus.value) * this.uni.uBright.value;
    const t = this.t;

    // core star: always faces the camera
    nb.core.quaternion.copy(this.camera.quaternion);
    nb.core.scale.setScalar(src.core * (1 + Math.sin(t * 1.3) * 0.012));
    nb.coreU.uColor.value.copy(nb.accent);
    nb.coreU.uOp.value = w * this.uni.uBright.value;

    // clouds, tinted from the theme accent the way Nebula tints from its colour
    const hsl = {};
    nb.accent.getHSL(hsl);
    for (const c of nb.clouds) {
      const u = c.userData, M = src.M;
      c.position.set(Math.cos(u.a) * M * u.rk, u.yk * M * 0.9, Math.sin(u.a) * M * u.rk);
      c.scale.setScalar(M * u.sk);
      c.material.rotation += u.spin * dt;
      c.material.color.setHSL((hsl.h + u.hue + 1) % 1, hsl.s * 0.7, Math.min(0.4, hsl.l * 0.6 + 0.05) * (0.35 + 0.65 * hsl.s));
      c.material.opacity = u.op * w;
    }

    // rings + comets
    src.rings.forEach((q, k) => {
      const ring = this.nebulaRing(k);
      ring.line.visible = ring.comet.visible = true;
      const sig = `${q.R.toFixed(4)}|${q.ex.toFixed(4)}|${q.ez.toFixed(4)}`;
      if (ring.sig !== sig) {
        ring.sig = sig;
        for (let p = 0; p < RING_PTS; p++) ringPoint(q.R, q.ex, q.ez, (p / RING_PTS) * Math.PI * 2, ring.pts, p * 3);
        ring.line.geometry.attributes.position.needsUpdate = true;
      }
      let rc = nb.ringCol.get(q.key);
      if (!rc) {
        const c = this.nebulaSoft(q.key);
        rc = { c: c.clone(), t: c };
        nb.ringCol.set(q.key, rc);
      }
      rc.c.lerp(rc.t, kc);
      ring.line.material.color.copy(rc.c);
      ring.line.material.opacity = 0.2 * w * dim;
      ring.ph = (ring.ph + ring.sp * dt + 1) % 1;
      const head = Math.floor(ring.ph * RING_PTS), dir = ring.sp > 0 ? 1 : -1;
      const cp = ring.comet.geometry.attributes.position.array, cc = ring.comet.geometry.attributes.color.array;
      for (let m = 0; m < COMET_LEN; m++) {
        const j = (((head - m * dir) % RING_PTS) + RING_PTS) % RING_PTS;
        cp[m * 3] = ring.pts[j * 3];
        cp[m * 3 + 1] = ring.pts[j * 3 + 1];
        cp[m * 3 + 2] = ring.pts[j * 3 + 2];
        const b = Math.pow(1 - m / COMET_LEN, 2) * 1.3 * w * dim, hd = m < 2 ? 0.5 * w * dim : 0;
        cc[m * 3] = Math.min(1, rc.c.r * b + hd);
        cc[m * 3 + 1] = Math.min(1, rc.c.g * b + hd);
        cc[m * 3 + 2] = Math.min(1, rc.c.b * b + hd);
      }
      ring.comet.geometry.attributes.position.needsUpdate = ring.comet.geometry.attributes.color.needsUpdate = true;
    });
    for (let k = src.rings.length; k < nb.rings.length; k++) nb.rings[k].line.visible = nb.rings[k].comet.visible = false;
  }
  // Nebula's ring colour: near-white with a soft tint of the group's colour.
  nebulaSoft(key) {
    const g = this.d ? this.groupColor(key) : [1, 1, 1];
    const c = new THREE.Color().setRGB(g[0], g[1], g[2], THREE.SRGBColorSpace);
    return new THREE.Color(1, 1, 1).lerp(c, 0.3);
  }

  // ---- morphing -----------------------------------------------------------
  // Current per-particle positions, matching the shader exactly.
  snapshot() {
    const A = this.A.pos, B = this.Bl.pos, P = this.P, sd = this.seed;
    const mix = this.uni.uMix.value;
    if (mix === 0) return A; // at rest, every dot is exactly where its form put it
    if (mix === 1) return B;
    const out = new Float32Array(P * 3);
    for (let k = 0; k < P; k++) {
      const e = ease(Math.min(1, Math.max(0, (mix - sd[k * 4] * STAGGER) / (1 - STAGGER))));
      const ph = sd[k * 4 + 1];
      const f = Math.sin(e * Math.PI) * FLY;
      out[k * 3] = A[k * 3] + (B[k * 3] - A[k * 3]) * e + f * Math.sin(ph * 40);
      out[k * 3 + 1] = A[k * 3 + 1] + (B[k * 3 + 1] - A[k * 3 + 1]) * e + f * Math.cos(ph * 31);
      out[k * 3 + 2] = A[k * 3 + 2] + (B[k * 3 + 2] - A[k * 3 + 2]) * e + f * Math.sin(ph * 17);
    }
    return out;
  }
  bodyVis() {
    return this.A.body + (this.Bl.body - this.A.body) * ease(this.uni.uMix.value);
  }
  shownLayout() {
    return this.uni.uMix.value < 0.5 ? this.A.lay : this.Bl.lay;
  }

  // Animate from wherever we are now to form `id`.
  morphTo(id, dur = 2.3) {
    if (!this.d) return;
    const target = this.getLayout(id);
    const snap = this.snapshot();
    const shown = this.shownLayout();
    const bv = this.bodyVis();
    this.A = { pos: snap, lay: shown, body: bv };
    this.Bl = { pos: target.pos, lay: target, body: id === 'brain' ? 1 : 0, id };
    this.uni.uMix.value = 0;
    this.mixTarget = null;
    this.upload();
    this.trans = { t0: this.t, dur, after: () => this.settle(id) };
    this.flyCamera(target.camera, dur * 0.95, !!target.faceCamera);
  }

  // After a morph: A = brain, B = the alternate layout, so the slider works.
  settle(form) {
    const brain = this.getLayout('brain');
    const alt = form === 'brain' ? this.s.lastLayout : form;
    const lay = this.getLayout(alt);
    this.A = { pos: brain.pos, lay: brain, body: 1 };
    this.Bl = { pos: lay.pos, lay, body: 0, id: alt };
    this.uni.uMix.value = form === 'brain' ? 0 : 1;
    this.upload();
    this.hooks.onSettle?.();
  }

  upload() {
    this.attr.posA.array.set(this.A.pos);
    this.attr.posB.array.set(this.Bl.pos);
    this.attr.posA.needsUpdate = this.attr.posB.needsUpdate = true;
    this.writeLinkTargets();
  }

  // Hold the opening animation (behind the welcome screen) until v = false.
  holdIntro(v) {
    this.hold = v;
  }

  // Slider: 0 = brain, 1 = layout.
  setMix(v) {
    if (this.trans) {
      this.trans.after?.();
      this.trans = null;
    }
    this.mixTarget = v;
    // camera follows the slider: blend the two forms' framing
    const a = this.A.lay?.camera, b = this.Bl.lay?.camera;
    if (a && b) {
      const e = ease(v);
      const L = (x, y) => x + (y - x) * e;
      const face = !!(v > 0.5 ? this.Bl.lay : this.A.lay).faceCamera;
      const az = face ? (v > 0.5 ? b : a).azimuth : undefined;
      this.flyCamera({ target: a.target.map((q, i) => L(q, b.target[i])), dist: L(a.dist, b.dist), polar: L(a.polar ?? 1.45, b.polar ?? 1.45), azimuth: az }, 0.7, face);
    }
  }

  relayout(dur = 1.2) {
    // spread / grouping changed: rebuild layouts and glide to them
    this.layoutCache.clear();
    const form = this.s.form;
    if (form === 'brain' && this.uni.uMix.value < 0.01) {
      this.settle('brain');
      return;
    }
    this.morphTo(form === 'brain' ? this.s.lastLayout : form, dur);
    const after = this.trans.after;
    this.trans.after = () => {
      after();
      if (form === 'brain') this.setMix(this.s.mix);
    };
  }

  flyCamera(cam, dur, face) {
    const off = this.camera.position.clone().sub(this.controls.target);
    const sph = new THREE.Spherical().setFromVector3(off);
    let theta1 = sph.theta;
    if (cam.azimuth !== undefined) {
      theta1 = cam.azimuth;
      while (theta1 - sph.theta > Math.PI) theta1 -= Math.PI * 2;
      while (theta1 - sph.theta < -Math.PI) theta1 += Math.PI * 2;
    }
    this.camAnim = {
      t0: this.t, dur,
      from: { target: this.controls.target.clone(), r: sph.radius, phi: sph.phi, theta: sph.theta },
      to: { target: new THREE.Vector3(...cam.target), r: cam.dist * this.fit(), phi: cam.polar ?? 1.45, theta: theta1 },
    };
    this.faceCamera = face ?? !!this.getLayout(this.s.form).faceCamera;
    this.swayBase = undefined;
  }
  fit() {
    // pull back on tall/narrow panes so the whole form fits
    const a = this.camera.aspect || 1;
    return a < 1.15 ? Math.min(1.9, 1.15 / a) : 1;
  }
  resetCamera() {
    const lay = this.shownLayout() || this.getLayout(this.s.form);
    this.flyCamera(lay.camera, 1.4, !!lay.faceCamera);
  }
  focusNote(i) {
    if (!this.d) return;
    const p = this.orbCur.subarray(i * 3, i * 3 + 3);
    const off = this.camera.position.clone().sub(this.controls.target);
    const sph = new THREE.Spherical().setFromVector3(off);
    this.camAnim = {
      t0: this.t, dur: 1.4,
      from: { target: this.controls.target.clone(), r: sph.radius, phi: sph.phi, theta: sph.theta },
      to: { target: new THREE.Vector3(p[0], p[1], p[2]), r: Math.min(sph.radius, 5.5), phi: sph.phi, theta: sph.theta },
    };
    this.userTouch = this.t + 4; // hold still a moment after landing
  }

  setPinned(i) {
    this.pinned = i ?? -1;
  }
  // Glide toward a note without losing the overall form.
  peek(i) {
    if (!this.d || i < 0) return;
    const p = this.orbCur.subarray(i * 3, i * 3 + 3);
    const off = this.camera.position.clone().sub(this.controls.target);
    const sph = new THREE.Spherical().setFromVector3(off);
    // Always measured from the form's home framing, so clicking note after note
    // doesn't keep zooming in.
    const home = (this.shownLayout() || this.getLayout(this.s.form)).camera;
    const tg = new THREE.Vector3(...home.target).lerp(new THREE.Vector3(p[0], p[1], p[2]), 0.55);
    // Swaying forms return to their fixed home angle, so the sway never drifts.
    let phi = sph.phi, theta = sph.theta;
    if (this.faceCamera && home.azimuth !== undefined) {
      phi = home.polar ?? 1.45;
      theta = home.azimuth;
      while (theta - sph.theta > Math.PI) theta -= Math.PI * 2;
      while (theta - sph.theta < -Math.PI) theta += Math.PI * 2;
    }
    this.camAnim = {
      t0: this.t, dur: 1.3,
      from: { target: this.controls.target.clone(), r: sph.radius, phi: sph.phi, theta: sph.theta },
      to: { target: tg, r: Math.max(4.5, home.dist * this.fit() * 0.78), phi, theta },
    };
  }

  // New words for the Text form; if it's on screen, morph into them.
  setTextShape(mask, key) {
    this.textShape = makeShape('text', mask);
    this.shapeKey = key;
    if (!this.d || this.trans) return;
    if (this.s.form === 'text') this.morphTo('text', 1.8);
    else if (this.s.form === 'brain' && this.s.lastLayout === 'text') {
      this.settle('brain');
      this.setMix(this.s.mix);
    }
  }

  // ---- filters / time -----------------------------------------------------
  setFilter(set) {
    this.filter = set && set.size ? set : null;
  }
  setTimeCut(t) {
    this.timeCut = t;
  }
  // Filters hide notes outright (they fade out, links with them); null shows all.
  setKeep(set) {
    this.keep = set;
  }
  // 1 = edited just now, fading to 0 over about three weeks.
  computeActivity() {
    if (!this.d) return;
    const now = Date.now();
    this.act = new Float32Array(this.N);
    this.d.notes.forEach((n, i) => {
      const days = (now - (n.mtime ?? n.time)) / 864e5;
      this.act[i] = days < 0 ? 1 : days > 21 ? 0 : Math.exp(-days / 3.5);
    });
  }
  flash(i) {
    if (this.cur) this.cur.f[i] = 1;
    this.stateDirty = true;
  }
  // A note is being edited right now: full glow.
  glow(i) {
    if (this.act) this.act[i] = 1;
    this.stateDirty = true;
  }

  // ---- frame --------------------------------------------------------------
  resize() {
    const w = this.root.clientWidth || 1, h = this.root.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.w = w;
    this.h = h;
    this.bgUni.uRes.value.set(w, h);
    this.uni.uPx.value = this.renderer.getPixelRatio() * Math.max(0.6, h / 950);
    this.applyView(true);
    this.hooks.onResize?.();
  }

  // Panels cover the sides: shift the projection so the form sits in the middle
  // of the open space, and shrink a little when that space gets narrow.
  setInsets(l, r, instant = false) {
    this.inset = { l, r };
    if (!this.insetCur || instant) this.insetCur = { l, r };
  }
  applyView(force = false, dt = 0) {
    if (!this.inset || !this.w) return;
    const c = this.insetCur, t = this.inset;
    const k = force && dt === 0 ? 0 : 1 - Math.exp(-dt * 6);
    if (k) {
      c.l += (t.l - c.l) * k;
      c.r += (t.r - c.r) * k;
      if (Math.abs(t.l - c.l) < 0.3 && Math.abs(t.r - c.r) < 0.3) { c.l = t.l; c.r = t.r; }
    }
    const W = this.w, H = this.h;
    const dx = (c.l - c.r) / 2;
    const free = Math.max(1, W - c.l - c.r);
    const zoom = Math.min(1, Math.max(0.55, free / (W * 0.6)));
    if (!force && this._vx === dx && this._vz === zoom) return;
    this._vx = dx;
    this._vz = zoom;
    this.camera.setViewOffset(W, H, -dx, 0, W, H);
    this.camera.zoom = zoom;
    this.camera.updateProjectionMatrix();
  }

  loop(now) {
    if (!this.running) return;
    requestAnimationFrame(this.loop);
    if (this.paused || this.offscreen || document.hidden) return (this.last = 0);
    // 120/144 Hz screens: draw at most ~75 times a second. Looks the same, half the work.
    // In the background (mouse elsewhere, typing in a note): ~30 fps, so a fanless
    // laptop stays cool and the rest of Obsidian stays smooth.
    const busy = !this.hold && (this.hot || now - this.lastInput < 4000 || this.camAnim || this.trans || this.rec || this.root.classList.contains('bv-lapse-on') || this.root.contains(document.activeElement));
    if (this.last && now - this.last < (busy ? 13 : 30)) return;
    if (!busy && this.gov) { this.gov.t0 = now; this.gov.n = 0; } // only judge smoothness while it's in use
    this.govern(now);
    this.last = now;
    const dt = Math.min(0.05, this.clock.getDelta());
    this.t += dt;
    this.frame(dt);
  }

  // Auto quality: aim for 60 fps on whatever this device is.
  //  - Start from what worked here last time, or a guess from the hardware.
  //  - Once the brain is on screen, time real frames (the true GPU cost) and step
  //    up or down until a frame fits with room to spare.
  //  - Then keep watching. If frames keep arriving late (a laptop heating up),
  //    step down; if that didn't help, the GPU wasn't the problem, so step back.
  startQuality() {
    const gl = this.renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    this.gpu = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    let q = 0;
    const weak = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4;
    if (/swiftshader|llvmpipe|basic render|software/i.test(this.gpu)) q = 5;
    else if (weak) q = 3;
    else if (this.lite) q = 2;
    try {
      const was = JSON.parse(localStorage.getItem('neuralux-quality'));
      if (was?.gpu === this.gpu && LEVELS[was.q]) q = was.q;
    } catch { /* storage blocked */ }
    this.autoQ = q;
    this.applyQuality();
  }
  // The Quality setting changed (or first run).
  applyQuality() {
    const fixed = FIXED[this.s.quality];
    this.gov = null;
    this.setQuality(fixed ?? this.autoQ);
  }
  govern(now) {
    const g = this.gov || (this.gov = { t0: now, n: 0, late: 0, bad: 0, test: now + 2500, tests: 0, up: true });
    if (!this.d || FIXED[this.s.quality] !== undefined) return;
    const learn = (q) => {
      this.setQuality(q);
      this.autoQ = q;
      try { localStorage.setItem('neuralux-quality', JSON.stringify({ gpu: this.gpu, q })); } catch { /* storage blocked */ }
    };
    const max = LEVELS.length - 1;
    // Crawling already (say during the intro)? Test right away instead of waiting.
    // Only a test can lower quality: slow frames alone may just be a throttled tab.
    let soon = false;
    if (this.last && !this.rec && !this.hold) {
      g.late = now - this.last > 45 ? g.late + 1 : Math.max(0, g.late - 1);
      soon = g.late >= 8 && now > (g.soonAt || 0);
      if (soon) { g.late = 0; g.soonAt = now + (g.wait = (g.wait || 2500) * 2); g.test ||= now; }
    }
    if (soon || (g.test && now > g.test && !this.trans && !this.rec)) {
      const ms = this.gpuCost();
      g.test = now + 400;
      if (++g.tests > 10) g.test = 0;
      else if (ms > 9 && this.quality < max) {
        if (!soon) g.up = false; // found the ceiling
        learn(Math.min(max, this.quality + (ms > 24 ? 2 : 1)));
      } else if (ms < 6 && this.quality > 0 && g.up) learn(this.quality - 1);
      else { g.test = 0; learn(this.quality); }
      return Object.assign(g, { t0: now + 1, n: 0, late: 0 });
    }
    if (g.test || g.lock || !this.last || this.rec || this.trans) return Object.assign(g, { t0: now, n: 0 });
    g.n++;
    if (now - g.t0 < 2000) return;
    const gap = (now - g.t0) / g.n;
    Object.assign(g, { t0: now, n: 0, bad: gap > 19.5 ? g.bad + 1 : 0, gap });
    if (g.bad < 3) return;
    g.bad = 0;
    if (g.from !== undefined && gap > g.fromGap * 0.93) {
      learn(g.from);
      g.lock = true;
    } else if (this.quality < max) {
      Object.assign(g, { from: this.quality, fromGap: gap });
      learn(this.quality + 1);
    }
  }
  // Milliseconds of GPU work per frame, waiting for each batch to finish. Slow
  // devices get one frame, so the check itself never causes a visible hitch.
  gpuCost() {
    const gl = this.renderer.getContext(), px = new Uint8Array(4);
    const run = (k) => {
      const t = performance.now();
      for (let i = 0; i < k; i++) this.composer.render();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return (performance.now() - t) / k;
    };
    run(1);
    const one = Math.min(run(1), run(1));
    return one > 20 ? one : Math.min(run(4), run(4));
  }
  setQuality(q) {
    this.quality = q;
    const L = LEVELS[q], pr = Math.min(this.prMax, L.pr);
    this.setDots(L.dots);
    this.renderer.setPixelRatio(pr);
    this.root.classList.toggle('bv-lite', q >= 2);
    this.resize();
  }

  frame(dt) {
    const u = this.uni, s = this.s;
    u.uTime.value = this.t;
    u.uSize.value = s.pointSize;
    u.uBright.value = s.brightness;
    u.uGlow.value = s.glow;
    this.composer.set(0.55 * s.glow, 0.5 + 0.15 * s.glow);

    const tc = this.themeCur, tt = this.themeTarget;
    const k = 1 - Math.exp(-dt * 3);
    for (const key of ['bg0', 'bg1', 'star']) for (let a = 0; a < 3; a++) tc[key][a] += (tt[key][a] - tc[key][a]) * k;
    this.bgUni.uBg0.value.setRGB(...tc.bg0);
    this.bgUni.uBg1.value.setRGB(...tc.bg1);
    this.starUni.uStar.value.setRGB(...tc.star);

    if (!this.d) {
      this.composer.render();
      return;
    }

    if (this.colorAnim) {
      const p = Math.min(1, (this.t - this.colorAnim.t0) / this.colorAnim.dur);
      u.uColorMix.value = p; // each dot eases on its own (sweep)
      if (p >= 1) this.colorAnim = null;
    }
    if (this.hold) {
      // Welcome screen is up: keep the intro waiting at its first frame.
      if (this.trans) this.trans.t0 = this.t + 0.15;
      if (this.camAnim) this.camAnim.t0 = this.t;
      if (this.colorAnim) this.colorAnim.t0 = this.t;
    }
    if (this.trans) {
      const p = (this.t - this.trans.t0) / this.trans.dur;
      u.uMix.value = Math.max(0, Math.min(1, p));
      if (p >= 1) {
        const a = this.trans.after;
        this.trans = null;
        a?.();
      }
    } else if (this.mixTarget !== null) {
      u.uMix.value += (this.mixTarget - u.uMix.value) * (1 - Math.exp(-dt * 5));
    }

    const want = (v, tgt, rate) => v + (tgt - v) * (1 - Math.exp(-dt * rate));
    this.bodyShow = want(this.bodyShow ?? 1, s.showBody ? 1 : 0, 4);
    this.notesShow = want(this.notesShow ?? 1, s.showNotes ? 1 : 0, 4);
    u.uBodyVis.value = this.bodyVis() * this.bodyShow;
    this.bodyPts.visible = u.uBodyVis.value > 0.002;
    u.uDust.value = 1 + 0.9 * (1 - this.bodyVis());
    u.uNotesVis.value = this.notesShow;
    this.actShow = want(this.actShow ?? 0, s.activity === false ? 0 : 1, 3);
    u.uAct.value = this.actShow;
    const la = (this.A.lay?.linkAlpha ?? 0) + ((this.Bl.lay?.linkAlpha ?? 0) - (this.A.lay?.linkAlpha ?? 0)) * ease(u.uMix.value);
    const dens = Math.min(1, 2.4 / Math.max(1, this.d.stats.avg));
    this.linkShow = want(this.linkShow ?? 0, Math.min(0.85, la * (s.allLinks ? 3 : dens)), 3);
    u.uLinkAlpha.value = this.linkShow * (this.A.lay ? 1 : ease(u.uMix.value));

    this.applyView(false, dt);
    this.updateCamera(dt);
    this.updateOrbs();
    this.updateHover();
    this.updateState(dt);
    this.updateNebula(dt);
    this.composer.render();
    this.updateLabels();
  }

  updateCamera(dt) {
    const c = this.controls;
    if (this.camAnim) {
      const a = this.camAnim;
      const p = Math.min(1, (this.t - a.t0) / a.dur);
      const e = ease(p);
      c.target.lerpVectors(a.from.target, a.to.target, e);
      const sph = new THREE.Spherical(
        a.from.r + (a.to.r - a.from.r) * e,
        a.from.phi + (a.to.phi - a.from.phi) * e,
        a.from.theta + (a.to.theta - a.from.theta) * e,
      );
      if (this.s.turning && !this.faceCamera && a.to.theta === a.from.theta) {
        a.from.theta += dt * 0.1 * this.s.speed;
        a.to.theta += dt * 0.1 * this.s.speed;
      }
      this.camera.position.setFromSpherical(sph).add(c.target);
      if (p >= 1) {
        this.camAnim = null;
        this.swayBase = sph.theta;
        this.swayT = this.t;
      }
    } else if (this.s.turning && !this.mouse.down && this.t - (this.userTouch ?? -99) > 2.5) {
      const off = this.camera.position.clone().sub(c.target);
      const sph = new THREE.Spherical().setFromVector3(off);
      if (this.faceCamera) {
        if (this.swayBase === undefined || this.userTouch > this.swayT) {
          this.swayBase = sph.theta;
          this.swayT = this.t;
        }
        const tt = (this.t - this.swayT) * 0.22 * this.s.speed;
        sph.theta = this.swayBase + 0.32 * Math.sin(tt) * Math.min(1, tt);
      } else {
        sph.theta += dt * 0.1 * this.s.speed;
      }
      this.camera.position.setFromSpherical(sph).add(c.target);
    }
    c.update();
  }

  updateOrbs() {
    const N = this.N, A = this.A.pos, B = this.Bl.pos, sd = this.seed, o = this.orbCur;
    const mix = this.uni.uMix.value;
    if (this._om === mix && this._oa === A && this._ob === B && this._oo === o) return; // nothing moved
    Object.assign(this, { _om: mix, _oa: A, _ob: B, _oo: o });
    for (let i = 0; i < N; i++) {
      const e = ease(Math.min(1, Math.max(0, (mix - sd[i * 4] * STAGGER) / (1 - STAGGER))));
      const f = Math.sin(e * Math.PI) * FLY, ph = sd[i * 4 + 1];
      o[i * 3] = A[i * 3] + (B[i * 3] - A[i * 3]) * e + f * Math.sin(ph * 40);
      o[i * 3 + 1] = A[i * 3 + 1] + (B[i * 3 + 1] - A[i * 3 + 1]) * e + f * Math.cos(ph * 31);
      o[i * 3 + 2] = A[i * 3 + 2] + (B[i * 3 + 2] - A[i * 3 + 2]) * e + f * Math.sin(ph * 17);
    }
  }

  project(p, out) {
    const v = this._v || (this._v = new THREE.Vector3());
    v.set(p[0], p[1], p[2]).project(this.camera);
    out[0] = (v.x * 0.5 + 0.5) * this.w;
    out[1] = (-v.y * 0.5 + 0.5) * this.h;
    out[2] = v.z;
    return out;
  }

  updateHover() {
    const mx = this.mouse.x, my = this.mouse.y;
    let best = -1, bd = this.touch ? 30 * 30 : 15 * 15;
    if (this.mouse.down) return;
    if (mx > -1e3 && this.s.showNotes) {
      const o = this.orbCur, vis = this.cur.v, W = this.w / 2, H = this.h / 2;
      const m = (this._pv || (this._pv = new THREE.Matrix4())).multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse).elements;
      for (let i = 0, k = 0; i < this.N; i++, k += 3) {
        if (vis[i] < 0.5) continue;
        const x = o[k], y = o[k + 1], z = o[k + 2];
        const w = m[3] * x + m[7] * y + m[11] * z + m[15];
        if (w <= 0) continue; // behind the camera
        const dx = ((m[0] * x + m[4] * y + m[8] * z + m[12]) / w + 1) * W - mx;
        const dy = (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w) * H - my;
        const d = dx * dx + dy * dy;
        if (d < bd) { bd = d; best = i; }
      }
    }
    if (best !== this.hover) {
      this.hover = best;
      this.canvas.style.cursor = best >= 0 ? 'pointer' : '';
    }
    if (best >= 0) {
      const q = this.project(this.orbCur.subarray(best * 3, best * 3 + 3), [0, 0, 0]);
      this.hooks.onHover?.(best, q[0], q[1]);
    } else this.hooks.onHover?.(-1);
  }

  updateState(dt) {
    const N = this.N, cv = this.cur, sdat = this.stateData;
    const h = this.hover >= 0 ? this.hover : this.pinned ?? -1;
    const f = this.filter;
    const k = 1 - Math.exp(-dt * 7);
    const tgt = h >= 0 ? (f ? 1 : 0.75) : f ? 1 : 0;
    this.uni.uFocus.value += (tgt - this.uni.uFocus.value) * k;
    // Every fade has landed and nothing new was asked for: leave the texture alone.
    const w = this._want || (this._want = {});
    const same = w.h === h && w.f === f && w.t === this.timeCut && w.k === this.keep && w.cv === cv && w.act === this.act;
    if (same && this.still && !this.stateDirty) return;
    if (w.h !== h || !w.nb) w.nb = h >= 0 ? new Set(this.d.neighbors[h]) : null;
    Object.assign(w, { h, f, t: this.timeCut, k: this.keep, cv, act: this.act });
    this.stateDirty = false;
    const nb = w.nb, kf = Math.exp(-dt * 2.2);
    let far = 0;
    const kv = 1 - Math.exp(-dt * 4);
    for (let i = 0; i < N; i++) {
      let e = 0;
      if (h >= 0) e = i === h ? 1 : nb.has(i) ? 0.8 : f && f.has(i) ? 0.35 : 0;
      else if (f) e = f.has(i) ? 1 : 0;
      cv.e[i] += (e - cv.e[i]) * k;
      const vis = this.d.notes[i].time <= this.timeCut && (!this.keep || this.keep.has(i)) ? 1 : 0;
      cv.v[i] += (vis - cv.v[i]) * kv;
      cv.f[i] *= kf;
      far = Math.max(far, Math.abs(e - cv.e[i]), Math.abs(vis - cv.v[i]), cv.f[i]);
      sdat[i * 4] = cv.e[i] * 255;
      sdat[i * 4 + 1] = cv.v[i] * 255;
      sdat[i * 4 + 2] = cv.f[i] * 255;
      sdat[i * 4 + 3] = this.act[i] * 255;
    }
    this.stateTex.needsUpdate = true;
    this.still = far < 0.002;
  }

  // ---- labels -------------------------------------------------------------
  updateLabels() {
    const lay = this.shownLayout();
    const mix = this.uni.uMix.value;
    const fade = this.s.showLabels && lay ? smooth(Math.min(1, Math.abs(mix - 0.5) * 2.2)) * (this.trans && !this.A.lay ? 0 : 1) : 0;
    const anchors = lay ? lay.anchors : [];
    const pool = this.labelPool, lines = this.linePool;
    while (pool.length < anchors.length) {
      const el = document.createElement('div');
      el.className = 'bv-label';
      el.innerHTML = '<i></i><b></b><span></span>';
      this.labelLayer.appendChild(el);
      pool.push(el);
    }
    while (lines.length < anchors.length) {
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      this.svg.appendChild(p);
      lines.push(p);
    }
    if (fade === 0 && this._lf === 0 && this._ln === anchors.length) return; // all hidden already
    this._lf = fade;
    this._ln = anchors.length;
    const q = [0, 0, 0];
    const cen = lay?.labelCenter ? this.project(lay.labelCenter, [0, 0, 0]) : null;
    const cenDepth = lay?.labelCenter ? this.depthOf(lay.labelCenter) : 0;
    const placed = [];
    anchors.forEach((a, i) => {
      const el = pool[i], ln = lines[i];
      if (el._key !== a.text) {
        el._key = a.text;
        el.className = 'bv-label' + (a.tick ? ' bv-tick' : '');
        el.children[1].textContent = a.text;
        const count = a.count ?? (a.group ? this.groupCount(a.group, a.area) : null);
        el.children[2].textContent = count ?? '';
      }
      const col = a.group ? this.groupColor(a.group) : null;
      if (col && !a.tick) {
        const css = `rgb(${col.map((v) => Math.round(v * 255)).join(',')})`;
        if (el._col !== css) {
          el._col = css;
          el.children[0].style.background = css;
          el.style.setProperty('--c', css);
        }
      }
      this.project(a.pos, q);
      let x = q[0], y = q[1];
      let op = fade * (q[2] > 1 ? 0 : 1);
      if (a.leader && cen) {
        let dx = q[0] - cen[0], dy = q[1] - cen[1];
        const l = Math.hypot(dx, dy) || 1;
        dx /= l;
        dy /= l;
        const reach = 46 + 26 * Math.abs(dx);
        x = q[0] + dx * reach;
        y = q[1] + dy * reach * 0.8;
        const behind = this.depthOf(a.pos) > cenDepth + 0.15;
        if (behind) op *= 0.5;
        placed.push({ el, ln, x, y, ax: q[0], ay: q[1], side: dx < 0 ? -1 : 1, op });
        return;
      }
      ln.style.opacity = 0;
      const tx = a.align === 'left' ? 'translate(-100%,-50%)' : a.align === 'start' ? 'translate(0,-100%)' : 'translate(-50%,-100%)';
      const side = a.side ? (a.side < 0 ? 'translate(calc(-100% - 14px),-50%)' : 'translate(14px,-50%)') : tx;
      el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) ${side}`;
      el.style.opacity = op.toFixed(3);
    });
    // brain labels: keep them from stacking on each other
    placed.sort((a, b) => a.y - b.y);
    for (let i = 1; i < placed.length; i++) {
      for (let j = 0; j < i; j++) {
        const A = placed[j], B = placed[i];
        if (A.side === B.side && Math.abs(B.y - A.y) < 26 && Math.abs(B.x - A.x) < 140) B.y = A.y + 26;
      }
    }
    for (const p of placed) {
      p.el.style.transform = `translate3d(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px,0) ${p.side < 0 ? 'translate(-100%,-50%)' : 'translate(0,-50%)'}`;
      p.el.style.opacity = p.op.toFixed(3);
      p.ln.setAttribute('x1', p.ax.toFixed(1));
      p.ln.setAttribute('y1', p.ay.toFixed(1));
      p.ln.setAttribute('x2', p.x.toFixed(1));
      p.ln.setAttribute('y2', p.y.toFixed(1));
      p.ln.style.stroke = p.el._col || '#fff';
      p.ln.style.opacity = (p.op * 0.6).toFixed(3);
    }
    for (let i = anchors.length; i < pool.length; i++) {
      pool[i].style.opacity = 0;
      lines[i].style.opacity = 0;
    }
  }
  // Where a note is on screen right now.
  screenPos(i) {
    return this.project(this.orbCur.subarray(i * 3, i * 3 + 3), [0, 0, 0]);
  }
  depthOf(p) {
    const v = this._d || (this._d = new THREE.Vector3());
    return v.set(p[0], p[1], p[2]).applyMatrix4(this.camera.matrixWorldInverse).z * -1;
  }
  groupCount(key, isArea) {
    const by = isArea ? 'area' : this.s.clusterBy === 'area' ? 'area' : 'folder';
    let c = 0;
    for (const n of this.d.notes) if (n[by] === key) c++;
    return c;
  }

  // ---- misc ---------------------------------------------------------------
  // scale > 1 renders a bigger image than the screen (capped near 8K wide).
  screenshot(scale = 1) {
    const pr = this.renderer.getPixelRatio();
    this.setDots(1); // pictures always get every dot
    const k = Math.max(1, Math.min(scale, 7680 / (this.w * pr)));
    if (k > 1) {
      this.renderer.setPixelRatio(pr * k);
      this.resize();
    }
    this.composer.render();
    const url = this.canvas.toDataURL('image/png');
    this.setDots(LEVELS[this.quality].dots);
    if (k > 1) {
      this.renderer.setPixelRatio(pr);
      this.resize();
    }
    return url;
  }

  // Record the canvas to a video. Resolves with { blob, ext } once stop() is called.
  startRecording() {
    if (this.rec || !window.MediaRecorder || !this.canvas.captureStream) return null;
    const types = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    const mimeType = types.find((t) => MediaRecorder.isTypeSupported(t)) || '';
    const stream = this.canvas.captureStream(60);
    const mr = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 16e6 });
    const chunks = [];
    mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const done = new Promise((res) => {
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const type = mr.mimeType || mimeType || 'video/webm';
        res({ blob: new Blob(chunks, { type }), ext: type.includes('mp4') ? 'mp4' : 'webm' });
      };
    });
    mr.start(250);
    this.rec = { mr, done, t0: this.t };
    return done;
  }
  stopRecording() {
    const r = this.rec;
    if (!r) return null;
    this.rec = null;
    r.mr.stop();
    return r.done;
  }
  disposeGeo() {
    for (const o of [this.points, this.bodyPts, this.lines, this.pulses]) {
      if (!o) continue;
      this.scene.remove(o);
      o.geometry.dispose();
      o.material.dispose();
    }
  }
  destroy() {
    this.running = false;
    if (this.rec) this.rec.mr.stop();
    clearTimeout(this.warmTimer);
    this.ro.disconnect();
    this.disposeGeo();
    this.controls.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss?.();
  }
}

function additive() {
  return {
    transparent: true, depthWrite: false, depthTest: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  };
}
void BRAIN_C;
void gauss;
