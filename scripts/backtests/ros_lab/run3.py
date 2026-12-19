"""ROS lab, run 3: combine per STAT (so any league's scoring can be applied to the result), and ranges.

Usage: python3 scripts/backtests/ros_lab/run3.py PREDS_CSV OUT_DIR
  PREDS_CSV: run 1's preds.csv.gz.

Run 2's combining step mixed fantasy points (one fit per scoring format). The site needs projected stat lines it can
score with any league's settings, so here each stat is combined on its own, per position:
    final stat per game = a * capped model stat + b * season-to-date stat + c     (clipped at 0)
fit by weighted least squares on earlier test seasons' out-of-sample rows only (season S uses 2018..S-1; 2018 keeps
the capped model). Availability is combined as in run 2. The stat lines are then scored in PPR, half PPR and TEP6 and
graded with run 2's rule (beat season-to-date PPG on MAE and Spearman, season-resampled 95% intervals excluding 0).

Ranges: 10th / 90th percentile of (actual / projected) points per remaining team game, by position and cutoff, from
earlier test seasons' rows only; range = projection x those percentiles. Calibration: the share of later seasons' rows
inside their 10-90 range (target about 80%).
Only the boosting model's points were saved in run 1 (not its stat lines), so this run uses the capped ridge model
alone; run 2's 50/50 mix is the comparison.
"""
import json
import sys

import numpy as np
import pandas as pd
from scipy.stats import spearmanr

PREDS, OUT = sys.argv[1:3]
POS = ["QB", "RB", "WR", "TE"]
POOL = {"QB": 30, "RB": 60, "WR": 72, "TE": 30}
STATS = ["pass_att", "pass_yd", "pass_td", "pass_int", "carries", "rush_yd", "rush_td", "targets", "rec", "rec_yd",
         "rec_td", "fum_lost", "two_pt"]
SCORING = {
    "PPR": dict(pass_yd=.04, pass_td=4, pass_int=-2, rush_yd=.1, rush_td=6, rec=1, rec_yd=.1, rec_td=6, fum_lost=-2, two_pt=2),
    "HALF": dict(pass_yd=.04, pass_td=4, pass_int=-2, rush_yd=.1, rush_td=6, rec=.5, rec_yd=.1, rec_td=6, fum_lost=-2, two_pt=2),
    "TEP6": dict(pass_yd=.04, pass_td=6, pass_int=-2, rush_yd=.1, rush_td=6, rec=1, rec_yd=.1, rec_td=6, fum_lost=-2, two_pt=2, bonus_rec_te=.5),
}


def score(st, pos, fmt):
    s = SCORING[fmt]
    pts = sum(st[k] * v for k, v in s.items() if k != "bonus_rec_te")
    if "bonus_rec_te" in s:
        pts = pts + np.where(pos == "TE", st["rec"] * s["bonus_rec_te"], 0)
    return pts


def lstsq(X, y, w):
    X1 = np.column_stack([X, np.ones(len(X))]); sw = np.sqrt(w)
    return np.linalg.lstsq(X1 * sw[:, None], y * sw, rcond=None)[0]


b = pd.read_csv(PREDS, low_memory=False)
b = b[b.games >= 2].copy().reset_index(drop=True)
for s in STATS:
    best = b[[f"std_{s}", f"l4_{s}", f"pr_{s}"]].max(axis=1).fillna(b[f"std_{s}"])
    b[f"c_{s}"] = np.minimum(b[f"p_{s}"], 2.0 * best + b.groupby(["season", "k", "position"])[f"std_{s}"].transform("mean"))
    b[f"f_{s}"] = b[f"c_{s}"]
b["y_avail"] = b.ros_games / b.ros_team_games
b["avail_f"] = b.p_avail
coefs = {}
for S in sorted(b.season.unique()):
    prior = b[b.season < S]
    if prior.empty:
        continue
    for pos in POS:
        tr = prior[prior.position == pos]
        te = (b.season == S) & (b.position == pos)
        a = lstsq(tr[["p_avail", "avail_to"]].values, tr.y_avail.values, np.ones(len(tr)))
        b.loc[te, "avail_f"] = np.clip(b.loc[te, ["p_avail", "avail_to"]].values @ a[:2] + a[2], .02, 1)
        t2 = tr[tr.ros_games > 0]
        for s in STATS:
            c = lstsq(t2[[f"c_{s}", f"std_{s}"]].values, t2[f"y_{s}"].fillna(0).values, t2.ros_games.values.astype(float))
            b.loc[te, f"f_{s}"] = np.clip(b.loc[te, [f"c_{s}", f"std_{s}"]].values @ c[:2] + c[2], 0, None)
            if S == 2025:
                coefs.setdefault(pos, {})[s] = [round(float(x), 3) for x in c]
fin = pd.DataFrame({s: b[f"f_{s}"] for s in STATS})
for fmt in SCORING:
    b[f"final_{fmt}"] = score(fin, b.position.values, fmt) * b.avail_f
    b[f"y_{fmt}"] = b[f"ros_{fmt}"] / b.ros_team_games

ev = pd.concat([g.sort_values("std_pts_PPR", ascending=False).head(POOL[p]) for (s, k, p), g in b.groupby(["season", "k", "position"])])


