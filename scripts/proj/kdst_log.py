#!/usr/bin/env python3
"""K and D/ST live scorecard (Dec 2026 audit): freezes our K / D/ST projections and Sleeper's on every projections run,
then grades them once the week is in the stats file. Our side is the Schedule Edge model from index.html, ported
1:1 and scored in standard scoring (K_STD_SC / DEF_STD_SC below), so the 2023-2025 backtest can be checked live:
  D/ST game = avg + 0.172 (own - avg) + 0.15 opp_effect - s (0.406 (opp_implied - league_implied) + 0.062), s = avg / 6.16
  K game    = avg + 0.1914 (own - avg) + 0.0756 (implied - league_implied) + 0.069 (implied - opp_implied) + 0.3668 dome - 0.3464 cold - 0.0714
              (second version, Dec 22 2026: scripts/backtests/kdst_v2, NUMBERS N187; dome = a fixed dome, cold = Week 13 on at an outdoor stadium, a
              retractable roof is neither before kickoff. The page's league-scoring factor is 1 in standard scoring. K snapshots written before
              Dec 22 carry the first version: 0.396 own, 0.155 implied, 0.573 dome, - 0.28, times avg / 7.81)
Lines: data/lines.json (posted line, else ratings from each team's last 6 posted lines, +/-0.8 home).
Sleeper: api.sleeper.com projections (K: the team's top projected kicker, pts_std; DEF: pts_std).

Snapshots: data/projlog/<season>-w<week>-kdst.json  {fields, snaps: [{run, teams, t: {TEAM: [ours_k, sl_k, ours_dst,
           sl_dst, line_src]}}]}  (teams = still to kick off this week, from data/proj.json)
Grades:    data/kdst-scorecard.json, per finished week: each team from its LAST snapshot before its kickoff ("final")
           and from the week's FIRST snapshot ("first"; weekday vs closing lines), vs the actual points from
           data/stats/<season>.json (k / def rows) in the same standard scoring. Metrics: within-week Spearman rank,
           share of team pairs ordered right, MAE, bias. Re-graded from scratch on every run (stat corrections).
Usage: python scripts/proj/kdst_log.py RAW_DIR DATA_DIR   (RAW_DIR has games.csv from build_proj.py)
"""
from __future__ import annotations

import glob
import json
import math
import os
import sys
import urllib.request
from datetime import datetime, timezone
from itertools import combinations
from zoneinfo import ZoneInfo

import pandas as pd

RAW, DATA = sys.argv[1], sys.argv[2]
ET = ZoneInfo("America/New_York")
TEAM = {"OAK": "LV", "LVR": "LV", "SD": "LAC", "SDG": "LAC", "STL": "LA", "LAR": "LA", "JAC": "JAX", "WSH": "WAS"}
K_STD_SC = {"fgm_0_19": 3, "fgm_20_29": 3, "fgm_30_39": 3, "fgm_40_49": 4, "fgm_50p": 5, "xpm": 1, "fgmiss": -1, "xpmiss": -1}
DEF_STD_SC = {"sack": 1, "int": 2, "fum_rec": 2, "ff": 1, "safe": 2, "blk_kick": 2, "def_td": 6, "def_2pt": 0, "def_st_td": 6,
              "def_st_ff": 1, "def_st_fum_rec": 1, "pts_allow_0": 10, "pts_allow_1_6": 7, "pts_allow_7_13": 4,
              "pts_allow_14_20": 1, "pts_allow_21_27": 0, "pts_allow_28_34": -1, "pts_allow_35p": -4}
SLEEPER = "https://api.sleeper.com/projections/nfl/{s}/{w}?season_type=regular&position[]=K&position[]=DEF"
FIELDS = ["ours_k", "sleeper_k", "ours_dst", "sleeper_dst", "line_src"]
# the kicker formula (index.html K2_W, K2_COLD_WK: keep the two alike; tests/proj/test_kdst.py checks)
K2_W = {"own": 0.1914, "imp": 0.0756, "sp": 0.069, "dome": 0.3668, "cold": -0.3464, "c0": -0.0714}
K2_COLD_WK = 13
tk = lambda t: TEAM.get(str(t or "").upper(), str(t or "").upper())


def k_points(r):   # kPoints() with K_STD_SC
    return 3 * (r["f0"] + r["f20"] + r["f30"]) + 4 * r["f40"] + 5 * (r["f50"] + r["f60"]) - r["fmiss"] + r["xpm"] - r["xpmiss"]


