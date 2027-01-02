"""Pre-Season model code: python3 tests/preseason/test_preseason.py"""
import gzip, re
import json, math, os, random, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', '..', 'scripts', 'preseason'))
import preseason as ps
from preseason import POS, SIGNALS, WEEKS, signals, ranges, fit, predict, odds, reasons, board_entry, add_places, season_totals, waiver_levels, results, team_code, expert_ranks, price_curves

passed, failed = 0, []
def ok(c, name):
    global passed
    if c: passed += 1
    else: failed.append(name)
near = lambda a, b, e=1e-9: abs(a - b) < e

# ---------- season totals: only games he played count, target share and last six games are averages over them ----------
cols = ['w', 'tm', 'opp', 'cmp', 'att', 'py', 'ptd', 'int', 'p2', 'car', 'ry', 'rtd', 'r2', 'tgt', 'rec', 'cy', 'ctd', 'c2', 'cfd', 'fl', 'sttd', 'snp', 'tsh', 'rt', 'td_x']
def game(w, tm='KC', **k): return [k.get(c, 0) if c not in ('w', 'tm', 'opp') else (w if c == 'w' else tm if c == 'tm' else 'X') for c in cols]
stats = dict(cols=cols, players={'g1': dict(n='A', pos='WR', rows=[game(w, tm='KC' if w < 8 else 'SD', snp=50, tgt=8, rec=5, cy=60 + (20 if w > 8 else 0), tsh=.25) for w in range(1, 13)] + [game(13, tm='SD')]),
                                 'g2': dict(n='B', pos='QB', rows=[game(1, att=30, py=250, ptd=2, tsh=.02, tgt=1)])})
T = season_totals(stats); g1 = T['g1']
ok(g1['g'] == 12 and near(g1['tsh_avg'], .25), 'a week he did not play is not a game')
ok(near(g1['wk'][1][0], 11.0) and near(g1['wk'][1][1], 8.5), 'weekly points in PPR and half PPR')
ok(near(g1['l6'], (13.0 * 4 + 11.0 * 2) / 6), 'last six games he played')
ok(g1['team_last'] == 'LAC', 'team codes: one per franchise (SD = LAC)')
ok([ps.position_of(p) for p in ({'position': 'DB', 'fantasy_positions': ['DB', 'WR']}, {'position': 'WR', 'fantasy_positions': ['WR']}, {'position': 'DB', 'fantasy_positions': ['DB']}, {'position': 'DEF', 'fantasy_positions': None}, {}, {'position': 'RB', 'fantasy_positions': ['WR']}, {'position': 'FB', 'fantasy_positions': ['RB']})] == ['WR', 'WR', 'DB', 'DEF', None, 'RB', 'FB'], 'a two-way man (Travis Hunter) is drafted at his offensive position; a fullback stays one')
here = os.path.dirname(ps.__file__)
ok(all(open(os.path.join(here, f)).read().count('pos = position_of(i)') == 1 and "i.get('position')" not in open(os.path.join(here, f)).read() for f in ('build_preseason.py', 'history.py')), 'the daily board and the fit both ask that rule')
ok(team_code('LAR') == 'LA' and team_code('KC') == 'KC' and team_code(None) is None, 'Sleeper LAR = stats LA')

# ---------- the signals ----------
def prev(**k):
    d = dict(g=15, games=17, fp=210.0, l6=16.0, tsh_avg=.24, rec=80, tgt=110, team_last='DET', ptd=0, att=0, ry=20, rtd=0, cfd=50, rt=520, cy=1100, ctd=8, td_x=7.0); d.update(k); return d
def row(**k):
    d = dict(id='1', name='P', pos='WR', team='DET', season=2027, adp=50.0, yexp=3, age=26, prev=prev(), ecr=None, expert_place=None, adp_place=None); d.update(k); return d
S = signals(row())
ok(tuple(S) == SIGNALS, 'the eleven signals, in order')
ok(near(S['targets'], .24) and near(S['hands'], 80 / 110) and near(S['finish'], 2.0) and near(S['chains'], 50 / 520) and S['missed'] == 2.0 and S['prime'] == 1.0 and S['moved'] == 0.0, 'receiver signals')
ok(S['td_rate'] is None and S['rushing'] is None and S['receiving'] is None and S['expert'] is None, 'quarterback, running back and expert signals are unknown for a receiver without a rank')
q = signals(row(pos='QB', prev=prev(att=500, ptd=30, ry=600, rtd=6, tgt=1, rec=1, tsh_avg=.02)))
ok(near(q['td_rate'], .06) and near(q['rushing'], (60 + 36) / 15) and q['targets'] is None and q['hands'] is None and q['chains'] is None, 'a quarterback: touchdown rate and rushing, never target share (trick plays)')
rb = signals(row(pos='RB', prev=prev(rec=60, cy=450, ctd=3)))
ok(near(rb['receiving'], (60 + 45 + 18) / 15) and rb['prime'] is None, 'a running back: receiving points a game, no receiver prime years')
ok(signals(row(routes_unpublished=True))['chains'] is None, 'routes not published yet: first downs per route unknown')
ok(all(v is None for k, v in signals(row(prev=None, yexp=0)).items() if k != 'prime') and signals(row(prev=None, yexp=0))['prime'] == 0.0, 'a rookie: only what is known')
ok(signals(row(team=None))['moved'] is None and signals(row(team='CHI'))['moved'] == 1.0, 'new team; a free agent is unknown, not new')
ok(signals(row(prev=prev(g=16, games=16)))['missed'] == 0.0 and signals(row(prev=prev(g=14, games=14)))['missed'] == 0.0 and g1['games'] == 12, 'games missed: against the games a team has played, so a season still going counts no phantom ones')
ok(signals(row(prev=prev(g=7)))['finish'] is None and signals(row(prev=prev(g=3)))['targets'] is None, 'too few games: unknown')
R = add_places([row(id='a', adp=10, ecr=20), row(id='b', adp=20, ecr=9), row(id='c', adp=30, ecr=None), row(id='d', pos='RB', adp=5, ecr=1)])
ok([(r['adp_place'], r['expert_place']) for r in R] == [(1, 2), (2, 1), (None, None), (1, 1)], 'places are within a position, among players with both')
ok(near(signals(R[1])['expert'], math.log(2)) and near(signals(R[0])['expert'], -math.log(2)) and signals(R[2])['expert'] is None, 'experts higher than his price: above zero')

