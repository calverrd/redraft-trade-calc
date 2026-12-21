"""ROS lab, run 4: expert consensus and injury status on top of run 3's model.

Usage: python3 scripts/backtests/ros_lab/run4.py PREDS_CSV DATA_DIR DP_DIR OUT_DIR [HOLDOUT_ROWS_CSV]
  PREDS_CSV: run 1's preds.csv.gz.  DATA_DIR: games.csv, injuries_<season>.csv, roster_weekly_<season>.csv (nflverse).
  DP_DIR: DynastyProcess files/ (db_fpecr.parquet: FantasyPros consensus snapshots; db_playerids.csv).
  HOLDOUT_ROWS_CSV: holdout_2026.py's rows, graded through Week 14 (a season no choice here was made on).

Run 3's projection is split in two and each part is fit by least squares on earlier seasons only (2021-2025 graded,
seasons before each one used to fit; consensus snapshots start in 2020):
    availability (share of remaining team games played) from run 3's availability, log consensus rank, injury status
    points per game played from run 3's per-game line and log consensus rank
The player's whole stat line is then scaled by new / old PPR points per game, so any league's scoring still applies.
Two information sets, because the site is built daily and the consensus file changes on Fridays:
    late:  the first consensus after the cutoff week, and the coming week's injury report / roster status (Fri-Mon)
    early: the last consensus before the cutoff week ended, and that week's report / status (Tue-Thu)
A third set, none, has status but no consensus: the fallback when the consensus file can't be had.
"""
import json
import os
import sys
import tempfile
import warnings

import numpy as np
import pandas as pd
from scipy.stats import spearmanr

warnings.filterwarnings("ignore")
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "proj"))
import ros_blend as RB  # noqa: E402  (the features and the arithmetic the daily build uses)

PREDS, DATA, DP, OUT = sys.argv[1:5]
HOLD = sys.argv[5] if len(sys.argv) > 5 else None
POOL = {"QB": 30, "RB": 60, "WR": 72, "TE": 30}
FORMATS = ["PPR", "HALF", "TEP6"]
SETS = ["late", "early", "none"]

# run 3's final projections (its own code, up to the evaluation)
argv, sys.argv = sys.argv, ["run3", PREDS, tempfile.mkdtemp()]
exec(open(os.path.join(HERE, "run3.py")).read().split("ev = pd.concat(")[0])
sys.argv = argv
base = b
OUT = argv[4]


def score_frame(d, fin):
    for f in FORMATS:
        d[f"final_{f}"] = score(fin, d.position.values, f) * d.avail_f
    return d


# ---- consensus, injury reports, roster status
ids = pd.read_csv(f"{DP}/db_playerids.csv", dtype=str)[["fantasypros_id", "gsis_id"]].dropna()
ids = ids[(ids.fantasypros_id != "NA") & (ids.gsis_id != "NA")].drop_duplicates("fantasypros_id").set_index("fantasypros_id").gsis_id
g = pd.read_csv(f"{DATA}/games.csv")
g = g[g.game_type == "REG"]
week_end = pd.to_datetime(g.gameday).groupby([g.season, g.week]).max()
e = pd.read_parquet(f"{DP}/db_fpecr.parquet", columns=["fp_page", "scrape_date", "id", "ecr"])
e = e[e.fp_page.isin(RB.PAGES)].assign(day=lambda x: pd.to_datetime(x.scrape_date), pid=lambda x: x.id.astype(str).map(ids)).dropna(subset=["pid"])
days = np.sort(e.day.unique())
have = [y for y in range(2020, 2027) if os.path.exists(f"{DATA}/injuries_{y}.csv")]
inj = pd.concat([pd.read_csv(f"{DATA}/injuries_{y}.csv", low_memory=False) for y in have])
inj = inj[inj.game_type == "REG"].drop_duplicates(["season", "week", "gsis_id"]).set_index(["season", "week", "gsis_id"]).report_status
ros = pd.concat([pd.read_csv(f"{DATA}/roster_weekly_{y}.csv", usecols=["season", "week", "gsis_id", "status", "game_type"], low_memory=False) for y in have])
ros = ros[ros.game_type == "REG"].drop_duplicates(["season", "week", "gsis_id"]).set_index(["season", "week", "gsis_id"]).status


