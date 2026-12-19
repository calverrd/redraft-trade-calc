"""Pre-Season board: shared code for fitting the model (fit_model.py, offline) and building a season's board
(build_preseason.py, daily).

Method (docs/reports/preseason.md): Sleeper's preseason PPR ADP is the price. A player's "result" is his PPR points per
week in Weeks 1-15 (a missed week counts 0). His residual is the result minus what his position at his ADP scored
that season. The nudge is a per-position ridge model of that residual on five groups of features that held up in a
leave-one-season-out backtest over 2020-2025 (teammate competition, rookie, last season's scoring vs. price,
per-route / per-carry efficiency, team change). Everything else tested (guides' rules, QB rushing, RB receiving share,
TD luck, volume, age, injury history, other markets' ADP, boosted trees) did not hold up and is left out.
"""
import json, math, re
from collections import defaultdict
import numpy as np

POS = ('QB', 'RB', 'WR', 'TE')
WEEKS = 15            # results window: Weeks 1-15 (the regular season most leagues play before their playoffs)
MAXADP = 200          # the model is fit and applied to players drafted inside the top 200
RIDGE_ALPHA = 50.0    # ridge strength: chosen by leave-one-season-out over 2020-2025 (10 / 50 / 200 / 800 tried; 10-50 best)
GROUPS = ('competition', 'rookie', 'price_gap', 'efficiency', 'team_change')   # chosen by forward selection, LOSO 2020-2025
# The Avoids model (Dec 19): the five plus two FantasyPros consensus signals. Backtest (docs/reports/preseason.md, round 3):
# LOSO 0.118 -> 0.169, nested selection about 0.06 -> 0.096 (both picked in all six folds), lowest-12 lists rounds 1-5
# -0.72 a week vs. ADP (2026 -1.57), rounds 6-10 -0.96 (-2.96); but its top lists are weaker targets, so the rankings,
# Targets and Dart throws stay on the five.
AVOID_GROUPS = GROUPS + ('summer_move', 'expert_split')

norm = lambda n: re.sub(r'[^a-z]', '', re.sub(r'\b(jr|sr|ii|iii|iv|v)\b\.?', '', (n or '').lower()))

SLEEPER_TEAM = {'LAR': 'LA'}   # Sleeper's team codes -> the stats files' (the only one that differs)
team_code = lambda t: SLEEPER_TEAM.get(t, t) if t else t

def ppr(r, c):
    g = lambda k: r[c[k]] or 0
    return (g('py') * .04 + g('ptd') * 4 - g('int') * 2 + g('p2') * 2 + g('ry') * .1 + g('rtd') * 6 + g('r2') * 2
            + g('rec') + g('cy') * .1 + g('ctd') * 6 + g('c2') * 2 - g('fl') * 2 + g('sttd') * 6)

def season_totals(d, maxw=18):
    """Season sums per player from a stats file ({cols, players: {gsis: {n, pos, rows}}})."""
    c = {k: i for i, k in enumerate(d['cols'])}
    out = {}
    for gid, p in d['players'].items():
        rows = [r for r in p['rows'] if r[c['w']] <= maxw]
        if not rows: continue
        s = defaultdict(float)
        for r in rows:
            for k in c:
                if k in ('w', 'tm', 'opp'): continue
                v = r[c[k]]
                if isinstance(v, (int, float)): s[k] += v
            s['fp'] += ppr(r, c)
        s['g'] = sum(1 for r in rows if (r[c['snp']] or 0) > 0 or ppr(r, c) != 0)
        s['n'] = p['n']; s['pos'] = p['pos']
        s['team_last'] = rows[-1][c['tm']]
        s['team_early'] = next((r[c['tm']] for r in rows if r[c['w']] <= 3), rows[0][c['tm']])
        out[gid] = s
    return out

def profile(p):
    """The prior-season numbers the features and flags use."""
    g = p['g']
    return dict(pg=g, pfpg=p['fp'] / g, pfpoe=(p['fp'] - p['xfp']) / g,
                ptprr=p['tgt'] / p['rt'] if p['rt'] >= 50 else None, pyprr=p['cy'] / p['rt'] if p['rt'] >= 50 else None,
                p1drr=p['cfd'] / p['rt'] if p['rt'] >= 50 else None, prush_ypc=p['ry'] / p['car'] if p['car'] >= 30 else None,
                pcar=p['car'] / g, prushfpg=(p['ry'] * .1 + p['rtd'] * 6) / g, pteam=p['team_last'])

