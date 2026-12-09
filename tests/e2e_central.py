"""End-to-end for the TV central: a 1920×1080 browser opens #central, the operator links it from OPS on the phone,
then the event (operator + 5 bots) runs to the champion while the TV is captured at every phase. Shots in .shots/tv-*."""
import os, re, time
from playwright.sync_api import sync_playwright

BASE = 'http://localhost:8787'
SHOTS = '.shots'; os.makedirs(SHOTS, exist_ok=True)
errors = []
import atexit; atexit.register(lambda: errors and print('ERRORS:', errors[:6]))

def post(page, body):
    return page.evaluate("""async ([dev, body]) => {
      const tok = localStorage.getItem('cube3.device.' + dev);
      const ses = JSON.parse(localStorage.getItem('cube3.session.' + dev));
      const r = await fetch('/act', {method:'POST', body: JSON.stringify({...body, eventId: ses.eventId, token: tok})});
      return r.json(); }""", [page.dev, body])
def act(page, action):
    r = post(page, {'op': 'act', 'action': action})
    assert r.get('ok'), (action, r.get('error'))
    return r['state']
def state(page):
    return page.evaluate("""async (dev) => { const ses = JSON.parse(localStorage.getItem('cube3.session.' + dev));
      const r = await fetch('/events?id=eq.' + ses.eventId); return (await r.json())[0].state; }""", page.dev)
