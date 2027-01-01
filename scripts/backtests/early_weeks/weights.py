"""The numbers scripts/proj/build_ros.py uses after Weeks 1 to 3 (J124 passed: PLAN.md), fit on every season lab.py calls: 2014 on, the August step 2016 on, the experts' step 2021 on.

Usage: python3 weights.py DATA_DIR STATUS_DIR FP_DIR ROWS.pkl ros_coefficients.json     (writes its "early_weeks" part, nothing else; refit each offseason)
"""
import json, pickle, sys
import numpy as np
import pandas as pd
import lab

data, status, fp, rows, out = sys.argv[1:6]
f, tg = lab.frames(data); f = lab.attach(f, status, fp, pickle.load(open(rows, "rb"))[0]); b = lab.call(f, tg)
r4 = lambda v: [round(float(x), 5) for x in v]
W = {"source": f"scripts/backtests/early_weeks/weights.py, fit on {lab.MODEL_FROM}-{lab.LAST} out-of-sample rows after Weeks 1 to 3 ({lab.LAST} as far as it was played)",
     "train_from": lab.FIRST, "cuts": lab.CUTS, "avail_stack": {}, "stat_stack": {}, "august": {}, "ranks": {}, "range_ratio_10_90": {}}
for pos in lab.L.POS:
    q = b[b.position == pos]; W["avail_stack"][pos] = r4(lab.lstsq(q[["p_avail", "avail_to"]].values, q.y_avail.values)); q = q[q.ros_games > 0]
    W["stat_stack"][pos] = {s: r4(lab.lstsq(q[[f"c_{s}", f"std_{s}"]].values, q[f"y_{s}"].fillna(0).values, q.ros_games.values.astype(float))) for s in lab.STATS}
    for form, col, first, ok in (("august", "aug", lab.TAGS_FROM, True), ("ranks", "ecr", lab.RANKS_FROM, b.ranks)):
        t = b[ok & (b.position == pos) & (b.season >= first)]; A, G = lab.RB.features(t.avail_f, t.pg_PPR, t[col], t.tag, t.ros_team_games); p = (t.ros_games > 0).values
        W[form][pos] = {"avail": r4(lab.lstsq(A, t.y_avail.values)), "pg": r4(lab.lstsq(G[p], (t.ros_PPR / t.ros_games.replace(0, np.nan)).values[p], t.ros_games.values[p].astype(float)))}
ev = lab.pool(b[b.august_PPR.notna()]).copy(); ev["ratio"] = ev.y_PPR / ev.august_PPR.clip(lower=0.5)
for (pos, k), g in ev.groupby(["position", "k"]):
    W["range_ratio_10_90"].setdefault(pos, {})[str(int(k))] = r4(np.percentile(g.ratio, [10, 90]))
c = json.load(open(out)); c["early_weeks"] = W; json.dump(c, open(out, "w"), indent=1)
# how often a season lands inside the others' ranges
ins = [((o.y_PPR >= o.august_PPR * np.percentile(z.ratio, 10)) & (o.y_PPR <= o.august_PPR * np.percentile(z.ratio, 90))).mean() for (pos, k), g in ev.groupby(["position", "k"]) for s, o in g.groupby("season") for z in [g[g.season != s]]]
print(f"early_weeks written. Ranges: {100 * np.mean(ins):.0f}% inside, seasons left out in turn (target 80%)")
