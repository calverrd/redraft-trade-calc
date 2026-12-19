"""ROS lab, run 2: fixes found by diagnosing run 1, applied to run 1's saved predictions (no refit).

Usage: python3 scripts/backtests/ros_lab/run2.py PREDS_CSV STATS_DIR OUT_DIR
  PREDS_CSV: run 1's preds.csv.gz (ros_lab.py writes it). STATS_DIR: nflverse stats_<season>.csv (for the
  one-week-ahead check).

Steps, each reported on its own so its effect is visible:
  1. cap: each predicted stat <= 2 x the player's best rate so far (season-to-date, last 4, prior season) plus the
     position's average season-to-date rate at that cutoff. Uses only information available at the cutoff. Fixes the
     run-1 blowups (a TE who throws passes was projected for 1,000+ passing yards a game).
  2. ens: 50/50 average of the capped ridge model and the boosting model (the weekly model uses the same mix).
  3. stack: per position, the final per-game value = a*ens + b*season-to-date PPG + c, and the final availability =
     a*model + b*share of games played so far + c, fit by least squares on earlier test seasons' out-of-sample rows
     only (season S uses 2018..S-1; 2018 has none, so it keeps step 2). No target from season S is ever used for S.
Pass rule unchanged (docs/phase-2-ros-plan.md): beat season-to-date PPG on MAE and on Spearman at every position,
season-resampled 95% intervals excluding zero.
Also: a fair Sleeper comparison, one week ahead (Week k+1 only: Sleeper's projection for that week was made just
before it, as ours is at the cutoff), per game played.
"""
from __future__ import annotations

import json
import sys

import numpy as np
import pandas as pd
from scipy.stats import spearmanr

PREDS, STATS_DIR, OUT = sys.argv[1:4]
POS = ["QB", "RB", "WR", "TE"]
POOL = {"QB": 30, "RB": 60, "WR": 72, "TE": 30}
STATS = ["pass_att", "pass_yd", "pass_td", "pass_int", "carries", "rush_yd", "rush_td", "targets", "rec", "rec_yd",
         "rec_td", "fum_lost", "two_pt"]
SCORING = {
    "PPR": dict(pass_yd=.04, pass_td=4, pass_int=-2, rush_yd=.1, rush_td=6, rec=1, rec_yd=.1, rec_td=6, fum_lost=-2, two_pt=2),
    "HALF": dict(pass_yd=.04, pass_td=4, pass_int=-2, rush_yd=.1, rush_td=6, rec=.5, rec_yd=.1, rec_td=6, fum_lost=-2, two_pt=2),
    "TEP6": dict(pass_yd=.04, pass_td=6, pass_int=-2, rush_yd=.1, rush_td=6, rec=1, rec_yd=.1, rec_td=6, fum_lost=-2, two_pt=2, bonus_rec_te=.5),
}
CAP_MULT = 2.0   # hand-set: a player can at most double his best observed rate; tested only as a guard (see README)


def score(stats, pos, fmt):
    s = SCORING[fmt]
    pts = sum(stats[k] * v for k, v in s.items() if k != "bonus_rec_te")
    if "bonus_rec_te" in s:
        pts = pts + np.where(pos == "TE", stats["rec"] * s["bonus_rec_te"], 0)
    return pts


b = pd.read_csv(PREDS, low_memory=False)
b = b[b.games >= 2].copy()

# 1. cap the ridge model's stats, then rescore
for s in STATS:
    best = b[[f"std_{s}", f"l4_{s}", f"pr_{s}"]].max(axis=1).fillna(b[f"std_{s}"])
    pos_avg = b.groupby(["season", "k", "position"])[f"std_{s}"].transform("mean")
    b[f"c_{s}"] = np.minimum(b[f"p_{s}"], CAP_MULT * best + pos_avg)
capped = pd.DataFrame({s: b[f"c_{s}"] for s in STATS})
for fmt in SCORING:
    b[f"pg_ridge_{fmt}"] = b[f"pred_{fmt}"] / b.p_avail                       # run 1, per game played
    b[f"pg_cap_{fmt}"] = score(capped, b.position.values, fmt)
    b[f"pg_hgb_{fmt}"] = b[f"pred_{fmt}_hgb"] / b.p_avail                     # same availability model in both runs
    b[f"pg_ens_{fmt}"] = 0.5 * b[f"pg_cap_{fmt}"] + 0.5 * b[f"pg_hgb_{fmt}"]
    b[f"y_pg_{fmt}"] = b[f"ros_{fmt}"] / b.ros_games.replace(0, np.nan)
    b[f"y_{fmt}"] = b[f"ros_{fmt}"] / b.ros_team_games
b["y_avail"] = b.ros_games / b.ros_team_games


