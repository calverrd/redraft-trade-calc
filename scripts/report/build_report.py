#!/usr/bin/env python3
"""Weekly Report fact pack: everything on the Weekly tab that is a number.

Copied from dynasty-trade-calc (commit e9be521). Changed for this site: the rookie / Year 2-3 odds file is optional
(the dynasty site's), and editions carry no dynasty trade-value grades (graded.value).

Usage: python scripts/report/build_report.py RAW_DIR REPO_DIR [--stale-ok]

The rookie and Year 2-3 odds come from the projections steps, which the Tuesday refresh (stats-refresh.yml) runs right
after the stats build and before this script. Without --stale-ok an edition is not published while those odds are still behind
the week it recaps, so the odds tables can never be a week older than the rest of the page; last week's edition
stays up until they catch up. The last run of the week passes --stale-ok so a failed projections run cannot
hold back an edition altogether.
Reads   data/stats/<season>.json (weekly rows; the newest finished week = the week recapped),
        data/rookie-y2.json (rookie odds by team game; live Year 2-3 odds),
        RAW_DIR/play_by_play_<season>.csv.gz if build_stats.py left it there (goal-line / end-zone work, team trends).
Writes  data/reports/<season>-w<NN>.json (NN = the week being previewed = recap week + 1) and data/reports/index.json.
The written column for an edition lives in data/reports/<season>-w<NN>.article.json and is never touched here.
Nothing is written unless the checks at the bottom pass; an existing edition for the same week is replaced.

Role score = the site's Role Forecast (index.html UTIL_W): snap share, rush share, target share, air-yard share and PPR
points per game -> forecast PPR PPG over the next four games, scaled 0-100. "Now" = his last 3 games played inside the
last 4 weeks; "before" = his earlier games this season (3+ needed)."""
import csv, json, os, re, sys, math
from datetime import datetime, timezone

LONG_OUT = re.compile(r"^(IR|PUP|NFI|Sus)", re.I)   # Sleeper's long-term statuses (weekly Out / Doubtful / Questionable aren't)


def sleeper_injuries(ROOT):
    """depth.json (update-ktc, every morning): Sleeper id -> [status, body part, notes]. Older files only have the long-term
    'out' map (id -> status). Missing or unreadable: {} (nobody filtered, as before Dec 8)."""
    try: d = json.load(open(os.path.join(ROOT, "depth.json")))
    except Exception: return {}
    inj = {str(k): list(v) for k, v in (d.get("inj") or {}).items()}
    for k, v in (d.get("out") or {}).items(): inj.setdefault(str(k), [str(v), "", ""])
    return inj

UTIL_W = {"RB": dict(b0=1.6999, w=[0.03253, 6.84395, 12.65552, 0.15887, 0.33757], top=20.89),
          "WR": dict(b0=0.6621, w=[0.03233, 13.87153, 21.65826, -1.26954, 0.33745], top=18.21),
          "TE": dict(b0=0.4853, w=[0.0296, 27.69977, 22.58976, 7.82827, 0.17684], top=14.97)}
