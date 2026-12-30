// Draws the scene with its glow. Same look as three.js's EffectComposer with
// UnrealBloomPass at half resolution, for much less work:
//  - the blur starts at quarter size (its biggest level was most of the cost),
//    with the first level carrying the weight of the one it replaces;
//  - glow and final colour are combined in one full-screen draw instead of three;
//  - one full-size buffer instead of two, and no depth buffers.
import { HalfFloatType, ShaderMaterial, Vector2, WebGLRenderTarget } from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
// Four taps between pixels average the whole 4x4 block, so tiny dots never flicker in and out.
const BRIGHT = /* glsl */ `
uniform sampler2D tMap; uniform vec2 uTexel; varying vec2 vUv;
vec3 tap(vec2 o){
  vec3 c = texture2D(tMap, vUv + o * uTexel).rgb;
  return c * smoothstep(0.1, 0.11, dot(c, vec3(0.2126, 0.7152, 0.0722)));
}
void main(){ gl_FragColor = vec4((tap(vec2(-1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0))) * 0.25, 1.0); }`;
const MIX = /* glsl */ `
uniform sampler2D t0, t1, t2, t3; uniform vec4 uW; varying vec2 vUv;
void main(){ gl_FragColor = vec4(texture2D(t0, vUv).rgb * uW.x + texture2D(t1, vUv).rgb * uW.y + texture2D(t2, vUv).rgb * uW.z + texture2D(t3, vUv).rgb * uW.w, 1.0); }`;
const FINAL = /* glsl */ `
uniform sampler2D tMap, tGlow; uniform float uGlowOn; varying vec2 vUv;
void main(){
  vec3 c = texture2D(tMap, vUv).rgb;
  if (uGlowOn > 0.5) c += texture2D(tGlow, vUv).rgb;
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;
// Gaussian blur along uDir, reading two neighbours per tap (the GPU averages them for free).
function blurFrag(radius) {
  const g = Array.from({ length: radius }, (_, i) => Math.exp((-0.5 * i * i) / (radius * radius)));
  let sum = g[0];
  let body = `vec3 c = texture2D(tMap, vUv).rgb * ${g[0].toFixed(6)};\n`;
  for (let i = 1; i < radius; i += 2) {
    const a = g[i], b = g[i + 1] || 0, w = a + b, o = i + b / w;
    sum += 2 * w;
    body += `c += (texture2D(tMap, vUv + uDir * ${o.toFixed(6)}).rgb + texture2D(tMap, vUv - uDir * ${o.toFixed(6)}).rgb) * ${w.toFixed(6)};\n`;
  }
  return `uniform sampler2D tMap; uniform vec2 uDir; varying vec2 vUv;\nvoid main(){ ${body} gl_FragColor = vec4(c / ${sum.toFixed(6)}, 1.0); }`;
}

const pass = (fragmentShader, uniforms) => new ShaderMaterial({
  uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])),
  vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false,
});
const target = () => {
  const t = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
  t.texture.generateMipmaps = false;
  return t;
};

export class GlowComposer {
  constructor(renderer, scene, camera) {
    Object.assign(this, { renderer, scene, camera, w: 1, h: 1, on: true });
    this.full = target();
    this.bright = target();
    this.levels = [5, 7, 9, 11].map((r) => ({ a: target(), b: target(), mat: pass(blurFrag(r), { tMap: null, uDir: new Vector2() }) }));
    this.brightMat = pass(BRIGHT, { tMap: this.full.texture, uTexel: new Vector2() });
    const [l0, l1, l2, l3] = this.levels.map((l) => l.b.texture);
    this.mixMat = pass(MIX, { t0: l0, t1: l1, t2: l2, t3: l3, uW: [0, 0, 0, 0] });
    this.finalMat = pass(FINAL, { tMap: this.full.texture, tGlow: this.levels[0].a.texture, uGlowOn: 1 });
    this.quad = new FullScreenQuad(null);
  }
  // spread: how much the wide, soft levels count (three's bloom "radius").
  set(strength, spread) {
    this.on = strength > 0.001;
    const w = [1, 0.8, 0.6, 0.4, 0.2].map((f) => (f + (1.2 - 2 * f) * spread) * strength);
    this.mixMat.uniforms.uW.value = [w[0] + w[1], w[2], w[3], w[4]];
    this.finalMat.uniforms.uGlowOn.value = this.on ? 1 : 0;
  }
  setSize(w, h) {
    const pr = this.renderer.getPixelRatio();
    this.w = Math.max(1, Math.floor(w * pr));
    this.h = Math.max(1, Math.floor(h * pr));
    this.full.setSize(this.w, this.h);
    this.brightMat.uniforms.uTexel.value.set(1 / this.w, 1 / this.h);
    let x = Math.max(1, Math.round(this.w / 4)), y = Math.max(1, Math.round(this.h / 4));
    this.bright.setSize(x, y);
    for (const l of this.levels) {
      l.a.setSize(x, y);
      l.b.setSize(x, y);
      x = Math.max(1, Math.round(x / 2));
      y = Math.max(1, Math.round(y / 2));
    }
  }
  draw(mat, to) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(to);
    this.quad.render(this.renderer);
  }
  render() {
    const r = this.renderer;
    r.setRenderTarget(this.full);
    r.render(this.scene, this.camera);
    if (this.on) {
      this.draw(this.brightMat, this.bright);
      let from = this.bright;
      for (const { a, b, mat } of this.levels) {
        const u = mat.uniforms;
        u.tMap.value = from.texture;
        u.uDir.value.set(1 / a.width, 0);
        this.draw(mat, a);
        u.tMap.value = a.texture;
        u.uDir.value.set(0, 1 / a.height);
        this.draw(mat, b);
        from = b;
      }
      this.draw(this.mixMat, this.levels[0].a);
    }
    this.draw(this.finalMat, null);
  }
  dispose() {
    for (const t of [this.full, this.bright, ...this.levels.flatMap((l) => [l.a, l.b])]) t.dispose();
    for (const m of [this.brightMat, this.mixMat, this.finalMat, ...this.levels.map((l) => l.mat)]) m.dispose();
    this.quad.dispose();
  }
}
