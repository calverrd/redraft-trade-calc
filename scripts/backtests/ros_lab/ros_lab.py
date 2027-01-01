"""Rest-of-season (ROS) projection lab. Plan and pass rule: docs/phase-2-ros-plan.md (written before this ran).

Usage: python3 scripts/backtests/ros_lab/ros_lab.py DATA_DIR SLEEPER_ARCHIVE_DIR DP_IDS_CSV OUT_DIR
  DATA_DIR: nflverse stats_<season>.csv (stats_player_week), ep_<season>.csv (ffopportunity ep_weekly), games.csv
  SLEEPER_ARCHIVE_DIR: sleeper-proj-<season>.csv.gz (the dynasty repo's data/archive: Sleeper's weekly projections)
  DP_IDS_CSV: DynastyProcess db_playerids.csv (Sleeper id <-> nflverse gsis id)

What it does, for every season S in 2018-2025 (walk-forward: models fit only on seasons before S) and cutoff week
k in 4, 6, 8, 10, 12, 14 (only games in weeks <= k are used as inputs):
  - our model: each stat (pass att / yd / td / int, carries, rush yd / td, targets, rec, rec yd / td, fumbles lost,
    2-pt) per game, by position, from ridge regressions on season-to-date, last-4 and prior-season rates, expected-stat
    rates (ffopportunity), team volume and shares; an availability model (share of remaining team games played);
    each remaining week weighted by an opponent factor (strength of schedule); every stat scored per format.
  - baselines: season-to-date points per game (shrunk to the position mean, times average availability) and
    Sleeper's own weekly projections added up over the remaining weeks (2022-2025 only).
  - target: actual points in weeks k+1..17 per remaining team game (missed games count 0), in PPR, half PPR, and
    TEP6 (1.5 per TE catch + 6-point passing TDs).
Writes OUT_DIR/results.json and OUT_DIR/RESULTS.md.
"""
from __future__ import annotations

import json
import os
import sys
import warnings

import numpy as np
import pandas as pd
from scipy.stats import spearmanr
from sklearn.linear_model import RidgeCV
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

warnings.filterwarnings("ignore")
# set from the command line when run as a script; importers (holdout_2026.py, scripts/proj/build_ros.py) set them
DATA = SLDIR = DPCSV = OUT = None
POS = ["QB", "RB", "WR", "TE"]
SEASONS = list(range(2015, 2026))        # 2015 only as the prior season for 2016
TEST = list(range(2018, 2026))           # each needs at least two earlier training seasons (2016 is the first with a prior)
CUTOFFS = [4, 6, 8, 10, 12, 14]
LAST_WEEK = 17                            # fantasy regular seasons end by Week 17 in every season studied
# Evaluation pool per (season, cutoff, position): top N by season-to-date PPR points, at least 2 games. Hand-set to
# cover startable players and the next tier in a 12-team league (QB/TE ~2.5 per team, RB/WR ~5-6 per team).
POOL = {"QB": 30, "RB": 60, "WR": 72, "TE": 30}
STATS = ["pass_att", "pass_yd", "pass_td", "pass_int", "carries", "rush_yd", "rush_td", "targets", "rec", "rec_yd",
         "rec_td", "fum_lost", "two_pt", "rec_1d", "rush_1d"]
XSTATS = ["x_rec", "x_rec_yd", "x_rec_td", "x_rush_yd", "x_rush_td", "x_pass_yd", "x_pass_td", "x_pass_int"]
SCORING = {
    "PPR": dict(pass_yd=.04, pass_td=4, pass_int=-2, rush_yd=.1, rush_td=6, rec=1, rec_yd=.1, rec_td=6, fum_lost=-2, two_pt=2),
    "HALF": dict(pass_yd=.04, pass_td=4, pass_int=-2, rush_yd=.1, rush_td=6, rec=.5, rec_yd=.1, rec_td=6, fum_lost=-2, two_pt=2),
    "TEP6": dict(pass_yd=.04, pass_td=6, pass_int=-2, rush_yd=.1, rush_td=6, rec=1, rec_yd=.1, rec_td=6, fum_lost=-2, two_pt=2, bonus_rec_te=.5),
}


