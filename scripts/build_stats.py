#!/usr/bin/env python3
"""Build the Stats tab's per-season files from nflverse.

Usage: python scripts/build_stats.py RAW_DIR OUT_DIR [--rebuild]

RAW_DIR is the folder fetch_nflverse.py fills (games.csv, players.csv, stats_player_week_YYYY.csv,
snap_counts_YYYY.csv). This script downloads the few extra files it needs into the same folder, only for the
seasons it builds: play-by-play (long-TD counts, and dropbacks for route counts), participation (route counts,
past seasons only), ffopportunity expected points (xFP, optional) and the DynastyProcess player-ID table
(gsis -> Sleeper ID).

Writes OUT_DIR/YYYY.json (one row per player per regular-season game, QB/RB/WR/TE) and OUT_DIR/index.json.
Each season file also carries a small "def" block: one row per team per game with the team-defense stats Sleeper's
DEF scoring uses (counted from play-by-play; nflverse stats_team only for net yards allowed), for the Stream
Finder's D/ST view. Optional: if play-by-play is missing the players are written as usual, without "def".
Raw box-score stats only: fantasy points are scored in the browser with each league's own Sleeper
scoring_settings, so per-game bonuses (100-yard games, 50+ yard TDs) are counted from these rows.

Each RB / WR / TE also carries "rf" (Dec 22 2026): what the Role Forecast needs besides this season's games, [PPR points a
game last season, NFL season, draft pick] (role_priors below). A file without it (seasons built before) keeps the page
on the older forecast.

Past seasons are final once every regular-season game is played; a final season's file is never rewritten
unless --rebuild is given or it still lacks its route counts (this site, see waits_for_routes). Each file is checked before it is written (rows present, no more than a 15% drop
in players vs the file it replaces); a failed check leaves the old file in place and exits 1.

Route counts ("routes (on-field dropbacks)") = dropbacks the player was on the field for, from nflverse
participation x play-by-play. For TEs and RBs that includes snaps spent pass-blocking. Participation data
is published after each season, so the current season has no routes.
"""
import gzip
import json
import math
import os
import sys
import time
import urllib.request
from datetime import datetime, timezone

import pandas as pd

RAW, OUT = sys.argv[1], sys.argv[2]
REBUILD = "--rebuild" in sys.argv
# (Dec 12 2026, owner: "Build the stats tab back to 1999. Include the data you have.") 1999 = the first season of
# nflverse's weekly player stats, so every season the source has (a data limit; NUMBERS.md N19). Older seasons lack
# some columns (routes before 2016, snap counts before 2012-13, targets 2003-2008 and most air yards before 2009 in
# the copies checked Dec 12); those are written as null, never 0 (COV_COLS below). Was 2016, the first season with
# route counts.
FIRST = 1999
# (redraft-trade-calc, Dec 19 2026) This site only needs the current season (Buy & Sell, Waivers): STATS_FIRST=<season>
# builds just that one. Copied from dynasty-trade-calc commit e9be521, brought up to its Dec 22 version (branch models-dec22: kicker and D/ST scoring as
# Sleeper scores it, "rf" for the Role Forecast) and, for two-way players and fourth-down stops, its Dec 23 one (5db8d2b); otherwise unchanged but for the parts marked "this site".
FIRST = int(os.environ.get("STATS_FIRST", FIRST))
POS = ("QB", "RB", "WR", "TE")
MAX_DROP = 0.15   # a season's file with 15% fewer players than the one it replaces isn't written: a safety floor by judgement (the dynasty site's NUMBERS N76)
MIN_FINAL = int(os.environ.get("STATS_MIN_FINAL", "400"))   # players a completed season must have (tests lower it)
TEAM = {"OAK": "LV", "LVR": "LV", "SD": "LAC", "SDG": "LAC", "STL": "LA", "LAR": "LA", "JAC": "JAX"}
REL = "https://github.com/nflverse/nflverse-data/releases/download"
EXTRA = {
    "pbp": lambda y: f"{REL}/pbp/play_by_play_{y}.csv.gz",
    "part": lambda y: f"{REL}/pbp_participation/pbp_participation_{y}.csv",
    "ep": lambda y: f"https://github.com/ffverse/ffopportunity/releases/download/latest-data/ep_weekly_{y}.csv",
    "team": lambda y: f"{REL}/stats_team/stats_team_week_{y}.csv",
}
IDS_URL = "https://raw.githubusercontent.com/dynastyprocess/data/master/files/db_playerids.csv"
os.makedirs(OUT, exist_ok=True)

# Columns of each weekly row, in order. Strings: tm, opp. Everything else is a number (0 when missing).
COLS = ["w", "tm", "opp",
        "cmp", "att", "py", "ptd", "int", "p2", "pfd",
        "car", "ry", "rtd", "r2", "rfd",
        "tgt", "rec", "cy", "ctd", "c2", "cfd",
        "fum", "fl", "sttd",
        "ptd40", "ptd50", "rtd40", "rtd50", "ctd40", "ctd50",
        "snp", "snpp", "tsh", "ay", "aysh", "wopr", "epa", "xfp", "rt",
        # (Dec 2026, appended so earlier indices never shift) ffopportunity expected components, for league-scoring
        # parity of xFP/G on the page: expected receptions, pass TDs, INTs, rush + rec TDs (QB: pass + rush), and the
        # passing / rushing parts of xFP. null (like xfp) when ep_weekly has no row for that player-game.
        "rec_x", "ptd_x", "int_x", "td_x", "pxfp", "rxfp"]
