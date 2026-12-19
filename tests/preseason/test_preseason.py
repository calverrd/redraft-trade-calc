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

# ---------- the daily build: which seasons, and a ready board never replaced by "waiting" ----------
import json, tempfile, shutil
import build_preseason as bp
ok(bp.current_season({'current': 2026, 'seasons': []}) == 2026, 'current season from the index key')
ok(bp.current_season({'seasons': [{'season': 2026, 'weeks': 15}, {'season': 2027, 'weeks': 0}]}) == 2026, 'no key: the latest season with games')
ok(bp.current_season({}) == 2026, 'nothing: 2026')
ok(bp.open_seasons(2026, {'season': '2026', 'season_type': 'regular'}) == [2027], 'December 2026: next season only')
ok(bp.open_seasons(2026, {'season': '2027', 'season_type': 'off'}) == [2027], 'offseason (Sleeper on 2027): 2027')
ok(bp.open_seasons(2027, {'season': '2027', 'season_type': 'pre'}) == [2027, 2028], 'August 2027 (stats index moved on): 2027 still updates through draft season')
ok(bp.open_seasons(2027, {'season': '2027', 'season_type': 'regular'}) == [2028], 'after kickoff: 2027 frozen')
tmp = tempfile.mkdtemp()
try:
    os.makedirs(os.path.join(tmp, 'data/preseason'))
    ready = dict(season=2099, kind='upcoming', status='ready', players=[{'id': '1'}], kdst=[])
    json.dump(ready, open(os.path.join(tmp, 'data/preseason/2099.json'), 'w'))
    root, adp_for = bp.ROOT, bp.adp_for
    bp.ROOT, bp.adp_for = tmp, (lambda y, positions: [])
    model = {'models': {'2099': {}}}
    r1 = bp.build_board(2099, 'now', {'season': '2098', 'season_type': 'regular'}, model)
    ok(r1 is False and json.load(open(os.path.join(tmp, 'data/preseason/2099.json'))) == ready, 'a short ADP answer keeps the ready board (and reports a problem)')
    r2 = bp.build_board(2098, 'now', {'season': '2097', 'season_type': 'regular'}, {'models': {'2098': {}}})
    w = json.load(open(os.path.join(tmp, 'data/preseason/2098.json')))
    ok(r2 is True and w['status'] == 'waiting' and w['players'] == [], 'no ADP yet and no board yet: a waiting file')
finally:
    bp.ROOT, bp.adp_for = root, adp_for
    shutil.rmtree(tmp)

# weekly snapshots for the changes tracker
E = lambda adp: [dict(id='1', adp=adp, team='KC', name='A', pos='WR')]
h1 = bp.add_snapshot([], '2027-03-02', E(10))                 # a Tuesday
h2 = bp.add_snapshot(h1, '2027-03-05', E(12))                 # same ISO week: replaces
ok(len(h2) == 1 and h2[0]['date'] == '2027-03-05' and h2[0]['p']['1'] == [12, 'KC', 'A', 'WR'], 'one snapshot per week, the latest build')
h3 = bp.add_snapshot(h2, '2027-03-09', E(15))                 # next week: appends
ok([x['date'] for x in h3] == ['2027-03-05', '2027-03-09'], 'a new week adds a snapshot, oldest first')
h = []
for i in range(40): h = bp.add_snapshot(h, f'2027-{1 + i // 4:02d}-{1 + (i % 4) * 7:02d}', E(i))
ok(len(h) == bp.HISTORY_WEEKS and h[-1]['p']['1'][0] == 39, f'at most {bp.HISTORY_WEEKS} weeks kept, newest last')
ok(bp.add_snapshot(h3, '2027-03-09', E(99))[-1]['p']['1'][0] == 99 and len(bp.add_snapshot(h3, '2027-03-09', E(99))) == 2, 'a rerun the same day replaces that day')

