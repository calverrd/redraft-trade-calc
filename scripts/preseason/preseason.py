"""Pre-Season board: shared code for fitting the model (fit_model.py, offline) and building a season's board
(build_preseason.py, daily).

Method (docs/reports/preseason-model.md): Sleeper's preseason ADP is the price. What a pick gave you is a *roster
spot*: his points in the games he played, and a waiver-level player's points in the weeks he missed, per week over
Weeks 1-15. The result vs price is that minus what his position at his ADP gave the same season. The call is a ridge
model of the result vs price on eleven signals known before the draft, with weights that can differ by position and by
draft range. It was picked and checked on 2012-2025, each season called by a model that hadn't seen it, then run once
on 2026.
"""
import math, re
from collections import defaultdict
from datetime import date, timedelta
import numpy as np

POS = ('QB', 'RB', 'WR', 'TE')
WEEKS = 15            # results window: Weeks 1-15 (the regular season most leagues play before their playoffs)
MAXADP = 200          # the model is fit and applied to players drafted inside the top 200
CURVE_MAXADP = 250    # price curves are fit on players drafted inside the top 250

# A waiver-level player: the points per game of the players just past the ones a 12-team league starts (QB, TE) or
# rosters (RB, WR), ranked by points per game with 8+ games, averaged over the three seasons before. The bands are
# judgement; with a waiver level 2 or 4 points lower the draft simulations came out the same (report).
WAIVER_BAND = dict(QB=(13, 20), RB=(37, 50), WR=(49, 65), TE=(13, 20))
WAIVER_SEASONS = 3

# The signals, all known before the draft. Kept from about 65 tested (report); dropping any one of them
# costs little, and all 65 together, with no picking at all, also came out right in 14 of 14 seasons.
SIGNALS = ('expert', 'targets', 'hands', 'moved', 'finish', 'prime', 'td_rate', 'missed', 'rushing', 'chains', 'receiving')

# Draft ranges: rounds 1-5, 6-10 and 11 on of a 12-team draft (picks 60 and 120), blending into each other over 15
# picks either side so a call doesn't jump when an ADP crosses a line. A signal's weight can differ by range: first
# downs per route help early and mislead late, expert ranks matter late and not early.
RANGE_EDGES = (60.0, 120.0)
RANGE_BLEND = 15.0
# Ridge strength, how far a position's weights may depart from the shared ones, and how far a range's may. Chosen on
# 2012-2025 with each season left out; the score hardly moves for a quarter to twice the ridge (0.187-0.192) or for
# a range departure of 1 to 2.
RIDGE = 1000.0
POS_DEPART = 0.7
RANGE_DEPART = 1.5
Z_CAP = 3.0           # a signal counts for at most 3 standard deviations (judgement: no single odd number runs a call)
CALIBRATE = 1.2       # the ridge shrinks calls: on seasons left out, results were about 1.2 points per point called

norm = lambda n: re.sub(r'[^a-z]', '', re.sub(r'\b(jr|sr|ii|iii|iv|v)\b\.?', '', (n or '').lower()))

# one code per franchise: Sleeper's LAR, older spellings and moved teams -> the stats files' current codes
TEAM = {'LAR': 'LA', 'JAC': 'JAX', 'ARZ': 'ARI', 'BLT': 'BAL', 'CLV': 'CLE', 'HST': 'HOU', 'SL': 'LA', 'STL': 'LA', 'SD': 'LAC', 'OAK': 'LV'}
def position_of(p):
    """A Sleeper player's position in a fantasy draft. Sleeper lists a two-way man by his defensive spot (Travis Hunter: DB, and DB or WR for fantasy), so the board and the fit had dropped him.
    Fullbacks stay out, as before: Sleeper counts 107 of them as running backs for fantasy, and the ones with a price go after pick 240 (Fable, Dec 31)."""
    return p.get('position') if p.get('position') in (*POS, 'FB') else next((x for x in p.get('fantasy_positions') or [] if x in POS), p.get('position'))

