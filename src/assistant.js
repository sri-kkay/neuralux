// The assistant: finds the notes that fit a question, sends them to Claude
// with the user's own API key, and streams the answer back.
// The SDK is only started up when a question is asked, so it doesn't slow Obsidian's launch.
let Anthropic = null;
const connect = async (apiKey) => {
  Anthropic ??= (await import('@anthropic-ai/sdk')).default;
  return new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
};

export const MODELS = [
  ['claude-haiku-5-5', 'Claude Haiku 5.5', 'Fastest, about $0.002 a question'],
  ['claude-sonnet-5-5', 'Claude Sonnet 5.5', 'Smarter, about 20× the cost'],
  ['claude-opus-5-5', 'Claude Opus 5.5', 'Smartest, about 40× the cost'],
];
const NOTE_CHARS = 5000; // per note sent as context
const CONTEXT_NOTES = 8;
const INDEX_MAX = 1500; // note titles listed in the system prompt
const KEEP_TURNS = 10;

const STOP = new Set('the a an and or but of to in on at for with about from by is are was were be been it its this that these those what which who whom how why when where do does did done my me i you your we our they them their can could should would will just have has had not no yes any all some more most into than then so if as up out over also there here get got make made like now right ever much many thing things am'.split(' '));
const words = (s) => (s.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || []).filter((w) => !STOP.has(w));

export class Assistant {
  constructor(host) {
    this.host = host;
    this.bodies = new Map(); // path -> note text, read once
    this.turns = []; // MessageParam[] sent so far
    this.stream = null;
  }
  forget(path) {
    this.bodies.delete(path);
  }
  reset() {
    this.stop();
    this.turns = [];
  }
  stop() {
    this.stream?.abort();
    this.stream = null;
  }

  async body(n) {
    if (this.bodies.has(n.path)) return this.bodies.get(n.path);
    let t = '';
    try {
      t = this.host.excerpt ? await this.host.excerpt(n) : n.excerpt || '';
    } catch { /* unreadable note: skip */ }
    this.bodies.set(n.path, t || '');
    return t || '';
  }

  // Score every note against the question: title words count most, then tags,
  // folder, and words in the note itself (rarer words weigh more).
  async pick(d, question, open) {
    const q = [...new Set(words(question))];
    const notes = d.notes;
    const recent = [...notes.keys()].sort((a, b) => (notes[b].mtime ?? notes[b].time) - (notes[a].mtime ?? notes[a].time));
    const pool = recent.slice(0, 2500);
    await Promise.all(pool.map((i) => this.body(notes[i])));
    const df = new Map();
    const toks = new Map();
    for (const i of pool) {
      const set = new Set(words(this.bodies.get(notes[i].path) || ''));
      toks.set(i, set);
      for (const w of q) if (set.has(w)) df.set(w, (df.get(w) || 0) + 1);
    }
    const N = pool.length || 1;
    const score = new Map();
    for (const i of pool) {
      const n = notes[i], name = n.name.toLowerCase(), tags = (n.tags || []).join(' ').toLowerCase(), path = n.path.toLowerCase();
      let s = 0;
      for (const w of q) {
        if (name.includes(w)) s += 6;
        if (tags.includes(w)) s += 3;
        if (path.includes(w)) s += 1.5;
        if (toks.get(i).has(w)) s += Math.log(1 + N / (df.get(w) || 1));
      }
      if (q.length > 1 && name.length > 2 && question.toLowerCase().includes(name)) s += 10;
      if (s > 0) score.set(i, s + Math.min(n.deg, 20) * 0.05);
    }
    let picked = [...score.keys()].sort((a, b) => score.get(b) - score.get(a)).slice(0, CONTEXT_NOTES);
    if (!picked.length) picked = recent.slice(0, 5); // nothing matched: use what was edited lately
    if (open >= 0) picked = [open, ...picked.filter((i) => i !== open)].slice(0, CONTEXT_NOTES);
    return picked;
  }

  system(d) {
    const list = d.notes
      .map((n, i) => i)
      .sort((a, b) => d.notes[b].deg - d.notes[a].deg)
      .slice(0, INDEX_MAX)
      .sort((a, b) => d.notes[a].path.localeCompare(d.notes[b].path))
      .map((i) => {
        const n = d.notes[i];
        return `- ${n.name} (${n.area}${n.tags?.length ? ', #' + n.tags.slice(0, 4).join(' #') : ''})`;
      })
      .join('\n');
    return [
      `You are the assistant inside Neuralux, a 3D view of the user's Obsidian vault "${d.title}". You answer questions about the user's own notes.`,
      `Today is ${new Date().toDateString()}.`,
      'Each question comes with the notes that best match it, inside <note> tags. Answer from those notes. If they do not hold the answer, say so plainly and name the notes from the list below that might, rather than guessing. Never invent facts about the user.',
      'Cite every note you use by its exact title in double brackets, like [[Note Title]]. The app turns these into links and lights those notes up in the 3D brain.',
      'Be brief: lead with the answer, then a few short bullets if needed. Use Markdown.',
      `All notes in the vault (${d.notes.length}${d.notes.length > INDEX_MAX ? `, the ${INDEX_MAX} most linked shown` : ''}):\n${list}`,
    ].join('\n\n');
  }

