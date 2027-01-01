#!/usr/bin/env python3
"""Reads FantasyPros' weekly consensus rankings (ECR) for QB, RB, WR, TE, K and D/ST, from DynastyProcess's daily public copy
(fp_latest_weekly.csv; the PPR pages for RB / WR / TE), for the morning's projections (build_proj.py, NUMBERS N237).

It keeps nothing. Until Jan 1 2027 this file could also save each week's ranks (no job here ever ran it). The owner, that day: no expert's rank in a public repo. No rank may be
written to a file here, nor a number worked out from a rank alone; tests/proj/test_fetch_fp_ecr.py looks through the repo's data.
"""
from __future__ import annotations

import csv
import io
from datetime import datetime, timezone

URL = "https://raw.githubusercontent.com/dynastyprocess/data/master/files/fp_latest_weekly.csv"
POS = {"QB", "RB", "WR", "TE", "K", "DST"}
TEAM = {"JAC": "JAX", "LAR": "LA", "WSH": "WAS", "LVR": "LV"}   # FantasyPros codes -> nflverse codes


def parse(text: str) -> list[dict]:
    out = []
    for r in csv.DictReader(io.StringIO(text)):
        if r.get("pos") not in POS:
            continue
        try:
            ko = datetime.fromtimestamp(float(r["player_game_kickoff_ts"]), timezone.utc).isoformat(timespec="minutes")
        except (KeyError, TypeError, ValueError):
            ko = None
        num = lambda k: float(r[k]) if r.get(k) not in (None, "", "NA") else None
        out.append({"pos": r["pos"], "team": TEAM.get(r.get("team") or "", r.get("team") or ""), "name": r.get("player_name"),
                    "fp_id": r.get("fantasypros_id"),
                    "rank": int(num("rank")) if num("rank") is not None else None, "ecr": num("ecr"), "sd": num("sd"),
                    "best": num("best"), "worst": num("worst"), "proj_pts": num("r2p_pts"), "opp": r.get("player_opponent"),
                    "kickoff_utc": ko, "scrape_date": r.get("scrape_date")})
    # K / D/ST are one per team: a team can list two kickers (a new signing), so keep its best-ranked one, the kicker the
    # page and the backtest use. Players are keyed by their FantasyPros id.
    best = {}
    for r in sorted(out, key=lambda r: r["rank"] if r["rank"] is not None else 10**6):
        best.setdefault(key_of(r), r)
    return list(best.values())


def key_of(r: dict) -> str:
    return f"{r['pos']}|{r['team']}" if r["pos"] in ("K", "DST") else f"{r['pos']}|{r.get('fp_id') or r.get('name')}"


def week_from_games(rows: list[dict], games_csv: str):
    """(season, week) of the schedule games these rows' teams play on their kickoff dates (US Eastern), the most common."""
    from collections import Counter
    from zoneinfo import ZoneInfo
    et = ZoneInfo("America/New_York")
    by = {}
    for g in csv.DictReader(io.StringIO(games_csv)):
        if g.get("game_type") != "REG":
            continue
        for t in (g.get("home_team"), g.get("away_team")):
            by[(TEAM.get(t, t), g.get("gameday"))] = (int(g["season"]), int(g["week"]))
    c = Counter()
    for r in rows:
        if r.get("kickoff_utc"):
            d = datetime.fromisoformat(r["kickoff_utc"]).astimezone(et).strftime("%Y-%m-%d")
            if (r["team"], d) in by:
                c[by[(r["team"], d)]] += 1
    return c.most_common(1)[0][0] if c else None