team_code = lambda t: TEAM.get(t, t) if t else t

def ppr(r, c, rec=1.0):
    g = lambda k: r[c[k]] or 0
    return (g('py') * .04 + g('ptd') * 4 - g('int') * 2 + g('p2') * 2 + g('ry') * .1 + g('rtd') * 6 + g('r2') * 2
            + g('rec') * rec + g('cy') * .1 + g('ctd') * 6 + g('c2') * 2 - g('fl') * 2 + g('sttd') * 6)

def season_totals(d, maxw=18):
    """Season sums per player from a stats file ({cols, players: {gsis: {n, pos, rows}}}), plus games played (g), the
    average weekly target share (tsh_avg), PPR per game over his last six games (l6), his last team, his points in each
    game he played (wk: {week: (PPR, half PPR)}), and how many games a team has played so far (games: the last week
    less the bye, so 16 before 2021, 17 since, and fewer while a season is still going)."""
    c = {k: i for i, k in enumerate(d['cols'])}
    games = max((r[c['w']] for p in d['players'].values() for r in p['rows'] if r[c['w']] <= maxw), default=1) - 1
    out = {}
    for gid, p in d['players'].items():
        rows = [r for r in p['rows'] if r[c['w']] <= maxw]
        if not rows: continue
        s = defaultdict(float); s['games'] = games
        for r in rows:
            for k in c:
                if k in ('w', 'tm', 'opp'): continue
                v = r[c[k]]
                if isinstance(v, (int, float)): s[k] += v
            s['fp'] += ppr(r, c)
        played = [r for r in rows if any((r[c[k]] or 0) > 0 for k in ('snp', 'tgt', 'car', 'att')) or ppr(r, c) != 0]
        s['g'] = len(played); s['n'] = p['n']; s['pos'] = p['pos']; s['team_last'] = team_code(rows[-1][c['tm']])
        s['tsh_avg'] = sum((r[c['tsh']] or 0) for r in played) / len(played) if played else 0.0
        s['l6'] = sum(ppr(r, c) for r in played[-6:]) / len(played[-6:]) if played else 0.0
        s['wk'] = {r[c['w']]: (ppr(r, c), ppr(r, c, 0.5)) for r in played}
        out[gid] = s
    return out

def waiver_levels(totals_by_season, season, half=False):
    """Points per game of a waiver-level player at each position, from the WAIVER_SEASONS seasons before `season`."""
    out = {}
    for pos, (a, b) in WAIVER_BAND.items():
        v = []
        for y in range(season - WAIVER_SEASONS, season):
            pg = sorted((sum(x[half] for x in s['wk'].values()) / s['g'] for s in totals_by_season[y].values() if s['pos'] == pos and s['g'] >= 8), reverse=True)
            v.append(sum(pg[a - 1:b]) / len(pg[a - 1:b]))
        out[pos] = sum(v) / len(v)
    return out

def add_places(rows, maxadp=300):
    """expert_place / adp_place: his place at his position by FantasyPros' expert rank and by ADP, among the players who
    have both (r['ecr'] = the experts' average rank). Both None without an expert rank."""
    for r in rows: r['expert_place'] = r['adp_place'] = None
    for pos in POS:
        both = [r for r in rows if r['pos'] == pos and r.get('ecr') and r['adp'] <= maxadp]
        for i, r in enumerate(sorted(both, key=lambda r: r['ecr'])): r['expert_place'] = i + 1
        for i, r in enumerate(sorted(both, key=lambda r: r['adp'])): r['adp_place'] = i + 1
    return rows

