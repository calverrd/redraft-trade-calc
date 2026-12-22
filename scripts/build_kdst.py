#!/usr/bin/env python3
"""Kicker and team-defense projections for every remaining week -> data/kdst.json (Waivers streamers, K / DST values).

Usage: python3 scripts/build_kdst.py RAW_DIR STATS_JSON OUT [PLAYERS_JSON]
  RAW_DIR    nflverse files from fetch_nflverse.py + build_stats.py (games.csv, stats_player_week_<season>.csv,
             db_playerids.csv)
  STATS_JSON build_stats.py's file for the season (its "k" and "def" blocks: team kicking and defense by game)

The projection is dynasty-trade-calc's Schedule Edge K / D/ST model, run through its own port, scripts/proj/kdst_log.py
(copied unchanged from dynasty-trade-calc; its ours() function; the same formulas as stats.html), in standard scoring:
  D/ST game = avg + 0.172 (own - avg) + 0.15 opp_effect - s (0.406 (opp_implied - league_implied) + 0.062), s = avg / 6.16
  K game    = avg + 0.191 (own - avg) + 0.076 (implied - league_implied) + 0.069 spread + 0.367 fixed dome - 0.346 outdoors from Week 13 on - 0.071
              (Dec 22, second version: the point spread and the cold are new. Fit on 2000-2025; each season 2004-2025 by weights fit on earlier ones it
              put the better of two kickers first 56.8% of the time, from 56.3%, ahead in 18 of 22 seasons; since 2018 the gain is small, +0.14 points)
Implied team totals come from the posted betting line in nflverse's schedule (build_lines.py), or, for weeks with no
line yet, from each team's last 6 posted lines ("est"). Backtested there on 2018-2025: ahead of Sleeper's in 7 of 8 seasons at both positions; in 2026
so far defenses are ahead (61.7% of pairs right against 60.8%) and kickers behind (53.2% against 54.6%). Graded live there by kdst_log.py.

Each team's kicker = the kicker who kicked for it in its latest game (nflverse weekly stats), as a Sleeper id: from
DynastyProcess's id table, else this site's data/players.json (its gsis id, then a unique kicker name on that team). A team whose
kicker can't be matched still gets its D/ST and its K number (kicker null).
Writes nothing and exits 1 if too few teams get a kicker projection, or a defense projection, for the first remaining
week (under 90% of the teams on that week's schedule, or under MIN_TEAMS); exits 0 with nothing written when no regular-season week is left.
"""
import json
import os
import shutil
import sys
import tempfile
from datetime import datetime, timezone

import pandas as pd

RAW, STATS, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
PLAYERS = sys.argv[4] if len(sys.argv) > 4 else None
HERE = os.path.dirname(os.path.abspath(__file__))
MIN_TEAMS = 24   # a week has 26-32 teams playing (at most six on a bye); under this = a bad schedule or build
TEAM = {"OAK": "LV", "LVR": "LV", "SD": "LAC", "SDG": "LAC", "STL": "LA", "LAR": "LA", "JAC": "JAX", "WSH": "WAS"}
# nflverse calls the Rams "LA"; this site (Sleeper's DST ids, players.json, the ESPN adapter) uses "LAR". The output is
# keyed by the site's team ids (Gemini, Dec 19: an "LA" key made a second, unowned Rams defense).
SITE_TEAM = {"LA": "LAR"}


