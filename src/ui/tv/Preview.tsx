// TV preview (npm run preview → .preview/index.html): the real TV screens rendered from sample states, without a
// server. ?f=<key> shows one fixture full screen (← → step through them); no ?f lists them all. &shot=1 hides the
// preview bar, for scripts/tv-shots.py. Fixtures come from tests/tv-fixtures.ts (window.TV_FIXTURES).
import { createRoot } from 'react-dom/client';
import { useEffect } from 'react';
import { advance } from '../../shared/engine';
import { commentary } from '../../shared/commentary';
import type { TvFixture } from '../../../tests/tv-fixtures';
import { TvLink, TvShell } from './Shell';

declare global { interface Window { TV_FIXTURES?: TvFixture[] } }
const all = window.TV_FIXTURES ?? [];
const q = new URLSearchParams(location.search);
const shot = q.has('shot');
const go = (k: string) => { const u = new URLSearchParams(location.search); u.set('f', k); location.search = u.toString(); };

function Bar({ i }: { i: number }) {
  const fx = all[i];
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' && i < all.length - 1) go(all[i + 1].key);
      if (e.key === 'ArrowLeft' && i > 0) go(all[i - 1].key);
      if (e.key === 'Escape') location.search = '';
    };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, [i]);
  return <div className="pv-bar"><a href="?">ALL</a><b>{i + 1}/{all.length} · {fx.key}</b><span>{fx.title}</span><small>← → · ESC</small></div>;
}

function One({ fx }: { fx: TvFixture }) {
  if (!fx.state) return <TvLink code="K7Q4XZ" />;
  const s = advance(fx.state, fx.now);
  const moment = fx.moment ? { cur: { m: fx.moment.m, started: fx.now - fx.moment.t, quotes: {} }, t: fx.moment.t } : { cur: null, t: 0 };
  return <TvShell s={s} now={fx.now} link="live" lives={fx.lives} lines={commentary(fx.state)} narr={fx.narr ?? null} moment={moment}
    banner={fx.banner ? { text: fx.banner, until: fx.now + 5000 } : null} voice onVoice={() => {}} sfxLow={false} onSfx={() => {}} />;
}

function Index() {
  const groups = [...new Set(all.map((f) => f.group))];
  return (
    <div className="pv-index">
      <h1>CUBE³ · TV PREVIEW <small>{all.length} sample states · 1920×1080</small></h1>
      {groups.map((g) => (
        <section key={g}><h2>{g}</h2>
          <ul>{all.filter((f) => f.group === g).map((f) => <li key={f.key}><a href={`?f=${f.key}`}><b>{f.key}</b> {f.title}</a></li>)}</ul>
        </section>
      ))}
    </div>
  );
}

const i = all.findIndex((f) => f.key === q.get('f'));
createRoot(document.getElementById('root')!).render(i < 0 ? <Index /> : <>{<One fx={all[i]} />}{!shot && <Bar i={i} />}</>);
