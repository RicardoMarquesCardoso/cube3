#!/usr/bin/env python3
"""Add (or update) a player profile: roster entry, three wound portraits, phrases.

    python3 scripts/add-profile.py --id drpaulo --name "DR.PAULO" \
        --normal normal.png --ferido ferido.png --muito-ferido muito_ferido.png \
        --quotes quotes.json

--quotes is a JSON file {"pick": [...], "dmg": [...], "low": [...], "heal": [...], "win": [...], "lose": [...]}
and optionally "start": [...] (entering combat, said when a match starts).
(Portuguese; pick needs 1 line, the others 1–3). Omit it to add the profile without phrases.
Idempotent: running it again replaces that player's portraits and phrases and leaves the roster alone.

It edits public/x3-avatars.js (portraits), public/x3-quotes.js (phrases) and src/domain/profiles.ts (roster).
It does NOT build, test or publish, and it does not add a name recording (see docs: "Novo user").
The portraits must already be aligned to each other (they are checked: shift > 1.5 px aborts).
"""
import argparse, base64, io, json, re, sys, unicodedata
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SIZE, QUALITY = 240, 82           # same as the existing portraits in x3-avatars.js
KINDS = ['pick', 'dmg', 'low', 'heal', 'win', 'lose']

def key_of(name):                  # same normalisation as the app (Fx.tsx woundSetOf / x3-quotes nk)
    return ''.join(c for c in unicodedata.normalize('NFD', name) if unicodedata.category(c) != 'Mn').strip().upper()

def jpeg_uri(path):
    im = Image.open(path).convert('RGB')
    w, h = im.size
    s = min(w, h)                  # centre-crop to a square (no-op for square inputs)
    im = im.crop(((w - s) // 2, (h - s) // 2, (w - s) // 2 + s, (h - s) // 2 + s)).resize((SIZE, SIZE), Image.LANCZOS)
    buf = io.BytesIO(); im.save(buf, 'JPEG', quality=QUALITY, optimize=True)
    return 'data:image/jpeg;base64,' + base64.b64encode(buf.getvalue()).decode(), im

def check_alignment(ims):
    try:
        import cv2, numpy as np
    except ImportError:
        print('! opencv missing: alignment not checked'); return
    g = [cv2.cvtColor(np.array(i), cv2.COLOR_RGB2GRAY).astype(np.float32) for i in ims]
    for n, x in zip(('ferido', 'muito ferido'), g[1:]):
        (dx, dy), _ = cv2.phaseCorrelate(g[0], x)
        print(f'  alignment normal→{n}: shift ({dx:+.2f}, {dy:+.2f}) px')
        if abs(dx) > 1.5 or abs(dy) > 1.5:
            sys.exit(f'ABORT: {n} is not aligned with normal. Align the portraits first.')

def js_str(s):                     # JSON string (UTF-8 kept, quotes escaped) is valid JS
    return json.dumps(s, ensure_ascii=False)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--id', required=True); ap.add_argument('--name', required=True)
    ap.add_argument('--normal', required=True); ap.add_argument('--ferido', required=True)
    ap.add_argument('--muito-ferido', required=True); ap.add_argument('--quotes')
    a = ap.parse_args()
    key = key_of(a.name)
    if not re.fullmatch(r'[a-z][a-z0-9]*', a.id): sys.exit('id: lowercase letters/digits only')

    # 1. portraits → x3-avatars.js  (const M={"KEY":[normal,ferido,muito_ferido],…};window.X3_AVATARS=M;…)
    uris, ims = zip(*[jpeg_uri(p) for p in (a.normal, a.ferido, a.muito_ferido)])
    check_alignment(ims)
    f = ROOT / 'public/x3-avatars.js'; s = f.read_text(encoding='utf-8')
    m = re.search(r'const M=(\{.*?\});window\.X3_AVATARS', s, re.S)
    M = json.loads(m.group(1)); M[key] = list(uris)
    f.write_text(s[:m.start(1)] + json.dumps(M, ensure_ascii=False, separators=(',', ':')) + s[m.end(1):], encoding='utf-8')
    print(f'portraits → public/x3-avatars.js [{key}] ({sum(len(u) for u in uris) // 1024} KB)')

    # 2. phrases → x3-quotes.js  (one block per player inside const Q = { … };)
    if a.quotes:
        q = json.loads(Path(a.quotes).read_text(encoding='utf-8'))
        for k in KINDS:
            if not q.get(k): sys.exit(f'quotes: "{k}" is missing or empty')
        f = ROOT / 'public/x3-quotes.js'; s = f.read_text(encoding='utf-8')
        kinds = (['start'] if q.get('start') else []) + KINDS  # "start" (entering combat) is optional
        body = ',\n'.join(f'      {k}: [{", ".join(js_str(x) for x in q[k])}]' for k in kinds)
        block = f'    {js_str(key)}: {{\n{body}\n    }}'   # always quoted: keys like DR.PAULO are not identifiers
        old = re.search(rf'\n    (?:"{re.escape(key)}"|{re.escape(key)}): \{{.*?\n    \}}', s, re.S)
        if old:
            s = s[:old.start()] + '\n' + block + s[old.end():]
        else:                      # append after the last player block (the one closing right before "  };")
            end = s.index('\n  };\n  // shared with the TV')
            s = s[:end] + ',\n' + block + s[end:]
        f.write_text(s, encoding='utf-8')
        print(f'phrases → public/x3-quotes.js [{key}]')

    # 3. roster → profiles.ts (inserted before FANTASMA, which stays last)
    f = ROOT / 'src/domain/profiles.ts'; s = f.read_text(encoding='utf-8')
    if f"id: '{a.id}'" in s: print('roster: already there')
    else:
        line = f"  {{ id: '{a.id}', name: '{a.name}' }},\n"
        anchor = "  { id: 'fantasma'"
        s = s.replace(anchor, line + anchor, 1); f.write_text(s, encoding='utf-8'); print('roster → src/domain/profiles.ts')

if __name__ == '__main__':
    main()
