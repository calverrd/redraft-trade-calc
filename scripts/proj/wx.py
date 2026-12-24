"""Weather in the shown projection (Dec 23 2026; owner: "If it effects our projections, i want it implemented immediately").

In a game outdoors, each kind of weather in the forecast moves Proj by a share of what it has done to that position since 2000.
  change  data/weather-effect.json, the count behind the Weather tab (scripts/backtests/weather_report)
  share   how much of the change the shown number still misses x how much of a forecast's change comes true (SHARE, NUMBERS N205)
Tested on seasons it hadn't seen, with the game-day forecasts of 2022-2026 (scripts/backtests/weather_proj): QB / RB / WR / TE squared error -0.062 [-0.119, -0.006] on the fixed blend, better in 5 of 5 seasons,
and -0.036 [-0.089, +0.022], 4 of 5, on the number the page shows (with the learned correction); kickers -0.080 [-0.136, -0.024], 4 of 5.
D/ST didn't pass and gets nothing: its projection reads the opponent's implied total, and the weather is in there.

build_proj.py calls adjust() and writes the answer into data/proj.json as "wx": {built, games: {"HOU@PHI": {...}}, adj: {team: {QB, RB, WR, TE, K: percent}}}.
The page multiplies Proj by it (index.html projWx), so every scoring format moves by the same percent; ranges, the log, Streamers and the kicker log take it from here too.
Forecasts are Open-Meteo's (free, no key), one request for all the open-air stadiums with a game in the next 36 hours. A roof that can open counts as closed, as on the tab.
The same rule decides a game's kinds of weather here (classes) and on the tab (index.html wxRead); tests/site/fixtures/wx_classes.json holds both to it.
"""
from __future__ import annotations

import json
import math
import os
import time
import urllib.request
from datetime import datetime, timedelta, timezone

import weather   # load_stadiums, kickoff_utc

HERE = os.path.dirname(os.path.abspath(__file__))
EFFECT = os.path.join(HERE, "..", "..", "data", "weather-effect.json")
API = "https://api.open-meteo.com/v1/forecast"
HOURLY = {"temperature_2m": "temp", "wind_speed_10m": "wind", "precipitation_probability": "pop", "precipitation": "mm", "snowfall": "snow"}
POS = ("QB", "RB", "WR", "TE", "K")
FAM = {"falls": ("little", "rain", "heavy", "snow", "deep"), "wind": ("w10", "w20"), "temp": ("cold", "bitter", "hot")}
# left x held, by family: (within NEAR_H hours of kickoff, up to FAR_H). left = the share of the change the shown number misses, fit on 2018-2026 (kickers 2004-2026); held = the share of a forecast's
# change that comes true, fit on 2022-2026 game-day forecasts and 2024-2026 ones a day ahead. weather_proj/out/skill.txt and kdst.txt, last lines. NUMBERS N205
SHARE = {"skill": {"falls": (0.839 * 0.807, 0.839 * 0.678), "wind": (1.000 * 0.927, 1.000 * 0.728), "temp": (0.555 * 0.967, 0.555 * 0.958)},
         "K": {"falls": (0.381 * 0.918, 0.381 * 0.797), "wind": (1.000 * 0.903, 1.000 * 0.720), "temp": (0.624 * 0.918, 0.624 * 0.851)}}
NEAR_H, FAR_H = 12, 36   # hours before kickoff: the game-day share, then the day-ahead one, then no weather. Set in the test's plan before it was run. NUMBERS N206
HOURS = 4                # hourly readings from the hour of kickoff (N204)
KEEP_H = 24              # no answer from the service: the last run's numbers stand in when they're younger than this. NUMBERS N206


