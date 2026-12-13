import * as esbuild from 'esbuild';
import fs from 'fs';
import path from 'path';
// --install copies the plugin into a vault: set VAULT=/path/to/vault or put that path in a .vault file
const vault = process.env.VAULT || (fs.existsSync('.vault') ? fs.readFileSync('.vault', 'utf8').trim() : '');
const prod = process.argv.includes('--prod');
// Obsidian's window has Node's `process`, so transformers.js decides it is on a
// server and asks for files by path and the native ONNX runtime. Neither exists
// in a plugin: make it take the browser path.
const browserOnly = { name: 'transformers-browser', setup(b) {
  b.onLoad({ filter: /@huggingface[\\/]transformers[\\/].*\.js$/ }, async (a) => {
    const src = await fs.promises.readFile(a.path, 'utf8');
    const out = src.replace(/var IS_NODE_ENV = [^;]+;/, 'var IS_NODE_ENV = false;');
    if (out === src) throw new Error('transformers.js: IS_NODE_ENV not found, update the build patch');
    return { contents: out, loader: 'js' };
  });
} };
await esbuild.build({ entryPoints: ['src/main.js'], bundle: true, format: 'cjs', platform: 'browser', target: 'es2020', external: ['obsidian'], plugins: [browserOnly], outfile: 'dist/main.js', minify: prod, legalComments: 'none' });
await esbuild.build({ entryPoints: ['dev/dev.js'], bundle: true, format: 'iife', target: 'es2020', plugins: [browserOnly], outfile: 'dev/dev.bundle.js', sourcemap: true });
fs.copyFileSync('src/styles.css', 'dist/styles.css');
fs.copyFileSync('src/styles.css', 'dev/styles.css');
fs.copyFileSync('manifest.json', 'dist/manifest.json');
if (process.argv.includes('--install')) {
  if (!vault) throw new Error('Set VAULT=/path/to/your/vault (or write it in a .vault file) to install');
  const out = path.join(vault, '.obsidian/plugins/neuralux');
  fs.mkdirSync(out, { recursive: true });
  for (const f of ['main.js', 'styles.css', 'manifest.json']) fs.copyFileSync(path.join('dist', f), path.join(out, f));
  console.log('installed ->', out);
}
console.log('built');
