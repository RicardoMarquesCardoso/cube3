"""End-to-end: 4 independent browsers play a full CUBE³ event through the real UI against the local dev server.
Long stretches (most draft picks, most league rounds) are driven through the same /act endpoint with each
browser's own device token, so the UI must follow them via polling. Screenshots go to .shots/."""
import json, os, sys, time
from playwright.sync_api import sync_playwright

BASE = 'http://localhost:8787'
SHOTS = '.shots'; os.makedirs(SHOTS, exist_ok=True)
PLAYERS = ['gui', 'zeca', 'lomba', 'camelo']
errors = []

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
    page.get_by_text(text, exact=False).first.wait_for(timeout=timeout)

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
        pages.append(p)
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
    for p in pages: wait_text(p, 'PROTOCOL ASSIGNED'); skip_overlay(p)
    shot(pages[0], '06-format')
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
    for p in pages: wait_text(p, 'ROUND 1/3', 25000); skip_overlay(p)
    shot(pages[0], '10-league')

    # league round 1 through the UI
    s = state(host); by = {p.who: p for p in pages}
    for m in s['league']['matches']:
        a, b = by[m['a']], by[m['b']]
        a.locator('.panel.hot').get_by_role('button', name='Start match').click()
        wait_text(b, 'MATCH CLOCK RUNNING')
        a.locator('.panel.hot').get_by_role('button', name='Life counter').click()
        a.get_by_role('button', name='Minus 5').last.click(); a.get_by_role('button', name='Minus 5').last.click(); a.get_by_role('button', name='Minus 1').last.click()
        a.wait_for_timeout(400)
        if m['table'] == 1: shot(a, '11-life-counter')
        a.get_by_role('button', name='Close life counter').click()
        a.locator('.panel.hot').get_by_role('button', name='2–0').click()
        wait_text(b, 'CONFIRM OUTCOME')
        if m['table'] == 1: shot(b, '12-confirm')
        b.get_by_role('button', name='Dispute').click() if m['table'] == 1 else b.get_by_role('button', name='Confirm').first.click()
        if m['table'] == 1:
            wait_text(a, 'MATCH CLOCK RUNNING')
            b.locator('.panel.hot').get_by_role('button', name='1–1').click()
            wait_text(a, 'CONFIRM OUTCOME'); a.get_by_role('button', name='Confirm').first.click()
    for p in pages: wait_text(p, 'Advance to round 2')
    shot(pages[1], '13-round-done')
    pages[1].get_by_role('button', name='Advance to round 2').click()
    for p in pages: wait_text(p, 'ROUND 2/3')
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
    s = state(host); f = s['ko']['final']; fa, fb = by[f['a']], by[f['b']]
    shot(fa, '14-final')
    fa.locator('.panel.ko').get_by_role('button', name='Start match').click()
    wait_text(fb, 'IN PROGRESS')
    fb.locator('.panel.ko').get_by_role('button', name='1–1').click()
    wait_text(fa, 'CLAIMED'); shot(fa, '15-ko-confirm')
    fa.locator('.panel.ko').get_by_role('button', name='Confirm').click()
    wait_text(fb, 'GAME 3 // SUDDEN DEATH')
    fb.locator('.panel.ko').get_by_role('button', name=f"{f['b'].upper()} wins").click()
    wait_text(fa, 'CLAIMED')
    fa.locator('.panel.ko').get_by_role('button', name='Confirm').click()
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

    tel = json.loads(pages[0].evaluate("async () => JSON.stringify(await (await fetch('/__telemetry')).json())"))
    types = sorted(set(t['type'] for t in tel))
    print('telemetry types:', ', '.join(types))
    print('forced picks:', sum(1 for t in tel if t['type'] == 'pick_confirmed' and t['data'].get('forced')))
    print('negative pick times:', sum(1 for t in tel if t['type'] == 'pick_confirmed' and t['data']['ms'] < 0))
    browser.close()

print('page errors:', errors if errors else 'none')
sys.exit(1 if errors else 0)