EP_COLS = ["xfp", "rec_x", "ptd_x", "int_x", "td_x", "pxfp", "rxfp"]   # written as null (not 0) when unmatched
# (Dec 12) Columns the source didn't record in every season. In a FINISHED season, a team-game where a column is 0 for
# every player on the team is a game the source didn't record (no real team-game has 0 targets, 0 air yards or 0
# routes); those rows are written as null, so the page shows "—" rather than a made-up 0. Snap counts: null where the
# team-game has no snap count at all. No threshold: a column with any recorded value in that team-game keeps its
# values. The current season is left as before (its snap files can lag a day, and the Weekly Report reads it).
COV_COLS = ["tgt", "tsh", "ay", "aysh", "wopr", "rt"]
SNAP_COLS = ["snp", "snpp"]
NULLABLE = set(EP_COLS) | set(COV_COLS) | set(SNAP_COLS)


# (Dec 21, 2026, this site) nflverse replaces a file by deleting and re-uploading it, so for a minute or so it answers
# 404. That morning's build asked for the play-by-play in that gap (09:17 schedule, started 10:03; new copy stamped
# 10:01) and quietly went on without defenses. A file that should exist is now asked for again: 4 more times, 90 seconds
# apart (hand-set: 6 minutes, far longer than an upload, well inside the job's 25-minute limit).
WAIT_404 = float(os.environ.get("STATS_WAIT_404", 90))


def get(url, path, optional=False, expected=False):
    """Download to path (kept for later runs in the same job). Returns False if optional and unavailable. expected: an
    optional file that should be there, so a 404 is waited out."""
    waits = 4 if expected else 0
    while True:
        r = get_once(url, path, optional)
        if r or not waits:
            return r
        waits -= 1
        print(f"  waiting {WAIT_404:.0f}s for {url.split('/')[-1]}, which may be mid-upload")
        time.sleep(WAIT_404)


def get_once(url, path, optional=False):
    if os.path.exists(path) and os.path.getsize(path) > 0:
        return True
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "dynasty-trade-calc-stats"})
            with urllib.request.urlopen(req, timeout=180) as r, open(path, "wb") as f:
                f.write(r.read())
            return True
        except Exception as e:  # noqa: BLE001
            if optional and getattr(e, "code", None) == 404:
                print(f"  (not available: {url})")
                return False
            if attempt == 3:
                if optional:
                    print(f"  (skipped after retries: {url}: {e})")
                    return False
                raise
            print(f"  retry {url}: {e}")
            time.sleep(5 * (attempt + 1))
    return False


def col(df, *names, default=0):
    """First column that exists, as a numeric Series (missing -> default)."""
    for n in names:
        if n in df.columns:
            return pd.to_numeric(df[n], errors="coerce").fillna(default)
    return pd.Series(default, index=df.index, dtype="float64")


def num(v, nd=0):
    if v is None or (isinstance(v, float) and math.isnan(v)):
        return 0
    v = round(float(v), nd)
    return int(v) if nd == 0 or v == int(v) else v


# ------------------------------------------------------------ season status
gm = pd.read_csv(f"{RAW}/games.csv", low_memory=False)
gm = gm[(gm.game_type == "REG") & (gm.season >= FIRST)]
played = gm[gm.home_score.notna()]
CUR = int(played.season.max())
FINAL = {int(s): bool(g.home_score.notna().all()) for s, g in gm.groupby("season")}

# ------------------------------------------------------------ IDs: gsis -> pfr (snaps), gsis -> sleeper
pl = pd.read_csv(f"{RAW}/players.csv", low_memory=False)
pfr2gsis = pl[["pfr_id", "gsis_id"]].dropna().drop_duplicates("pfr_id")
sleeper = {}
ids_path = os.path.join(RAW, "db_playerids.csv")
if get(IDS_URL, ids_path, optional=True):
    ids = pd.read_csv(ids_path, low_memory=False, dtype=str)
    if {"gsis_id", "sleeper_id"} <= set(ids.columns):
        ids = ids.dropna(subset=["gsis_id", "sleeper_id"])
        sleeper = dict(zip(ids.gsis_id, ids.sleeper_id.str.replace(r"\.0$", "", regex=True)))
if "sleeper_id" in pl.columns:   # nflverse's own table, if it carries Sleeper IDs, fills any gaps
    for g, s in pl[["gsis_id", "sleeper_id"]].dropna().itertuples(index=False):
        sleeper.setdefault(g, str(s).replace(".0", ""))
print(f"current season {CUR}; {len(sleeper)} gsis->Sleeper IDs")