def classes(rows):
    """The kinds of weather in a game, from its four hours ({temp °F, wind mph, pop %, mm, snow cm}): the Weather tab's rule (index.html wxRead, NUMBERS N203), number for number."""
    v = lambda k: [r[k] for r in rows if r.get(k) is not None]
    temp, wind = sum(v("temp")) / len(v("temp")), sum(v("wind")) / len(v("wind")); mm, snow = sum(v("mm")), sum(v("snow")); pop = max(v("pop"), default=-1)
    wet, damp = mm >= 1 or pop >= 50, mm >= 0.2 or pop >= 30
    white = (wet or damp) if temp <= 34 else snow / 0.7 > mm / 2
    inch = (snow if snow > 0 else mm) / 2.54 if white else 0
    if white:
        falls = "deep" if inch >= 0.5 else "snow" if wet or snow >= 0.1 else ""
    else:
        falls = "heavy" if mm >= 6 else "rain" if wet else "little" if damp else ""
    parts = [falls, "w20" if wind >= 20 else "w10" if wind >= 10 else "", "bitter" if temp <= 20 else "cold" if temp <= 32 else "hot" if temp > 85 else ""]
    return [p for p in parts if p], {"temp": round(temp), "wind": round(wind), "pop": None if pop < 0 else round(pop), "mm": round(mm, 1), "snow": round(snow, 1)}


def game_hours(hourly, ko):
    """Four hours from the hour of kickoff. Temperature and wind are the reading at the hour; what falls and its chance cover the hour before their stamp, so each hour takes them from the next one."""
    at = {t: i for i, t in enumerate(hourly.get("time") or [])}; k0 = ko.replace(minute=0, second=0, microsecond=0); f = lambda t: t.strftime("%Y-%m-%dT%H:%M")

    def num(api, i):
        x = (hourly.get(api) or [None])[i] if i is not None and i < len(hourly.get(api) or []) else None
        return float(x) if isinstance(x, (int, float)) and math.isfinite(x) else None

    rows = []
    for n in range(HOURS):
        a, b = at.get(f(k0 + timedelta(hours=n))), at.get(f(k0 + timedelta(hours=n + 1)))
        rows.append({k: num(api, a if k in ("temp", "wind") else b) for api, k in HOURLY.items()})
    return rows if all(r["temp"] is not None and r["wind"] is not None for r in rows) else None


def fetch(places, first, last, opener=urllib.request.urlopen, sleep=time.sleep):
    """The service's hourly blocks for these (lat, lon), in the order asked. Three tries."""
    j = lambda i: ",".join(str(p[i]) for p in places)
    url = (f"{API}?latitude={j(0)}&longitude={j(1)}&hourly={','.join(HOURLY)}&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=GMT"
           f"&start_date={first:%Y-%m-%d}&end_date={last:%Y-%m-%d}")
    for k in range(3):
        try:
            with opener(urllib.request.Request(url, headers={"Accept": "application/json", "User-Agent": "dynasty-trade-calc-proj"}), timeout=30) as r:
                a = json.loads(r.read().decode("utf-8"))
            a = a if isinstance(a, list) else [a]   # one place comes back by itself
            if len(a) != len(places) or not all(isinstance(x.get("hourly"), dict) and x["hourly"].get("time") for x in a):
                raise ValueError(f"{len(a)} answers for {len(places)} places, or one without hours")
            return [x["hourly"] for x in a]
        except Exception:  # noqa: BLE001
            if k == 2:
                raise
            sleep(3 * (k + 1))


def percent(parts, lead, effect):
    """{position: percent} for one game: the sum of its kinds of weather, each a share of its change."""
    i = 0 if lead <= NEAR_H else 1; out = {}
    for p in POS:
        c, s = effect["cols"].index(p), SHARE["K" if p == "K" else "skill"]
        out[p] = round(sum(effect["parts"][t]["v"][c][0] * s[f][i] for f, L in FAM.items() for t in L if t in parts and t in effect["parts"]), 1) + 0.0
    return out


