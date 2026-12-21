"""Build data/projections_ros.json: rest-of-season projected stat lines for every QB / RB / WR / TE.

Usage: python3 scripts/proj/build_ros.py [OUT_PATH]          (default data/projections_ros.json)

The model is exactly the one graded in scripts/backtests/ros_lab/ (README there): run 1's features and per-stat ridge
models plus availability model (imported from ros_lab.py, not copied), run 3's cap and per-stat combining with
season-to-date stats, then run 4's last step (scripts/proj/ros_blend.py): FantasyPros' rest-of-season consensus rank
(DynastyProcess' weekly copy) and injury status, and run 4's ranges. The weights and range factors are fixed numbers fit
on 2018-2025 out-of-sample rows (scripts/proj/ros_coefficients.json, from run3.py and run4.py); refit them each offseason.
Only the blended projection is published, not the consensus ranks. If the consensus can't be had (or is over 10 days old)
the injury-status-only weights are used, and the output's "consensus" says so.

Each run: download nflverse weekly stats and ffopportunity expected stats (2015 to now) and the schedule, train the
models on every completed season (2016 on, cutoffs Weeks 4-14), and project the current season from the last completed
week: per player, a per-game stat line, the share of remaining games he's expected to play, the team's remaining game
weeks, and a 10th-90th percentile range factor. Scoring is left to the site, so every league's own settings apply.

Skips (exit 0, file untouched) before Week 4 of a season and once no regular-season weeks remain.
Offline testing: ROS_DATA_DIR = a folder with stats_<season>.csv, ep_<season>.csv and games.csv; ROS_ECR_CSV = a
db_fpecr_latest.csv; ROS_IDS_CSV = a db_playerids.csv; ROS_TODAY = the date to build as.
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
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ros_blend as RB  # noqa: E402

REL = "https://github.com/nflverse/nflverse-data/releases/download"
EP = "https://github.com/ffverse/ffopportunity/releases/download/latest-data"
STATS = ["pass_att", "pass_yd", "pass_td", "pass_int", "carries", "rush_yd", "rush_td", "targets", "rec", "rec_yd",
         "rec_td", "fum_lost", "two_pt"]
LAST_REG_WEEK = 18          # NFL regular season length since 2021
MIN_WEEK = 4                # the model was graded at cutoffs 4-14 only
# TE was marked provisional until Dec 21, 2026: the 2026 holdout had graded 30 teams' unplayed Week 15 as zeros. On
# complete weeks TE beats the season average on both measures (ros_lab README, run 4).
PROVISIONAL = []
DP = "https://raw.githubusercontent.com/dynastyprocess/data/master/files"
ECR_MAX_DAYS = 10           # the file is refreshed on Fridays: older than this means a missed week (one week + 3 days)
MIN_RANKED = {"QB": 20, "RB": 40, "WR": 50, "TE": 20}   # a page with fewer ranked players is treated as broken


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


def load_consensus(today):
    """({sleeper id: position rank}, scrape date) from DynastyProcess' latest FantasyPros copy, or ({}, None)."""
    try:
        d = tempfile.mkdtemp(prefix="ros-ecr-")
        ecr, ids = os.environ.get("ROS_ECR_CSV"), os.environ.get("ROS_IDS_CSV")
        if not ecr:
            ecr = f"{d}/ecr.csv"
            fetch(f"{DP}/db_fpecr_latest.csv", ecr)
        if not ids:
            ids = f"{d}/ids.csv"
            fetch(f"{DP}/db_playerids.csv", ids)
        e = pd.read_csv(ecr, low_memory=False)
        e = e[e.fp_page.isin(RB.PAGES)]
        day = pd.Timestamp(e.scrape_date.max())
        if not (0 <= (pd.Timestamp(today) - day).days <= ECR_MAX_DAYS):
            print(f"consensus ranks are from {day.date()}: not used")
            return {}, None
        m = pd.read_csv(ids, dtype=str)[["fantasypros_id", "sleeper_id"]].dropna().apply(lambda c: c.str.replace(r"\.0$", "", regex=True))
        m = m[(m.fantasypros_id != "NA") & (m.sleeper_id != "NA")].drop_duplicates("fantasypros_id").set_index("fantasypros_id").sleeper_id
        out = {}
        for page, pos in zip(RB.PAGES, ["QB", "RB", "WR", "TE"]):
            x = e[e.fp_page == page].assign(sid=lambda t: t.id.astype(str).str.replace(r"\.0$", "", regex=True).map(m)).dropna(subset=["sid", "ecr"])
            if len(x) < MIN_RANKED[pos]:
                print(f"consensus {pos} page has {len(x)} players: not used")
                return {}, None
            for sid, v in zip(x.sid, x.ecr):
                out.setdefault((pos, sid), float(v))
        return out, day
    except Exception as err:  # noqa: BLE001  the projections still build without it
        print(f"consensus ranks unavailable ({err}): injury status only")
        return {}, None


