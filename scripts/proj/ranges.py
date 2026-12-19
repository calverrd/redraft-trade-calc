"""Weekly P20 / P50 / P80 ranges (post-Week 18 bundle, staged on swarm/dec-updates).

From the Stage 3 range lab (swarm/proj-lab, scripts/backtests/proj_range_lab/), blend-centred rerun, 2022-2025:
  QB / RB / WR / TE  qgbm_swap: quantile boosting fit on past weeks' out-of-sample projections (ours) and inputs,
                then predicted with its projection input set to the shown number (the blend). Passed at QB / RB / WR.
                TE (owner, Dec 18, after Gate 2): on the 2013 + TE-split builder, qgbm_swap passes both TE tails on the
                blend (17.8% below P20 / 21.3% above P80, 2022-2025; 2023 alone 16% below) where flat fails the upper
                tail (24.0%), pinball 1.434 vs 1.445 (scripts/backtests/jan_prework/out/gate2_range_blend.txt).
  K             flat (nothing beat it); D/ST scaled: projection + sqrt(projection + 1) x quantiles of the scaled miss.
The ranges are in full PPR (QB 4-pt passing TDs); the page shows them only where the league scores that way.
Hand-set numbers: NUMBERS N134-N137.
"""
from __future__ import annotations

import json
import os
import shutil
import tempfile

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor

QS = [0.2, 0.5, 0.8]   # N134: the quantiles (owner's Stage 1-3 brief, Dec 17)
RANGE_FIRST = 2021     # N135: range models train on seasons 2021 to last season (the lab's window)
HGB = dict(max_depth=4, learning_rate=0.04, max_iter=300, min_samples_leaf=40, l2_regularization=5.0, random_state=42)   # the builder's
# the lab's PX inputs, in the builder's column names (implied / spread / total there)
PX = ["proj", "isQB", "isRB", "isWR", "snap_l4", "targets_l4", "carries_l4", "xfp_l4", "ppr_sd", "games_played_std",
      "td_dep", "implied_team_total", "team_spread", "total_line"]
FLAT_POS = set()       # N136: positions on the flat band; empty since Dec 18 (TE moved to qgbm_swap on Gate 2)


def fit_quantiles(hist):
    return [HistGradientBoostingRegressor(loss="quantile", quantile=q, **HGB).fit(hist[PX], hist.ppr) for q in QS]


def flat_ratios(hist, pos):
    t = hist[(hist.position == pos) & (hist.proj > 0)]
    return np.array([(t.ppr / t.proj).quantile(q) for q in QS])


def player_ranges(hist, test, center, models=None):
    """P20 / P50 / P80 for each test row around `center` (the shown number). Rows sorted, floored at 0."""
    models = models or fit_quantiles(hist)
    X = test[PX].copy(); X["proj"] = np.asarray(center, dtype=float)
    out = np.column_stack([m.predict(X) for m in models])
    c = np.asarray(center, dtype=float)
    for pos in FLAT_POS:
        m = (test.position == pos).values
        if m.any():
            out[m] = c[m, None] * flat_ratios(hist, pos)[None, :]
    return np.maximum(np.sort(out, axis=1), 0.0)


def coverage(hist, test_season):
    """The lab's coverage check, one season: fit on the seasons before it, score it (centred on ours here: the
    builder keeps no Sleeper history). Share below P20 / above P80 per position; the bar is 17-23% a tail."""
    tr, te = hist[hist.season < test_season], hist[hist.season == test_season]
    if tr.empty or te.empty:
        return {}
    P = player_ranges(tr, te, te.proj.values)
    out = {}
    for pos in ["QB", "RB", "WR", "TE"]:
        m = (te.position == pos).values
        if m.sum():
            y = te.ppr.values[m]
            out[pos] = [round(float((y < P[m, 0]).mean()), 3), round(float((y > P[m, 2]).mean()), 3), int(m.sum())]
    return out


def kdst_constants(games, cur, stats_dir, KL, first=1999):
    """K: flat ratios (actual / ours); D/ST: scaled z (actual - ours) / sqrt(ours + 1); from kdst_log.ours()
    walked over every past season's Weeks 3+ (the lab's K / D/ST panel), each week's lines from games.csv."""
    tmp = tempfile.mkdtemp()
    old_data, load = KL.DATA, KL.load_stats
    try:
        os.makedirs(os.path.join(tmp, "stats"))
        KL.DATA = tmp
        cache = {}
        KL.load_stats = lambda y, with_players=False: cache.setdefault((y, with_players), load(y, with_players))
        pk, pd_ = [], []
        g = games[games.game_type == "REG"]
        for y in range(first, cur):
            sf = os.path.join(stats_dir, f"{y}.json")
            if not os.path.exists(sf):
                continue
            shutil.copy(sf, os.path.join(tmp, "stats", f"{y}.json"))
            gy = g[g.season == y].sort_values(["week", "gameday", "gametime"])
            rows = [[int(r.week), KL.tk(r.home_team), KL.tk(r.away_team),
                     None if pd.isna(r.spread_line) else float(r.spread_line), None if pd.isna(r.total_line) else float(r.total_line),
                     r.roof if isinstance(r.roof, str) else None,
                     None if pd.isna(r.home_score) else int(r.home_score), None if pd.isna(r.away_score) else int(r.away_score)]
                    for r in gy.itertuples()]
            with open(os.path.join(tmp, "lines.json"), "w") as f:
                json.dump({"season": int(y), "cols": ["w", "home", "away", "spread", "total", "roof", "hs", "as"], "g": rows}, f)
            K, D = KL.load_stats(y)
            ak = {}
            for r in K:
                ak[(r["w"], KL.tk(r["tm"]))] = ak.get((r["w"], KL.tk(r["tm"])), 0.0) + KL.k_points(r)
            ad = {(r["w"], KL.tk(r["tm"])): KL.def_points(r) for r in D}
            # (Dec 18 fix) K and D/ST each need only their own actual score: data/stats has kicker rows from 1999 but
            # defense rows only from 2026, and the first version skipped every team-week without a defense row, so both
            # constants came from 2026 alone
            for wk in sorted({w for (w, _) in ak} | {w for (w, _) in ad}):
                if wk < 3:
                    continue
                for t, o in KL.ours(int(y), wk).items():
                    if o[0] is not None and (wk, t) in ak:
                        pk.append((o[0], ak[(wk, t)], y))
                    if o[1] is not None and (wk, t) in ad:
                        pd_.append((o[1], ad[(wk, t)], y))
            cache.clear()
    finally:   # (Dec 18, Gemini's Gate 1 note) put kdst_log back even when a season fails part-way
        KL.load_stats, KL.DATA = load, old_data
        shutil.rmtree(tmp, ignore_errors=True)
    k = np.array(pk, dtype=float); d = np.array(pd_, dtype=float)
    kk = k[k[:, 0] > 0]
    rk = [round(float(np.quantile(kk[:, 1] / kk[:, 0], q)), 4) for q in QS]
    out = {"K": {"method": "flat", "q": rk, "rows": int(len(kk)), "seasons": [int(kk[:, 2].min()), int(kk[:, 2].max())]}}
    if len(d):
        zd = (d[:, 1] - d[:, 0]) / np.sqrt(np.clip(d[:, 0], 0, None) + 1)
        out["DST"] = {"method": "scaled", "q": [round(float(np.quantile(zd, q)), 4) for q in QS], "rows": int(len(d)),
                      "seasons": [int(d[:, 2].min()), int(d[:, 2].max())]}
    return out
