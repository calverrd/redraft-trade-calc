"""Offline tests: ros_blend.py, build_ros.py's mid-week clock and consensus loading, build_sleeper_week.py."""
import json
import os
import subprocess
import sys
import tempfile

import numpy as np
import pandas as pd

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
sys.path.insert(0, os.path.join(ROOT, "scripts/proj"))
import build_ros as B  # noqa: E402
import build_sleeper_week as S  # noqa: E402
import ros_blend as RB  # noqa: E402

n = bad = 0


def ok(c, what):
    global n, bad
    n += 1
    if not c:
        bad += 1
        print("FAILED:", what)


# ---- the arithmetic and the shipped weights
C = json.load(open(os.path.join(ROOT, "scripts/proj/ros_coefficients.json")))["consensus"]
ok(set(C) == {"late", "early", "none"} and all(set(C[m]) == {"QB", "RB", "WR", "TE"} for m in C), "weights for each information set and position")
for m in C:
    for p, w in C[m].items():
        A, G = RB.features([.9, .5], [15, 8], [3, np.nan], ["", "IR"], [5, 5], m != "none")
        ok(len(w["avail"]) == A.shape[1] + 1 and len(w["pg"]) == G.shape[1] + 1, f"{m} {p}: a weight for every feature")
        one = lambda **k: RB.apply(w, [k.get("a", .8)], [k.get("g", 15)], [k.get("e", 10)], [k.get("t", "")], [k.get("l", 5)], m != "none")
        # (a QB's IR and Out weights are about equal, so only the order against a healthy player is checked)
        ok(max(one(t="IR")[0][0], one(t="Out")[0][0]) < one()[0][0] - (.03 if m == "early" else .1), f"{m} {p}: a player on IR or Out plays less than a healthy one")
        ok(one(a=.9)[0][0] >= one(a=.5)[0][0] and one(g=18)[1][0] * 18 >= one(g=9)[1][0] * 9, f"{m} {p}: a better model projection never lowers the result")
        if m != "none":
            tot = [one(e=e)[0][0] * one(e=e)[1][0] for e in (2, 8, 20, 40)]
            ok(tot == sorted(tot, reverse=True), f"{m} {p}: a better consensus rank gives more points")
ok(RB.flags("Questionable") == (0, 0, 1) and RB.flags("PUP") == (1, 0, 0) and RB.flags("Doubtful") == (0, 1, 0) and RB.flags(None) == (0, 0, 0), "injury tags")

# ---- the same data gives the same model, past scikit-learn's 10,000-row switch to a random holdout
from sklearn.ensemble import HistGradientBoostingRegressor  # noqa: E402
rng = np.random.default_rng(0)
Xr = rng.normal(size=(10500, 4))
yr = Xr[:, 0] + rng.normal(size=10500)
two = [HistGradientBoostingRegressor(max_iter=20, **B.L.HGB).fit(Xr, yr).predict(Xr[:200]) for _ in range(2)]
ok(np.array_equal(*two), "two fits on over 10,000 rows are identical")
lab = open(os.path.join(ROOT, "scripts/backtests/ros_lab/ros_lab.py")).read()
ok(lab.count("HistGradientBoostingRegressor(") == lab.count("**HGB)") == 2, "every boosting model in the lab uses those settings")

# ---- mid-week: Thursday's teams have played Week 15, the others haven't (or are on a bye)
reg = pd.DataFrame([(14, "2026-12-13", "KC", "NE", 20), (14, "2026-12-13", "SF", "LAC", 20), (15, "2026-12-17", "SF", "LAC", 24),
                    (15, "2026-12-21", "KC", "NE", np.nan), (13, "2026-12-06", "DAL", "NYG", 10), (16, "2026-12-27", "DAL", "NYG", np.nan)],
                   columns=["week", "gameday", "home_team", "away_team", "home_score"])
c = B.team_clock(reg, 15)
ok(c["SF"] == {"games": 2, "last": 15, "day": "2026-12-17", "k": 15}, "a team that has played this week is through it")
ok(c["KC"]["games"] == 1 and c["KC"]["last"] == 14 and c["KC"]["k"] == 14, "a team still to play this week is not a game behind")
ok(c["DAL"]["k"] == 15 and c["DAL"]["last"] == 13, "a team on a bye is through the week")

ok([str(B.tags_fresh_from(x).date()) for x in ("2026-12-17", "2026-12-20", "2026-12-21", "2026-12-23")] == ["2026-12-24"] * 3 + ["2026-12-31"],
   "injury tags turn over on the Thursday after the week's games, for every team")
