#!/usr/bin/env python3
"""Shadow-only logger of FantasyPros' weekly consensus rankings (ECR) for QB, RB, WR, TE, K and D/ST, from DynastyProcess's daily scrape
(fp_latest_weekly.csv; the PPR pages for RB / WR / TE). Owner, Dec 18: to know how all our rankings and projections
compare, not for showing on the page.

Writes only data/ecrlog/<season>-w<week>.json. Season and week: the nflverse schedule game each row's kickoff falls on
(the most common week), else data/proj.json (read only; on a branch it can lag main's live copy). One snapshot per
team: a team's row is replaced only while its game hasn't kicked off, so the file keeps the last ranking before lock.
Our own K / D/ST numbers are already frozen each run in data/projlog/*-kdst.json; a later grading joins the two.
Fails soft: any failure is printed, the file is left as it was, and the script exits 0.
"""
from __future__ import annotations

import csv
import io
import json
import os
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

URL = "https://raw.githubusercontent.com/dynastyprocess/data/master/files/fp_latest_weekly.csv"
GAMES_URL = "https://github.com/nflverse/nflverse-data/releases/download/schedules/games.csv"
POS = {"QB", "RB", "WR", "TE", "K", "DST"}
TEAM = {"JAC": "JAX", "LAR": "LA", "WSH": "WAS", "LVR": "LV"}   # FantasyPros codes -> nflverse codes
REPO = Path(__file__).resolve().parents[2]
COLS = ["pos", "team", "name", "fp_id", "rank", "ecr", "sd", "best", "worst", "proj_pts", "opp", "kickoff_utc", "scrape_date"]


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


def merge(old: dict | None, rows: list[dict], season, week, now: datetime) -> dict:
    """Per-team upsert: a team-position row is replaced only before its kickoff; teams not in this pull stay."""
    doc = old if isinstance(old, dict) and old.get("season") == season and old.get("week") == week else \
        {"season": season, "week": week, "shadow_only": True, "source": "FantasyPros ECR via DynastyProcess fp_latest_weekly",
         "cols": COLS, "rows": {}, "runs": []}
    kept = updated = 0
    for r in rows:
        key = key_of(r)
        ko = r.get("kickoff_utc")
        started = ko is not None and datetime.fromisoformat(ko) <= now
        if key in doc["rows"] and started:
            kept += 1
            continue
        doc["rows"][key] = [r[c] for c in COLS] + [now.isoformat(timespec="minutes")]
        updated += 1
    doc["cols_logged"] = COLS + ["logged_utc"]
    doc["runs"] = (doc.get("runs", []) + [{"at": now.isoformat(timespec="minutes"), "updated": updated, "kept": kept,
                                          "scrape_date": rows[0]["scrape_date"] if rows else None}])[-12:]
    return doc


def main(argv=None) -> int:
    try:
        with urllib.request.urlopen(urllib.request.Request(URL, headers={"User-Agent": "dynasty-trade-calc-ecrlog"}), timeout=60) as r:
            rows = parse(r.read().decode("utf-8"))
        if not rows:
            print("ecrlog: no K / D/ST rows in the file; nothing written"); return 0
        sw, src = None, "schedule"
        try:
            with urllib.request.urlopen(GAMES_URL, timeout=120) as r:
                sw = week_from_games(rows, r.read().decode("utf-8"))
        except Exception as e:  # noqa: BLE001
            print(f"ecrlog: schedule not available ({type(e).__name__}); using data/proj.json's week")
        if sw is None:
            proj = json.loads((REPO / "data" / "proj.json").read_text()); sw, src = (proj.get("season"), proj.get("week")), "data/proj.json"
        season, week = sw
        if not season or not week:
            print("ecrlog: no season / week; nothing written"); return 0
        out = REPO / "data" / "ecrlog" / f"{season}-w{week}.json"
        try:
            old = json.loads(out.read_text()) if out.exists() else None
        except ValueError:
            old = None
        doc = merge(old, rows, season, week, datetime.now(timezone.utc))
        out.parent.mkdir(parents=True, exist_ok=True)
        tmp = out.with_name(out.name + ".tmp"); tmp.write_text(json.dumps(doc, separators=(",", ":"))); os.replace(tmp, out)
        r = doc["runs"][-1]
        print(f"{out.name} (week from {src}): {len(rows)} rows pulled (scrape {r['scrape_date']}), {r['updated']} updated, {r['kept']} kept (already kicked off)")
    except Exception as e:  # noqa: BLE001  fail soft
        print(f"ecrlog: skipped ({type(e).__name__}: {str(e)[:200]})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
