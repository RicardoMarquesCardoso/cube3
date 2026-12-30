// Local test server: serves docs/ and emulates the edge function (/act) and the read-only REST view (/events)
// with the real server code and an in-memory store. Open http://localhost:8787/?api=http://localhost:8787&dev=a
import { build } from 'esbuild';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { extname, join } from 'node:path';

mkdirSync('.test-out', { recursive: true });
await build({ entryPoints: ['server/handler.ts'], bundle: true, platform: 'node', format: 'esm', outfile: '.test-out/handler.mjs', logLevel: 'warning' });
const { handle, MemoryStore } = await import(new URL('../.test-out/handler.mjs', import.meta.url).href);

const port = Number(process.env.PORT || 8787);
const store = new MemoryStore();
let skew = Number(process.env.SKEW_MS || 0); // simulate a phone/server clock difference
const env = {
  now: () => Date.now() + skew, rng: Math.random,
  groupCode: process.env.CUBE3_GROUP_CODE,
  sha256: async (s) => createHash('sha256').update('cube3:' + s).digest('hex'),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
};
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.mp3': 'audio/mpeg', '.jpg': 'image/jpeg', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  if (url.pathname === '/act' && req.method === 'POST') {
    let body = ''; for await (const c of req) body += c;
    let j = null; try { j = JSON.parse(body); } catch { /* bad */ }
    const out = await handle(j, store, env);
    res.writeHead(200, { ...cors, 'Content-Type': 'application/json' }); return res.end(JSON.stringify(out));
  }
  if (url.pathname === '/events') {
    const rows = [...store.rows.values()].filter((r) => {
      const id = url.searchParams.get('id'), act = url.searchParams.get('active'), ph = url.searchParams.get('phase');
      if (id) return r.id === id.replace(/^eq\./, '');
      if (act) return r.active === (act === 'eq.true');
      if (ph) return r.state.phase === ph.replace(/^eq\./, '') && (url.searchParams.get('state->>official') !== 'eq.true' || r.state.official === true);
      return true;
    }).map((r) => ({ id: r.id, version: r.version, state: r.state }));
    res.writeHead(200, { ...cors, 'Content-Type': 'application/json' }); return res.end(JSON.stringify(rows));
  }
  if (url.pathname === '/lives') {
    const ev = (url.searchParams.get('event_id') || '').replace(/^eq\./, '');
    if (ev) {
      const rows = [...store.lives.entries()].filter(([k]) => k.startsWith(ev + ':')).map(([k, r]) => ({ match_id: k.slice(ev.length + 1), game: r.row.game, life: r.row.life, curve: r.row.curve }));
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json' }); return res.end(JSON.stringify(rows));
    }
    const key = (url.searchParams.get('key') || '').replace(/^eq\./, '');
    const r = store.lives.get(key);
    const rows = r ? [{ key, game: r.row.game, life: r.row.life, curve: r.row.curve, t0: r.row.t0, version: r.version }] : [];
    res.writeHead(200, { ...cors, 'Content-Type': 'application/json' }); return res.end(JSON.stringify(rows));
  }
  if (url.pathname === '/__skew') { skew = Number(url.searchParams.get('ms') || 0); res.writeHead(200); return res.end('ok'); }
  if (url.pathname === '/__telemetry') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(store.telemetry)); }
  const p = join('docs', url.pathname === '/' ? 'index.html' : url.pathname);
  if (!existsSync(p)) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'Content-Type': TYPES[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
}).listen(port, () => console.log(`dev server on http://localhost:${port}/?api=http://localhost:${port}&dev=a`));