# FantasyPros signals for the Avoids model
import preseason as ps
ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
S = lambda d, p: dict(date=d, p=p)
snaps = [S('2027-03-01', {'a': [10, 2]}), S('2027-06-05', {'a': [12, 3], 'b': [40, 6]}), S('2027-07-17', {'a': [12, 3], 'b': [40, 6]}),
         S('2027-08-20', {'a': [6, 2], 'b': [50, 9]})]
sig, st = ps.fp_signals(2027, snaps[:1])
ok(st == 'off' and sig == {}, 'before June: no FantasyPros signals')
sig, st = ps.fp_signals(2027, snaps[:2])
ok(st == 'split' and sig['a']['fp_move'] is None and abs(sig['a']['fp_split'] - (math.log(4) - math.log(12))) < 1e-9, 'June: disagreement only, no summer move')
sig, st = ps.fp_signals(2027, snaps[:3])
ok(st == 'split' and sig['a']['fp_move'] is None, 'the mid-July snapshot itself: nothing to compare yet')
sig, st = ps.fp_signals(2027, snaps)
ok(st == 'split+move' and abs(sig['a']['fp_move'] - (math.log(12) - math.log(6))) < 1e-9 and sig['b']['fp_move'] < 0, 'August: moved from mid-July (rose > 0, fell < 0)')
ok(ps.fp_signals(2028, snaps)[1] == 'off', "last year's snapshots don't feed next year's board")
lat = 'fp_page,ecr_type,id,pos,ecr,sd,scrape_date\nppr-cheatsheets,ro,11,WR1,3,1.5,2027-06-05\nppr-cheatsheets,ro,12,K1,20,2,2027-06-05\n/nfl/rankings/ros-ppr-overall.php,ro,13,RB1,1,1,2027-06-05\n'
ids = 'fantasypros_id,sleeper_id\n11,4046\n12,999\n13,555\n'
snap = bp.parse_fp(lat, ids)
ok(snap == {'date': '2027-06-05', 'p': {'4046': [3.0, 1.5]}}, 'draft-rank page only, QB-TE only, joined to Sleeper ids')
ok(bp.parse_fp(lat.replace('ppr-cheatsheets', 'other'), ids) is None, 'in season (no draft-rank page): nothing')
h = bp.add_fp([S('2027-06-05', {})], snap)
ok(len(h) == 1 and h[0]['p'] == snap['p'] and len(bp.add_fp(h, S('2027-06-12', {}))) == 2, 'one FantasyPros snapshot per scrape date')
# board entry with the Avoids model: its score and only the expert reasons
prow = row(fp_split=0.5, fp_move=-0.4)
mdl = json.load(open(os.path.join(ROOT, 'data/preseason_model.json')))
e = ps.board_entry(prow, mdl['models']['2027'], avoid_model=mdl['avoid_models']['2027'])
ok(isinstance(e['avoid'], float) and all(('expert' in x) for x in e['avoid_reasons']), 'board entry: Avoids score and expert reasons only')
ok('avoid' not in ps.board_entry(prow, mdl['models']['2027']), 'no Avoids model: no Avoids score')

ma = fit([dict(r, fp_split=(None if i % 3 == 0 else random.gauss(-2, 1)), fp_move=random.gauss(0, 0.2)) for i, r in enumerate(train)], ps.AVOID_GROUPS)
ok(all(any(k.startswith('expert_split.') for k in ma[p]['keys']) and any(k.startswith('competition.') for k in ma[p]['keys']) for p in POS)
   and all(math.isfinite(w) for p in POS for w in ma[p]['w']), 'Avoids fit: the five plus the two expert groups, unknowns filled, finite weights')
ok(not any(k.startswith(('summer_move.', 'expert_split.')) for k in fit(train)[POS[0]]['keys']), 'the main model leaves the expert groups out')

print(f'{passed} passed, {len(failed)} failed')
for f in failed: print('FAIL:', f)
sys.exit(1 if failed else 0)
