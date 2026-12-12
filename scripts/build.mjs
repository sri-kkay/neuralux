import * as esbuild from 'esbuild';
import fs from 'fs';
import path from 'path';
const vault = process.env.VAULT || path.join(process.env.HOME, 'Documents/SECOND BRAIN');
const out = path.join(vault, '.obsidian/plugins/brain-view');
const prod = process.argv.includes('--prod');
await esbuild.build({ entryPoints: ['src/main.js'], bundle: true, format: 'cjs', platform: 'browser', target: 'es2020', external: ['obsidian'], outfile: 'dist/main.js', minify: prod, legalComments: 'none' });
await esbuild.build({ entryPoints: ['dev/dev.js'], bundle: true, format: 'iife', target: 'es2020', outfile: 'dev/dev.bundle.js', sourcemap: true });
fs.copyFileSync('src/styles.css', 'dist/styles.css');
fs.copyFileSync('src/styles.css', 'dev/styles.css');
fs.writeFileSync('dist/manifest.json', JSON.stringify({ id: 'brain-view', name: 'Brain View', version: '1.1.0', minAppVersion: '1.5.0', description: 'Your vault as a living nervous system: a glowing particle brain, spine timeline and 9 morphing forms, including your own shapes.', author: 'Sri', isDesktopOnly: false }, null, 2));
if (process.argv.includes('--install')) {
  fs.mkdirSync(out, { recursive: true });
  for (const f of ['main.js', 'styles.css', 'manifest.json']) fs.copyFileSync(path.join('dist', f), path.join(out, f));
  console.log('installed ->', out);
}
console.log('built');
