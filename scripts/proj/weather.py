"""Game-day weather and roof tags for the weekly projections, and the WR rain adjustment (shadow by default).

From the Stage 1 weather lab (swarm/proj-lab, scripts/backtests/proj_weather_lab/): same stadium lookup (stadiums.json,
copied from the lab), same window (the hourly rows overlapping kickoff to kickoff + 3h15m), same terms (rain light
> 0 and < 6 mm, heavy >= 6 mm; indoor zeroed; dome and road_in_dome tags). Live data: the Open-Meteo forecast API.

The WR rain multiplier passed on the lab's historical-forecast source (near-realized, short lead), and did NOT pass on
the true day-ahead forecast (previous runs, day 1). So build_proj.py applies it only with PROJ_WEATHER_WR=1; otherwise
it only writes a shadow log (PROJ_WEATHER_LOG=folder) with each WR's projection before and after. Hand-set numbers:
NUMBERS N131-N133. Every failure (no network, a bad response, an unmapped stadium) leaves projections unchanged.
"""
from __future__ import annotations

import json
import os
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

HERE = os.path.dirname(os.path.abspath(__file__))
API = "https://api.open-meteo.com/v1/forecast"
# the lab's forecast set, and (Dec 23) gusts: logged only, no term reads them (NOTES J37)
HOURLY = ["rain", "snowfall", "wind_speed_10m", "temperature_2m", "precipitation_probability", "wind_gusts_10m"]
ET = ZoneInfo("America/New_York")   # nflverse gametime is US Eastern for every game
WINDOW = timedelta(hours=3, minutes=15)   # N131: kickoff to kickoff + 3h15m (the lab's window)
RAIN_HEAVY_MM = 6.0                       # N132: light > 0 and < 6 mm, heavy >= 6 mm (the lab's cut, weather research)
# N133: WR multiplier terms, the lab's least-squares fit on the historical-forecast source for test season 2026
# (fit on 2021-2025 residuals): pred = base x (1 + b_light x rain_light + b_heavy x rain_heavy)
B_WR = {"rain_light": -0.101, "rain_heavy": -0.135}
TIMEOUT_S = 20


def load_stadiums():
    with open(os.path.join(HERE, "stadiums.json")) as f:
        return json.load(f)


def home_open_map(games, stadiums):
    """team -> its usual home stadium is open-air (for road_in_dome), from 2021 on, as in the lab."""
    out = {}
    g = games[(games.game_type == "REG") & (games.season >= 2021)]
    for team, grp in g.groupby("home_team"):
        sid = grp.stadium_id.mode().iloc[0]
        out[team] = stadiums["ids"].get(sid, [0, 0, "open"])[2] == "open"
    return out


def kickoff_utc(gameday, gametime):
    return datetime.strptime(f"{gameday} {gametime}", "%Y-%m-%d %H:%M").replace(tzinfo=ET).astimezone(timezone.utc)


def fetch_open_meteo(lat, lon, start, end, opener=urllib.request.urlopen):
    q = urllib.parse.urlencode(dict(latitude=lat, longitude=lon, start_date=start, end_date=end, timezone="GMT",
                                    hourly=",".join(HOURLY), wind_speed_unit="mph", temperature_unit="fahrenheit",
                                    precipitation_unit="mm"))
    req = urllib.request.Request(f"{API}?{q}", headers={"Accept": "application/json"})
    with opener(req, timeout=TIMEOUT_S) as r:
        return json.loads(r.read().decode("utf-8"))


def window_weather(hourly, ko):
    """Sums / means over the hourly rows whose hour overlaps [ko, ko + WINDOW), as the lab's fetch did."""
    end = ko + WINDOW
    idx = []
    for i, t in enumerate(hourly.get("time") or []):
        h = datetime.fromisoformat(t).replace(tzinfo=timezone.utc)
        if h < end and h + timedelta(hours=1) > ko:
            idx.append(i)
    if not idx:
        return None
    col = lambda k: [hourly[k][i] for i in idx if hourly.get(k) and hourly[k][i] is not None]
    gust = col("wind_gusts_10m")
    rain, snow, wind, temp, pop = col("rain"), col("snowfall"), col("wind_speed_10m"), col("temperature_2m"), col("precipitation_probability")
    if not rain or not temp:
        return None
    return {"rain_mm": round(sum(rain), 2), "snow_cm": round(sum(snow), 2) if snow else 0.0,
            "wind_mph": round(sum(wind) / len(wind), 1) if wind else None,
            "gust_mph": round(max(gust), 1) if gust else None, "temp_f": round(sum(temp) / len(temp), 1),
            "pop_max": max(pop) if pop else None, "n_hours": len(idx)}


