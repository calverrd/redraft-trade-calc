#!/usr/bin/env python3
"""J122, PLAN.md. python3 score.py TRADES.json PRICES.json RAW [--count | --selftest]        RAW: db_fpecr.parquet, db_playerids.csv (nflverse's public copies). Prints totals only.
--count: how many trades pass each step, nothing of their prices."""
import bisect, collections, csv, datetime, json, math, random, sys, tempfile, zoneinfo
import pandas as pd
POS = ('QB', 'RB', 'WR', 'TE'); TODAY = 0.8   # the calc's next-year discount (FUTURE_DISCOUNT 0.2)
last_week = lambda y: 16 if y == 2020 else 17
left = lambda y, w: (last_week(y) - w + 1) / last_week(y)   # share of a fantasy season still to be played, the week of the trade counted

def lists(raw):
    """[(date, {sleeper id: (position, place at it)})] of the experts' rest-of-season PPR list, oldest first"""
    ids = pd.read_csv(f'{raw}/db_playerids.csv', dtype=str); sl = {str(a).split('.')[0]: str(b).split('.')[0] for a, b in zip(ids.fantasypros_id, ids.sleeper_id) if isinstance(a, str) and isinstance(b, str) and 'NA' not in (a, b)}
    e = pd.read_parquet(f'{raw}/db_fpecr.parquet', columns=['fp_page', 'scrape_date', 'id', 'pos', 'ecr']); e = e[e.fp_page.str.contains('ros-ppr-overall') & e.pos.isin(POS)]; out = []
    for d, g in e.groupby('scrape_date'):
        n, m = collections.Counter(), {}
        for i, p in zip(*(g.sort_values('ecr')[c] for c in ('id', 'pos'))):
            n[p] += 1; s = sl.get(str(i).split('.')[0])
            if s and s not in m: m[s] = (p, n[p])
        out.append((str(d)[:10], m))
    return sorted(out, key=lambda x: x[0])

def own_weeks(leagues, games):
    """(Repair, Dec 31 2026) Each trade's week from its own time: the week whose games come next, the day after a game night starting at 3 in the morning. Sleeper files a trade made on the Wednesday after Week 5's games
    under week 5 as well, and run 1 took that for the week to come. Returns how many trades moved a week."""
    last, moved = {}, 0; ET = zoneinfo.ZoneInfo('America/New_York')
    for r in csv.DictReader(open(games)):
        if r['game_type'] == 'REG': d = last.setdefault(int(r['season']), {}); d[int(r['week'])] = max(d.get(int(r['week']), ''), r['gameday'])
    last = {y: [d[w] for w in sorted(d)] for y, d in last.items()}
    for g in leagues:
        for t in g.get('trades', []): w = bisect.bisect_left(last[g['season']], (datetime.datetime.fromtimestamp(t['at'] / 1000, ET) - datetime.timedelta(hours=3)).date().isoformat()) + 1; moved += w != max(1, t['week']); t['week'] = w
    return moved

