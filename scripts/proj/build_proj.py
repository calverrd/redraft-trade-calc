#!/usr/bin/env python3
"""Weekly player projections -> data/proj.json

Our half of the site's weekly projection. The page blends it with Sleeper's own projection (fetched live) in each
league's scoring. Backtest (scripts/proj/README.md): on 2026 weeks 1-12, the blend averaged a 4.65 PPR-point miss
per player-week vs Sleeper 4.70, ours 4.81, a shrunk average 4.96.

Model: per position (TEs trained with every position, which helped them), 50/50 ridge + gradient boosting on
leak-free features from games before the target week:
  past scoring (last game, last 3 / 4, season to date, prior season, recency-weighted across seasons, xFP),
  usage (snap %, target / carry / air-yard share), Vegas (implied team total, opponent implied total, spread,
  game total), opponent points allowed to the position, teammates out (vacated target / carry share), and the
  player's own Questionable tag.
Targets: PPR points; for QBs also 6-point passing TD scoring.
Late news (patch 106): a player Questionable on the final injury report whom Sleeper lists Out / Doubtful / IR / Sus at
run time counts as out (no projection; his teammates get his share). The Sunday runs after inactives post use this.

Usage: python scripts/proj/build_proj.py RAW_DIR data/proj.json   (downloads nflverse files into RAW_DIR)
  PROJ_SLEEPER_PLAYERS=<file>: read Sleeper's players file from disk (tests); PROJ_LOCAL_IDS=1: keep a saved id file.
"""
from __future__ import annotations

import json
import os
import sys
import time
import urllib.request
from datetime import datetime, timezone

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.impute import SimpleImputer
from sklearn.linear_model import Ridge
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

RAW, OUT = sys.argv[1], sys.argv[2]
REL = "https://github.com/nflverse/nflverse-data/releases/download"
URL = {
    "stats": lambda y: f"{REL}/stats_player/stats_player_week_{y}.csv",
    "snaps": lambda y: f"{REL}/snap_counts/snap_counts_{y}.csv",
    "ep": lambda y: f"https://github.com/ffverse/ffopportunity/releases/download/latest-data/ep_weekly_{y}.csv",
    "inj": lambda y: f"{REL}/injuries/injuries_{y}.csv",
}
GAMES_URL = f"{REL}/schedules/games.csv"
IDS_URL = "https://raw.githubusercontent.com/dynastyprocess/data/master/files/db_playerids.csv"
POS = ["QB", "RB", "WR", "TE"]
FIRST_TRAIN = 2013   # NUMBERS.md N1: the earliest season every input covers (snap counts start 2013); Stage 2.5 lab, Dec 17
# Post-Week 18 bundle (staged on swarm/dec-updates; Stage 2.5 lab on swarm/proj-lab, scripts/backtests/proj_ablation_lab/):
# each change is applied only at the position where it passed on our number and on the blend. PROJ_BUNDLE_OFF=1 turns
# both off (the before/after check; NUMBERS N128-N131).
BUNDLE_ON = not os.environ.get("PROJ_BUNDLE_OFF")
TE_SPLIT = BUNDLE_ON   # NUMBERS N128: TEs fit receiving points and the rest apart, summed (C_comp_split)
RB_TIER = BUNDLE_ON    # NUMBERS N129: RBs get vacated usage x depth tier (E2_vacated_x_tier)
TIER_T, TIER_C = 2, 1  # NUMBERS N130: tier = a top-2 target share / the top carry share on his team, last 4 games
RANGES_ON = BUNDLE_ON and not os.environ.get("PROJ_RANGES_OFF")   # NUMBERS N137: P20 / P50 / P80 ranges (ranges.py)
# POS_PRIOR stands in for last season's PPG when a player has none (rookies, a lost season); baseline_ppr pulls
# toward it. Hand-set Dec 4 2026 with this builder, never fit or tested: NUMBERS.md P1, descriptive check in
# scripts/backtests/priors_check/. The .fillna(8.0) below is never reached (only these four positions are kept).
POS_PRIOR = {"QB": 15.5, "RB": 8.5, "WR": 8.5, "TE": 6.5}
BLEND = {"QB": 0.6, "RB": 0.25, "WR": 0.3, "TE": 0.45}   # our share of the blend (rest = Sleeper), fit on 2025
os.makedirs(RAW, exist_ok=True)


def get(url, name, optional=False, fresh=False):
    path = os.path.join(RAW, name)
    if os.path.exists(path) and os.path.getsize(path) > 100 and not fresh:
        return path
    for a in range(4):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "dynasty-trade-calc-proj"})
            with urllib.request.urlopen(req, timeout=180) as r, open(path, "wb") as f:
                f.write(r.read())
            return path
        except Exception as e:  # noqa: BLE001
            if a == 3:
                if optional:
                    print(f"  [skip] {name}: {e}")
                    return None
                raise
            time.sleep(5 * (a + 1))


def read(kind, y, cur):
    p = get(URL[kind](y), f"{kind}_{y}.csv", optional=True, fresh=(y == cur))
    if not p:
        return None
    d = pd.read_csv(p, low_memory=False)
    return d if len(d) else None