# ---------- draft ranges ----------
ok(ranges(20) == (1, 0, 0) and ranges(90) == (0, 1, 0) and ranges(180) == (0, 0, 1), 'early, middle and late picks sit in one range')
ok(near(ranges(60)[0], .5) and near(ranges(60)[1], .5) and all(near(sum(ranges(a)), 1) for a in range(1, 250)), 'ranges blend at the edges and always sum to 1')

# ---------- results: a missed week counts as a waiver-level player ----------
rs = [row(id=str(i), adp=float(5 + 8 * i), wk={w: (14.0 - i * .3, 12.0 - i * .3) for w in range(1, 16)}) for i in range(24)]
rs[3]['wk'] = {w: (13.1, 11.1) for w in range(1, 11)}
results(rs, dict(QB=16, RB=8, WR=8.5, TE=9)); results(rs, dict(QB=14, RB=6.5, WR=7, TE=7.5), half=True)
ok(near(rs[3]['spot_ppr'], (13.1 * 10 + 8.5 * 5) / 15) and near(rs[3]['spot_half'], (11.1 * 10 + 7 * 5) / 15), 'five missed weeks filled at the waiver level')
ok(near(sum(r['vs_price_ppr'] for r in rs), 0, 1e-6), 'results vs price average zero over a position')
lv = waiver_levels({y: {f'{p}{i}': dict(pos=p, g=17, wk={1: (30 - i * .2, 25 - i * .2)}) for p in POS for i in range(80)} | {} for y in range(2020, 2023)}, 2023)
ok(near(lv['QB'], sum(30 - i * .2 for i in range(12, 20)) / 8 / 17) and lv['RB'] < lv['QB'], 'waiver level: the band just past a 12-team league, points per game')

# ---------- the fit: finds a planted effect, by position and by range ----------
random.seed(7); train = []
for y in range(6):
    for p in POS:
        for i in range(50):
            adp = random.uniform(2, 198); r = row(id=f'{y}{p}{i}', pos=p, adp=adp, team=random.choice(['DET', 'CHI', 'CHI']) if random.random() < .5 else 'DET',
                prev=prev(tsh_avg=random.gauss(.18, .05), rec=random.uniform(50, 80), l6=random.gauss(14, 3), att=500 if p == 'QB' else 0, ptd=random.uniform(15, 40), cfd=random.uniform(20, 60)))
            v = signals(r); push = (0 if v['targets'] is None else (v['targets'] - .18) / .05 * 1.0) - (1.5 if v['moved'] and adp > 60 else 0)
            r['vs_price_ppr'] = push + random.gauss(0, 1.5); r['vs_price_half'] = .8 * push + random.gauss(0, 1.3); train.append(r)
m = fit(train)
ok(set(m) == {'trend', 'w'} and all(set(m['w'][p]) == set(m['trend'][p]) for p in POS), 'a weight and a trend for each signal a position has')
ok('targets' not in m['w']['QB'] and 'prime' not in m['w']['RB'] and 'td_rate' in m['w']['QB'] and 'expert' not in m['w']['WR'], 'no weight where a position has no such signal')
ok(all(min(m['w'][p]['targets']) > .3 for p in ('RB', 'WR', 'TE')), 'finds the planted target-share effect')
ok(all(m['w'][p]['moved'][1] < -.2 and m['w'][p]['moved'][1] < m['w'][p]['moved'][0] for p in POS), 'finds a new team hurting in the middle rounds and not early')
hi, lo = row(adp=80.0, prev=prev(tsh_avg=.28)), row(adp=80.0, prev=prev(tsh_avg=.12))
(ch, ph), (cl, pl) = predict(hi, m), predict(lo, m)
ok(ch > cl + 1 and near(ch, sum(v for v, _ in ph.values())), 'the call is the sum of its signals')
unk = dict(hi, prev=dict(hi['prev'], g=2)); ok('targets' not in predict(unk, m)[1], 'an unknown signal pushes neither way')
ok(abs(predict(dict(hi, adp=59.9), m)[0] - predict(dict(hi, adp=60.1), m)[0]) < .05, 'no jump when an ADP crosses a range edge')
far = predict(row(adp=80.0, prev=prev(tsh_avg=.9)), m)[1]['targets']; ok(near(abs(far[1]), ps.Z_CAP), 'one odd number counts for at most three standard deviations')
ok(fit(train) == m, 'the same rows give the same model')

