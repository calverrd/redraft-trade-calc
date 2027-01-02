"""Fit the Pre-Season model and grade it (offline; rerun once a season, after the season ends). Needs pandas, pyreadr,
scikit-learn and gcc.

  python3 scripts/preseason/fit_model.py --raw <folder of public raw files, see history.py> --stats-dir <season stats 2009-2025>
      [--cache <folder for Sleeper's answers>]

Writes:
  data/preseason_model.json   the call model for each board season (each fit only on earlier seasons), price curves, the odds
                              fits, and the track record the page shows
  data/preseason/2026.json    the 2026 look-back board (model fit on 2012-2025, results through Week 15)
  data/preseason/next_season.json   where each position usually goes in August (the last five summers), for the keeper pages (next_season.py)
Every number on the page about how the calls did comes from this file, so a change to the code shows up on the page.

To add a season: history.py's SEASONS and KICKOFF, then LAST_FIT, TEST and the board keys here ('2027' = the next draft).
"""
import argparse, json, os, random, sys
from collections import defaultdict
from datetime import datetime, timezone
import numpy as np
sys.path.insert(0, os.path.dirname(__file__))
from preseason import POS, WEEKS, MAXADP, SIGNALS, FLOP, ODDS, ranges, fit, predict, price_curves, waiver_levels, odds_features, odds, board_entry
import history, next_season, simulate

ROOT = history.ROOT
FIRST, LAST_FIT, TEST = 2012, 2025, 2026      # 2026 was run once, after everything else was settled (report)
RECORD_FROM = 2016                            # the page's track record: each season called from the seasons before it only (four at least)
STARTERS = dict(QB=12, RB=24, WR=30, TE=12)   # a weekly starter: his roster spot scored at least what the last 12-team starter's did (mark_starters)
POOLS = (('early', 0, 60), ('mid', 60, 120))  # rounds 1-5 and 6-10 of a 12-team draft
LIST_SHARE = 0.2                              # lists: the top / bottom fifth of each pool by call (15% and 25% did about as well)
DARTS = dict(QB=3, RB=5, WR=5, TE=3)          # dart throws in a 12-team league, by position, from pick 121 on
SHUFFLES = 200        # luck check on the calls: results dealt out at random this many times, then called and graded the same way
RANDOM_ORDERS = 20    # luck check on the order: drafts by the same moves given to other players

def mark_starters(rows, totals):
    """starter: his roster spot gave a weekly starter's points (STARTERS) and more than a waiver player would have. Without
    the second part, a tight end who never played counts in a year like 2026, when the 12th best was no better than waivers."""
    for y in {r['season'] for r in rows}:
        level = waiver_levels(totals, y)
        for p in POS:
            t = [r for r in rows if r['season'] == y and r['pos'] == p]
            cut = sorted((r['spot_ppr'] for r in t if r['adp'] <= 250), reverse=True)[STARTERS[p] - 1]
            for r in t: r['starter'] = r['spot_ppr'] >= cut and r['spot_ppr'] > level[p] + 1e-9

def set_calls(rows, seasons, train, key):
    """Each season's calls from the training rows train(season) gives."""
    for y in seasons:
        m = fit(train(y))
        for r in rows:
            if r['season'] == y and r['adp'] <= MAXADP: r[key] = predict(r, m)[0]

def fit_odds(rows, key):
    """Logistic fits of beating his price, beating it by 2+ points a week, flopping and giving a starter's points, on calls made without the season."""
    from sklearn.linear_model import LogisticRegression
    X = [odds_features(r['pos'], r['adp'], r[key]) for r in rows]
    y = dict(beat=[r['vs_price_ppr'] > 0 for r in rows], beat2=[r['vs_price_ppr'] >= FLOP for r in rows], flop=[r['vs_price_ppr'] <= -FLOP for r in rows], start=[r['starter'] for r in rows])
    return {k: [round(float(c), 4) for c in LogisticRegression(C=1.0, fit_intercept=False, max_iter=5000).fit(X, y[k]).coef_[0]] for k in ODDS}

def season_corr(rows, key, res):
    """Correlation of the calls with the results in one season, each measured from its position's average."""
    a, b = [], []
    for p in POS:
        t = [r for r in rows if r['pos'] == p]
        if len(t) < 6: continue
        x, y = np.array([r[key] for r in t]), np.array([r[res] for r in t]); a += list(x - x.mean()); b += list(y - y.mean())
    return float(np.corrcoef(a, b)[0, 1])

