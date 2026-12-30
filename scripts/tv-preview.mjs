// Builds the TV preview into .preview/ (not published): sample states from tests/tv-fixtures.ts, played through the
// real server code, rendered by the real TV screens (src/ui/tv/). Open .preview/index.html in a browser, or run
// `npm run shots` to capture every state at 1920×1080.
//   node scripts/tv-preview.mjs
import { build } from 'esbuild';
import { mkdirSync, rmSync, writeFileSync, readFileSync, copyFileSync, cpSync, readdirSync } from 'node:fs';

const out = '.preview';
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// 1. the fixtures: play the events (node), keep the states as JSON
await build({ entryPoints: ['tests/tv-fixtures.ts'], bundle: true, platform: 'node', format: 'esm', outfile: `${out}/fixtures.mjs`, logLevel: 'warning' });
const { tvFixtures } = await import(new URL(`../${out}/fixtures.mjs`, import.meta.url).href);
const fixtures = await tvFixtures();
writeFileSync(`${out}/fixtures.js`, `window.TV_FIXTURES = ${JSON.stringify(fixtures)};\n`);
rmSync(`${out}/fixtures.mjs`);

// 2. the page: the TV screens with the app's own stylesheet and portrait scripts
await build({
  entryPoints: ['src/ui/tv/Preview.tsx'], bundle: true, format: 'iife', target: 'es2020', jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' }, outfile: `${out}/preview.js`, legalComments: 'none', logLevel: 'warning',
});
for (const f of readdirSync('public')) if (f.startsWith('x3-') && f.endsWith('.js')) copyFileSync(`public/${f}`, `${out}/${f}`);
cpSync('public/portraits', `${out}/portraits`, { recursive: true });
const css = readFileSync('src/styles.css', 'utf8');
writeFileSync(`${out}/index.html`, `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>CUBE³ · TV preview</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@400;600;700&family=JetBrains+Mono:wght@400;700&display=swap">
<script>
// same pseudo-random sequence on every load, so the glitch background is identical between captures
(function () { var s = 20261209; Math.random = function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; })();
</script>
<style>${css}
.pv-bar{position:fixed;left:0;right:0;bottom:0;z-index:9999;display:flex;gap:18px;align-items:center;padding:6px 14px;background:#000c;color:#9fb3c8;font:12px/1.4 'JetBrains Mono',monospace;letter-spacing:.06em}
.pv-bar a{color:#36E3FF}.pv-bar b{color:#fff}.pv-bar small{margin-left:auto;opacity:.6}
.pv-index{padding:32px 48px;color:#cfd8e3;font:15px/1.5 'JetBrains Mono',monospace;max-width:1100px}
.pv-index h1{font:700 28px 'Chakra Petch',sans-serif;letter-spacing:.12em;color:#fff}.pv-index h1 small{font-size:13px;color:#6b7a8c;margin-left:12px}
.pv-index h2{margin:22px 0 6px;font-size:13px;letter-spacing:.2em;color:#36E3FF;text-transform:uppercase}
.pv-index ul{list-style:none;padding:0;margin:0}.pv-index li{padding:2px 0}.pv-index a{color:#cfd8e3;text-decoration:none}
.pv-index a:hover{color:#fff}.pv-index a b{display:inline-block;min-width:240px;color:#fff}
</style>
</head>
<body>
<div id="root"></div>
<script src="x3-lagrifa.js"></script>
<script src="x3-marcelo.js"></script>
<script src="fixtures.js"></script>
<script src="preview.js"></script>
<script src="x3-avatars.js"></script>
<script src="x3-quotes.js"></script>
</body>
</html>
`);
console.log(`built ${out}/index.html · ${fixtures.length} TV states: ${fixtures.map((f) => f.key).join(' ')}`);