def score(df, fmt, pos_col="position"):
    s = SCORING[fmt]
    pts = sum(df[k] * v for k, v in s.items() if k != "bonus_rec_te")
    if "bonus_rec_te" in s:
        pts = pts + np.where(df[pos_col] == "TE", df["rec"] * s["bonus_rec_te"], 0)
    return pts


# ---------------------------------------------------------------- data
def load():
    rows = []
    for y in SEASONS:
        s = pd.read_csv(f"{DATA}/stats_{y}.csv", low_memory=False)
        s = s[(s.season_type == "REG") & s.position.isin(POS)]
        d = pd.DataFrame({
            "pid": s.player_id, "name": s.player_display_name, "position": s.position, "season": s.season,
            "week": s.week, "team": s.team, "opp": s.opponent_team,
            "pass_att": s.attempts, "pass_yd": s.passing_yards, "pass_td": s.passing_tds,
            "pass_int": s.passing_interceptions, "carries": s.carries, "rush_yd": s.rushing_yards,
            "rush_td": s.rushing_tds, "targets": s.targets, "rec": s.receptions, "rec_yd": s.receiving_yards,
            "rec_td": s.receiving_tds,
            "fum_lost": s.rushing_fumbles_lost.fillna(0) + s.receiving_fumbles_lost.fillna(0) + s.sack_fumbles_lost.fillna(0),
            "two_pt": s.passing_2pt_conversions.fillna(0) + s.rushing_2pt_conversions.fillna(0) + s.receiving_2pt_conversions.fillna(0),
            "rec_1d": s.receiving_first_downs, "rush_1d": s.rushing_first_downs,
            "st_td": s.special_teams_tds.fillna(0)})
        e = pd.read_csv(f"{DATA}/ep_{y}.csv", low_memory=False)
        e = e.rename(columns={"player_id": "pid"})[["pid", "season", "week", "receptions_exp", "rec_yards_gained_exp",
                     "rec_touchdown_exp", "rush_yards_gained_exp", "rush_touchdown_exp", "pass_yards_gained_exp",
                     "pass_touchdown_exp", "pass_interception_exp"]]
        e.columns = ["pid", "season", "week"] + XSTATS
        e = e.groupby(["pid", "season", "week"], as_index=False).sum()
        rows.append(d.merge(e, on=["pid", "season", "week"], how="left"))
    df = pd.concat(rows, ignore_index=True)
    for c in STATS + ["st_td"]:
        df[c] = pd.to_numeric(df[c], errors="coerce").fillna(0.0)
    # a missing expected stat: use the actual (so the feature is never empty)
    for x, a in [("x_rec", "rec"), ("x_rec_yd", "rec_yd"), ("x_rec_td", "rec_td"), ("x_rush_yd", "rush_yd"),
                 ("x_rush_td", "rush_td"), ("x_pass_yd", "pass_yd"), ("x_pass_td", "pass_td"), ("x_pass_int", "pass_int")]:
        df[x] = df[x].fillna(df[a])
    for f in SCORING:
        df[f"pts_{f}"] = score(df, f) + 6 * df.st_td
    g = pd.read_csv(f"{DATA}/games.csv")
    g = g[(g.game_type == "REG") & g.season.isin(SEASONS)]
    tg = pd.concat([g[["season", "week", "home_team", "away_team"]].rename(columns={"home_team": "team", "away_team": "opp"}),
                    g[["season", "week", "away_team", "home_team"]].rename(columns={"away_team": "team", "home_team": "opp"})])
    # (Jan 1 2027) the schedule calls a team that has moved by that year's name, the stats by today's in every season: its players had no games left and fell out of the training
    # rows, 448 of the 30,548 of 2016-2025 (the dynasty site's J30, mended there on Dec 28 and not here)
    return df, tg.replace({"team": MOVED, "opp": MOVED})


MOVED = {"OAK": "LV", "SD": "LAC", "STL": "LA"}


