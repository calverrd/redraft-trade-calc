"""Bring the weather in data/proj.json up to date before each group of kickoffs (Dec 23 2026; week-refresh.yml). This repo only.

The dynasty site builds its projections again on game days, forecast and all. Here build_proj.py runs once a day, at 3 am Central, and week-refresh.yml only brings
Sleeper's numbers up to date before kickoffs, so the weather in a night game would be 16 hours old, at the day-ahead share (wx.py SHARE). This does the same for it:
the same rule and shares (wx.py for_build, untouched) for this week's games still to be played, from a forecast an hour or so before kickoff. A game that has kicked off
keeps what the last run gave it. Only "wx" in proj.json changes ("wx.built" is the forecast's own time; "built" stays the projections').

No answer from the service: the file stays as it is while its forecast is under a day old, then the weather comes out (wx.py KEEP_H), as in a build.
Kickoffs and stadiums come from data/venues.json, so it needs no download and no pandas.
Usage: python3 scripts/proj/refresh_wx.py [data directory]
"""
import json
import os
import sys
from collections import namedtuple
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import weather  # noqa: E402  (its clock: Eastern time, as nflverse's schedule)
import wx  # noqa: E402

Game = namedtuple("Game", "home_team away_team gameday gametime stadium stadium_id")


class Games(list):
    """The week's games in the one shape wx.py reads: a schedule table's rows."""
    def itertuples(self, index=False):
        return iter(self)


def week_games(venues, season, week):
    out = Games()
    for w, home, away, ko, sid in venues["g"] if venues.get("season") == season else []:
        if w == week and ko:   # no time posted yet: no forecast, as in a build
            t = datetime.strptime(ko, "%Y-%m-%dT%H:%MZ").replace(tzinfo=timezone.utc).astimezone(weather.ET)
            out.append(Game(home, away, t.strftime("%Y-%m-%d"), t.strftime("%H:%M"), None, sid))
    return out


def main(data="data", now=None, ask=wx.fetch):
    path = os.path.join(data, "proj.json")
    with open(path, encoding="utf-8") as f:
        doc = json.load(f)
    with open(os.path.join(data, "venues.json"), encoding="utf-8") as f:
        todo = week_games(json.load(f), doc["season"], doc["week"])
    if not todo:   # nothing to go by: an empty answer here would take the weather out of every number
        print(f"::warning::weather: venues.json has no games for {doc['season']} Week {doc['week']}; proj.json left as it is"); return 0
    new, old = wx.for_build(todo, doc, doc["season"], doc["week"], now, ask), doc.get("wx")
    if (new or {}).get("kept") or new == old:
        print("  proj.json left as it is"); return 0
    if new is None:
        del doc["wx"]
    else:
        doc["wx"] = new
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump(doc, f, separators=(",", ":"), allow_nan=False)
    os.replace(path + ".tmp", path)
    print(f"  weather in proj.json: {'none' if new is None else new['built']}"); return 0


if __name__ == "__main__":
    sys.exit(main(*sys.argv[1:2]))