# ---------- the luck checks: results dealt out at random must grade at about zero, and only real calls may beat them ----------
import fit_model as fm
seasons = [dict(r, season=2014 + int(r['id'][0]), earlier=float(i)) for i, r in enumerate(train)]
real = [dict(r) for r in seasons]; fm.set_calls(real, range(2016, 2020), lambda y: [r for r in real if r['season'] < y], 'earlier')
mean = sum(fm.season_corr([r for r in real if r['season'] == y], 'earlier', 'vs_price_ppr') for y in range(2016, 2020)) / 4
before = [r['vs_price_ppr'] for r in seasons]; k = fm.luck_check(seasons, mean, 30)
ok(mean > .3 and abs(k['average']) < .05 and k['as_good'] == 0 and k['runs'] == 30, f'planted effects beat all 30 shuffles, which average about zero ({mean:.2f}, {k})')
ok(fm.luck_check(seasons, 0.0, 30)['as_good'] > 5, 'calls that know nothing do not')
ok([r['vs_price_ppr'] for r in seasons] == before, 'the shuffles leave the real results alone')
g = fm.swap_groups(seasons); c = fm.random_calls(seasons, 1); home = {id(r): i for i, q in enumerate(g) for r in q}; of = {r['earlier']: home[id(r)] for r in seasons}
ok(sorted(c.values()) == sorted(r['earlier'] for r in seasons) and all(of[v] == home[k] for k, v in c.items()) and sum(v != r['earlier'] for r in seasons for v in [c[id(r)]]) > len(seasons) / 2,
   'random moves: the same calls, handed to other players of the same season, position and range')
ok(c == fm.random_calls(seasons, 1) != fm.random_calls(seasons, 2), 'and the same ones every time it is run')

# ---------- the peeking check: passes on honest code, stops the refit if a season's own or later results reach anything it uses ----------
def stopped(rows, totals, s):
    try: fm.peek_check(rows, totals, s); return False
    except SystemExit: return True
pts = lambda: {w: (max(0.0, random.gauss(12, 6)), max(0.0, random.gauss(10, 5))) for w in range(1, 16) if random.random() < .9}
table = [dict(r, out=i % 40 == 0, starter=random.random() < .4, wk=pts(), spot_ppr=random.gauss(12, 4), spot_half=random.gauss(10, 4)) for i, r in enumerate(seasons)]
played = {y: {f'{p}{i}': dict(pos=p, g=12, wk={1: (260 - 3 * i + y % 5, 220 - 3 * i)}) for p in POS for i in range(80)} for y in range(2013, 2021)}
ok(not stopped(table, played, 2017) and not stopped(table, played, 2019), 'nothing peeks: a season in the middle, and the last one')
def leaks(where, name, broken, s=2017):
    keep = getattr(where, name); setattr(where, name, broken(keep))
    try: return stopped(table, played, s)
    finally: setattr(where, name, keep)
import simulate
ok(leaks(fm, 'set_calls', lambda f: lambda rows, ys, train, key: f(rows, ys, (lambda y: train(y) + [r for r in rows if r['season'] == y]), key)), 'caught: a call that has seen its own season')
ok(leaks(fm, 'past_odds', lambda f: lambda rows, s: f(rows, s + 1)), 'caught: odds fit on the season itself')
ok(leaks(simulate, 'season_inputs', lambda f: lambda rows, totals, s, half, earlier: f(rows, totals, s, half, False)), 'caught: draft-order curves that use later seasons')
ok(leaks(simulate, 'waiver_levels', lambda f: lambda totals, s, half: f(totals, s + 1, half)), 'caught: a waiver level from the season itself')
ok(leaks(ps, 'add_places', lambda f: f) is False, 'and it is the leak that stops it, not the test')

# ---------- price curves, odds ----------
cv = price_curves([dict(pos=p, adp=float(a), spot_ppr=20 - 2 * math.log(a) + random.gauss(0, .5)) for p in POS for a in range(1, 240, 2)])
ok(all(len(c) == 300 and all(c[i] < c[i - 1] for i in range(1, 300)) for c in cv.values()), 'curves: 300 points, always falling')
coef = dict(beat=[0, .6] + [-.1] * 4 + [0] * 4, beat2=[0, .6] + [-1.2] * 4 + [0] * 4, flop=[0, -.6] + [-1.1] * 4 + [0] * 4, start=[-1.5, .4] + [.5] * 4 + [0] * 4)
up, down = odds('WR', 80, 1.0, coef), odds('WR', 80, -1.0, coef)
ok(up['beat'] > down['beat'] and up['beat2'] > down['beat2'] and up['beat2'] < up['beat'] and up['flop'] < down['flop'] and up['start'] > down['start'] and all(0 < v < 1 for v in [*up.values(), *down.values()]), 'a better call: likelier to beat his price, and to beat it by two points a week, less likely to flop')
ok(odds('WR', 20, 0, coef)['start'] > odds('WR', 150, 0, coef)['start'], 'an earlier pick is likelier to be a weekly starter')

