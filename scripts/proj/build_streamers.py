#!/usr/bin/env python3
"""Streamers: players to start in a pinch this week -> data/streamers.json, plus a frozen copy of every run's list in
data/streamlog/<season>-w<WW>.json (graded later by scripts/proj/stream_grade.py). Weekly Report -> Streamers tab.

Built on the newest projection snapshot (data/projlog/<season>-w<week>.json, written by build_proj.py the same run),
so the list, its projections and the grade all come from the same frozen numbers.

Who is listed (the pick rule; backtested Dec 10 2026, see ODDS and scripts/backtests/streamers/):
  - this week's projection = the blend the site shows, in PPR (Sleeper + w x (ours - Sleeper), w per position from
    the snapshot; QBs ranked on 4-pt passing TDs, the 6-pt number is kept for display)
  - healthy (Sleeper status not Out / Doubtful / IR / PUP / Suspended / NA / COV / NFI), team still to play
  - his rank at the position on the WHOLE week's slate (Fable R21-01): a team that has kicked off keeps its players'
    numbers from the last snapshot before its kickoff, so Thursday's game doesn't move everyone else up; then only
    teams still to play are listed. Band QB 13-28, RB 25-45, WR 30-55, TE 10-20 (BAND below)
  - tiers by Sleeper's owned % for the week (api.sleeper.app/players/nfl/research): 80+, 50-80, 20-50, under 20
  - odds: how often a player at that slot of the band was a usable start in 2022-2025 (ODDS; walk-forward, our
    projection alone, Questionable players who sat counted as misses); Questionable players x 0.75 (25% vs 33%)
"If he sits" plays (CONT): a depth-chart starter (QB / RB / TE / each WR spot, order 1) listed Questionable,
  Doubtful or Out at the run, and the healthy player behind him at the same spot (WRs: the next receiver by team-wide
  order when his own spot has none, Fable R21-04), if the backup projects CONT_FLOOR+ or averaged 1.5x it in xFP in
  2+ games the starter missed. Shown with what the backup did this season in games the starter missed and in games
  they both played. Kept apart from the main list (and out of it) and graded apart. Doubtful / Out first.
Reasons (keys, frozen with each run so they can be graded), shown only at the positions in KEY_POS. Tested Dec 10 on
the real blend (Fable's sbt_blend.py with Sleeper's archived weekly numbers, data/archive/; a best case, since that
number already knew Sunday's inactives): at the positions shown, matchup (QB / WR) and team total (QB / WR / TE) add
about 4 points of usable rate beyond the blend projection, clear of zero and ahead in every season; usage up, legs and
i10 lean positive, unproven. Usage (last-3 xFP at the USE_LINE) added nothing beyond the blend (+0.1, range -2.2 to
+2.3): Sleeper's number already carries it, so it is no longer a reason (the card's facts line still shows his xFP).
Counted on this rule: none 31% usable, one 37%, two or more 42%. The weekly grade (stream_grade.py) is the live test.
  riser    on this week's Weekly Report role-riser list (all positions; not in the backtest's blend run)
  usage_up last-3 xFP per game 3+ over his season's (5+ games) (QB, WR)
  matchup  the opponent has allowed a top-8 PPR points a game to his position this season, raw (QB, WR)
  total    his team's implied total is top 8 on the week's slate (betting line) (QB, WR, TE)
  legs     QB with 4+ rushing points a game this season
  i10      RB with 3+ carries inside the 10 over the last 3 weeks (Weekly Report)
D/ST: our Schedule Edge D/ST projection (data/projlog/*-kdst.json, standard scoring), owned under 80%.

Usage: python scripts/proj/build_streamers.py RAW_DIR DATA_DIR
  RAW_DIR: build_proj.py's download folder (games.csv for kickoff days and times; optional)
  STREAM_RESEARCH=<file>: read Sleeper's owned % from a file instead of the web (tests)
  STREAM_WEEK / STREAM_RUN: build an earlier week / snapshot (tests only: the depth chart and owned % are today's)
"""
from __future__ import annotations

import json
import os
import sys
import urllib.request
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP

RAW, DATA = (sys.argv[1:3] + [None, None])[:2]   # importable (stream_grade reads KEY_POS / odds_of); main() needs both
BAND = {"QB": (13, 28), "RB": (25, 45), "WR": (30, 55), "TE": (10, 20)}   # NUMBERS.md N8: backtested as a band, bounds not compared (R5)
USE_LINE = {"QB": 17.0, "RB": 12.0, "WR": 11.0, "TE": 8.0}   # NUMBERS.md N13: retired as a reason Dec 10; no source for the lines
CONT_FLOOR = {"QB": 10.0, "RB": 6.0, "WR": 7.0, "TE": 5.0}   # NUMBERS.md N10 (WR tested; QB / RB / TE, 1.5x, 2 games: R7); a backup is listed if he projects this much, or averaged 1.5x it in xFP in 2+ games without the starter
# WR 5 -> 7 (Fable R21-06: WR backups projected 5-7 were usable 15% of the time even with the starter out, 202 cases)
# usable-start rate by slot of the band, 2022-2025 (Fable's sbt.py, which counts Questionable players who sat as misses;
# the builder's bt_stream.py agrees within a point or two): (first rank, last rank, % usable)
ODDS = {"QB": [(13, 18, 38), (19, 23, 30), (24, 28, 21)], "RB": [(25, 31, 41), (32, 38, 28), (39, 45, 22)],
        "WR": [(30, 38, 46), (39, 47, 36), (48, 55, 29)], "TE": [(10, 13, 37), (14, 17, 32), (18, 20, 26)]}
Q_ODDS = 0.75   # listed players who were Questionable: 25% usable vs 33% (a third of them sat). Ours-alone test only: the
                # blend test can't check it (Sleeper's archived number already knew who sat). The odds table held on the
                # blend too (cards within 1-5 points of the blend's thirds), so it stays.
# usage: no position (Dec 10, the blend test: +0.1 beyond the blend; it is a fact about him, not a reason). Matchup for
# RBs / TEs leaned +2.3 on the blend with a range through zero: not enough to put it back.
KEY_POS = {"riser": {"QB", "RB", "WR", "TE"}, "usage": set(), "usage_up": {"QB", "WR"}, "matchup": {"QB", "WR"},
           "total": {"QB", "WR", "TE"}, "legs": {"QB"}, "i10": {"RB"}}
HURT = ("Out", "Doubtful", "IR", "PUP", "Sus", "NA", "COV", "NFI")
CONT_ST = ("Questionable", "Doubtful", "Out")
RESEARCH = "https://api.sleeper.app/players/nfl/research/regular/{s}/{w}"
COLS = ["sid", "n", "pos", "tm", "opp", "home", "day", "proj", "proj6", "rk", "st", "own", "start", "tier", "imp", "imp_rk",
        "mu", "mu_rk", "xfp3", "xfps", "ppg3", "snp3", "tsh3", "rsh3", "qrush", "g", "keys", "odds"]
CCOLS = ["sid", "n", "pos", "tm", "opp", "home", "day", "proj", "rk", "own", "tier", "starter", "starter_sid", "starter_st",
         "n_wo", "xfp_wo", "ppg_wo", "n_w", "xfp_w", "ppg_w"]
DCOLS = ["tm", "opp", "home", "day", "proj", "own"]


def load(p, default=None):
    try:
        with open(p) as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def r1(x):
    """One decimal, halves rounded up (Python's round() sends 20.25 to 20.2; the page would show 20.3: Fable R21-03)."""
    return None if x is None else float(Decimal(repr(float(x))).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))


def odds_of(pos, rk, st):
    for lo, hi, pct in ODDS.get(pos, []):
        if lo <= rk <= hi:
            # (Fable P103-04) halves up, like r1(): 38 x 0.75 = 28.5 -> 29, not Python's 28
            return int(Decimal(repr(pct * Q_ODDS)).quantize(Decimal("1"), rounding=ROUND_HALF_UP)) if str(st or "").startswith("Questionable") else pct
    return None


def tier_of(own):
    if own is None:
        return "na"
    # owned-% cut points 80 / 50 / 20: NUMBERS.md N9, no reason on record (R6)
    return "hi" if own >= 80 else "a" if own >= 50 else "b" if own >= 20 else "c"