# ---------------------------------------------------------------- features at a cutoff
def cutoff_frame(df, tg, season, k):
    cur = df[(df.season == season) & (df.week <= k)]
    prev = df[df.season == season - 1]
    fut = df[(df.season == season) & (df.week > k) & (df.week <= LAST_WEEK)]
    tgs = tg[tg.season == season]
    team_games_to = tgs[tgs.week <= k].groupby("team").size()
    # team volume and the per-game rates of the season so far
    team = cur.groupby(["team", "week"])[["pass_att", "carries", "targets"]].sum().groupby("team").mean()
    team.columns = ["tm_pass_att", "tm_carries", "tm_targets"]
    agg = cur.sort_values("week").groupby("pid")
    base = agg.agg(name=("name", "last"), position=("position", "last"), team=("team", "last"), games=("week", "size"),
                   last_week=("week", "max"))
    tot = agg[STATS + XSTATS + ["pts_PPR"]].sum()
    std = tot.div(base.games, axis=0).add_prefix("std_")
    l4 = cur.sort_values("week").groupby("pid").tail(4).groupby("pid")[STATS + XSTATS].mean().add_prefix("l4_")
    pg = prev.groupby("pid")
    pr = pg[STATS + XSTATS].sum().div(pg.size(), axis=0).add_prefix("pr_")
    pr["pr_games"] = pg.size()
    f = base.join(std).join(l4).join(pr).join(team, on="team")
    f["team_games_to"] = f.team.map(team_games_to).fillna(k)
    f["avail_to"] = (f.games / f.team_games_to).clip(0, 1)
    last_team_week = tgs[tgs.week <= k].groupby("team").week.max()
    f["played_last"] = (f.last_week == f.team.map(last_team_week)).astype(float)
    f["gap"] = (k - f.last_week).astype(float)
    # shares inside his own games
    mine = cur.merge(cur.groupby(["team", "week"])[["targets", "carries", "pass_att"]].sum().add_prefix("t_").reset_index(), on=["team", "week"])
    sh = mine.groupby("pid")[["targets", "carries", "pass_att", "t_targets", "t_carries", "t_pass_att"]].sum()
    f["tgt_share"] = (sh.targets / sh.t_targets.replace(0, np.nan)).fillna(0)
    f["car_share"] = (sh.carries / sh.t_carries.replace(0, np.nan)).fillna(0)
    f["att_share"] = (sh.pass_att / sh.t_pass_att.replace(0, np.nan)).fillna(0)
    f["pr_missing"] = f.pr_games.isna().astype(float)
    f["k"] = float(k)
    # remaining schedule for his team
    rem = tgs[(tgs.week > k) & (tgs.week <= LAST_WEEK)]
    f["ros_team_games"] = f.team.map(rem.groupby("team").size()).fillna(0)
    # targets
    ft = fut.groupby("pid")
    f["ros_games"] = ft.size()
    f["ros_games"] = f.ros_games.fillna(0)
    for s in STATS:
        f[f"y_{s}"] = ft[s].sum() / f.ros_games.replace(0, np.nan)
    for fmt in SCORING:
        f[f"ros_{fmt}"] = ft[f"pts_{fmt}"].sum()
        f[f"ros_{fmt}"] = f[f"ros_{fmt}"].fillna(0)
        f[f"std_pts_{fmt}"] = agg[f"pts_{fmt}"].sum() / f.games
    f["season"] = season
    f = f[f.ros_team_games > 0]
    return f.reset_index()


def sos_table(df, tg, season, k):
    """Opponent factor per (team, week) for weeks after k: how many PPR points per game each defense has allowed to
    each position so far this season, relative to the league, pulled toward 1 by games played."""
    cur = df[(df.season == season) & (df.week <= k)]
    allowed = cur.groupby(["opp", "position", "week"]).pts_PPR.sum().reset_index()
    a = allowed.groupby(["opp", "position"]).agg(pg=("pts_PPR", "mean"), n=("week", "size")).reset_index()
    lg = a.groupby("position").pg.mean()
    a["ratio"] = a.pg / a.position.map(lg)
    return a.set_index(["opp", "position"])[["ratio", "n"]]


# ---------------------------------------------------------------- model
FEATS = None