SLEEPER_PLAYERS = "https://api.sleeper.app/v1/players/nfl"
RULED_OUT = ("Out", "Doubtful", "IR", "PUP", "Sus")   # Sleeper statuses that mean he won't play this week
SL_STATUS: dict[str, str] = {}       # gsis id -> Sleeper's injury status right now (empty dict if the download failed)
SL_STATUS_SID: dict[str, str] = {}   # Sleeper id -> the same, for the projlog snapshot
late_out: list[str] = []             # gsis ids ruled out after the report (filled in main)


def sleeper_statuses(ids):
    """Sleeper's live injury status for every player (one download of the players file per run). Read the way
    scripts/update-ktc.mjs reads it for depth.json: injury_status, else "IR" when status says injured reserve / PUP.
    PROJ_SLEEPER_PLAYERS=<file> reads a saved copy instead (tests). On any failure the run goes on without it."""
    try:
        if os.environ.get("PROJ_SLEEPER_PLAYERS"):
            pl = json.load(open(os.environ["PROJ_SLEEPER_PLAYERS"]))
        else:
            req = urllib.request.Request(SLEEPER_PLAYERS, headers={"User-Agent": "dynasty-trade-calc-proj"})
            with urllib.request.urlopen(req, timeout=120) as r:
                pl = json.loads(r.read())
    except Exception as e:  # noqa: BLE001
        print(f"  Sleeper players file not available ({e}); report statuses only")
        return
    m = ids[["sleeper_id", "gsis_id"]].dropna().assign(sid=lambda d: pd.to_numeric(d.sleeper_id, errors="coerce")).dropna(subset=["sid"])
    g_by_sid = dict(zip(m.sid.astype(int).astype(str), m.gsis_id.astype(str)))
    for sid, p in (pl.items() if isinstance(pl, dict) else []):
        if not isinstance(p, dict) or p.get("position") not in POS:
            continue
        st = p.get("injury_status") or ("IR" if "injured reserve" in str(p.get("status") or "").lower()
                                        or "physically unable" in str(p.get("status") or "").lower() else "")
        SL_STATUS_SID[str(sid)] = st
        g = g_by_sid.get(str(sid)) or str(p.get("gsis_id") or "").strip()
        if g:
            SL_STATUS[g] = st
    print(f"  Sleeper statuses: {len(SL_STATUS_SID)} players, {sum(1 for v in SL_STATUS_SID.values() if v)} with a status")


def num(df, cols):
    for c in cols:
        if c in df.columns:
            return pd.to_numeric(df[c], errors="coerce").fillna(0.0)
    return pd.Series(0.0, index=df.index)


def write_json_atomic(path, obj):
    """(Dec 17, swarm Pass 2 Batch A) temp file -> re-read -> replace, so a run that dies mid-write can't leave a cut-off
    data/proj.json or projlog file for the page (before: written in place)."""
    tmp = path + ".tmp"
    with open(tmp, "w") as fh:
        json.dump(obj, fh, separators=(",", ":"), allow_nan=False)
    with open(tmp) as fh:
        json.load(fh)
    os.replace(tmp, path)


# (Dec 17, swarm Pass 2 Batch A; NUMBERS N119) Feb-Aug, the months the workflows' crons skip: a hand-started run there
# would project next season's Week 1 from a schedule with no game played yet and overwrite this season's file. Such a run
# writes nothing unless PROJ_OFFSEASON=1.
OFFSEASON_MONTHS = range(2, 9)
def offseason_skip(g_cur):
    return (datetime.now(timezone.utc).month in OFFSEASON_MONTHS and not g_cur.home_score.notna().any()
            and not os.environ.get("PROJ_OFFSEASON"))


