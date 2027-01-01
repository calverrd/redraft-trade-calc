#!/usr/bin/env python3
"""What leagues paid (J126, PLAN.md, "What follows"): the winning bids by position and week, as shares of the league's starting budget, for the Waivers tab. Counts, no model and no forecast.
  python3 prices.py CLAIMS.json NAMES.json [--write]        --write: assets/js/engines/bidPrices.js
A price is what the winner paid. Only players somebody won; a man claimed whom nobody got has no price. Weeks 1 to 16 (2026 to 15). Kickers and defenses aren't in it, as on the page."""
import json, os, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, "../../../assets/js/engines/bidPrices.js"); KINDS = ["QB", "QB2", "RB", "WR", "TE"]; Q = (.5, .75, .9)
claims, names = json.load(open(sys.argv[1])), json.load(open(sys.argv[2]))["p"]
won = {(k, w): [] for k in KINDS for w in range(1, 17)}; by = {}
for g in claims:
    two = g["pos"].count("SUPER_FLEX") > 0 or g["pos"].count("QB") > 1; best = {}
    for w, p, bid, ok, other, *_ in g["claims"]:
        pos = names.get(p, ["", ""])[1]
        if ok and pos in KINDS and 1 <= w <= 16: best[(w, p)] = max(best.get((w, p), 0), min(1.0, bid / g["budget"]))
    for (w, p), x in best.items():
        k = "QB2" if names[p][1] == "QB" and two else names[p][1]; won[(k, w)].append(x); by.setdefault((k, g["season"]), []).append(x)
assert all(len(v) >= 100 for v in won.values()), {k: len(v) for k, v in won.items() if len(v) < 100}        # a week with fewer has no price to show
T = {k: [[round(1000 * float(np.quantile(won[(k, w)], q))) / 10 for q in Q] for w in range(1, 17)] for k in KINDS}; N = sum(map(len, won.values())); leagues = len({g["no"] for g in claims})
assert all(a <= b <= c for k in KINDS for a, b, c in T[k])
for k in KINDS: print(k, sum(len(won[(k, w)]) for w in range(1, 17)), "won;", f"$0: {100 * np.mean([x == 0 for w in range(1, 17) for x in won[(k, w)]]):.0f}%;", "by week", " ".join(f"{w}:{a:g}/{b:g}/{c:g}" for w, (a, b, c) in enumerate(T[k], 1)))
print("by season, middle / 1 in 4 / 1 in 10 (all weeks):"); [print(" ", k, {S: "/".join(f"{100 * np.quantile(by[(k, S)], q):.0f}" for q in Q) for S in sorted({s for kk, s in by if kk == k})}) for k in KINDS]
print(N, "players won,", len(claims), "league-seasons of", leagues, "leagues")
if "--write" in sys.argv[3:]:
    open(OUT, "w").write(f"""// What leagues paid for a player somebody won, by position and week (1 to 16), as a percent of the league's starting budget: the middle winning bid, the one 1 in 4 went above, the one 1 in 10 went above.
// {N:,} players won in {leagues} public redraft and keeper leagues with a bid budget (8 to 14 teams), 2023 to 2026. Written by scripts/backtests/faab_bids/prices.py; don't edit. Counts, not a forecast: J126 tried to price
// a player by what he adds, and that did no better than a plain table by week and position. QB2: leagues that can start two quarterbacks.
export const BID_PRICES = {json.dumps(T)};
export const BID_COUNT = {{ players: {N}, leagues: {leagues}, seasons: '2023 to 2026' }};
"""); print("written", os.path.relpath(OUT))
