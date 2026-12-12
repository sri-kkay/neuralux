import * as esbuild from 'esbuild';
import fs from 'fs';
import path from 'path';
// --install copies the plugin into a vault: set VAULT=/path/to/vault or put that path in a .vault file
const vault = process.env.VAULT || (fs.existsSync('.vault') ? fs.readFileSync('.vault', 'utf8').trim() : '');
const prod = process.argv.includes('--prod');
await esbuild.build({ entryPoints: ['src/main.js'], bundle: true, format: 'cjs', platform: 'browser', target: 'es2020', external: ['obsidian'], outfile: 'dist/main.js', minify: prod, legalComments: 'none' });
await esbuild.build({ entryPoints: ['dev/dev.js'], bundle: true, format: 'iife', target: 'es2020', outfile: 'dev/dev.bundle.js', sourcemap: true });
fs.copyFileSync('src/styles.css', 'dist/styles.css');
fs.copyFileSync('src/styles.css', 'dev/styles.css');
fs.copyFileSync('manifest.json', 'dist/manifest.json');
if (process.argv.includes('--install')) {
  if (!vault) throw new Error('Set VAULT=/path/to/your/vault (or write it in a .vault file) to install');
  const out = path.join(vault, '.obsidian/plugins/brain-view');
  fs.mkdirSync(out, { recursive: true });
  for (const f of ['main.js', 'styles.css', 'manifest.json']) fs.copyFileSync(path.join('dist', f), path.join(out, f));
  console.log('installed ->', out);
}
console.log('built');
