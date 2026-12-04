// WebGL renderer: one big additive point cloud (dust, notes, spine, nerves),
// glowing link lines with travelling pulses, bloom, morphs between forms.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { buildBody, rng, gauss, randDir, K, BRAIN_C } from './shapes.js';
import { layout } from './layouts.js';
import { THEMES, hexToRgb, ramp, lerp3 } from './themes.js';

const STAGGER = 0.5;
const FLY = 0.45;
const lin = (c) => c.map((v) => Math.pow(v, 2.2));
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const smooth = (t) => t * t * (3 - 2 * t);

const COMMON_GLSL = /* glsl */ `
uniform float uMix, uTime, uColorMix, uFocus, uBright;
uniform sampler2D uState; uniform vec2 uStateSize;
float easeIO(float t){ return t < 0.5 ? 4.0*t*t*t : 1.0 - pow(-2.0*t + 2.0, 3.0) / 2.0; }
float progress(float delay){ return easeIO(clamp((uMix - delay * ${STAGGER.toFixed(2)}) / ${(1 - STAGGER).toFixed(2)}, 0.0, 1.0)); }
vec3 flyOff(float ph, float e){ return sin(e * 3.14159265) * vec3(sin(ph*40.0), cos(ph*31.0), sin(ph*17.0)) * ${FLY.toFixed(2)}; }
vec4 noteState(float idx){
  if (idx < 0.0) return vec4(0.0, 1.0, 0.0, 0.0);
  vec2 uv = vec2((mod(idx, uStateSize.x) + 0.5) / uStateSize.x, (floor(idx / uStateSize.x) + 0.5) / uStateSize.y);
  return texture2D(uState, uv);
}
`;

const POINT_VERT = /* glsl */ `
${COMMON_GLSL}
uniform float uPx, uSize, uBodyVis, uNotesVis, uDust, uGlow;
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

  vec3 col = mix(colA, colB, uColorMix);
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
  else if (kind < 5.5) { size = 1.4 * sj; alpha = 0.06; }
  else                 { size = 1.8 * sj; alpha = 0.5; }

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
  float a = exp(-d2 * 9.0) + exp(-d2 * 3.0) * 0.28 * uGlow;
  gl_FragColor = vec4(vColor * a * vAlpha, 1.0);
}`;