def board_rows(target, adp, players, prev, team_of, years_of, age_of, results=None, roster_team=None):
    """Rows for one target season.
    adp: {sleeper_id: PPR ADP}; players: {sleeper_id: {name, pos, gsis}}; prev: prior-season totals by gsis;
    team_of(sid) -> team at kickoff; years_of(sid) -> seasons in the league before this one; age_of(sid);
    results: target-season totals for Weeks 1-WEEKS by gsis (look-back only);
    roster_team(gsis) -> the team any player (drafted or not) is on at kickoff, for vacated targets / carries."""
    ttgt, tcar = defaultdict(float), defaultdict(float)
    for g, x in prev.items(): ttgt[x['team_last']] += x['tgt']; tcar[x['team_last']] += x['car']
    rows = []
    for sid, a in adp.items():
        info = players.get(sid) or {}; pos = info.get('pos')
        if pos not in POS: continue
        gid = info.get('gsis'); p = prev.get(gid) if gid else None
        team = team_of(sid); ye = years_of(sid)
        r = dict(id=sid, name=info.get('name') or sid, pos=pos, team=team, adp=round(a, 1), yexp=ye, age=age_of(sid), rookie=ye == 0)
        if p and p['g'] >= 1:
            r.update(profile(p)); r['moved'] = int(p['team_last'] != team)
        if results is not None:
            c = results.get(gid) if gid else None
            r['fp'] = round(c['fp'], 1) if c else 0.0; r['gp'] = int(c['g']) if c else 0
            r['ppw'] = r['fp'] / WEEKS
        rows.append(r)
    # vacated targets / carries on each team: last season's by players no longer on it
    kept_t, kept_c = defaultdict(float), defaultdict(float)
    for gid, p in prev.items():
        if roster_team and roster_team(gid) == p['team_last']: kept_t[p['team_last']] += p['tgt']; kept_c[p['team_last']] += p['car']
    byteam = defaultdict(list)
    for r in rows: byteam[r['team']].append(r)
    for r in rows:
        t = r['team']; mates = [m for m in byteam[t] if m['id'] != r['id']]
        r['vac_tgt'] = (ttgt[t] - kept_t[t]) / ttgt[t] if ttgt[t] else 0
        r['vac_car'] = (tcar[t] - kept_c[t]) / tcar[t] if tcar[t] else 0
        r['mates_ahead'] = sum(1 for m in mates if m['pos'] == r['pos'] and m['adp'] < r['adp'])
        r['mates_pc60'] = sum(1 for m in mates if m['pos'] in ('WR', 'TE') and m['adp'] <= 60)
        r['mates_best'] = min([m['adp'] for m in mates if m['pos'] == r['pos']] or [400])
    # the price in last-season points per game: what players at this ADP scored per game last season (8+ games)
    for pos in POS:
        pts = [(math.log(r['adp']), r['pfpg']) for r in rows if r['pos'] == pos and r['adp'] <= 250 and r.get('pg', 0) >= 8]
        cg = np.polyfit([x for x, _ in pts], [y for _, y in pts], 2) if len(pts) > 10 else None
        for r in rows:
            if r['pos'] == pos: r['price_pg'] = float(np.polyval(cg, math.log(r['adp']))) if cg is not None else None
    return rows

def f(r, k, default=0.0):
    v = r.get(k)
    return default if v is None else v

def features(r):
    """Every feature (names: group.feature); a model uses the groups it was fit on. None = unknown, read as the average."""
    has = r.get('pg', 0) >= 4
    return {
        'competition.mates_ahead': r['mates_ahead'], 'competition.mates_pc60': r['mates_pc60'],
        'competition.best_mate': math.log(r['mates_best']),
        'rookie.rookie': float(r['rookie']),
        'price_gap.fpg_vs_price': (f(r, 'pfpg') - f(r, 'price_pg')) if has else 0.0, 'price_gap.has_prior': float(has),
        # no sample = 0 (it carried signal in the backtest: 0.118 vs 0.106 filling the average). But when last season's
        # route counts aren't published yet (nflverse posts them after the season), the per-route ones are unknown: None,
        # which predict() reads as the average (no push).
        'efficiency.tprr': None if r.get('routes_unpublished') else f(r, 'ptprr'),
        'efficiency.yprr': None if r.get('routes_unpublished') else f(r, 'pyprr'),
        'efficiency.1drr': None if r.get('routes_unpublished') else f(r, 'p1drr'), 'efficiency.ypc': f(r, 'prush_ypc'),
        'team_change.moved': f(r, 'moved'), 'team_change.vac_tgt': f(r, 'vac_tgt'), 'team_change.vac_car': f(r, 'vac_car'),
        # FantasyPros PPR consensus (fp_signals): log rank in mid-July minus log rank now (> 0 = rose), and the experts'
        # spread for his rank, log(1 + sd) - log(rank). None when there's no snapshot to read (before the window opens).
        'summer_move.rank_change': r.get('fp_move'), 'expert_split.rel_sd': r.get('fp_split'),
    }

