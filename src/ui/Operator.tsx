// Operator (host) powers: the safety net for the physical world.
import { useEffect, useRef, useState } from 'react';
import type { Action, EventState } from '../shared/engine';
import { nameOf } from '../domain/profiles';
import { koAll, koLabel, canStart } from '../shared/engine';

function HoldButton({ label, onDone, disabled }: { label: string; onDone: () => void; disabled?: boolean }) {
  const [p, setP] = useState(0); const t = useRef<number | null>(null);
  const stop = () => { if (t.current) clearInterval(t.current); t.current = null; setP(0); };
  const start = () => {
    stop(); const t0 = Date.now();
    t.current = window.setInterval(() => { const v = Math.min(100, ((Date.now() - t0) / 1200) * 100); setP(v); if (v >= 100) { stop(); onDone(); } }, 30);
  };
  return (
    <button className="lc-bar-btn lc-reset mono" style={{ minHeight: 48 }} disabled={disabled} onPointerDown={start} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()} onClick={(e) => { if (e.detail === 0) onDone(); }}>
      <span className="lc-reset-fill" style={{ width: `${p}%` }} /><span>{label}</span>
    </button>
  );
}
/** An operator correction takes two taps: the first one arms the button. */
function Sure({ label, onSure, disabled }: { label: string; onSure: () => void; disabled?: boolean }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (!armed) return; const t = setTimeout(() => setArmed(false), 3000); return () => clearTimeout(t); }, [armed]);
  return <button className={`btn sm ${armed ? 'solid' : 'ghost'}`} disabled={disabled} onClick={() => { if (armed) { setArmed(false); onSure(); } else setArmed(true); }}>{armed ? `Confirm: ${label}` : label}</button>;
}
const Row = ({ children }: { children: React.ReactNode }) => <div className="row" style={{ gap: 6, flexWrap: 'wrap', justifyContent: 'flex-start' }}>{children}</div>;
const Sm = (p: { onClick: () => void; children: React.ReactNode; disabled?: boolean }) => <button className="btn ghost sm" disabled={p.disabled} onClick={p.onClick}>{p.children}</button>;

