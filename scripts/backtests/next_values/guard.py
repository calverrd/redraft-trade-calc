#!/usr/bin/env python3
"""(Jan 1, 2027: for the record; this is the guard of commit 8c5bafc on, when the experts' last list was kept in the file. None is now: january.py and grade.mjs --guard.)
next_season.py's guard on the experts' real draft lists: python3 guard.py RAW > out/guard.txt. RAW holds nflverse's public copies db_fpecr.parquet and db_playerids.csv. Prints dates and counts only.

Every list from January 2021 to the file's last goes through the production functions in order, as the daily build would have met them (the first kept list is September 2020's; lists begin in 2020).
It isn't a test of a forecast: no result of a season is read. The rule's two lines (0.85, 250) were set with these same lists in view."""
import csv, io, os, sys
from datetime import date, timedelta
import pandas as pd
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'preseason'))
import build_preseason as bp, next_season as ns
RAW = sys.argv[1]; ids = open(f'{RAW}/db_playerids.csv').read()
e = pd.read_parquet(f'{RAW}/db_fpecr.parquet', columns=['fp_page', 'ecr_type', 'scrape_date', 'id', 'pos', 'ecr', 'sd']); e = e[(e.ecr_type == 'ro') & e.fp_page.str.contains('ppr-cheatsheets')]
S = {}
for d, g in e.groupby('scrape_date'):
    b = io.StringIO(); g.assign(id=g.id.astype(str).str.replace(r'\.0$', '', regex=True)).to_csv(b, index=False); s = bp.parse_fp(b.getvalue(), ids); S[str(d)[:10]] = dict(s, date=str(d)[:10], lost=bp.top_lost(b.getvalue(), ids))
days = sorted(S); L = {d: ns.listed(S[d]) for d in days}
def target(d):   # the board's season on that day: this year's until its kickoff day is past
    y = int(d[:4]); return y + (d > bp.kickoff(y).isoformat())
def walk(change=lambda d, s: s):
    doc = dict(places={}, experts=dict(season=2020, date=days[0], ids=[])); took, refused = {}, {}
    for d in days:
        t = target(d); s = change(d, S[d])
        if d < '2021': doc = ns.with_list(doc, s, t) or doc; continue
        new = ns.with_list(doc, s, t)
        if new and doc['experts']['season'] != t: took[t] = d
        if not new and doc['experts']['season'] != t: refused.setdefault(t, []).append(d)
        doc = new or doc
    return took, refused
if __name__ == '__main__':
    print(f'{len(days)} lists, {days[0]} to {days[-1]}; players with an id {min(len(s["p"]) for s in S.values())} to {max(len(s["p"]) for s in S.values())}; most of a top 100 without one: {max(s["lost"] for s in S.values())}')
    took, refused = walk()
    for t in sorted(took): print(f'{t}: taken {took[t]} ({len(S[took[t]]["p"])} players); refused before that: {", ".join(refused.get(t, [])) or "none"}')
    print('refused and never taken since:', {t: v for t, v in refused.items() if t not in took} or 'none')
    old, new = [], []
    for t in sorted(took):
        k = bp.kickoff(t - 1).isoformat(); refs = [d for d in days if f'{t - 1}-08-20' <= d <= k] or [d for d in days if d <= k][-1:]
        for d in (d for d in days if f'{t}-01-01' <= d <= bp.kickoff(t).isoformat()): (old if d < took[t] else new).extend(ns.alike(L[d], L[r]) for r in refs)
    print(f'order against any list of the summer before (August 20 to kickoff): last summer\'s list shown again {min(old):.3f} or more ({len(old)} pairs), a new one {max(new):.3f} or less ({len(new)} pairs); the line: {ns.ALIKE}')
    print('taken on the same days with')
    for name, f in dict([(f'the man in place {k} of every January list missing', lambda d, s, k=k: s if d[5:7] != '01' else dict(s, p={i: v for i, v in s['p'].items() if i != ns.listed(s)[k - 1]})) for k in (1, 10, 30)],).items():
        print(f'  {name}: {walk(f)[0] == took}')
    cut = walk(lambda d, s: s if d[5:7] not in ('01', '02') else dict(s, p=dict(list(s['p'].items())[:240])))[0]; print(f'  every January and February list cut to 240 players: {cut == took} (taken from {", ".join(v[5:] for v in cut.values())})')