def feats(f):
    cols = [c for c in f.columns if c.startswith(("std_", "l4_", "pr_")) and not c.startswith("std_pts_")
            and c not in ("pr_missing", "pr_games")]
    cols += ["pr_games", "tm_pass_att", "tm_carries", "tm_targets", "tgt_share", "car_share", "att_share", "games",
             "avail_to", "played_last", "gap", "k", "pr_missing"]
    X = f[cols].copy()
    # prior-season rates missing (rookies, no prior games): the season-to-date rate stands in
    for c in [c for c in cols if c.startswith("pr_") and c not in ("pr_games", "pr_missing")]:
        X[c] = X[c].fillna(X["std_" + c[3:]])
    X["pr_games"] = X["pr_games"].fillna(0)
    return X.fillna(0.0)


# early_stopping=False (Dec 21, 2026): left on "auto", scikit-learn holds out a random tenth of the rows once there are over
# 10,000, so the same data gave a different model every run. Only WR had reached that (12,018 rows): receivers' chance of
# playing moved by up to 7 points between two builds. Always training on every row is as accurate (WR availability error
# 0.2932 against 0.2933 with the random holdout, 2019-2026) and repeats exactly.
HGB = dict(learning_rate=0.05, min_samples_leaf=40, early_stopping=False)


def fit_models(train, variant):
    """Per position: one model per stat (per-game rate over the rest of the season) + availability."""
    models = {}
    for pos in POS:
        t = train[train.position == pos]
        X = feats(t)
        m = {}
        played = t.ros_games > 0
        for s in STATS:
            y = t.loc[played, f"y_{s}"].values
            w = t.loc[played, "ros_games"].values
            if variant.get("hgb"):
                r = HistGradientBoostingRegressor(max_iter=200, **HGB)
                r.fit(X[played], y, sample_weight=w)
            else:
                r = make_pipeline(StandardScaler(), RidgeCV(alphas=np.logspace(-2, 3, 12)))
                r.fit(X[played], y, ridgecv__sample_weight=w)
            m[s] = r
        a = HistGradientBoostingRegressor(max_iter=150, **HGB)
        a.fit(X, (t.ros_games / t.ros_team_games).clip(0, 1))
        m["_avail"] = a
        models[pos] = m
    return models


def predict(models, f, sos, tg, variant):
    out = []
    season = int(f.season.iloc[0])
    rem = tg[(tg.season == season)]
    for pos in POS:
        t = f[f.position == pos].copy()
        if t.empty:
            continue
        X = feats(t)
        m = models[pos]
        for s in STATS:
            t[f"p_{s}"] = np.clip(m[s].predict(X), 0, None) if s not in () else m[s].predict(X)
        t["p_avail"] = np.clip(m["_avail"].predict(X), 0.02, 1)
        # opponent factor per remaining game, averaged over his remaining schedule
        lam = variant.get("sos", 0.0)
        if lam:
            k = int(t.k.iloc[0])
            fac = []
            for team in t.team:
                opps = rem[(rem.team == team) & (rem.week > k) & (rem.week <= LAST_WEEK)].opp
                vals = []
                for o in opps:
                    if (o, pos) in sos.index:
                        r, n = sos.loc[(o, pos)]
                        vals.append(1 + lam * (r - 1) * n / (n + 4))   # 4 games of pull toward 1: hand-set, tested via lam
                    else:
                        vals.append(1.0)
                fac.append(np.mean(vals) if vals else 1.0)
            t["sos"] = fac
        else:
            t["sos"] = 1.0
        stat_df = t[[f"p_{s}" for s in STATS]].copy()
        stat_df.columns = STATS
        stat_df["position"] = pos
        for fmt in SCORING:
            t[f"pred_{fmt}"] = score(stat_df, fmt).values * t.p_avail * t.sos   # per remaining team game
        out.append(t)
    return pd.concat(out)