# Graded on 2016-2025, every recap week 5-13 (bt/bt_report.py, bt/bt_fit.py, bt/bt_use.py in the audit packet): a flagged riser keeps
# well under half of his jump, a faller a little over half. KEEP = share of the XFP change that carried into the next 2-3 games, fitted
# on 2016-2022 and tested on 2023-2025 (error 3.59 / 3.54 PPG against 3.96 / 4.03 for season PPG and 4.14 / 3.67 for the raw role
# forecast). up_base / down_base: how often a flagged player goes on to average 12+ over those games, against 35% for everyone who has
# a role score at all - a riser flag says his own level moved, not that he is now a better bet than the field.
# hot / cold (Dec 8): re-graded with the live rule that a listed player played in one of his team's last 2 games (493 inactive
# player-weeks left out before ranking over 2016-2025); was hot_n 991, back 76%, less 74%; cold_n 960, closed 19%, more 49%.
# (Dec 8, 2026) trade value after a flag, so the page and the column can say what a list means for a dynasty trade, not
# only for points. 2020-2025 seasons, recap weeks 5-13, the same lists rebuilt independently (~/rptaudit/regrade.py, which
# reproduces hot_n / hot_back / hot_less / cold_* exactly and up / down within 5 players); DynastyProcess value_2qb from the
# first snapshot on or after the Tuesday after the recap week, +6 weeks and +6 months; excess = his log change minus the
# median of peers (same position, value within +/-25%, age within +/-2, not on that list). Medians, %:
#   risers +20 at 6 weeks (90% +8 to +36), +42 at 6 months (+16 to +66), both halves, RB and WR; borrowed roles whose
#   starter came back +31 (38 players): every kind of riser gained value. Running hot +8 / +16 (both halves): their points
#   dip but their values keep rising, so they are not a dynasty sell. Running cold -8 at 6 weeks (-14 to -3, both halves).
#   Fallers -4 at 6 weeks, 0 at 6 months. Points control: players scoring as much as the hot list (within 1.5 PPG, 10+ XFP,
#   not flagged) also scored less from there 66% of the time; the hot list's extra drop is about 0.6 PPG.
# (Dec 8, patch 61) late: what a riser's newest game says (newest_game()). Same 2016-2025 riser lists (~/rptaudit/latest61b.py,
# 1,116 risers; trade values 2020-2025 as in VALUE below). Fell off (newest-game snaps or role score 15+ under his other window
# games): 298 risers kept 37% of their points jump against 49% for clean risers (2016-20: 31 vs 49; 2021-25: 41 vs 49), and their
# trade values beat similar players by +4% at 6 weeks against +26% (2020-22: +0 vs +25, n 20; 2023-25: +5 vs +27, n 34), +20% vs
# +47% at 6 months; 56% beat their peers at 6 weeks against 73%. Teammate back without falling off: 35 risers, kept 27% (too few
# with a price to grade value: 9). Variants tried before settling: snaps only, teammate back only, either (value +30%: the
# teammate-back group's values rose, hiding the fade), role drop only, snaps-or-role-drop (kept). Expect next was left alone:
# a lower XFP keep share for flagged risers (0.28-0.29, fit 2016-22) did worse on 2023-25 for both versions (~/p61/fit61*.py).
# (Dec 10, Fable's units note, re-measured with the same pipeline) The percentages above were in DynastyProcess's own value
# units, which are much steeper than the KTC / FantasyCalc scale every page shows. Re-measured on KTC's scale (DP values
# mapped to KTC values rank for rank, today's lists; ~/sig_check/m3.py): risers +4% at 6 weeks, +9% at 6 months; hot +4% /
# +7%; cold -2% / -7%; fallers -1% / -1%. How often a flagged player beat his peers does not depend on the units: risers
# 69% / 70%, hot 70% / 65%, cold 39% / 38%, fallers 45% / 50%. Risers by price (KTC 4,100 = DP 1,500, rank 83): cheaper
# beat their peers 75% / 72% of the time (+7% / +12%), pricier 57% / 66% (+1% / +4%). The pages quote these (unit "ktc");
# dp keeps the old figures for reference. cheap (4,100): the cheap / priced line for risers, NUMBERS N120.
VALUE = dict(seasons="2020-2025", unit="ktc", up_6w=4, up_6m=9, up_beat=69, up_beat6m=70, up_n=220,
             cheap=4100, up_cheap_6w=7, up_cheap_6m=12, up_cheap_beat=75, up_priced_6w=1, up_priced_6m=4, up_priced_beat=57,
             hot_6w=4, hot_6m=7, hot_beat=70, hot_n=198, cold_6w=-2, cold_6m=-7, cold_beat=39, cold_n=216,
             down_6w=-1, down_6m=-1, down_beat=45, hot_ctl_less=66, hot_extra=0.6,
             dp=dict(up_6w=20, up_6m=42, up_back_6w=31, up_back_n=38, hot_6w=8, hot_6m=16, cold_6w=-8, down_6w=-4, down_6m=0))
