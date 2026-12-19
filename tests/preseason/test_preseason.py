"""Pre-Season model code: python3 tests/preseason/test_preseason.py"""
import os, sys, math, random
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', '..', 'scripts', 'preseason'))
import numpy as np
from preseason import (features, fit, predict, reasons, trait, flags, team_code, adp_curves, board_entry, REASON_MIN, POS, MAXADP)

passed, failed = 0, []
def ok(c, name):
    global passed
    if c: passed += 1
    else: failed.append(name)

def row(**k):
    base = dict(id='1', name='P', pos='WR', team='DET', adp=50.0, yexp=3, age=26, rookie=False, mates_ahead=0, mates_pc60=1,
                mates_best=400, vac_tgt=0.1, vac_car=0.1, pg=16, pfpg=12.0, price_pg=11.0, pfpoe=0.5, ptprr=0.22, pyprr=1.9,
                p1drr=0.09, prush_ypc=None, pcar=0.2, prushfpg=0.1, moved=0)
    base.update(k); return base

# synthetic training data with a planted effect: rookies beat their price by 2 points a week
random.seed(1)
train = []
for pos in POS:
    for i in range(160):
        r = row(id=f'{pos}{i}', pos=pos, adp=random.uniform(1, 200), rookie=random.random() < 0.2, mates_ahead=random.randint(0, 2),
                pfpg=random.uniform(5, 20), price_pg=random.uniform(5, 20), ptprr=random.uniform(0.1, 0.3), pyprr=random.uniform(1, 3),
                p1drr=random.uniform(0.05, 0.13), prush_ypc=random.uniform(3, 5.5), vac_tgt=random.random() * 0.5, moved=random.random() < 0.2)
        r['resid'] = (2.0 if r['rookie'] else 0.0) + random.gauss(0, 1)
        train.append(r)
m = fit(train)
ok(all(set(m[p]) == {'keys', 'mu', 'sd', 'w', 'b'} for p in POS), 'fit: one model per position')
for p in POS:
    nr, pr = predict(row(pos=p, rookie=True), m)[0], predict(row(pos=p, rookie=False), m)[0]
    ok(nr - pr > 1.0, f'fit recovers the planted rookie effect ({p}: {nr - pr:.2f})')
n, parts = predict(row(rookie=True), m)
ok(abs(n - (m['WR']['b'] + sum(parts.values()))) < 1e-9, 'nudge = intercept + the groups\' parts')

# missing route data (not published yet): per-route features don't push
r_known = row(); r_unpub = row(routes_unpublished=True)
f_unpub = features(r_unpub)
ok(f_unpub['efficiency.tprr'] is None and f_unpub['efficiency.1drr'] is None and f_unpub['efficiency.ypc'] == 0.0, 'unpublished routes: per-route features unknown, carries still count')
_, p_unpub = predict(r_unpub, m)
mm = m['WR']; neutral = dict(r_known)
# the same player with each per-route number set to the training average gives the same efficiency push
for k, mu in zip(mm['keys'], mm['mu']):
    if k == 'efficiency.tprr': neutral['ptprr'] = mu
    if k == 'efficiency.yprr': neutral['pyprr'] = mu
    if k == 'efficiency.1drr': neutral['p1drr'] = mu
_, p_neutral = predict(neutral, m)
ok(abs(p_unpub['efficiency'] - p_neutral['efficiency']) < 1e-9, 'unknown = the average: no push from per-route numbers')
ok(trait('efficiency', row(routes_unpublished=True), m) == 'no route data for last season yet' or row(routes_unpublished=True).get('prush_ypc') is not None, 'reason says the route data is missing')

# reasons: trait + direction, only parts that matter
rs = reasons(row(rookie=True), {'rookie': 0.5, 'competition': -0.3, 'efficiency': 0.05}, m)
ok(rs == ['rookie ▲', 'no teammate ahead at his position ▼'], f'reasons: biggest first, small ones left out ({rs})')
ok(trait('competition', row(mates_ahead=1), m) == 'teammate at his position drafted ahead', 'competition trait')
ok(trait('price_gap', row(pg=2), m) == 'little or no last-season sample', 'no sample, no price claim')
ok(trait('team_change', row(moved=1), m) == 'new team', 'new team trait')

# flags are descriptive
ok('Rushing QB' in flags(row(pos='QB', prushfpg=6)) and 'Rushing QB' not in flags(row(pos='QB', prushfpg=2)), 'rushing QB flag')
ok('Workhorse RB, 28+' in flags(row(pos='RB', age=29, pcar=17)) and not flags(row(pos='RB', age=24, pcar=17, pfpoe=0)), 'older workhorse RB flag')

# team codes, curves, board entries
ok(team_code('LAR') == 'LA' and team_code('KC') == 'KC' and team_code(None) is None, 'Sleeper LAR = stats LA')
curves = adp_curves([[dict(pos=p, adp=a, ppw=max(0, 20 - 3 * math.log(a)) + random.gauss(0, .5)) for p in POS for a in range(1, 251)]])
ok(all(len(c) == 300 and all(c[i] <= c[i - 1] for i in range(1, 300)) for c in curves.values()), 'curves: 300 points, never rising')
e = board_entry(row(adp=250.0), m)
ok(e['nudge'] == 0.0 and e['reasons'] == [], 'no nudge past the top 200')
e = board_entry(dict(row(adp=40.0), ppw=10.0, gp=14, resid=1.5), m, results=True)
ok(e['ppw'] == 10.0 and e['resid'] == 1.5 and e['gp'] == 14, 'look-back entries carry the result')

print(f'{passed} passed, {len(failed)} failed')
for f in failed: print('FAIL:', f)
sys.exit(1 if failed else 0)