def boot(d, a, base, y, n=5000, seed=7):
    rng = np.random.default_rng(seed)
    seasons = sorted(d.season.unique())
    ea, eb = (d[a] - d[y]).abs(), (d[base] - d[y]).abs()
    rd = {}
    for (s, k), g in d.groupby(["season", "k"]):
        if len(g) > 5:
            rd.setdefault(s, []).append(spearmanr(g[a], g[y]).correlation - spearmanr(g[base], g[y]).correlation)
    by = {s: (ea[d.season == s].values, eb[d.season == s].values) for s in seasons}
    md, rr = [], []
    for _ in range(n):
        pick = rng.choice(seasons, size=len(seasons), replace=True)
        md.append(np.concatenate([by[s][0] for s in pick]).mean() - np.concatenate([by[s][1] for s in pick]).mean())
        rr.append(np.mean(np.concatenate([rd[s] for s in pick])))
    ci = lambda v: [float(np.percentile(v, 2.5)), float(np.percentile(v, 97.5))]
    return {"mae": float(ea.mean()), "mae_base": float(eb.mean()), "mae_diff": float(ea.mean() - eb.mean()), "mae_ci": ci(md),
            "rho_diff": float(np.mean(np.concatenate(list(rd.values())))), "rho_ci": ci(rr)}


res = {"pass": {}, "coef_2025": coefs, "ranges": {}}
lines = ["# ROS lab, run 3: per-stat combining and ranges", "",
         "Per-stat combining (any league's scoring can be applied) vs season-to-date PPG, 2018-2025, same pool as runs 1-2.", "",
         "| Format | Position | MAE ours / STD | MAE diff [95%] | rho diff [95%] | Result |", "|---|---|---|---|---|---|"]
for fmt in SCORING:
    for pos in POS:
        x = boot(ev[ev.position == pos], f"final_{fmt}", f"b1_{fmt}", f"y_{fmt}")
        x["pass"] = bool(x["mae_ci"][1] < 0 and x["rho_ci"][0] > 0)
        res["pass"].setdefault(fmt, {})[pos] = x
        lines.append(f"| {fmt} | {pos} | {x['mae']:.3f} / {x['mae_base']:.3f} | {x['mae_diff']:+.3f} [{x['mae_ci'][0]:+.3f}, {x['mae_ci'][1]:+.3f}] | "
                     f"{x['rho_diff']:+.3f} [{x['rho_ci'][0]:+.3f}, {x['rho_ci'][1]:+.3f}] | {'PASS' if x['pass'] else 'fail'} |")

# ranges: ratio percentiles from earlier seasons, by position and cutoff
ev = ev.copy()
ev["ratio"] = ev.y_PPR / ev.final_PPR.clip(lower=0.5)
ev["lo"], ev["hi"] = np.nan, np.nan
for S in sorted(ev.season.unique()):
    prior = ev[ev.season < S]
    if prior.season.nunique() < 2:
        continue
    for (pos, k), g in prior.groupby(["position", "k"]):
        q10, q90 = np.percentile(g.ratio, [10, 90])
        m = (ev.season == S) & (ev.position == pos) & (ev.k == k)
        ev.loc[m, "lo"], ev.loc[m, "hi"] = ev.loc[m, "final_PPR"] * q10, ev.loc[m, "final_PPR"] * q90
        if S == 2025:
            res["ranges"].setdefault(pos, {})[int(k)] = [round(float(q10), 3), round(float(q90), 3)]
cal = ev[ev.lo.notna()]
lines += ["", "## Ranges (PPR): share of later seasons' rows inside their 10-90 range (target about 80%)", "",
          "| Position | rows | inside | below 10th | above 90th | median width (pts per team game) |", "|---|---|---|---|---|---|"]
for pos in POS:
    d = cal[cal.position == pos]
    inside = ((d.y_PPR >= d.lo) & (d.y_PPR <= d.hi)).mean()
    lines.append(f"| {pos} | {len(d)} | {inside:.1%} | {(d.y_PPR < d.lo).mean():.1%} | {(d.y_PPR > d.hi).mean():.1%} | {(d.hi - d.lo).median():.1f} |")
    res["ranges"].setdefault("calibration", {})[pos] = float(inside)
lines += ["", "Ranges are built from 2020 on (each season needs two earlier seasons of rows)."]
json.dump(res, open(f"{OUT}/results_run3.json", "w"), indent=1)
open(f"{OUT}/RESULTS_run3.md", "w").write("\n".join(lines) + "\n")
print("\n".join(lines))

# ---- production numbers: fit on ALL 2018-2025 out-of-sample rows, for scripts/proj/build_ros.py ----
prod = {"source": "scripts/backtests/ros_lab/run3.py, fit on 2018-2025 out-of-sample rows (ROS lab runs 1-3)",
        "cap_mult": 2.0, "stat_stack": {}, "avail_stack": {}, "range_ratio_10_90": {}}
for pos in POS:
    tr = b[b.position == pos]
    a = lstsq(tr[["p_avail", "avail_to"]].values, tr.y_avail.values, np.ones(len(tr)))
    prod["avail_stack"][pos] = [round(float(x), 4) for x in a]
    t2 = tr[tr.ros_games > 0]
    for s in STATS:
        c = lstsq(t2[[f"c_{s}", f"std_{s}"]].values, t2[f"y_{s}"].fillna(0).values, t2.ros_games.values.astype(float))
        prod["stat_stack"].setdefault(pos, {})[s] = [round(float(x), 4) for x in c]
    for k, g in ev[ev.position == pos].groupby("k"):
        q10, q90 = np.percentile(g.ratio, [10, 90])
        prod["range_ratio_10_90"].setdefault(pos, {})[str(int(k))] = [round(float(q10), 4), round(float(q90), 4)]
json.dump(prod, open(f"{OUT}/ros_coefficients.json", "w"), indent=1)
print(f"wrote {OUT}/ros_coefficients.json")