# ---------------------------------------------------------------- baselines
def baseline_std(train, f):
    """Season-to-date points per game, shrunk toward the position mean by m games (m fit on training seasons), times
    the position's average share of remaining games played (training seasons)."""
    res = f.copy()
    for fmt in SCORING:
        res[f"b1_{fmt}"] = np.nan
    for pos in POS:
        tr = train[train.position == pos]
        av = (tr.ros_games / tr.ros_team_games).mean()
        for fmt in SCORING:
            mu = tr[f"std_pts_{fmt}"].mean()
            y = tr[f"ros_{fmt}"] / tr.ros_team_games
            best, bm = 1e9, 0
            for m in [0, 1, 2, 3, 4, 6, 8]:
                p = (tr.games * tr[f"std_pts_{fmt}"] + m * mu) / (tr.games + m) * av
                e = (p - y).abs().mean()
                if e < best:
                    best, bm = e, m
            idx = res.position == pos
            r = res[idx]
            res.loc[idx, f"b1_{fmt}"] = (r.games * r[f"std_pts_{fmt}"] + bm * mu) / (r.games + bm) * av
    return res


def load_sleeper():
    ids = pd.read_csv(DPCSV, dtype=str)[["sleeper_id", "gsis_id"]].dropna()
    ids = ids[(ids.sleeper_id != "NA") & (ids.gsis_id != "NA")].drop_duplicates("sleeper_id")
    out = []
    for y in range(2022, 2026):
        p = f"{SLDIR}/sleeper-proj-{y}.csv.gz"
        if not os.path.exists(p):
            continue
        s = pd.read_csv(p, dtype={"sleeper_id": str})
        s["season"] = y
        out.append(s)
    s = pd.concat(out).merge(ids, on="sleeper_id", how="inner")
    s["TEP6"] = s.pts_ppr + np.where(s.pos == "TE", 0.5 * s.rec.fillna(0), 0) + 2 * s.pass_td.fillna(0)
    s = s.rename(columns={"pts_ppr": "PPR", "pts_half_ppr": "HALF", "gsis_id": "pid"})
    return s[["pid", "season", "week", "PPR", "HALF", "TEP6"]]


# ---------------------------------------------------------------- evaluation
def pool(f):
    keep = []
    for (season, k, pos), g in f[f.games >= 2].groupby(["season", "k", "position"]):
        keep.append(g.sort_values("std_pts_PPR", ascending=False).head(POOL[pos]))   # per season, cutoff, position
    return pd.concat(keep)


def metrics(d, col, fmt):
    y = d[f"ros_{fmt}"] / d.ros_team_games
    mae = (d[col] - y).abs()
    rho = []
    for _, g in d.groupby(["season", "k", "position"]):
        if len(g) > 5 and g[col].nunique() > 1:
            rho.append(spearmanr(g[col], y.loc[g.index]).correlation)
    return mae, np.nanmean(rho) if rho else np.nan


def boot_diff(d, a, b, fmt, n=5000, seed=7):
    """Season-resampled difference (a minus b) in MAE and in mean within-group Spearman; 95% interval."""
    rng = np.random.default_rng(seed)
    seasons = sorted(d.season.unique())
    y = d[f"ros_{fmt}"] / d.ros_team_games
    err_a, err_b = (d[a] - y).abs(), (d[b] - y).abs()
    grp = {}
    for key, g in d.groupby(["season", "k", "position"]):
        if len(g) > 5:
            ra = spearmanr(g[a], y.loc[g.index]).correlation
            rb = spearmanr(g[b], y.loc[g.index]).correlation
            grp.setdefault(key[0], []).append(ra - rb)
    by_s = {s: (err_a[d.season == s].values, err_b[d.season == s].values) for s in seasons}
    mae_d, rho_d = [], []
    for _ in range(n):
        pick = rng.choice(seasons, size=len(seasons), replace=True)
        ea = np.concatenate([by_s[s][0] for s in pick]); eb = np.concatenate([by_s[s][1] for s in pick])
        mae_d.append(ea.mean() - eb.mean())
        rr = np.concatenate([np.array(grp.get(s, [np.nan])) for s in pick])
        rho_d.append(np.nanmean(rr))
    q = lambda v: [float(np.nanpercentile(v, 2.5)), float(np.nanpercentile(v, 97.5))]
    pt_mae = float(err_a.mean() - err_b.mean())
    pt_rho = float(np.nanmean(np.concatenate([np.array(v) for v in grp.values()]))) if grp else float("nan")
    return {"mae_diff": pt_mae, "mae_ci": q(mae_d), "rho_diff": pt_rho, "rho_ci": q(rho_d)}


