// Builds the site into docs/ (served by GitHub Pages) and the edge function bundle.
//   node build.mjs           → docs/ + supabase/functions/cube3-act/index.ts
import { build } from 'esbuild';
import { mkdirSync, cpSync, copyFileSync, writeFileSync, readFileSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';

const out = 'docs';
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const app = await build({
  entryPoints: ['src/main.tsx'], bundle: true, minify: true, format: 'iife', target: 'es2020',
  jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' }, write: false, legalComments: 'none',
});
const js = app.outputFiles[0].contents;
const v = createHash('sha256').update(js).digest('hex').slice(0, 10);
writeFileSync(`${out}/app.js`, js);

const css = readFileSync('src/styles.css', 'utf8');
// the extra scripts get their own content hash too, so a phone never keeps an old copy (GitHub Pages caches 10 min)
const pv = (f) => `${f}?v=${createHash('sha256').update(readFileSync(`public/${f}`)).digest('hex').slice(0, 10)}`;
for (const f of readdirSync('public', { withFileTypes: true })) if (f.isFile()) copyFileSync(`public/${f.name}`, `${out}/${f.name}`);
// THE CUBE's voice: the owner's recordings public/voice/<id>.mp3 (catalog: src/shared/voice.ts);
// voice/manifest.json lists what is installed, so the TV skips a missing recording instead of failing.
mkdirSync(`${out}/voice`, { recursive: true });
const voice = existsSync('public/voice') ? readdirSync('public/voice').filter((f) => f.endsWith('.mp3')) : [];
for (const f of voice) copyFileSync(`public/voice/${f}`, `${out}/voice/${f}`);
writeFileSync(`${out}/voice/manifest.json`, JSON.stringify(voice.map((f) => f.slice(0, -4)).sort()));
cpSync('public/portraits', `${out}/portraits`, { recursive: true });
writeFileSync(`${out}/.nojekyll`, '');

// supabase-js only for Realtime; pinned version from the npm CDN. Polling works without it.
const SUPABASE_JS = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/dist/umd/supabase.js';
// hash of that exact file (from the npm package): the browser refuses it if the CDN ever serves anything else.
// Change both together: npm pack @supabase/supabase-js@<v> && openssl dgst -sha384 -binary package/dist/umd/supabase.js | openssl base64 -A
const SUPABASE_SRI = 'sha384-rwykjmWNwVxboyFmvK9OXN0wj9hnMHA2aAHtits54DuACyCq0M2PrSNxhRb+hvXT';
writeFileSync(`${out}/index.html`, `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#05070A">
<meta name="robots" content="noindex">
<link rel="manifest" href="manifest.webmanifest">
<link rel="apple-touch-icon" href="icon-180.png">
<link rel="icon" href="icon-192.png">
<title>CUBE³</title>
<link rel="preconnect" href="https://wxsmdsadidlvbowjptkv.supabase.co">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@400;600;700&family=JetBrains+Mono:wght@400;700&display=swap">
<style>${css}</style>
</head>
<body>
<div id="root"></div>
<script src="${pv('x3-lagrifa.js')}"></script>
<script src="${pv('x3-marcelo.js')}"></script>
<script src="${SUPABASE_JS}" integrity="${SUPABASE_SRI}" crossorigin="anonymous"></script>
<script src="app.js?v=${v}"></script>
<script src="${pv('x3-avatars.js')}"></script>
<script src="${pv('x3-quotes.js')}"></script>
</body>
</html>
`);

await build({
  entryPoints: ['server/edge.ts'], bundle: true, minify: true, format: 'esm', platform: 'neutral', target: 'es2022',
  outfile: 'supabase/functions/cube3-act/index.ts', legalComments: 'none',
  banner: { js: '// @ts-nocheck\n// CUBE³ server — GENERATED from server/edge.ts by build.mjs (minified). Source: github.com/RicardoMarquesCardoso/cube3' },
});
console.log(`built docs/ (app.js ${(js.length / 1024).toFixed(0)} KB, v=${v}) and the edge function`);