# how much of a rise or fall in expected points carries on (fit on 2016-2022, tested on 2023-2025) and how the lists turned out: the dynasty site's NUMBERS N39, N36 and N40
KEEP = dict(up=0.46, down=0.58)
GRADED = dict(seasons="2016-2025", up_n=1119, up_kept=44, up_beat=54, up_base=33, down_n=1043, down_kept=53, down_under=63, down_bust=47, field_base=35, field_bust=40,
              hot_n=1019, hot_back=71, hot_less=72, cold_n=1003, cold_closed=21, cold_more=50, mae=dict(up=[3.59, 3.96], down=[3.54, 4.03]),
              late=dict(off_n=298, off_kept=37, clean_kept=49, off_6w=4, clean_6w=26, off_6m=20, clean_6m=47, off_vn=54, off_beat=56, clean_beat=73,
                        back_n=35, back_kept=27))
r1 = lambda v: None if v is None or (isinstance(v, float) and math.isnan(v)) else round(float(v), 1)


def ppr(r):
    return (0.04 * r["py"] + 4 * r["ptd"] - 2 * r["int"] + 0.1 * (r["ry"] + r["cy"]) + 6 * (r["rtd"] + r["ctd"] + r["sttd"])
            + r["rec"] + 2 * (r["p2"] + r["r2"] + r["c2"]) - 2 * r["fl"])


def load_stats(ROOT, season):
    d = json.load(open(os.path.join(ROOT, f"data/stats/{season}.json"))); C = d["cols"]; P = {}
    for pid, p in d["players"].items():
        rows = [dict(zip(C, [0 if v is None else v for v in r])) for r in p["rows"]]
        for r in rows: r["fp"] = ppr(r)
        P[pid] = dict(n=p["n"], pos=p["pos"], sl=p.get("sl"), rows=sorted(rows, key=lambda r: r["w"]))
    return d, P


def finished_week(RAW, season, newest):
    """(redraft-trade-calc, Dec 22) The last week with every game final. The dynasty site builds an edition on Tuesday; this one builds every
    morning, so from Friday on the stats already hold a game or two of the new week, and an edition on those called it the week that was. newest = the
    newest week in the stats; without games.csv it's taken as finished, as before."""
    path = os.path.join(RAW, "games.csv")
    if not os.path.exists(path): return newest
    with open(path, encoding="utf-8") as f:
        left = [g for g in csv.DictReader(f) if g.get("season") == str(season) and g.get("game_type") == "REG" and g.get("week") == str(newest) and g.get("home_score") in (None, "", "NA")]
    return newest - 1 if left else newest


def role(pos, rows, tcar):
    M = UTIL_W.get(pos)
    if not M or not rows: return None
    m = lambda k: sum(float(r[k] or 0) for r in rows) / len(rows)
    rsh = sum((r["car"] / tcar[(r["w"], r["tm"])]) if tcar.get((r["w"], r["tm"])) else 0 for r in rows) / len(rows)
    x = [m("snpp"), rsh, m("tsh"), m("aysh"), m("fp")]
    pred = M["b0"] + sum(w * v for w, v in zip(M["w"], x))
    return dict(score=max(0, min(100, 100 * pred / M["top"])), proj=max(0, pred), snap=x[0], rsh=x[1], tsh=x[2], fp=x[4], xfp=m("xfp"))


def team_carries(P):
    t = {}
    for p in P.values():
        for r in p["rows"]: t[(r["w"], r["tm"])] = t.get((r["w"], r["tm"]), 0) + r["car"]
    return t


