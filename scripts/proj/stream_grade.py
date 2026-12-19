#!/usr/bin/env python3
"""Streamer scorecard -> data/stream-scorecard.json (Weekly Report -> Streamers, "Last week" and the season record).

Grades the frozen lists in data/streamlog/<season>-w<WW>.json (scripts/proj/build_streamers.py, every projections
run) against the week's box scores, the same way scorecard.py grades the projections:
  - each team's players come from that week's LAST frozen run before the team's own kickoff (games.csv, ET);
    teams with no run before kickoff are skipped
  - a week is graded once every game has a final score and box-score rows for both teams; every run re-grades
    every week from scratch (stat corrections)
  - a listed player with no stat line that week scored 0 and missed (he was healthy when listed)
Grades per listed player:
  usable = a start that helped: finished QB1-12, RB1-24, WR1-36 or TE1-12 among every player at the position that
           week (PPR; QBs on 4-pt passing TDs, the same number the list ranks on)
  beat   = scored at least the projection that put him on the list (the blend, PPR)
Summaries for the week and the season so far: all, by owned tier, by position, by reason key, each with "said" = the
average usable chance the tab showed (lists from Dec 10 2026 on) to set against the usable count. "If he sits" plays are
graded apart and split by whether the starter sat (no stat line) or played.
Usage: python scripts/proj/stream_grade.py RAW_DIR DATA_DIR   (RAW_DIR has games.csv, stats_<season>.csv, db_playerids.csv)
"""
from __future__ import annotations

import glob
import json
import os
import sys
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_streamers import KEY_POS, odds_of  # noqa: E402  (the reason rule and the odds the page shows now)

RAW, DATA = sys.argv[1], sys.argv[2]
ET = ZoneInfo("America/New_York")
LINE = {"QB": 12, "RB": 24, "WR": 36, "TE": 12}   # NUMBERS.md N15: no reason on record (R10)


def kickoffs(games, season, week):
    g = games[(games.season == season) & (games.week == week) & (games.game_type == "REG")]
    ko = {}
    done = len(g) > 0 and g.home_score.notna().all()
    for r in g.itertuples():
        try:
            t = datetime.strptime(f"{r.gameday} {r.gametime}", "%Y-%m-%d %H:%M").replace(tzinfo=ET).astimezone(timezone.utc)
        except (TypeError, ValueError):
            continue
        ko[r.home_team] = ko[r.away_team] = t
    return ko, done, set(g.home_team) | set(g.away_team)


def summ(rows):
    n = len(rows)
    od = [r["odds"] for r in rows if r.get("odds") is not None]
    return {"n": n, "usable": sum(1 for r in rows if r["usable"]), "beat": sum(1 for r in rows if r["beat"]),
            "proj": round(sum(r["proj"] for r in rows) / n, 2) if n else None,
            "act": round(sum(r["act"] for r in rows) / n, 2) if n else None,
            # the usable chance the tab showed (its 2022-25 rate for the slot), averaged: said vs happened
            "said": round(sum(od) / len(od), 1) if od else None, "said_n": len(od)}


def groups(rows):
    out = {"all": summ(rows), "tier": {}, "pos": {}, "key": {}}
    for t in sorted({r["tier"] for r in rows}):
        out["tier"][t] = summ([r for r in rows if r["tier"] == t])
    for p in LINE:
        g = [r for r in rows if r["pos"] == p]
        if g:
            out["pos"][p] = summ(g)
    for k in sorted({k for r in rows for k in r["keys"]}):
        out["key"][k] = summ([r for r in rows if k in r["keys"]])
    out["key"]["none"] = summ([r for r in rows if not r["keys"]])
    return out