def game_tags(todo, games, now=None, fetch=fetch_open_meteo):
    """One tag dict per target-week game, keyed by team (both teams of a game share it). Never raises per game:
    a failure is written into that game's tags and its terms stay 0."""
    now = now or datetime.now(timezone.utc)
    S = load_stadiums()
    home_open = home_open_map(games, S)
    by_team = {}
    for r in todo.itertuples():
        tag = {"home": r.home_team, "away": r.away_team, "rain_light": 0.0, "rain_heavy": 0.0, "dome": 0.0}
        try:
            ko = kickoff_utc(r.gameday, r.gametime)
            tag["kickoff_utc"] = ko.isoformat(timespec="minutes")
            tag["lead_hours"] = round((ko - now).total_seconds() / 3600, 1)
            sid = S["by_name"].get(r.stadium, r.stadium_id)
            if sid not in S["ids"]:
                raise ValueError(f"stadium {r.stadium_id} / {r.stadium} not in stadiums.json")
            lat, lon, kind = S["ids"][sid]
            nfl_roof = r.roof if isinstance(r.roof, str) else None
            tag["roof"], tag["roof_nflverse"] = kind, nfl_roof
            if kind == "dome" or (kind == "retractable" and nfl_roof in ("dome", "closed")):
                tag["indoor"], tag["dome"] = 1, 1.0
            elif kind == "retractable" and nfl_roof is None:
                tag["indoor"], tag["status"] = None, "roof_unknown"   # open or closed not known yet: no terms
            else:
                tag["indoor"] = 0
                d = fetch(lat, lon, ko.strftime("%Y-%m-%d"), (ko + WINDOW).strftime("%Y-%m-%d"))
                w = window_weather(d.get("hourly") or {}, ko)
                if w is None:
                    tag["status"] = "no_forecast_rows"
                else:
                    tag.update(w)
                    tag["rain_light"] = float(0 < w["rain_mm"] < RAIN_HEAVY_MM)
                    tag["rain_heavy"] = float(w["rain_mm"] >= RAIN_HEAVY_MM)
            tag.setdefault("status", "ok")
        except Exception as e:   # fail soft per game
            tag["status"] = f"failed: {type(e).__name__}: {str(e)[:120]}"
            tag["rain_light"] = tag["rain_heavy"] = 0.0
        for team, home in ((r.home_team, True), (r.away_team, False)):
            t = dict(tag)
            t["road_in_dome"] = float(bool(tag.get("dome")) and not home and home_open.get(team, False))
            by_team[team] = t
    return by_team


def wr_multiplier(tag):
    return 1.0 + B_WR["rain_light"] * tag.get("rain_light", 0.0) + B_WR["rain_heavy"] * tag.get("rain_heavy", 0.0)


def merge_log(old, new, now=None):
    """Per-game upsert of a week's shadow log, so a later run never erases an earlier run's pre-kickoff snapshot.
    A game in `new` replaces its old entry only if it hasn't kicked off yet; a game (and its WRs) not in `new` is kept.
    WR rows go with their game, by team. `old` may be None or unreadable (then `new` is written as is)."""
    now = now or datetime.now(timezone.utc)
    if not isinstance(old, dict) or not isinstance(old.get("games"), dict) or old.get("week") != new.get("week"):
        return new
    games = dict(old["games"])
    team_game = {}
    for key, g in old["games"].items():
        for t in (g.get("home"), g.get("away")):
            team_game[t] = key
    taken = set()
    for key, g in new["games"].items():
        ko = g.get("kickoff_utc")
        started = ko is not None and datetime.fromisoformat(ko) <= now
        if key in games and started:
            continue   # kicked off: keep the snapshot taken before kickoff
        if key in games and str(g.get("status", "")).startswith("failed") and games[key].get("status") == "ok":
            continue   # a failed fetch never replaces a good snapshot
        g = dict(g, pulled_at=new.get("built"))
        games[key] = g
        taken.update({g.get("home"), g.get("away")})
    rows = [r for r in old.get("wr", []) if r[2] not in taken] + [r for r in new.get("wr", []) if r[2] in taken]
    runs = (old.get("runs") or [{"built": old.get("built"), "games": len(old["games"])}])
    runs = (runs + [{"built": new.get("built"), "games": len(new["games"]), "updated": len(taken) // 2}])[-12:]
    return dict(new, games=games, wr=rows, runs=runs)