def signals(r):
    """The eleven signals of one player (row: pos, team, yexp = seasons in the league before this one, prev = last
    season's totals, the two places, routes_unpublished). None = unknown: no push either way."""
    p = r.get('prev') or {}; g = p.get('g', 0); qb, rb = r['pos'] == 'QB', r['pos'] == 'RB'
    return {
        # experts vs price: log of his place by ADP over his place by expert rank (> 0: the experts have him higher)
        'expert': math.log(r['adp_place'] / r['expert_place']) if r.get('expert_place') else None,
        'targets': p['tsh_avg'] if g >= 4 and not qb else None,                         # share of his team's targets
        'hands': p['rec'] / p['tgt'] if not qb and p.get('tgt', 0) >= 40 else None,     # catch rate
        'moved': float(p['team_last'] != r['team']) if g >= 1 and r.get('team') else None,   # new team (a free agent: unknown)
        'finish': p['l6'] - p['fp'] / g if g >= 8 else None,                            # last six games vs his season
        'prime': float(3 <= r['yexp'] + 1 <= 5) if r['pos'] == 'WR' and r.get('yexp') is not None else None,   # a WR's years 3-5
        'td_rate': p['ptd'] / p['att'] if qb and p.get('att', 0) >= 200 else None,      # touchdowns per pass
        'missed': float(max(0, p['games'] - g)) if g >= 1 else None,                    # games missed
        'rushing': (p['ry'] * .1 + p['rtd'] * 6) / g if qb and g >= 1 else None,        # a QB's rushing points per game
        'chains': p['cfd'] / p['rt'] if not qb and p.get('rt', 0) >= 50 and not r.get('routes_unpublished') else None,  # first downs per route
        'receiving': (p['rec'] + .1 * p['cy'] + 6 * p['ctd']) / g if rb and g >= 4 else None,   # an RB's receiving points per game
    }

def ranges(adp):
    """How much of each draft range a pick is in: (rounds 1-5, 6-10, 11+), blending over RANGE_BLEND picks; sums to 1."""
    up = lambda c: min(1.0, max(0.0, (adp - (c - RANGE_BLEND)) / (2 * RANGE_BLEND)))
    a, b = up(RANGE_EDGES[0]), up(RANGE_EDGES[1])
    return (1 - a, a - b, b)

# ---------- results (fitting only) ----------
def results(rows, levels, half=False):
    """Adds each row's roster-spot points per week (spot) and its result vs price (vs_price): spot minus the same season's
    price curve at his position (quadratic in log ADP). rows: one season; levels: waiver_levels()."""
    k = 'half' if half else 'ppr'; i = int(half)
    for r in rows:
        pts = [v[i] for w, v in r['wk'].items() if w <= WEEKS]
        r['spot_' + k] = (sum(pts) + (WEEKS - len(pts)) * levels[r['pos']]) / WEEKS
    for pos in POS:
        t = [r for r in rows if r['pos'] == pos and r['adp'] <= CURVE_MAXADP]
        if len(t) < 3: continue
        cf = np.polyfit([math.log(r['adp']) for r in t], [r['spot_' + k] for r in t], 2)
        for r in t: r['vs_price_' + k] = r['spot_' + k] - float(np.polyval(cf, math.log(r['adp'])))
    return rows

def price_curves(rows):
    """Expected roster-spot points per week (PPR) by ADP 1..300 at each position: a straight line in log(ADP), pooled over
    the seasons given. It always falls, so a call always moves a player the way it points."""
    out = {}
    for pos in POS:
        t = [r for r in rows if r['pos'] == pos and r['adp'] <= CURVE_MAXADP]
        b, a = np.polyfit([math.log(r['adp']) for r in t], [r['spot_ppr'] for r in t], 1)
        out[pos] = [round(float(a + b * math.log(x)), 3) for x in range(1, 301)]
    return out