def lstsq(X, y, w):
    X1 = np.column_stack([X, np.ones(len(X))])
    sw = np.sqrt(w)
    coef, *_ = np.linalg.lstsq(X1 * sw[:, None], y * sw, rcond=None)
    return coef


# 3. stack, walk-forward over test seasons
stack_log = {}
for fmt in SCORING:
    b[f"pg_stack_{fmt}"] = b[f"pg_ens_{fmt}"]
b["avail_stack"] = b.p_avail
for S in sorted(b.season.unique()):
    prior = b[b.season < S]
    if prior.empty:
        continue
    for pos in POS:
        tr = prior[(prior.position == pos)]
        te_idx = b.index[(b.season == S) & (b.position == pos)]
        a = lstsq(tr[["p_avail", "avail_to"]].values, tr.y_avail.values, np.ones(len(tr)))
        b.loc[te_idx, "avail_stack"] = np.clip(b.loc[te_idx, ["p_avail", "avail_to"]].values @ a[:2] + a[2], 0.02, 1)
        stack_log.setdefault(str(S), {})[f"{pos}_avail"] = [round(x, 3) for x in a]
        for fmt in SCORING:
            t2 = tr[tr.ros_games > 0]
            c = lstsq(t2[[f"pg_ens_{fmt}", f"std_pts_{fmt}"]].values, t2[f"y_pg_{fmt}"].values, t2.ros_games.values.astype(float))
            b.loc[te_idx, f"pg_stack_{fmt}"] = np.clip(b.loc[te_idx, [f"pg_ens_{fmt}", f"std_pts_{fmt}"]].values @ c[:2] + c[2], 0, None)
            if fmt == "PPR":
                stack_log[str(S)][f"{pos}_pg"] = [round(x, 3) for x in c]

for fmt in SCORING:
    b[f"f_run1_{fmt}"] = b[f"pred_{fmt}"]
    b[f"f_cap_{fmt}"] = b[f"pg_cap_{fmt}"] * b.p_avail
    b[f"f_ens_{fmt}"] = b[f"pg_ens_{fmt}"] * b.p_avail
    b[f"f_stack_{fmt}"] = b[f"pg_stack_{fmt}"] * b.avail_stack

keep = [g.sort_values("std_pts_PPR", ascending=False).head(POOL[p]) for (s, k, p), g in b.groupby(["season", "k", "position"])]
ev = pd.concat(keep)


def group_rho(d, col, y):
    out = {}
    for key, g in d.groupby(["season", "k"]):
        g = g[g[y].notna()]
        if len(g) > 5:
            out[key] = spearmanr(g[col], g[y]).correlation
    return out


def boot(d, a, base, y, n=5000, seed=7):
    rng = np.random.default_rng(seed)
    seasons = sorted(d.season.unique())
    dd = d[d[y].notna()]
    ea, eb = (dd[a] - dd[y]).abs(), (dd[base] - dd[y]).abs()
    ra, rb = group_rho(dd, a, y), group_rho(dd, base, y)
    rd = {}
    for key in ra:
        rd.setdefault(key[0], []).append(ra[key] - rb[key])
    by = {s: (ea[dd.season == s].values, eb[dd.season == s].values) for s in seasons}
    md, rr = [], []
    for _ in range(n):
        pick = rng.choice(seasons, size=len(seasons), replace=True)
        md.append(np.concatenate([by[s][0] for s in pick]).mean() - np.concatenate([by[s][1] for s in pick]).mean())
        rr.append(np.mean(np.concatenate([rd[s] for s in pick])))
    ci = lambda v: [float(np.percentile(v, 2.5)), float(np.percentile(v, 97.5))]
    return {"mae": float(ea.mean()), "mae_base": float(eb.mean()), "mae_diff": float(ea.mean() - eb.mean()), "mae_ci": ci(md),
            "rho": float(np.mean(list(ra.values()))), "rho_base": float(np.mean(list(rb.values()))),
            "rho_diff": float(np.mean(np.concatenate(list(rd.values())))), "rho_ci": ci(rr)}


res = {"steps": {}, "stack_coefficients": stack_log}
lines = ["# ROS lab, run 2", "", "Same rows as run 1 (top QB 30 / RB 60 / WR 72 / TE 30 at each cutoff, 2018-2025). "
         "Differences vs season-to-date PPG with season-resampled 95% intervals; PASS = MAE interval below zero and "
         "Spearman interval above zero.", ""]
