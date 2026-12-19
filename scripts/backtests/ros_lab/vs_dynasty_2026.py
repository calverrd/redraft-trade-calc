"""New ROS model vs the dynasty site's weekly model, 2026 Weeks 13-15, same players.

Usage: python3 scripts/backtests/ros_lab/vs_dynasty_2026.py HOLDOUT_ROWS_K12 PROJLOG_DIR STATS_DIR DP_IDS_CSV OUT_MD

- New model: one projection per player made after Week 12 (holdout_2026.py at cutoff 12; trained on 2016-2025),
  per game played, used unchanged for Weeks 13, 14 and 15.
- Dynasty model: its live projection for each week, frozen in the dynasty repo's data/projlog before that week's games
  (the week's first snapshot), plus Sleeper's from the same snapshot and the dynasty site's shipped blend
  (Sleeper + w x (ours - Sleeper), w per position from the log). These are made fresh each week, with that week's
  injuries and betting lines, so the comparison is tilted toward them.
- Rows: players who played that week, projected by all of them (the dynasty model gives no number to players ruled out).
PPR points.
"""
import json
import sys

import numpy as np
import pandas as pd
from scipy.stats import spearmanr

ROWS, LOG, STATS, DP, OUT = sys.argv[1:6]
new = pd.read_csv(ROWS, low_memory=False)[["pid", "name", "position", "pg_final_PPR"]].dropna()
ids = pd.read_csv(DP, dtype=str)[["sleeper_id", "gsis_id"]].dropna()
ids = ids[(ids.sleeper_id != "NA") & (ids.gsis_id != "NA")].drop_duplicates("sleeper_id")
s = pd.read_csv(f"{STATS}/stats_2026.csv", low_memory=False)
s = s[s.season_type == "REG"]
act = (s.passing_yards * .04 + s.passing_tds * 4 - s.passing_interceptions * 2 + s.rushing_yards * .1 + s.rushing_tds * 6
       + s.receptions + s.receiving_yards * .1 + s.receiving_tds * 6
       - 2 * (s.rushing_fumbles_lost.fillna(0) + s.receiving_fumbles_lost.fillna(0) + s.sack_fumbles_lost.fillna(0))
       + 2 * (s.passing_2pt_conversions.fillna(0) + s.rushing_2pt_conversions.fillna(0) + s.receiving_2pt_conversions.fillna(0))
       + 6 * s.special_teams_tds.fillna(0))
act = pd.DataFrame({"pid": s.player_id, "week": s.week, "act": act})
rows = []
for w in (13, 14, 15):
    d = json.load(open(f"{LOG}/2026-w{w}.json"))
    snap = sorted(d["snaps"], key=lambda x: x["run"])[0]
    blend_w = dict(d["blend"])
    for sid, v in snap["p"].items():
        ours, sl, pos = v[0], v[2], v[6]
        if ours is None or sl is None or pos not in blend_w:
            continue
        rows.append({"sleeper_id": sid, "week": w, "dyn": ours, "sleeper": sl, "dyn_blend": sl + blend_w[pos] * (ours - sl)})
dyn = pd.DataFrame(rows).merge(ids, on="sleeper_id").rename(columns={"gsis_id": "pid"})
df = dyn.merge(act, on=["pid", "week"]).merge(new, on="pid")
df = df[(df.dyn > 0) & (df.sleeper > 0)]
cols = [("New ROS model (made after Week 12)", "pg_final_PPR"), ("Dynasty weekly model", "dyn"), ("Sleeper", "sleeper"),
        ("Dynasty site's blend (shipped)", "dyn_blend")]
lines = ["# New ROS model vs the dynasty weekly model, 2026 Weeks 13-15 (PPR, same players)", "",
         f"{len(df)} player-weeks. Average miss (lower is better) / Spearman within week and position (higher is better).", "",
         "| Position | n | " + " | ".join(c[0] for c in cols) + " |", "|---|---|" + "---|" * len(cols)]
out = {}
for pos in ["QB", "RB", "WR", "TE", "All"]:
    d = df if pos == "All" else df[df.position == pos]
    cells = []
    for name, c in cols:
        mae = (d[c] - d.act).abs().mean()
        rho = np.mean([spearmanr(g[c], g.act).correlation for _, g in d.groupby(["week", "position"]) if len(g) > 5])
        cells.append(f"{mae:.2f} / {rho:.3f}")
        out.setdefault(pos, {})[name] = [float(mae), float(rho)]
    lines.append(f"| {pos} | {len(d)} | " + " | ".join(cells) + " |")
lines += ["", "Three weeks of one season: a first read, not a verdict (no intervals at this size)."]
open(OUT, "w").write("\n".join(lines) + "\n")
print("\n".join(lines))