def attach(d, mode, left=None):
    out = []
    for (s, k), x in d[d.season >= 2020].groupby(["season", "k"]):
        s, k = int(s), int(k)
        x = x.copy()
        end = week_end[(s, k)]
        c = [t for t in days if (t > end if mode != "early" else t <= end)]
        day = (c[0] if mode != "early" else c[-1]) if c else None
        x["ecr"] = np.nan
        if mode != "none":
            if day is None or abs((pd.Timestamp(day) - end).days) > 8:   # no snapshot near this cutoff
                continue
            snap = e[e.day == day].sort_values("ecr").drop_duplicates("pid").set_index("pid").ecr
            x["ecr"] = x.pid.map(snap)
        w = k if mode == "early" else k + 1
        st = [ros.get((s, w, p)) for p in x.pid]
        rp = [inj.get((s, w, p)) for p in x.pid]
        x["tag"] = ["IR" if a == "RES" else r if isinstance(r, str) else "" for a, r in zip(st, rp)]
        x["left"] = x.ros_team_games if left is None else left(x)
        out.append(x)
    return pd.concat(out)


def fit(tr, mode):
    M = {}
    for p in POOL:
        t = tr[tr.position == p]
        A, G = RB.features(t.avail_f, t.final_PPR / t.avail_f, t.ecr, t.tag, t.left, mode != "none")
        played = (t.ros_games > 0).values
        M[p] = {"avail": lstsq(A, t.y_avail.values, np.ones(len(t))).round(5).tolist(),
                "pg": lstsq(G[played], (t.ros_PPR / t.ros_games.replace(0, np.nan)).values[played], t.ros_games.values[played].astype(float)).round(5).tolist()}
    return M


def apply(M, d, mode):
    d = d.copy()
    for p in POOL:
        m = (d.position == p).values
        z = d[m]
        av, sc = RB.apply(M[p], z.avail_f, z.final_PPR / z.avail_f, z.ecr, z.tag, z.left, mode != "none")
        for f in FORMATS:
            d.loc[m, f"new_{f}"] = z[f"final_{f}"] / z.avail_f * sc * av
        d.loc[m, "av_new"] = av
    return d


pool = lambda d: pd.concat([x.sort_values("std_pts_PPR", ascending=False).head(POOL[p]) for (s, k, p), x in d.groupby(["season", "k", "position"])])
mae = lambda x, c, f: (x[c] - x[f"y_{f}"]).abs().mean()
rho = lambda x, c, f: np.mean([spearmanr(q[c], q[f"y_{f}"])[0] for _, q in x.groupby(["season", "k"])])
lines = ["# ROS lab, run 4: expert consensus and injury status", "",
         "Points per remaining team game; walk-forward 2021-2025 (each season fit only on earlier ones), same pool as runs 1-3.",
         "Error = average miss (lower is better); rank = Spearman correlation inside each season and cutoff (higher is better).", ""]