for fmt in SCORING:
    res["steps"][fmt] = {}
    lines += [f"## {fmt}", "", "| Step | Position | MAE (ours / STD) | MAE diff [95%] | Spearman (ours / STD) | rho diff [95%] | Result |", "|---|---|---|---|---|---|---|"]
    for step in ["run1", "cap", "ens", "stack"]:
        for pos in POS:
            d = ev[ev.position == pos]
            x = boot(d, f"f_{step}_{fmt}", f"b1_{fmt}", f"y_{fmt}")
            x["pass"] = bool(x["mae_ci"][1] < 0 and x["rho_ci"][0] > 0)
            res["steps"][fmt].setdefault(step, {})[pos] = x
            lines.append(f"| {step} | {pos} | {x['mae']:.3f} / {x['mae_base']:.3f} | {x['mae_diff']:+.3f} [{x['mae_ci'][0]:+.3f}, {x['mae_ci'][1]:+.3f}] | "
                         f"{x['rho']:.3f} / {x['rho_base']:.3f} | {x['rho_diff']:+.3f} [{x['rho_ci'][0]:+.3f}, {x['rho_ci'][1]:+.3f}] | {'PASS' if x['pass'] else 'fail'} |")
    lines.append("")

# fair Sleeper check: Week k+1 only, players who played that week, per game
wk = []
for y in range(2022, 2026):
    s = pd.read_csv(f"{STATS_DIR}/stats_{y}.csv", low_memory=False)
    s = s[s.season_type == "REG"]
    pts = (s.passing_yards * .04 + s.passing_tds * 4 - s.passing_interceptions * 2 + s.rushing_yards * .1 + s.rushing_tds * 6
           + s.receptions + s.receiving_yards * .1 + s.receiving_tds * 6
           - 2 * (s.rushing_fumbles_lost.fillna(0) + s.receiving_fumbles_lost.fillna(0) + s.sack_fumbles_lost.fillna(0))
           + 2 * (s.passing_2pt_conversions.fillna(0) + s.rushing_2pt_conversions.fillna(0) + s.receiving_2pt_conversions.fillna(0))
           + 6 * s.special_teams_tds.fillna(0))
    wk.append(pd.DataFrame({"pid": s.player_id, "season": s.season, "week": s.week, "act": pts}))
wk = pd.concat(wk)
sl_path = sys.argv[4] if len(sys.argv) > 4 else None
lines += ["## Fair Sleeper check: next week only (PPR, per game played)", ""]
if sl_path:
    ids = pd.read_csv(sys.argv[5], dtype=str)[["sleeper_id", "gsis_id"]].dropna()
    ids = ids[(ids.sleeper_id != "NA") & (ids.gsis_id != "NA")].drop_duplicates("sleeper_id")
    sl = pd.concat([pd.read_csv(f"{sl_path}/sleeper-proj-{y}.csv.gz", dtype={"sleeper_id": str}).assign(season=y) for y in range(2022, 2026)])
    sl = sl.merge(ids, on="sleeper_id").rename(columns={"gsis_id": "pid", "pts_ppr": "sl_next"})[["pid", "season", "week", "sl_next"]]
    e = ev[ev.season >= 2022].copy()
    e["week"] = e.k + 1
    e = e.merge(wk, on=["pid", "season", "week"]).merge(sl, on=["pid", "season", "week"])
    e = e[e.sl_next > 0]   # Sleeper projected him to play
    lines += ["| Position | n | ours MAE | Sleeper MAE | ours rho | Sleeper rho | blend (w on ours, fit on other seasons) MAE / rho |", "|---|---|---|---|---|---|---|"]
    res["next_week_vs_sleeper"] = {}
    for pos in POS:
        d = e[e.position == pos].copy()
        d["blend"] = np.nan
        for S in sorted(d.season.unique()):
            tr = d[d.season != S]
            ws = np.linspace(0, 1, 21)
            w = ws[int(np.argmin([((w * tr.pg_stack_PPR + (1 - w) * tr.sl_next) - tr.act).abs().mean() for w in ws]))]
            m = d.season == S
            d.loc[m, "blend"] = w * d.loc[m, "pg_stack_PPR"] + (1 - w) * d.loc[m, "sl_next"]
        r = lambda c: np.mean([spearmanr(g[c], g.act).correlation for _, g in d.groupby(["season", "k"]) if len(g) > 5])
        row = {"n": int(len(d)), "ours_mae": float((d.pg_stack_PPR - d.act).abs().mean()), "sl_mae": float((d.sl_next - d.act).abs().mean()),
               "ours_rho": float(r("pg_stack_PPR")), "sl_rho": float(r("sl_next")),
               "blend_mae": float((d.blend - d.act).abs().mean()), "blend_rho": float(r("blend"))}
        res["next_week_vs_sleeper"][pos] = row
        lines.append(f"| {pos} | {row['n']} | {row['ours_mae']:.2f} | {row['sl_mae']:.2f} | {row['ours_rho']:.3f} | {row['sl_rho']:.3f} | {row['blend_mae']:.2f} / {row['blend_rho']:.3f} |")
    lines.append("")
json.dump(res, open(f"{OUT}/results_run2.json", "w"), indent=1)
open(f"{OUT}/RESULTS_run2.md", "w").write("\n".join(lines) + "\n")
print("\n".join(lines))
