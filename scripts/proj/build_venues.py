"""Write data/venues.json: when and where each of this season's games is played, for the Weather tab (Dec 23 2026, owner: "I really like this weekly weather report. Can we add something
like this under our weekly tab?"). The page asks for the forecast itself, live, so this file holds no weather.

From nflverse's schedule (games.csv: kickoff in Eastern time, stadium) and stadiums.json (where each stadium is and what kind of roof it has, the same list weather.py uses).
  g:  [week, home, away, kickoff in UTC or null when no time is posted, stadium id]
  st: stadium id -> [name, city, latitude, longitude, roof]; roof is "open", "dome" or "retractable"; a stadium that isn't on the list has nulls, and the tab says it has no forecast for it
  tm: team -> nickname
Run after build_lines.py in the Tuesday refresh and the projection runs, so a moved kickoff is picked up. Checks itself; a bad result leaves the old file and exits 1.
Usage: python scripts/proj/build_venues.py <raw dir with games.csv> data/venues.json
"""
import json
import os
import sys
from datetime import datetime, timezone

import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import weather  # noqa: E402  (load_stadiums, kickoff_utc)

TEAM = {"OAK": "LV", "LVR": "LV", "SD": "LAC", "SDG": "LAC", "STL": "LA", "LAR": "LA", "JAC": "JAX", "WSH": "WAS"}
NICK = {"ARI": "Cardinals", "ATL": "Falcons", "BAL": "Ravens", "BUF": "Bills", "CAR": "Panthers", "CHI": "Bears", "CIN": "Bengals", "CLE": "Browns", "DAL": "Cowboys", "DEN": "Broncos", "DET": "Lions",
        "GB": "Packers", "HOU": "Texans", "IND": "Colts", "JAX": "Jaguars", "KC": "Chiefs", "LA": "Rams", "LAC": "Chargers", "LV": "Raiders", "MIA": "Dolphins", "MIN": "Vikings", "NE": "Patriots",
        "NO": "Saints", "NYG": "Giants", "NYJ": "Jets", "PHI": "Eagles", "PIT": "Steelers", "SEA": "Seahawks", "SF": "49ers", "TB": "Buccaneers", "TEN": "Titans", "WAS": "Commanders"}
CITY = {"ATL97": "Atlanta, GA", "BAL00": "Baltimore, MD", "BOS00": "Foxborough, MA", "BUF00": "Orchard Park, NY", "CAR00": "Charlotte, NC", "CHI98": "Chicago, IL", "CIN00": "Cincinnati, OH",
        "CLE00": "Cleveland, OH", "DAL00": "Arlington, TX", "DEN00": "Denver, CO", "DET00": "Detroit, MI", "GNB00": "Green Bay, WI", "HOU00": "Houston, TX", "IND00": "Indianapolis, IN",
        "JAX00": "Jacksonville, FL", "KAN00": "Kansas City, MO", "LAX01": "Inglewood, CA", "MIA00": "Miami Gardens, FL", "MIN01": "Minneapolis, MN", "NAS00": "Nashville, TN", "NOR00": "New Orleans, LA",
        "NYC01": "East Rutherford, NJ", "PHI00": "Philadelphia, PA", "PHO00": "Glendale, AZ", "PIT00": "Pittsburgh, PA", "SEA00": "Seattle, WA", "SFO01": "Santa Clara, CA", "TAM00": "Tampa, FL",
        "VEG00": "Las Vegas, NV", "WAS00": "Landover, MD", "FRA00": "Frankfurt, Germany", "GER00": "Munich, Germany", "MUN01": "Munich, Germany", "LON00": "London, England", "LON02": "London, England",
        "MAD01": "Madrid, Spain", "MEL00": "Melbourne, Australia", "MEX00": "Mexico City, Mexico", "PAR00": "Paris, France", "RIO00": "Rio de Janeiro, Brazil", "SAO00": "São Paulo, Brazil"}


def build(games):
    """The document for the newest season in games.csv."""
    g = games[games.game_type == "REG"]
    g = g[g.season == g.season.max()].sort_values(["week", "gameday", "gametime"])
    S = weather.load_stadiums(); rows, st = [], {}
    for r in g.itertuples(index=False):
        name = r.stadium if isinstance(r.stadium, str) else ""
        sid = S["by_name"].get(name, r.stadium_id)
        sid = sid if isinstance(sid, str) else f"?{TEAM.get(r.home_team, r.home_team)}"
        try:
            ko = weather.kickoff_utc(r.gameday, r.gametime).strftime("%Y-%m-%dT%H:%MZ")
        except (TypeError, ValueError):   # no date or no time posted yet
            ko = None
        rows.append([int(r.week), TEAM.get(r.home_team, r.home_team), TEAM.get(r.away_team, r.away_team), ko, sid])
        lat, lon, roof = S["ids"].get(sid, [None, None, None])
        st[sid] = [name, CITY.get(sid, ""), lat, lon, roof]
    return {"season": int(g.season.max()), "built": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "cols": ["w", "home", "away", "ko", "st"], "g": rows, "st": st, "tm": NICK}


def check(doc):
    """What a season's schedule always has: a team plays once a week at most, every team has a nickname, nearly every stadium is known."""
    bad = []
    seen = [(w, t) for w, h, a, _, _ in doc["g"] for t in (h, a)]
    if len(doc["g"]) < 200:
        bad.append(f"only {len(doc['g'])} games")
    if len(seen) != len(set(seen)):
        bad.append("a team plays twice in one week")
    if {t for _, t in seen} - set(NICK):
        bad.append(f"unknown teams {sorted({t for _, t in seen} - set(NICK))}")
    lost = [r for r in doc["g"] if doc["st"][r[4]][2] is None]
    if len(lost) > 8:
        bad.append(f"{len(lost)} games at stadiums that aren't in stadiums.json")
    return bad


def main(raw, out):
    games = pd.read_csv(f"{raw}/games.csv", low_memory=False)
    doc = build(games); bad = check(doc)
    if bad:
        print("::error::venues.json kept as it was: " + "; ".join(bad)); return 1
    for sid, x in doc["st"].items():
        if x[2] is None:
            print(f"::warning::no place on file for {sid} {x[0]}: add it to scripts/proj/stadiums.json")
    try:   # the same games again: leave the file, so a run without news makes no commit
        with open(out, encoding="utf-8") as f:
            old = json.load(f)
        if {k: v for k, v in old.items() if k != "built"} == json.loads(json.dumps({k: v for k, v in doc.items() if k != "built"})):
            print("venues.json: nothing changed"); return 0
    except (OSError, ValueError):
        pass
    with open(out + ".tmp", "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(out + ".tmp", out)
    print(f"venues.json: {doc['season']}, {len(doc['g'])} games at {len(doc['st'])} stadiums, {sum(r[3] is None for r in doc['g'])} without a time"); return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1], sys.argv[2]))
