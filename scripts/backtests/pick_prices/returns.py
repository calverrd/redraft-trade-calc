#!/usr/bin/env python3
"""J119, PLAN.md. python3 returns.py ROWS.pkl STATS_DIR OUT.json: what each draft spot returned, summers 2012-2026 (points a week above the waiver level, floored at 0)"""
import json, os, pickle, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'preseason'))
from preseason import season_totals, waiver_levels
SPOTS = 148   # as many as the shortest ADP file has (2014)
rows, stats, out = pickle.load(open(sys.argv[1], 'rb'))[0], sys.argv[2], sys.argv[3]
T = {y: season_totals(json.load(open(f'{stats}/{y}.json'))) for y in range(2009, 2026)}; R = {}
for y in range(2012, 2027):
    L = waiver_levels(T, y); m = sorted((r for r in rows if r['season'] == y and not r['out']), key=lambda r: r['adp'])[:SPOTS]
    assert len(m) == SPOTS, (y, len(m)); R[y] = [round(max(0., r['spot_ppr'] - L[r['pos']]), 4) for r in m]
    print(y, {p: round(v, 1) for p, v in L.items()}, len(m), 'spots')
json.dump(R, open(out, 'w')); assert len(R) == 15
