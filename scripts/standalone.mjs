import fs from 'fs';
const css = fs.readFileSync('dev/styles.css', 'utf8');
const js = fs.readFileSync('dev/dev.bundle.js', 'utf8').replace(/\/\/# sourceMappingURL=.*$/m, '');
const data = fs.readFileSync('dev/data.json', 'utf8');
const html = `<!doctype html><html><head><meta charset="utf-8"><title>Brain View</title><style>${css}html,body{margin:0;height:100%;background:#000}#app{position:fixed;inset:0}</style></head><body><div id="app"></div><script>window.__BV_DATA=${data}</script><script>${js}</script></body></html>`;
fs.writeFileSync('dev/standalone.html', html);
console.log('ok', (html.length/1024|0)+'KB');
