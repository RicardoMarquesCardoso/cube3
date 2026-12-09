"""Captures every TV preview state at 1920×1080 (and optionally compares with an earlier set).

  python3 scripts/tv-shots.py                       # builds .preview/ and writes .shots/tv-preview/<key>.png
  python3 scripts/tv-shots.py --out DIR             # another folder (e.g. before a change)
  python3 scripts/tv-shots.py --compare DIR         # also compare pixel by pixel with DIR; exit 1 if any differs
  python3 scripts/tv-shots.py --only league         # only the states whose key contains "league"

Deterministic: fixed fixtures and server time, seeded Math.random, CSS animations disabled, Lisbon time zone.
Page errors and console errors fail the run."""
import argparse, os, subprocess, sys
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ap = argparse.ArgumentParser()
ap.add_argument('--out', default=os.path.join(ROOT, '.shots', 'tv-preview'))
ap.add_argument('--compare')
ap.add_argument('--only', default='')
ap.add_argument('--no-build', action='store_true')
a = ap.parse_args()

if not a.no_build:
    subprocess.run(['node', 'scripts/tv-preview.mjs'], cwd=ROOT, check=True)
os.makedirs(a.out, exist_ok=True)
page_url = 'file://' + os.path.join(ROOT, '.preview', 'index.html')
errors, shots = [], []

with sync_playwright() as pw:
    browser = pw.chromium.launch()
    ctx = browser.new_context(viewport={'width': 1920, 'height': 1080}, device_scale_factor=1, timezone_id='Europe/Lisbon', locale='en-GB')
    # the preview is local; anything from the network (fonts) is refused, so runs do not depend on it
    ctx.route('**/*', lambda r: r.continue_() if r.request.url.startswith('file://') else r.abort())
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append(f'{cur}: {e}'))
    page.on('console', lambda m: errors.append(f'{cur} console: {m.text[:300]}') if m.type == 'error' and 'ERR_FAILED' not in m.text and 'Failed to load resource' not in m.text else None)
    cur = 'index'
    page.goto(page_url)
    keys = page.evaluate('window.TV_FIXTURES.map(f => f.key)')
    for k in keys:
        if a.only and a.only not in k: continue
        cur = k
        page.goto(f'{page_url}?f={k}&shot=1')
        # every portrait decoded and the fonts ready (a late image shifts its card), then layout effects settle
        page.wait_for_function('Array.from(document.images).every(i => i.complete) && document.fonts.status === "loaded"')
        page.evaluate('Promise.all(Array.from(document.images).map(i => i.decode().catch(() => null)))')
        page.wait_for_timeout(250)
        path = os.path.join(a.out, f'{k}.png')
        page.screenshot(path=path, animations='disabled')
        shots.append(k)
    browser.close()

print(f'{len(shots)} captures in {a.out}')
if errors:
    print('ERRORS:'); [print(' ', e) for e in errors[:20]]

diff = []
if a.compare:
    from PIL import Image, ImageChops
    for k in shots:
        p0, p1 = os.path.join(a.compare, f'{k}.png'), os.path.join(a.out, f'{k}.png')
        if not os.path.exists(p0): diff.append((k, 'missing in --compare')); continue
        i0, i1 = Image.open(p0).convert('RGB'), Image.open(p1).convert('RGB')
        if i0.size != i1.size: diff.append((k, 'size differs')); continue
        # a difference of a few colour levels is rasterisation noise (rotated text with shadows), not a change
        d = ImageChops.difference(i0, i1).convert('L').point(lambda v: 255 if v > 4 else 0)
        if d.getbbox(): diff.append((k, f'differs in {d.getbbox()}, {d.histogram()[255]} px'))
    print(f'compared with {a.compare}: {len(shots) - len(diff)}/{len(shots)} identical')
    for k, why in diff: print(f'  DIFF {k}: {why}')
sys.exit(1 if errors or diff else 0)