def score(rows, seasons, key):
    out = {}
    for name, res in (('ppr', 'vs_price_ppr'), ('half', 'vs_price_half')):
        c = [season_corr([r for r in rows if r['season'] == y], key, res) for y in seasons]
        out[name] = dict(mean=round(float(np.mean(c)), 3), right=int(sum(x > 0 for x in c)), seasons=len(c), by_season=[round(x, 2) for x in c])
    return out

def grade_lists(t, key, coef):
    """One season's lists, as the page would have shown them in a 12-team league: [average vs price, beat it, players, beat it by FLOP or more, flopped]."""
    out = {}
    g = lambda q: [round(float(np.mean([r['vs_price_ppr'] for r in q])), 2), sum(r['vs_price_ppr'] > 0 for r in q), len(q), sum(r['vs_price_ppr'] >= FLOP for r in q), sum(r['vs_price_ppr'] <= -FLOP for r in q)]
    for name, lo, hi in POOLS:
        pool = sorted((r for r in t if lo < r['adp'] <= hi), key=lambda r: -r[key]); n = round(len(pool) * LIST_SHARE)
        out['target_' + name] = g([r for r in pool[:n] if r[key] > 0]); out['avoid_' + name] = g([r for r in pool[-n:] if r[key] < 0])
    late = [r for r in t if r['adp'] > 120]; pick = lambda f: [r for p in POS for r in sorted((r for r in late if r['pos'] == p), key=f)[:DARTS[p]]]
    mine, by_adp = pick(lambda r: -odds(r['pos'], r['adp'], r[key], coef)['start']), pick(lambda r: r['adp'])
    out['dart'] = [sum(r['starter'] for r in mine), len(mine), sum(r['starter'] for r in by_adp), g(mine)[0]]
    out['typical'] = g([r for r in t if r['adp'] <= POOLS[-1][2]])[1:]      # everyone in the same rounds (1-10): beat it, players, beat it by FLOP or more, flopped
    return out

def usable(rows):
    """The rows fitted and graded: the top 200, without players a drafter could see would miss Week 1 (history.py, out)."""
    return [r for r in rows if r['adp'] <= MAXADP and not r['out']]

def past_odds(ok, s):
    """The odds fits a board for season s could have had: from the seasons before it, each called without itself."""
    past = [dict(r) for r in ok if r['season'] < s]
    set_calls(past, sorted({r['season'] for r in past}), lambda y: [r for r in past if r['season'] != y], 'inner')
    return fit_odds(past, 'inner')

def peek_check(rows, totals, s):
    """Proof that season s's part of the record saw no result it shouldn't: with every result from s on replaced by noise,
    its calls, odds fits, draft orders, waiver levels and expected points come out the same to the last digit. Stops the
    refit if they don't."""
    def made(rows, totals):
        ok = usable(rows); set_calls(ok, [s], lambda y: [r for r in ok if r['season'] < y], 'earlier')
        sims = [simulate.orders_for(rows, totals, s, lg, lambda r: r['earlier'] if r['adp'] <= MAXADP and not r['out'] else 0.0)[1:] for lg in simulate.LEAGUES.values()]
        return [r['earlier'] for r in ok if r['season'] == s], past_odds(ok, s), [(o, lv, {p: list(v) for p, v in g.items()}) for o, lv, g in sims]
    rng = random.Random(s); x = lambda: rng.uniform(0, 40)
    noise = lambda r: dict(r, starter=rng.random() < .5, wk={w: (x(), x()) for w in range(1, WEEKS + 1)}, **{k: x() - 20 for k in ('vs_price_ppr', 'vs_price_half', 'spot_ppr', 'spot_half')})
    wrecked = [noise(r) if r['season'] >= s else dict(r) for r in rows]
    wrecked_totals = {y: {g: dict(t, g=9, wk={1: (x(), x())}) for g, t in v.items()} if y >= s else v for y, v in totals.items()}
    if made([dict(r) for r in rows], totals) != made(wrecked, wrecked_totals):
        raise SystemExit(f'{s}: its own results, or later ones, reach its calls, odds or draft orders')

def swap_groups(rows):
    """Players of one season, position and draft range: the ones who trade places in the luck checks."""
    g = defaultdict(list)
    for r in rows: g[r['season'], r['pos'], int(np.argmax(ranges(r['adp'])))].append(r)
    return list(g.values())

