#!/usr/bin/env python3
"""J121, PLAN.md. python3 lists.py RAW ROWS.pkl OUT.json: the experts' lists of each December and late January, and the draft places of the summers after. Prints counts and dates only."""
import json, os, pickle, sys
import pandas as pd
RAW, ROWS, OUT = sys.argv[1:4]; POS = ('QB', 'RB', 'WR', 'TE'); FROM, TO = 2019, 2025; BACK = 5; DEEP = 300
ids = pd.read_csv(f'{RAW}/db_playerids.csv', dtype=str); gsis = {a: b for a, b in zip(ids.fantasypros_id, ids.gsis_id) if isinstance(a, str) and isinstance(b, str) and 'NA' not in (a, b)}
e = pd.read_parquet(f'{RAW}/db_fpecr.parquet', columns=['fp_page', 'ecr_type', 'scrape_date', 'id', 'pos', 'ecr', 'player']); e['page'] = e.fp_page.str.replace('/nfl/rankings/', '').str.replace('.php', ''); e['d'] = pd.to_datetime(e.scrape_date)
e = e[e.page.isin(['dynasty-overall', 'ros-ppr-overall', 'ppr-cheatsheets']) & e.pos.isin(POS)]
rows = [r for r in pickle.load(open(ROWS, 'rb'))[0] if r['pos'] in POS]
def pick(page, a, b, last):
    """The list of a page's last (or first) reading between two days: [[id, position], ...] in the experts' order."""
    w = e[(e.page == page) & (e.d >= a) & (e.d <= b)]
    if not len(w): raise SystemExit(f'no {page} between {a} and {b}')
    day = w.d.max() if last else w.d.min(); w = w[w.d == day].sort_values('ecr'); out, seen, lost = [], set(), 0
    for i, p in zip(w.id, w.pos):
        g = gsis.get(str(i)) or f'fp{i}'
        if g in seen: continue
        seen.add(g); lost += g.startswith('fp') and len(out) < 150; out.append([g, p])
    return dict(day=str(day.date()), list=out[:DEEP], lost=int(lost))
def places(y): return [[r['gsis'] or r['id'], r['pos'], r['yexp'] == 0] for r in sorted((r for r in rows if r['season'] == y), key=lambda r: r['adp'])]
def usual(y):
    """{position: the place where its nth man who isn't a rookie went, on average, in the BACK summers up to y}"""
    out = {}
    for p in POS:
        by = [[i + 1 for i, (g, q, rook) in enumerate(places(s)) if q == p and not rook] for s in range(y - BACK + 1, y + 1)]; n = min(map(len, by)); out[p] = [round(sum(b[k] for b in by) / BACK, 1) for k in range(n)]
    return out
res = {}
for y in range(FROM, TO + 1):
    dec = {k: pick(p, f'{y}-12-01', f'{y}-12-31', True) for k, p in (('dyn', 'dynasty-overall'), ('ros', 'ros-ppr-overall'))}
    jan = {k: pick(p, f'{y + 1}-01-28', f'{y + 1}-02-28', False) for k, p in (('dyn', 'dynasty-overall'), ('exp', 'ppr-cheatsheets'))}
    res[y] = dict(dec=dec, jan=jan, aug=places(y + 1), aug2=places(y + 2) if y + 2 <= TO + 1 else None, usual=usual(y))
    # the draft page in January: how much of its top 100 is still the September list's order (a fact for the guard; no summer after it is read)
    sept = [g for g, _ in pick('ppr-cheatsheets', f'{y}-08-15', f'{y}-09-20', True)['list'][:100]] if y > 2019 else None; seen = []
    for d in sorted(e[(e.page == 'ppr-cheatsheets') & (e.d >= f'{y + 1}-01-01') & (e.d <= f'{y + 1}-02-10')].d.unique()):
        now = [g for g, _ in pick('ppr-cheatsheets', d, d, True)['list'][:100]]; seen.append((str(pd.Timestamp(d).date())[5:], sum(a == b for a, b in zip(now, sept)) if sept else None))
    print(y, 'lists of', dec['dyn']['day'], dec['ros']['day'], jan['dyn']['day'], jan['exp']['day'], '| sizes', [len(x['list']) for x in (*dec.values(), *jan.values())], '| top 150 without an id', [x['lost'] for x in (*dec.values(), *jan.values())],
          '| next summer', len(res[y]['aug']), 'rookies in its top 150', sum(r for _, _, r in res[y]['aug'][:150]), '| same place as in September, top 100:', seen)
json.dump(res, open(OUT, 'w'))