def rows(leagues, prices, L, why=None):
    """One row a trade that can be read: [season, week, league, dS, dP, rental, record of the team that gets the players now (share of teams it finished above)]"""
    why = collections.Counter() if why is None else why; days = [d for d, _ in L]; out = []; seen = set()
    for g in leagues:
        if not g.get('read'): why['no pick of next season changed hands'] += len(g.get('trades', [])); continue
        N, K, y = g['teams'], g['keep'] or 0, g['season']
        if g['sf'] or g['draft'] == 'auction' or not 8 <= N <= 14 or not 1 <= K <= 5: why['superflex, auction, or keepers not 1 to 5'] += len(g['trades']); continue
        rec = '0' if g['rec'] < .25 else '05' if g['rec'] < .75 else '1'; cost, cv = prices['price'][rec][f'{N}-{K}'], prices['curve'][rec]; drafted = {p: r for r, p, _, _ in g['picks']}
        wins = {r[0]: (r[1], r[3]) for r in g['record']}
        for t in g['trades']:
            why['trades'] += 1
            if not 1 <= t['week'] <= 14: why['after week 14'] += 1; continue
            if len(t['teams'] or []) != 2 or t['faab']: why['three teams or money in it'] += 1; continue
            if not t['picks']: why['players only'] += 1; continue
            if any(p[0] != y + 1 or not 1 <= p[1] <= 15 for p in t['picks']): why['a pick of a later season'] += 1; continue
            day = datetime.datetime.fromtimestamp(t['at'] / 1000, datetime.timezone.utc).date().isoformat(); i = bisect.bisect_right(days, day) - 1
            if i < 0 or (datetime.date.fromisoformat(day) - datetime.date.fromisoformat(days[i])).days > 14: why['no list of that fortnight'] += 1; continue
            m = L[i][1]; S, P, rental = collections.Counter(), collections.Counter(), True
            for pid, to in t['adds'].items():
                p = m.get(pid); v = cv[p[0]][p[1] - 1] if p and p[1] <= len(cv[p[0]]) else 0; S[to] += v
                if v and (pid not in drafted or v > cost[min(drafted[pid], 15) - 1]): rental = False   # worth more than the round he was drafted in: he may be a keeper too, and what he'd cost isn't known
            for _, r, _, _, to in t['picks']: P[to] += cost[r - 1]
            a, b = t['teams']; now, then = (a, b) if S[a] >= S[b] else (b, a); dS, dP = S[now] - S[then], P[then] - P[now]
            if dS <= 0 or dP <= 0: why['no players-for-picks: one side gets both, or nothing worth counting'] += 1; continue
            key = (g['no'], y, t['at'], a, b)
            if key in seen: why['twice'] += 1; continue
            seen.add(key); above = sum(wins.get(now, (0, 0)) > w for r, w in wins.items() if r != now) / max(1, len(wins) - 1); why['kept'] += 1; why['kept, rentals'] += rental
            out.append(dict(y=y, w=t['week'], lg=g['no'], dS=dS, dP=dP, rental=rental, above=above, n=len(t['adds']), k=len(t['picks']), N=N, K=K))
    return out

