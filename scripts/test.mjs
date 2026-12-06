// Runs tests/*.test.ts with Node's test runner, compiled by esbuild (no extra dependencies).
import { build } from 'esbuild';
import { readdirSync, mkdirSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const files = readdirSync('tests').filter((f) => f.endsWith('.test.ts'));
rmSync('.test-out', { recursive: true, force: true });
mkdirSync('.test-out');
await build({ entryPoints: files.map((f) => `tests/${f}`), outdir: '.test-out', bundle: true, platform: 'node', format: 'esm', outExtension: { '.js': '.mjs' }, logLevel: 'warning' });
const r = spawnSync(process.execPath, ['--test', ...files.map((f) => `.test-out/${f.replace('.ts', '.mjs')}`)], { stdio: 'inherit' });
process.exit(r.status ?? 1);