def main():
    games = pd.read_csv(get(GAMES_URL, "games.csv", fresh=True), low_memory=False)
    games = games[games.game_type == "REG"].copy()
    cur = int(games.season.max())
    g_cur = games[games.season == cur]
    if offseason_skip(g_cur):
        print(f"Offseason ({cur} schedule, no game played): nothing written (PROJ_OFFSEASON=1 to build anyway)")
        return
    unplayed = g_cur[g_cur.home_score.isna()]
    if unplayed.empty:
        print("Regular season over; nothing to project.")
        return
    wk = int(unplayed.week.min())
    todo = unplayed[unplayed.week == wk]
    teams_todo = set(todo.home_team) | set(todo.away_team)
    seasons = list(range(FIRST_TRAIN - 1, cur + 1))
    print(f"Projecting {cur} week {wk} ({len(todo)} games not yet played)")

    stats = pd.concat([d for y in seasons if (d := read("stats", y, cur)) is not None], ignore_index=True)
    if "season_type" in stats.columns:
        stats = stats[stats.season_type == "REG"]
    stats = stats[stats.position.isin(POS)].copy()
    tcol = next(c for c in ["team", "recent_team"] if c in stats.columns)
    stats["team"] = stats[tcol].astype(str)
    stats = stats[~((stats.season == cur) & (stats.week >= wk))]   # partial target-week rows (Thursday games) out
    s = stats
    s["pass_yd"] = num(s, ["passing_yards"]); s["pass_td"] = num(s, ["passing_tds"])
    s["pass_int"] = num(s, ["passing_interceptions", "interceptions"]); s["attempts"] = num(s, ["attempts"])
    s["carries"] = num(s, ["carries"]); s["rush_yd"] = num(s, ["rushing_yards"]); s["rush_td"] = num(s, ["rushing_tds"])
    s["targets"] = num(s, ["targets"]); s["air_yards"] = num(s, ["receiving_air_yards"])
    s["target_share"] = num(s, ["target_share"]); s["wopr"] = num(s, ["wopr"])
    s["fl"] = num(s, ["rushing_fumbles_lost"]) + num(s, ["receiving_fumbles_lost"]) + num(s, ["sack_fumbles_lost"])
    s["ppr"] = num(s, ["fantasy_points_ppr"])
    s["qb6"] = s.pass_yd * 0.04 + s.pass_td * 6 - s.pass_int * 4 + s.rush_yd * 0.1 + s.rush_td * 6 - s.fl * 2
    # PPR components, which sum exactly to ppr (the Stage 2.5 lab's definitions): receiving, rushing, the rest
    # (passing, 2-pt conversions, fumbles). Their lags feed the TE split (TE_SPLIT).
    s["c_rec"] = num(s, ["receptions"]) + 0.1 * num(s, ["receiving_yards"]) + 6 * num(s, ["receiving_tds"])
    s["c_rush"] = 0.1 * s.rush_yd + 6 * s.rush_td
    s["c_rest"] = s.ppr - s.c_rec - s.c_rush
    s["fut"] = 0

    # target-week rows: everyone who played in the last 4 weeks for a team that still plays this week
    # (the 4 weeks: NUMBERS.md N3, no reason on record, rework R3)
    recent = s[(s.season == cur) & (s.week >= wk - 4)].sort_values("week").groupby("player_id").tail(1)
    if wk <= 2:   # early season: last season's players too
        prev = s[s.season == cur - 1].sort_values("week").groupby("player_id").tail(1)
        recent = pd.concat([recent, prev[~prev.player_id.isin(recent.player_id)]])
    fut = recent[["player_id", "player_display_name", "position", "team"]].copy() if "player_display_name" in recent else recent[["player_id", "position", "team"]].copy()
    fut = fut[fut.team.isin(teams_todo)]
    fut["season"], fut["week"], fut["fut"] = cur, wk, 1
    df = pd.concat([s, fut], ignore_index=True)
    for c in ["pass_yd", "pass_td", "pass_int", "attempts", "carries", "rush_yd", "rush_td", "targets", "air_yards",
              "target_share", "wopr", "fl"]:
        df[c] = df[c].fillna(0.0)
    df["season"] = df.season.astype(int); df["week"] = df.week.astype(int); df["player_id"] = df.player_id.astype(str)

    # xFP
    ep = [d for y in seasons if (d := read("ep", y, cur)) is not None]
    if ep:
        ep = pd.concat(ep, ignore_index=True)
        xc = "total_fantasy_points_exp" if "total_fantasy_points_exp" in ep.columns else None
        ep["xfp"] = pd.to_numeric(ep[xc], errors="coerce") if xc else 0.0
        ep = ep[["season", "week", "player_id", "xfp"]].dropna(subset=["player_id"])
        ep["season"] = pd.to_numeric(ep.season).astype(int); ep["week"] = pd.to_numeric(ep.week).astype(int)
        ep["player_id"] = ep.player_id.astype(str)
        df = df.merge(ep.drop_duplicates(["season", "week", "player_id"]), on=["season", "week", "player_id"], how="left")
    else:
        df["xfp"] = np.nan
    df["xfp"] = df.xfp.fillna(df.ppr)

    # schedule / Vegas
    sc = games[games.season.isin(seasons)]
    hm = pd.DataFrame({"season": sc.season, "week": sc.week, "team": sc.home_team, "opp": sc.away_team,
                       "is_home": 1.0, "team_spread": sc.spread_line, "total_line": sc.total_line, "roof": sc.roof})
    aw = pd.DataFrame({"season": sc.season, "week": sc.week, "team": sc.away_team, "opp": sc.home_team,
                       "is_home": 0.0, "team_spread": -sc.spread_line, "total_line": sc.total_line, "roof": sc.roof})
    ts = pd.concat([hm, aw]).drop_duplicates(["season", "week", "team"])
    ts["is_dome"] = ts.roof.isin(["dome", "closed"]).astype(float)
    ts["implied_team_total"] = (ts.total_line + ts.team_spread) / 2
    ts["opp_implied"] = ts.total_line - ts.implied_team_total
    df = df.merge(ts.drop(columns="roof"), on=["season", "week", "team"], how="left")

    # snaps
    ids = pd.read_csv(get(IDS_URL, "db_playerids.csv", fresh=os.environ.get("PROJ_LOCAL_IDS") is None), low_memory=False)
    sleeper_statuses(ids)
    pfr = ids[["pfr_id", "gsis_id"]].dropna().drop_duplicates("pfr_id")
    sn = [d for y in seasons if (d := read("snaps", y, cur)) is not None]
    sn = pd.concat(sn, ignore_index=True)
    sn = sn[sn.game_type == "REG"].merge(pfr, left_on="pfr_player_id", right_on="pfr_id")
    sn = sn.groupby(["season", "week", "gsis_id"], as_index=False)["offense_pct"].max().rename(columns={"gsis_id": "player_id"})
    df = df.merge(sn, on=["season", "week", "player_id"], how="left")
    df["snap"] = df.offense_pct.fillna(0.0)

    tc = df.groupby(["season", "week", "team"])["carries"].transform("sum").replace(0, np.nan)
    df["carry_share"] = (df.carries / tc).fillna(0.0)
    ta = df.groupby(["season", "week", "team"])["air_yards"].transform(lambda x: x.clip(lower=0).sum()).replace(0, np.nan)
    df["ay_share"] = (df.air_yards.clip(lower=0) / ta).fillna(0.0)

    df = df.sort_values(["player_id", "season", "week"]).reset_index(drop=True)
    py = df[df.fut == 0].groupby(["player_id", "season"], as_index=False).agg(
        prior_yr_ppr=("ppr", "mean"), prior_yr_xfp=("xfp", "mean"), prior_yr_games=("week", "count"))
    py["season"] += 1
    df = df.merge(py, on=["player_id", "season"], how="left")
    g = df.groupby(["player_id", "season"], sort=False)
    df["games_played_std"] = g.cumcount()
    # range inputs (ranges.py; the lab's panel): spread of his earlier games this season, and the share of his points
    # from touchdowns so far (6 a rushing / receiving TD, 4 a passing TD), both from weeks before the game
    df["ppr_sd"] = g["ppr"].transform(lambda x: x.shift(1).expanding().std())
    _td = 6 * (df.rush_td.fillna(0) + num(df, ["receiving_tds"])) + 4 * df.pass_td.fillna(0)
    _cum_td = _td.groupby([df.player_id, df.season]).transform(lambda x: x.shift(1).cumsum())
    _cum_pts = g["ppr"].transform(lambda x: x.shift(1).cumsum())
    df["td_dep"] = np.where(_cum_pts > 0, _cum_td / _cum_pts, np.nan)
    key = [df.player_id, df.season]
    for c in ["ppr", "xfp", "targets", "target_share", "carries", "carry_share", "attempts", "air_yards", "wopr",
              "qb6", "snap", "ay_share"]:
        sh = g[c].shift(1)
        # window lengths (last 3 / 4, season, recency half-life 4, career last 6): NUMBERS.md N2, never compared (R2)
        df[f"{c}_l4"] = sh.groupby(key).transform(lambda x: x.rolling(4, min_periods=1).mean())
        df[f"{c}_std"] = sh.groupby(key).transform(lambda x: x.expanding(min_periods=1).mean())
        df[f"{c}_l3"] = sh.groupby(key).transform(lambda x: x.rolling(3, min_periods=1).mean())
        df[f"{c}_ew"] = df.groupby("player_id")[c].transform(lambda x: x.shift(1).ewm(halflife=4, min_periods=1).mean())
    pg = df.groupby("player_id", sort=False)
    df["ppr_career_l6"] = pg["ppr"].shift(1).groupby(df.player_id).transform(lambda x: x.rolling(6, min_periods=1).mean())
    df["xfp_career_l6"] = pg["xfp"].shift(1).groupby(df.player_id).transform(lambda x: x.rolling(6, min_periods=1).mean())
    df["last_ppr"] = g["ppr"].shift(1)
    # component lags for the TE split: last 4 and season to date, the same shift-within-season pattern as above
    for c in ["c_rec", "c_rush", "c_rest"]:
        sh = g[c].shift(1)
        df[f"{c}_l4"] = sh.groupby(key).transform(lambda x: x.rolling(4, min_periods=1).mean())
        df[f"{c}_std"] = sh.groupby(key).transform(lambda x: x.expanding(min_periods=1).mean())
    prior = df.position.map(POS_PRIOR).fillna(8.0)
    anchor = df.prior_yr_ppr.fillna(prior)
    w = df.games_played_std / (df.games_played_std + 4.0)   # 4 games of weight: hand-set, not tested (NUMBERS.md P2)
    df["baseline_ppr"] = w * df.ppr_std.fillna(anchor) + (1 - w) * anchor

    # opponent points allowed to the position, before this week (shrunk)
    ow = df[df.fut == 0].groupby(["season", "week", "opp", "position"], as_index=False)["ppr"].sum()
    lg = ow.groupby(["season", "week", "position"])["ppr"].transform("mean")
    ow["raw"] = ow.ppr - lg
    ow = ow.sort_values(["season", "opp", "position", "week"])
    og = ow.groupby(["season", "opp", "position"], sort=False)
    ow["n"] = og.cumcount() + 1
    ow["cum"] = og["raw"].cumsum()
    # edge known going into the NEXT game: cum through this week / (n + 4); carried forward by merge_asof
    # (the 4: hand-set, not tested; NUMBERS.md P3)
    ow["sched_edge"] = ow.cum / (ow.n + 4.0)
    q = df[["season", "week", "opp", "position"]].drop_duplicates().dropna()
    q = q.sort_values("week")
    ow2 = ow[["season", "week", "opp", "position", "sched_edge"]].sort_values("week")
    ow2 = ow2.assign(week=ow2.week + 0.5)   # strictly before
    m = pd.merge_asof(q.assign(week=q.week.astype(float)), ow2, on="week", by=["season", "opp", "position"], direction="backward")
    m["week"] = m.week.astype(int)
    df = df.merge(m, on=["season", "week", "opp", "position"], how="left")
    df["sched_edge"] = df.sched_edge.fillna(0.0)

    # injuries: teammates Out/Doubtful (their season shares), own Questionable
    inj = [d for y in seasons if (d := read("inj", y, cur)) is not None]
    df["vacated_target_share"] = 0.0; df["vacated_carry_share"] = 0.0; df["questionable"] = 0.0
    if inj:
        inj = pd.concat(inj, ignore_index=True)
        inj = inj.dropna(subset=["season", "week", "gsis_id"])
        inj["season"] = pd.to_numeric(inj.season).astype(int); inj["week"] = pd.to_numeric(inj.week).astype(int)
        inj["player_id"] = inj.gsis_id.astype(str)
        out = inj[inj.report_status.isin(["Out", "Doubtful"])][["season", "week", "player_id"]].drop_duplicates()
        # (Dec 10, patch 106; Fable's inactives lab) late news: a player Questionable on the final report whom Sleeper
        # now lists Out / Doubtful / IR / Sus (Saturday downgrades, Sunday inactives) counts as out this week, so his
        # teammates get his share and he gets no projection. Questionable players only: adding every absent player
        # (injured reserve, releases, healthy scratches) made the live model project 0.32 too high across the board.
        qcur = inj[(inj.season == cur) & (inj.week == wk) & (inj.report_status == "Questionable")].player_id.unique()
        late = sorted(g for g in qcur if SL_STATUS.get(g, "").startswith(RULED_OUT))
        if late:
            out = pd.concat([out, pd.DataFrame({"season": cur, "week": wk, "player_id": late})], ignore_index=True).drop_duplicates()
        late_out[:] = late
        print(f"  Questionable on the report, ruled out on Sleeper now: {len(late)}" + (f" ({', '.join(late)})" if late else ""))
        # his latest real game before that week; only teammates who played in the last 3 weeks count (a player out
        # longer has had his targets absorbed into teammates' recent shares already; tested: MAE -0.003, n.s.)
        hist = df[df.fut == 0][["season", "week", "player_id", "team", "target_share_std", "carry_share_std"]].assign(lastw=lambda x: x.week).sort_values("week")
        iv = pd.merge_asof(out.sort_values("week"), hist, on="week", by=["season", "player_id"], direction="backward").dropna(subset=["team"])
        iv = iv[iv.week - iv.lastw <= 3]
        vac = iv.groupby(["season", "week", "team"], as_index=False)[["target_share_std", "carry_share_std"]].sum()
        vac.columns = ["season", "week", "team", "vts", "vcs"]
        df = df.merge(vac, on=["season", "week", "team"], how="left")
        df["vacated_target_share"] = df.vts.fillna(0.0); df["vacated_carry_share"] = df.vcs.fillna(0.0)
        qq = inj.assign(q=(inj.report_status == "Questionable").astype(float)).groupby(["season", "week", "player_id"], as_index=False)["q"].max()
        df = df.merge(qq, on=["season", "week", "player_id"], how="left")
        df["questionable"] = df.q.fillna(0.0)
        # anyone ruled Out / Doubtful for the target week gets no projection (late_out is in `out` already)
        out_now = set(out[(out.season == cur) & (out.week == wk)].player_id)
        df = df[~((df.fut == 1) & df.player_id.isin(out_now))]

    # RB depth tier (RB_TIER): his rank on his team that week by last-4 target share and carry share, among the
    # players who played (past weeks) or are projected (the target week), every position counted; the lab's ranking
    played_or_fut = (df.fut == 1) | (df.attempts + df.carries + df.targets > 0) | (df.ppr.fillna(0) != 0)
    rk_by = [df.season, df.week, df.team]
    rk_t = df.target_share_l4.where(played_or_fut).groupby(rk_by).rank(ascending=False, method="first")
    rk_c = df.carry_share_l4.where(played_or_fut).groupby(rk_by).rank(ascending=False, method="first")
    df["tier_t"] = (rk_t <= TIER_T).astype(float); df["tier_c"] = (rk_c <= TIER_C).astype(float)
    df["vts_x_tier"] = df.vacated_target_share * df.tier_t; df["vcs_x_tier"] = df.vacated_carry_share * df.tier_c
    F_COMP = [f"{c}_{h}" for c in ("c_rec", "c_rush", "c_rest") for h in ("l4", "std")]
    F_TIER = ["vts_x_tier", "vcs_x_tier", "tier_t", "tier_c"]

    F = ["baseline_ppr", "ppr_l4", "ppr_std", "ppr_career_l6", "xfp_l4", "xfp_std", "xfp_career_l6", "prior_yr_ppr",
         "prior_yr_xfp", "prior_yr_games", "games_played_std", "targets_l4", "targets_std", "target_share_l4",
         "target_share_std", "carries_l4", "carries_std", "carry_share_l4", "attempts_l4", "air_yards_l4", "wopr_l4",
         "implied_team_total", "team_spread", "total_line", "is_home", "is_dome", "sched_edge",
         "vacated_target_share", "vacated_carry_share",
         "snap_l3", "snap_l4", "snap_std", "ay_share_l4", "ay_share_std", "ppr_l3", "xfp_l3", "ppr_ew", "xfp_ew",
         "snap_ew", "target_share_ew", "carry_share_ew", "ay_share_ew", "last_ppr", "opp_implied", "questionable"]
    for p in ["QB", "RB", "WR"]:
        df[f"is{p}"] = (df.position == p).astype(float)
    played = (df.attempts + df.carries + df.targets > 0) | (df.ppr != 0)
    train = df[(df.fut == 0) & played & df.implied_team_total.notna() & (df.season >= FIRST_TRAIN)]
    test = df[(df.fut == 1) & df.implied_team_total.notna()].copy()

    # fit settings and the 50/50 average: NUMBERS.md N5 (bigger boosting and boosting alone were tried; the rest wasn't, R4)
    def fit(tr, te, feats, y):
        r = make_pipeline(SimpleImputer(strategy="median"), StandardScaler(), Ridge(alpha=50.0))
        h = HistGradientBoostingRegressor(max_depth=4, learning_rate=0.04, max_iter=300, min_samples_leaf=40,
                                          l2_regularization=5.0, random_state=42)
        r.fit(tr[feats], tr[y]); h.fit(tr[feats], tr[y])
        return 0.5 * r.predict(te[feats]) + 0.5 * h.predict(te[feats])

    def predict_ppr(trn, tst):
        """The PPR projection recipe, per position (the live number and the range history both use it)."""
        out = pd.Series(np.nan, index=tst.index)
        for p in POS:
            te = tst.position == p
            if not te.any():
                continue
            if p == "TE" and TE_SPLIT:
                # receiving points and everything else fit apart (both trained on every position, as TEs are), summed
                fe = F + F_COMP + ["isQB", "isRB", "isWR"]
                out[te] = (fit(trn, tst[te], fe, "c_rec")
                           + fit(trn.assign(c_rushrest=trn.ppr - trn.c_rec), tst[te], fe, "c_rushrest"))
            elif p == "TE":
                out[te] = fit(trn, tst[te], F + ["isQB", "isRB", "isWR"], "ppr")
            else:
                tr = trn[trn.position == p]
                out[te] = fit(tr, tst[te], F + (F_TIER if p == "RB" and RB_TIER else []), "ppr")
        return out.clip(lower=0)

    test["proj"] = predict_ppr(train, test); test["proj6"] = np.nan
    qb = test.position == "QB"
    if qb.any():
        test.loc[qb, "proj6"] = fit(train[train.position == "QB"], test[qb], F, "qb6")
    test["proj6"] = test.proj6.clip(lower=0)   # (Dec 17, swarm Pass 2 Batch A) the same floor as proj; qb6 itself (L157) unchanged

    # (post-Week 18 bundle) WR rain, scripts/proj/weather.py: off by default. PROJ_WEATHER_LOG=folder writes a shadow log
    # (each game's weather / roof tags, each WR before and after); PROJ_WEATHER_WR=1 also applies it (NUMBERS N133).
    # Any failure leaves the projections as they are.
    wx_dir, wx_apply = os.environ.get("PROJ_WEATHER_LOG"), bool(os.environ.get("PROJ_WEATHER_WR"))
    wx_meta = None   # for the page's badge: when the weather was checked and whether it moved any projection
    if wx_dir or wx_apply:
        try:
            import weather
            tags = weather.game_tags(todo, games)
            is_wr = test.position == "WR"
            mult = test.team.map(lambda t: weather.wr_multiplier(tags.get(t, {}))).where(is_wr, 1.0).astype(float)
            base_wr = test.proj.copy()
            if wx_apply:
                test["proj"] = test.proj * mult
            moved = int((is_wr & (mult != 1.0)).sum())
            print(f"  weather: {len(tags) // 2} games tagged, {moved} WRs with a rain term, applied={wx_apply}")
            wx_meta = {"built": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "applied": wx_apply, "wr_moved": moved if wx_apply else 0}
            if wx_dir:
                os.makedirs(wx_dir, exist_ok=True)
                name = "player_display_name" if "player_display_name" in test.columns else "player_id"
                rows = [[r.player_id, getattr(r, name), r.team, round(float(b), 2), round(float(b * m), 2)]
                        for r, b, m in zip(test[is_wr].itertuples(), base_wr[is_wr], mult[is_wr])]
                games_out = {f"{t['away']}@{t['home']}": {k: v for k, v in t.items() if k != "road_in_dome"}
                             for t in tags.values()}
                path = os.path.join(wx_dir, f"{cur}-w{wk}.json")
                try:
                    prev = json.load(open(path)) if os.path.exists(path) else None
                except ValueError:
                    prev = None
                write_json_atomic(path, weather.merge_log(prev, {   # per-game upsert: earlier pre-kickoff snapshots stay
                    "season": cur, "week": wk, "built": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
                    "shadow_only": not wx_apply, "b_wr": weather.B_WR, "games": games_out,
                    "wr_cols": ["player_id", "name", "team", "base", "with_rain"], "wr": rows}))
        except Exception as e:
            print(f"  weather: skipped ({type(e).__name__}: {str(e)[:200]}); projections unchanged")

    sl = ids[["gsis_id", "sleeper_id"]].dropna().drop_duplicates("gsis_id")
    sl["sleeper_id"] = pd.to_numeric(sl.sleeper_id, errors="coerce").dropna().astype(int).astype(str)
    test = test.merge(sl, left_on="player_id", right_on="gsis_id", how="left")
    P = {}
    for r in test.itertuples():
        if not isinstance(r.sleeper_id, str):
            continue
        v = [round(float(r.proj), 2)]
        if r.position == "QB" and pd.notna(r.proj6):
            v.append(round(float(r.proj6), 2))
        P[r.sleeper_id] = v
    sl_feed = fetch_sleeper(cur, wk)
    R, R_INFO = build_ranges(test, train, predict_ppr, sl_feed, games, cur)
    doc = {"season": cur, "week": wk, "built": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
           "blend": BLEND, "teams": sorted(teams_todo),   # teams still to play this week (others' players are locked)
           "note": "ours: [PPR, QB 6-pt-TD points]; the page blends with Sleeper's projection",
           "p": P}
    if wx_meta:
        doc["wx"] = wx_meta
    if R:
        doc["r"], doc["r_info"] = R, R_INFO   # P20 / P50 / P80 in full PPR and the centre used: [p20, p50, p80, c]
    # (patch 106) Questionable on the report, ruled out on Sleeper by this run: Sleeper ids, for checking a game-day run
    gs = dict(zip(sl.gsis_id.astype(str), sl.sleeper_id))
    doc["late_out"] = sorted(str(gs[g]) for g in late_out if isinstance(gs.get(g), str))
    # (patch 106, Gemini) the floor scales with the teams left: 9+ players a team is what a healthy run produces (57 for 4
    # teams on Dec 6 2026; about 15 a team on a full slate). It was a flat 150, which a late-Sunday slate of 8-9 teams can
    # miss; fewer than 9 a team is a real problem.
    if len(P) < 9 * len(teams_todo):
        print(f"Only {len(P)} players projected for {len(teams_todo)} teams; not writing.")
        sys.exit(1)
    # (patch 106, Gemini) later in the week only the teams still to play are projected. Keep the earlier run's numbers
    # for the teams that have already played (or are playing) this week, so the page's Ours column doesn't empty out
    # for them. Only players on a team outside teams_todo are carried: anyone on a team still to play who dropped out of
    # this run (ruled out, say) stays out. doc["teams"] still lists only the teams still to play, and the snapshot
    # below gets this run's own players only.
    out_doc = doc
    try:
        prev = json.load(open(OUT)) if os.path.exists(OUT) else None
    except Exception:  # noqa: BLE001
        prev = None
    if prev and prev.get("season") == cur and prev.get("week") == wk and isinstance(prev.get("p"), dict):
        rt = recent[["player_id", "team"]].merge(sl, left_on="player_id", right_on="gsis_id", how="inner")
        team_of = {str(a): b for a, b in zip(rt.sleeper_id, rt.team) if isinstance(a, str)}
        keep = {sid: v for sid, v in prev["p"].items() if sid not in P and team_of.get(sid) and team_of[sid] not in teams_todo}
        if keep:
            out_doc = {**doc, "p": {**keep, **P}, "carried": len(keep)}
            if isinstance(prev.get("r"), dict) and "r" in doc:
                out_doc["r"] = {**{k: v for k, v in prev["r"].items() if k in keep}, **doc["r"]}
            print(f"  kept {len(keep)} players from teams already under way this week")
    write_json_atomic(OUT, out_doc)
    # line snapshot for this run (closing lines vs run-day lines, checked next offseason)
    log = os.path.join(os.path.dirname(OUT), "lines-log.csv")
    snap = todo[["season", "week", "home_team", "away_team", "spread_line", "total_line"]].copy()
    snap.insert(0, "run", doc["built"])
    snap.to_csv(log, mode="a", header=not os.path.exists(log), index=False)
    print(f"Wrote {OUT}: {len(P)} players, {cur} week {wk}")
    snapshot(doc, todo, sl_feed)


