// AI providers. Claude goes through Anthropic's SDK; everyone else speaks the
// same "chat completions" language, so one small streaming client covers them.
// The model list always comes live from the provider, so new models just appear.

// extra: speed and cost hints. A model that rejects them is asked again without.
export const PROVIDERS = [
  { id: 'anthropic', name: 'Claude', by: 'Anthropic', hint: 'sk-ant-…', keys: 'https://console.anthropic.com/settings/keys' },
  { id: 'openai', name: 'ChatGPT', by: 'OpenAI', hint: 'sk-…', keys: 'https://platform.openai.com/api-keys', url: 'https://api.openai.com/v1', extra: { reasoning_effort: 'low', max_completion_tokens: 8000 } },
  { id: 'gemini', name: 'Gemini', by: 'Google', hint: 'Paste your key', keys: 'https://aistudio.google.com/apikey', url: 'https://generativelanguage.googleapis.com/v1beta/openai', extra: { reasoning_effort: 'low' } },
  { id: 'xai', name: 'Grok', by: 'xAI', hint: 'xai-…', keys: 'https://console.x.ai', url: 'https://api.x.ai/v1' },
  { id: 'deepseek', name: 'DeepSeek', by: 'DeepSeek', hint: 'sk-…', keys: 'https://platform.deepseek.com/api_keys', url: 'https://api.deepseek.com', extra: { max_tokens: 8000 } },
  { id: 'mistral', name: 'Mistral', by: 'Mistral', hint: 'Paste your key', keys: 'https://console.mistral.ai/api-keys', url: 'https://api.mistral.ai/v1', extra: { max_tokens: 8000 } },
  { id: 'groq', name: 'Groq', by: 'Groq', hint: 'gsk_…', keys: 'https://console.groq.com/keys', url: 'https://api.groq.com/openai/v1' },
  { id: 'openrouter', name: 'OpenRouter', by: 'OpenRouter', hint: 'sk-or-…', keys: 'https://openrouter.ai/keys', url: 'https://openrouter.ai/api/v1', extra: { reasoning: { effort: 'low' }, max_tokens: 8000 } },
  { id: 'custom', name: 'Other', by: 'your server', hint: 'Key (if it needs one)', url: '' },
];
export const provider = (id) => PROVIDERS.find((p) => p.id === id) || PROVIDERS[0];
export const LOCAL_URL = 'http://localhost:11434/v1'; // Ollama's default

const CLAUDE_NOTES = {
  'claude-haiku-5-5': 'Fastest, about $0.002 a question',
  'claude-sonnet-5-5': 'Smarter, about 20× the cost',
  'claude-opus-5-5': 'Smartest, about 40× the cost',
};
export const CLAUDE_DEFAULT = { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5' };

export class AIError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// The SDK is only started up when it's needed, so it doesn't slow Obsidian's launch.
let Anthropic = null;
const claude = async (key) => {
  Anthropic ??= (await import('@anthropic-ai/sdk')).default;
  return new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });
};

