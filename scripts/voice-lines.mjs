// Writes voice/LINES.csv and voice/LINES.md from src/shared/narrator.ts: every clip THE CUBE can say,
// with the file name the TV expects (public/voice/<file>.mp3). Run: npm run voice:lines
import { build } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';

const out = await build({ entryPoints: ['src/shared/narrator.ts'], bundle: true, platform: 'node', format: 'esm', write: false, logLevel: 'warning' });
const N = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
const { ROSTER } = await import('data:text/javascript;base64,' + Buffer.from((await build({ entryPoints: ['src/domain/profiles.ts'], bundle: true, platform: 'node', format: 'esm', write: false })).outputFiles[0].text).toString('base64'));

const rows = N.clipList().map((r) => ({ file: `${r.clip}.mp3`, cue: r.cue, prio: r.prio, when: r.when, text: r.text, note: '' }));
for (const p of ROSTER) rows.push({ file: `${N.nameClip(p.id)}.mp3`, cue: 'NAME', prio: '—', when: 'Said before the lines that name a subject.', text: `${N.spokenName(p.id)}.`, note: `Pronunciation: ${N.NAME_HINT[p.id] ?? ''}` });
const q = (x) => `"${String(x).replace(/"/g, '""')}"`;
mkdirSync('voice', { recursive: true });
writeFileSync('voice/LINES.csv', '﻿' + ['file,moment,priority,when,text,note', ...rows.map((r) => [r.file, r.cue, r.prio, r.when, r.text, r.note].map(q).join(','))].join('\r\n') + '\r\n');
let md = `# THE CUBE — lines to generate\n\nGenerated from \`src/shared/narrator.ts\` (\`npm run voice:lines\`). ${rows.length} clips. Save each as \`public/voice/<file>\`; the TV uses a clip only when every clip of a line exists, otherwise it falls back to the browser voice.\n`;
for (const c of N.CUES) {
  md += `\n## ${c.id} · ${N.PRIO_NAME[c.prio]}\n${c.when}${c.name ? ' Preceded by the name clip.' : ''}\n\n`;
  c.lines.forEach((t, i) => { md += `- \`${N.clipId(c.id, i)}.mp3\` — ${t}\n`; });
}
md += `\n## NAMES\nOne clip per subject, said before lines that name them.\n\n`;
for (const p of ROSTER) md += `- \`${N.nameClip(p.id)}.mp3\` — ${N.spokenName(p.id)}. (${N.NAME_HINT[p.id] ?? ''})\n`;
writeFileSync('voice/LINES.md', md);
console.log(`voice/LINES.csv + voice/LINES.md: ${rows.length} clips`);