def old_file(y):
    p = os.path.join(OUT, f"{y}.json")
    try:
        with open(p, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return None


DEF_COLS = ["w", "tm", "opp", "pa", "ya", "sack", "int", "fr", "ff", "dtd", "sfty", "blk", "d2pt", "sttd", "stfr", "stff", "stop4"]
ST_PLAYS = ("punt", "kickoff", "field_goal", "extra_point")


def build_def(pbp_gz, team_csv=None):
    """One row per team per regular-season game: the stats Sleeper's DEF scoring uses, counted from play-by-play.

    Defense and special teams are kept apart because Sleeper scores a DEF's special-teams plays with separate keys
    (def_st_td / def_st_fum_rec / def_st_ff; League C sets them to 0). Checked Nov 30 against League C's real DEF scores,
    Weeks 1-12: 170 of 175 exact. (Dec 22) Checked against Sleeper's own box scores, every team-game 2021-2026 (3,166;
    scripts/backtests/kdst_v2/audit_scores.py): points allowed the same in all of them once safeties and TDs on fumbled
    kicks come out; the points differ in 2%, nearly all a forced fumble one source credits and the other doesn't.
    pa:   opponent's final score minus what Sleeper doesn't charge to the D/ST: 6 for each interception / fumble-return TD
          scored against this team's own offense, 6 for a TD on a kick its returner fumbled or muffed, 2 for each safety
          this team gave up. The PAT or 2-pt try after a TD still counts, and so do kick / punt returns and blocked kicks
          taken back.
    ya:   opponent's net yards: passing - |sack yards| + rushing (nflverse stats_team; play-by-play net yards when
          that file is missing).
    sack, int, fr (fumble recoveries, the second one on a play too), ff (forced fumbles), dtd (return TDs off the
    opponent's offense, and off a kick its returner fumbled: Sleeper files those under def_td), sfty (credited to the team
    whose score went up), blk (blocked punts / FGs / PATs), d2pt (defensive 2-point returns); sttd / stfr / stff: return
    TDs, fumble recoveries and forced fumbles on kicks and punts.
    stop4 (Dec 22): fourth downs the defense stopped, for leagues that pay for them (Sleeper's def_4_and_stop). A failed
    fourth down that ends in a return TD or a safety isn't one to Sleeper: the same count in 3,156 of 3,166 team-games,
    2021-2026 (3,134 with those left in), never more than one apart.
    """
    use = ["game_id", "week", "season_type", "home_team", "away_team", "posteam", "defteam", "play_type", "sack",
           "interception", "fumble_lost", "touchdown", "td_team", "fumbled_1_team", "fumble_recovery_1_team",
           "fumbled_2_team", "fumble_recovery_2_team", "posteam_score", "posteam_score_post",
           "forced_fumble_player_1_team", "forced_fumble_player_2_team", "safety", "punt_blocked",
           "field_goal_result", "extra_point_result", "defensive_two_point_conv", "yards_gained", "two_point_attempt",
           "total_home_score", "total_away_score", "fourth_down_failed"]
    p = pd.read_csv(pbp_gz, usecols=lambda c: c in use, low_memory=False)
    p = p[p.season_type == "REG"].copy()
    if p.empty:
        return None
    tm = lambda s: TEAM.get(s, s) if isinstance(s, str) else s
    for c in ("home_team", "away_team", "posteam", "defteam", "td_team", "fumbled_1_team", "fumble_recovery_1_team",
              "fumbled_2_team", "fumble_recovery_2_team",
              "forced_fumble_player_1_team", "forced_fumble_player_2_team"):
        if c in p.columns:
            p[c] = p[c].map(tm)
    fin = p.groupby("game_id").agg(week=("week", "max"), home=("home_team", "first"), away=("away_team", "first"),
                                   hs=("total_home_score", "max"), aws=("total_away_score", "max")).reset_index()
    z = lambda: dict(sack=0, int=0, fr=0, ff=0, dtd=0, sfty=0, blk=0, d2pt=0, sttd=0, stfr=0, stff=0, stop4=0, turn=0, gave2=0, nety=0)
    acc = {}
    side = lambda w, t: acc.setdefault((int(w), t), z())
    col = lambda r, c: getattr(r, c, None)
    for r in p.itertuples(index=False):
        pos, d, w = col(r, "posteam"), col(r, "defteam"), r.week
        if not isinstance(pos, str) or not isinstance(d, str):
            continue
        st = col(r, "play_type") in ST_PLAYS
        if col(r, "play_type") in ("pass", "run") and col(r, "two_point_attempt") != 1:
            side(w, pos)["nety"] += num(col(r, "yards_gained"))
        if not st and col(r, "sack") == 1:
            side(w, d)["sack"] += 1
        if col(r, "interception") == 1:
            side(w, d)["int"] += 1
        fb, rec = col(r, "fumbled_1_team"), col(r, "fumble_recovery_1_team")
        if isinstance(rec, str) and isinstance(fb, str) and rec != fb:
            side(w, rec)["stfr" if st else "fr"] += 1
        rec2 = col(r, "fumble_recovery_2_team")   # (Dec 22) a second fumble on the same play: whoever takes it from the team that had just picked up the first
        if isinstance(rec2, str) and isinstance(rec, str) and rec2 != rec:
            side(w, rec2)["stfr" if st else "fr"] += 1
        for c in ("forced_fumble_player_1_team", "forced_fumble_player_2_team"):
            ft = col(r, c)
            if isinstance(ft, str) and ft != fb:
                side(w, ft)["stff" if st else "ff"] += 1
        td = col(r, "td_team")
        back = pos if col(r, "play_type") == "kickoff" else d   # the team fielding the kick (on kickoffs posteam receives)
        if col(r, "touchdown") == 1 and isinstance(td, str) and st and fb == back and td != fb and col(r, "fumble_lost") == 1:
            # (Dec 22) a returner's fumble or muff the kicking team takes in: Sleeper scores it as a defensive TD and
            # doesn't charge it to the other D/ST (all four since 2021 agree; 44 of the 45 fumbled-kick TDs since 1999.
            # The other, a blocked punt its punter picked up and lost, stays a special-teams TD)
            side(w, td)["dtd"] += 1
            side(w, fb)["turn"] += 1
        elif col(r, "touchdown") == 1 and isinstance(td, str) and st:
            # Kick and punt plays: any other TD is a special-teams TD for the team that scored it. On kickoffs posteam
            # is the receiving team, so a kickoff return TD has td_team == posteam.
            side(w, td)["sttd"] += 1
        elif col(r, "touchdown") == 1 and isinstance(td, str) and td != pos:
            side(w, td)["dtd"] += 1
            if col(r, "interception") == 1 or col(r, "fumble_lost") == 1:
                side(w, pos)["turn"] += 1   # charged to the offense that gave it up: comes out of its D/ST's pa
        if col(r, "safety") == 1:   # incl. punts blocked out of the end zone and kickoff returners tackled in it
            up = num(col(r, "posteam_score_post")) - num(col(r, "posteam_score"))   # +2 to the punting team: the returner was the one caught in his end zone
            got, gave = (pos, d) if up == 2 else (d, pos)
            side(w, got)["sfty"] += 1
            side(w, gave)["gave2"] += 1   # (Dec 22) not charged to that team's D/ST
        if col(r, "punt_blocked") == 1 or col(r, "field_goal_result") == "blocked" or col(r, "extra_point_result") == "blocked":
            side(w, d)["blk"] += 1
        if col(r, "defensive_two_point_conv") == 1:
            side(w, d)["d2pt"] += 1
        if col(r, "fourth_down_failed") == 1 and col(r, "touchdown") != 1 and col(r, "safety") != 1:
            side(w, d)["stop4"] += 1
    ya = {}
    if team_csv:
        try:
            t = pd.read_csv(team_csv, low_memory=False)
            t = t[t.season_type == "REG"]
            for r in t.itertuples(index=False):
                ya[(int(r.week), tm(r.team))] = num(r.passing_yards) - abs(num(r.sack_yards_lost)) + num(r.rushing_yards)
        except Exception as e:  # noqa: BLE001
            print(f"  (stats_team unreadable, yards from play-by-play: {e})")
    rows = []
    for g in fin.itertuples(index=False):
        if pd.isna(g.hs) or pd.isna(g.aws):
            continue
        for team, opp, opp_pts in ((g.home, g.away, g.aws), (g.away, g.home, g.hs)):
            w = int(g.week)
            a, o = acc.get((w, team), z()), acc.get((w, opp), z())
            rows.append([w, team, opp, num(opp_pts) - 6 * a["turn"] - 2 * a["gave2"], ya.get((w, opp), o["nety"]), a["sack"], a["int"], a["fr"],
                         a["ff"], a["dtd"], a["sfty"], a["blk"], a["d2pt"], a["sttd"], a["stfr"], a["stff"], a["stop4"]])
    rows.sort(key=lambda x: (x[0], x[1]))
    print(f"  def: {len(rows)} team-games from play-by-play; {sum(v['turn'] for v in acc.values())} interception / "
          f"fumble-return TDs and {sum(v['gave2'] for v in acc.values())} safeties taken out of points allowed; yards from "
          f"{'stats_team' if ya else 'play-by-play'}")
    return {"cols": DEF_COLS, "rows": rows} if rows else None


K_COLS = ["w", "tm", "opp", "f0", "f20", "f30", "f40", "f50", "f60", "fmiss", "xpm", "xpmiss", "fgyd"]


def build_k(wk):
    """Team kicking by game (Schedule Edge K, Dec 2026): FGs made by distance, FG misses, PATs, total made-FG yards.
    One row per team-game, every kicker the team used summed; scored in each league's own K scoring on the page.
    (Dec 22) A blocked field goal or PAT is a miss: Sleeper scores it as one, and nflverse keeps it in its own column, so
    until then 5% of team-games were a point high (2020-2026: the same points as Sleeper in 94.9%, now 99.8%)."""
    pos = wk["position"] if "position" in wk else wk.get("position_group")
    k = wk[pos == "K"].copy()
    if k.empty:
        return []
    team = (k["team"] if "team" in k else k.get("recent_team")).replace(TEAM).fillna("")
    opp = (k["opponent_team"] if "opponent_team" in k else pd.Series("", index=k.index)).replace(TEAM).fillna("")
    d = pd.DataFrame({"w": col(k, "week").astype(int), "tm": team, "opp": opp,
                      "f0": col(k, "fg_made_0_19"), "f20": col(k, "fg_made_20_29"),
                      "f30": col(k, "fg_made_30_39"), "f40": col(k, "fg_made_40_49"), "f50": col(k, "fg_made_50_59"),
                      "f60": col(k, "fg_made_60_"), "fmiss": col(k, "fg_missed") + col(k, "fg_blocked"), "xpm": col(k, "pat_made"),
                      "xpmiss": col(k, "pat_missed") + col(k, "pat_blocked"), "fgyd": col(k, "fg_made_distance")})
    d = d[d.tm != ""].groupby(["w", "tm", "opp"], as_index=False).sum(numeric_only=True)
    return [[int(r.w), r.tm, r.opp] + [int(getattr(r, c)) for c in K_COLS[3:]] for r in d.itertuples(index=False)]


def offense_pos(y):
    """gsis id -> QB / RB / WR / TE for players nflverse lists at some other position (players.csv) whom the season's snap
    counts list at one of the four: the position the snap-count step in build() adds their games at, so the two agree.
    A player listed at more than one gets the one he has most often. {} for a season without snap counts."""
    try:
        sn = pd.read_csv(f"{RAW}/snap_counts_{y}.csv", low_memory=False)
    except (FileNotFoundError, pd.errors.EmptyDataError):
        return {}
    sn = sn[(sn.game_type == "REG") & sn.position.isin(POS) & (pd.to_numeric(sn.offense_snaps, errors="coerce").fillna(0) > 0)]
    sn = sn.merge(pfr2gsis, left_on="pfr_player_id", right_on="pfr_id", how="inner")
    main = dict(zip(pl.gsis_id, pl.position))
    sn = sn[~sn.gsis_id.map(main).isin(POS)]
    return {g: q.value_counts().index[0] for g, q in sn.groupby("gsis_id").position}


def build(y):
    # fetch_nflverse.py downloads the weekly files from 2015 on; an older season is built once (it's final), so its
    # files are downloaded here, only when that season's output doesn't exist yet
    get(f"{REL}/stats_player/stats_player_week_{y}.csv", os.path.join(RAW, f"stats_player_week_{y}.csv"))
    get(f"{REL}/snap_counts/snap_counts_{y}.csv", os.path.join(RAW, f"snap_counts_{y}.csv"), optional=True)
    wk = pd.read_csv(f"{RAW}/stats_player_week_{y}.csv", low_memory=False)
    wk = wk[wk.season_type == "REG"].copy()
    try:
        k_rows = build_k(wk)
    except Exception as e:  # noqa: BLE001  (K block is optional, never blocks the players)
        print(f"  (K block skipped: {e})"); k_rows = []
    pos = wk["position"] if "position" in wk else wk.get("position_group")
    # (Dec 23 2026, audit) a two-way player is listed by his defensive position (Travis Hunter: CB), so his catches were
    # dropped here and the snap-count step below put his games back with zeros. Now he counts at the position that step
    # gives him (offense_pos). Anyone it wouldn't add (fullbacks the snap counts list as FB) stays out, as before
    alt = offense_pos(y)
    pos = pos.where(pos.isin(POS), wk.player_id.map(alt))
    if (n_alt := int(wk.loc[pos.isin(POS) & wk.player_id.isin(alt), "player_id"].nunique())):
        print(f"  {y}: {n_alt} listed at another position counted where the snap counts have them: "
              + ", ".join(sorted(f"{alt[i]} {g.iloc[0]}" for i, g in wk[wk.player_id.isin(alt)].groupby("player_id")["player_display_name" if "player_display_name" in wk else "player_name"])))
    wk = wk[pos.isin(POS)].copy()
    team = wk["team"] if "team" in wk else wk.get("recent_team")
    d = pd.DataFrame({
        "id": wk.player_id, "w": col(wk, "week").astype(int),
        "tm": team.replace(TEAM).fillna(""), "opp": (wk["opponent_team"] if "opponent_team" in wk else pd.Series("", index=wk.index)).replace(TEAM).fillna(""),
        "cmp": col(wk, "completions"), "att": col(wk, "attempts"), "py": col(wk, "passing_yards"),
        "ptd": col(wk, "passing_tds"), "int": col(wk, "passing_interceptions", "interceptions"),
        "p2": col(wk, "passing_2pt_conversions"), "pfd": col(wk, "passing_first_downs"),
        "car": col(wk, "carries"), "ry": col(wk, "rushing_yards"), "rtd": col(wk, "rushing_tds"),
        "r2": col(wk, "rushing_2pt_conversions"), "rfd": col(wk, "rushing_first_downs"),
        "tgt": col(wk, "targets"), "rec": col(wk, "receptions"), "cy": col(wk, "receiving_yards"),
        "ctd": col(wk, "receiving_tds"), "c2": col(wk, "receiving_2pt_conversions"), "cfd": col(wk, "receiving_first_downs"),
        "fum": col(wk, "sack_fumbles") + col(wk, "rushing_fumbles") + col(wk, "receiving_fumbles"),
        "fl": col(wk, "sack_fumbles_lost") + col(wk, "rushing_fumbles_lost") + col(wk, "receiving_fumbles_lost"),
        "sttd": col(wk, "special_teams_tds"),
        "tsh": col(wk, "target_share"), "ay": col(wk, "receiving_air_yards"), "aysh": col(wk, "air_yards_share"),
        "wopr": col(wk, "wopr"),
        "epa": col(wk, "passing_epa") + col(wk, "rushing_epa") + col(wk, "receiving_epa"),
    })
    meta = {r.player_id: (r.player_display_name if "player_display_name" in wk else r.player_name, p)
            for r, p in zip(wk.itertuples(index=False), pos.loc[wk.index])}

    # snaps (PFR ids -> gsis)
    snap_cov = set()
    try:
        sn = pd.read_csv(f"{RAW}/snap_counts_{y}.csv", low_memory=False)
        sn = sn[sn.game_type == "REG"].merge(pfr2gsis, left_on="pfr_player_id", right_on="pfr_id", how="inner")
        sn = sn.drop_duplicates(["gsis_id", "week"])
        pct = pd.to_numeric(sn.offense_pct, errors="coerce").fillna(0)
        raw_sn = sn
        sn = pd.DataFrame({"id": sn.gsis_id, "w": sn.week.astype(int), "snp": pd.to_numeric(sn.offense_snaps, errors="coerce").fillna(0),
                           "snpp": (pct * 100 if pct.max() <= 1.5 else pct)})
        # Games a player was on the field for but never touched the box score (0 targets, 0 carries): the weekly stats
        # have no row for them, so they'd be left out of games played and every per-game rate. Add them as 0-stat rows.
        have = set(zip(d.id, d.w))
        off = sn.snp > 0
        add = sn[off & pd.Series([(i, w) not in have for i, w in zip(sn.id, sn.w)], index=sn.index)]
        if len(add):
            ppos = dict(zip(pl.gsis_id, pl.position))
            pname = dict(zip(pl.gsis_id, pl.display_name)) if "display_name" in pl.columns else {}
            src = raw_sn.loc[add.index]
            apos = [ppos.get(g) if ppos.get(g) in POS else sp for g, sp in zip(src.gsis_id, src.position)]
            keep = [p in POS for p in apos]
            src, add = src[pd.Series(keep, index=src.index).values], add[pd.Series(keep, index=add.index).values]
            apos = [p for p in apos if p in POS]
            extra = pd.DataFrame({"id": add.id.values, "w": add.w.values,
                                  "tm": src.team.replace(TEAM).fillna("").values,
                                  "opp": src.opponent.replace(TEAM).fillna("").values})
            d = pd.concat([d, extra], ignore_index=True)
            for c in d.columns:
                if c not in ("id", "tm", "opp"):
                    d[c] = d[c].fillna(0)
            for g, nm, p in zip(src.gsis_id, src.player, apos):
                meta.setdefault(g, (pname.get(g) or nm, p))
            print(f"  {y}: added {len(extra)} games played with no box-score stats (0 targets / carries)")
        d = d.merge(sn, on=["id", "w"], how="left")
        snap_cov = set(zip(raw_sn.team.replace(TEAM), raw_sn.week.astype(int)))   # team-weeks with snap counts
    except FileNotFoundError:
        d["snp"], d["snpp"] = 0, 0

    # play-by-play: long TDs (40+/50+) and dropbacks (for routes)
    long_td = None
    drop = None
    pbp_fum = None
    pbp_path = os.path.join(RAW, f"play_by_play_{y}.csv.gz")
    if get(EXTRA["pbp"](y), pbp_path, optional=True, expected=True):   # box scores are in, so play-by-play exists too
        use = ["game_id", "play_id", "week", "season_type", "yards_gained", "pass_touchdown", "rush_touchdown",
               "passer_player_id", "receiver_player_id", "rusher_player_id", "qb_dropback",
               "fumble", "fumble_lost", "fumbled_1_player_id", "fumbled_2_player_id"]
        pbp = pd.read_csv(pbp_path, usecols=lambda c: c in use, low_memory=False)
        pbp = pbp[pbp.season_type == "REG"]
        yds = pd.to_numeric(pbp.yards_gained, errors="coerce").fillna(0)
        parts = []
        for flag, who, key in (("pass_touchdown", "passer_player_id", "ptd"), ("pass_touchdown", "receiver_player_id", "ctd"),
                               ("rush_touchdown", "rusher_player_id", "rtd")):
            for cut in (40, 50):
                hit = pbp[(pbp[flag] == 1) & (yds >= cut)].dropna(subset=[who])
                if len(hit):
                    parts.append(hit.groupby([who, "week"]).size().rename(f"{key}{cut}").reset_index().rename(columns={who: "id", "week": "w"}))
        for p in parts:
            long_td = p if long_td is None else long_td.merge(p, on=["id", "w"], how="outer")
        drop = pbp[pbp.qb_dropback == 1][["game_id", "play_id", "week"]]
        # Fumbles from play-by-play: the weekly stats leave out fumbles on kick and punt returns, which Sleeper scores
        # (fumble lost = the fumbler's team lost it). Replaces fum / fl for every player with pbp coverage.
        if {"fumbled_1_player_id", "fumble_lost"} <= set(pbp.columns):
            fparts = []
            for c in ("fumbled_1_player_id", "fumbled_2_player_id"):
                if c in pbp.columns:
                    f = pbp.dropna(subset=[c])
                    fparts.append(pd.DataFrame({"id": f[c], "w": f.week.astype(int), "fum_p": 1,
                                                "fl_p": pd.to_numeric(f.fumble_lost, errors="coerce").fillna(0).astype(int) if c == "fumbled_1_player_id" else 0}))
            if fparts:
                fb = pd.concat(fparts).groupby(["id", "w"])[["fum_p", "fl_p"]].sum().reset_index()
                pbp_fum = fb
    else:
        print(f"  {y}: no play-by-play; long-TD bonuses and routes left at 0")
    if long_td is not None:
        d = d.merge(long_td, on=["id", "w"], how="left")
    if pbp_fum is not None:
        d = d.merge(pbp_fum, on=["id", "w"], how="left")
        d["fum"] = d.fum_p.fillna(0)
        d["fl"] = d.fl_p.fillna(0)
        d = d.drop(columns=["fum_p", "fl_p"])
    # (Dec 2026) Special-teams-only appearances: the weekly stats list some players with no offensive snap and nothing
    # that scores (returners, coverage players). They aren't offensive games, so they'd cut xFP/G, PPG and every
    # per-game rate (2026: 199 rows, e.g. Max Hurleman Week 12). Dropped only where snap counts exist for that
    # team-week (snap files can lag Monday night; then every row is kept). A return fumble lost or return TD keeps the row.
    zero = d[["att", "car", "tgt", "rec", "py", "ry", "cy", "ptd", "rtd", "ctd", "int", "fl", "sttd"]].fillna(0).abs().sum(axis=1).eq(0)
    ghost = d.snp.fillna(0).eq(0) & zero & pd.Series([(t, w) in snap_cov for t, w in zip(d.tm, d.w)], index=d.index)
    if ghost.any():
        print(f"  {y}: dropped {int(ghost.sum())} special-teams-only rows (0 offensive snaps, nothing scored)")
        d = d[~ghost].copy()

    # routes (past seasons): participation offense players on dropbacks
    if drop is not None and FINAL.get(y):
        part_path = os.path.join(RAW, f"pbp_participation_{y}.csv")
        if get(EXTRA["part"](y), part_path, optional=True):
            pt = pd.read_csv(part_path, usecols=lambda c: c in ("nflverse_game_id", "play_id", "offense_players"), low_memory=False)
            pt = pt.merge(drop, left_on=["nflverse_game_id", "play_id"], right_on=["game_id", "play_id"])
            pt = pt.dropna(subset=["offense_players"]).assign(id=lambda x: x.offense_players.str.split(";")).explode("id")
            rt = pt.groupby(["id", "week"]).size().rename("rt").reset_index().rename(columns={"week": "w"})
            d = d.merge(rt, on=["id", "w"], how="left")

    # expected fantasy points (optional)
    ep_path = os.path.join(RAW, f"ep_weekly_{y}.csv")
    if get(EXTRA["ep"](y), ep_path, optional=True):
        ep = pd.read_csv(ep_path, low_memory=False)
        xcol = next((c for c in ("total_fantasy_points_exp", "fantasy_points_ppr_exp") if c in ep.columns), None)
        if xcol and "player_id" in ep.columns and "week" in ep.columns:
            e = ep[["player_id", "week"]].rename(columns={"player_id": "id", "week": "w"})
            e["xfp"] = pd.to_numeric(ep[xcol], errors="coerce")
            ecol = lambda c: pd.to_numeric(ep[c], errors="coerce").fillna(0) if c in ep.columns else 0.0
            e["rec_x"], e["ptd_x"], e["int_x"] = ecol("receptions_exp"), ecol("pass_touchdown_exp"), ecol("pass_interception_exp")
            qb = ep["position"].eq("QB") if "position" in ep.columns else False
            e["td_x"] = ecol("rush_touchdown_exp") + ecol("rec_touchdown_exp") + (ecol("pass_touchdown_exp") * qb if "position" in ep.columns else 0)
            e["pxfp"], e["rxfp"] = ecol("pass_fantasy_points_exp"), ecol("rush_fantasy_points_exp")
            e["w"] = pd.to_numeric(e.w, errors="coerce")
            d = d.merge(e.dropna(subset=["w"]).astype({"w": int}).drop_duplicates(["id", "w"]), on=["id", "w"], how="left")
            # no ep row: 0 when ep_weekly has that team's game (he had no opportunity), null when it doesn't (not
            # published yet, e.g. Monday night): null rows stay out of xFP/G on the page
            if "posteam" in ep.columns:
                epcov = set(zip(ep.posteam.replace(TEAM), pd.to_numeric(ep.week, errors="coerce")))
                hasg = pd.Series([(t, w) in epcov for t, w in zip(d.tm, d.w)], index=d.index)
                for c in EP_COLS:
                    d.loc[d[c].isna() & hasg, c] = 0.0

    for c in COLS:
        if c not in d.columns:
            d[c] = None if c in EP_COLS else 0   # no ep_weekly file at all: xFP unknown, not 0
    # (Dec 12) a share divided by a team total of 0 comes through as infinity in some old seasons' source files: unknown
    d = d.replace([float("inf"), float("-inf")], float("nan"))
    # (Dec 12) unrecorded columns in a finished season -> null (see COV_COLS)
    if FINAL.get(y):
        tg = [d.tm, d.w]
        for c in COV_COLS:
            v = pd.to_numeric(d[c], errors="coerce").fillna(0)
            rec = v.ne(0).groupby(tg).transform("any")
            d[c] = v.where(rec)   # NaN -> written as null
        snapped = pd.Series([(t, w) in snap_cov for t, w in zip(d.tm, d.w)], index=d.index)
        for c in SNAP_COLS:
            d[c] = pd.to_numeric(d[c], errors="coerce").where(snapped)
        gone = [c for c in COV_COLS + SNAP_COLS if d[c].isna().all()]
        part = {c: round(float(d[c].isna().mean()), 3) for c in COV_COLS + SNAP_COLS if c not in gone and d[c].isna().any()}
        if gone or part:
            print(f"  {y}: not recorded: {', '.join(gone) or 'none'}; partly (share of rows null): {part or 'none'}")
    d = d.sort_values(["id", "w"])
    rounding = {"snpp": 1, "tsh": 3, "aysh": 3, "wopr": 3, "epa": 2, "xfp": 1, "rec_x": 2, "ptd_x": 3, "int_x": 3, "td_x": 3, "pxfp": 1, "rxfp": 1}
    players = {}
    for pid, g in d.groupby("id"):
        name, p = meta.get(pid, ("", ""))
        rows = []
        for r in g.itertuples(index=False):
            rows.append([(getattr(r, c) or "") if c in ("tm", "opp") else
                         (None if c in NULLABLE and (getattr(r, c) is None or pd.isna(getattr(r, c))) else num(getattr(r, c), rounding.get(c, 0)))
                         for c in COLS])
        o = {"n": name, "pos": p, "rows": rows}
        if pid in sleeper:
            o["sl"] = sleeper[pid]
        players[pid] = o
    out = {"season": y, "final": FINAL.get(y, False), "built": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
           "weeks": int(d.w.max()) if len(d) else 0, "cols": COLS, "players": players}
    try:
        role_priors(y, players)
    except Exception as e:  # noqa: BLE001  (optional: the page keeps the older forecast without it)
        print(f"  ({y}: role priors skipped: {type(e).__name__}: {e})")
    if FINAL.get(y):
        out["missing"] = [c for c in COV_COLS + SNAP_COLS if d[c].isna().all()]   # (Dec 12) columns the source didn't record this season
    if k_rows:
        out["k_cols"], out["k"] = K_COLS, k_rows
    # team defense (D/ST Schedule Edge): optional, never blocks the players
    try:
        if os.path.exists(pbp_path):
            team_path = os.path.join(RAW, f"stats_team_week_{y}.csv")
            dfb = build_def(pbp_path, team_path if get(EXTRA["team"](y), team_path, optional=True) else None)
            if dfb:
                out["def"] = dfb
    except Exception as e:  # noqa: BLE001
        print(f"  (def block skipped: {e})")
    return out


UDFA = 262        # the draft pick an undrafted player counts as (one past the last pick; NUMBERS N182)
PRIOR_MIN = 4     # games last season for his points a game to count (NUMBERS N182)


def role_priors(y, players):
    """(Dec 22 2026) The Role Forecast's inputs that aren't in this season's games (index.html RF3; scripts/backtests/role_v3): "rf" on each RB / WR / TE =
    [PPR points a game last season (null under 4 games), NFL season (1 = rookie; null unknown), overall draft pick (262 = undrafted)].
    Last season's games are counted the way this file counts them (1+ offensive snap, or something in the box score) and scored by
    nflverse's own PPR. Nothing is written when last season has no snap counts (before 2012). Never blocks the players."""
    p = y - 1
    sp, np_ = os.path.join(RAW, f"stats_player_week_{p}.csv"), os.path.join(RAW, f"snap_counts_{p}.csv")
    if not (get(f"{REL}/stats_player/stats_player_week_{p}.csv", sp, optional=True) and get(f"{REL}/snap_counts/snap_counts_{p}.csv", np_, optional=True)):
        print(f"  {y}: no role priors ({p} stats or snap counts missing)")
        return 0
    w = pd.read_csv(sp, low_memory=False)
    w = w[w.season_type == "REG"].drop_duplicates(["player_id", "week"])
    w = pd.DataFrame({"id": w.player_id, "w": col(w, "week").astype(int), "pts": col(w, "fantasy_points_ppr"),
                      "touch": col(w, "carries") + col(w, "targets") + col(w, "attempts")})
    sn = pd.read_csv(np_, low_memory=False)
    sn = sn[sn.game_type == "REG"].merge(pfr2gsis, left_on="pfr_player_id", right_on="pfr_id", how="inner").drop_duplicates(["gsis_id", "week"])
    sn = pd.DataFrame({"id": sn.gsis_id, "w": sn.week.astype(int), "snp": pd.to_numeric(sn.offense_snaps, errors="coerce").fillna(0)})
    g = w.merge(sn, on=["id", "w"], how="outer").fillna({"pts": 0, "touch": 0, "snp": 0})
    g = g[(g.snp > 0) | (g.touch > 0) | (g.pts != 0)].groupby("id").pts.agg(["mean", "size"])
    ppg = {i: round(float(r["mean"]), 2) for i, r in g.iterrows() if r["size"] >= PRIOR_MIN}
    info = pl.drop_duplicates("gsis_id").set_index("gsis_id")
    rook, pick = pd.to_numeric(info.rookie_season, errors="coerce"), pd.to_numeric(info.draft_pick, errors="coerce")
    n = 0
    for pid, o in players.items():
        if o["pos"] not in ("RB", "WR", "TE"):
            continue
        r0, d0 = rook.get(pid), pick.get(pid)
        o["rf"] = [ppg.get(pid), None if r0 is None or pd.isna(r0) else max(1, y - int(r0) + 1), UDFA if d0 is None or pd.isna(d0) else int(d0)]
        n += 1
    print(f"  {y}: role priors on {n} players, {sum(1 for o in players.values() if o.get('rf') and o['rf'][0] is not None)} with a {p} season")
    return n


def check(y, new, old):
    n = len(new["players"])
    if n == 0:
        return f"{y}: no players"
    if sum(len(p["rows"]) for p in new["players"].values()) < n:
        return f"{y}: empty rows"
    if old and old.get("players") and n < (1 - MAX_DROP) * len(old["players"]):
        return f"{y}: {n} players, down from {len(old['players'])}"
    if new["final"] and n < MIN_FINAL:
        return f"{y}: only {n} players in a completed season"
    return None


ROUTES_FROM = 2016   # the first season nflverse has route counts for
def waits_for_routes(old, y):
    """(Dec 22, 2026, this site) Route counts come out weeks after a season ends. A finished season without them is built
    again every day until it has them; frozen in January, it would never give next season's Pre-Season board last
    season's first downs per route."""
    return y >= ROUTES_FROM and "rt" in (old.get("missing") or [])


problems, index = [], []
# (Dec 12) newest first, so the current season (what Tuesday's Weekly Report reads) is built before any older season
# that's missing (1999-2015 are built once, on the first run after they were added); and a season that throws is
# recorded as a problem and skipped, never stopping the seasons after it
for y in sorted(FINAL, reverse=True):
    old = old_file(y)
    if old and old.get("final") and not REBUILD and not waits_for_routes(old, y):
        index.append({"season": y, "final": True, "built": old.get("built"), "weeks": old.get("weeks")})
        continue
    print(f"building {y}…")
    try:
        new = build(y)
    except Exception as e:  # noqa: BLE001
        problems.append(f"{y}: build failed ({type(e).__name__}: {e})")
        if old:
            index.append({"season": y, "final": bool(old.get("final")), "built": old.get("built"), "weeks": old.get("weeks")})
        continue
    if old and old.get("def") and not new.get("def"):   # no play-by-play today: yesterday's defense games beat none
        new["def"] = old["def"]
        print(f"::warning::{y}: no play-by-play, so defense stats are carried over from the last build")
    bad = check(y, new, old)
    if bad:
        problems.append(bad)
        if old:
            index.append({"season": y, "final": bool(old.get("final")), "built": old.get("built"), "weeks": old.get("weeks")})
        continue
    path = os.path.join(OUT, f"{y}.json")
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump(new, f, separators=(",", ":"), allow_nan=False)
    os.replace(path + ".tmp", path)
    raw = os.path.getsize(path)
    with open(path, "rb") as f:
        gz = len(gzip.compress(f.read()))
    print(f"  {y}: {len(new['players'])} players, {sum(len(p['rows']) for p in new['players'].values())} games, "
          f"{raw // 1024} KB ({gz // 1024} KB gzipped), Sleeper IDs on {sum('sl' in p for p in new['players'].values())}")
    index.append({"season": y, "final": new["final"], "built": new["built"], "weeks": new["weeks"]})

with open(os.path.join(OUT, "index.json"), "w", encoding="utf-8") as f:
    json.dump({"current": CUR, "cols": COLS, "seasons": sorted(index, key=lambda s: -s["season"])}, f, separators=(",", ":"), allow_nan=False)

# (Dec 12) players.json: each player's first and last season in these files, by gsis id ("g"), Sleeper id ("s") and
# "name|POS" ("n"), so the page's Career view loads only the seasons a player played (28 season files otherwise)
span = {"g": {}, "s": {}, "n": {}}
for e in index:
    sd = old_file(e["season"])
    for gid, p in ((sd or {}).get("players") or {}).items():
        for key, k in (("g", gid), ("s", p.get("sl")), ("n", f"{p.get('n', '')}|{p.get('pos', '')}")):
            if not k:
                continue
            a = span[key].get(k)
            span[key][k] = [min(a[0], e["season"]), max(a[1], e["season"])] if a else [e["season"], e["season"]]
with open(os.path.join(OUT, "players.json"), "w", encoding="utf-8") as f:
    json.dump(span, f, separators=(",", ":"), allow_nan=False)
print(f"players.json: {len(span['g'])} players")

if problems:
    print("::error::Stats build problems (old files kept):\n  " + "\n  ".join(problems))
    sys.exit(1)
