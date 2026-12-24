"""Real head-to-head games of public leagues, Weeks 5-13 of 2026, at five moments of the week: each side's points so far and projected points still to come, from the starters it really set.
usage: python3 rows.py LEAGUES_DIR TAG   (LEAGUES_DIR: <hash>.json.gz a league, {league, matchups: {week: rows}}; RAW_DIR: games.csv, sleeper/{proj,stats}/2026-<week>.json.gz;
LAB_DIR/nocons.pkl: the weekly mix by player and week, from the dynasty repo's stack_lab; writes LAB_DIR/g2_TAG.pkl)"""
import functools, glob, gzip, json, os, sys
import numpy as np, pandas as pd
RAW, LAB = os.environ["RAW_DIR"], os.environ["LAB_DIR"]
PPR = {"pass_yd": .04, "pass_td": 4, "pass_int": -2, "pass_2pt": 2, "rush_yd": .1, "rush_td": 6, "rush_2pt": 2, "rec": 1, "rec_yd": .1, "rec_td": 6, "rec_2pt": 2, "fum_lost": -2}
QB6 = {"pass_yd": .04, "pass_td": 6, "pass_int": -4, "rush_yd": .1, "rush_td": 6, "fum_lost": -2}
dot = lambda st, sc: sum(v * sc[k] for k, v in st.items() if k in sc)
rd = lambda k, w: json.load(gzip.open(f"{RAW}/sleeper/{k}/2026-{w}.json.gz", "rt"))
Z = pd.read_pickle(LAB + "/nocons.pkl"); Z = Z[Z.season == 2026]; MIX = {(int(w), str(i)): float(max(m, 0) - s) for w, i, m, s in zip(Z.week, Z.sid, Z["E+ model, ranks missing"], Z.sl)}
g = pd.read_csv(RAW + "/games.csv", low_memory=False); g = g[(g.season == 2026) & (g.game_type == "REG")]
def slot(d, t):
    h = int(str(t)[:2]); return 5 if d in ("Monday", "Tuesday") else 1 if d != "Sunday" else 2 if h < 15 else 3 if h < 19 else 4
AB = {"LA": "LAR"}; WHEN = {(int(r.week), AB.get(t, t)): slot(r.weekday, r.gametime) for r in g.itertuples() for t in (r.home_team, r.away_team)}
TEAM = {}
for w in range(5, 14):
    for k in ("stats", "proj"):
        for r in rd(k, w):
            if r.get("team"): TEAM.setdefault((w, r["player_id"]), AB.get(r["team"], r["team"]))


@functools.lru_cache(None)
def lines(w):
    out = {}
    for r in rd("proj", w):
        st = {k: v for k, v in r["stats"].items() if isinstance(v, (int, float)) and v and not k.startswith(("adp", "pts_", "gms", "pos_adp", "rank")) and k != "gp"}
        if r["stats"].get("pts_ppr") or r["pos"] in ("K", "DEF"): out[r["player_id"]] = (r["pos"], st, r["stats"].get("pts_std") or 0)
    return out


def number(w, sc):
    """The site's number for each player in a league's scoring; kickers and defenses: Sleeper's."""
    six, out = (sc.get("pass_td") or 4) >= 5, {}
    for i, (p, st, std) in lines(w).items():
        if p in ("K", "DEF"): out[i] = std; continue
        s, pp, m = max(0., dot(st, sc)), dot(st, PPR), MIX.get((w, i))
        out[i] = max(0., s + (max(.8, min(1.6, dot(st, QB6) / pp)) if p == "QB" and six else 1.) * m) if pp >= 1 and m is not None else s
    return out


rows = []
for n, f in enumerate(sorted(glob.glob(sys.argv[1] + "/*.gz"))):
    L = json.load(gzip.open(f, "rt")); sc = {k: float(v) for k, v in L["league"]["scoring_settings"].items() if v}
    for w in range(5, 14):
        num, by = number(w, sc), {}
        for m in L["matchups"].get(str(w)) or []:
            if m.get("matchup_id") is not None and m.get("starters"): by.setdefault(m["matchup_id"], []).append(m)
        for q in by.values():
            if len(q) != 2 or not all((m.get("points") or 0) > 20 for m in q): continue
            row = {"lg": n, "w": w, "win": (q[0]["points"] > q[1]["points"]) + .5 * (q[0]["points"] == q[1]["points"])}
            for s, m in zip("ab", q):
                P, A = np.zeros(6), np.zeros(6)
                for p in m["starters"]:
                    z = WHEN.get((w, TEAM.get((w, p), p))) if p not in ("0", None) else None
                    if z is not None: P[z] += num.get(p, 0); A[z] += (m.get("players_points") or {}).get(p) or 0
                for t in range(5): row[f"s{s}{t}"] = A[:t + 1].sum(); row[f"r{s}{t}"] = P[t + 1:].sum()
            rows.append(row)
D = pd.DataFrame(rows); D.to_pickle(f"{LAB}/g2_{sys.argv[2]}.pkl"); print(sys.argv[2], len(D), "games", D.lg.nunique(), "leagues")