def season_lines(SK, W, min_g):
    """(player, games, PPG, XFP per game) through week W for everyone with min_g games."""
    out = []
    for p in SK:
        g = [r for r in p["rows"] if r["w"] <= W]
        if len(g) >= min_g: out.append((p, len(g), sum(r["fp"] for r in g) / len(g), sum(r["xfp"] for r in g) / len(g)))
    return out


def newest_game(p, SK, now, tcar):
    """(Dec 8, patch 61) What a riser's newest game says, or None. 'off': he fell off in it - snap share or that game's role score
    15+ under his other window games. 'back': a teammate at his position with a real role before the window (2+ games, 5+ XFP a
    game) missed his other window games and played the newest one. Graded in GRADED late (2016-2025 risers, values 2020-2025):
    'off' risers' trade values barely beat similar players over the next six weeks (+4% against +26%, both halves), so the
    column says wait a game and the Scout tab ranks them after the rest; 'back' is a points caution only (35 risers). Neither
    changes 'expect next': a lower keep share for them was fit on 2016-2022 and did worse on 2023-2025 (~/p61/fit61*.py)."""
    if len(now) < 2: return None
    nw, ea = now[-1], now[:-1]
    was = sum(r["snpp"] for r in ea) / len(ea)
    rn = role(p["pos"], [nw], tcar)["score"]; rw = sum(role(p["pos"], [r], tcar)["score"] for r in ea) / len(ea)
    # the 15 (snaps / role) and the teammate's 2+ games at 5+ xFP: NUMBERS.md N38, rule forms compared, cuts not (R21)
    fade, drop, back, bx = nw["snpp"] <= was - 15, rn <= rw - 15, None, 0
    if len(ea) >= 2:
        for q in SK:
            if q is p or q["pos"] != p["pos"]: continue
            qr = [r for r in q["rows"] if r["tm"] == nw["tm"]]
            qb = [r for r in qr if r["w"] < now[0]["w"]]
            if len(qb) < 2: continue
            x = sum(r["xfp"] for r in qb) / len(qb); qw = {r["w"] for r in qr}
            if x >= 5 and x > bx and all(r["w"] not in qw for r in ea) and nw["w"] in qw: back, bx = q["n"], x
    if not (fade or drop or back): return None
    return dict(w=nw["w"], off=bool(fade or drop), snap=int(round(nw["snpp"])), snap_was=int(round(was)), role=int(round(rn)), role_was=int(round(rw)), back=back)