def luck_check(rows, real, shuffles=SHUFFLES):
    """Would this grading flatter calls that know nothing? Deals the results out at random within swap_groups, then calls
    and grades each season from the earlier ones, as the record does. With nothing leaking the average is about zero;
    as_good counts the shuffles that did as well as the real calls (real: their average correlation)."""
    rows = [dict(r) for r in rows]; seasons = sorted({r['season'] for r in rows if r['season'] >= RECORD_FROM}); graded = [r for r in rows if r['season'] >= RECORD_FROM]
    groups = swap_groups(rows); got = []
    for i in range(shuffles):
        rng = random.Random(i)
        for g in groups:
            res = [(r['vs_price_ppr'], r['vs_price_half']) for r in g]; rng.shuffle(res)
            for r, (a, b) in zip(g, res): r['vs_price_ppr'], r['vs_price_half'] = a, b
        set_calls(rows, seasons, lambda y: [r for r in rows if r['season'] < y], 'shuffled')
        got.append(float(np.mean([season_corr([r for r in graded if r['season'] == y], 'shuffled', 'vs_price_ppr') for y in seasons])))
    return dict(runs=shuffles, average=round(float(np.mean(got)), 3), best=round(max(got), 3), as_good=sum(x >= real for x in got))

def random_calls(rows, i):
    """{row id: call}: the season's calls, each given to another player of his swap group."""
    rng = random.Random(i); out = {}
    for g in swap_groups(rows):
        c = [r['earlier'] for r in g]; rng.shuffle(c); out.update(zip(map(id, g), c))
    return out