# ---------- the model ----------
def fit(rows):
    """The call model, fit on rows with results: {scale, trend, w}. Per position and signal: the signal's trend with price
    (a straight line in log ADP, taken out, so a signal means "for his price") and its spread; the weights, in PPR
    points a week per standard deviation, one per draft range. The target is the average of the PPR and half-PPR
    results vs price, each in units of its position's spread, so one model serves both."""
    rows = [r for r in rows if r['adp'] <= MAXADP]
    k = len(SIGNALS); X = np.full((len(rows), k), np.nan)
    for i, r in enumerate(rows):
        for j, v in enumerate(signals(r).values()):
            if v is not None: X[i, j] = v
    P = np.array([POS.index(r['pos']) for r in rows]); L = np.log([r['adp'] for r in rows]); B = np.array([ranges(r['adp']) for r in rows])
    size = {p: float(np.std([r['vs_price_ppr'] for r in rows if r['pos'] == p])) for p in POS}
    half = {p: float(np.std([r['vs_price_half'] for r in rows if r['pos'] == p])) for p in POS}
    y = np.array([(r['vs_price_ppr'] / size[r['pos']] + r['vs_price_half'] / half[r['pos']]) / 2 for r in rows])
    Z = np.zeros_like(X); trend = {p: {} for p in POS}
    for pi, p in enumerate(POS):
        for j, s in enumerate(SIGNALS):
            m = (P == pi) & ~np.isnan(X[:, j])
            if m.sum() < 30: continue                      # too few players at the position to learn from (judgement)
            b, a = np.polyfit(L[m], X[m, j], 1); e = X[m, j] - (a + b * L[m]); sd = float(e.std())
            if sd < 1e-6: continue
            trend[p][s] = [float(a), float(b), sd]; Z[m, j] = np.clip(e / sd, -Z_CAP, Z_CAP)
    D = np.hstack([Z] + [Z * (P == i)[:, None] * POS_DEPART for i in range(4)] + [Z * B[:, [b]] * RANGE_DEPART for b in range(3)])
    w = np.linalg.solve(D.T @ D + RIDGE * np.eye(D.shape[1]), D.T @ y)
    W = {p: {s: [round(float((w[j] + POS_DEPART * w[k * (1 + pi) + j] + RANGE_DEPART * w[k * (5 + b) + j]) * size[p] * CALIBRATE), 4) for b in range(3)]
             for j, s in enumerate(SIGNALS) if s in trend[p]} for pi, p in enumerate(POS)}
    return dict(trend={p: {s: [round(x, 6) for x in v] for s, v in t.items()} for p, t in trend.items()}, w=W)

def predict(r, model):
    """The call: PPR points a week above (+) or below (-) his price, and {signal: (its part of the call, how far the
    signal is from normal at his position and price, in standard deviations)}."""
    t, w = model['trend'][r['pos']], model['w'][r['pos']]
    L, B, S, parts = math.log(max(r['adp'], 1.0)), ranges(r['adp']), signals(r), {}
    for s, (a, b, sd) in t.items():
        if S[s] is None: continue
        z = max(-Z_CAP, min(Z_CAP, (S[s] - (a + b * L)) / sd))
        parts[s] = (z * sum(x * y for x, y in zip(B, w[s])), z)
    return sum(v for v, _ in parts.values()), parts

ODDS = ('beat', 'beat2', 'flop', 'start')     # beat: his price by any amount; beat2: by FLOP or more, the same line as a flop, the other way (what the pages show as "beats")
FLOP = 2.0            # a flop ("bust" on the pages): 2+ points a week short of his price (judgement; about one pick in four). Beating it by as much is about one in four too
def odds_features(pos, adp, call):
    la = math.log(max(adp, 1.0) / 60)
    return [la, call] + [float(pos == p) for p in POS] + [la * (pos == p) for p in POS]

def odds(pos, adp, call, coef):
    """The chances (0-1) that he beats his price, beats it by FLOP+ points a week, flops (FLOP+ points a week short), and gives you a weekly starter's
    points (top 12 QB, 24 RB, 30 WR, 12 TE), from the logistic fits in fit_model.py."""
    x = odds_features(pos, adp, call)
    return {k: 1 / (1 + math.exp(-sum(a * b for a, b in zip(coef[k], x)))) for k in ODDS if k in coef}