const LINE_VERT = /* glsl */ `
${COMMON_GLSL}
uniform float uLinkAlpha;
attribute vec3 posA; attribute vec3 posB; attribute vec3 colA; attribute vec3 colB;
attribute vec2 seed2; attribute vec2 ends;
varying vec3 vColor; varying float vAlpha;
void main(){
  float e = progress(seed2.x);
  vec3 p = mix(posA, posB, e) + flyOff(seed2.y, e);
  vec4 s1 = noteState(ends.x), s2 = noteState(ends.y);
  float hl = min(s1.r, s2.r) * uFocus;
  vAlpha = (uLinkAlpha * 1.5 * mix(1.0, 0.25, uFocus) + hl * 1.6) * s1.g * s2.g * uBright;
  vColor = mix(colA, colB, uColorMix);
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
  vec3 p = mix(p1, p2, u);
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
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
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
      uLinkAlpha: { value: 0.05 },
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

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.6, 0.55, 0.1);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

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
      this.mouse.down = [e.clientX, e.clientY];
      this.mouse.downHover = this.hover;
    });
    canvas.addEventListener('pointerup', (e) => {
      const d = this.mouse.down;
      this.mouse.down = null;
      if (!d || Math.hypot(e.clientX - d[0], e.clientY - d[1]) > 5) return;
      const i = this.mouse.downHover ?? -1;
      if (i >= 0) this.hooks.onOpen?.(i, e);
      else this.hooks.onBackground?.(e);
    });
    canvas.addEventListener('dblclick', () => {
      if ((this.mouse.downHover ?? -1) < 0) this.resetCamera();
    });

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(root);
    this.resize();

    this.themeCur = null;
    this.applyTheme(true);
    this.running = true;
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  // ---- data ---------------------------------------------------------------
  setData(d) {
    this.d = d;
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
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: this.uni, vertexShader: POINT_VERT, fragmentShader: POINT_FRAG, ...additive() }));
    this.points.frustumCulled = false;
    this.scene.add(this.points);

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
    this.timeCut = Infinity;

    this.orbCur = new Float32Array(N * 3);
    this.colorTarget = this.computeColors();
    this.attr.colB.array.set(this.colorTarget);
    this.attr.colA.array.fill(0);
    this.uni.uColorMix.value = 0;
    this.colorAnim = { t0: this.t, dur: 2.6 };
    this.attr.colA.needsUpdate = this.attr.colB.needsUpdate = true;
    this.writeLinkColors();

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
    this.writeLinkTargets();
  }

  getLayout(id) {
    const key = `${id}|${this.s.clusterBy}|${this.s.spread.toFixed(3)}`;
    if (!this.layoutCache.has(key)) {
      const ctx = { ...this.ctxBase, spread: this.s.spread, groups: this.groups() };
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

  buildLinks() {
    const L = this.d.links;
    const n = L.length;
    const mk = (size) => new THREE.BufferAttribute(new Float32Array(n * 2 * size), size);
    const g = new THREE.BufferGeometry();
    this.lAttr = { posA: mk(3), posB: mk(3), colA: mk(3), colB: mk(3), seed2: mk(2), ends: mk(2) };
    L.forEach(([a, b], k) => {
      this.lAttr.seed2.array.set([this.seed[a * 4], this.seed[a * 4 + 1], this.seed[b * 4], this.seed[b * 4 + 1]], k * 4);
      this.lAttr.ends.array.set([a, b, b, a], k * 4);
    });
    for (const [k, v] of Object.entries(this.lAttr)) g.setAttribute(k, v);
    g.setAttribute('position', this.lAttr.posB);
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
      for (const [v, i] of [[0, a], [1, b]]) {
        const o = (k * 2 + v) * 3;
        la.posA.array.set(A.subarray(i * 3, i * 3 + 3), o);
        la.posB.array.set(B.subarray(i * 3, i * 3 + 3), o);
      }
    });
    la.posA.needsUpdate = la.posB.needsUpdate = true;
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
      for (const [v, i] of [[0, a], [1, b]]) {
        const o = (k * 2 + v) * 3;
        la.colA.array.set(ca.subarray(i * 3, i * 3 + 3), o);
        la.colB.array.set(cb.subarray(i * 3, i * 3 + 3), o);
      }
    });
    this.pulseLinks.forEach(([x, y], k) => {
      pa.c1.array.set(cb.subarray(x * 3, x * 3 + 3), k * 3);
      pa.c2.array.set(cb.subarray(y * 3, y * 3 + 3), k * 3);
    });
    la.colA.needsUpdate = la.colB.needsUpdate = pa.c1.needsUpdate = pa.c2.needsUpdate = true;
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
    const nc = this.d.notes.map((_, i) => this.noteColor(i));
    const uc = this.s.userColor;
    const bodyBase = uc === 'rainbow' ? hexToRgb(th.body) : lerp3(hexToRgb(uc), [1, 1, 1], 0.18);
    const white = [1, 1, 1];
    for (let k = 0; k < P; k++) {
      let c;
      const kd = this.kind[k];
      if (k < N) c = lerp3(nc[k], white, 0.25);
      else if (k < 2 * N) c = lerp3(nc[k - N], white, 0.35);
      else if (k < this.bodyStart) {
        const base = nc[this.owner[k]];
        const x = r();
        c = lerp3(base, white, x < 0.05 ? 0.75 : Math.pow(x, 4) * 0.45);
      } else {
        const y = this.Bl ? 0 : 0;
        void y;
        const v = 0.7 + 0.3 * r();
        if (kd === K.SPINE) c = lerp3(bodyBase, white, 0.55);
        else if (kd === K.SKIN) c = bodyBase.map((q) => q * 0.8);
        else c = bodyBase.map((q) => q * v);
      }
      const l = lin(c);
      out[k * 3] = l[0];
      out[k * 3 + 1] = l[1];
      out[k * 3 + 2] = l[2];
    }
    return out;
  }

  recolor(dur = 0.9) {
    if (!this.d) return;
    const m = smooth(Math.min(1, this.uni.uColorMix.value));
    const a = this.attr.colA.array, b = this.attr.colB.array;
    for (let k = 0; k < a.length; k++) a[k] = a[k] + (b[k] - a[k]) * m;
    b.set(this.computeColors());
    this.uni.uColorMix.value = 0;
    this.colorAnim = { t0: this.t, dur };
    this.attr.colA.needsUpdate = this.attr.colB.needsUpdate = true;
    this.writeLinkColors();
  }

  applyTheme(instant) {
    const th = THEMES[this.s.theme];
    this.themeTarget = { bg0: lin(hexToRgb(th.bg[0])), bg1: lin(hexToRgb(th.bg[1])), star: lin(hexToRgb(th.stars)) };
    if (instant || !this.themeCur) this.themeCur = JSON.parse(JSON.stringify(this.themeTarget));
    this.root.style.setProperty('--bv-accent', th.accent);
    this.root.dataset.theme = this.s.theme;
    this.recolor(1.1);
  }

  // ---- morphing -----------------------------------------------------------
  // Current per-particle positions, matching the shader exactly.
  snapshot() {
    const A = this.A.pos, B = this.Bl.pos, P = this.P, sd = this.seed;
    const out = new Float32Array(P * 3);
    const mix = this.uni.uMix.value;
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
      to: { target: new THREE.Vector3(p[0], p[1], p[2]), r: Math.min(sph.radius, 6.5), phi: sph.phi, theta: sph.theta },
    };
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

  // ---- filters / time -----------------------------------------------------
  setFilter(set) {
    this.filter = set && set.size ? set : null;
  }
  setTimeCut(t) {
    this.timeCut = t;
  }
  flash(i) {
    if (this.cur) this.cur.f[i] = 1;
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

  loop() {
    if (!this.running) return;
    requestAnimationFrame(this.loop);
    if (this.paused) return;
    const dt = Math.min(0.05, this.clock.getDelta());
    this.t += dt;
    this.frame(dt);
  }

  frame(dt) {
    const u = this.uni, s = this.s;
    u.uTime.value = this.t;
    u.uSize.value = s.pointSize;
    u.uBright.value = s.brightness;
    u.uGlow.value = s.glow;
    this.bloom.strength = 0.55 * s.glow;
    this.bloom.radius = 0.5 + 0.15 * s.glow;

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
      u.uColorMix.value = smooth(p);
      if (p >= 1) this.colorAnim = null;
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
    u.uDust.value = 1 + 0.9 * (1 - this.bodyVis());
    u.uNotesVis.value = this.notesShow;
    const la = (this.A.lay?.linkAlpha ?? 0) + ((this.Bl.lay?.linkAlpha ?? 0) - (this.A.lay?.linkAlpha ?? 0)) * ease(u.uMix.value);
    const dens = Math.min(1, 2.4 / Math.max(1, this.d.stats.avg));
    this.linkShow = want(this.linkShow ?? 0, Math.min(0.85, la * (s.allLinks ? 3 : dens)), 3);
    u.uLinkAlpha.value = this.linkShow * (this.A.lay ? 1 : ease(u.uMix.value));

    this.applyView(false, dt);
    this.updateCamera(dt);
    this.updateOrbs();
    this.updateHover();
    this.updateState(dt);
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
    let best = -1, bd = 15 * 15;
    if (this.mouse.down) return;
    if (mx > -1e3 && this.s.showNotes) {
      const q = [0, 0, 0];
      const cv = this.cur;
      for (let i = 0; i < this.N; i++) {
        if (cv.v[i] < 0.5) continue;
        this.project(this.orbCur.subarray(i * 3, i * 3 + 3), q);
        if (q[2] > 1) continue;
        const d = (q[0] - mx) ** 2 + (q[1] - my) ** 2;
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
    const nb = h >= 0 ? new Set(this.d.neighbors[h]) : null;
    const f = this.filter;
    const k = 1 - Math.exp(-dt * 7);
    const kv = 1 - Math.exp(-dt * 4);
    for (let i = 0; i < N; i++) {
      let e = 0;
      if (h >= 0) e = i === h ? 1 : nb.has(i) ? 0.8 : f && f.has(i) ? 0.35 : 0;
      else if (f) e = f.has(i) ? 1 : 0;
      cv.e[i] += (e - cv.e[i]) * k;
      const vis = this.d.notes[i].time <= this.timeCut ? 1 : 0;
      cv.v[i] += (vis - cv.v[i]) * kv;
      cv.f[i] *= Math.exp(-dt * 2.2);
      sdat[i * 4] = cv.e[i] * 255;
      sdat[i * 4 + 1] = cv.v[i] * 255;
      sdat[i * 4 + 2] = cv.f[i] * 255;
    }
    this.stateTex.needsUpdate = true;
    const tgt = h >= 0 ? (f ? 1 : 0.75) : f ? 1 : 0;
    this.uni.uFocus.value += (tgt - this.uni.uFocus.value) * k;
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
  screenshot() {
    this.composer.render();
    return this.canvas.toDataURL('image/png');
  }
  disposeGeo() {
    for (const o of [this.points, this.lines, this.pulses]) {
      if (!o) continue;
      this.scene.remove(o);
      o.geometry.dispose();
      o.material.dispose();
    }
  }
  destroy() {
    this.running = false;
    this.ro.disconnect();
    this.disposeGeo();
    this.controls.dispose();
    this.composer.dispose?.();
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
