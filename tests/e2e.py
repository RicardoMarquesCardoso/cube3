"""End-to-end: 4 independent browsers play a full CUBE³ event through the real UI against the local dev server.
Long stretches (most draft picks, most league rounds) are driven through the same /act endpoint with each
browser's own device token, so the UI must follow them via polling. Screenshots go to .shots/."""
import json, os, re, sys, time
from playwright.sync_api import sync_playwright

BASE = 'http://localhost:8787'
SHOTS = '.shots'; os.makedirs(SHOTS, exist_ok=True)
PLAYERS = ['gui', 'zeca', 'lomba', 'camelo']
errors = []
ALL = []

def shot(p, name): p.screenshot(path=f'{SHOTS}/{name}.png')

def api(page, action):
    return page.evaluate("""async ([dev, action]) => {
      const tok = localStorage.getItem('cube3.device.' + dev);
      const ses = JSON.parse(localStorage.getItem('cube3.session.' + dev));
      const r = await fetch('/act', {method:'POST', body: JSON.stringify({op:'act', eventId: ses.eventId, token: tok, action})});
      return r.json(); }""", [page.dev, action])

def state(page):
    return page.evaluate("""async (dev) => { const ses = JSON.parse(localStorage.getItem('cube3.session.' + dev));
      const r = await fetch('/events?id=eq.' + ses.eventId); return (await r.json())[0].state; }""", page.dev)

def wait_text(page, text, timeout=15000):
    try: page.get_by_text(text, exact=False).first.wait_for(timeout=timeout)
    except Exception:
        for q in ALL: q.screenshot(path=f'{SHOTS}/FAIL-{q.who}.png')
        raise

def skip_overlay(page):
    for _ in range(3):
        o = page.locator('button.overlay')
        if o.count() and o.first.is_visible():
            try: o.first.click(timeout=1000)
            except Exception: pass
            page.wait_for_timeout(150)
        else: break