def adjust(todo, now=None, ask=fetch, effect=None):
    """todo: the week's games still to play (nflverse schedule rows). Returns {built, games, adj}; games has every game inside 36 hours, indoors too, so the page can say what is in and what isn't yet."""
    now = now or datetime.now(timezone.utc); S = weather.load_stadiums()
    if effect is None:
        with open(EFFECT, encoding="utf-8") as f:
            effect = json.load(f)
    G, need = {}, {}
    for r in todo.itertuples(index=False):
        sid = S["by_name"].get(r.stadium if isinstance(getattr(r, "stadium", None), str) else "", getattr(r, "stadium_id", None)); lat, lon, roof = S["ids"].get(sid, [None, None, None])
        try:
            ko = weather.kickoff_utc(r.gameday, r.gametime)
        except (TypeError, ValueError):
            continue   # no time posted
        lead = (ko - now).total_seconds() / 3600
        if not 0 < lead <= FAR_H:
            continue
        G[f"{r.away_team}@{r.home_team}"] = g = {"teams": [r.away_team, r.home_team], "ko": ko, "lead": round(lead, 1), "roof": roof}
        if roof == "open":
            need.setdefault((lat, lon), []).append(g)
    if need:
        kos = [g["ko"] for L in need.values() for g in L]; blocks = ask(list(need), min(kos).date(), (max(kos) + timedelta(hours=HOURS + 1)).date())
        for L, h in zip(need.values(), blocks):
            for g in L:
                rows = game_hours(h, g["ko"])
                if rows:
                    g["parts"], g["fc"] = classes(rows)
    out = {"built": now.strftime("%Y-%m-%dT%H:%MZ"), "games": {}, "adj": {}}
    for k, g in G.items():
        d = {"lead": g["lead"], "roof": g["roof"]}
        if "parts" in g:
            d.update(parts=g["parts"], **g["fc"]); p = percent(g["parts"], g["lead"], effect)
            if any(p.values()):
                out["adj"].update({t: p for t in g["teams"]})
        elif g["roof"] == "open":
            d["none"] = 1   # its hours were empty
        out["games"][k] = d
    return out


def under_way(todo, now):
    """"AWAY@HOME" of the games that have kicked off and are still in todo: the final score isn't posted until hours later, so the Sunday afternoon run still has the noon games."""
    out = set()
    for r in todo.itertuples(index=False):
        try:
            if weather.kickoff_utc(r.gameday, r.gametime) <= now:
                out.add(f"{r.away_team}@{r.home_team}")
        except (TypeError, ValueError):
            pass   # no time posted
    return out


def only(old, keys):
    """The part of an earlier run's block for these games. "at" on a game: when its own forecast was made, if that isn't the block's "built"."""
    teams = {t for k in keys for t in k.split("@")}
    return {"games": {k: {"at": old["built"], **g} for k, g in (old.get("games") or {}).items() if k in keys}, "adj": {t: a for t, a in (old.get("adj") or {}).items() if t in teams}}


def for_build(todo, prev, season, week, now=None, ask=fetch):
    """adjust(), or on trouble the last run's numbers for the same week if they're under a day old, or None. A game under way keeps what the last run gave it, whatever happens now, so the
    weather in a number doesn't change after kickoff (a game whose score is in: build_proj.py carry_over). Never raises: a projection run goes on without the weather."""
    now = now or datetime.now(timezone.utc); w = None; old = (prev or {}).get("wx") if (prev or {}).get("season") == season and (prev or {}).get("week") == week else None
    try:
        w = adjust(todo, now, ask); n = sum("parts" in g for g in w["games"].values())
        print(f"  weather in Proj: {len(w['games'])} games inside {FAR_H} hours, {n} outdoors with a forecast, {len(w['adj']) // 2} with weather that moves it: "
              + ", ".join(f"{k} {'+'.join(g['parts'])} (WR {w['adj'][k.split('@')[1]]['WR']:+.1f}%)" for k, g in w["games"].items() if k.split("@")[1] in w["adj"]))
    except Exception as e:  # noqa: BLE001
        print(f"::warning::weather in Proj: no forecast this run ({type(e).__name__}: {str(e)[:160]})")
    try:
        if not old or old.get("adj") is None:
            return w
        todo_keys = {f"{r.away_team}@{r.home_team}" for r in todo.itertuples(index=False)}; on = only(old, under_way(todo, now))
        if w is None and now - datetime.strptime(old["built"], "%Y-%m-%dT%H:%MZ").replace(tzinfo=timezone.utc) < timedelta(hours=KEEP_H):
            print("  weather in Proj: the last run's forecast stands in")
            return {"built": old["built"], **only(old, todo_keys), "kept": 1}
        if on["games"]:
            print(f"  weather in Proj: under way, as the last run had them: {', '.join(sorted(on['games']))}")
            w = w or {"built": old["built"], "games": {}, "adj": {}}
            w["games"].update(on["games"]); w["adj"].update(on["adj"])
    except (KeyError, TypeError, ValueError, AttributeError):
        pass
    return w


def of(w, team, pos):
    """1 + the percent for a team's position this week (1 with no weather)."""
    return 1 + float(((w or {}).get("adj") or {}).get(team, {}).get(pos, 0) or 0) / 100