def def_points(r):
    s = DEF_STD_SC
    pts = (s["sack"] * r["sack"] + s["int"] * r["int"] + s["fum_rec"] * r["fr"] + s["ff"] * r["ff"] + s["def_td"] * r["dtd"] + s["safe"] * r["sfty"]
           + s["blk_kick"] * r["blk"] + s["def_2pt"] * r["d2pt"] + s["def_st_td"] * r["sttd"] + s["def_st_fum_rec"] * r["stfr"] + s["def_st_ff"] * r["stff"])
    pa = r["pa"]
    pts += (s["pts_allow_0"] if pa <= 0 else s["pts_allow_1_6"] if pa <= 6 else s["pts_allow_7_13"] if pa <= 13 else s["pts_allow_14_20"] if pa <= 20
            else s["pts_allow_21_27"] if pa <= 27 else s["pts_allow_28_34"] if pa <= 34 else s["pts_allow_35p"])
    return pts


def load_stats(season, with_players=False):
    f = os.path.join(DATA, "stats", f"{season}.json")
    if not os.path.exists(f):
        return ([], [], {}) if with_players else ([], [])
    d = json.load(open(f))
    K = [dict(zip(d["k_cols"], r)) for r in d.get("k", [])] if d.get("k_cols") else []
    D = [dict(zip(d["def"]["cols"], r)) for r in d["def"]["rows"]] if isinstance(d.get("def"), dict) else []
    for r in K + D:
        r["tm"], r["opp"] = tk(r["tm"]), tk(r["opp"])
    if not with_players:
        return K, D
    # teams with offensive player rows, by week: the K block and the player rows come from the same nflverse file
    # (stats_player_week), the D/ST block from play-by-play, so these say whether the K side of a game is loaded
    C = d.get("cols", []); iw, it = (C.index("w"), C.index("tm")) if "w" in C and "tm" in C else (None, None)
    PT = {}
    if iw is not None:
        for pl in d.get("players", {}).values():
            for r in pl["rows"]:
                PT.setdefault(int(r[iw]), set()).add(tk(r[it]))
    return K, D, PT


def lines_index(lines):
    G = [dict(w=a[0], h=tk(a[1]), a=tk(a[2]), sp=a[3], tot=a[4], dome=a[5] == "dome", out=a[5] == "outdoors") for a in lines.get("g", [])]   # (Dec 22) as known before kickoff: a retractable roof is neither (N144)
    posted = sorted([g for g in G if g["sp"] is not None and g["tot"] is not None], key=lambda g: g["w"])
    per = {}
    for g in posted:
        hi = (g["tot"] + g["sp"]) / 2; ai = g["tot"] - hi
        per.setdefault(g["h"], []).append((hi, ai)); per.setdefault(g["a"], []).append((ai, hi))
    last = {t: L[-6:] for t, L in per.items()}   # last 6 lines, +0.8 home, 22.5 fallback: NUMBERS.md N17 (R12)
    allv = [x[0] for L in last.values() for x in L]
    lgi = sum(allv) / len(allv) if allv else 22.5
    off = {t: sum(x[0] for x in L) / len(L) - lgi for t, L in last.items()}
    de = {t: sum(x[1] for x in L) / len(L) - lgi for t, L in last.items()}
    by = {}
    for g in G:
        if g["sp"] is not None and g["tot"] is not None:
            hi = (g["tot"] + g["sp"]) / 2; ai = g["tot"] - hi; src = "line"
        else:
            hi = lgi + off.get(g["h"], 0) + de.get(g["a"], 0) + 0.8; ai = lgi + off.get(g["a"], 0) + de.get(g["h"], 0) - 0.8; src = "est"
        by[(g["h"], g["w"])] = dict(imp=hi, opp=ai, src=src, dome=g["dome"], out=g["out"], o=g["a"])
        by[(g["a"], g["w"])] = dict(imp=ai, opp=hi, src=src, dome=g["dome"], out=g["out"], o=g["h"])
    return by, lgi