export function OperatorPanel({ s, me, act, busy, onClose }: { s: EventState; me: string; act: (a: Action) => void; busy: boolean; onClose: () => void }) {
  const others = s.players.filter((p) => p !== me);
  const humans = others.filter((p) => !/^bot\d$/.test(p));
  const [pick, setPick] = useState<string | null>(null);
  const L = s.league, cur = L ? L.matches.filter((m) => m.round <= L.round + 1 || m.status !== 'ready' || canStart(L, m, s.away)).slice().reverse() : [];
  return (
    <div className="overlay" style={{ cursor: 'default', placeContent: 'stretch', justifyItems: 'stretch', overflowY: 'auto', textAlign: 'left', gap: 14, padding: 18 }} role="dialog" aria-label="Operator controls">
      <div className="row"><b className="acc" style={{ letterSpacing: '.14em' }}>OPERATOR CONSOLE // {s.code}</b><button className="btn ghost sm" onClick={onClose}>Close</button></div>
      <p className="mono note">Corrections are logged in the telemetry. Use them when the physical world and the system disagree.</p>

      <LinkCentral s={s} act={act} busy={busy} />

      {s.phase !== 'cancelled' && (
        <div className="panel col" style={{ gap: 8 }}>
          <span className="mono label">OFFICIAL EDITION {'·'} <b className={s.official ? 'acc' : ''}>{s.official ? 'YES' : 'NO'}</b></span>
          <Row><Sm disabled={busy} onClick={() => act({ type: 'hostSetOfficial', official: !s.official })}>{s.official ? 'Remove official mark' : 'Mark as official'}</Sm></Row>
          <span className="mono note">Only official editions count for profiles and history. Leave test protocols unmarked. Can be changed after the champion is known.</span>
        </div>
      )}

      {(s.phase === 'league' || s.phase === 'ko') && (
        <div className="panel col" style={{ gap: 8 }}>
          <span className="mono label">AWAY FROM THE TABLES</span>
          <Row>{s.players.filter((p) => !/^bot\d$/.test(p)).map((p) => {
            const away = !!s.away?.includes(p);
            return <Sm key={p} disabled={busy} onClick={() => act({ type: 'setAway', player: p, away: !away })}>{away ? `${nameOf(p)} · AWAY ✓` : nameOf(p)}</Sm>;
          })}</Row>
          <span className="mono note">An away player is skipped when pairing: others are not kept waiting for him. Tap again when he is back.</span>
        </div>
      )}

      {s.phase === 'draft' && s.draft && (
        <div className="panel col" style={{ gap: 8 }}>
          <span className="mono label">ADVANCE THE DRAFT (TESTS)</span>
          <Row>
            <Sm disabled={busy || !!s.draft.transferUntil} onClick={() => act({ type: 'hostSkipDraft', scope: 'pick' })}>Skip pick</Sm>
            <Sm disabled={busy || !!s.draft.transferUntil} onClick={() => act({ type: 'hostSkipDraft', scope: 'pack' })}>Skip pack</Sm>
            <Sm disabled={busy} onClick={() => { act({ type: 'hostSkipDraft', scope: 'draft' }); onClose(); }}>Skip to deckbuilding</Sm>
          </Row>
        </div>
      )}
      {s.phase === 'draft' && s.draft && !s.draft.transferUntil && (
        <div className="panel col" style={{ gap: 8 }}>
          <span className="mono label">FORCE A PICK CONFIRMATION</span>
          <Row>{s.players.filter((p) => !s.draft!.confirmed[p]).map((p) => <Sm key={p} disabled={busy} onClick={() => act({ type: 'hostForceConfirm', player: p })}>{nameOf(p)}</Sm>)}</Row>
        </div>
      )}
      {s.phase === 'deckbuilding' && s.deck && (
        <div className="panel col" style={{ gap: 8 }}>
          <span className="mono label">DECKBUILDING ({s.players.filter((p) => s.deck!.ready[p] !== undefined).length}/{s.players.length} READY)</span>
          <Row><Sm disabled={busy} onClick={() => { act({ type: 'hostStartPlay' }); onClose(); }}>Start play now</Sm></Row>
          <span className="mono note">Ends deckbuilding even if someone has not tapped READY.</span>
        </div>
      )}
      {s.phase === 'league' && L && (
        <div className="panel col" style={{ gap: 8 }}>
          <span className="mono label">SET A LEAGUE RESULT</span>
          <Row>{cur.map((m) => <Sm key={m.id} onClick={() => setPick(pick === m.id ? null : m.id)}>{`R${m.round}T${m.table} ${nameOf(m.a)}–${nameOf(m.b)}${m.score ? ` ${m.score.a}–${m.score.b}` : ''}`}</Sm>)}</Row>
          {pick && (() => {
            const m = L.matches.find((x) => x.id === pick)!;
            return <Row>{([[2, 0], [1, 1], [0, 2]] as const).map(([a, b]) => <Sure key={`${m.id}${a}${b}`} disabled={busy} label={`${nameOf(m.a)} ${a}–${b} ${nameOf(m.b)}`} onSure={() => { act({ type: 'hostSetMatch', id: m.id, a, b }); setPick(null); }} />)}</Row>;
          })()}
        </div>
      )}
      {s.phase === 'ko' && s.ko && (
        <div className="panel col" style={{ gap: 8 }}>
          <span className="mono label">IMPOSE AN ELIMINATION WINNER</span>
          {koAll(s.ko).map((m) => {
            if (!m || m.status === 'completed') return null; const k = m.key;
            return <Row key={k}><span className="mono" style={{ fontSize: 10, width: 72 }}>{koLabel(s, k)}</span>
              <Sure disabled={busy} label={`${nameOf(m.a)} wins`} onSure={() => act({ type: 'hostSetKo', key: k, winner: m.a })} />
              <Sure disabled={busy} label={`${nameOf(m.b)} wins`} onSure={() => act({ type: 'hostSetKo', key: k, winner: m.b })} /></Row>;
          })}
        </div>
      )}
      {(s.phase === 'ko' || s.phase === 'champion') && koAll(s.ko).some((m) => m.status === 'completed') && (
        <div className="panel col" style={{ gap: 8 }}>
          <span className="mono label">RE-OPEN A RESULT</span>
          <Row>{koAll(s.ko).filter((m) => m.status === 'completed').map((m) => <Sure key={m.key} disabled={busy} label={`${koLabel(s, m.key)} · ${nameOf(m.a)}–${nameOf(m.b)}`} onSure={() => act({ type: 'hostReopenKo', key: m.key })} />)}</Row>
          <span className="mono note">Only while the matches that follow from it have not started.</span>
        </div>
      )}
      {s.phase === 'lobby' && (
        <div className="panel col" style={{ gap: 8 }}>
          <span className="mono label">TEST BOTS ({s.players.filter((p) => /^bot\d$/.test(p)).length})</span>
          <Row><Sm disabled={busy || s.players.length >= 10} onClick={() => act({ type: 'hostAddBot' })}>+ Add bot</Sm></Row>
          <span className="mono note">Bots vote and pick instantly, confirm results of their matches and play bot-vs-bot matches alone. Remove them below.</span>
        </div>
      )}
      {s.phase === 'lobby' && others.length > 0 && (
        <div className="panel col" style={{ gap: 8 }}>
          <span className="mono label">REMOVE FROM LOBBY</span>
          <Row>{others.map((p) => <Sm key={p} disabled={busy} onClick={() => act({ type: 'hostKick', player: p })}>{nameOf(p)}</Sm>)}</Row>
        </div>
      )}
      {humans.length > 0 && (
        <div className="panel col" style={{ gap: 8 }}>
          <span className="mono label">RELEASE AN IDENTITY (NEW PHONE / DEAD BATTERY)</span>
          <Row>{humans.map((p) => <Sm key={p} disabled={busy} onClick={() => act({ type: 'hostRelease', player: p })}>{nameOf(p)}</Sm>)}</Row>
          <span className="mono label">TRANSFER OPERATOR ROLE</span>
          <Row>{humans.map((p) => <Sm key={p} disabled={busy} onClick={() => { act({ type: 'hostTransfer', player: p }); onClose(); }}>{nameOf(p)}</Sm>)}</Row>
        </div>
      )}
      {s.phase !== 'champion' && <HoldButton label="HOLD · TERMINATE PROTOCOL" disabled={busy} onDone={() => { act({ type: 'hostCancel' }); onClose(); }} />}
    </div>
  );
}