# ---------- words ----------
rr = reasons(row(team='CHI'), dict(moved=(-.35, 2.0), targets=(.5, 1.2), missed=(-.12, .4), hands=(.04, .3)))
ok(rr == ['big target share for his ADP ▲', 'new team ▼', 'missed 2 games last year ▼'], f'reasons: biggest first, small ones left out ({rr})')
ok(reasons(row(prev=prev(g=17)), dict(missed=(.2, -1)))[0].startswith("didn't miss a game") and reasons(row(prev=prev(g=16)), dict(missed=(.2, -1)))[0].startswith('missed only 1 game ') and reasons(row(prev=prev(g=16)), dict(missed=(-.2, 1)))[0].startswith('missed 1 game '), 'games missed reads right for 0 and 1, and says only when it is few')
ok(reasons(row(prev=prev(l6=9.0)), dict(finish=(-.2, -1)))[0] == 'cooled off late last season ▼', 'a cold finish')
ok(all(ps.reason(s, v, h) for s in SIGNALS for v in (0.0, 1.0) for h in (True, False)), 'every signal has words')
ok(board_entry(row(yexp=0, prev=None), m, coef).get('rookie') is True and 'rookie' not in board_entry(row(), m, coef), 'rookies are marked')

# ---------- board entries ----------
e = board_entry(row(adp=250.0), m, coef); ok(e['call'] == 0 and e['reasons'] == [] and 'beat' not in e and 'beat2' not in e, 'no call or odds past the top 200')
e = board_entry(row(adp=40.0, adp_sf=31.5), m, coef); ok({'call', 'beat', 'beat2', 'flop', 'start', 'adp_sf'} <= set(e) and 'vs_price' not in e, 'an upcoming board: call, odds, superflex price, no result')
e = board_entry(row(adp=40.0, vs_price_ppr=1.54, wk={1: (10.0, 8.0), 3: (20.0, 17.0), 16: (50.0, 40.0)}), m, coef, look=True); ok(e['vs_price'] == 1.5 and e['ppg'] == 15.0 and e['gp'] == 2, 'a look-back: result vs price, points per game through Week 15')

# ---------- the daily build: which seasons, and a ready board never replaced by "waiting" ----------
import json, tempfile, shutil
import build_preseason as bp
ok(bp.last_played({'current': 2026, 'seasons': []}) == 2026 and bp.last_played({}) == 2026, 'last season played: the index key without a season list; 2026 with nothing')
ok(bp.last_played({'current': 2027, 'seasons': [{'season': 2027, 'weeks': 0}, {'season': 2026, 'weeks': 18}]}) == 2026, 'a season with no games yet has not been played')
ok([bp.kickoff(y).isoformat()[5:] for y in range(2020, 2028)] == ['09-10', '09-09', '09-08', '09-07', '09-05', '09-04', '09-10', '09-09'], 'kickoff: the Thursday after Labor Day')
CAL = [('2026-12-22', 2026, '2026', 'regular', 2027, 'December 2026'), ('2027-01-20', 2026, '2026', 'post', 2027, 'the playoffs'), ('2027-02-20', 2026, '2026', 'off', 2027, 'offseason, Sleeper still on 2026: never the 2026 look-back'),
       ('2027-04-01', 2026, '2027', 'off', 2027, 'offseason, Sleeper on 2027'), ('2027-08-20', 2026, '2027', 'pre', 2027, 'August'), ('2027-09-03', 2026, '2027', 'regular', 2027, 'Sleeper says regular a week early: still updating'),
       ('2027-09-09', 2026, '2027', 'regular', 2027, 'kickoff day, before the game'), ('2027-09-10', 2026, '2027', 'regular', 2028, 'the day after: 2027 stays as it was'), ('2027-09-14', 2027, '2027', 'regular', 2028, 'Week 1 in the stats')]
for day, played, season, kind, want, name in CAL: ok(bp.coming_season(played, {'season': season, 'season_type': kind}, day) == want, f'board to build, {name}')
ok([bp.newest_fit({'2026': 0, '2027': 0, '2030': 0}, y) for y in (2026, 2027, 2028, 2031)] == ['2026', '2027', '2027', '2030'], "a board uses its own season's fit, else the newest before it, never a later one")
b1 = bp.basis_of({'w': 1}, {'beat': [1]}, {}, True)
ok(b1 == bp.basis_of({'w': 1}, {'beat': [1]}, {}, True) and b1['experts'] is False and b1['routes'] is False and bp.basis_of({'w': 1}, {'beat': [2]}, {'a': 1}, False) == dict(model=bp.basis_of({'w': 1}, {'beat': [2]}, {}, True)['model'], experts=True, routes=True)
   and b1['model'] != bp.basis_of({'w': 2}, {'beat': [1]}, {}, True)['model'], 'what the calls rest on: the fit (same fit, same mark), expert ranks, route counts')
tmp = tempfile.mkdtemp()
try:
    os.makedirs(os.path.join(tmp, 'data/preseason'))
    ready = dict(season=2099, kind='upcoming', status='ready', players=[{'id': '1'}], kdst=[])
    json.dump(ready, open(os.path.join(tmp, 'data/preseason/2099.json'), 'w'))
    root, adp_for = bp.ROOT, bp.adp_for
    bp.ROOT, bp.adp_for = tmp, (lambda y, positions: [])
    model = {'models': {'2099': {}}, 'odds': {'2099': {}}}
    r1 = bp.build_board(2099, 'now', {'season': '2098', 'season_type': 'regular'}, model)
    ok(r1 is False and json.load(open(os.path.join(tmp, 'data/preseason/2099.json'))) == ready, 'a short ADP answer keeps the ready board (and reports a problem)')
    look = dict(season=2097, kind='lookback', players=[{'id': '1', 'vs_price': 2.0}]); json.dump(look, open(os.path.join(tmp, 'data/preseason/2097.json'), 'w'))
    ok(bp.build_board(2097, '2098-02-20T00:00:00Z', {'season': '2097', 'season_type': 'off'}, model) is True and json.load(open(os.path.join(tmp, 'data/preseason/2097.json'))) == look, 'a look-back is never rebuilt or overwritten')
    r2 = bp.build_board(2098, 'now', {'season': '2097', 'season_type': 'regular'}, {'models': {'2098': {}}, 'odds': {'2098': {}}})
    w = json.load(open(os.path.join(tmp, 'data/preseason/2098.json')))
    ok(r2 is True and w['status'] == 'waiting' and w['players'] == [], 'no ADP yet and no board yet: a waiting file')
