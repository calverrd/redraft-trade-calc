#!/usr/bin/env python3
"""J156, OWN_PLAN.md. python3 january.py RAW OUT.json: every draft list of the experts' from January 1 to February 28 and the last one of the summer before, as ids best first, each marked old (last summer's shown again) or new.
Old or new is next_season.py's tested line: how alike the list is to last summer's last one (ALIKE). Prints counts only. OUT holds ranks: it stays out of the repo."""
import json, os, sys
import pandas as pd
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../preseason'))
from next_season import alike, ALIKE
RAW, OUT = sys.argv[1:3]; POS = ('QB', 'RB', 'WR', 'TE')
ids = pd.read_csv(f'{RAW}/db_playerids.csv', dtype=str); gsis = {a: b for a, b in zip(ids.fantasypros_id, ids.gsis_id) if isinstance(a, str) and isinstance(b, str) and 'NA' not in (a, b)}
e = pd.read_parquet(f'{RAW}/db_fpecr.parquet', columns=['fp_page', 'ecr_type', 'scrape_date', 'id', 'pos', 'ecr'])
e = e[e.fp_page.str.contains('ppr-cheatsheets') & (e.ecr_type == 'ro') & e.pos.isin(POS)].copy(); e['d'] = pd.to_datetime(e.scrape_date)
def read(d):
    w = e[e.d == d].sort_values('ecr'); return list(dict.fromkeys(gsis.get(str(i)) or f'fp{i}' for i in w.id))[:300]
res = {}
for y in range(2020, 2026):
    last = read(e[(e.d >= f'{y}-08-15') & (e.d <= f'{y}-09-20')].d.max()); days = sorted(e[(e.d >= f'{y + 1}-01-01') & (e.d <= f'{y + 1}-02-28')].d.unique())
    res[y] = [dict(day=f'{y}-09', old=True, ids=last)] + [dict(day=str(pd.Timestamp(d).date()), old=alike(read(d), last) > ALIKE, ids=read(d)) for d in days]
    print(y + 1, 'lists', len(days), 'old', sum(x['old'] for x in res[y]) - 1, '| last old', max(x['day'] for x in res[y] if x['old']), '| first new', min(x['day'] for x in res[y] if not x['old']))
with open(OUT, 'w') as o: json.dump(res, o)
os.chmod(OUT, 0o600)
