"""Holdout check: the run-2 model on 2026, a season no design choice was made on.

Usage: python3 scripts/backtests/ros_lab/holdout_2026.py DATA_DIR PREDS_CSV OUT_DIR [LAST_WEEK]
Trains run 1's models on 2016-2025 (all six cutoffs), predicts 2026 at cutoffs 4, 6, 8 and 10, applies run 2's cap,
50/50 mix and combining step (the combining weights fit on all 2018-2025 out-of-sample rows from PREDS_CSV, so
nothing from 2026 is used), and grades against actual 2026 points through LAST_WEEK (default 15, the last week
played when this was run; the rest of 2026 hasn't happened). Same pool and baseline as the lab.
"""
import sys
import importlib.util
import numpy as np
import pandas as pd
from scipy.stats import spearmanr

DATA, PREDS, OUT = sys.argv[1:4]
LAST = int(sys.argv[4]) if len(sys.argv) > 4 else 15
ARGV = sys.argv[:]
sys.argv = ["x", DATA, "unused", "unused", OUT]
spec = importlib.util.spec_from_file_location("lab", __file__.replace("holdout_2026.py", "ros_lab.py"))
L = importlib.util.module_from_spec(spec)
spec.loader.exec_module(L)
L.DATA, L.OUT = DATA, OUT
L.SEASONS = list(range(2015, 2027))
L.LAST_WEEK = LAST
CUTS = [int(x) for x in ARGV[5].split(",")] if len(ARGV) > 5 else [4, 6, 8, 10]

df, tg = L.load()
L.LAST_WEEK = 17
train = pd.concat([L.cutoff_frame(df, tg, s, k) for s in range(2016, 2026) for k in L.CUTOFFS])
L.LAST_WEEK = LAST
test = [L.cutoff_frame(df, tg, 2026, k) for k in CUTS]
out = []
for variant, opt in [("ridge", {}), ("hgb", {"hgb": True})]:
    models = L.fit_models(train, opt)
    preds = [L.predict(models, f, None, tg, opt) for f in test]
    out.append(pd.concat(preds))
r, h = out
r = L.baseline_std(train, r)
for fmt in L.SCORING:
    r[f"pred_{fmt}_hgb"] = r.set_index(["pid", "k"]).index.map(h.set_index(["pid", "k"])[f"pred_{fmt}"])
r = r[r.games >= 2].copy()

# run 2 steps, with combining weights from the 2018-2025 out-of-sample rows
STATS = ["pass_att", "pass_yd", "pass_td", "pass_int", "carries", "rush_yd", "rush_td", "targets", "rec", "rec_yd", "rec_td", "fum_lost", "two_pt"]
for s in STATS:
    best = r[[f"std_{s}", f"l4_{s}", f"pr_{s}"]].max(axis=1).fillna(r[f"std_{s}"])
    r[f"c_{s}"] = np.minimum(r[f"p_{s}"], 2.0 * best + r.groupby(["k", "position"])[f"std_{s}"].transform("mean"))
capped = pd.DataFrame({s: r[f"c_{s}"] for s in STATS})
old = pd.read_csv(PREDS, low_memory=False)
old = old[old.games >= 2].copy()
for s in STATS:
    best = old[[f"std_{s}", f"l4_{s}", f"pr_{s}"]].max(axis=1).fillna(old[f"std_{s}"])
    old[f"c_{s}"] = np.minimum(old[f"p_{s}"], 2.0 * best + old.groupby(["season", "k", "position"])[f"std_{s}"].transform("mean"))
old_capped = pd.DataFrame({s: old[f"c_{s}"] for s in STATS})


def lstsq(X, y, w):
    X1 = np.column_stack([X, np.ones(len(X))]); sw = np.sqrt(w)
    return np.linalg.lstsq(X1 * sw[:, None], y * sw, rcond=None)[0]


lines = [f"# Holdout: 2026, cutoffs {CUTS}, graded through Week {LAST}", "",
         "Trained on 2016-2025 only; combining weights from 2018-2025 out-of-sample rows. Same pool and baseline as the lab.", "",
         "| Format | Position | n | MAE ours / STD | Spearman ours / STD | Better on both? |", "|---|---|---|---|---|---|"]
for fmt in ["PPR", "TEP6"]:
    for frame, cap in [(r, capped), (old, old_capped)]:
        frame[f"pg_ens_{fmt}"] = 0.5 * L.score(cap.assign(position=frame.position.values), fmt).values + 0.5 * frame[f"pred_{fmt}_hgb"] / frame.p_avail
    old[f"y_pg_{fmt}"] = old[f"ros_{fmt}"] / old.ros_games.replace(0, np.nan)
    for pos in L.POS:
        tr = old[old.position == pos]
        a = lstsq(tr[["p_avail", "avail_to"]].values, (tr.ros_games / tr.ros_team_games).values, np.ones(len(tr)))
        t2 = tr[tr.ros_games > 0]
        c = lstsq(t2[[f"pg_ens_{fmt}", f"std_pts_{fmt}"]].values, t2[f"y_pg_{fmt}"].values, t2.ros_games.values.astype(float))
        m = r.position == pos
        av = np.clip(r.loc[m, ["p_avail", "avail_to"]].values @ a[:2] + a[2], .02, 1)
        pg = np.clip(r.loc[m, [f"pg_ens_{fmt}", f"std_pts_{fmt}"]].values @ c[:2] + c[2], 0, None)
        r.loc[m, f"final_{fmt}"] = pg * av
        r.loc[m, f"pg_final_{fmt}"] = pg   # per game played (for week-by-week comparisons)
    r[f"y_{fmt}"] = r[f"ros_{fmt}"] / r.ros_team_games
    ev = pd.concat([g.sort_values("std_pts_PPR", ascending=False).head(L.POOL[p]) for (k, p), g in r.groupby(["k", "position"])])
    for pos in L.POS:
        d = ev[ev.position == pos]
        mo, ms = (d[f"final_{fmt}"] - d[f"y_{fmt}"]).abs().mean(), (d[f"b1_{fmt}"] - d[f"y_{fmt}"]).abs().mean()
        ro = np.mean([spearmanr(g[f"final_{fmt}"], g[f"y_{fmt}"]).correlation for _, g in d.groupby("k")])
        rs = np.mean([spearmanr(g[f"b1_{fmt}"], g[f"y_{fmt}"]).correlation for _, g in d.groupby("k")])
        lines.append(f"| {fmt} | {pos} | {len(d)} | {mo:.2f} / {ms:.2f} | {ro:.3f} / {rs:.3f} | {'yes' if mo < ms and ro > rs else 'no'} |")
r.to_csv(f"{OUT}/holdout_rows_k{'-'.join(map(str, CUTS))}.csv.gz", index=False)
lines += ["", "One season, so no confidence intervals: this checks direction, not size."]
open(f"{OUT}/HOLDOUT_2026_k{'-'.join(map(str, CUTS))}.md" if CUTS != [4, 6, 8, 10] else f"{OUT}/HOLDOUT_2026.md", "w").write("\n".join(lines) + "\n")
print("\n".join(lines))