finally:
    bp.ROOT, bp.adp_for = root, adp_for
    shutil.rmtree(tmp)

# seasons in the league: from his rookie year, whenever Sleeper moves its own count on
P27 = {'metadata': {'rookie_year': '2024'}, 'years_exp': 2}
ok(bp.years_in(P27, 2027, 2026) == 3 and bp.years_in(P27, 2027, 2027) == 3 and bp.years_in(dict(P27, years_exp=3), 2027, 2026) == 3, "years in the league don't jump when Sleeper's season or its count moves on")
ok(bp.years_in({'metadata': {'rookie_year': '2027'}, 'years_exp': 0}, 2027, 2026) == 0 and bp.years_in({'years_exp': 2}, 2027, 2026) == 3 and bp.years_in({'metadata': None, 'years_exp': None}, 2027, 2027) == 0, 'a rookie, and no rookie year given: its count, as of its season')
ok('join in June' in bp.expert_note('2026-12-22T00:00:00Z', 2027) and 'join in June' in bp.expert_note('2027-03-01T00:00:00Z', 2027) and 'out of date (last read: 2027-06-05)' in bp.expert_note('2027-08-15T00:00:00Z', 2027, [dict(date='2027-06-05')]), 'no expert ranks: too early in March, a problem worth naming in August')

# weekly snapshots for the changes tracker
E = lambda adp, **k: [dict(id='1', adp=adp, team='KC', name='A', pos='WR', **k)]
h1 = bp.add_snapshot([], '2027-03-02', E(10))                 # a Tuesday
h2 = bp.add_snapshot(h1, '2027-03-05', E(12, call=.4, start=.3, adp_sf=20.5, inj='IR'))   # same ISO week: replaces
ok(len(h2) == 1 and h2[0]['date'] == '2027-03-05' and h2[0]['p']['1'] == [12, 'KC', 'A', 'WR', .4, .3, 20.5, 1], 'one snapshot per week, the latest build, with what the lists need')
h3 = bp.add_snapshot(h2, '2027-03-09', E(15))                 # next week: appends
ok([x['date'] for x in h3] == ['2027-03-05', '2027-03-09'] and h3[1]['p']['1'][4:] == [None] * 4, 'a new week adds a snapshot, oldest first')
h = []
for i in range(40): h = bp.add_snapshot(h, f'2027-{1 + i // 4:02d}-{1 + (i % 4) * 7:02d}', E(i))
ok(len(h) == bp.HISTORY_WEEKS and h[-1]['p']['1'][0] == 39, f'at most {bp.HISTORY_WEEKS} weeks kept, newest last')
ok(h1[0]['basis'] is None and bp.add_snapshot(h1, '2027-03-09', E(9), basis=b1)[-1]['basis'] == b1, 'a snapshot keeps what the calls rested on')
ok(bp.add_snapshot(h3, '2027-03-09', E(99))[-1]['p']['1'][0] == 99 and len(bp.add_snapshot(h3, '2027-03-09', E(99))) == 2, 'a rerun the same day replaces that day')

# FantasyPros' expert ranks
S = lambda d, p: dict(date=d, p=p)
snaps = [S('2027-03-01', {'a': [10, 2]}), S('2027-06-05', {'a': [12, 3], 'b': [40, 6]}), S('2027-08-20', {'a': [6, 2], 'b': [None, 9]})]
ok(expert_ranks(2027, snaps[:1], '2027-03-05') == {}, 'before June: no expert ranks')
ok(expert_ranks(2027, snaps[:2], '2027-06-10') == {'a': 12, 'b': 40} and expert_ranks(2027, snaps, '2027-08-25') == {'a': 6}, 'the newest snapshot of the draft season')
ok(expert_ranks(2027, snaps[:2], '2027-06-26') == {'a': 12, 'b': 40} and expert_ranks(2027, snaps[:2], '2027-06-27') == {}, 'ranks more than three weeks old are left out, not set against new prices')
ok(expert_ranks(2028, snaps, '2027-12-20') == {}, "last year's snapshots don't feed next year's board")
lat = 'fp_page,ecr_type,id,pos,ecr,sd,scrape_date\nppr-cheatsheets,ro,11,WR1,3,1.5,2027-06-05\nppr-cheatsheets,ro,12,K1,20,2,2027-06-05\n/nfl/rankings/ros-ppr-overall.php,ro,13,RB1,1,1,2027-06-05\n'
ids = 'fantasypros_id,sleeper_id\n11,4046\n12,999\n13,555\n'
snap = bp.parse_fp(lat, ids)
ok(snap == {'date': '2027-06-05', 'p': {'4046': [3.0, 1.5]}}, 'draft-rank page only, QB-TE only, joined to Sleeper ids')
ok(bp.parse_fp(lat.replace('ppr-cheatsheets', 'other'), ids) is None, 'in season (no draft-rank page): nothing')
# the ranks are used and never saved: the repo is public (the owner, January 1, 2027)
def reading(get):
    was = bp.ROOT, bp.get_text; d = tempfile.mkdtemp(); os.makedirs(os.path.join(d, 'data/preseason')); bp.ROOT, bp.get_text = d, get
    try: return bp.read_fp(), [f for _, _, fs in os.walk(d) for f in fs]
    finally: bp.ROOT, bp.get_text = was; shutil.rmtree(d)
