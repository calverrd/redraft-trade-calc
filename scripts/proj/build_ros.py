"""Build data/projections_ros.json: rest-of-season projected stat lines for every QB / RB / WR / TE.

Usage: python3 scripts/proj/build_ros.py [OUT_PATH]          (default data/projections_ros.json)

The model is exactly the one graded in scripts/backtests/ros_lab/ (README there): run 1's features and per-stat ridge
models plus availability model (imported from ros_lab.py, not copied), run 3's cap and per-stat combining with
season-to-date stats, and run 3's ranges. The combining weights and range factors are fixed numbers fit on 2018-2025
out-of-sample rows (scripts/proj/ros_coefficients.json, written by run3.py); refit them each offseason.

Each run: download nflverse weekly stats and ffopportunity expected stats (2015 to now) and the schedule, train the
models on every completed season (2016 on, cutoffs Weeks 4-14), and project the current season from the last completed
week: per player, a per-game stat line, the share of remaining games he's expected to play, the team's remaining game
weeks, and a 10th-90th percentile range factor. Scoring is left to the site, so every league's own settings apply.

Skips (exit 0, file untouched) before Week 4 of a season and once no regular-season weeks remain.
Offline testing: ROS_DATA_DIR = a folder with stats_<season>.csv, ep_<season>.csv and games.csv.
Players are keyed by Sleeper id through data/players.json (its gsis ids); unmatched players are counted and skipped.
"""
from __future__ import annotations

import importlib.util
import json
import os
import sys
import tempfile
import time
import urllib.request
from datetime import datetime, timezone

import numpy as np
import pandas as pd

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
spec = importlib.util.spec_from_file_location("ros_lab", os.path.join(ROOT, "scripts/backtests/ros_lab/ros_lab.py"))
L = importlib.util.module_from_spec(spec)
spec.loader.exec_module(L)

REL = "https://github.com/nflverse/nflverse-data/releases/download"
EP = "https://github.com/ffverse/ffopportunity/releases/download/latest-data"
STATS = ["pass_att", "pass_yd", "pass_td", "pass_int", "carries", "rush_yd", "rush_td", "targets", "rec", "rec_yd",
         "rec_td", "fum_lost", "two_pt"]
LAST_REG_WEEK = 18          # NFL regular season length since 2021
MIN_WEEK = 4                # the model was graded at cutoffs 4-14 only
PROVISIONAL = ["TE"]        # 2026 holdout: TE ranked better but missed more on points (ros_lab README)


def fetch(url: str, path: str) -> None:
    for i in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "redraft-trade-calc ROS build"})
            with urllib.request.urlopen(req, timeout=120) as r, open(path, "wb") as f:
                f.write(r.read())
            return
        except Exception as e:  # noqa: BLE001
            if i == 2:
                raise RuntimeError(f"{url}: {e}")
            time.sleep(5 * (i + 1))


def get_data(season_now: int) -> str:
    local = os.environ.get("ROS_DATA_DIR")
    if local:
        return local
    d = tempfile.mkdtemp(prefix="ros-data-")
    fetch(f"{REL}/schedules/games.csv", f"{d}/games.csv")
    for y in range(2015, season_now + 1):
        fetch(f"{REL}/stats_player/stats_player_week_{y}.csv", f"{d}/stats_{y}.csv")
        fetch(f"{EP}/ep_weekly_{y}.csv", f"{d}/ep_{y}.csv")
    return d