def load_tags():
    """{sleeper id: injury tag} from the depth-chart files build_redraft_data.py just wrote (Questionable is only there)."""
    tags = {}
    try:
        for rows in json.load(open(os.path.join(ROOT, "data/depth-chart.json")))["teams"].values():
            for x in rows:
                if x[4]:
                    tags[str(x[0])] = x[4]
        depth = json.load(open(os.path.join(ROOT, "data/depth.json")))
        for sid, x in depth["inj"].items():
            tags[str(sid)] = x[0]
        for sid, x in depth.get("out", {}).items():   # long absences; all in inj today, read as vorp.js injuryTag() does
            tags.setdefault(str(sid), x)
    except (OSError, KeyError, ValueError) as err:
        print(f"no injury tags ({err})")
    return tags


def tags_fresh_from(last):
    """The first date injury tags are about a team's next game: the Thursday after its week's games (engines/vorp.js
    tagsFreshFrom, the same rule; 1970-01-01 was a Thursday)."""
    n = (pd.Timestamp(last) - pd.Timestamp("1970-01-01")).days + 2
    return pd.Timestamp("1970-01-01") + pd.Timedelta(days=-(-n // 7) * 7)


def team_clock(reg, k):
    """Each team's finished games and its own cutoff. Mid-week the stats already hold the Thursday game, so "through
    week k" would count a missed game against every player whose team hasn't played yet (found Dec 21: starters' chance
    of playing fell from 0.68 to 0.56 every Friday). A team with a week-k game still to play is at week k-1."""
    done = pd.concat([reg[reg.home_score.notna()][["week", "gameday", c]].rename(columns={c: "team"}) for c in ("home_team", "away_team")])
    todo = pd.concat([reg[reg.home_score.isna() & (reg.week <= k)][["week", c]].rename(columns={c: "team"}) for c in ("home_team", "away_team")])
    behind = todo.groupby("team").week.min()
    n, last_week, last_day = done.groupby("team").size(), done.groupby("team").week.max(), done.groupby("team").gameday.max()
    return {t: {"games": int(n[t]), "last": int(last_week[t]), "day": last_day[t], "k": int(min(k, behind.get(t, 99) - 1))} for t in n.index}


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
    clock = team_clock(games[(games.season == season) & (games.game_type == "REG")], k)
    at = lambda key, d: f.team.map(lambda t: clock[t][key] if t in clock else d)
    f["team_games_to"] = at("games", k)
    f["avail_to"] = (f.games / f.team_games_to).clip(0, 1)
    f["played_last"] = (f.last_week >= at("last", k)).astype(float)
    f["k"] = at("k", k).astype(float)
    f["gap"] = (f.k - f.last_week).clip(lower=0).astype(float)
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

    # run 4: consensus rank and injury status. A team whose last game is older than the ranks has "late" information
    # (this week's ranks and injury report); otherwise "early" (the ranks and tags are from before its last game).
    # Thursday's teams have newer ranks by Friday, but their tags are still about Thursday's game: early until those turn over.
    today = os.environ.get("ROS_TODAY") or now.strftime("%Y-%m-%d")
    ranks, ecr_day = load_consensus(today)
    tags = load_tags()
    sched_all = games[(games.season == season) & (games.game_type == "REG")]
    to17 = pd.concat([sched_all[sched_all.home_score.isna() & (sched_all.week <= 17)][[c]].rename(columns={c: "team"}) for c in ("home_team", "away_team")]).groupby("team").size()
    p["sid"] = p.pid.map(gsis_to_sid)
    p["ecr"] = [ranks.get((a, b), np.nan) for a, b in zip(p.position, p.sid)]
    p["tag"] = p.sid.map(tags).fillna("")
    p["left"] = p.team.map(to17).fillna(0)
    late = p.team.map(lambda t: ecr_day is not None and t in clock and pd.Timestamp(clock[t]["day"]) < ecr_day
                      and pd.Timestamp(today) >= tags_fresh_from(clock[t]["day"]))
    p["set"] = np.where(late, "late", "early") if ranks else "none"
    p["scale"] = 1.0
    for (pos, name), g in p.groupby(["position", "set"]):
        w = [f"f_{s}" for s in STATS]
        ppg = L.score(g[w].set_axis(STATS, axis=1).assign(position=pos), "PPR").values
        av, sc = RB.apply(coef["consensus"][name][pos], g.avail.values, ppg, g.ecr.values, g.tag.values, g.left.values, name != "none")
        p.loc[g.index, "avail"], p.loc[g.index, "scale"] = av, sc
    for s in STATS:
        p[f"f_{s}"] *= p["scale"]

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
    bucket = str(min(max(asof, 4), 14) // 2 * 2)                    # nearest graded cutoff (4, 6, ..., 14)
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
           "model": "ROS lab run 4 (scripts/backtests/ros_lab)", "count": len(out_p),
           "consensus": {"used": bool(ranks), "date": str(ecr_day.date()) if ranks else None,
                         "players": int(p.ecr.notna().sum()), "late": int((p["set"] == "late").sum())},
           "lastGame": {t: str(c["day"]) for t, c in clock.items()}, "players": out_p,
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