def main():
    if len(sys.argv) > 5 and sys.argv[5] == "--eval-only":
        return evaluate(pd.read_csv(f"{OUT}/preds.csv.gz"))
    df, tg = load()
    frames = {(s, k): cutoff_frame(df, tg, s, k) for s in range(2016, 2026) for k in CUTOFFS}
    sos = {(s, k): sos_table(df, tg, s, k) for s in range(2016, 2026) for k in CUTOFFS}
    sl = load_sleeper()
    variants = {"ridge": {}, "ridge_sos": {"sos": 0.5}, "ridge_sos_full": {"sos": 1.0}, "hgb": {"hgb": True}}
    preds = {v: [] for v in variants}
    for S in TEST:
        train = pd.concat([frames[(s, k)] for s in range(2016, S) for k in CUTOFFS])
        test = [frames[(S, k)] for k in CUTOFFS]
        for v, opt in variants.items():
            models = fit_models(train, opt)
            for k, f in zip(CUTOFFS, test):
                p = predict(models, f, sos[(S, k)], tg, opt)
                p = baseline_std(train, p) if v == "ridge" else p
                preds[v].append(p)
        print(f"season {S} done", flush=True)
    base = pd.concat(preds["ridge"])
    for v in variants:
        if v == "ridge":
            continue
        pv = pd.concat(preds[v]).set_index(["pid", "season", "k"])
        for fmt in SCORING:
            base[f"pred_{fmt}_{v}"] = base.set_index(["pid", "season", "k"]).index.map(pv[f"pred_{fmt}"])
    # Sleeper: remaining weeks of its weekly projections, per remaining team game
    sl_sum = []
    for (S, k), _ in frames.items():
        if S < 2022:
            continue
        x = sl[(sl.season == S) & (sl.week > k) & (sl.week <= LAST_WEEK)].groupby("pid")[["PPR", "HALF", "TEP6"]].sum()
        x["season"], x["k"] = S, k
        sl_sum.append(x.reset_index())
    sl_sum = pd.concat(sl_sum).rename(columns={"PPR": "sl_PPR", "HALF": "sl_HALF", "TEP6": "sl_TEP6"})
    base["k"] = base.k.astype(int)
    sl_sum["k"] = sl_sum.k.astype(int)
    base = base.merge(sl_sum, on=["pid", "season", "k"], how="left")
    base.to_csv(f"{OUT}/preds.csv.gz", index=False)
    return evaluate(base)


