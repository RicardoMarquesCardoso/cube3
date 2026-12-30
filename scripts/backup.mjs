// Backup / export of the CUBE³ data to backups/<date>/ (git-ignored).
//   node scripts/backup.mjs                                   events and life curves (public data)
//   CUBE3_SERVICE_KEY=… node scripts/backup.mjs               also telemetry (+ CSV) and secrets
// The service key is in the Supabase dashboard (Settings → API). Never commit it or give it to CI.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const net = readFileSync(new URL('../src/client/net.ts', import.meta.url), 'utf8');
const url = process.env.CUBE3_URL || net.match(/SUPABASE_URL = '([^']+)'/)[1];
const service = process.env.CUBE3_SERVICE_KEY;
const key = service || net.match(/ANON_KEY = '([^']+)'/)[1];

const TABLES = [['cube3_events', 'id'], ['cube3_lives', 'key'], ...(service ? [['cube3_telemetry', 'id'], ['cube3_secrets', 'event_id']] : [])];
const dir = `${process.argv[2] || 'backups'}/${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}`;
mkdirSync(dir, { recursive: true });

async function all(table, order) {
  const rows = [];
  for (let from = 0; ; ) {
    const r = await fetch(`${url}/rest/v1/${table}?select=*&order=${order}`, { headers: { apikey: key, Authorization: `Bearer ${key}`, Range: `${from}-${from + 999}` } });
    if (!r.ok) throw new Error(`${table}: ${r.status} ${await r.text()}`);
    const page = await r.json();
    rows.push(...page);
    if (!page.length) return rows;
    from += page.length;
    if (page.length < 1000) return rows;
  }
}
const cell = (v) => `"${String(typeof v === 'object' && v !== null ? JSON.stringify(v) : v ?? '').replace(/"/g, '""')}"`;

for (const [table, order] of TABLES) {
  const rows = await all(table, order);
  writeFileSync(`${dir}/${table}.json`, JSON.stringify(rows));
  if (table === 'cube3_telemetry' && rows.length) {
    const cols = Object.keys(rows[0]);
    writeFileSync(`${dir}/${table}.csv`, [cols.join(','), ...rows.map((x) => cols.map((c) => cell(x[c])).join(','))].join('\n'));
  }
  console.log(`${table}: ${rows.length} rows`);
}
console.log(`saved to ${dir}/${service ? '' : ' (public data only: set CUBE3_SERVICE_KEY for telemetry and secrets)'}`);