def residuals(rows):
    """Result vs price: points per week minus the same season's ADP curve (quadratic in log ADP, per position)."""
    for pos in POS:
        pts = [(math.log(r['adp']), r['ppw']) for r in rows if r['pos'] == pos and r['adp'] <= 250]
        cf = np.polyfit([x for x, _ in pts], [y for _, y in pts], 2)
        for r in rows:
            if r['pos'] == pos: r['exp_same'] = float(np.polyval(cf, math.log(r['adp']))); r['resid'] = r['ppw'] - r['exp_same']
    return rows

def fit(rows, groups=GROUPS):
    """Per-position ridge (intercept not penalised) on the given feature groups: {pos: {keys, mu, sd, w, b}}.
    An unknown (None) training value takes the column's average."""
    model = {}
    for pos in POS:
        rs = [r for r in rows if r['pos'] == pos and r['adp'] <= MAXADP]
        keys = sorted(k for k in features(rs[0]) if k.split('.')[0] in groups)
        X = np.array([[np.nan if features(r)[k] is None else features(r)[k] for k in keys] for r in rs], dtype=float)
        X = np.where(np.isnan(X), np.nanmean(X, axis=0), X); y = np.array([r['resid'] for r in rs])
        mu, sd = X.mean(0), X.std(0)
        sd = np.where(sd < 1e-6, 1.0, sd)   # a feature that never varies at this position (its weight comes out 0)
        Z = (X - mu) / sd; ym = y.mean()
        w = np.linalg.solve(Z.T @ Z + RIDGE_ALPHA * np.eye(len(keys)), Z.T @ (y - ym))
        model[pos] = dict(keys=keys, mu=mu.round(6).tolist(), sd=sd.round(6).tolist(), w=w.round(6).tolist(), b=round(float(ym), 6))
    return model

def predict(r, model):
    """Nudge in points per week, and each feature group's share of it."""
    m = model[r['pos']]; x = features(r)
    parts = defaultdict(float)
    for k, mu, sd, w in zip(m['keys'], m['mu'], m['sd'], m['w']):
        if x[k] is None: continue   # unknown = the average: no push
        parts[k.split('.')[0]] += w * (x[k] - mu) / sd
    return m['b'] + sum(parts.values()), dict(parts)

def adp_curves(rows_by_season):
    """Expected points per week by ADP 1..300 per position, pooled over the given seasons: a straight line in log(ADP),
    which always falls. (A curved fit peaks at ADP 2-3 for RBs and WRs, and the flat top let a tiny nudge slide a top
    pick many spots; the straight line fits almost as well: RB error 4.19 vs 4.08, WR 3.75 vs 3.69 points a week.)"""
    out = {}
    for pos in POS:
        pts = [(math.log(r['adp']), r['ppw']) for rows in rows_by_season for r in rows if r['pos'] == pos and r['adp'] <= 250]
        cf = np.polyfit([x for x, _ in pts], [y for _, y in pts], 1)
        grid, lo = [], float('inf')
        for a in range(1, 301):
            v = float(np.polyval(cf, math.log(a))); lo = min(lo, v); grid.append(round(max(0.0, lo), 3))
        out[pos] = grid
    return out

REASON_MIN = 0.15   # points per week: a group must move the nudge at least this much to be listed (judgement)

def trait(g, r, model):
    """What the player's numbers in one feature group say about him (the reason states this, plus which way it pushes)."""
    if g == 'competition':
        if r['mates_ahead'] >= 1: return 'teammate at his position drafted ahead'
        if r['pos'] in ('WR', 'TE') and r['mates_pc60'] >= 2: return 'crowded target room'
        return 'no teammate ahead at his position'
    if g == 'rookie': return 'rookie' if r['rookie'] else 'veteran'
    if g == 'price_gap':
        if r.get('pg', 0) < 4: return 'little or no last-season sample'
        return 'scored above his price last year' if f(r, 'pfpg') >= f(r, 'price_pg') else 'scored below his price last year'
    if g == 'efficiency':
        if r.get('routes_unpublished') and r.get('prush_ypc') is None: return 'no route data for last season yet'
        if all(r.get(k) is None for k in ('ptprr', 'pyprr', 'p1drr', 'prush_ypc')): return 'no efficiency sample last year'
        m = model[r['pos']]; x = features(r)
        z = [(x[k] - mu) / sd for k, mu, sd in zip(m['keys'], m['mu'], m['sd']) if k.startswith('efficiency.') and sd != 1.0 and x[k] is not None]
        return 'efficient last year' if (sum(z) / len(z) if z else 0) >= 0 else 'inefficient last year'
    if g == 'summer_move':
        if r.get('fp_move') is None: return 'no summer expert ranks yet'
        return 'rising in expert ranks' if r['fp_move'] > 0 else 'falling in expert ranks'
    if g == 'expert_split':
        if r.get('fp_split') is None: return 'no expert ranks yet'
        m = model[r['pos']]; i = m['keys'].index('expert_split.rel_sd')
        # the spread is read against his rank (a 2-spot spread is wide at rank 3, narrow at 80): say so
        return 'experts split, for his rank' if r['fp_split'] > m['mu'][i] else 'experts agree, for his rank'
    if g == 'team_change':
        if f(r, 'moved'): return 'new team'
        if r['pos'] in ('WR', 'TE', 'QB') and r.get('vac_tgt', 0) >= 0.30: return 'targets vacated on his team'
        if r['pos'] == 'RB' and r.get('vac_car', 0) >= 0.30: return 'carries vacated on his team'
        return 'same team, little vacated'
    return g