def down(url): raise OSError('down')
keep_min, bp.MIN_FP = bp.MIN_FP, 1
ok(reading(lambda u: ids if 'playerids' in u else lat) == (([snap], dict(snap, lost=0), False), []), "FantasyPros' list is read, and no file is written")
ok(reading(lambda u: ids if 'playerids' in u else lat.replace('ppr-cheatsheets', 'other')) == (([], None, False), []) and reading(down) == (([], None, True), []), 'no list up: none; a failed download says so'); bp.MIN_FP = keep_min
W = lambda e, d: bp.waits(dict(status='ready', built=d + 'T12:00:00Z', basis=dict(experts=e)), '2027-08-10T12:00:00Z', True)
ok(W(True, '2027-08-09') and W(True, '2027-08-07') and not W(True, '2027-08-06') and not W(False, '2027-08-09') and not bp.waits(None, '2027-08-10T12:00:00Z', True), 'a failed download: a board with the experts in waits three days, then goes on without; any other is built')
ok(not bp.waits(dict(status='ready', built='2027-08-09T12:00:00Z', basis=dict(experts=True)), '2027-08-10T12:00:00Z', False), 'a good morning never waits')
RANK = re.compile(r'"(ecr|fp_id|fantasypros_id|rank_ecr|experts_place|expert_place)"\s*:|"experts"\s*:\s*[\[{]')
def ranks_in(root):
    out = []
    for d, _, fs in os.walk(os.path.join(root, 'data')):
        for f in fs:
            if not f.endswith(('.json', '.json.gz', '.csv', '.csv.gz')): continue
            q = os.path.join(d, f); t = (gzip.open if f.endswith('.gz') else open)(q, 'rt').read()
            if f == 'fp_history.json' or RANK.search(t) or ('.csv' in f and re.search(r'(^|,)"?(ecr|fantasypros_id)"?(,|$)', t.split('\n')[0])): out.append(os.path.relpath(q, root))
    return out
ok(ranks_in(os.path.join(os.path.dirname(__file__), '..', '..')) == [], "no file of the site holds an expert's rank")
d_ = tempfile.mkdtemp(); os.makedirs(os.path.join(d_, 'data/preseason'))
for n_, t_ in {'fp_history.json': '[]', 'a.json': '{"experts": {"season": 2027}}', 'b.json': '[{"ecr": 3}]', 'fine.json': '{"basis": {"experts": true}, "experts": "2027-07-16", "reasons": ["experts rank him above his price"]}'}.items(): open(os.path.join(d_, 'data/preseason', n_), 'w').write(t_)
ok(sorted(os.path.basename(x) for x in ranks_in(d_)) == ['a.json', 'b.json', 'fp_history.json'], 'and the check sees one when it is there'); shutil.rmtree(d_)

