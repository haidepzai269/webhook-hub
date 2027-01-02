// Ghép token thật của app + core.css/js + trang thành HTML tự chứa. Chạy: node _src/build.js
const fs = require('fs'), path = require('path');
const W = path.resolve(__dirname, '..', '..', '..', '..', '..'); // C:\webhook-hub-admin
const R = p => fs.readFileSync(path.join(W, 'apps/web/src', p), 'utf8');
const globals = R('app/(admin)/globals.css');
const tokens = globals.slice(globals.indexOf('/* Default theme styles'), globals.indexOf('@layer base'));
const flow = R('components/flow/flow.css'); const flowTok = flow.slice(flow.indexOf(':root {'), flow.indexOf('.dark {') ).concat(flow.slice(flow.indexOf('.dark {'), flow.indexOf('}', flow.indexOf('.dark {')) + 1));
const alerts = R('styles/alerts.css'); const alertTok = alerts.slice(alerts.indexOf(':root {'), alerts.indexOf('/* Banner:'));
const presets = ['brutalist', 'soft-pop', 'tangerine'].map(p => R(`styles/presets/${p}.css`)).join('\n');
const core = fs.readFileSync(path.join(__dirname, 'core.css'), 'utf8');
const extra = `:root{--font-sans-mock:"Inter";--font-inter:"Inter"}html[data-font=x]{}`;
const head = title => `<!doctype html>
<html lang="vi" data-theme-preset="default"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap">
<style>
/* ---- Token SAO CHÉP NGUYÊN VĂN từ apps/web (globals.css, flow.css, alerts.css, presets/*) ---- */
${tokens}
${flowTok}
${alertTok}
${presets}
${extra}
/* ---- Mock core ---- */
${core}
</style></head><body></body>`;
const js = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
for (const [out, title, pageJs] of [['admin.html', 'Mock — Khu admin', 'admin.js'], ['user.html', 'Mock — Console người dùng', 'user.js']]) {
  const html = head(title).replace('</body>', '') + `<script>\n${js('core.js')}\n${js(pageJs)}\n</script></html>`;
  fs.writeFileSync(path.join(__dirname, '..', out), html);
  console.log(out, (html.length / 1024).toFixed(0) + ' KB');
}