SLEEPER = "https://api.sleeper.com/projections/nfl/{s}/{w}?season_type=regular&position[]=QB&position[]=RB&position[]=WR&position[]=TE"
QB6 = {"pass_yd": 0.04, "pass_td": 6, "pass_int": -4, "rush_yd": 0.1, "rush_td": 6, "fum_lost": -2}
TEAM_FIX = {"LAR": "LA"}   # Sleeper code -> nflverse code


def build_ranges(test, train, predict_ppr, sl_feed, games, cur):
    """P20 / P50 / P80 for this week's players around the shown number, plus the K / D/ST band constants
    (scripts/proj/ranges.py; Stage 3 range lab). Returns (ranges by Sleeper id, info) or (None, None): any failure
    skips the ranges and leaves the projections as they are."""
    if not RANGES_ON:
        return None, None
    try:
        import ranges as RG
        t0 = time.time()
        hist = []
        for S in range(RG.RANGE_FIRST, cur):   # out-of-sample projections: each season from a fit on the seasons before it
            tr, te = train[train.season < S], train[train.season == S]
            if len(tr) and len(te):
                hist.append(te.assign(proj=predict_ppr(tr, te)))
        hist = pd.concat(hist)
        hist = hist[hist.proj.notna() & hist.ppr.notna()]
        slp = {str(x["player_id"]): float(x["stats"]["pts_ppr"]) for x in sl_feed
               if x.get("player_id") and (x.get("stats") or {}).get("pts_ppr") is not None}
        t = test[test.sleeper_id.map(lambda v: isinstance(v, str))]
        s = t.sleeper_id.map(slp)
        # the shown number in full PPR: Sleeper + BLEND x (ours - Sleeper), ours alone where Sleeper has none
        c = np.where(s.notna(), s + t.position.map(BLEND) * (t.proj - s), t.proj).astype(float)
        Pq = RG.player_ranges(hist, t, c)
        R = {sid: [round(float(a), 1), round(float(b), 1), round(float(d), 1), round(float(ce), 2)]
             for sid, (a, b, d), ce in zip(t.sleeper_id, Pq, c)}
        cov = RG.coverage(hist, cur - 1)
        import kdst_log as KL
        kd = RG.kdst_constants(games, cur, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "data", "stats"), KL)
        info = {"scoring": "full PPR", "method": {"QB": "qgbm_swap", "RB": "qgbm_swap", "WR": "qgbm_swap", "TE": "qgbm_swap",
                                                  "K": "flat", "DST": "scaled"},
                "train": [RG.RANGE_FIRST, cur - 1], "rows": int(len(hist)), "centred_on_blend": int(s.notna().sum()),
                "centred_on_ours": int(s.isna().sum()), "kdst": kd,
                "coverage_check": {"season": cur - 1, "centre": "ours", "below_p20_above_p80_n": cov}}
        print(f"  ranges: {len(R)} players ({int(s.notna().sum())} on the blend), history {RG.RANGE_FIRST}-{cur - 1} "
              f"({len(hist)} rows), {time.time() - t0:.0f} s; {cur - 1} coverage below P20 / above P80: "
              + ", ".join(f"{k} {v[0]:.0%}/{v[1]:.0%}" for k, v in cov.items())
              + f"; K x {kd['K']['q']}, D/ST z {kd['DST']['q']}")
        return R, info
    except Exception as e:  # noqa: BLE001
        print(f"  ranges: skipped ({type(e).__name__}: {str(e)[:200]}); projections unchanged")
        return None, None


