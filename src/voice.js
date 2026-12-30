// Voice ask: records the microphone and turns speech into text with Whisper,
// running on this device (no audio leaves it). The model downloads once
// (about 41 MB) and is cached by the app after that. Tiny English Whisper:
// about 1 second for a spoken question.

const MODEL = 'onnx-community/whisper-tiny.en';
const RATE = 16000; // Whisper wants 16 kHz mono

let asr = null; // Promise<pipeline>

export function loadModel(onProgress) {
  if (!asr) {
    const files = new Map();
    // Loaded on first use: it's most of the plugin's size, and most people never talk to it.
    asr = import('@huggingface/transformers').then(({ pipeline, env }) => {
      env.allowLocalModels = false;
      return pipeline('automatic-speech-recognition', MODEL, {
        dtype: 'q8',
        device: 'wasm',
        progress_callback: (p) => {
          if (p.status !== 'progress' || !p.total) return;
          files.set(p.file, [p.loaded, p.total]);
          let a = 0, b = 0;
          for (const [l, t] of files.values()) { a += l; b += t; }
          onProgress?.(a / b, b);
        },
      });
    }).catch((e) => {
      asr = null;
      throw e;
    });
  }
  return asr;
}

export async function transcribe(samples, onProgress) {
  const run = await loadModel(onProgress);
  const out = await run(samples, { chunk_length_s: 30 });
  return clean(out?.text || '');
}

// Whisper marks silence and noise like "[BLANK_AUDIO]" or "(wind blowing)".
const clean = (t) => t.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/["“”]/g, '').replace(/\s+/g, ' ').trim();

// Microphone -> Float32Array at 16 kHz. start() resolves once recording;
// stop() resolves with the samples. level(0..1) is called while it records.
export class Recorder {
  async start(level) {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    if (this.stopped) return void this.stream.getTracks().forEach((t) => t.stop());
    this.ctx = new AudioContext();
    const src = this.ctx.createMediaStreamSource(this.stream);
    this.proc = this.ctx.createScriptProcessor(4096, 1, 1);
    this.chunks = [];
    this.proc.onaudioprocess = (e) => {
      const d = e.inputBuffer.getChannelData(0);
      this.chunks.push(new Float32Array(d));
      let s = 0;
      for (let i = 0; i < d.length; i += 8) s += d[i] * d[i];
      level?.(Math.min(1, Math.sqrt(s / (d.length / 8)) * 6));
    };
    src.connect(this.proc);
    this.proc.connect(this.ctx.destination);
  }
  async stop() {
    this.stopped = true;
    this.stream?.getTracks().forEach((t) => t.stop());
    if (this.proc) this.proc.onaudioprocess = null;
    this.proc?.disconnect();
    const rate = this.ctx?.sampleRate || RATE;
    if (this.ctx && this.ctx.state !== 'closed') await this.ctx.close();
    const n = (this.chunks || []).reduce((a, c) => a + c.length, 0);
    const all = new Float32Array(n);
    let o = 0;
    for (const c of this.chunks || []) { all.set(c, o); o += c.length; }
    this.chunks = null;
    return resample(all, rate, RATE);
  }
}

export async function resample(data, from, to) {
  if (from === to || !data.length) return data;
  const ctx = new OfflineAudioContext(1, Math.ceil((data.length * to) / from), to);
  const buf = ctx.createBuffer(1, data.length, from);
  buf.copyToChannel(data, 0);
  const s = ctx.createBufferSource();
  s.buffer = buf;
  s.connect(ctx.destination);
  s.start();
  return (await ctx.startRendering()).getChannelData(0);
}