# ---------- words ----------
REASON_MIN = 0.10     # points a week: a signal must move the call at least this much to be listed (judgement)

def reason(s, v, high):
    """What one signal says about the player: v its value, high = above normal for his position and price (a first-round
    receiver's 24% of the targets is a small share for his price)."""
    n = int(v)
    return {
        'expert': 'experts rank him above his ADP' if high else 'experts rank him below his ADP',
        'targets': 'big target share for his ADP' if high else 'small target share for his ADP',
        'hands': 'high catch rate for his ADP' if high else 'low catch rate for his ADP',
        'moved': 'new team' if v else 'same team',
        'finish': 'finished last season hot' if v > 0.5 else 'cooled off late last season' if v < -0.5 else 'finished last season steady',
        'prime': "receiver's prime years (3-5)" if v else "not in a receiver's prime years (3-5)",
        'td_rate': 'high touchdown rate last year (tends to drop)' if high else 'low touchdown rate last year (tends to rise)',
        'missed': f"missed {'' if high else 'only '}{n} game{'' if n == 1 else 's'} last year" if n else "didn't miss a game last year",
        'rushing': 'lots of rushing points for his ADP' if high else 'few rushing points for his ADP',
        'chains': 'many first downs per route for his ADP' if high else 'few first downs per route for his ADP',
        'receiving': 'lots of receiving work for his ADP' if high else 'little receiving work for his ADP',
    }[s]

def reasons(r, parts):
    """The signals that move the call by REASON_MIN or more, biggest first, each with the way it pushes."""
    S = signals(r)
    return [f"{reason(s, S[s], z > 0)} {'▲' if v > 0 else '▼'}" for s, (v, z) in sorted(parts.items(), key=lambda kv: -abs(kv[1][0])) if abs(v) >= REASON_MIN]

def board_entry(r, model, coef, look=False):
    """One player on a season's board file. Calls and odds keep six decimals: the page picks its lists from them, and with
    fewer a tie could put a different player on a list than the one graded (it did in 2026, at four)."""
    call, parts = predict(r, model) if r['adp'] <= MAXADP else (0.0, {})
    e = dict(id=r['id'], name=r['name'], pos=r['pos'], team=r['team'], adp=r['adp'], age=r.get('age'), call=round(call, 6),
             reasons=reasons(r, parts))
    if r.get('yexp') == 0: e['rookie'] = True
    if r.get('adp_sf'): e['adp_sf'] = r['adp_sf']
    if r['adp'] <= MAXADP: e.update({k: round(v, 6) for k, v in odds(r['pos'], r['adp'], call, coef).items()})
    if look:
        pts = [v[0] for w, v in r['wk'].items() if w <= WEEKS]
        e.update(ppg=round(sum(pts) / len(pts), 1) if pts else 0.0, gp=len(pts), vs_price=round(r.get('vs_price_ppr', 0.0), 1))
    return e

# ---------- FantasyPros' expert ranks ----------
FP_FROM = (6, 1)      # month, day: expert ranks are used from June on, when drafts start (the backtest used kickoff ranks)
FP_MAX_AGE = 21       # days: older ranks than this are left out (three missed weekly snapshots; judgement). Set against
                      # today's prices, old ranks would turn every ADP move since into "the experts disagree"

def expert_ranks(target, snaps, today):
    """{sleeper id: expert rank} from the newest FantasyPros snapshot of the target year's draft season, else {}: also {}
    when that snapshot is more than FP_MAX_AGE days old. snaps: [{date, p: {sleeper id: [ecr, sd]}}], oldest first;
    dates and today are 'YYYY-MM-DD'."""
    recent = (date.fromisoformat(today) - timedelta(days=FP_MAX_AGE)).isoformat()
    cur = [s for s in snaps if s['date'] >= max(recent, '%d-%02d-%02d' % ((target,) + FP_FROM))]
    return {sid: v[0] for sid, v in cur[-1]['p'].items() if v[0]} if cur else {}