def ours(season, week):
    """Our K and D/ST projection for every team's Week `week` game, from stats before that week."""
    K, D = load_stats(season)
    K = [r for r in K if r["w"] < week]; D = [r for r in D if r["w"] < week]
    by, lgi = lines_index(json.load(open(os.path.join(DATA, "lines.json"))))
    out = {}
    # D/ST (sfDefModel + the projection block in renderStream)
    dg = [dict(w=r["w"], d=r["tm"], o=r["opp"], pts=def_points(r)) for r in D]
    lgD = sum(g["pts"] for g in dg) / len(dg) if dg else 0
    byD = {}
    for g in dg:
        byD.setdefault(g["d"], []).append(g)
    own = {d: (sum(g["pts"] for g in L) + 16 * lgD) / (len(L) + 16) for d, L in byD.items()}
    pae = {}
    for g in dg:
        others = [x["pts"] for x in byD[g["d"]] if x["w"] != g["w"]]
        pae.setdefault(g["o"], []).append(g["pts"] - (sum(others) / len(others) if others else lgD))
    oe = {o: sum(L) / (len(L) + 8) for o, L in pae.items()}
    # K (kProjector)
    kg = {}
    for r in K:
        kg.setdefault(r["tm"], []).append(k_points(r))
    allk = [v for L in kg.values() for v in L]
    lgK = sum(allk) / len(allk) if allk else 0
    ownK = {t: (sum(L) + 8 * lgK) / (len(L) + 8) for t, L in kg.items()}
    sD = lgD / 6.16 if lgD else 1
    for (t, w), ln in by.items():
        if w != week:
            continue
        d = None if t not in own else lgD + 0.172 * (own[t] - lgD) + 0.15 * oe.get(ln["o"], 0) - sD * (0.406 * (ln["opp"] - lgi) + 0.062)
        k = None if t not in ownK else (lgK + K2_W["own"] * (ownK[t] - lgK) + K2_W["imp"] * (ln["imp"] - lgi) + K2_W["sp"] * (ln["imp"] - ln["opp"])
                                        + (K2_W["dome"] if ln["dome"] else 0) + (K2_W["cold"] if ln["out"] and w >= K2_COLD_WK else 0) + K2_W["c0"])
        out[t] = [None if k is None else round(k, 2), None if d is None else round(d, 2), ln["src"]]
    return out


def sleeper(season, week):
    try:
        req = urllib.request.Request(SLEEPER.format(s=season, w=week), headers={"User-Agent": "dynasty-trade-calc-kdst"})
        with urllib.request.urlopen(req, timeout=120) as r:
            sl = json.loads(r.read())
    except Exception as e:  # noqa: BLE001
        print(f"  Sleeper K / DEF projections not available ({e})")
        return {}
    out = {}
    for x in sl if isinstance(sl, list) else []:
        st, pl = x.get("stats") or {}, x.get("player") or {}
        t, v = tk(x.get("team")), st.get("pts_std")
        if not t or v is None:
            continue
        o = out.setdefault(t, [None, None])
        if pl.get("position") == "K":
            if float(v) > 0.5 and (o[0] is None or float(v) > o[0]):
                o[0] = round(float(v), 2)
        elif pl.get("position") == "DEF":
            o[1] = round(float(v), 2)
    return out


def write_json_atomic(path, obj):
    """(Dec 17, Batch A) temp file -> re-read -> replace (before: written in place)."""
    tmp = path + ".tmp"
    with open(tmp, "w") as fh:
        json.dump(obj, fh, separators=(",", ":"), allow_nan=False)
    with open(tmp) as fh:
        json.load(fh)
    os.replace(tmp, path)


def snapshot():
    pj = json.load(open(os.path.join(DATA, "proj.json")))
    season, week, teams = int(pj["season"]), int(pj["week"]), [tk(t) for t in pj.get("teams", [])]
    O, S = ours(season, week), sleeper(season, week)
    # (Dec 23) the kicker number has this run's weather in it, as on the page (proj.json "wx", scripts/proj/wx.py; NUMBERS N205). D/ST has none
    wx = (pj.get("wx") or {}).get("adj") or {}
    t = {}
    for tm in teams:
        o, s = O.get(tm, [None, None, None]), S.get(tm, [None, None])
        kx = float((wx.get(tm) or {}).get("K") or 0)
        if kx and o[0] is not None:
            o = [round(o[0] * (1 + kx / 100), 2), *o[1:]]
        t[tm] = [o[0], s[0], o[1], s[1], o[2]]
    f = os.path.join(DATA, "projlog", f"{season}-w{week:02d}-kdst.json")
    os.makedirs(os.path.dirname(f), exist_ok=True)
    log = json.load(open(f)) if os.path.exists(f) else {"season": season, "week": week, "fields": FIELDS, "snaps": []}
    run = pj.get("built") or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ")
    # (Dec 17, swarm Pass 2 Batch A) one snapshot per projections build: the stamp is proj.json's build time, so a second
    # write under it (a later stats-refresh run on the same proj.json) would carry later numbers under an earlier time
    if any(x.get("run") == run for x in log["snaps"]):
        print(f"  K / D/ST snapshot {season} week {week}: {run} already logged, not added again"); return
    log["snaps"].append({"run": run, "teams": sorted(t), "t": t, **({"wx": {a: b["K"] for a, b in sorted(wx.items()) if a in t and b.get("K")}} if wx else {})})
    write_json_atomic(f, log)
    print(f"  K / D/ST snapshot {season} week {week}: {len(t)} teams ({sum(1 for v in t.values() if v[1] is not None)} with Sleeper K) -> {f}")


def spearman(a, b):
    ra, rb = pd.Series(a).rank(), pd.Series(b).rank()
    c = ra.corr(rb)
    return None if c is None or math.isnan(c) else float(c)