# the keeper pages' next season (next_season.py)
import next_season as ns
import random
rnd_ = random.Random(7); mix_ = lambda xs, by: [x for _, x in sorted((i + rnd_.gauss(0, by), x) for i, x in enumerate(xs))]
mine_ = [f'p{i}' for i in range(320)]; sn = lambda d, order, **k: {'date': d, 'p': {x: [float(i + 1), 1.0] for i, x in enumerate(order)}, **k}
near = lambda lo, hi: next(x for x in (mix_(mine_, by) for by in range(4, 90)) if lo < ns.alike(x, mine_) < hi)      # a list that has so much in common with our own order
new_, last_, bare_ = near(.86, .90), near(.55, .74), dict(updated='2026-09-04', places=dict(QB=[1.0]))
put = lambda d, o, t=2027, doc=bare_, mine=mine_, **k: ns.with_list(doc, sn(d, o, **k), t, mine)
got_ = put('2027-02-05', new_)
ok(got_ and got_['own'] == dict(season=2027, date='2027-02-05', ids=ns.averaged(mine_, new_[:300])) and got_['places'] == bare_['places'] and got_['updated'] == '2027-02-05' and 'own' not in bare_, "our order, with the new list in it, goes in as 2027's; the places stay")
ok(got_['own']['ids'] not in (new_[:300], mine_[:300]) and set(got_) == {'updated', 'places', 'own'} and len(got_['own']['ids']) == 300, "what is saved is neither the experts' order nor the one the page has already")
ok(ns.averaged(list('abc'), list('cad')) == list('acbd') and ns.averaged(list('abc'), list('abc')) == list('abc'), 'two orders averaged: a (1, 2), c (3, 1), b (2, below the list), d (below ours, 3)')
ok(put('2027-02-05', last_) is None and ns.with_list(bare_, None, 2027, mine_) is None and put('2027-02-05', new_, mine=[]) is None, "last summer's list still up, no list, or no order of our own: nothing")
lo_, hi_ = near(.74, .775), near(.777, .81); ok(put('2027-02-05', lo_) is None and put('2027-02-05', hi_), 'either side of the line (0.776)')
ok(put('2027-01-31', new_) is None and put('2027-02-01', new_), 'from February 1, not before')
ok(put('2027-02-05', new_, doc=got_) is None and put('2027-02-12', last_, doc=got_)['own']['date'] == '2027-02-12', "after that every newer list goes in, whatever it looks like; the same one twice doesn't")
ok(all(put(d, o, 2028, got_) is None for d in ('2027-09-10', '2027-12-31', '2028-01-31') for o in (new_, mix_(new_, 4))) and put('2028-02-04', new_, 2028, got_)['own']['season'] == 2028 and put('2027-09-09', mix_(new_, 4), 2027, got_)['own']['season'] == 2027, "once 2027 is under way no list of its autumn is taken for 2028's; kickoff day's is still 2027's")
ok(put('2027-02-05', new_[:281]) and put('2027-02-05', new_[:240]) is None, "the thin lists of a new year count (281 men), one of 240 doesn't")
ok(put('2027-02-05', new_, lost=6) is None and put('2027-02-05', new_, lost=5), 'six of the top 100 without an id: the id file came back short, not taken')
pl_ = dict(QB=[5.0, 9.0], RB=[1.0, 2.0, 7.0], summers=[2022, 2026]); v_ = dict(formats={'1qb-ppr1': [['r1', 100], ['r2', 50], ['q1', 80], ['k', 5]]}, dynasty={'1qb-ppr1': [['r2', 90], ['r1', 70], ['r3', 60], ['q1', 10], ['q2', 11], ['q3', 1]]})
ok(ns.ours(pl_, v_, dict(r1='RB', r2='RB', r3='RB', q1='QB', q2='QB', q3='QB', k='K')) == ['r2', 'r1', 'q1', 'r3', 'q2', 'q3'] and ns.ours(pl_, dict(formats=v_['formats']), {}) == [], 'our own order: 0.2 / 0.8 in each position, a missing value stood in for, the usual places, deeper men after; no dynasty values: none')
ok(bp.top_lost(lat, ids) == 0 and bp.top_lost(lat, 'fantasypros_id,sleeper_id\n11,NA\n') == 1 and bp.top_lost(lat.replace('ppr-cheatsheets', 'other'), ids) == 0, 'how many of the page\'s first men have no Sleeper id')
rows_ = [dict(season=y, pos=POS[i % 4], adp=float(i), yexp=0 if i == 1 else 3) for y in range(2022, 2027) for i in range(240)]; pl = ns.usual_places(rows_, 2026)
ok(pl['summers'] == [2022, 2026] and pl[POS[0]][:2] == [1.0, 5.0] and pl[POS[1]][0] == 6.0 and len(pl[POS[1]]) == 59, 'usual places: the nth man who isn\'t a rookie, five summers averaged')
try: ns.usual_places([r for r in rows_ if r['season'] != 2024], 2026); ok(False, 'a summer missing stops it')
except ValueError: ok(True, 'a summer missing stops it')
tmp_ = tempfile.mkdtemp()
ok(ns.update(tmp_, sn('2027-01-22', new_), 2027) is False and not os.listdir(tmp_), 'no file: none made, the pages use the blend')
os.makedirs(os.path.join(tmp_, 'data/preseason')); w_ = lambda f, o: json.dump(o, open(os.path.join(tmp_, 'data', f), 'w')); w_('preseason/next_season.json', dict(places=dict(RB=[float(i) for i in range(1, 330)]), experts=dict(season=2026, ids=['x'])))
w_('players.json', dict(fields=['name', 'pos'], p={x: [x, 'RB'] for x in mine_})); w_('values_redraft.json', {k: {'1qb-ppr1': [[x, 1000 - i] for i, x in enumerate(mine_)]} for k in ('formats', 'dynasty')})
ok(ns.update(tmp_, sn('2027-02-05', new_), 2027), 'the daily step writes it'); f_ = json.load(open(os.path.join(tmp_, 'data/preseason/next_season.json'))); ok(f_['own']['ids'] == ns.averaged(mine_, new_[:300]) and 'experts' not in f_, "with our order worked out from the site's own files, and no older list left in the file")
# the whole daily step on two made-up lists, one the other turned round, each place a number nothing else could be: all it saves of them is the order averaged with ours, all it prints is a day and counts
import contextlib, io
def step(order, day='2027-02-05', like=ns.NEW_LIST):
    w_('preseason/next_season.json', dict(updated='2026-09-04', places=dict(RB=[float(i) for i in range(1, 330)]))); snap_ = {'date': day, 'lost': 0, 'p': {x: [i + 1.7331, 2.9173] for i, x in enumerate(order)}}; say = io.StringIO(); was, ns.NEW_LIST = ns.NEW_LIST, like
    with contextlib.redirect_stdout(say), contextlib.redirect_stderr(say): done = ns.update(tmp_, snap_, 2027)
    ns.NEW_LIST = was; return done, open(os.path.join(tmp_, 'data/preseason/next_season.json')).read(), say.getvalue()