def wait_text(page, text, timeout=15000):
    try: page.get_by_text(text, exact=False).first.wait_for(timeout=timeout)
    except Exception:
        page.screenshot(path=f'{SHOTS}/FAIL-{getattr(page, "who", "x")}.png'); raise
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
    def ctx(w, h):
        c = browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=1)
        c.route('**/*', lambda r: r.continue_() if r.request.url.startswith(BASE) else r.abort())
        return c
    tv = ctx(1920, 1080).new_page(); tv.who = 'tv'
    tv.on('pageerror', lambda e: errors.append(f'tv: {e}'))
    tv.on('console', lambda m: errors.append(f'tv console: {m.text[:600]}') if m.type == 'error' and 'favicon' not in m.text and 'Failed to load resource' not in m.text else None)
    clips = []   # recorded voice clips the TV played (voice/<clip>.mp3)
    tv.on('requestfinished', lambda r: clips.append(r.url.split('/voice/')[1]) if '/voice/' in r.url and r.url.endswith('.mp3') else None)
    phone = ctx(390, 844).new_page(); phone.dev = 'p0'; phone.who = 'gui'
    phone.on('pageerror', lambda e: errors.append(f'phone: {e}'))

    # the operator opens a protocol and adds bots
    phone.goto(f'{BASE}/?api={BASE}&dev=p0')
    phone.get_by_role('button', name='Enter the Cube').click()
    phone.locator('button.pcard', has_text='GUI').click(); phone.get_by_role('button', name='Lock in').click()
    wait_text(phone, 'AWAITING SUBJECTS'); skip_overlay(phone)
    act(phone, {'type': 'hostAddBot'})   # 2 in the lobby; the rest join once the TV is linked

    # the TV shows its code; the operator links it in OPS → LINK CENTRAL
    tv.goto(f'{BASE}/?api={BASE}#central')
    wait_text(tv, 'LINK THIS SCREEN')
    code = tv.locator('.tv-code').inner_text().replace('-', '').replace('\n', '').strip()
    assert re.fullmatch(r'[A-Z0-9]{6}', code), code
    tv.screenshot(path=f'{SHOTS}/tv-01-link.png')
    phone.get_by_role('button', name='Operator console').click()
    phone.get_by_label('Central code').fill(code[:3] + '-' + code[3:])
    phone.get_by_role('button', name='Link', exact=True).click()
    wait_text(phone, 'LINKED //')
    phone.screenshot(path=f'{SHOTS}/tv-00-ops-link.png')
    phone.get_by_role('button', name='Close').first.click()
    wait_text(tv, 'SUBJECTS ROUTED TO LOBBY', 10000)
    assert tv.locator('svg.tv-qr').count() == 1 and 'SCAN TO JOIN' in tv.locator('.tv-main').inner_text()
    tv.screenshot(path=f'{SHOTS}/tv-02-lobby.png')
    tv.mouse.click(5, 5)  # first click unlocks audio (sound and voice are on by default since cca6f11)
    # THE CUBE: the narrator strip says its first line when the TV links, typed in light red
    # (09/12: the lobby speaks once, when the 3rd player joins; the election opens with one line, the lobby held until it ends)
    heard = []
    def narr(tag):
        n = tv.locator('.tv-narr.on .tv-narr-cap')
        txt = n.inner_text().strip() if n.count() else None
        if txt and txt not in heard: heard.append(txt); print(f'  CUBE [{tag}]:', txt)
        return txt

    shot_mo = set()
    def moment(kind, timeout=9, settle=2.6):   # the TV's big moment for a decided match (src/ui/Moments.tsx)
        if kind in shot_mo: return True
        end = time.time() + timeout
        while time.time() < end:
            if tv.locator(f'.tv-mo-{kind}').count():
                time.sleep(settle); tv.screenshot(path=f'{SHOTS}/tv-mo-{kind}.png'); shot_mo.add(kind); return True
            time.sleep(0.25)
        return False
    def vote(choice):   # bots vote at random: wait out runoffs and 'the cube decides'
        s = act(phone, {'type': 'castVote', 'choice': choice})
        for _ in range(10):
            if s['vote']['phase'] == 'done': return s
            time.sleep(3.6); s = act(phone, {'type': 'tick'})
            if s['vote']['phase'] == 'open' and not s['vote']['cast'].get('gui'):
                s = act(phone, {'type': 'castVote', 'choice': choice if choice in s['vote']['options'] else s['vote']['options'][0]})
        return s
    for _ in range(4): act(phone, {'type': 'hostAddBot'})
    for _ in range(60):   # welcome + purpose (~12 s), said in the lobby
        narr('lobby')
        if any('deserves to remain' in h for h in heard): break
        time.sleep(0.4)
    assert any('participation has been anticipated' in h for h in heard) and any('deserves to remain' in h for h in heard), heard
    assert 'SCAN TO JOIN' in tv.locator('.tv-main').inner_text()
    tv.screenshot(path=f'{SHOTS}/tv-02-lobby-welcome.png')
    time.sleep(9)   # let the welcome end
    act(phone, {'type': 'startVote'})
    held = False
    for _ in range(12):   # the opening line plays over the lobby; the vote screen comes after it
        if 'accounted for' in (narr('open') or ''):
            held = 'SCAN TO JOIN' in tv.locator('.tv-main').inner_text(); break
        time.sleep(0.3)
    assert held, ('the lobby is held during the opening line', heard)
    for _ in range(40):
        if 'SCAN TO JOIN' not in tv.locator('.tv-main').inner_text(): break
        time.sleep(0.3)
    assert 'SCAN TO JOIN' not in tv.locator('.tv-main').inner_text(), 'the vote screen follows the line'
    vote('MODERN')
    wait_text(tv, 'SELECTED:'); time.sleep(0.5); tv.screenshot(path=f'{SHOTS}/tv-03-vote.png')
    act(phone, {'type': 'toFormatVote'}); vote(os.environ.get('CUBE3_FORMAT', 'champions'))
    act(phone, {'type': 'toSeating'})
    wait_text(tv, 'PACK 1 PASSES'); time.sleep(3); narr('seating'); tv.screenshot(path=f'{SHOTS}/tv-04-seating.png'); tv.set_viewport_size({'width': 1896, 'height': 870}); time.sleep(.6); tv.screenshot(path=f'{SHOTS}/tv-04-seating-short.png'); tv.set_viewport_size({'width': 1920, 'height': 1080})
    act(phone, {'type': 'beginDraft'})
    # with a TV linked the pick timer starts only after THE CUBE's draft intro (~22 s): confirm once it has started
    for _ in range(80):
        time.sleep(0.5)
        if state(phone)['draft']['confirmed'].get('gui'): break
        if post(phone, {'op': 'act', 'action': {'type': 'confirmPick'}}).get('ok'): break
    wait_text(tv, 'PACK 1/3'); time.sleep(1)
    for _ in range(220):   # the recorded opening (~21 s), the draft intro (~18 s), then the first pass
        if 'to the left' in (narr('draft') or ''): break
        time.sleep(0.5)
    time.sleep(2.5); tv.screenshot(path=f'{SHOTS}/tv-05-draft.png')
    tv.set_viewport_size({'width': 1896, 'height': 870}); time.sleep(.6); tv.screenshot(path=f'{SHOTS}/tv-05-draft-short.png')
    tv.evaluate("document.querySelector('.tv-drs').classList.replace('calm','crit')"); tv.screenshot(path=f'{SHOTS}/tv-05-draft-short-crit.png'); tv.set_viewport_size({'width': 1920, 'height': 1080})
    assert any('to the left' in h for h in heard), heard
    act(phone, {'type': 'hostSkipDraft', 'scope': 'draft'})
    wait_text(tv, 'DECKBUILDING · NO TIME LIMIT', 30000); time.sleep(4); narr('deck'); tv.screenshot(path=f'{SHOTS}/tv-06-deckbuilding.png')
    act(phone, {'type': 'deckReady', 'ready': True})

    # league: play the operator's table live, with life totals, while bots finish theirs
    time.sleep(1); s = state(phone)
    if s['phase'] == 'league': wait_text(tv, 'ROUND 1/', 30000)
    for _ in range(12 if s['phase'] == 'league' else 0):   # single elimination (bots vote at random) has no league
        L = s['league']; cur = [m for m in L['matches'] if m['round'] == L['round'] + 1]
        mine = [m for m in cur if 'gui' in (m['a'], m['b'])]
        for m in mine:
            act(phone, {'type': 'matchStart', 'id': m['id']})
            side = 0 if m['a'] == 'gui' else 1
            steps = [(-3, 0), (-2, -4), (-6, -1), (-3, -1)] if L['round'] == 0 else [(-14, -6)]
            for k, (dop, dme) in enumerate(steps):
                r = post(phone, {'op': 'life', 'id': m['id'], 'game': 1, 'ops': [{'side': 1 - side, 'd': dop}, {'side': side, 'd': dme}]})
                assert r.get('ok'), r
                if k < len(steps) - 1: time.sleep(3.2)
            if L['round'] == 0:
                time.sleep(4.5)
                assert tv.locator('.tv-lb').count() >= 2, 'life bars on the running table'
                assert tv.locator('.tv-feed .tv-fd').count() >= 1, 'live feed'
                tv.screenshot(path=f'{SHOTS}/tv-07-league-live.png')
            act(phone, {'type': 'gameEnd', 'id': m['id'], 'loser': m['b'] if side == 0 else m['a']})
            act(phone, {'type': 'gameEnd', 'id': m['id'], 'loser': m['b'] if side == 0 else m['a']})
            moment('match')
        s = state(phone)
        if s['phase'] != 'league': break
        s = act(phone, {'type': 'nextRound'})
        if s['phase'] != 'league': break
    if state(phone)['phase'] == 'ko':   # bots vote at random: plain swiss has no knockout
        wait_text(tv, ' REMAIN', 30000)   # the closing line holds the deckbuilding screen (up to 20 s)
        time.sleep(8); tv.screenshot(path=f'{SHOTS}/tv-08-knockout.png')
    assert 'COMMENTARY' in tv.locator('.tv-ticker').inner_text(), tv.locator('.tv-ticker').inner_text()
    for _ in range(20):
        s = state(phone)
        if s['phase'] != 'ko': break
        ms = [m for m in list((s['ko'].get('tb') or {}).values()) + list((s['ko'].get('em') or {}).values()) + [s['ko'].get('sf1'), s['ko'].get('sf2'), s['ko'].get('final')] if m and m['status'] != 'completed']
        if not ms: break
        m = ms[0]
        if m['status'] == 'ready': act(phone, {'type': 'matchStart', 'id': m['key']})
        act(phone, {'type': 'gameEnd', 'id': m['key'], 'loser': m['b']})
        moment('game', 5, 0.7)
        act(phone, {'type': 'gameEnd', 'id': m['key'], 'loser': m['a']})
        if m['key'] != 'final': moment('sudden')
        if m['key'] == 'final':
            for dA, dB in [(-4, -2), (-5, -3), (-8, -3)]:
                post(phone, {'op': 'life', 'id': 'final', 'game': 3, 'ops': [{'side': 0, 'd': dA}, {'side': 1, 'd': dB}]}); time.sleep(3.2)
            for k in range(12):
                txt = tv.locator('.tv-main').inner_text().replace('\n', ' ')[:160]
                print(f't+{k*0.5:.1f}s server v{state(phone).get("v")} TV:', txt)
                if 'GAME 3' in txt: break
                time.sleep(0.5)
            time.sleep(1); tv.screenshot(path=f'{SHOTS}/tv-09-final-game3.png')
        act(phone, {'type': 'gameEnd', 'id': m['key'], 'loser': m['b']})
        s2 = state(phone)
        k = s2.get('ko') or {}
        cur = (k.get('tb') or {}).get(m['key']) or k.get(m['key'])
        if cur and cur['status'] == 'awaiting_confirmation': act(phone, {'type': 'matchConfirm', 'id': m['key']})
        if m['key'] != 'final': moment('out')
    print('moments on the TV:', sorted(shot_mo))
    wait_text(tv, 'PROTOCOL COMPLETE // CHAMPION', 15000)
    for _ in range(20):
        narr('champion'); time.sleep(0.5)
    tv.screenshot(path=f'{SHOTS}/tv-10-champion.png')
    print('THE CUBE said:', len(heard), 'lines · recorded clips played:', clips)
    assert 'tournament_start.mp3' not in clips, clips
    for c in ['all_players_ready.mp3', 'tournament_welcome.mp3', 'tournament_purpose.mp3', 'draft_format.mp3', 'draft_rules.mp3', 'draft_start.mp3']: assert c in clips, (c, clips)
    assert any(c.startswith('pass_left_') for c in clips), clips
    import json, os
    known = set(json.load(open('docs/voice/manifest.json')))
    assert all(c[:-4] in known for c in clips), [c for c in clips if c[:-4] not in known]   # only the new recordings
    assert tv.locator('.tv-ca-route .tv-ca-chip').count() >= 1, "the champion's route"
    tv.locator('.tv-rc-order').wait_for(timeout=40000)
    time.sleep(1); tv.screenshot(path=f'{SHOTS}/tv-11-recap-1.png')
    tv.locator('.tv-rc-num').wait_for(timeout=15000)
    assert 'MATCHES' in tv.locator('.tv-main').inner_text()
    time.sleep(1); tv.screenshot(path=f'{SHOTS}/tv-12-recap-2.png')
    if tv.locator('.tv-rc-awards').count() or tv.locator('.tv-rc-awards').first.wait_for(timeout=15000) is None:
        time.sleep(1); tv.screenshot(path=f'{SHOTS}/tv-13-recap-3.png')
    print('page errors:', errors or 'none')
    browser.close()