def ppr(r, ci):
    g = lambda k: float(r[ci[k]] or 0) if k in ci else 0.0
    return (g("py") * 0.04 + g("ptd") * 4 - g("int") * 2 + g("p2") * 2 + g("ry") * 0.1 + g("rtd") * 6 + g("r2") * 2
            + g("rec") + g("cy") * 0.1 + g("ctd") * 6 + g("c2") * 2 - g("fl") * 2 + g("sttd") * 6)


def save(path, obj):
    """Write JSON whole or not at all (a failed run never leaves a half-written file for the commit step)."""
    txt = json.dumps(obj, separators=(",", ":"), allow_nan=False)
    with open(path + ".tmp", "w") as f:
        f.write(txt)
    os.replace(path + ".tmp", path)


def snap_file(season, week, suffix=""):
    """build_proj.py / kdst_log.py write zero-padded weeks (2026-w05.json); read an unpadded name too."""
    for name in (f"{season}-w{week:02d}{suffix}.json", f"{season}-w{week}{suffix}.json"):
        p = os.path.join(DATA, "projlog", name)
        if os.path.exists(p):
            return p
    return os.path.join(DATA, "projlog", f"{season}-w{week:02d}{suffix}.json")


SL_TEAM = {"LAR": "LA"}   # Sleeper team codes -> nflverse (depth-chart.json is Sleeper's; snapshots and lines are nflverse)
NV_TEAM = {"LA": "LAR"}   # nflverse -> Sleeper (D/ST ids and owned % keys are Sleeper's)


def research(season, week):
    f = os.environ.get("STREAM_RESEARCH")
    try:
        if f:
            return load(f, {}) or {}
        req = urllib.request.Request(RESEARCH.format(s=season, w=week), headers={"User-Agent": "dynasty-trade-calc"})
        with urllib.request.urlopen(req, timeout=30) as r:
            d = json.load(r)
        return d if isinstance(d, dict) else {}
    except Exception as e:   # the list still builds, without tiers
        print(f"streamers: no owned % ({e})")
        return {}


def kick_times(season, week):
    """team -> kickoff in UTC ('2026-12-11T01:15Z'), from games.csv's gameday + gametime (US Eastern). The page drops a
    team's players once its game has started (Fable R23-01: after Thursday's kickoff its players were still offered as
    pickups until Saturday's run)."""
    p = os.path.join(RAW, "games.csv")
    if not os.path.exists(p):
        return {}
    import pandas as pd
    from zoneinfo import ZoneInfo
    g = pd.read_csv(p, low_memory=False)
    g = g[(g.season == season) & (g.week == week)]
    out = {}
    for r in g.itertuples():
        try:
            t = datetime.strptime(f"{r.gameday} {r.gametime}", "%Y-%m-%d %H:%M").replace(tzinfo=ZoneInfo("America/New_York"))
        except (ValueError, TypeError):
            continue
        out[r.home_team] = out[r.away_team] = t.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%MZ")
    return out


def kick_days(season, week):
    """team -> 'Thu' / 'Fri' / 'Sat' / 'Sun' / 'Mon' from games.csv (optional)."""
    p = os.path.join(RAW, "games.csv")
    if not os.path.exists(p):
        return {}
    import pandas as pd
    g = pd.read_csv(p, low_memory=False)
    g = g[(g.season == season) & (g.week == week)]
    out = {}
    for r in g.itertuples():
        try:
            d = datetime.strptime(str(r.gameday), "%Y-%m-%d").strftime("%a")
        except ValueError:
            continue
        out[r.home_team] = out[r.away_team] = d
    return out


def kept_games(season, week):
    """(Dec 17, swarm Pass 2 Batch A) with no games.csv in RAW, the kickoffs and game days already in data/streamers.json
    for this same season and week, so a run without the schedule doesn't blank them (before: ko {} and every day null).
    Returns (ko, days); empty for another week or no file."""
    prev = load(os.path.join(DATA, "streamers.json"))
    if not prev or int(prev.get("season") or 0) != season or int(prev.get("week") or 0) != week:
        return {}, {}
    days = {}
    for cols, key in ((prev.get("cols") or [], "rows"), (prev.get("ccols") or [], "cont"), (prev.get("dcols") or [], "dst")):
        if "tm" in cols and "day" in cols:
            i, j = cols.index("tm"), cols.index("day")
            for r in prev.get(key) or []:
                if len(r) > max(i, j) and r[j]: days.setdefault(r[i], r[j])
    return dict(prev.get("ko") or {}), days


