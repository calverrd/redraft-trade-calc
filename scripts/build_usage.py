#!/usr/bin/env python3
"""Per-player usage for Buy & Sell and Waivers, from the current season's stats file (scripts/build_stats.py).

Usage: python3 scripts/build_usage.py data/stats/<season>.json data/usage.json

For every QB / RB / WR / TE with a Sleeper id, over the season and over his last 4 games:
  - the Role Forecast's five inputs, averaged over the games (dynasty-trade-calc's usagePred1: a game with no value
    counts as 0): snap %, rush share (his carries / his team's carries that game, among the players in the file),
    target share, air-yard share, and full-PPR points per game on dynasty-trade-calc's STATS_STD_SC;
  - for the forecast's third version (Dec 22): snap %, rush share and target share over his last 2 games and his last game ("l2", "l1", in MOVE's
    order), and "rf" from the stats file: [PPR points a game last season or null, NFL season, draft pick] (build_stats.py role_priors);
  - box-score totals, so the page can score them with each league's own rules;
  - expected points (ffopportunity xFP, full PPR) and its components, over the games that have them, and his actual
    vs expected touchdowns (rush + receiving; QBs add passing), both over the games that have expected points.
Writes nothing and exits 1 if the result looks wrong (fewer than MIN_PLAYERS players).
"""
import json
import sys
from datetime import datetime, timezone

SRC, OUT = sys.argv[1], sys.argv[2]
MIN_PLAYERS = 300   # a regular-season week has about 450 offensive players with a Sleeper id; well under that = a bad file
BOX = ["cmp", "att", "py", "ptd", "int", "p2", "pfd", "car", "ry", "rtd", "r2", "rfd", "tgt", "rec", "cy", "ctd", "c2", "cfd", "fum", "fl", "sttd"]
SHARES = ["snpp", "rsh", "tsh", "aysh", "ppr"]
EXP = ["xfp", "rec_x", "ptd_x", "int_x", "td_x"]
MOVE = ["snpp", "rsh", "tsh"]


def ppr_std(r):
    # dynasty-trade-calc STATS_STD_SC (full PPR, 4-pt pass TD, -2 INT / fumble lost; no special-teams TDs)
    return (0.04 * r["py"] + 4 * r["ptd"] - 2 * r["int"] + 2 * r["p2"] + 0.1 * r["ry"] + 6 * r["rtd"] + 2 * r["r2"]
            + r["rec"] + 0.1 * r["cy"] + 6 * r["ctd"] + 2 * r["c2"] - 2 * r["fl"])


def main():
    d = json.load(open(SRC, encoding="utf-8"))
    C = d["cols"]
    rows = []
    for gid, p in d["players"].items():
        for raw in p["rows"]:
            r = dict(zip(C, raw))
            r.update(gid=gid, sl=p.get("sl"), pos=p["pos"], n=p.get("n", ""), rf=p.get("rf"))
            rows.append(r)
    nz = lambda v: 0 if v is None else v
    team_car = {}
    for r in rows:
        team_car[(r["tm"], r["w"])] = team_car.get((r["tm"], r["w"]), 0) + nz(r["car"])
    for r in rows:
        for k in BOX:
            r[k] = nz(r.get(k))
        tc = team_car.get((r["tm"], r["w"]), 0)
        r["rsh"] = r["car"] / tc if tc else 0
        r["ppr"] = ppr_std(r)

    by = {}
    for r in rows:
        if r["sl"] and r["pos"] in ("QB", "RB", "WR", "TE"):
            by.setdefault(r["sl"], []).append(r)

    def agg(rs):
        g = len(rs)
        out = {"g": g, "box": [round(sum(r[k] for r in rs), 1) for k in BOX]}
        out["m"] = [round(sum(nz(r.get(k)) for r in rs) / g, 4) if g else 0 for k in SHARES]
        ex = [r for r in rs if r.get("xfp") is not None]
        out["xg"] = len(ex)
        out["x"] = [round(sum(nz(r.get(k)) for r in ex), 3) for k in EXP]
        # actual TDs over the same games as expected TDs (ffopportunity can trail the box scores by a day)
        out["td"] = sum(r["rtd"] + r["ctd"] + (r["ptd"] if r["pos"] == "QB" else 0) for r in ex)
        return out

    players = {}
    for sl, rs in by.items():
        rs.sort(key=lambda r: r["w"])
        players[sl] = {"pos": rs[-1]["pos"], "tm": rs[-1]["tm"], "lastW": rs[-1]["w"], "s": agg(rs), "l4": agg(rs[-4:])}
        if isinstance(rs[-1]["rf"], list):   # RB / WR / TE; without it the page keeps the forecast's second version
            new = lambda n: [round(sum(nz(r.get(k)) for r in rs[-n:]) / len(rs[-n:]), 4) for k in MOVE]
            players[sl].update(l2=new(2), l1=new(1), rf=rs[-1]["rf"])
    if len(players) < MIN_PLAYERS:
        print(f"::error::usage.json: only {len(players)} players; not written")
        sys.exit(1)
    out = {"updated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "season": d["season"], "throughWeek": d.get("weeks", 0),
           "source": "nflverse weekly stats + snap counts, ffopportunity expected points (via scripts/build_stats.py)",
           "box": BOX, "m": SHARES, "x": EXP, "players": players}
    with open(OUT + ".tmp", "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"), allow_nan=False)
    import os
    os.replace(OUT + ".tmp", OUT)
    print(f"usage.json: {len(players)} players through week {out['throughWeek']}")


if __name__ == "__main__":
    main()