def metrics(rows, pred):
    rows = [r for r in rows if r[pred] is not None and r["actual"] is not None]
    if len(rows) < 6:
        return None
    a, p = [r["actual"] for r in rows], [r[pred] for r in rows]
    c = n = 0
    for i, j in combinations(range(len(rows)), 2):
        if a[i] == a[j] or p[i] == p[j]:
            continue
        n += 1; c += (p[i] > p[j]) == (a[i] > a[j])
    e = [x - y for x, y in zip(p, a)]
    return {"n": len(rows), "rank": None if spearman(p, a) is None else round(spearman(p, a), 3), "pairs": round(c / n, 3) if n else None,
            "mae": round(sum(abs(x) for x in e) / len(e), 3), "bias": round(sum(e) / len(e), 3)}


def grade():
    games = pd.read_csv(os.path.join(RAW, "games.csv"), low_memory=False)
    games = games[games.game_type == "REG"]
    out = {"updated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "note": __doc__.split("\n\n")[0], "weeks": {}}
    for f in sorted(glob.glob(os.path.join(DATA, "projlog", "*-kdst.json"))):
        log = json.load(open(f)); season, week = int(log["season"]), int(log["week"])
        g = games[(games.season == season) & (games.week == week)]
        key = f"{season}-{week}"
        wait = {"season": season, "week": week, "status": "waiting for final scores / stats"}
        if not (len(g) and g.home_score.notna().all()):   # final scores first: kickoff times are only parsed for finished weeks
            out["weeks"][key] = wait
            continue
        ko = {}
        for r in g.itertuples():
            try:
                t = datetime.strptime(f"{r.gameday} {r.gametime}", "%Y-%m-%d %H:%M").replace(tzinfo=ET).astimezone(timezone.utc)
            except (TypeError, ValueError):
                continue
            ko[tk(r.home_team)] = ko[tk(r.away_team)] = t
        K, D, PT = load_stats(season, with_players=True)
        ak = {r["tm"]: k_points(r) for r in K if r["w"] == week}
        ad = {r["tm"]: def_points(r) for r in D if r["w"] == week}
        pt = PT.get(week, set())
        # (Dec 2026 audit) the week waits until both sources have (nearly) every team: D/ST rows (play-by-play) and
        # offensive player rows (stats_player_week, the same file as the K rows). K rows themselves are not counted, so
        # two shutouts with no kick attempts can't hold a week back
        if not (ko and len(set(ad) & set(ko)) >= len(ko) - 1 and len(pt & set(ko)) >= len(ko) - 1):
            out["weeks"][key] = wait
            continue
        # (Dec 17, Batch A) a run stamp logged twice before the write-time check: keep the first (taken at that time).
        # Week 13 (2026) had one: K ours MAE 3.669 -> 3.609, D/ST ours 3.891 -> 3.905 (NOTES).
        seen = set(); uniq = [x for x in log["snaps"] if not (x["run"] in seen or seen.add(x["run"]))]
        snaps = sorted(uniq, key=lambda s: s["run"])
        rows = {"K": [], "DST": []}
        for tm, kot in ko.items():
            pre = [s for s in snaps if tm in s["t"] and datetime.strptime(s["run"], "%Y-%m-%dT%H:%MZ").replace(tzinfo=timezone.utc) < kot]
            if not pre:
                continue
            fin, first = pre[-1]["t"][tm], pre[0]["t"][tm]
            # no K row but the team's player rows (same file) are loaded: it attempted no kick, 0 K points. No player
            # rows yet (that file lags): missing, never a 0
            rows["K"].append({"team": tm, "actual": ak.get(tm, 0 if tm in pt else None), "ours": fin[0], "sleeper": fin[1], "ours_first": first[0], "sleeper_first": first[1]})
            rows["DST"].append({"team": tm, "actual": ad.get(tm), "ours": fin[2], "sleeper": fin[3], "ours_first": first[2], "sleeper_first": first[3]})
        out["weeks"][key] = {"season": season, "week": week, "status": "graded",
                             **{k: {p: metrics(v, p) for p in ("ours", "sleeper", "ours_first", "sleeper_first")} for k, v in rows.items()}}
    write_json_atomic(os.path.join(DATA, "kdst-scorecard.json"), out)
    print(f"  K / D/ST scorecard: {sum(1 for w in out['weeks'].values() if w['status'] == 'graded')} graded weeks")


if __name__ == "__main__":
    try:
        snapshot()
    except Exception as e:  # noqa: BLE001  never fails the workflow
        print(f"K / D/ST snapshot skipped: {e}")
    try:
        grade()
    except Exception as e:  # noqa: BLE001
        print(f"K / D/ST grading skipped: {e}")
