// Phone: PROFILES from the entry screen. Read-only; numbers come from src/shared/history.ts.
import { Avatar } from './Screens';
import { ROSTER, nameOf } from '../domain/profiles';
import { formatName } from '../domain/event';
import { registryOrder, gamePct, type History } from '../shared/history';

const N2 = (n: number) => String(n).padStart(2, '0');
const ord = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'TH' : ['TH', 'ST', 'ND', 'RD'][n % 10] ?? 'TH'}`;
const date = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' }).toUpperCase();

function Head({ kicker, title, onBack }: { kicker: string; title: string; onBack: () => void }) {
  return (
    <div className="col" style={{ gap: 6 }}>
      <div className="row">
        <span className="mono kicker">{kicker}</span>
        <button className="btn ghost sm" onClick={onBack}>{'◂'} Back</button>
      </div>
      {title && <h1>{title}</h1>}
    </div>
  );
}

export function Profiles({ h, error, onOpen, onBack, onRetry }: {
  h: History | null; error: boolean; onOpen: (id: string) => void; onBack: () => void; onRetry: () => void;
}) {
  const n = h?.editions.length ?? 0;
  return (
    <div className="col" style={{ gap: 12 }}>
      <Head kicker="// SUBJECT REGISTRY" title="PROFILES." onBack={onBack} />
      <div className="panel mono" style={{ fontSize: 10, letterSpacing: '.12em', color: 'var(--mute)', padding: '8px 12px' }}>
        {error ? <>ARCHIVE UNREACHABLE. <button className="linkbtn mono" style={{ minHeight: 0, padding: 0, fontSize: 10 }} onClick={onRetry}>RETRY</button></>
          : !h ? 'READING THE ARCHIVE…'
          : n ? <>{n} OFFICIAL {n === 1 ? 'EDITION' : 'EDITIONS'} {'·'} LAST {date(h.editions[n - 1].at)}</>
          : 'NO OFFICIAL EDITIONS YET. THE OPERATOR MARKS AN EDITION OFFICIAL IN OPS.'}
      </div>
      <div className="col" style={{ gap: 3 }}>
        {(h ? registryOrder(h, ROSTER) : ROSTER.map((p) => p.id)).map((id, i) => {
          const p = h?.profiles[id];
          return (
            <button key={id} className="prow" onClick={() => onOpen(id)} aria-label={`Open ${nameOf(id)}`}>
              <span className="mono" style={{ width: 18, fontSize: 10, color: 'var(--dim)' }}>{N2(i + 1)}</span>
              <Avatar id={id} size={36} on={!!p?.titles} />
              <span className="col" style={{ gap: 1, flex: 1, alignItems: 'flex-start' }}>
                <b style={{ letterSpacing: '.08em' }}>{nameOf(id)}</b>
                <small className="mono">{p?.editions ? `${p.editions} ED · ${p.w}W ${p.d}D ${p.l}L` : 'NO RECORDS'}</small>
              </span>
              <span className="col" style={{ gap: 1, alignItems: 'flex-end' }}>
                <b className={p?.titles ? 'acc' : ''} style={{ fontSize: 17, lineHeight: 1, color: p?.titles ? undefined : 'var(--dim)' }}>{p?.titles ? `${p.titles}×` : '—'}</b>
                <small className="mono">{p?.titles ? (p.titles === 1 ? 'TITLE' : 'TITLES') : p?.best ? `BEST ${ord(p.best)}` : ''}</small>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function ProfileFile({ id, h, onBack, onOpen }: { id: string; h: History | null; onBack: () => void; onOpen: (id: string) => void }) {
  const p = h?.profiles[id];
  const eds = new Map((h?.editions ?? []).map((e) => [e.n, e]));
  const pct = p ? gamePct(p) : null;
  const idx = ROSTER.findIndex((x) => x.id === id);
  const stats = [
    { k: 'EDITIONS', v: String(p?.editions ?? 0) },
    { k: 'TITLES', v: String(p?.titles ?? 0), hot: !!p?.titles },
    { k: 'MATCHES', v: p ? `${p.w}-${p.d}-${p.l}` : '0-0-0', sub: 'W-D-L' },
    { k: 'GAMES', v: pct === null ? '—' : `${pct}%`, sub: p && pct !== null ? `${p.gw}–${p.gl}` : '' },
  ];
  return (
    <div className="col" style={{ gap: 14 }}>
      <Head kicker={`// SUBJECT FILE ${N2(idx + 1)}/${N2(ROSTER.length)}`} title="" onBack={onBack} />
      <div className="row" style={{ justifyContent: 'flex-start', gap: 14 }}>
        <Avatar id={id} size={104} on />
        <div className="col" style={{ gap: 4 }}>
          <div style={{ fontSize: 34, fontWeight: 700, letterSpacing: '.08em', lineHeight: 1 }}>{nameOf(id)}</div>
          {p?.titles ? <div className="mono acc" style={{ fontSize: 12, letterSpacing: '.1em' }}>{p.titles}× CHAMPION {'·'} {p.titleEds.map((n) => `#${N2(n)}`).join(' ')}</div>
            : <div className="mono note">{p?.editions ? 'NO TITLES YET' : 'NO OFFICIAL EDITIONS PLAYED'}</div>}
          {p?.best && <div className="mono note">BEST FINISH {ord(p.best)}</div>}
        </div>
      </div>

      <div className="grid4">
        {stats.map((x) => (
          <div key={x.k} className="panel col" style={{ gap: 2, padding: '8px 8px' }}>
            <span className="mono label" style={{ fontSize: 9 }}>{x.k}</span>
            <b className={x.hot ? 'acc' : ''} style={{ fontSize: 18 }}>{x.v}</b>
            {x.sub && <small className="mono" style={{ fontSize: 9, color: 'var(--dim)' }}>{x.sub}</small>}
          </div>
        ))}
      </div>

      {p && p.finishes.length > 0 && (
        <div className="col" style={{ gap: 6 }}>
          <span className="mono kicker">// FINISHES</span>
          <div className="row" style={{ justifyContent: 'flex-start', gap: 4, flexWrap: 'wrap' }}>
            {p.finishes.slice(0, 10).map((f) => (
              <div key={f.n} className={`fin ${f.champion ? 'on' : ''}`} title={`Edition #${N2(f.n)}: ${ord(f.place)} of ${f.of}`}>
                <b>{f.champion ? '★' : f.place}</b><small className="mono">#{N2(f.n)}</small>
              </div>
            ))}
          </div>
        </div>
      )}

      {p && p.rivals.length > 0 && (
        <div className="col" style={{ gap: 4 }}>
          <span className="mono kicker">// RIVALS</span>
          {p.rivals.slice(0, 5).map((r) => (
            <button key={r.id} className="prow sm" onClick={() => onOpen(r.id)} aria-label={`Open ${nameOf(r.id)}`}>
              <Avatar id={r.id} size={28} />
              <b style={{ flex: 1, letterSpacing: '.06em', textAlign: 'left' }}>{nameOf(r.id)}</b>
              <span className="mono" style={{ fontSize: 13, color: r.w > r.l ? 'var(--a)' : r.w < r.l ? '#FF8A5C' : 'var(--ink)' }}>{r.w}-{r.d}-{r.l}</span>
              <small className="mono" style={{ width: 64, textAlign: 'right', color: 'var(--dim)' }}>{r.streak && r.streak.n >= 2 ? `${r.streak.r === 'W' ? 'WON' : r.streak.r === 'L' ? 'LOST' : 'DREW'} ${r.streak.n}` : ''}</small>
            </button>
          ))}
          <span className="mono note">MATCHES W-D-L · LAST RESULTS IN A ROW</span>
        </div>
      )}

      {p && p.finishes.length > 0 && (
        <div className="col" style={{ gap: 4 }}>
          <span className="mono kicker">// HISTORY</span>
          {p.finishes.slice(0, 8).map((f) => {
            const e = eds.get(f.n);
            return (
              <div key={f.n} className="hrow mono">
                <span style={{ width: 34, color: 'var(--dim)' }}>#{N2(f.n)}</span>
                <span className="col" style={{ gap: 0, flex: 1 }}>
                  <span>{e?.format ? formatName(e.format).toUpperCase() : '—'} {'·'} {e?.players.length ?? f.of}P</span>
                  <small style={{ color: 'var(--dim)' }}>{e ? `${date(e.at)} · ${e.cube ?? ''} · CHAMPION ${nameOf(e.champion)}` : ''}</small>
                </span>
                <b className={f.champion ? 'acc' : ''} style={{ fontSize: 14 }}>{ord(f.place)}</b>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