(d1, a1, s1), (d2, a2, s2) = step(new_, like=-2), step(new_[::-1], like=-2); j1, j2 = json.loads(a1), json.loads(a2); i1, i2 = j1['own'].pop('ids'), j2['own'].pop('ids')
ok(d1 and d2 and j1 == j2 and i1 != i2 and not s1 + s2, 'two lists: the same file but for the order, nothing printed')
ok(all(i == ns.averaged(mine_, l[:300]) and i not in (l[:300], l[::-1][:300]) for i, l in ((i1, new_), (i2, new_[::-1]))) and '.733' not in a1 + a2 and '2.917' not in a1 + a2, 'and the order is ours averaged with theirs, no place in it')
d3, a3, s3 = step(last_); ok(not d3 and 'own' not in json.loads(a3) and re.search(r'list of 2027-02-05 isn.t in it \(320 men, 250 needed; 0 of the first 100 without an id, 5 at most; 0\.\d{3} like our own order, a new one is over 0\.776\)', s3) and len(s3.strip().split('\n')) == 1 and not re.search(r'p\d|\.7331', s3), f"last summer's list in February: not taken, and the log says why ({s3.strip()[:90]})")
ok(step(last_, '2027-01-20')[2] == '' and bp.why(ValueError("could not convert string to float: '12.7331x'")) == 'ValueError' and bp.why(OSError('down')) == 'down', 'nothing said in January; a parse error is told by its kind, not by the cell it quotes'); shutil.rmtree(tmp_)

# a whole daily build on made-up answers: a board in June with expert ranks, and an injured player tagged in August only
ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
mdl = json.load(open(os.path.join(ROOT, 'data/preseason_model.json')))
tmp = tempfile.mkdtemp()
keep = (bp.ROOT, bp.adp_for, bp.get_json, bp.kdst)
try:
    for d in ('data/preseason', 'data/stats'): os.makedirs(os.path.join(tmp, d))
    json.dump(dict(fields=['name', 'gsis'], p={}), open(os.path.join(tmp, 'data/players.json'), 'w'))
    many = {f'g{i}': dict(n=f'Player {i}', pos=POS[i % 4], rows=[game(w, tm='DET', snp=40, tgt=6, rec=4, cy=50 + i % 30, tsh=.15 + (i % 10) / 100, cfd=3, rt=30, att=30 if i % 4 == 0 else 0, ptd=1 if i % 4 == 0 else 0) for w in range(1, 18)]) for i in range(200)}
    json.dump(dict(cols=cols, players=many), open(os.path.join(tmp, 'data/stats/2098.json'), 'w'))
    raw = [dict(player_id=f's{i}', stats=dict(adp_ppr=float(i + 1), adp_2qb=float(i + 1.5))) for i in range(200)]
    sleeper = {f's{i}': dict(position=POS[i % 4], full_name=f'Player {i}', gsis_id=f'g{i}', team='LAR' if i == 87 else 'DET', years_exp=2, birth_date='2075-10-01', injury_status='IR' if i == 5 else 'Questionable') for i in range(200)}
    bp.ROOT, bp.adp_for, bp.get_json, bp.kdst = tmp, (lambda y, positions: raw), (lambda url: sleeper), (lambda y: [])
    ranks = [S('2099-06-05', {f's{i}': [200 - i, 1.0] for i in range(200)})]
    ok(bp.build_board(2099, '2099-06-10T00:00:00Z', dict(season='2099', season_type='off'), mdl, ranks), 'the daily build runs')
    b = json.load(open(os.path.join(tmp, 'data/preseason/2099.json')))
    ok(b['status'] == 'ready' and b['basis']['experts'] and b['basis']['routes'] and len(b['players']) == 200 and all(math.isfinite(p['call']) and 0 <= p['beat'] <= 1 and 0 <= p['flop'] <= 1 for p in b['players']), 'a board: a finite call and odds for everyone')
    ok(not any('inj' in p for p in b['players']) and b['players'][0]['adp_sf'] == 1.5 and b['players'][0]['age'] == 23, 'June: no injury tags (they are last season\'s); superflex price; age on September 1')
    ok(any('The calls still use the model made for 2027. It gets refit once the 2098 season is in.' == n for n in b['notes']), 'an older fit is named')
    snaps_ = json.load(open(os.path.join(tmp, 'data/preseason/history/2099.json'))); ok(snaps_[-1]['basis'] == b['basis'], 'the snapshot carries the same basis as the board')
    ok(any('experts rank him' in x for p in b['players'] for x in p['reasons']) and any('new team' in x for x in b['players'][87]['reasons']), 'expert ranks and a new team show as reasons')
    ok(bp.build_board(2099, '2099-06-12T00:00:00Z', dict(season='2099', season_type='off'), mdl, [], True) is False and json.load(open(os.path.join(tmp, 'data/preseason/2099.json'))) == b, "a morning without the experts' list keeps yesterday's board, and shows red")
    bp.build_board(2099, '2099-08-20T00:00:00Z', dict(season='2099', season_type='pre'), mdl, [], True)
    b = json.load(open(os.path.join(tmp, 'data/preseason/2099.json')))
    ok([p['id'] for p in b['players'] if p.get('inj')] == ['s5'] and not b['basis']['experts'] and any("FantasyPros' draft rankings are missing or out of date" in n for n in b['notes']), 'August: a player on IR is tagged; without expert ranks the board still builds and says so')
finally:
    bp.ROOT, bp.adp_for, bp.get_json, bp.kdst = keep
    shutil.rmtree(tmp)

print(f'{passed} passed, {len(failed)} failed')
for f in failed: print('FAIL:', f)
sys.exit(1 if failed else 0)