def movers(SK, W, tcar):
    """Role score now (last 3 games played inside the last 4 weeks) against his earlier games this season."""
    mov = []
    for p in SK:
        rows = [r for r in p["rows"] if r["w"] <= W]
        # windows (last 3 games in 4 weeks; 3+ before) and the 35 below: NUMBERS.md N36-N37, graded as lists, not compared (R20)
        now = [r for r in rows if W - 3 <= r["w"]][-3:]
        if len(now) < 2 or now[-1]["w"] < W - 1: continue                     # played in at least 2 of the last 4 weeks, incl. one of the last 2
        before = [r for r in rows if r["w"] < now[0]["w"]]
        if len(before) < 3: continue
        a, b = role(p["pos"], now, tcar), role(p["pos"], before, tcar)
        if max(a["score"], b["score"]) < 35: continue
        why = []
        # "why" lines and the limited flag: NUMBERS.md N41, text only, no source
        if abs(a["snap"] - b["snap"]) >= 10: why.append(f"snap share {b['snap']:.0f}% to {a['snap']:.0f}%")
        if p["pos"] == "RB" and abs(a["rsh"] - b["rsh"]) >= 0.08: why.append(f"share of team carries {100 * b['rsh']:.0f}% to {100 * a['rsh']:.0f}%")
        if abs(a["tsh"] - b["tsh"]) >= 0.04: why.append(f"target share {100 * b['tsh']:.0f}% to {100 * a['tsh']:.0f}%")
        if abs(a["fp"] - b["fp"]) >= 4: why.append(f"PPG {b['fp']:.1f} to {a['fp']:.1f}")
        log = [[r["w"], r["opp"], int(round(r["snpp"])), int(r["car"]), int(r["tgt"]), r1(r["fp"]), r1(r["xfp"]), int(round(role(p["pos"], [r], tcar)["score"]))] for r in rows[-4:]]   # last col: that game's role score
        lim = bool(b["snap"] >= 40 and rows[-1]["snpp"] <= 0.5 * b["snap"])                 # his newest game was under half his usual snaps: hurt, benched or eased in
        late = newest_game(p, SK, now, tcar) if a["score"] > b["score"] else None        # graded on risers only
        mov.append(dict(n=p["n"], pos=p["pos"], tm=rows[-1]["tm"], now=r1(a["score"]), was=r1(b["score"]), d=r1(a["score"] - b["score"]), proj=r1(a["proj"]), g_now=len(now), g_was=len(before),
                        xfp_now=r1(a["xfp"]), xfp_was=r1(b["xfp"]), fp_now=r1(a["fp"]), fp_was=r1(b["fp"]),
                        lim=lim, late=late, exp=r1(b["xfp"] + KEEP["up" if a["score"] >= b["score"] else "down"] * (a["xfp"] - b["xfp"])), why=why, log=log))
    return mov


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]; flags = {a for a in sys.argv[1:] if a.startswith("--")}
    RAW, ROOT = args[0], args[1]
    assert not (flags - {"--stale-ok"}), f"unknown flag: {sorted(flags - {'--stale-ok'})}"
    seasons = sorted(int(f[:4]) for f in os.listdir(os.path.join(ROOT, "data/stats")) if f[:4].isdigit() and f.endswith(".json"))
    season = seasons[-1]; d, P = load_stats(ROOT, season); W = finished_week(RAW, season, int(d["weeks"]))
    if W < int(d["weeks"]):   # leave the week in progress out of everything below
        for p in P.values(): p["rows"] = [r for r in p["rows"] if r["w"] <= W]
        P = {k: p for k, p in P.items() if p["rows"]}
    if d.get("final"): print(f"{season} is final: no weekly edition"); return
    if W < 3: print("fewer than 3 weeks played: no edition yet"); return
    tcar = team_carries(P)
    SK = [p for p in P.values() if p["pos"] in ("RB", "WR", "TE")]
    tm_of = lambda p: p["rows"][-1]["tm"]
    # --- expected points: last week, season ---
    wk = [(p, next((r for r in p["rows"] if r["w"] == W), None)) for p in SK]
    xw = sorted([(p, r) for p, r in wk if r], key=lambda t: -t[1]["xfp"])[:25]
    xfp_week = [[p["n"], p["pos"], r["tm"], r1(r["fp"]), r1(r["xfp"])] for p, r in xw]
    min_g = max(3, math.ceil(W / 2)); seas = season_lines(SK, W, min_g)
    xfp_season = [[p["n"], p["pos"], tm_of(p), g, r1(f), r1(x)] for p, g, f, x in sorted(seas, key=lambda t: -t[3])[:25]]
    # (Dec 8) who can still play: running hot / cold and the risers only list players who played in one of their team's last
    # 2 games and aren't on Sleeper's long-term list (IR / PUP / NFI / Sus, depth.json, refreshed every morning). Week 14 2026
    # called Michael Wilson (out for the season since Week 9) a BUY and Chimere Dike (IR, shoulder surgery) a riser. The
    # grading only ever counted players who played again, so the live lists now match it (GRADED hot / cold re-run with
    # the games rule; Sleeper's list has no history to grade). Fallers keep the injured: an injury is why they fell.
    inj = sleeper_injuries(ROOT)
    out_lt = lambda p: bool(LONG_OUT.match(inj.get(str(p.get("sl") or ""), [""])[0]))
    tw = {}
    for q in SK:
        for r in q["rows"]:
            if r["w"] <= W: tw.setdefault(r["tm"], set()).add(r["w"])
    def active(p):
        rows = [r for r in p["rows"] if r["w"] <= W]
        if not rows: return False
        last2 = sorted(tw.get(rows[-1]["tm"], ()))[-2:]
        return any(r["w"] in last2 and r["tm"] == rows[-1]["tm"] for r in rows)
    # hot / cold: 10+ xFP and the games floor: NUMBERS.md N40 (R22)
    vol = [t for t in seas if t[3] >= 10 and active(t[0]) and not out_lt(t[0])]
    cold = [[p["n"], p["pos"], tm_of(p), g, r1(f), r1(x)] for p, g, f, x in sorted(vol, key=lambda t: t[2] - t[3])[:12]]
    hot = [[p["n"], p["pos"], tm_of(p), g, r1(f), r1(x)] for p, g, f, x in sorted(vol, key=lambda t: t[3] - t[2])[:12]]
    mov = movers(SK, W, tcar)
    for m in mov:   # Sleeper's status for every mover ("" when healthy), for the page and the column
        q = next((p for p in SK if p["n"] == m["n"] and p["pos"] == m["pos"] and p["rows"] and p["rows"][-1]["tm"] == m["tm"]), None)
        m["inj"] = inj.get(str((q or {}).get("sl") or ""), [""])[0]
    # the 8-point riser / faller cut: NUMBERS.md N36 (R20)
    up_all = [m for m in mov if m["d"] >= 8 and not LONG_OUT.match(m["inj"])]; down_all = [m for m in mov if m["d"] <= -8]
    up = sorted(up_all, key=lambda m: -m["d"])[:15]; down = sorted(down_all, key=lambda m: m["d"])[:15]
    # (Dec 17, swarm Pass 2) each riser's KTC superflex value today (ktc.json), so the page and column can tell a cheap
    # riser from one the market has mostly priced (graded.value.cheap, VALUE below: NUMBERS N120)
    try: KV = {str(p.get("sleeperId")): (p.get("superflexValues") or {}).get("value") for p in json.load(open(os.path.join(ROOT, "ktc.json")))["players"] if p.get("sleeperId")}
    except Exception: KV = {}
    for m in up:
        q = next((p for p in SK if p["n"] == m["n"] and p["pos"] == m["pos"] and p["rows"] and p["rows"][-1]["tm"] == m["tm"]), None)
        kv = KV.get(str((q or {}).get("sl") or ""))
        if kv: m["ktc_sf"] = int(kv)
    # --- odds ---
    # (redraft-trade-calc) the rookie / Year 2-3 odds are the dynasty site's; without its file both lists stay empty
    y2p = os.path.join(ROOT, "data/rookie-y2.json")
    y2 = json.load(open(y2p)) if os.path.exists(y2p) else {"pos": {}, "season": None}; rook, live = [], []
    for pos, PP in y2["pos"].items():
        for q in PP["players"]:
            if q["yr"] == y2["season"] and q.get("now") is not None and not q.get("thin"):
                v = [x for x in (q.get("v") or []) if x is not None]
                if len(v) >= 2: rook.append(dict(n=q["n"], pos=pos, mark=PP["mark"], now=r1(q["now"]), last=r1(v[-2]), ago4=r1(v[-5]) if len(v) >= 5 else None, pd=r1(q.get("pd")), ppg=r1(q.get("ppg")), gp=q.get("gp")))
            if q.get("s2") is not None and q.get("s2_stage") in ("y2", "y3", "settled"):
                # (Dec 9 audit W-01) QBs who sat as rookies have no end-of-rookie-year odds (now = null): their live number
                # starts from the pre-draft odds, so that is the "was" (sat = 1 tells the page)
                was, sat = (q["now"], 0) if q.get("now") is not None else (q.get("pd"), 1)
                if was is None: continue
                # (Dec 17, swarm Pass 2) rky_hit: his finished rookie season already reached the mark (8+ games: N48), so the
                # Year 2-3 odds are for ANOTHER such season; the page says so. Year 2 and 3 only (settled players have no odds).
                hit = q["s2_stage"] in ("y2", "y3") and q.get("fin") and (q.get("gp") or 0) >= 8 and (q.get("ppg") or 0) >= PP["mark"] - 1e-9
                live.append(dict(n=q["n"], pos=pos, mark=PP["mark"], yr=q["yr"], was=r1(was), now=r1(q["s2"]), stage=q["s2_stage"], ppg=r1(q.get("s2_ppg")), g=q.get("s2_g"), **({"sat": 1} if sat else {}), **({"rky_hit": 1} if hit else {})))
    rook_m = sorted([x for x in rook if x["ago4"] is not None and abs(x["now"] - x["ago4"]) >= 10], key=lambda x: -(x["now"] - x["ago4"]))
    live_m = sorted([x for x in live if abs(x["now"] - x["was"]) >= 25 and max(x["now"], x["was"]) >= 40], key=lambda x: -(x["now"] - x["was"]))
    out = dict(season=season, week=W + 1, recap=W, built=datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), scoring="PPR", min_games=min_g,
               xfp_week=xfp_week, xfp_season=xfp_season, cold=cold, hot=hot, up=up, down=down, up_n=len(up_all), down_n=len(down_all), rookies=rook_m, live=live_m, odds_through=y2.get("through"), graded=dict(GRADED), keep=KEEP)   # (redraft-trade-calc) no dynasty trade-value grades (KTC): the page hides those lines
    # --- play-by-play: goal-line and end-zone work, team trends ---
    pbp = os.path.join(RAW, f"play_by_play_{season}.csv.gz")
    if os.path.exists(pbp):
        try:
            import pandas as pd
            use = ["season_type", "week", "posteam", "play_type", "pass_oe", "yardline_100", "air_yards", "rusher_player_id", "receiver_player_id", "qb_kneel", "qb_scramble", "two_point_attempt"]
            q = pd.read_csv(pbp, usecols=lambda c: c in use, low_memory=False); q = q[(q.season_type == "REG") & (q.week <= W) & q.posteam.notna() & (q.two_point_attempt != 1)]
            pos = {pid: p["pos"] for pid, p in P.items()}; nm = {pid: p["n"] for pid, p in P.items()}
            ru = q[(q.play_type == "run") & q.rusher_player_id.notna() & (q.qb_kneel != 1) & (q.qb_scramble != 1) & (q.yardline_100 <= 10)]
            ru = ru[ru.rusher_player_id.map(pos) == "RB"]
            ta = q[(q.play_type == "pass") & q.receiver_player_id.notna() & (q.air_yards >= q.yardline_100)]
            def board(dd, col, n):
                rec = dd[dd.week > W - 3].groupby([col, "posteam"]).size().rename("r").reset_index(); sea = dd.groupby(col).size().rename("s")
                tt = dd[dd.week > W - 3].groupby("posteam").size().rename("t")
                rec = rec.join(sea, on=col).join(tt, on="posteam").sort_values(["r", "s"], ascending=False).head(n)
                return [[nm[getattr(r, col)], pos.get(getattr(r, col), ""), r.posteam, int(r.r), int(round(100 * r.r / r.t)), int(r.s)] for r in rec.itertuples(index=False) if getattr(r, col) in nm]
            out["i10"] = board(ru, "rusher_player_id", 15); out["ez"] = board(ta, "receiver_player_id", 15)
            pl = q[q.play_type.isin(["run", "pass"])]; g = pl.groupby(["posteam", "week"]).size(); tr = []
            for tm in sorted(pl.posteam.unique()):
                a = pl[pl.posteam == tm]; b = a[a.week > W - 3]
                if a.week.nunique() < 3 or b.week.nunique() < 2: continue
                tr.append([tm, r1(len(a) / a.week.nunique()), r1(len(b) / b.week.nunique()), r1(a.pass_oe.mean()), r1(b.pass_oe.mean())])
            out["teams"] = tr
        except Exception as e:      # the tab still works without these sections
            print(f"play-by-play sections skipped: {e}")
    # --- checks, then write ---
    if len(xfp_week) < 20 or len(xfp_season) < 20: sys.exit("too few players in the expected-points tables; nothing written")
    if any(v is None for row in xfp_week + xfp_season for v in row): sys.exit("a missing value in the expected-points tables; nothing written")
    ot = y2.get("through")
    if ot is not None and ot < W and "--stale-ok" not in flags:
        print(f"the Year 2 odds are only through week {ot} and this edition recaps week {W}; keeping the edition that is up. "
              f"The next run after the projections workflow publishes it (or pass --stale-ok)."); return
    rep = os.path.join(ROOT, "data/reports"); os.makedirs(rep, exist_ok=True); name = f"{season}-w{W + 1:02d}.json"
    old = os.path.join(rep, name)
    # (Dec 9 audit W-03) once an edition has odds through its own recap week, reruns keep them: the Year 2 file's player
    # rows pick up games from the week in progress (Thursday / Sunday) while its "through" still says the last finished
    # week, so a later rerun of this edition would count games from after its recap week
    if os.path.exists(old):
        try:
            prev = json.load(open(old))
            if prev.get("recap") == W and prev.get("odds_through") is not None and prev["odds_through"] >= W and "rookies" in prev and "live" in prev:
                out["rookies"], out["live"], out["odds_through"] = prev["rookies"], prev["live"], prev["odds_through"]
            if prev.get("recap") == W:   # (Dec 17) a same-week rerun keeps each riser's KTC value: no daily churn in the edition
                pk = {(m["n"], m["pos"]): m.get("ktc_sf") for m in prev.get("up") or []}
                for m in out["up"]:
                    if pk.get((m["n"], m["pos"])) is not None: m["ktc_sf"] = pk[(m["n"], m["pos"])]
                    elif (m["n"], m["pos"]) in pk: m.pop("ktc_sf", None)
        except Exception: pass
    if os.path.exists(old):                                                      # a rerun with nothing new leaves the file (and git) alone
        try:
            prev = json.load(open(old)); same = {k: v for k, v in prev.items() if k != "built"} == json.loads(json.dumps({k: v for k, v in out.items() if k != "built"}))
        except Exception: same = False
        if same: out["built"] = prev["built"]
    tmp = os.path.join(rep, name + ".tmp")
    with open(tmp, "w") as f: json.dump(out, f, separators=(",", ":"), allow_nan=False)
    json.load(open(tmp)); os.replace(tmp, os.path.join(rep, name))
    if os.environ.get("GITHUB_OUTPUT"):   # (Dec 9 audit W-12) the column step runs only after an edition is written
        with open(os.environ["GITHUB_OUTPUT"], "a") as f: f.write("wrote=true\n")
    eds = sorted(f for f in os.listdir(rep) if f[:4].isdigit() and f.endswith(".json") and not f.endswith(".article.json"))
    idx = [dict(file=f, season=int(f[:4]), week=int(f[6:8]), article=os.path.exists(os.path.join(rep, f[:-5] + ".article.json"))) for f in eds]
    with open(os.path.join(rep, "index.json"), "w") as f: json.dump(dict(editions=sorted(idx, key=lambda e: (-e["season"], -e["week"]))), f, separators=(",", ":"))
    print(f"wrote data/reports/{name}: recap week {W}; movers up {len(up)} down {len(down)}; rookies {len(rook_m)}; live {len(live_m)}; pbp sections {'yes' if 'i10' in out else 'no'}")


if __name__ == "__main__":
    main()
