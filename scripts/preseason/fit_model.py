"""Fit the Pre-Season model (offline; rerun once a season, after the season ends).

  python3 scripts/preseason/fit_model.py --stats-dir <dir with 2018..2025.json> [--adp-cache <dir>]

Reads every season's stats (the dynasty site's data/stats format; this repo's data/stats/2026.json for 2026), fetches
Sleeper's preseason PPR ADP for 2020-2026 (frozen at kickoff by Sleeper; checked against late-August ranks), and
writes:
  data/preseason_model.json   models (one per board season, each fit only on earlier seasons), ADP curves, history
  data/preseason/2026.json    the 2026 look-back board (fit on 2020-2025, results through Week 15)
It also re-runs the leave-one-season-out check and prints it, so a change to the code shows up as a change in skill.
"""
import argparse, json, math, os, sys, urllib.request
from collections import defaultdict
from datetime import datetime, timezone
import numpy as np
sys.path.insert(0, os.path.dirname(__file__))
from preseason import (team_code, POS, WEEKS, MAXADP, GROUPS, RIDGE_ALPHA, norm, season_totals, board_rows, residuals, fit, predict,
                       adp_curves, board_entry)

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SLEEPER = 'https://api.sleeper.com/projections/nfl/{y}?season_type=regular&position%5B%5D=QB&position%5B%5D=RB&position%5B%5D=WR&position%5B%5D=TE&order_by=adp_ppr'

def get_json(url, cache=None):
    if cache and os.path.exists(cache): return json.load(open(cache))
    with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'redraft-trade-calc'}), timeout=60) as r:
        d = json.load(r)
    if cache: json.dump(d, open(cache, 'w'))
    return d

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--stats-dir', required=True)
    ap.add_argument('--adp-cache', default='/tmp/preseason-adp')
    a = ap.parse_args()
    os.makedirs(a.adp_cache, exist_ok=True)
    stats = {}
    for y in range(1999, 2026):
        p = os.path.join(a.stats_dir, f'{y}.json')
        if os.path.exists(p): stats[y] = json.load(open(p))
    stats[2026] = json.load(open(os.path.join(ROOT, 'data/stats/2026.json')))
    sp = get_json('https://api.sleeper.app/v1/players/nfl', os.path.join(a.adp_cache, 'players.json'))
    pj = json.load(open(os.path.join(ROOT, 'data/players.json'))); gi = pj['fields'].index('gsis')
    gsis_of = {k: v['gsis_id'].strip() for k, v in sp.items() if v.get('gsis_id')}
    for k, fl in pj['p'].items():
        if isinstance(fl, list) and fl[gi]: gsis_of[k] = fl[gi]
    byname, first_year = {}, {}
    for y in sorted(stats):
        for g, p in stats[y]['players'].items():
            byname.setdefault((norm(p['n']), p['pos']), g); first_year.setdefault(g, y)
    def age_on(sid, y):
        b = sp.get(sid, {}).get('birth_date')
        if not b: return None
        yy, mm, dd = map(int, b.split('-')); return y - yy - ((12, 31) < (mm, dd))

    seasons = {}
    for y in range(2020, 2027):
        d = get_json(SLEEPER.format(y=y), os.path.join(a.adp_cache, f'adp{y}.json'))
        adp = {x['player_id']: x['stats']['adp_ppr'] for x in d if (x.get('stats') or {}).get('adp_ppr') and x['stats']['adp_ppr'] < 400}
        players = {}
        for sid in adp:
            i = sp.get(sid, {}); pos = i.get('position')
            if pos not in POS: continue
            name = i.get('full_name') or f"{i.get('first_name', '')} {i.get('last_name', '')}".strip()
            players[sid] = dict(name=name, pos=pos, gsis=gsis_of.get(sid) or byname.get((norm(name), pos)))
        prev = season_totals(stats[y - 1]); full = season_totals(stats[y]); res = season_totals(stats[y], WEEKS)
        team_of = lambda sid, full=full, players=players: (full.get(players.get(sid, {}).get('gsis')) or {}).get('team_early') or team_code(sp.get(sid, {}).get('team'))
        def years_of(sid, y=y, players=players):
            fy = first_year.get(players.get(sid, {}).get('gsis')); return (y - fy) if (fy and fy < y) else 0
        rows = residuals(board_rows(y, adp, players, prev, team_of, years_of, lambda sid, y=y: age_on(sid, y), results=res,
                                    roster_team=lambda g, full=full: (full.get(g) or {}).get('team_early')))
        for r in rows: r['season'] = y
        seasons[y] = rows
        print(y, 'drafted', len(rows), 'top200', sum(r['adp'] <= 200 for r in rows))

    # self-check: leave one season out over 2020-2025 (the backtest's number for these groups was about +0.12)
    preds = []
    for s in range(2020, 2026):
        m = fit([r for y in range(2020, 2026) if y != s for r in seasons[y]])
        preds += [(r['resid'], predict(r, m)[0]) for r in seasons[s] if r['adp'] <= MAXADP]
    loso = float(np.corrcoef([p for _, p in preds], [y for y, _ in preds])[0, 1])
    print('leave-one-season-out correlation 2020-2025:', round(loso, 3))

    models = {'2026': fit([r for y in range(2020, 2026) for r in seasons[y]]),
              '2027': fit([r for y in range(2020, 2027) for r in seasons[y]])}
    curves = {'2026': adp_curves([seasons[y] for y in range(2020, 2026)]),
              '2027': adp_curves([seasons[y] for y in range(2020, 2027)])}
    history = [[y, r['pos'], r['adp'], round(r['ppw'], 2)] for y in range(2020, 2027) for r in seasons[y] if r['adp'] <= 250]
    built = datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    out = dict(built=built, groups=list(GROUPS), ridge_alpha=RIDGE_ALPHA, weeks=WEEKS, max_adp=MAXADP, loso_2020_2025=round(loso, 3),
               fit_seasons={'2026': [2020, 2025], '2027': [2020, 2026]}, models=models, curves=curves,
               history_cols=['season', 'pos', 'adp', 'ppw'], history=history)
    json.dump(out, open(os.path.join(ROOT, 'data/preseason_model.json'), 'w'), separators=(',', ':'))
    os.makedirs(os.path.join(ROOT, 'data/preseason'), exist_ok=True)
    board = dict(season=2026, built=built, kind='lookback', weeks=WEEKS, adp_source='Sleeper PPR ADP, frozen at kickoff',
                 players=[board_entry(r, models['2026'], results=True) for r in sorted(seasons[2026], key=lambda r: r['adp'])])
    json.dump(board, open(os.path.join(ROOT, 'data/preseason/2026.json'), 'w'), separators=(',', ':'))
    print('wrote data/preseason_model.json and data/preseason/2026.json;', len(board['players']), 'players')

if __name__ == '__main__':
    main()