def look_back(rows, model, coef):
    """The TEST season's board as it would have stood at kickoff, with what each player then did. A player known to be out
    by Week 1 gets no call. starter: he gave a weekly starter's points (what a dart throw is graded on)."""
    out = []
    for r in sorted((r for r in rows if r['season'] == TEST), key=lambda r: r['adp']):
        e = board_entry(r, model, coef, look=True)
        if r['out']: e.update(out=True, call=0.0, reasons=[])
        if r['starter']: e['starter'] = True
        out.append(e)
    return out

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--raw', required=True); ap.add_argument('--stats-dir', required=True); ap.add_argument('--cache', default='/tmp/preseason-cache')
    a = ap.parse_args()
    rows, totals = history.build(a.raw, a.stats_dir, a.cache)
    mark_starters(rows, totals)
    ok = usable(rows); fitted = [r for r in ok if r['season'] <= LAST_FIT]
    seasons = range(FIRST, LAST_FIT + 1); recent = range(RECORD_FROM, LAST_FIT + 1)
    for s in [*recent, TEST]: peek_check(rows, totals, s)
    print('no peeking: results from each record season on replaced by noise, nothing it uses moved')

    set_calls(ok, seasons, lambda y: [r for r in fitted if r['season'] != y], 'left_out')
    set_calls(ok, recent, lambda y: [r for r in fitted if r['season'] < y], 'earlier')
    set_calls(rows, [TEST], lambda y: fitted, 'left_out')
    for r in ok:
        if r['season'] == TEST: r['earlier'] = r['left_out']
    test = [r for r in ok if r['season'] == TEST]
    check = dict(left_out=score(fitted, seasons, 'left_out'), earlier=score([r for r in fitted if r['season'] >= RECORD_FROM], recent, 'earlier'),
                 test={k: round(season_corr(test, 'left_out', f'vs_price_{k}'), 3) for k in ('ppr', 'half')})
    slope = lambda rs, res: round(float(np.polyfit([r['left_out'] for r in rs], [r[res] for r in rs], 1)[0]), 2)
    check['slope'], check['slope_half'] = slope(fitted, 'vs_price_ppr'), slope(fitted, 'vs_price_half')     # 1 = the calls are the right size (they're in PPR points)
    check['luck'] = luck_check(fitted, check['earlier']['ppr']['mean']); print('luck check', check['luck'])
    print('left out ', check['left_out']); print('earlier  ', check['earlier']); print('2026     ', check['test'], '| slope', check['slope'], 'half PPR', check['slope_half'], '| 2026 alone', slope(test, 'vs_price_ppr'), slope(test, 'vs_price_half'))

    # the odds, fit on calls made without each season; and how often what they said happened, on seasons they hadn't seen
    coef = {str(TEST): fit_odds(fitted, 'left_out')}
    said = {k: [] for k in ODDS}; got = {k: [] for k in ODDS}; truth = dict(beat=lambda r: r['vs_price_ppr'] > 0, beat2=lambda r: r['vs_price_ppr'] >= FLOP, flop=lambda r: r['vs_price_ppr'] <= -FLOP, start=lambda r: r['starter'])
    for s in seasons:
        c = fit_odds([r for r in fitted if r['season'] != s], 'left_out')
        for r in fitted:
            if r['season'] != s: continue
            o = odds(r['pos'], r['adp'], r['left_out'], c)
            for k in ODDS: said[k].append(o[k]); got[k].append(bool(truth[k](r)))
    odds_check = {}
    for k in ODDS:
        p, g = np.array(said[k]), np.array(got[k]); q = np.quantile(p, [0, .1, .3, .7, .9, 1])
        odds_check[k] = [[round(100 * float(p[m].mean())), round(100 * float(g[m].mean())), int(m.sum())] for m in ((p >= lo) & (p <= hi) for lo, hi in zip(q[:-1], q[1:]))]
        print('odds', k, 'said -> happened', odds_check[k])
    everyone = fitted + test
    # 2027's odds use 2026's results too: a past season by then, and its calls came from a model that hadn't seen it
    coef['2027'] = fit_odds(everyone, 'left_out')

    # the track record: every season from RECORD_FROM called from earlier seasons only, then the lists and drafts it would have given
    record = []; at_random = {name: [] for name in simulate.LEAGUES}
    for s in [*recent, TEST]:
        e = dict(season=s, **grade_lists([r for r in ok if r['season'] == s], 'earlier', past_odds(ok, s)))
        e['drafts'] = {}
        for name, league in simulate.LEAGUES.items():
            res = simulate.run_orders(rows, totals, s, league, lambda r: r.get('earlier', 0.0) if not r['out'] else 0.0)
            e['drafts'][name] = dict(zip(('adp', 'old', 'board'), ([round(v[0], 2), round(100 * v[1], 1), round(100 * v[2], 1)] for v in res)))
            season = [r for r in ok if r['season'] == s]
            at_random[name].append(simulate.run_random(rows, totals, s, league, [random_calls(season, 1000 * s + i) for i in range(RANDOM_ORDERS)]))
        record.append(e); print(s, {k: v for k, v in e.items() if k not in ('season', 'drafts')}); print('     drafts', e['drafts'])

    # the same moves given to other players: what the order's edge would look like if the calls knew nothing
    check['random_moves'] = {}
    for name, runs in at_random.items():
        real = float(np.mean([e['drafts'][name]['board'][0] - e['drafts'][name]['adp'][0] for e in record])); m = np.mean(runs, axis=0)
        check['random_moves'][name] = dict(runs=RANDOM_ORDERS, average=round(float(m.mean()), 2), best=round(float(m.max()), 2), as_good=int((m >= real).sum()))
    print('random moves', check['random_moves'])

    # draft plans, every season by a model that hadn't seen it (but had seen later ones: simulate.run_plans)
    plans = {}
    for name, league in simulate.LEAGUES.items():
        runs = [simulate.run_plans(rows, totals, s, league, lambda r: r.get('left_out', 0.0) if not r['out'] else 0.0) for s in [*seasons, TEST]]
        plans[name] = []
        for i, (k, n, _) in enumerate(simulate.PLANS):
            d = np.array([v[i][0] - v[0][0] for v in runs])
            plans[name].append(dict(key=k, name=n, diff=round(float(d.mean()), 2), se=round(float(d.std(ddof=1) / len(d) ** .5), 2), better=int((d > 0).sum()), seasons=len(d)))
        print(name, [(p['key'], p['diff'], p['se'], p['better']) for p in plans[name]])

    # how often any late pick (121 on) became a starter
    late = {p: [sum(r['starter'] for r in ok if r['pos'] == p and r['adp'] > 120), sum(1 for r in ok if r['pos'] == p and r['adp'] > 120)] for p in POS}
    print('late picks who became starters', late)

    models = {str(TEST): fit(fitted), '2027': fit(everyone)}
    curves = {str(TEST): price_curves([r for r in rows if r['season'] <= LAST_FIT]), '2027': price_curves(rows)}
    built = datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    out = dict(built=built, weeks=WEEKS, max_adp=MAXADP, signals=list(SIGNALS), fit_seasons={str(TEST): [FIRST, LAST_FIT], '2027': [FIRST, TEST]},
               models=models, curves=curves, odds=coef, check=check, odds_check=odds_check, record=record, plans=plans, late=late)
    json.dump(out, open(os.path.join(ROOT, 'data/preseason_model.json'), 'w'), separators=(',', ':'))
    look = os.path.join(ROOT, 'data/preseason/2026.json'); old = json.load(open(look)) if os.path.exists(look) else {}
    entries = look_back(rows, models[str(TEST)], coef[str(TEST)])
    board = dict(season=TEST, built=built, kind='lookback', weeks=WEEKS, adp_source='Sleeper PPR ADP, frozen at kickoff', players=entries, kdst=old.get('kdst', []))
    os.makedirs(os.path.dirname(look), exist_ok=True); json.dump(board, open(look, 'w'), separators=(',', ':'))
    next_season.write_places(ROOT, rows, TEST)
    print('wrote data/preseason_model.json, data/preseason/2026.json and the usual August places;', len(entries), 'players')

if __name__ == '__main__':
    main()