med = lambda v: (lambda s: (s[(len(s) - 1) // 2] + s[len(s) // 2]) / 2)(sorted(v)) if v else float('nan')
def fit(R, slope):
    """Least absolute error of ln(dS / (0.8 dP)) = a, or a + b x (week - 1): what managers pay over what the calc calls fair."""
    z = [(r['w'] - 1, math.log(r['dS'] / (TODAY * r['dP']))) for r in R]
    if not slope: return med([v for _, v in z]), 0.0
    best = None
    for b in (i / 400 for i in range(-120, 121)):
        a = med([v - b * x for x, v in z]); e = sum(abs(v - a - b * x) for x, v in z)
        if best is None or e < best[0] - 1e-9: best = (e, a, b)
    return best[1:]
def misses(R):
    """Each trade's |ln| miss by the four forms; the fitted ones are fit on the other seasons."""
    out = []
    for y in sorted({r['y'] for r in R}):
        rest = [r for r in R if r['y'] != y]; (a0, _), (a, b) = fit(rest, False), fit(rest, True)
        for r in (r for r in R if r['y'] == y):
            z = math.log(r['dS'] / (TODAY * r['dP'])); out.append(dict(r, today=abs(z), weeks=abs(z + math.log(left(y, r['w']))), level=abs(z - a0), slope=abs(z - a - b * (r['w'] - 1))))
    return out
def compare(M, new, old, seed=122, draws=10000):
    by = collections.defaultdict(lambda: [0.0, 0]); ys = collections.defaultdict(list)
    for r in M: d = r[new] - r[old]; by[r['lg']][0] += d; by[r['lg']][1] += 1; ys[r['y']].append(d)
    g = list(by.values()); rng = random.Random(seed); n = len(g); b = []
    for _ in range(draws): s = [g[rng.randrange(n)] for _ in range(n)]; b.append(sum(x[0] for x in s) / sum(x[1] for x in s))
    b.sort(); d = sum(x[0] for x in g) / sum(x[1] for x in g); base = sum(r[old] for r in M) / len(M); full = {y: v for y, v in ys.items() if len(v) >= 20}; low = sum(sum(v) < 0 for v in full.values()); need = math.ceil(5 / 7 * len(full))
    hi = b[int(.9917 * draws)]; return dict(d=d, lo=b[int(.0083 * draws)], hi=hi, base=base, low=low, of=len(full), need=need, ok=hi < 0 and d <= -.05 * base and low >= need and len(full) >= 4)
def report(R, name):
    M = misses(R); print(f"\n{name}: {len(R)} trades, {len({r['lg'] for r in R})} leagues, seasons {dict(sorted(collections.Counter(r['y'] for r in R).items()))}")
    print('  week    trades   players\' value a team pays for picks the calc prices at 1.00 (median; the calc says 0.80 every week)   share of the season left x a constant')
    c = med([math.log(r['dS'] / r['dP']) + math.log(left(r['y'], r['w'])) for r in R])
    for a, b in ((1, 3), (4, 6), (7, 9), (10, 12), (13, 14)):
        g = [r for r in R if a <= r['w'] <= b]
        if g: print(f"  {a}-{b}".ljust(10), str(len(g)).rjust(5), f"{math.exp(med([math.log(r['dS'] / r['dP']) for r in g])):8.2f}", ' ' * 20, f"{math.exp(c - med([math.log(left(r['y'], r['w'])) for r in g])):6.2f}")
    a, b = fit(R, True); print(f"  fit on all: {TODAY * math.exp(a):.2f} in Week 1, x{math.exp(b):.3f} a week; the level alone {TODAY * math.exp(fit(R, False)[0]):.2f}")
    print('  mean miss |ln|: ' + ', '.join(f"{k} {sum(r[k] for r in M) / len(M):.3f}" for k in ('today', 'weeks', 'level', 'slope')))
    res = {}
    for k, new, old in ((1, 'weeks', 'today'), (2, 'slope', 'level'), (3, 'level', 'today')):
        x = res[k] = compare(M, new, old); print(f"  {k}. {new} against {old}: {x['d']:+.3f} [98.33% {x['lo']:+.3f}, {x['hi']:+.3f}], {100 * x['d'] / x['base']:+.0f}%, lower in {x['low']} of {x['of']} seasons (needs {x['need']}): {'PASS' if x['ok'] else 'FAIL'}")
    x = compare(M, 'slope', 'weeks'); print(f"  the fitted slope against the weeks left (picks between them): {x['d']:+.3f} [{x['lo']:+.3f}, {x['hi']:+.3f}] {'better' if x['ok'] else 'no better'}")
    b = [r['above'] for r in R]; print(f"  the team that takes the players finished above {100 * sum(b) / len(b):.0f}% of the others on average; in the top half {100 * sum(v >= .5 for v in b) / len(b):.0f}%")
    return res

def selftest():
    import copy; bad = []; ok = lambda c, m: (print('ok  ' if c else 'FAIL', m), c or bad.append(m)); rng = random.Random(1)
    def market(paid, n=900, noise=.35): return [dict(y=y, w=w, lg=rng.randrange(260), dP=p, dS=paid(y, w) * p * math.exp(rng.gauss(0, noise)), rental=True, above=.5, n=1, k=1, N=12, K=3) for y, w, p in ((rng.randrange(2020, 2027), rng.randrange(1, 15), rng.uniform(500, 8000)) for _ in range(n))]
    r = lambda R: {k: x['ok'] for k, x in ((k, compare(misses(R), a, b, draws=2000)) for k, a, b in ((1, 'weeks', 'today'), (2, 'slope', 'level'), (3, 'level', 'today')))}
    ok(r(market(lambda y, w: .8)) == {1: False, 2: False, 3: False}, 'managers who pay what the calc says, every week: nothing passes')
    x = r(market(lambda y, w: .8 / left(y, w))); ok(x[1] and x[2], 'managers who count the weeks left: 1 and 2 pass')
    x = r(market(lambda y, w: 1.4)); ok(x[3] and not x[2], 'managers who pay more, the same every week: the level (3) passes, the slope (2) doesn\'t')
    a, b = fit(market(lambda y, w: 1.1 * math.exp(.06 * (w - 1)), 3000, .2), True); ok(abs(.8 * math.exp(a) - 1.1) < .05 and abs(b - .06) < .006, f'a planted slope comes back: {.8 * math.exp(a):.2f}, {b:.3f}')
    ok(left(2024, 1) == 1 and abs(left(2024, 10) - 8 / 17) < 1e-9 and left(2020, 16) == 1 / 16, 'weeks left')
    PR = json.load(open(sys.argv[2])); L = [('2024-10-04', {'a': ('RB', 1), 'b': ('WR', 30), 'c': ('QB', 5)})]; at = 1728316800000   # Oct 7 2024
    G = dict(no=1, season=2024, read=True, teams=12, keep=3, rec=1, sf=False, draft='snake', picks=[[1, 'a', False, 1], [12, 'b', False, 2], [9, 'c', False, 3]], record=[[1, 3, 9, 1], [2, 9, 3, 1]], trades=[dict(week=5, at=at, teams=[1, 2], adds={'a': 2, 'b': 1}, faab=[], picks=[[2025, 1, 2, 2, 1]])])
    one = rows([G], PR, L); cv, co = PR['curve']['1'], PR['price']['1']['12-3']; ok(len(one) == 1 and one[0]['dS'] == cv['RB'][0] - cv['WR'][29] and one[0]['dP'] == co[0] and one[0]['above'] == 1, 'a trade read by hand')
    def but(f): g = copy.deepcopy(G); f(g); w = collections.Counter(); return rows([g], PR, L, w), w
    ok(not one[0]['rental'] and but(lambda g: g['picks'].__setitem__(1, [5, 'b', False, 2]))[0][0]['rental'] is (cv['RB'][0] <= co[0] and cv['WR'][29] <= co[4]), 'a man worth more than his round isn\'t a rental')
    for f, k in ((lambda g: g.update(sf=True), 'superflex, auction, or keepers not 1 to 5'), (lambda g: g.update(draft='auction'), 'superflex, auction, or keepers not 1 to 5'), (lambda g: g['trades'][0].update(week=15), 'after week 14'), (lambda g: g['trades'][0].update(faab=[[1, 2, 5]]), 'three teams or money in it'),
                 (lambda g: g['trades'][0]['picks'][0].__setitem__(0, 2026), 'a pick of a later season'), (lambda g: g['trades'][0].update(at=at + 86400000 * 30), 'no list of that fortnight'), (lambda g: g['trades'][0]['picks'][0].__setitem__(4, 2), 'no players-for-picks: one side gets both, or nothing worth counting'), (lambda g: g.update(read=False), 'no pick of next season changed hands')):
        got, w = but(f); ok(not got and w[k] == 1, f'left out: {k}')
    with tempfile.NamedTemporaryFile('w', suffix='.csv') as f:      # Week 5 of 2024 ended Monday, Oct 7
        f.write('season,game_type,week,gameday\n2024,REG,4,2024-09-30\n2024,REG,5,2024-10-03\n2024,REG,5,2024-10-07\n2024,REG,6,2024-10-14\n'); f.flush(); utc = datetime.timezone.utc; ms = lambda *a: int(datetime.datetime(*a, tzinfo=utc).timestamp() * 1000)
        T = [dict(week=5, at=ms(2024, 10, 7, 23)), dict(week=5, at=ms(2024, 10, 8, 5)), dict(week=5, at=ms(2024, 10, 9, 12)), dict(week=5, at=ms(2024, 10, 1, 12))]; g3 = [dict(season=2024, trades=T)]
        m = own_weeks(g3, f.name); ok([t['week'] for t in T] == [2, 2, 3, 2] and m == 4, 'a trade on the Wednesday after a week\'s games belongs to the next one; Monday night until 3 in the morning to the one being played')      # the made-up calendar has three weeks: 4, 5, 6 are its first, second, third
    g2 = copy.deepcopy(G); g2['trades'] *= 2; ok(len(rows([g2], PR, L)) == 1, 'a trade filed twice counts once')
    ok(all(a >= b for a, b in zip(co, co[1:])) and all(PR['price']['1']['12-5'][i] <= PR['price']['1']['12-1'][i] for i in range(1, 6)), 'a later pick is worth less, and more keepers take from Rounds 2 to 6')
    print('self-test', 'failed' if bad else 'passed'); sys.exit(bool(bad))

if __name__ == '__main__':
    if '--selftest' in sys.argv: selftest()
    G, PR, L = json.load(open(sys.argv[1])), json.load(open(sys.argv[2])), lists(sys.argv[3]); why = collections.Counter()
    if '--games' in sys.argv: print('run 2: weeks from each trade\'s own time;', own_weeks(G, sys.argv[sys.argv.index('--games') + 1]), 'trades moved a week')      # before the rows are made
    R = rows(G, PR, L, why)
    print(f'J122: {len(G)} keeper league-seasons, {sum(g["read"] for g in G)} in which a pick of the next draft changed hands;', dict(why)); print(f'lists {L[0][0]} to {L[-1][0]}')
    if '--count' in sys.argv: print('rentals by season', dict(sorted(collections.Counter(r['y'] for r in R if r['rental']).items())), 'by week', dict(sorted(collections.Counter(r['w'] for r in R if r['rental']).items())), 'leagues', len({r['lg'] for r in R if r['rental']})); sys.exit()
    a = report([r for r in R if r['rental']], 'RENTALS (the test)'); report(R, 'ALL of them (no pass rule; keeper value unknown)')