def evaluate(base):
    for fmt in SCORING:
        base[f"sl_{fmt}"] = base[f"sl_{fmt}"] / base.ros_team_games
    ev = pool(base)
    ev.to_csv(f"{OUT}/eval_rows.csv.gz", index=False)

    res = {"pool": POOL, "test_seasons": TEST, "cutoffs": CUTOFFS, "rows": int(len(ev)), "by_format": {}}
    lines = ["# ROS lab results", "", f"Rows: {len(ev)} player-cutoffs, test seasons {TEST[0]}-{TEST[-1]}, cutoffs {CUTOFFS}.", ""]
    for fmt in SCORING:
        res["by_format"][fmt] = {}
        lines += [f"## {fmt}", "", "| Position | Model | MAE (pts per remaining team game) | Spearman |", "|---|---|---|---|"]
        for pos in POS:
            d = ev[ev.position == pos]
            r = {}
            for name, col in [("ours (ridge)", f"pred_{fmt}"), ("ours + SOS 0.5", f"pred_{fmt}_ridge_sos"),
                              ("ours + SOS 1.0", f"pred_{fmt}_ridge_sos_full"), ("ours (boosting)", f"pred_{fmt}_hgb"),
                              ("season-to-date PPG", f"b1_{fmt}")]:
                mae, rho = metrics(d, col, fmt)
                r[name] = {"mae": float(mae.mean()), "rho": float(rho)}
                lines.append(f"| {pos} | {name} | {mae.mean():.3f} | {rho:.3f} |")
            res["by_format"][fmt][pos] = r
        lines.append("")
    # head-to-head vs Sleeper, 2022-2025, rows Sleeper projected
    lines += ["## Against Sleeper's projections added up (2022-2025)", "",
              "Sleeper's archived projection for each week was made close to that week (it already knew that week's injuries), so it",
              "has information our cutoff model doesn't. The comparison is tilted toward Sleeper.", ""]
    res["vs_sleeper"] = {}
    for fmt in SCORING:
        lines += [f"### {fmt}", "", "| Position | n | ours MAE | Sleeper MAE | STD MAE | ours rho | Sleeper rho | STD rho | blend w | blend MAE | blend rho |", "|---|---|---|---|---|---|---|---|---|---|---|"]
        res["vs_sleeper"][fmt] = {}
        for pos in POS:
            d = ev[(ev.position == pos) & (ev.season >= 2022) & ev[f"sl_{fmt}"].notna()].copy()
            # blend weight on ours, chosen leave-one-season-out
            d["blend"] = np.nan
            for S in sorted(d.season.unique()):
                tr, te = d[d.season != S], d[d.season == S]
                y = tr[f"ros_{fmt}"] / tr.ros_team_games
                ws = np.linspace(0, 1, 21)
                errs = [((w * tr[f"pred_{fmt}"] + (1 - w) * tr[f"sl_{fmt}"]) - y).abs().mean() for w in ws]
                w = ws[int(np.argmin(errs))]
                d.loc[te.index, "blend"] = w * te[f"pred_{fmt}"] + (1 - w) * te[f"sl_{fmt}"]
            y = d[f"ros_{fmt}"] / d.ros_team_games
            ws = np.linspace(0, 1, 21)
            wall = ws[int(np.argmin([((w * d[f"pred_{fmt}"] + (1 - w) * d[f"sl_{fmt}"]) - y).abs().mean() for w in ws]))]
            row = {"n": int(len(d)), "w_all": float(wall)}
            for name, col in [("ours", f"pred_{fmt}"), ("sleeper", f"sl_{fmt}"), ("std", f"b1_{fmt}"), ("blend", "blend")]:
                mae, rho = metrics(d, col, fmt)
                row[name] = {"mae": float(mae.mean()), "rho": float(rho)}
            row["blend_vs_sleeper"] = boot_diff(d, "blend", f"sl_{fmt}", fmt)
            row["blend_vs_std"] = boot_diff(d, "blend", f"b1_{fmt}", fmt)
            row["ours_vs_sleeper"] = boot_diff(d, f"pred_{fmt}", f"sl_{fmt}", fmt)
            res["vs_sleeper"][fmt][pos] = row
            lines.append(f"| {pos} | {row['n']} | {row['ours']['mae']:.3f} | {row['sleeper']['mae']:.3f} | {row['std']['mae']:.3f} | "
                         f"{row['ours']['rho']:.3f} | {row['sleeper']['rho']:.3f} | {row['std']['rho']:.3f} | {wall:.2f} | "
                         f"{row['blend']['mae']:.3f} | {row['blend']['rho']:.3f} |")
        lines.append("")
    # ours vs season-to-date, all test seasons, with intervals
    res["vs_std_all"] = {}
    lines += ["## Ours vs season-to-date PPG, 2018-2025 (season-resampled 95% intervals; negative MAE / positive rho = ours better)", ""]
    for fmt in SCORING:
        res["vs_std_all"][fmt] = {}
        for pos in POS:
            d = ev[ev.position == pos]
            b = boot_diff(d, f"pred_{fmt}", f"b1_{fmt}", fmt)
            res["vs_std_all"][fmt][pos] = b
            lines.append(f"- {fmt} {pos}: MAE {b['mae_diff']:+.3f} [{b['mae_ci'][0]:+.3f}, {b['mae_ci'][1]:+.3f}], "
                         f"rho {b['rho_diff']:+.3f} [{b['rho_ci'][0]:+.3f}, {b['rho_ci'][1]:+.3f}]")
    json.dump(res, open(f"{OUT}/results.json", "w"), indent=1)
    open(f"{OUT}/RESULTS.md", "w").write("\n".join(lines) + "\n")
    print("\n".join(lines))


if __name__ == "__main__":
    DATA, SLDIR, DPCSV, OUT = sys.argv[1:5]
    os.makedirs(OUT, exist_ok=True)
    main()