def main():
    games = pd.read_csv(os.path.join(RAW, "games.csv"), low_memory=False)
    ids = pd.read_csv(os.path.join(RAW, "db_playerids.csv"), low_memory=False)[["gsis_id", "sleeper_id"]].dropna()
    ids["sleeper_id"] = pd.to_numeric(ids.sleeper_id, errors="coerce")
    ids = ids[ids.sleeper_id.notna()]
    g2s = dict(zip(ids.gsis_id.astype(str), ids.sleeper_id.astype(int).astype(str)))
    names = (json.load(open(os.path.join(DATA, "sleeper-names.json"))) if os.path.exists(os.path.join(DATA, "sleeper-names.json")) else {}).get("p", {})
    weeks, season_rows, season_cont = {}, {}, {}
    for f in sorted(glob.glob(os.path.join(DATA, "streamlog", "*.json"))):
        log = json.load(open(f))
        season, week = int(log["season"]), int(log["week"])
        key = f"{season}-{week}"
        ko, done, teams = kickoffs(games, season, week)
        sf = os.path.join(RAW, f"stats_{season}.csv")
        if not done or not os.path.exists(sf):
            weeks[key] = {"season": season, "week": week, "status": "waiting for final scores"}
            continue
        st = pd.read_csv(sf, low_memory=False)
        st = st[(st.week == week) & (st.season_type == "REG")] if "season_type" in st.columns else st[st.week == week]
        tcol = "team" if "team" in st.columns else "recent_team"
        if not teams <= set(st[tcol].astype(str)):
            weeks[key] = {"season": season, "week": week, "status": "box scores incomplete"}
            continue
        st = st.assign(ppr=pd.to_numeric(st.fantasy_points_ppr, errors="coerce").fillna(0))
        act, fin = {}, {}
        for pos in LINE:
            g = st[st.position == pos].sort_values("ppr", ascending=False)
            for i, (pid, pts) in enumerate(zip(g.player_id, g.ppr)):
                s = g2s.get(str(pid))
                if s:
                    act[s], fin[s] = float(pts), i + 1
        played = set(act)
        snaps = sorted(log["snaps"], key=lambda s: s["run"])
        runs = [datetime.strptime(s["run"], "%Y-%m-%dT%H:%MZ").replace(tzinfo=timezone.utc) for s in snaps]
        F, CF = log["fields"], log["cfields"]
        rows, cont, no_run = [], [], []
        for tm in sorted(teams):
            s = next((s for s, t in reversed(list(zip(snaps, runs))) if tm in ko and t < ko[tm]), None)
            if s is None:   # kicked off before the week's first run (or no kickoff time)
                no_run.append(tm)
                continue
            for r in s["rows"]:
                x = dict(zip(F, r))
                if x["tm"] != tm:
                    continue
                # (Fable, patch 103) lists frozen before the reason rule changed (Week 14, 2026) carry keys at positions the
                # page no longer shows them; grade every week on the current rule so the by-reason line isn't a mix
                x["keys"] = [k for k in (x.get("keys") or []) if x["pos"] in KEY_POS.get(k, {x["pos"]})]
                # (Fable P103-05) lists frozen before the odds column (Week 14's first two runs) get it from their rank, so
                # "said" covers the same players as "X of Y usable"; their status wasn't frozen, so no Questionable x 0.75
                if x.get("odds") is None:
                    x["odds"] = odds_of(x["pos"], x["rk"], "")
                a = act.get(x["sid"], 0.0)
                rows.append({**x, "run": s["run"], "act": round(a, 1), "fin": fin.get(x["sid"]), "played": x["sid"] in played,
                             "usable": x["sid"] in fin and fin[x["sid"]] <= LINE[x["pos"]], "beat": a >= x["proj"]})
            for r in s.get("cont", []):
                x = dict(zip(CF, r))
                if x["tm"] != tm:
                    continue
                a = act.get(x["sid"], 0.0)
                cont.append({**x, "run": s["run"], "act": round(a, 1), "fin": fin.get(x["sid"]), "played": x["sid"] in played,
                             "usable": x["sid"] in fin and fin[x["sid"]] <= LINE[x["pos"]], "beat": a >= x["proj"],
                             "sat": x["starter_sid"] not in played, "keys": [], "tier": x["tier"]})
        nm = lambda sid: (names.get(sid) or [sid])[0]
        wk = {"season": season, "week": week, "status": "graded", "summary": groups(rows),
              "cont": {"all": summ(cont), "sat": summ([c for c in cont if c["sat"]]), "played": summ([c for c in cont if not c["sat"]])},
              "teams_skipped": no_run,   # no list frozen before their kickoff
              "pcols": ["sid", "n", "pos", "tm", "tier", "rk", "proj", "act", "fin", "usable", "beat", "keys"],
              "players": [[r["sid"], nm(r["sid"]), r["pos"], r["tm"], r["tier"], r["rk"], r["proj"], r["act"], r["fin"], r["usable"], r["beat"], r["keys"]]
                          for r in sorted(rows, key=lambda r: -r["act"])],
              "ccols": ["sid", "n", "pos", "tm", "proj", "act", "fin", "usable", "starter_sid", "starter", "sat"],
              "cplayers": [[c["sid"], nm(c["sid"]), c["pos"], c["tm"], c["proj"], c["act"], c["fin"], c["usable"], c["starter_sid"], nm(c["starter_sid"]), c["sat"]]
                           for c in sorted(cont, key=lambda c: -c["act"])]}
        weeks[key] = wk
        season_rows.setdefault(season, []).extend(rows)
        season_cont.setdefault(season, []).extend(cont)
    seasons = {str(s): {"weeks": sorted(int(k.split("-")[1]) for k, v in weeks.items() if v.get("status") == "graded" and v["season"] == s),
                        "summary": groups(season_rows[s]),
                        "cont": {"all": summ(season_cont.get(s, [])), "sat": summ([c for c in season_cont.get(s, []) if c["sat"]]),
                                 "played": summ([c for c in season_cont.get(s, []) if not c["sat"]])}}
               for s in season_rows}
    out = {"updated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "note": __doc__.split("\n\n")[1], "line": LINE,
           "seasons": seasons, "weeks": weeks}
    txt = json.dumps(out, separators=(",", ":"), allow_nan=False)   # whole or not at all (Gemini)
    p = os.path.join(DATA, "stream-scorecard.json")
    with open(p + ".tmp", "w") as f:
        f.write(txt)
    os.replace(p + ".tmp", p)
    print(f"stream_grade: {sum(1 for v in weeks.values() if v.get('status') == 'graded')} graded week(s), {len(weeks)} logged")


if __name__ == "__main__":
    main()