def main() -> int:
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "data/projections_ros.json")
    coef = json.load(open(os.path.join(ROOT, "scripts/proj/ros_coefficients.json")))
    players = json.load(open(os.path.join(ROOT, "data/players.json")))["p"]
    gsis_to_sid = {r[5]: sid for sid, r in players.items() if r[5]}

    now = datetime.now(timezone.utc)
    guess = now.year if now.month >= 3 else now.year - 1           # Jan-Feb belong to last year's season
    data = get_data(guess)
    games = pd.read_csv(f"{data}/games.csv")
    season = int(games[(games.game_type == "REG") & games.home_score.notna()].season.max())
    if not os.path.exists(f"{data}/stats_{season}.csv"):
        data = get_data(season)
    cur = pd.read_csv(f"{data}/stats_{season}.csv", low_memory=False)
    k = int(cur[cur.season_type == "REG"].week.max())
    if k < MIN_WEEK or k >= LAST_REG_WEEK:
        print(f"season {season} week {k}: outside Weeks {MIN_WEEK}-{LAST_REG_WEEK - 1}, nothing to project")
        return 0

    L.DATA = data
    L.SEASONS = list(range(2015, season + 1))
    df, tg = L.load()
    L.LAST_WEEK = 17                                              # training frames: as graded in the lab
    train = pd.concat([L.cutoff_frame(df, tg, s, c) for s in range(2016, season) for c in L.CUTOFFS])
    models = L.fit_models(train, {})
    L.LAST_WEEK = LAST_REG_WEEK                                   # projection: through the end of the regular season
    f = L.cutoff_frame(df, tg, season, k)
    f = f[f.games >= 1].copy()
    p = L.predict(models, f, None, tg, {})

    # run 3: cap, per-stat combining, availability combining
    for s in STATS:
        best = p[[f"std_{s}", f"l4_{s}", f"pr_{s}"]].max(axis=1).fillna(p[f"std_{s}"])
        p[f"c_{s}"] = np.minimum(p[f"p_{s}"], coef["cap_mult"] * best + p.groupby("position")[f"std_{s}"].transform("mean"))
    for pos in L.POS:
        m = p.position == pos
        a = coef["avail_stack"][pos]
        p.loc[m, "avail"] = np.clip(p.loc[m, "p_avail"] * a[0] + p.loc[m, "avail_to"] * a[1] + a[2], 0.02, 1)
        for s in STATS:
            c = coef["stat_stack"][pos][s]
            p.loc[m, f"f_{s}"] = np.clip(p.loc[m, f"c_{s}"] * c[0] + p.loc[m, f"std_{s}"] * c[1] + c[2], 0, None)

    # (Dec 19, owner: an Out QB showed as next week's streamer) mid-week, the stats already hold the week's Thursday /
    # Saturday games, so "through week k" skipped the rest of week k. The projected weeks start after the last week
    # whose games are all final, and each team's remaining games are the ones not yet played.
    reg = games[(games.season == season) & (games.game_type == "REG")]
    done = [int(w) for w, g in reg.groupby("week") if g.home_score.notna().all()]
    asof = max([w for w in done if w <= k], default=0)   # Week 1 mid-week: nothing final yet, project from Week 1
    left = reg[reg.home_score.isna() & (reg.week > asof) & (reg.week <= LAST_REG_WEEK)]
    team_weeks = {}
    for r in left.itertuples():
        for t in (r.home_team, r.away_team): team_weeks.setdefault(t, set()).add(int(r.week))
    team_weeks = {t: sorted(w) for t, w in team_weeks.items()}
    # byes: a projected week with no game on a team's schedule at all (a game already played isn't a bye)
    sched = {}
    for r in reg[(reg.week > asof) & (reg.week <= LAST_REG_WEEK)].itertuples():
        for t in (r.home_team, r.away_team): sched.setdefault(t, set()).add(int(r.week))
    byes = {t: [w for w in range(asof + 1, LAST_REG_WEEK + 1) if w not in ws] for t, ws in sched.items()}
    bucket = str(min(max(k, 4), 14) // 2 * 2)                       # nearest graded cutoff (4, 6, ..., 14)
    out_p, unmatched = {}, 0
    for _, r in p.iterrows():
        sid = gsis_to_sid.get(r.pid)
        if not sid:
            unmatched += 1
            continue
        q = coef["range_ratio_10_90"][r.position].get(bucket) or coef["range_ratio_10_90"][r.position]["14"]
        out_p[sid] = {"pos": r.position, "team": r.team, "avail": round(float(r.avail), 3),
                      "pg": [round(float(r[f"f_{s}"]), 3) for s in STATS],
                      "games": team_weeks.get(r.team, []), "range": q}
    doc = {"updated": now.strftime("%Y-%m-%dT%H:%M:%SZ"), "season": season, "asofWeek": asof, "statsThroughWeek": k, "byes": byes,
           "throughWeek": LAST_REG_WEEK, "stats": STATS, "provisional": PROVISIONAL,
           "model": "ROS lab run 3 (scripts/backtests/ros_lab)", "count": len(out_p), "players": out_p,
           "notes": "pg = projected stats per game played; expected points per remaining team game = score(pg) x avail; "
                    "range = 10th / 90th percentile factors on that, from 2018-2025 misses"}
    tmp = out + ".tmp"
    with open(tmp, "w") as fh:
        json.dump(doc, fh, separators=(",", ":"))
    json.load(open(tmp))
    os.replace(tmp, out)
    print(f"{out}: season {season} after Week {k}, {len(out_p)} players ({unmatched} without a Sleeper id skipped)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