def main():
    if not RAW or not DATA:
        sys.exit(__doc__)
    pj = load(os.path.join(DATA, "proj.json"))
    if not pj:
        print("streamers: no data/proj.json"); return
    season, week = int(pj["season"]), int(os.environ.get("STREAM_WEEK") or pj["week"])   # STREAM_WEEK / STREAM_RUN: tests only
    log = load(snap_file(season, week))
    if not log or not log.get("snaps"):
        print(f"streamers: no projection snapshot for {season} week {week}"); return
    snaps = sorted(log["snaps"], key=lambda s: s["run"])
    snap = next((s for s in snaps if s["run"] == os.environ.get("STREAM_RUN")), snaps[-1])
    blend, run, teams = log["blend"], snap["run"], set(snap["teams"])

    # games: opponent, home, implied totals (posted lines only)
    lines = load(os.path.join(DATA, "lines.json"), {}) or {}
    lc = {c: i for i, c in enumerate(lines.get("cols", []))}
    opp, home, imp = {}, {}, {}
    for g in lines.get("g", []):
        if g[lc["w"]] != week:
            continue
        h, a, sp, tot = g[lc["home"]], g[lc["away"]], g[lc["spread"]], g[lc["total"]]
        opp[h], opp[a], home[h], home[a] = a, h, True, False
        if sp is not None and tot is not None:
            imp[h], imp[a] = (tot + sp) / 2, (tot - sp) / 2
    imp_rk = {t: i + 1 for i, (t, _) in enumerate(sorted(imp.items(), key=lambda kv: -kv[1]))}
    have_games = os.path.exists(os.path.join(RAW, "games.csv"))
    keep_ko, keep_days = ({}, {}) if have_games else kept_games(season, week)
    days = kick_days(season, week) if have_games else keep_days

    # season stats before this week: usage, PPR allowed by each defense to each position
    st = load(os.path.join(DATA, "stats", f"{season}.json"), {}) or {}
    ci = {c: i for i, c in enumerate(st.get("cols", []))}
    by_sid, by_gid = {}, {}
    team_car = {}
    allow = {}   # (pos, defense) -> {week: points}
    for gid, pl in (st.get("players") or {}).items():
        rows = [r for r in pl["rows"] if r[ci["w"]] < week]
        if not rows:
            continue
        pos = pl.get("pos")
        rec = {"n": pl["n"], "pos": pos, "rows": rows}
        by_gid[gid] = rec
        if pl.get("sl"):
            by_sid[str(pl["sl"])] = rec
        for r in rows:
            k = (r[ci["tm"]], r[ci["w"]])
            team_car[k] = team_car.get(k, 0) + float(r[ci["car"]] or 0)
            if pos in BAND:
                a = allow.setdefault((pos, r[ci["opp"]]), {})
                a[r[ci["w"]]] = a.get(r[ci["w"]], 0.0) + ppr(r, ci)
    mu, mu_rk = {}, {}
    for pos in BAND:
        per = {d: sum(v.values()) / len(v) for (p, d), v in allow.items() if p == pos and v}
        mu[pos] = per
        mu_rk[pos] = {d: i + 1 for i, (d, _) in enumerate(sorted(per.items(), key=lambda kv: -kv[1]))}

    def usage(rec):
        rows = sorted(rec["rows"], key=lambda r: r[ci["w"]])
        l3 = rows[-3:]
        mean = lambda xs: sum(xs) / len(xs) if xs else None
        xf = lambda rs: [float(r[ci["xfp"]]) for r in rs if r[ci["xfp"]] is not None]
        rsh = [float(r[ci["car"]] or 0) / team_car[(r[ci["tm"]], r[ci["w"]])] for r in l3 if team_car.get((r[ci["tm"]], r[ci["w"]]))]
        qr = [float(r[ci["ry"]] or 0) * 0.1 + float(r[ci["rtd"]] or 0) * 6 for r in rows]
        return {"xfp3": mean(xf(l3)), "xfps": mean(xf(rows)), "ppg3": mean([ppr(r, ci) for r in l3]),
                "snp3": mean([float(r[ci["snpp"]] or 0) for r in l3]), "tsh3": mean([100 * float(r[ci["tsh"]] or 0) for r in l3]),
                "rsh3": None if not rsh else 100 * mean(rsh), "qrush": mean(qr) if rec["pos"] == "QB" else None, "g": len(rows),
                "weeks": {r[ci["w"]]: r for r in rows}}

    # this week's Weekly Report (role risers, carries inside the 10)
    rep = load(os.path.join(DATA, "reports", f"{season}-w{week:02d}.json")) or load(os.path.join(DATA, "reports", f"{season}-w{week}.json")) or {}
    import re
    norm = lambda s: re.sub(r"[^a-z]", "", re.sub(r"\b(jr|sr|ii|iii|iv|v)\b\.?", "", str(s).lower()))   # suffixes dropped (Gemini)
    risers = {(norm(m["n"]), m["tm"]) for m in rep.get("up", []) if rep.get("week") == week}
    i10 = {(norm(x[0]), x[2]) for x in rep.get("i10", []) if rep.get("week") == week and x[1] == "RB" and x[3] >= 3}

    names = (load(os.path.join(DATA, "sleeper-names.json"), {}) or {}).get("p", {})
    res = research(season, week)
    own = lambda sid: (res.get(str(sid)) or {}).get("owned")
    started = lambda sid: (res.get(str(sid)) or {}).get("started")

    # projections: blend in PPR (QB 4-pt), healthy only, ranked within position on the WHOLE week's slate (R21-01):
    # each team's players come from the newest snapshot (up to this run) that still had the team to play, so a team that
    # has kicked off keeps its pre-kickoff numbers in the ranking; only teams still to play are listed below
    src = {}
    for sn in snaps:
        if sn["run"] > run:
            break
        for t in sn["teams"]:
            src[t] = sn
    P = {}
    for sid, r, t in ((sid, r, t) for t, sn in src.items() for sid, r in sn["p"].items()):
        pos, tm, stat = r[6], r[5], str(r[4] or "")
        if tm != t or pos not in BAND or stat.startswith(HURT):
            continue
        w = float(blend.get(pos, 0))
        pr = r[2] + w * (r[0] - r[2]) if r[0] is not None and r[2] is not None else r[2] if r[2] is not None else r[0]
        p6 = r[3] + w * (r[1] - r[3]) if pos == "QB" and r[1] is not None and r[3] is not None else None
        if pr is None:
            continue
        P[sid] = {"pos": pos, "tm": tm, "st": stat, "proj": pr, "proj6": p6, "live": tm in teams}
    for pos in BAND:
        ids = sorted((s for s in P if P[s]["pos"] == pos), key=lambda s: -P[s]["proj"])
        for i, s in enumerate(ids):
            P[s]["rk"] = i + 1

    # "if he sits": depth-chart starters listed Q / D / Out at this run, and who's behind them
    dc = load(os.path.join(DATA, "depth-chart.json"), {}) or {}
    dci = {c: i for i, c in enumerate(dc.get("cols", []))}
    cont = []
    for tm0, L in (dc.get("teams") or {}).items():
        tm = SL_TEAM.get(tm0, tm0)   # Sleeper's LAR = nflverse LA
        if tm not in teams:
            continue
        slots = {}
        for e in L:
            slots.setdefault(e[dci["slot"]], []).append(e)
        for es in slots.values():   # (Gemini, patch 103) every slot in order first: the WR fallback reads the other slots
            es.sort(key=lambda e: e[dci["o"]])
        hurt = []
        for slot, es in slots.items():
            s0 = es[0]
            s0sid = str(s0[dci["sid"]])
            # (Gemini) the run's own Sleeper status when the snapshot has him (a cleared tag is "", not stale); else the depth chart's
            s0st = str(snap["p"][s0sid][4] or "") if s0sid in snap["p"] else str(s0[dci["inj"]] or "")
            if s0st.startswith(CONT_ST):
                hurt.append((slot, es, s0, s0sid, s0st))
        # (Gemini, patch 103) the likelier absence claims a shared backup first: Doubtful / Out before Questionable
        hurt.sort(key=lambda h: (0 if h[4].startswith(("Doubtful", "Out")) else 1, h[2][dci["o"]]))
        used = set()   # one card per backup, even when two WR starters fall back to the same receiver
        wr1 = {str(x[dci["sid"]]) for k_, xs in slots.items() if k_ in ("LWR", "RWR", "SWR") for x in xs[:1]}
        for slot, es, s0, s0sid, s0st in hurt:
            bk = next((e for e in es[1:] if str(e[dci["sid"]]) in P and str(e[dci["sid"]]) not in used), None)
            if not bk and slot in ("LWR", "RWR", "SWR"):
                # (Fable R21-04) nobody projectable behind him at his own spot: the next receiver by team-wide order who
                # isn't a starter at any WR spot
                pool = sorted((x for k_, xs in slots.items() if k_ in ("LWR", "RWR", "SWR") for x in xs[1:]
                               if str(x[dci["sid"]]) in P and str(x[dci["sid"]]) not in wr1 and str(x[dci["sid"]]) not in used),
                              key=lambda x: x[dci["o"]])
                bk = pool[0] if pool else None
            if not bk:
                continue
            bsid = str(bk[dci["sid"]])
            q = P[bsid]
            bu = by_sid.get(bsid) or by_gid.get(str(bk[dci["gid"]]))
            su = by_sid.get(s0sid) or by_gid.get(str(s0[dci["gid"]]))
            # (Dec 18, Gemini WR-A5) only games for this team on both sides: a starter or backup traded mid-season otherwise
            # had his other team's weeks counted as "with him" / "without him" by week number alone
            swk = {r[ci["w"]] for r in su["rows"] if r[ci["tm"]] == tm} if su else set()
            wo, wi = [], []
            if bu:
                for r in bu["rows"]:
                    if r[ci["tm"]] != tm:
                        continue
                    (wi if r[ci["w"]] in swk else wo).append(r)
            def mx(rs):   # xFP per game over the games that have one; None when none do
                xs = [float(r[ci["xfp"]]) for r in rs if r[ci["xfp"]] is not None]
                return sum(xs) / len(xs) if xs else None
            mp = lambda rs: (sum(ppr(r, ci) for r in rs) / len(rs)) if rs else None
            xwo = mx(wo)
            if q["proj"] < CONT_FLOOR[q["pos"]] and not (len(wo) >= 2 and xwo is not None and xwo >= 1.5 * CONT_FLOOR[q["pos"]]):
                continue
            used.add(bsid)
            cont.append([bsid, names.get(bsid, [bk[dci["n"]]])[0], q["pos"], tm, opp.get(tm), home.get(tm), days.get(tm),
                         r1(q["proj"]), q.get("rk"), own(bsid), tier_of(own(bsid)), s0[dci["n"]], s0sid, s0st,
                         len(wo), r1(xwo), r1(mp(wo)), len(wi), r1(mx(wi)), r1(mp(wi))])
    cont.sort(key=lambda c: (0 if str(c[13]).startswith(("Doubtful", "Out")) else 1, -(c[7] or 0)))   # Doubtful / Out first
    cont_ids = {c[0] for c in cont}

    rows = []
    for sid, q in P.items():
        lo, hi = BAND[q["pos"]]
        if not q["live"] or not (lo <= q["rk"] <= hi) or sid in cont_ids:
            continue
        nm = names.get(sid, [None])[0] or (by_sid.get(sid) or {}).get("n") or sid
        u = usage(by_sid[sid]) if sid in by_sid else {}
        tm, pos, o = q["tm"], q["pos"], opp.get(q["tm"])
        keys = []
        if (norm(nm), tm) in risers: keys.append("riser")
        if u.get("xfp3") is not None and u["xfp3"] >= USE_LINE[pos]: keys.append("usage")
        if u.get("xfp3") is not None and u.get("xfps") is not None and u.get("g", 0) >= 5 and u["xfp3"] - u["xfps"] >= 3: keys.append("usage_up")
        mrk = mu_rk[pos].get(o)
        if mrk is not None and mrk <= 8: keys.append("matchup")
        if imp_rk.get(tm) is not None and imp_rk[tm] <= 8: keys.append("total")
        if pos == "QB" and (u.get("qrush") or 0) >= 4: keys.append("legs")
        if pos == "RB" and (norm(nm), tm) in i10: keys.append("i10")
        keys = [k for k in keys if pos in KEY_POS[k]]   # only where both backtests leaned positive (not proof; see the docstring)
        rows.append([sid, nm, pos, tm, o, home.get(tm), days.get(tm), r1(q["proj"]), r1(q["proj6"]), q["rk"],
                     q["st"] or None, own(sid), started(sid), tier_of(own(sid)), r1(imp.get(tm)), imp_rk.get(tm),
                     r1(mu[pos].get(o)), mrk, r1(u.get("xfp3")), r1(u.get("xfps")), r1(u.get("ppg3")), r1(u.get("snp3")),
                     r1(u.get("tsh3")), r1(u.get("rsh3")), r1(u.get("qrush")), u.get("g", 0), keys, odds_of(pos, q["rk"], q["st"])])
    rows.sort(key=lambda r: (["QB", "RB", "WR", "TE"].index(r[2]), r[9]))   # rank order (R21-03: not the rounded projection)

    # D/ST: our Schedule Edge projection (standard scoring) from the same run's K / D/ST snapshot when there is one
    dst = []
    kd = load(snap_file(season, week, "-kdst"))
    if kd and kd.get("snaps"):
        ks = sorted(kd["snaps"], key=lambda s: s["run"])
        k = next((s for s in reversed(ks) if s["run"] <= run), ks[-1])
        for tm, v in k["t"].items():
            o_ = own(NV_TEAM.get(tm, tm))   # owned % is keyed by Sleeper's code (LAR)
            if tm in teams and v[2] is not None and (o_ is None or o_ < 80):
                dst.append([tm, opp.get(tm), home.get(tm), days.get(tm), r1(v[2]), o_])
        dst.sort(key=lambda d: (-d[4], d[0]))
        dst = dst[:10]

    out = {"season": season, "week": week, "run": run, "built": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
           "owned": bool(res), "rule": {"band": BAND, "use_line": USE_LINE, "blend": blend, "cont_floor": CONT_FLOOR, "odds": ODDS,
                                         "q_odds": Q_ODDS, "key_pos": {k: sorted(v) for k, v in KEY_POS.items()}},
           "note": __doc__.split("\n\n")[0], "cols": COLS, "rows": rows, "ccols": CCOLS, "cont": cont, "dcols": DCOLS, "dst": dst,
           "ko": kick_times(season, week) if have_games else keep_ko}
    save(os.path.join(DATA, "streamers.json"), out)

    # freeze this run for grading: one entry per projection run, never rewritten (Fable R21-05: a later re-run of an old
    # snapshot, e.g. a Tuesday run whose projections step failed, would otherwise overwrite it with post-game tiers)
    os.makedirs(os.path.join(DATA, "streamlog"), exist_ok=True)
    lp = os.path.join(DATA, "streamlog", f"{season}-w{week:02d}.json")
    lg = load(lp) or {"season": season, "week": week, "snaps": []}
    lg["fields"] = ["sid", "pos", "tm", "tier", "rk", "proj", "keys", "odds"]
    lg["cfields"] = ["sid", "pos", "tm", "tier", "rk", "proj", "starter_sid", "starter_st"]
    if any(s_["run"] == run for s_ in lg["snaps"]):
        print(f"streamers: run {run} is already frozen; the log keeps the first list")
    else:
        lg["snaps"].append({"run": run, "teams": sorted(teams),
                            "rows": [[r[0], r[2], r[3], r[13], r[9], r[7], r[26], r[27]] for r in rows],
                            "cont": [[c[0], c[2], c[3], c[10], c[8], c[7], c[12], c[13]] for c in cont]})
        lg["snaps"].sort(key=lambda s_: s_["run"])
        save(lp, lg)
    by = {}
    for r in rows:
        by[r[13]] = by.get(r[13], 0) + 1
    print(f"streamers: {season} week {week}, run {run}: {len(rows)} listed {by}, {len(cont)} if-he-sits, {len(dst)} D/ST, owned % {'yes' if res else 'no'}")


if __name__ == "__main__":
    main()
