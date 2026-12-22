"""Simulated drafts and seasons for the Pre-Season tab's backtests (offline; draft_sim.c does the work, needs gcc).

Does drafting by an order win more than drafting straight off ADP? And does any draft plan (zero RB, early QB, ...) beat
simply taking the best player left? Each season is played with what the players really scored.
"""
import math, os, subprocess, tempfile
import numpy as np
from preseason import POS, WEEKS, CURVE_MAXADP, predict, waiver_levels

HERE = os.path.dirname(os.path.abspath(__file__))
# the two league shapes tested: the site's default, and a 10-team half-PPR league that starts three flexes. Skill-position
# rounds only (kickers and defenses go last and aren't simulated).
LEAGUES = {
    '12-team PPR, 1 flex': dict(teams=12, starts=(1, 2, 2, 1), flex=1, rounds=13, half=False),
    '10-team half PPR, 3 flex': dict(teams=10, starts=(1, 2, 2, 1), flex=3, rounds=15, half=True),
}
DRAWS = 200           # random drafts per slot: 2,000-2,400 seasons per order and year
# How far a drafter strays from ADP: each opponent's own price list is ADP times a random factor, 18% either way (pick 50
# lands between about 41 and 60 two times in three). Judgement; 8% and 30% gave the same ranking of orders.
NOISE = 0.18
PRIOR_GAMES = 5       # lineups: his price counts as five games of evidence (judgement; 2 and 12 gave the same)

_binary = None
def binary():
    global _binary
    if not _binary:
        _binary = os.path.join(tempfile.mkdtemp(prefix='draft-sim-'), 'draft_sim')
        subprocess.run(['gcc', '-O3', '-march=native', '-o', _binary, os.path.join(HERE, 'draft_sim.c'), '-lm'], check=True)
    return _binary

def line(rows, key):
    """{pos: (slope, intercept)} of row[key] on log ADP."""
    out = {}
    for p in POS:
        t = [r for r in rows if r['pos'] == p and r['adp'] <= CURVE_MAXADP and r.get(key) is not None]
        out[p] = np.polyfit([math.log(r['adp']) for r in t], [r[key] for r in t], 1)
    return out

def moved_adp(curve, r, call, cap):
    """His ADP moved to where the price curve pays his price plus the call, at most cap picks (as the page does it)."""
    b, a = curve[r['pos']]
    if not call: return r['adp']
    return min(max(math.exp((a + b * math.log(r['adp']) + call - a) / b), 1.0, r['adp'] - cap), r['adp'] + cap)

def value_order(rows, league, call=None):
    """The tab's order before this round: value over the first player left out of the league's starting lineups, with
    missed weeks counted as zero. Kept to show what it did."""
    T, starts, flex = league['teams'], league['starts'], league['flex']
    by = {p: sorted((r['_v'] for r in rows if r['pos'] == p), reverse=True) for p in POS}; used = {p: min(len(by[p]), T * n) for p, n in zip(POS, starts)}
    for _ in range(T * flex):
        c = [(by[p][used[p]], p) for p in ('RB', 'WR', 'TE') if used[p] < len(by[p])]
        if c: used[max(c)[1]] += 1
    return [r['_v'] - (by[r['pos']][used[r['pos']]] if used[r['pos']] < len(by[r['pos']]) else 0) for r in rows]

def season_file(rows, orders, levels, game_curve, half, masks=None):
    """The simulator's input for one season. orders: [one value per row, higher is drafted sooner]."""
    out = [f"{len(rows)} {len(orders)} " + ' '.join('%.3f' % levels[p] for p in POS)]
    out += [' '.join(map(str, (masks or [[15] * 16] * len(orders))[o])) for o in range(len(orders))]
    for i, r in enumerate(rows):
        b, a = game_curve[r['pos']]; wk = r['wk']
        out.append(f"{POS.index(r['pos'])} {r['adp']:.2f} {max(0.0, a + b * math.log(r['adp'])):.3f} "
                   + ' '.join('%.2f' % wk[w][half] if w in wk else '-999' for w in range(1, 18)) + ' ' + ' '.join('%.5f' % o[i] for o in orders))
    return '\n'.join(out) + '\n'

def play(text, league, draws=DRAWS, noise=NOISE, prior=PRIOR_GAMES, weeks=(1, WEEKS)):
    """[[points a week over the league, all-play wins, finished first, top half, QBs, RBs, WRs, TEs] per order]"""
    with tempfile.NamedTemporaryFile('w', suffix='.txt', delete=False) as f: f.write(text)
    a = [binary(), f.name, league['teams'], *league['starts'], league['flex'], league.get('sf', 0), league['rounds'], draws, noise, prior, *weeks]
    r = subprocess.run([str(x) for x in a], capture_output=True, text=True); os.unlink(f.name)
    if r.returncode: raise RuntimeError(f'draft_sim failed ({r.returncode})')
    return [[float(x) for x in l.split()[1:]] for l in r.stdout.strip().split('\n')]