def main():
    stats = json.load(open(STATS, encoding="utf-8"))
    season = int(stats["season"])
    g = pd.read_csv(os.path.join(RAW, "games.csv"), low_memory=False)
    g = g[(g.game_type == "REG") & (g.season == season)]
    left = sorted(int(w) for w in g[g.home_score.isna()].week.unique())
    if not left:
        print(f"kdst.json: no regular-season week left in {season}; nothing written")
        return 0

    # kdst_log.py reads DATA/stats/<season>.json and DATA/lines.json, and takes RAW and DATA from argv at import
    data = tempfile.mkdtemp()
    os.makedirs(os.path.join(data, "stats"))
    shutil.copy(STATS, os.path.join(data, "stats", f"{season}.json"))
    sys.path.insert(0, os.path.join(HERE, "proj"))
    import build_lines
    build_lines.main(RAW, os.path.join(data, "lines.json"))
    argv, sys.argv = sys.argv, ["kdst_log.py", RAW, data]
    import kdst_log as KL
    sys.argv = argv

    weeks, teams = [], {}
    for w in left:
        o = KL.ours(season, w)
        if not o:
            continue
        weeks.append(w)
        for tm0, (k, dst, src) in o.items():
            tm = SITE_TEAM.get(tm0, tm0)
            t = teams.setdefault(tm, {"kicker": None, "k": {}, "dst": {}, "src": {}})
            if k is not None:
                t["k"][str(w)] = k
            if dst is not None:
                t["dst"][str(w)] = dst
            t["src"][str(w)] = src
    # both sides must be there (Dec 21, 2026: a file with every kicker and no defense passed an either-or count)
    n = {side: sum(1 for t in teams.values() if str(left[0]) in t[side]) for side in ("k", "dst")}
    wk0 = g[g.week == left[0]]
    need = max(MIN_TEAMS, 0.9 * len(set(wk0.home_team) | set(wk0.away_team)))   # 90%: hand-set, allows two or three gaps
    if min(n.values()) < need:
        print(f"::error::kdst.json: week {left[0]} has {n['k']} kickers and {n['dst']} defenses projected, under {need:.0f}; not written")
        return 1

    # each team's latest kicker -> Sleeper id
    wk = pd.read_csv(os.path.join(RAW, f"stats_player_week_{season}.csv"), low_memory=False)
    pos = wk["position"] if "position" in wk else wk.get("position_group")
    kk = wk[(pos == "K") & (wk.get("season_type", "REG") == "REG")].copy()
    att = sum(pd.to_numeric(kk[c], errors="coerce").fillna(0) for c in ("fg_att", "pat_att") if c in kk.columns)
    kk = kk[att > 0]
    team_col = "team" if "team" in kk.columns else "recent_team"
    kk["tm"] = kk[team_col].replace(TEAM).replace(SITE_TEAM)
    latest = kk.sort_values("week").groupby("tm").tail(1)
    ids = pd.read_csv(os.path.join(RAW, "db_playerids.csv"), low_memory=False, dtype=str).dropna(subset=["gsis_id", "sleeper_id"])
    sl = dict(zip(ids.gsis_id, ids.sleeper_id.str.replace(r"\.0$", "", regex=True)))
    # fallbacks from the site's own crosswalk: gsis id, then a kicker name that only one Sleeper kicker has
    by_gsis, by_name = {}, {}
    if PLAYERS and os.path.exists(PLAYERS):
        for sid, row in json.load(open(PLAYERS, encoding="utf-8"))["p"].items():
            if row[1] != "K":
                continue
            if row[5]:
                by_gsis[row[5]] = sid
            if row[2]:   # name fallback: kickers on a team only, keyed with it (retired kickers keep no team)
                by_name.setdefault((row[0].lower(), row[2]), []).append(sid)
    matched = 0
    for r in latest.itertuples(index=False):
        t = teams.get(r.tm)
        if t is None:
            continue
        name = getattr(r, "player_display_name", None) or getattr(r, "player_name", "") or ""
        cands = by_name.get((name.lower(), r.tm), [])
        t["kicker"] = sl.get(r.player_id) or by_gsis.get(r.player_id) or (cands[0] if len(cands) == 1 else None)
        t["kName"] = name
        matched += t["kicker"] is not None

    out = {"updated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "season": season, "weeks": weeks,
           "scoring": "standard (Sleeper's default K and DEF scoring)",
           "source": "Schedule Edge K / D/ST model (dynasty-trade-calc, via scripts/proj/kdst_log.py); lines from nflverse schedules",
           "teams": teams}
    with open(OUT + ".tmp", "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"), allow_nan=False)
    os.replace(OUT + ".tmp", OUT)
    print(f"kdst.json: {len(teams)} teams, weeks {weeks}, kickers matched {matched}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
