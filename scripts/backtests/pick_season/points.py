#!/usr/bin/env python3
"""J123, PLAN_POINTS.md. python3 points.py ROWS.pkl STATS_DIR RAW PRICES.json [--selftest]: points a player brings over the weeks left against the points next year's pick of the same price brings. Totals only."""
import collections, datetime, json, math, os, pickle, random, sys
import pandas as pd
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'preseason'))
from preseason import season_totals, waiver_levels
POS = ('QB', 'RB', 'WR', 'TE'); YEARS = range(2020, 2026); TOP = 100; last_week = lambda y: 16 if y == 2020 else 17; left = lambda y, w: (last_week(y) - w + 1) / last_week(y)
kick = {2020: '2020-09-10', 2021: '2021-09-09', 2022: '2022-09-08', 2023: '2023-09-07', 2024: '2024-09-05', 2025: '2025-09-04'}   # each season's first game
week_of = lambda y, d: (datetime.date.fromisoformat(d) - datetime.date.fromisoformat(kick[y])).days // 7 + 1   # Thursday to Wednesday
late = lambda d: datetime.date.fromisoformat(d).weekday() not in (3, 4, 5)   # Sunday to Wednesday: a list that knows the week's games

def lists(raw):
    """{(season, week): [(gsis id, position, place at it)] in the experts' order}: the first rest-of-season list of that week, Thursday to Saturday"""
    ids = pd.read_csv(f'{raw}/db_playerids.csv', dtype=str); gs = {str(a).split('.')[0]: b for a, b in zip(ids.fantasypros_id, ids.gsis_id) if isinstance(a, str) and isinstance(b, str) and 'NA' not in (a, b)}
    e = pd.read_parquet(f'{raw}/db_fpecr.parquet', columns=['fp_page', 'scrape_date', 'id', 'pos', 'ecr']); e = e[e.fp_page.str.contains('ros-ppr-overall') & e.pos.isin(POS)]; out = {}
    for d, g in sorted(((str(d)[:10], g) for d, g in e.groupby('scrape_date')), key=lambda x: x[0]):
        y = int(d[:4])
        if y not in kick or not 1 <= week_of(y, d) <= 14 or late(d) or (y, week_of(y, d)) in out: continue
        n, m = collections.Counter(), []
        for i, p in zip(*(g.sort_values('ecr')[c] for c in ('id', 'pos'))): n[p] += 1; m.append((gs.get(str(i).split('.')[0]), p, n[p]))
        out[(y, week_of(y, d))] = m
    return out
def rest(p, y, w, level):
    """Points a week above a waiver man over Weeks w to the last, a missed week counting as one of his (as history.py does for draft spots); no floor."""
    ws = range(w, last_week(y) + 1); return sum((p['wk'][k][0] if p and k in p['wk'] else level) - level for k in ws) / len(ws)
def smooth(v):   # never rising, then nothing else: the average of 14 summers at each spot, pooled where it rises
    out = []
    for x in v:
        out.append([x, 1])
        while len(out) > 1 and out[-2][0] < out[-1][0]: b, a = out.pop(), out.pop(); out.append([(a[0] * a[1] + b[0] * b[1]) / (a[1] + b[1]), a[1] + b[1]])
    return [a for a, n in out for _ in range(n)]
def cells(L, T, W, price, spots, curve):
    """{(season, week): (points a week now x weeks left, points a week next year x a season's weeks)}, summed over the 100 most valuable men of the list"""
    def later(v):   # points a week of the draft spot that costs v
        k = next((i for i, x in enumerate(price) if x <= v), len(price) - 1); return spots[k]
    out = {}
    for (y, w), m in sorted(L.items()):
        men = sorted(((curve[p][n - 1] if n <= len(curve[p]) else 0, i, p) for i, p, n in m), key=lambda x: -x[0])[:TOP]; n = last_week(y)
        out[(y, w)] = (sum(rest(T[y].get(i), y, w, W[y][p]) for _, i, p in men) * (n - w + 1), sum(later(v) for v, _, _ in men) * n)
    return out
def grade(C, seed=123, draws=10000):
    per = collections.defaultdict(list)
    for (y, w), (a, b) in C.items(): per[y].append((w, math.log(max(a, 1e-9) / b)))
    miss = {y: (sum(abs(v) for _, v in l) / len(l), sum(abs(v - math.log(left(y, w))) for w, v in l) / len(l)) for y, l in per.items()}
    d = [b - a for a, b in miss.values()]; rng = random.Random(seed); bs = sorted(sum(rng.choice(d) for _ in d) / len(d) for _ in range(draws))
    return miss, sum(d) / len(d), bs[int(.025 * draws)], bs[int(.975 * draws)], sum(x < 0 for x in d)