/** OPS → LINK CENTRAL: type the code shown on the TV (…/cube3/#central). */
function LinkCentral({ s, act, busy }: { s: EventState; act: (a: Action) => void; busy: boolean }) {
  const [code, setCode] = useState('');
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const ok = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/.test(clean);
  const linked = s.centrals ?? [];
  return (
    <div className="panel col" style={{ gap: 8 }}>
      <span className="mono label">LINK CENTRAL (TV)</span>
      <span className="mono note">On the PC connected to the TV open ricardomarquescardoso.github.io/cube3/#central and type the code it shows.</span>
      <Row>
        <input className="mono" aria-label="Central code" placeholder="ABC-123" value={code} maxLength={7} autoCapitalize="characters" autoComplete="off" spellCheck={false}
          onChange={(e) => setCode(e.target.value)} style={{ flex: 1, minWidth: 0, height: 44, fontSize: 20, letterSpacing: '.2em', textAlign: 'center', background: 'transparent', color: 'inherit', border: '1.5px solid var(--line2)' }} />
        <Sm disabled={busy || !ok} onClick={() => { act({ type: 'hostLinkCentral', code: clean }); setCode(''); }}>Link</Sm>
      </Row>
      {linked.map((c) => (
        <Row key={c}><span className="mono acc" style={{ flex: 1 }}>{`LINKED // ${c.slice(0, 3)}-${c.slice(3)}`}</span><Sm disabled={busy} onClick={() => act({ type: 'hostUnlinkCentral', code: c })}>Unlink</Sm></Row>
      ))}
    </div>
  );
}