coef, ranges = {}, {}
frames = {m: attach(base, m) for m in SETS}
for m in SETS:
    d = pd.concat([apply(fit(frames[m][frames[m].season < S], m), frames[m][frames[m].season == S], m) for S in range(2021, 2026)])
    ev = pool(d)
    lines += [f"## {m}", "", "| Format | Position | Error season average / run 3 / run 4 | Rank season average / run 3 / run 4 | Seasons better on error |", "|---|---|---|---|---|"]
    for f in FORMATS:
        for p in POOL:
            x = ev[ev.position == p]
            better = sum(mae(q, f"new_{f}", f) < mae(q, f"final_{f}", f) for _, q in x.groupby("season"))
            lines.append(f"| {f} | {p} | " + " / ".join(f"{mae(x, c + f, f):.2f}" for c in ("b1_", "final_", "new_")) + " | "
                         + " / ".join(f"{rho(x, c + f, f):.3f}" for c in ("b1_", "final_", "new_")) + f" | {better} of 5 |")
    lines.append("")
    if m == "late":
        ev["ratio"] = ev.y_PPR / ev.new_PPR.clip(lower=0.5)
        for (p, k), q in ev.groupby(["position", "k"]):
            ranges.setdefault(p, {})[str(int(k))] = [round(float(v), 3) for v in np.percentile(q.ratio, [10, 90])]
        # calibration: each season's rows against the other seasons' percentiles
        for (s, p, k), q in ev.groupby(["season", "position", "k"]):
            o = ev[(ev.season != s) & (ev.position == p) & (ev.k == k)].ratio
            ev.loc[q.index, "in"] = (q.ratio.between(*np.percentile(o, [10, 90]))).astype(float)
        cal = {p: float(ev[ev.position == p]["in"].mean()) for p in POOL}
    coef[m] = fit(frames[m], m)
lines += ["## Ranges (late set): share inside the 10-90 range, each season against the others (target 80%)", "",
          ", ".join(f"{p} {v:.1%}" for p, v in cal.items()), ""]

if HOLD:
    r = pd.read_csv(HOLD, low_memory=False)
    r["season"] = 2026
    c3 = json.load(open(os.path.join(HERE, "..", "..", "proj", "ros_coefficients.json")))
    fin = pd.DataFrame(index=r.index, columns=STATS, dtype=float)
    r["avail_f"] = 0.0
    for p in POOL:
        m = r.position == p
        a = c3["avail_stack"][p]
        r.loc[m, "avail_f"] = np.clip(r.p_avail[m] * a[0] + r.avail_to[m] * a[1] + a[2], .02, 1)
        for s in STATS:
            c = c3["stat_stack"][p][s]
            fin.loc[m, s] = np.clip(r.loc[m, f"c_{s}"] * c[0] + r.loc[m, f"std_{s}"] * c[1] + c[2], 0, None)
    r = score_frame(r, fin)
    for f in FORMATS:
        r[f"y_{f}"] = r[f"ros_{f}"] / r.ros_team_games
    # games left in the real season (through Week 17), not only the ones graded
    sched = pd.concat([g[["season", "week", c]].rename(columns={c: "team"}) for c in ("home_team", "away_team")])
    n17 = lambda x: [int(((sched.season == 2026) & (sched.team == t) & (sched.week > k) & (sched.week <= 17)).sum()) for t, k in zip(x.team, x.k)]
    lines += ["## 2026, graded through Week 14 (cutoffs 4-12; fit on 2020-2025)", "",
              "| Set | Position | Error season average / run 3 / run 4 | Rank season average / run 3 / run 4 |", "|---|---|---|---|"]
    for m in SETS:
        ev = pool(apply(coef[m], attach(r, m, n17), m))
        for p in list(POOL) + ["All"]:
            x = ev if p == "All" else ev[ev.position == p]
            rk = "" if p == "All" else " / ".join(f"{rho(x, c, 'PPR'):.3f}" for c in ("b1_PPR", "final_PPR", "new_PPR"))
            lines.append(f"| {m} | {p} | " + " / ".join(f"{mae(x, c, 'PPR'):.2f}" for c in ("b1_PPR", "final_PPR", "new_PPR")) + f" | {rk} |")
    lines.append("")
os.makedirs(OUT, exist_ok=True)
json.dump({"consensus": coef, "ranges": ranges}, open(f"{OUT}/run4_coefficients.json", "w"), indent=1)
open(f"{OUT}/RESULTS_run4.md", "w").write("\n".join(lines))
print("\n".join(lines))