with sync_playwright() as pw:
    browser = pw.chromium.launch()
    pages = []
    for i, who in enumerate(PLAYERS):
        ctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=1)
        ctx.route('**/*', lambda r: r.continue_() if r.request.url.startswith(BASE) else r.abort())
        p = ctx.new_page(); p.dev = f'p{i}'; p.who = who
        p.on('pageerror', lambda e, w=who: errors.append(f'{w}: {e}'))
        p.on('console', lambda m, w=who: errors.append(f'{w} console: {m.text}') if m.type == 'error' and 'ERR_FAILED' not in m.text and 'Failed to load resource' not in m.text else None)
        p.goto(f'{BASE}/?api={BASE}&dev=p{i}')
        pages.append(p); ALL.append(p)
    host = pages[0]

    # entry → registry → lock in (host first: opens the protocol)
    for i, p in enumerate(pages):
        p.get_by_role('button', name='Enter the Cube').click()
        wait_text(p, 'SELECT YOUR IDENTITY')
        p.locator('button.pcard', has_text=p.who.upper()).click()
        if i == 1: shot(p, '01-select')
        p.get_by_role('button', name='Lock in').click()
        wait_text(p, 'AWAITING SUBJECTS')
        skip_overlay(p)
    wait_text(host, 'Initiate vote')
    for p in pages[1:]: wait_text(p, 'AWAITING OPERATOR')
    shot(pages[1], '02-lobby-guest'); shot(host, '03-lobby-host')

    # a fifth device tries a taken identity
    ctx5 = browser.new_context(viewport={'width': 390, 'height': 844}); ctx5.route('**/*', lambda r: r.continue_() if r.request.url.startswith(BASE) else r.abort())
    intruder = ctx5.new_page(); intruder.on('pageerror', lambda e: errors.append(f'intruder: {e}'))
    intruder.goto(f'{BASE}/?api={BASE}&dev=x9')
    intruder.get_by_role('button', name='Enter the Cube').click()
    intruder.locator('button.pcard', has_text='ZECA').click()
    intruder.get_by_role('button', name='Lock in').click()
    wait_text(intruder, 'IDENTITY ACTIVE ON ANOTHER DEVICE')
    shot(intruder, '04-identity-in-use')

    # cube election
    host.get_by_role('button', name='Initiate vote').click()
    for p in pages: wait_text(p, 'CHOOSE THE CUBE'); skip_overlay(p)
    for i, p in enumerate(pages):
        p.locator('button.opt', has_text='VINTAGE' if i < 3 else 'MODERN').click()
        p.wait_for_timeout(250)
    shot(pages[3], '05-vote-mine') if False else None
    for p in pages: wait_text(p, 'THE SUBJECTS HAVE CHOSEN')
    shot(pages[2], '05-vote-result')
    pages[2].get_by_role('button', name='Proceed to format election').click()
    for p in pages: wait_text(p, 'CHOOSE THE PROTOCOL'); skip_overlay(p)
    shot(pages[0], '06-format')
    # the "?" explains each format, with its tiebreak criteria in order
    pages[0].get_by_role('button', name='How SWISS works').click()
    wait_text(pages[0], 'TIEBREAK · IN THIS ORDER'); wait_text(pages[0], 'BUCHHOLZ')
    shot(pages[0], '06b-format-help-swiss')
    pages[0].get_by_role('button', name='Got it').click()
    pages[0].get_by_role('button', name='How SINGLE ELIMINATION works').click()
    wait_text(pages[0], 'ACROSS THE TABLE'); shot(pages[0], '06c-format-help-elim')
    pages[0].get_by_role('button', name='Got it').click()
    for p in pages: p.locator('button.opt', has_text='CHAMPIONS LEAGUE').click()
    for p in pages: wait_text(p, 'PROTOCOL SELECTED'); skip_overlay(p)
    pages[1].get_by_role('button', name='Proceed to seating').click()
    for p in pages: wait_text(p, 'SEATING IS FINAL')
    shot(pages[0], '07-seating')

    # draft: first pick through the UI (hold to transmit), then API
    pages[3].get_by_role('button', name='Begin draft sequence').click()
    for p in pages: wait_text(p, 'HOLD TO TRANSMIT', 20000)
    for p in pages:
        skip_overlay(p)
        b = p.locator('button.hold'); b.wait_for()
        bb = b.bounding_box(); p.mouse.move(bb['x'] + 20, bb['y'] + 20); p.mouse.down(); p.wait_for_timeout(900); p.mouse.up()
        if p is pages[1]: shot(p, '08-draft-confirmed')
    for p in pages: wait_text(p, 'EXTRACTION 02/45', 20000)
    # retract + operator force on pick 2
    host.locator('button.hold').wait_for()
    for p in pages[:3]:
        r = api(p, {'type': 'confirmPick'}); assert r['ok'], r
    r = api(pages[0], {'type': 'retract'}); assert r['ok'], r
    host.get_by_role('button', name='Operator console').click()
    host.locator('.overlay button', has_text='CAMELO').first.click()
    host.locator('.overlay button', has_text='GUI').first.click()
    shot(host, '09-operator-console')
    host.get_by_role('button', name='Close').click()
    for p in pages: wait_text(p, 'EXTRACTION 03/45', 20000)
    # remaining picks via API
    for _ in range(3000):
        s = state(host)
        if s['phase'] != 'draft': break
        d = s['draft']
        if d['transferUntil'] or time.time() * 1000 < d['startedAt']:
            time.sleep(0.25); api(host, {'type': 'tick'}); continue
        for p in pages:
            if not d['confirmed'].get(p.who): api(p, {'type': 'confirmPick'})
    # deckbuilding: no time limit, the clock counts up, everyone taps READY
    for p in pages: wait_text(p, 'BUILD YOUR DECK', 25000); skip_overlay(p)
    t1 = pages[0].locator('.timer').inner_text(); pages[0].wait_for_timeout(2200); t2 = pages[0].locator('.timer').inner_text()
    assert t2 > t1, f'deckbuilding clock should count up: {t1} -> {t2}'
    shot(pages[0], '09b-deckbuilding')
    pages[1].get_by_role('button', name='Ready', exact=True).click(); wait_text(pages[0], 'READY 00:')
    shot(pages[0], '09c-deckbuilding-one-ready')
    for p in pages[0:1] + pages[2:]: p.get_by_role('button', name='Ready', exact=True).click()
    for p in pages: wait_text(p, 'ROUND 1/3', 25000); skip_overlay(p)
    shot(pages[0], '10-league')

    # league round 1 through the match console
    s = state(host); by = {p.who: p for p in pages}
    def top(p, label): p.locator('.lc-half.flip').get_by_role('button', name=label).click()
    def bottom(p, label): p.locator('.lc-half:not(.flip)').get_by_role('button', name=label).click()
    def bottom_life(p): return p.locator('.lc-half:not(.flip) .lc-total').inner_text().split('\n')[0].strip()
    def confirm(p):
        scope = p.locator('.lc') if p.locator('.lc').count() else p.locator('main')
        scope.get_by_role('button', name=re.compile(r'^Confirm \d')).first.click()
    for m in [x for x in s['league']['matches'] if x['round'] == 1]:   # every pairing exists from the start (rolling)
        a, b = by[m['a']], by[m['b']]
        a.locator('.panel.hot').get_by_role('button', name='Start match').click()   # opens the console
        wait_text(b, 'GAME 1')
        two = m['table'] == 1   # table 1 uses both phones; table 2 only one
        top(a, 'Minus 5'); top(a, 'Minus 5')
        if two:
            b.locator('.panel.hot').get_by_role('button', name=re.compile('Open match console')).click()
            for _ in range(40):
                if bottom_life(b) == '10': break
                b.wait_for_timeout(250)
            assert bottom_life(b) == '10', f'life not synced: {bottom_life(b)}'
            shot(b, '11-console-synced')
        top(a, 'Minus 5'); top(a, 'Minus 5')
        wait_text(a, 'END GAME 1?')
        if two:
            shot(a, '11b-end-game-prompt')
            other = [p for p in pages if p not in (a, b)][0]
            wait_text(other, 'LIVE: MATCHES IN PROGRESS')
            row = other.locator('.std.mono', has_text=m['a'].upper()).first
            for _ in range(40):
                adv = row.locator('span').last.inner_text()
                if adv not in ('50%', ''): break
                other.wait_for_timeout(250)
            print('live ADV for', m['a'], 'with opponent at 0 life:', adv)
            assert adv != '50%', 'ADV should move with the life totals of the game in progress'
            shot(other, '11d-live-adv')
        a.locator('.lc-prompt').get_by_role('button', name='End game').click()
        wait_text(a, 'GAME 2 · 1–0')
        top(a, 'CONCEDE GAME'); top(a, re.compile('TAP AGAIN'))   # b concedes game 2 → 2–0
        wait_text(a, 'MATCH OVER')
        if two:
            wait_text(b, 'MATCH OVER'); shot(a, '12-match-over')
            b.locator('.lc').get_by_role('button', name='Reopen game').click()   # game 2 back in play
            wait_text(a, 'GAME 2 · 1–0')
            bottom(a, 'CONCEDE GAME'); bottom(a, re.compile('TAP AGAIN'))     # a concedes: 1–1 draw
            wait_text(a, 'LEAGUE MATCH · 1–1 IS A DRAW')
        confirm(a)                       # one tap on one phone closes it
        wait_text(a, 'RESULT LOGGED')
        if two: wait_text(b, 'RESULT LOGGED'); shot(b, '13-confirmed')
        else: wait_text(b, 'YOUR NEXT MATCH'); shot(b, '13b-single-phone-next-match')   # rolling: straight to the next match
        a.locator('.lc-over').get_by_role('button', name='Close').click()
        if two: b.locator('.lc-over').get_by_role('button', name='Close').click()
    # rolling rounds (09/12): the last round-1 result closes the round by itself, no button
    for p in pages: wait_text(p, 'ROUND 2/3')
    shot(pages[1], '13-round-done')
    s = state(host)
    om = [m for m in s['league']['matches'] if m['round'] == 2 and host.who not in (m['a'], m['b'])][0]
    host.locator('.mrow.oprow', has_text=om['a'].upper()).filter(has_text='START').click()        # START › as operator
    wait_text(host, 'GAME 1')
    top(host, 'CONCEDE GAME'); top(host, re.compile('TAP AGAIN'))
    top(host, 'CONCEDE GAME'); top(host, re.compile('TAP AGAIN'))
    wait_text(host, 'MATCH OVER'); shot(host, '13c-operator-runs-table')
    confirm(host); wait_text(host, 'RESULT LOGGED')
    host.locator('.lc-over').get_by_role('button', name='Close').click()
    assert [m for m in state(host)['league']['matches'] if m['id'] == om['id']][0]['status'] == 'completed'
    # rest of the league via API
    for _ in range(50):
        s = state(host)
        if s['phase'] != 'league': break
        L = s['league']; cur = [m for m in L['matches'] if m['round'] == L['round'] + 1]
        for m in cur:
            if m['status'] == 'ready': api(by[m['a']], {'type': 'matchStart', 'id': m['id']})
            if m['status'] in ('ready', 'in_progress'): api(by[m['a']], {'type': 'matchReport', 'id': m['id'], 'a': 0, 'b': 2}); api(by[m['b']], {'type': 'matchConfirm', 'id': m['id']})
        api(host, {'type': 'nextRound'})
    for p in pages: wait_text(p, 'ONE PLAYER WILL REMAIN', 20000); skip_overlay(p)
    for _ in range(20):   # a shared place at the cut adds tiebreak matches before the final
        s = state(host)
        if s['ko']['final']: break
        for m in (s['ko'].get('tb') or {}).values():
            if m['status'] == 'ready': api(by[m['a']], {'type': 'matchStart', 'id': m['key']})
            if m['status'] in ('ready', 'in_progress'):
                for _g in range(2): api(by[m['a']], {'type': 'gameEnd', 'id': m['key'], 'loser': m['b']})
                api(by[m['a']], {'type': 'matchConfirm', 'id': m['key']})
        time.sleep(0.3)
    for p in pages: skip_overlay(p)
    s = state(host); f = s['ko']['final']; fa, fb = by[f['a']], by[f['b']]
    shot(fa, '14-final')
    fa.locator('.panel.ko').get_by_role('button', name='Start match').click()
    wait_text(fb, 'GAME 1')
    top(fa, 'CONCEDE GAME'); top(fa, re.compile('TAP AGAIN'))            # G1 → fa
    fb.locator('.panel.ko', has_text='OPEN MATCH CONSOLE · GAME 2').wait_for(timeout=15000)   # the card itself, not the log
    fb.locator('.panel.ko').get_by_role('button', name=re.compile('Open match console')).click()
    reqs = []
    fb.on('request', lambda r: reqs.append(('REQ', (r.post_data or '')[60:260])) if r.method == 'POST' else None)
    fb.on('response', lambda r: reqs.append(('RESP', r.text()[:200])) if r.request.method == 'POST' else None)
    fb.on('console', lambda m: reqs.append(('console', m.type, m.text[:120])))
    top(fb, 'CONCEDE GAME'); wait_text(fb, 'TAP AGAIN')
    top(fb, re.compile('TAP AGAIN'))
    try: wait_text(fb, 'GAME 3')          # G2 → fb (fa concedes on fb's phone)
    except Exception:
        for r in reqs[-15:]: print('REQ', r)
        raise
    wait_text(fa, 'GAME 3 · 1–1')
    shot(fa, '15-game3')
    top(fa, 'Minus 5'); top(fa, 'Minus 5'); top(fa, 'Minus 5'); top(fa, 'Minus 5')
    fa.locator('.lc-prompt').get_by_role('button', name='End game').click()  # G3 → fa, 2–1
    wait_text(fb, 'MATCH OVER')
    shot(fa, '15b-ko-confirm')
    g3 = state(host)['ko']['final']['games'][2]
    assert g3['by'] == 'life' and 0 in g3['life'], f'game 3 should be recorded by life: {g3}'
    confirm(fb)
    for p in pages: wait_text(p, 'THE CUBE HAS CHOSEN ITS CHAMPION', 20000)
    time.sleep(3); skip_overlay(pages[2])
    shot(pages[2], '16-champion')

    # reload resilience: a phone reloads mid-event and comes back as itself (tested on the champion screen)
    pages[1].reload(); pages[1].get_by_role('button', name='Reconnect as ZECA').click()
    wait_text(pages[1], 'THE CUBE HAS CHOSEN ITS CHAMPION')
    # a new protocol can open afterwards
    pages[2].get_by_role('button', name='New protocol').click()
    pages[2].get_by_role('button', name='Enter the Cube').click()
    pages[2].locator('button.pcard', has_text='LOMBA').click(); pages[2].get_by_role('button', name='Lock in').click()
    wait_text(pages[2], 'Need 3 more')
    shot(pages[2], '17-new-protocol')

    # second event: SINGLE ELIMINATION, 4 browsers, played through the UI's bracket
    host2 = pages[2]
    for p, who in ((pages[0], 'GUI'), (pages[1], 'ZECA'), (pages[3], 'CAMELO')):
        p.get_by_role('button', name='New protocol').click()
        p.wait_for_timeout(400)
        rc = p.get_by_role('button', name=f'Reconnect as {who}')
        if rc.count(): rc.click(); continue      # a phone with a saved identity goes straight in
        p.get_by_role('button', name='Enter the Cube').click()
        p.locator('button.pcard', has_text=who).click()
        p.get_by_role('button', name='Lock in').click()
    for p in pages: wait_text(p, 'AWAITING SUBJECTS')
    host2.get_by_role('button', name='Initiate vote').click()
    for p in pages: wait_text(p, 'CHOOSE THE CUBE'); skip_overlay(p)
    for p in pages: p.locator('button.opt', has_text='MODERN').click()
    for p in pages: wait_text(p, 'THE SUBJECTS HAVE CHOSEN')
    pages[0].get_by_role('button', name='Proceed to format election').click()
    for p in pages: wait_text(p, 'CHOOSE THE PROTOCOL'); skip_overlay(p)
    for p in pages: p.locator('button.opt', has_text='SINGLE ELIMINATION').click()
    for p in pages: wait_text(p, 'PROTOCOL SELECTED'); skip_overlay(p)
    pages[0].get_by_role('button', name='Proceed to seating').click()
    for p in pages: wait_text(p, 'SEATING IS FINAL')
    pages[0].get_by_role('button', name='Begin draft sequence').click()
    for p in pages: wait_text(p, 'HOLD TO TRANSMIT', 20000)
    api(host2, {'type': 'hostSkipDraft', 'scope': 'draft'})
    for p in pages: wait_text(p, 'BUILD YOUR DECK', 20000); skip_overlay(p)
    pages[1].get_by_role('button', name='Ready', exact=True).click()
    host2.get_by_role('button', name=re.compile('START PLAY NOW')).click()   # operator starts without waiting for all
    for p in pages: wait_text(p, 'SINGLE ELIMINATION', 20000); skip_overlay(p)
    shot(host2, '18-elim-bracket')
    by2 = {p.who: p for p in pages}
    for _ in range(20):
        s = state(host2)
        if s['phase'] != 'ko': break
        ms = [m for m in list((s['ko'].get('em') or {}).values()) + [s['ko'].get('final')] if m and m['status'] != 'completed']
        if not ms: time.sleep(0.3); continue
        m = ms[0]; pa = by2[m['a']]
        if m['status'] == 'ready':
            pa.locator('.panel.ko', has=pa.get_by_text(m['a'].upper())).get_by_role('button', name='Start match').first.click()
            wait_text(pa, 'GAME 1')
        top(pa, 'CONCEDE GAME'); wait_text(pa, 'TAP AGAIN'); top(pa, re.compile('TAP AGAIN'))
        wait_text(pa, 'GAME 2')
        top(pa, 'CONCEDE GAME'); wait_text(pa, 'TAP AGAIN'); top(pa, re.compile('TAP AGAIN'))
        wait_text(pa, 'MATCH OVER'); confirm(pa)
        if m['key'] == 'final': break           # the champion screen takes over
        wait_text(pa, 'RESULT LOGGED')
        pa.locator('.lc-over').get_by_role('button', name='Close').click()
        shot(pa, '19-elim-after-' + m['key'])
    for p in pages: wait_text(p, 'THE CUBE HAS CHOSEN ITS CHAMPION', 20000)
    time.sleep(3); skip_overlay(host2); shot(host2, '20-elim-champion')
    assert state(host2)['phase'] == 'champion'

    tel = json.loads(pages[0].evaluate("async () => JSON.stringify(await (await fetch('/__telemetry')).json())"))
    types = sorted(set(t['type'] for t in tel))
    print('telemetry types:', ', '.join(types))
    print('forced picks:', sum(1 for t in tel if t['type'] == 'pick_confirmed' and t['data'].get('forced')))
    print('negative pick times:', sum(1 for t in tel if t['type'] == 'pick_confirmed' and t['data']['ms'] < 0))
    browser.close()

print('page errors:', errors if errors else 'none')
sys.exit(1 if errors else 0)