  // Streams an answer. on.text(full) as it grows; resolves with {text, picked, stop}.
  // notes: use these notes instead of searching (e.g. the week's recap).
  async ask(d, question, { open = -1, model, apiKey, on, notes = null, chars = NOTE_CHARS }) {
    const picked = notes || (await this.pick(d, question, open));
    on.picked?.(picked);
    const ctx = [];
    for (const i of picked) {
      const n = d.notes[i];
      const t = (await this.body(n)).slice(0, chars);
      const when = n.mtime ? ` edited="${new Date(n.mtime).toDateString()}"` : '';
      ctx.push(`<note title="${n.name.replace(/"/g, "'")}" folder="${n.folder}" area="${n.area}"${when}>\n${t}\n</note>`);
    }
    const lead = open >= 0 ? `The user has [[${d.notes[open].name}]] open right now.\n\n` : '';
    const user = { role: 'user', content: `${ctx.join('\n\n')}\n\n${lead}Question: ${question}` };
    const messages = [...this.turns.slice(-KEEP_TURNS * 2), user];

    const client = await connect(apiKey);
    const stream = client.messages.stream({
      model,
      max_tokens: 4000,
      output_config: { effort: 'low' },
      cache_control: { type: 'ephemeral' },
      system: this.system(d),
      messages,
    });
    this.stream = stream;
    let text = '';
    for await (const ev of stream) {
      if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') {
        text += ev.delta.text;
        on.text?.(text);
      }
    }
    const msg = await stream.finalMessage();
    this.stream = null;
    if (msg.stop_reason !== 'refusal') this.turns.push(user, { role: 'assistant', content: text || '(no answer)' });
    return { text, picked, stop: msg.stop_reason };
  }

  // One short answer, no streaming: the welcome screen's line about the week.
  static async oneLine(apiKey, model, prompt) {
    const client = await connect(apiKey);
    const msg = await client.messages.create({ model, max_tokens: 600, output_config: { effort: 'low' }, messages: [{ role: 'user', content: prompt }] });
    if (msg.stop_reason === 'refusal') return '';
    return msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim().replace(/^["“]|["”]$/g, '');
  }

  // Tiny request to check a key works.
  static async test(apiKey, model) {
    const client = await connect(apiKey);
    await client.messages.create({ model, max_tokens: 16, output_config: { effort: 'low' }, messages: [{ role: 'user', content: 'Reply with: ok' }] });
  }

  static explain(err) {
    if (!Anthropic) return err?.message || String(err);
    if (err instanceof Anthropic.AuthenticationError) return 'That API key did not work. Check it in settings (the gear next to the title).';
    if (err instanceof Anthropic.PermissionDeniedError) return 'This API key is not allowed to use that model.';
    if (err instanceof Anthropic.NotFoundError) return 'That model is not available on this API key. Pick another one in settings.';
    if (err instanceof Anthropic.RateLimitError) return 'Too many requests right now. Wait a moment and try again.';
    if (err instanceof Anthropic.APIConnectionError) return 'Could not reach Anthropic. Check your internet connection.';
    if (err instanceof Anthropic.APIError) return `Anthropic returned an error (${err.status}): ${err.message}`;
    return err?.message || String(err);
  }
}

// Minimal Markdown for answers: headings, bullets, bold, italics, code, [[links]].
export function renderAnswer(md, find) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const inline = (s) => esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
    .replace(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/g, (m, name, alias) => {
      const i = find(name.trim());
      const label = alias || name;
      return i >= 0 ? `<a class="bv-ai-link" data-i="${i}">${label}</a>` : `<span class="bv-ai-missing">${label}</span>`;
    });
  const out = [];
  let list = null, code = null;
  const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const line of md.split('\n')) {
    if (code !== null) {
      if (/^```/.test(line)) { out.push(`<pre><code>${esc(code)}</code></pre>`); code = null; } else code += line + '\n';
      continue;
    }
    if (/^```/.test(line)) { close(); code = ''; continue; }
    let m;
    if ((m = line.match(/^\s*[-*+]\s+(.*)/))) { if (list !== 'ul') { close(); out.push('<ul>'); list = 'ul'; } out.push(`<li>${inline(m[1])}</li>`); continue; }
    if ((m = line.match(/^\s*\d+[.)]\s+(.*)/))) { if (list !== 'ol') { close(); out.push('<ol>'); list = 'ol'; } out.push(`<li>${inline(m[1])}</li>`); continue; }
    close();
    if ((m = line.match(/^#{1,6}\s+(.*)/))) out.push(`<h4>${inline(m[1])}</h4>`);
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  if (code !== null) out.push(`<pre><code>${esc(code)}</code></pre>`);
  close();
  return out.join('');
}
