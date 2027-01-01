"""Build data/sleeper_week.json: Sleeper's projected stat lines for the next two weeks (QB / RB / WR / TE).

Usage: python3 scripts/proj/build_sleeper_week.py [ROS_JSON] [OUT_PATH]   (default data/projections_ros.json, data/sleeper_week.json)

Why: the weekly matchup model (data/proj.json) was built and graded as a blend with Sleeper's own weekly projection
(scripts/proj/README.md: average miss 4.65 blended, 4.70 Sleeper, 4.81 ours alone, 2026 Weeks 1-12). The Stats page always
blended them; until Dec 21, 2026 the rest of the site used ours alone. engines/vorp.js does the blend, in the league's
own scoring, so this file keeps Sleeper's stat lines rather than points.

Two weeks: the week in progress and the one after it, because the site moves on to the next week once most of a week's
games are over. Each week: {"cols": [Sleeper stat keys], "p": {sleeper id: [values]}}; zeros are left out of nothing, so a
player missing from a week isn't projected by Sleeper at all. A week that doesn't load, or has too few players,
keeps the last build's numbers for it (same season), and is left out if there are none (the site then uses our own). Writes nothing and exits 1 if no week loads; exits 0 without writing when no weeks remain.
Offline testing: SLEEPER_PROJ_DIR = a folder with proj-<week>.json responses.
"""
from __future__ import annotations

import json
import os
import re
import sys
import time
import urllib.request
from datetime import datetime, timezone

URL = "https://api.sleeper.com/projections/nfl/{s}/{w}?season_type=regular&position[]=QB&position[]=RB&position[]=WR&position[]=TE"
POS = {"QB", "RB", "WR", "TE"}
LAST_WEEK = 18   # the regular season's last week, since 2021
# a normal week has 400+ projected players (407 in Week 15 of 2026); a six-team bye week still has over 300
MIN_PLAYERS = 200
# not stats: draft position, Sleeper's own point totals, games
SKIP = re.compile(r"adp|^pts_|^gp$|^gms|^rank")
UA = {"User-Agent": "redraft-trade-calc build (github.com/calverrd/redraft-trade-calc)"}


def get(url: str):
    for i in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
                return json.load(r)
        except Exception as e:  # noqa: BLE001 - retried, then reported
            if i == 2:
                print(f"Sleeper projections failed: {e}", file=sys.stderr)
                return None
            time.sleep(5 * (i + 1))


def week_table(rows, season: int, week: int):
    """One week's {"cols", "p"}, or None if the response isn't a full week of this season."""
    st = {}
    for x in rows if isinstance(rows, list) else []:
        x = x or {}
        pos = (x.get("player") or {}).get("position")
        s = x.get("stats") or {}
        if pos not in POS or not x.get("player_id") or str(x.get("season")) != str(season) or int(x.get("week") or 0) != week:
            continue
        line = {k: round(float(v), 2) for k, v in s.items() if isinstance(v, (int, float)) and v and not SKIP.search(k)}
        if line and s.get("pts_ppr"):
            st[str(x["player_id"])] = line
    if len(st) < MIN_PLAYERS:
        return None
    cols = sorted({k for line in st.values() for k in line})
    return {"cols": cols, "p": {i: [line.get(c, 0) for c in cols] for i, line in sorted(st.items())}}


def main() -> int:
    src = sys.argv[1] if len(sys.argv) > 1 else "data/projections_ros.json"
    out = sys.argv[2] if len(sys.argv) > 2 else "data/sleeper_week.json"
    ros = json.load(open(src))
    season, asof = int(ros["season"]), int(ros["asofWeek"])
    want = [w for w in (asof + 1, asof + 2) if w <= LAST_WEEK]
    if not want:
        print("no regular-season weeks left")
        return 0
    d, weeks, fresh = os.environ.get("SLEEPER_PROJ_DIR"), {}, 0
    try:
        old = json.load(open(out))
        old = old["weeks"] if int(old["season"]) == season else {}
    except (OSError, ValueError, KeyError):
        old = {}
    for w in want:
        rows = json.load(open(f"{d}/proj-{w}.json")) if d and os.path.exists(f"{d}/proj-{w}.json") else None if d else get(URL.format(s=season, w=w))
        t = week_table(rows, season, w)
        if t:
            weeks[str(w)] = t
            fresh += 1
        elif str(w) in old:
            weeks[str(w)] = old[str(w)]
            print(f"::warning::week {w}: no full set of projections, the last build's kept")
        else:
            print(f"::warning::week {w}: no full set of projections, left out")
    if not fresh:
        return 1
    doc = {"built": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "season": season, "source": "Sleeper projections API", "weeks": weeks}
    with open(out + ".tmp", "w") as f:
        json.dump(doc, f, separators=(",", ":"))
    os.replace(out + ".tmp", out)
    print(f"{out}: " + ", ".join(f"week {w} {len(t['p'])} players" for w, t in weeks.items()))
    return 0


if __name__ == "__main__":
    sys.exit(main())