def fetch_sleeper(season, week):
    """Sleeper's weekly QB-TE projections (a list), or [] when unavailable."""
    try:
        req = urllib.request.Request(SLEEPER.format(s=season, w=week), headers={"User-Agent": "dynasty-trade-calc-proj"})
        with urllib.request.urlopen(req, timeout=120) as r:
            sl = json.loads(r.read())
        return sl if isinstance(sl, list) else []
    except Exception as e:  # noqa: BLE001
        print(f"  Sleeper projections not available ({e}); snapshot has ours only, ranges centre on ours")
        return []


def snapshot(doc, todo, sl=None):
    """Freeze this run's projections for the live scorecard (scripts/proj/scorecard.py): ours + Sleeper's projection
    and injury status per player, appended to data/projlog/<season>-w<week>.json. The scorecard grades each team
    from its last snapshot before kickoff, and the week's first snapshot separately (weekday vs closing lines).
    sl: this run's Sleeper feed (fetch_sleeper), fetched once in main()."""
    if sl is None:
        sl = fetch_sleeper(doc["season"], doc["week"])
    S = {}
    for x in sl if isinstance(sl, list) else []:
        st, pl = x.get("stats") or {}, x.get("player") or {}
        if x.get("player_id") and st.get("pts_ppr") is not None:
            q6 = sum(v * float(st.get(k) or 0) for k, v in QB6.items())
            S[str(x["player_id"])] = [round(float(st["pts_ppr"]), 2), round(q6, 2) if pl.get("position") == "QB" else None,
                                      pl.get("injury_status") or "", TEAM_FIX.get(x.get("team") or "", x.get("team") or ""), pl.get("position") or ""]
    rows = {}
    # (patch 106, Gemini) late_out players too: Sleeper's feed has dropped them and they have no projection of ours, so
    # without a row here Streamers' "If he sits" would fall back to the depth chart's morning status (Questionable)
    for sid in set(doc["p"]) | set(S) | set(doc.get("late_out") or []):
        o = doc["p"].get(sid) or [None]
        s_ = S.get(sid) or [None, None, "", "", ""]
        # (patch 106) status from this run's players file when it loaded: the projections feed's copy lags, and Sleeper
        # drops a ruled-out player's projection row entirely, which left his status blank (Thursday Dec 10, NE's Kyle
        # Williams after the inactives). Else the projections feed's copy, as before.
        st = SL_STATUS_SID.get(sid, s_[2]) if SL_STATUS_SID else s_[2]   # (Gemini) absent from the file (e.g. a FB): keep the feed's
        rows[sid] = [o[0], o[1] if len(o) > 1 else None, s_[0], s_[1], st, s_[3], s_[4]]
    d = os.path.join(os.path.dirname(OUT), "projlog")
    os.makedirs(d, exist_ok=True)
    f = os.path.join(d, f"{doc['season']}-w{doc['week']:02d}.json")
    log = json.load(open(f)) if os.path.exists(f) else {"season": doc["season"], "week": doc["week"], "blend": doc["blend"],
                                                          "fields": ["ours_ppr", "ours_qb6", "sleeper_ppr", "sleeper_qb6", "status", "team", "pos"], "snaps": []}
    log["snaps"].append({"run": doc["built"], "teams": doc["teams"], "p": rows})
    write_json_atomic(f, log)
    print(f"  snapshot {doc['built']}: {len(rows)} players ({len(S)} with Sleeper) -> {f}")


if __name__ == "__main__":
    main()
