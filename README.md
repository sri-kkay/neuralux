<p align="center"><img src="docs/banner.png" alt="Neuralux: see your vault as a glowing 3D brain"></p>

<p align="center">
  <a href="https://github.com/sri-kkay/neuralux/releases/latest/download/neuralux.zip"><b>Download Neuralux</b></a> ·
  <a href="#install">Install</a> ·
  <a href="#what-it-does">Features</a>
</p>

**See your Obsidian vault as a glowing 3D brain.** Each note is a point of light, each link is a nerve, and the spine is a timeline of when you made them.

<p align="center"><img src="docs/demo.gif" alt="The brain morphing into a galaxy, DNA and the word Neuralux" width="720"></p>

## What it does

- **12 forms.** Brain, Clusters, Timeline, Blocks, Orbs, Year, Radial, Galaxy, Sphere, Donut, DNA and Text. Press `1`–`9` and `0` for the first ten, and the particles fly between them.
- **Hover to read.** Hover a point to see the start of the note, its tags and when you last edited it. Click to open it in the side reader, or set clicks to open the note itself.
- **Ask your brain.** Ask a question in plain words and an AI answers from your notes, citing them. Cited notes light up in the brain; click one to fly to it. Pick your AI provider (Claude, ChatGPT, Gemini, Grok, DeepSeek, Mistral, Groq, OpenRouter, or your own server such as Ollama), paste your key, then choose any chat model it offers (gear next to the title). Keys are stored on your device only, never in the vault. Each question sends only the few notes that match it.
- **Recap week.** Click *Recap week* next to Recently active: everything you edited in the last 7 days lights up, and the assistant sums up the week in 3 bullets plus what looks unfinished.
- **Ask by voice.** Click the mic or hold `M`, speak, let go. Whisper turns it into text on your device (one-time 41 MB download, no audio leaves your computer), then it's asked like a typed question.
- **Jump to a note.** Typing in the same box lists matching notes; press `↓` then `Enter` to fly to one. Start with `#` to match a tag.
- **Tuck the ask box away.** Click the sparkle and it rolls shut into just the icon. Click it again, or press `/`, to roll it back out.
- **Filters.** Narrow the view by tag, folder, when a note was made or edited, or how many links it has. Everything else fades out.
- **Activity glow.** Notes you edited in the last few days glow brighter, and the note you're typing in lights up live.
- **Time-lapse.** Press `T`, then play. Your brain grows note by note, in the order you made them, with the date counting up.
- **Export.** Save a screenshot, a 4× poster, a 360° spin video or a time-lapse video. Videos save as MP4 where the system supports it.
- **Your own words.** The Text form spells any word you type (your name, say) out of your notes. In every shape form, each group of notes gets its own region.
- **6 themes.** Cosmos, Forest, Ember, Ice, Synthwave and Mono.
- **Tuned to your device.** It times your graphics chip and aims for the sharpest picture that still leaves room for 60 fps, then remembers it for that device. When it has to save work it lowers pixel density first and keeps the glow and the fine lines. Prefer to choose? View → Quality. When you're working elsewhere in Obsidian it slows to 30 fps to keep your laptop cool.
- **Nice to touch.** Buttons spring, toggles stretch, theme colors sweep up the body, and a ring spreads from the note you click. Sliders stick lightly at 100%; double-click one to reset it. Optional click sounds are in the View panel. All of it respects your system's reduced-motion setting.
- **Welcome screen.** Opens with a greeting, a one-line recap of your week (written by your AI if you connected one), a note worth revisiting, your edit streak and your brain's size. Press Enter to fly in.
- **Optional lock.** A PIN or password, plus Touch ID on Macs that have it. Only a salted hash is kept, on that device. It hides Neuralux, not your notes: they stay plain files.
- **Works on your phone.** On Obsidian mobile the panels turn into bottom sheets, the ask box goes full width, and notes open as a full-height card. Tap a glowing dot to open it.

| Text: your own words | Time-lapse |
|---|---|
| ![Text shape](docs/text.png) | ![Time-lapse](docs/timelapse.png) |

| DNA | Filters |
|---|---|
| ![DNA](docs/dna.png) | ![Filters](docs/filter.png) |

## Install

**With BRAT (until it's in the community list):**
1. Install the **BRAT** plugin from Community plugins.
2. In BRAT, choose **Add beta plugin**, and paste `sri-kkay/neuralux`.
3. Turn on **Neuralux** under Community plugins.

**By hand:**
1. Download [neuralux.zip](https://github.com/sri-kkay/neuralux/releases/latest/download/neuralux.zip) and unzip it.
2. Move the `neuralux` folder into `<your vault>/.obsidian/plugins/`.
3. Reload Obsidian, then turn on **Neuralux** under Community plugins.

The [latest release](https://github.com/sri-kkay/neuralux/releases/latest) also has `main.js`, `styles.css` and `manifest.json` on their own.

Open it from the ribbon icon, or run **Neuralux: Open Neuralux** from the command palette.

## How notes are grouped

- If your notes have an `area` property in their frontmatter, for example `area: "[[Health]]"`, notes are grouped by area. You can change the property name in settings.
- If they don't, notes are grouped by top-level folder.
- The folders listed in settings are left out (`Templates` by default).

## Keys

| Key | Action |
|---|---|
| `1`–`9`, `0` | Switch form |
| `/` | Ask your brain (or jump to a note) |
| `M` (hold) | Ask by voice |
| `T` | Time travel |
| `Esc` | Close the open popover, recording or reader |

## Develop

```bash
npm install
npm run demo                      # make dev/demo.json, a made-up vault
npm run build                     # build dist/ and the dev preview
python3 -m http.server 5177 --directory dev
```

Open `http://localhost:5177/?data=demo.json` to preview Neuralux without Obsidian.

- To preview your own vault, run `npm run data -- /path/to/vault`, then open `http://localhost:5177/`.
- To build and copy the plugin into a vault, run `VAULT=/path/to/vault npm run build -- --prod --install`.

Built with [three.js](https://threejs.org) and esbuild.

## License

MIT