QB, RB, WR, TE = 1, 2, 4, 8
def plan(no=(), take=()):
    """A mask per round: no = [(position, through round)], take = [(round, positions)]."""
    m = [15] * 16
    for p, through in no:
        for r in range(through): m[r] &= ~p
    for r, p in take: m[r - 1] = p
    return m
PLANS = [   # (key, name, mask); the first is the baseline
    ('best', 'Best player in order', plan()),
    ('rb_rb', 'RB in rounds 1 and 2', plan(take=[(1, RB), (2, RB)])),
    ('hero_rb', 'Hero RB: one in round 1, no more until round 6', plan(no=[(RB, 5)], take=[(1, RB)])),
    ('zero_rb', 'Zero RB: none until round 6', plan(no=[(RB, 5)])),
    ('wr3', 'WR in rounds 1, 2 and 3', plan(take=[(1, WR), (2, WR), (3, WR)])),
    ('qb3', 'QB in round 3', plan(no=[(QB, 2)], take=[(3, QB)])),
    ('qb6', 'QB in round 6', plan(no=[(QB, 5)], take=[(6, QB)])),
    ('qb10', 'QB in round 10', plan(no=[(QB, 9)], take=[(10, QB)])),
    ('te3', 'TE in round 3', plan(no=[(TE, 2)], take=[(3, TE)])),
    ('te6', 'TE in round 6', plan(no=[(TE, 5)], take=[(6, TE)])),
    ('te10', 'TE in round 10', plan(no=[(TE, 9)], take=[(10, TE)])),
    ('late_both', 'No QB or TE until round 10', plan(no=[(QB, 9), (TE, 9)])),
]

def season_inputs(rows, totals, season, half, earlier):
    """What both backtests need for one season: its players in ADP order, waiver levels, the points-per-game curve and the
    seasons the curves may use: only the earlier ones, or all the others."""
    others = [r for r in rows if (r['season'] < season if earlier else r['season'] != season)]
    for r in others:
        p = [v[half] for w, v in r['wk'].items() if w <= WEEKS]; r['_ppg'] = sum(p) / len(p) if len(p) >= 4 else None
    return (sorted((r for r in rows if r['season'] == season and r['adp'] < 400), key=lambda r: r['adp']), waiver_levels(totals, season, half), line(others, '_ppg'), others)

def orders_for(rows, totals, season, league, call_of):
    """What one season's simulated drafts go by: (its players, the orders, waiver levels, the points per game lineups expect
    at each price). The orders: ADP, the old value order without a nudge, ADP moved by the calls (capped at a round).
    Nothing here has seen the season or a later one; fit_model.peek_check proves that at every refit."""
    half = league['half']; te, levels, game, others = season_inputs(rows, totals, season, half, True); T = league['teams']
    price = line(others, 'spot_half' if half else 'spot_ppr')
    for r in others: r['_z'] = sum(v[half] for w, v in r['wk'].items() if w <= WEEKS) / WEEKS
    zero = line(others, '_z')
    for r in te: r['_v'] = max(0.0, zero[r['pos']][1] + zero[r['pos']][0] * math.log(r['adp']))
    return te, [[-r['adp'] for r in te], value_order(te, league), [-moved_adp(price, r, call_of(r), T) for r in te]], levels, game

def run_orders(rows, totals, season, league, call_of, **k):
    """One season's drafts by each of orders_for's orders, played with what the players really scored."""
    te, orders, levels, game = orders_for(rows, totals, season, league, call_of)
    return play(season_file(te, orders, levels, game, league['half']), league, **k)

def run_random(rows, totals, season, league, calls, draws=80):
    """Points a week against straight ADP when the moves go to other players: one number per {row id: call} in calls."""
    half = league['half']; te, levels, game, others = season_inputs(rows, totals, season, half, True); price = line(others, 'spot_half' if half else 'spot_ppr')
    orders = [[-r['adp'] for r in te]] + [[-moved_adp(price, r, c.get(id(r), 0.0), league['teams']) for r in te] for c in calls]
    res = play(season_file(te, orders, levels, game, half), league, draws=draws)
    return [v[0] - res[0][0] for v in res[1:]]

def run_plans(rows, totals, season, league, call_of, **k):
    """One season's drafts by the calls' order under each plan. The curves (and the calls given) come from all the other
    seasons, later ones too, to have 15 seasons to compare plans on: a guide to plans, not a forecast test. From earlier
    seasons only (2016-2026) the answer was the same (report)."""
    half = league['half']; te, levels, game, others = season_inputs(rows, totals, season, half, False)
    price = line(others, 'spot_half' if half else 'spot_ppr'); o = [-moved_adp(price, r, call_of(r), league['teams']) for r in te]
    return play(season_file(te, [o] * len(PLANS), levels, game, half, [m for _, _, m in PLANS]), league, **k)