async function request(url, key, { body, signal, headers } = {}) {
  const res = await fetch(url, {
    method: body ? 'POST' : 'GET',
    signal,
    headers: { ...(key && !headers ? { Authorization: `Bearer ${key}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body && JSON.stringify(body),
  });
  if (res.ok) return res;
  const raw = await res.text().catch(() => '');
  let msg = raw.slice(0, 300);
  try {
    let j = JSON.parse(raw);
    if (Array.isArray(j)) j = j[0];
    const m = j.error?.message || j.error || j.message || j.detail;
    msg = typeof m === 'string' ? m : JSON.stringify(m ?? j).slice(0, 300);
  } catch { /* not JSON */ }
  throw new AIError(res.status, msg || res.statusText);
}

// Models that don't write text answers (pictures, speech, search indexes…).
const NOT_CHAT = /embed|whisper|tts|speech|audio|realtime|transcri|dall-e|image|imagine|video|sora|veo|lyria|moderation|guard|rerank|ocr|babbage|davinci|aqa|live|robotics|computer-use|orpheus/i;
const DATED = /-\d{4}-\d{2}-\d{2}$/;
const money = (v) => { const n = +v * 1e6; return '$' + (n >= 10 ? n.toFixed(0) : n.toFixed(2)); };

// -> [{ id, name, note }], newest first where the provider says when.
// Throws if the key is wrong, so loading the list is also the key check.
export async function listModels({ provider: p, key, url }) {
  if (p === 'anthropic') {
    const out = [];
    for await (const m of (await claude(key)).models.list({ limit: 100 })) out.push({ id: m.id, name: m.display_name, note: CLAUDE_NOTES[m.id] || '' });
    return out.sort((a, b) => !!b.note - !!a.note);
  }
  if (p === 'gemini') {
    // Google's own list says which models can chat and gives them proper names.
    const out = [];
    let page = '';
    do {
      const j = await (await request(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000${page && '&pageToken=' + encodeURIComponent(page)}`, key, { headers: { 'x-goog-api-key': key } })).json();
      for (const m of j.models || []) {
        const id = m.name.replace(/^models\//, '');
        if (m.supportedGenerationMethods?.includes('generateContent') && !NOT_CHAT.test(id)) out.push({ id, name: m.displayName || id, note: '' });
      }
      page = j.nextPageToken || '';
    } while (page);
    return out;
  }
  // OpenRouter's list is public, so the key needs its own check.
  if (p === 'openrouter') await request(`${url}/key`, key);
  const j = await (await request(`${url}/models`, key)).json();
  const all = Array.isArray(j) ? j : j.data || [];
  const ids = new Set(all.map((m) => m.id));
  const list = all.filter((m) => m.id
    && (p === 'custom' || !NOT_CHAT.test(m.id))
    && m.capabilities?.completion_chat !== false
    && !(m.architecture?.output_modalities && !m.architecture.output_modalities.includes('text'))
    && !(p === 'openrouter' && /:batch$/.test(m.id)) // not for live answers
    && !(DATED.test(m.id) && ids.has(m.id.replace(DATED, '')))); // dated copy of a model already listed
  const seen = new Set();
  return list
    .filter((m) => !seen.has(m.id) && seen.add(m.id))
    .sort((a, b) => (b.created || 0) - (a.created || 0))
    .map((m) => ({
      id: m.id,
      name: (p === 'openrouter' && m.name) || m.id,
      note: +m.pricing?.prompt > 0 ? `${money(m.pricing.prompt)} in, ${money(m.pricing.completion)} out per 1M` : p === 'openrouter' && m.pricing && +m.pricing.prompt === 0 ? 'Free' : '',
    }));
}

// Text of one delta: a string, or (Mistral) a list of pieces where only "text" is the answer.
const piece = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.filter((x) => x.type === 'text').map((x) => x.text).join('') : '');
// Some open models think out loud first, between <think> tags.
const answerOnly = (t) => t.replace(/^\s*<think>[\s\S]*?(?:<\/think>\s*|$)/, '');

const plainOnly = new Set(); // models that turned the extra settings down
// Runs send(extra); if the model rejects a setting, runs it once more without any.
async function withExtra(id, extra, send) {
  if (!extra || plainOnly.has(id)) return send({});
  try {
    return await send(extra);
  } catch (err) {
    if (err?.status !== 400 && err?.status !== 422 || badKey(err)) throw err;
    const res = await send({});
    plainOnly.add(id);
    return res;
  }
}

// Streams one answer. onText(full) as it grows; resolves with { text, stop }
// where stop is 'refusal', 'max_tokens' or 'end'.
export async function chat({ provider: p, key, url, model }, { system, messages, onText, signal }) {
  let text = '', stop = 'end';
  if (p === 'anthropic') {
    const client = await claude(key);
    return withExtra(model, { output_config: { effort: 'low' } }, async (extra) => {
      text = '';
      const stream = client.messages.stream({ model, max_tokens: 4000, cache_control: { type: 'ephemeral' }, ...(system ? { system } : {}), messages, ...extra }, { signal });
      for await (const ev of stream) {
        if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') onText?.(text += ev.delta.text);
      }
      const why = (await stream.finalMessage()).stop_reason;
      return { text, stop: why === 'refusal' || why === 'max_tokens' ? why : 'end' };
    });
  }

  const body = { model, stream: true, messages: system ? [{ role: 'system', content: system }, ...messages] : messages };
  const res = await withExtra(`${p}/${model}`, provider(p).extra, (extra) => request(`${url}/chat/completions`, key, { body: { ...body, ...extra }, signal }));
  const take = (line) => {
    if (!line.startsWith('data:')) return;
    const data = line.slice(5).trim();
    if (!data || data === '[DONE]') return;
    let j;
    try { j = JSON.parse(data); } catch { return; }
    if (j.error) throw new AIError(+j.error.code || 500, j.error.message || String(j.error));
    const c = j.choices?.[0];
    if (!c) return;
    if (c.delta?.refusal) stop = 'refusal';
    const t = piece(c.delta?.content);
    if (t) { text += t; onText?.(answerOnly(text)); }
    if (c.finish_reason === 'length') stop = 'max_tokens';
    if (c.finish_reason === 'content_filter') stop = 'refusal';
  };
  const reader = res.body.getReader(), dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    buf += done ? dec.decode() : dec.decode(value, { stream: true });
    const lines = buf.split(/\r?\n/);
    buf = done ? '' : lines.pop();
    lines.forEach(take);
    if (done) break;
  }
  return { text: answerOnly(text), stop };
}

// Google and xAI answer a wrong key with 400, not 401.
const badKey = (err) => err?.status === 401 || (err?.status === 400 && /api key/i.test(err.message));

export function explain(err, id) {
  const p = provider(id);
  const s = err?.status, m = (err?.message || String(err)).slice(0, 300);
  if (badKey(err)) return 'That API key did not work. Check it in settings (the gear next to the title).';
  if (s === 402 || ((s === 429 || s === 400) && /quota|credit|billing|balance/i.test(m))) return `Your ${p.by} account is out of credit or over its limit. Check its billing page, then try again.`;
  if (s === 403) return `${p.by} says this key is not allowed to do that: ${m}`;
  if (s === 404) return p.id === 'custom' ? `Nothing found there. Check the address and the model. (${m})` : 'That model can’t be used for chat on this key. Pick another one in settings.';
  if (s === 429) return 'Too many requests right now. Wait a moment and try again.';
  if (s) return `${p.by} returned an error (${s}): ${m}`;
  if (err instanceof TypeError || (Anthropic && err instanceof Anthropic.APIConnectionError)) {
    return p.id === 'custom' ? 'Could not reach that server. Check the address, that it is running, and that it accepts requests from other apps (CORS).' : `Could not reach ${p.by}. Check your internet connection.`;
  }
  return m;
}