r0 = B.ROOT
B.ROOT = tempfile.mkdtemp()
os.makedirs(f"{B.ROOT}/data")
json.dump({"teams": {"KC": [["1", "A", "WR", 1, "Questionable", "g"], ["2", "B", "WR", 2, "", "g"]]}}, open(f"{B.ROOT}/data/depth-chart.json", "w"))
json.dump({"inj": {"3": ["Out", "", ""]}, "out": {"3": "IR", "4": "IR"}}, open(f"{B.ROOT}/data/depth.json", "w"))
ok(B.load_tags() == {"1": "Questionable", "3": "Out", "4": "IR"}, "injury tags from the depth chart, inj, then out")
B.ROOT = r0

# ---- consensus: used when fresh and complete, else status only
d = tempfile.mkdtemp()
rows = [{"fp_page": pg, "id": i * 10 + j, "ecr": i, "scrape_date": "2026-12-18"} for j, pg in enumerate(RB.PAGES) for i in range(1, 61)]
pd.DataFrame(rows).to_csv(f"{d}/ecr.csv", index=False)
pd.DataFrame({"fantasypros_id": [r["id"] for r in rows], "sleeper_id": [f"s{r['id']}" for r in rows]}).to_csv(f"{d}/ids.csv", index=False)
os.environ.update(ROS_ECR_CSV=f"{d}/ecr.csv", ROS_IDS_CSV=f"{d}/ids.csv")
r, day = B.load_consensus("2026-12-21")
ok(len(r) == 240 and r[("QB", "s10")] == 1 and str(day.date()) == "2026-12-18", "consensus ranks by position and Sleeper id")
ok(B.load_consensus("2026-12-31") == ({}, None), "ranks over 10 days old are not used")
pd.DataFrame(rows[:190]).to_csv(f"{d}/ecr.csv", index=False)
ok(B.load_consensus("2026-12-21") == ({}, None), "a short page is not used")
os.environ["ROS_ECR_CSV"] = f"{d}/none.csv"
ok(B.load_consensus("2026-12-21") == ({}, None), "no file: no crash")

# ---- Sleeper's weekly stat lines
mk = lambda i, w, pos="WR", season="2026": {"player_id": str(i), "week": w, "season": season, "player": {"position": pos},
                                            "stats": {"rec": 4.111, "rec_yd": 50, "pts_ppr": 9.1, "adp_dd_ppr": 3, "gp": 1, "bonus_rec_te": .5}}
t = S.week_table([mk(i, 16) for i in range(250)] + [mk(900, 16, "K"), mk(901, 15), mk(902, 16, season="2025")], 2026, 16)
ok(t["cols"] == ["bonus_rec_te", "rec", "rec_yd"] and len(t["p"]) == 250 and t["p"]["7"] == [.5, 4.11, 50], "stat columns only, this week, this season, QB-TE")
ok(S.week_table([mk(i, 16) for i in range(150)], 2026, 16) is None, "a short week is left out")
json.dump({"season": 2026, "asofWeek": 15}, open(f"{d}/ros.json", "w"))
json.dump([mk(i, 16) for i in range(250)], open(f"{d}/proj-16.json", "w"))
run = lambda: subprocess.run([sys.executable, os.path.join(ROOT, "scripts/proj/build_sleeper_week.py"), f"{d}/ros.json", f"{d}/out.json"],
                             env={**os.environ, "SLEEPER_PROJ_DIR": d}, capture_output=True, text=True).returncode
ok(run() == 0 and list(json.load(open(f"{d}/out.json"))["weeks"]) == ["16"], "writes the weeks that loaded")
os.remove(f"{d}/proj-16.json")
before = open(f"{d}/out.json").read()
json.dump([mk(i, 17) for i in range(250)], open(f"{d}/proj-17.json", "w"))
ok(run() == 0 and list(json.load(open(f"{d}/out.json"))["weeks"]) == ["16", "17"], "one week fails: the last build's numbers for it are kept")
json.dump({**json.load(open(f"{d}/out.json")), "season": 2025}, open(f"{d}/out.json", "w"))
ok(run() == 0 and list(json.load(open(f"{d}/out.json"))["weeks"]) == ["17"], "never another season's")
os.remove(f"{d}/proj-17.json")
before = open(f"{d}/out.json").read()
ok(run() == 1 and open(f"{d}/out.json").read() == before, "nothing loaded: the old file stays, and the step fails")
print(f"{n - bad} passed, {bad} failed")
sys.exit(bool(bad))