def reasons(r, parts, model):
    """Each group that moves the nudge by REASON_MIN or more: the player's trait and the push (up or down)."""
    return [f"{trait(g, r, model)} {'▲' if v > 0 else '▼'}" for g, v in sorted(parts.items(), key=lambda kv: -abs(kv[1])) if abs(v) >= REASON_MIN]

def flags(r):
    """Descriptive profile flags (from the guides' ideas). None showed a tested edge; they describe, they don't rank."""
    out = []
    if r['pos'] == 'QB' and f(r, 'prushfpg') >= 5: out.append('Rushing QB')
    if r.get('pg', 0) >= 6 and f(r, 'pfpoe') >= 2.0: out.append('TD-heavy last year')
    if r['pos'] in ('WR', 'TE') and r['mates_pc60'] >= 2: out.append('Crowded target room')
    if r['pos'] == 'RB' and (r.get('age') or 0) >= 28 and f(r, 'pcar') >= 15: out.append('Workhorse RB, 28+')
    if r.get('vac_tgt', 0) >= 0.30 and r['pos'] in ('WR', 'TE'): out.append('Targets vacated')
    if r['rookie']: out.append('Rookie')
    return out

FP_GROUPS = ('summer_move', 'expert_split')

def board_entry(r, model, results=False, avoid_model=None):
    nudge, parts = predict(r, model) if r['adp'] <= MAXADP else (0.0, {})
    e = dict(id=r['id'], name=r['name'], pos=r['pos'], team=r['team'], adp=r['adp'], age=r.get('age'),
             nudge=round(nudge, 3), reasons=reasons(r, parts, model), flags=flags(r))
    if avoid_model and r['adp'] <= MAXADP:
        an, ap = predict(r, avoid_model)
        # the Avoids model's own score, and the reasons from its two expert signals (its other groups echo the main nudge)
        e.update(avoid=round(an, 3), avoid_reasons=reasons(r, {g: v for g, v in ap.items() if g in FP_GROUPS}, avoid_model))
    if results:
        e.update(ppw=round(r['ppw'], 2), gp=r['gp'], resid=round(r.get('resid', 0.0), 2))
    return e

# ---------- FantasyPros signals (the Avoids model) ----------
FP_SPLIT_FROM = (6, 1)    # month, day: disagreement is used from June on (backtest: mid-June, mid-July and kickoff snapshots all held up)
FP_MOVE_BASE = ((7, 1), (7, 20))   # the mid-July snapshot the move is measured from (backtest: Jul 14-19 to kickoff)
FP_MOVE_FROM = (7, 15)    # and the move is used from mid-July on (Gemini, Dec 19: no spring pushes from a missing base)

def fp_signals(target, snaps):
    """snaps: [{date: 'YYYY-MM-DD' (FantasyPros' scrape), p: {sleeper id: [ecr, sd]}}], oldest first, PPR redraft ranks.
    Returns ({id: {'fp_split', 'fp_move'}}, status) for the target season's board: split from the newest snapshot dated
    June 1 of the target year or later; move from the newest mid-July snapshot to the newest one, once it's mid-July."""
    cur = [s for s in snaps if s['date'] >= '%d-%02d-%02d' % ((target,) + FP_SPLIT_FROM)]
    if not cur: return {}, 'off'
    now = cur[-1]; lo, hi = ['%d-%02d-%02d' % ((target,) + md) for md in FP_MOVE_BASE]
    base = [s for s in snaps if lo <= s['date'] <= hi]
    use_move = bool(base) and now['date'] >= '%d-%02d-%02d' % ((target,) + FP_MOVE_FROM) and base[-1]['date'] < now['date']
    out = {}
    for sid, (ecr, sd) in now['p'].items():
        d = {'fp_split': (math.log(1 + sd) - math.log(ecr)) if sd is not None and ecr else None, 'fp_move': None}
        if use_move and sid in base[-1]['p'] and ecr: d['fp_move'] = math.log(base[-1]['p'][sid][0]) - math.log(ecr)
        out[sid] = d
    return out, ('split+move' if use_move else 'split')