def show(C):
    miss, d, lo, hi, low = grade(C); ys = sorted(miss); ok = hi < 0 and low >= 5
    print('week | points the men bring from here on, as a share of what picks of the same price bring over the next season (seasons ' + ', '.join(map(str, ys)) + ') | the calc today | weeks left')
    for w in range(1, 15):
        g = [C[(y, w)] for y in ys if (y, w) in C]
        if g: print(f"{w:4} | {sum(a for a, _ in g) / sum(b for _, b in g):.2f}  ({' '.join(f'{C[(y, w)][0] / C[(y, w)][1]:.2f}' if (y, w) in C else '   -' for y in ys)}) | 1.00 | {left(2024, w):.2f}")
    print('miss |ln| by season, today and weeks:', {y: (round(a, 2), round(b, 2)) for y, (a, b) in miss.items()})
    r = [math.log(a / b) - math.log(left(y, w)) for (y, w), (a, b) in C.items()]; print(f'weeks against today: {d:+.2f} [95% {lo:+.2f}, {hi:+.2f}], lower in {low} of {len(ys)} (needs 5): {"PASS" if ok else "FAIL"}; over the weeks left x{math.exp(sum(r) / len(r)):.2f} on average')
    return ok
def load(argv):
    rows, stats, raw, prices = pickle.load(open(argv[0], 'rb'))[0], argv[1], argv[2], json.load(open(argv[3]))
    T = {y: season_totals(json.load(open(f'{stats}/{y}.json'))) for y in range(2009, 2026)}; W = {y: waiver_levels(T, y) for y in range(2012, 2026)}
    by = [[r['spot_ppr'] - W[y][r['pos']] for r in sorted((r for r in rows if r['season'] == y and not r['out']), key=lambda r: r['adp'])[:148]] for y in range(2012, 2026)]; assert all(len(b) == 148 for b in by)
    curve = prices['curve']['1']; price = sorted((v for c in curve.values() for v in c), reverse=True)[:148]   # nobody kept: the nth spot buys the nth best
    return lists(raw), T, W, price, smooth([sum(b[k] for b in by) / len(by) for k in range(148)]), curve
if __name__ == '__main__':
    argv = [a for a in sys.argv[1:] if not a.startswith('--')]
    if '--selftest' in sys.argv:
        bad = []; ok = lambda c, m: (print('ok  ' if c else 'FAIL', m), c or bad.append(m)); rng = random.Random(3)
        made = lambda f: {(y, w): (f(y, w) * 1000 * math.exp(rng.gauss(0, .15)), 1000) for y in YEARS for w in range(1, 15)}
        ok(grade(made(left))[3] < 0 and grade(made(left))[4] == 6, 'men who bring the same a week: the weeks left win'); ok(grade(made(lambda y, w: 1))[2] > 0, 'men who bring a season\'s points whatever the week: today\'s form wins'); ok(grade(made(lambda y, w: 1.3 * left(y, w)))[3] < 0, 'a third more a week than a pick: still the weeks left')
        p = {'wk': {3: (20, 0), 4: (5, 0), 17: (30, 0), 18: (99, 0)}}; ok(abs(rest(p, 2024, 3, 8) - (12 - 3 + 22) / 15) < 1e-9 and rest(None, 2024, 3, 8) == 0 and abs(rest({'wk': {16: (18, 0), 17: (50, 0)}}, 2020, 15, 8) - 5) < 1e-9, 'points above a waiver man by hand: a missed week is 0, Week 18 (17 in 2020) never counts')
        ok(week_of(2024, '2024-09-06') == 1 and week_of(2024, '2024-09-11') == 1 and week_of(2024, '2024-09-12') == 2 and week_of(2025, '2025-12-05') == 14, 'a list\'s week'); ok(not late('2024-09-06') and not late('2024-09-12') and late('2024-09-08') and late('2024-09-10'), 'a list from after the games is not read'); ok(smooth([3, 5, 1, 2]) == [4, 4, 1.5, 1.5], 'the returns never rise')
        print('self-test', 'failed' if bad else 'passed'); sys.exit(bool(bad))
    X = load(argv); print(f'J123: the {TOP} most valuable men on each week\'s experts\' rest-of-season list, Weeks 1 to 14 of 2020 to 2025, against draft spots of the same price, summers 2012 to 2025; PPR, one QB, points above a waiver man'); C = cells(*X); print(len(C), 'lists'); show(C)
