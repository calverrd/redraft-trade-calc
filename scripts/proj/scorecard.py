#!/usr/bin/env python3
"""Live weekly projection scorecard -> data/proj-scorecard.json

Grades the frozen pre-kickoff snapshots in data/projlog/<season>-w<week>.json (written by build_proj.py on every
Tue / Thu / Sat / Sun run) against the week's real box scores, for our model, Sleeper, and the blend the site shows.

Leak-free rules:
  - Each team is graded from its LAST snapshot taken before its own kickoff (games.csv gameday + gametime, ET).
    Teams with no pre-kickoff snapshot that week are skipped (e.g. Week 13's Thursday game, played before the first
    snapshot existed).
  - "first" = the week's earliest snapshot (usually Tuesday) for the same players, to measure weekday vs closing
    lines on an identical pool.
  - Players marked Out / IR / Suspended / PUP in that snapshot are dropped; everyone else who recorded a stat line
    counts, including players hurt during the game.
  - A week is graded only once every scheduled game has a final score AND box-score rows for both teams.
  - Every run re-grades every completed week from scratch and overwrites the file, so late Monday-night stats and
    Mon-Wed stat corrections are picked up on the next run.
Metrics per position: MAE, RMSE, mean bias (projection - actual; positive = projected too high), start/sit (pairs
inside the weekly decision tiers, ranked by Sleeper: QB 8-16, RB 15-36, WR 20-48, TE 6-16), for PPR and, for QBs,
6-pt passing TDs. The blend matches the page: Sleeper + w x (ours - Sleeper), w per position from proj.json.

Top-down test (Dec 10 2026, patch 99; graded here only, nothing on the page uses it): each team's projected players
are scaled toward a team total from the betting line, target = TD_A + TD_B x implied team total (PPR points of all its
QB / RB / WR / TE; fitted on 2020-2025, Fable's lab, re-run here), new = ours x (target / team sum) ^ 0.5. The team sum
is that snapshot's projected players on the team, minus Sleeper's Out / IR / Sus / PUP / Doubtful. Lines are the run's
own (data/lines-log.csv, same run stamp); a snapshot without logged lines is left out. Three versions: "td" uses the
sum as is; "tdk" first multiplies it by TD_K, the share of a live-style projected set that actually plays (0.854,
2020-2025 lab, where about 3 players a team were projected and didn't play; Sleeper's statuses should remove some of
them live); "tdw" uses the median played share of the season's earlier graded weeks instead (TD_K until there is one).
Each week reports its own played share (what the players who played were projected, over the team sum). Backtest (walk-forward 2022-26, our half only): sum over players who played -0.028 MAE, 5 of 5 seasons, ranks
starters better (0.409 -> 0.424); live-style sum with TD_K -0.016 (4 of 5); without it the scaling projects everyone
about 0.6 low, which flatters MAE and is wrong.

Top-down on the blend (Dec 11 2026, patch 112; graded here only, nothing on the page uses it). Fable's fresh-eyes
projections lab found the betting-line step works better on the number the page shows than on our half, and in two
groups per team: run (RBs) and pass (QB / WR / TE). For each snapshot, team and group: target = a + b x implied team
total + c x team spread (positive = favoured), fit on the group's actual PPR (every QB / RB / WR / TE stat line) in
regular-season games TDG_FIRST..season-1, re-fit each season from the raw stats; sum = the page's number (the blend, or
the one source that has him) for every projected player in the group, minus Out / IR / Sus / PUP / Doubtful; new =
blend x (target / (sum x k)) ^ 0.5. Two versions: "tdg" k = the median played share of a live-style projected set
(TDG_K, run 1.0 / pass 0.97, the lab's), "tdgm" k = the ratio of totals (TDG_KM, 0.971 / 0.957), which keeps the
average where the blend has it. Backtest (walk-forward 2022-25, the blend on Sleeper's archived projections, re-run
here from Fable's lab): miss 4.586 -> tdg 4.559 (4 of 4 seasons), start/sit 56.89% -> 57.41%, bias -0.16 -> -0.23;
tdgm 4.569, bias -0.15. Each week also reports the played share per group (what the players who played were projected,
over the group sum), the live analog of k.

Usage: python scripts/proj/scorecard.py RAW_DIR DATA_DIR   (RAW_DIR = build_proj.py's download folder)
"""
from __future__ import annotations

import glob
import json
import os
import sys
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd

RAW, DATA = sys.argv[1], sys.argv[2]
TIERS = {"QB": (8, 16), "RB": (15, 36), "WR": (20, 48), "TE": (6, 16)}   # NUMBERS.md N14: no reason on record (R9)
OUT_ST = ("Out", "IR", "Sus", "PUP", "Suspended")
TD_A, TD_B, TD_K, TD_POW = 25.7, 2.63, 0.854, 0.5   # top-down test (see the docstring)
TDG_FIRST, TDG_K, TDG_KM = 2020, {"run": 1.0, "pass": 0.97}, {"run": 0.971, "pass": 0.957}   # top-down on the blend
_TDG = {}


def tdg_coef(games, season):
    """{"run" | "pass": (a, b, c)} fit on TDG_FIRST..season-1, or None when a season's raw stats are missing."""
    if season in _TDG:
        return _TDG[season]
    parts = []
    for y in range(TDG_FIRST, season):
        f = os.path.join(RAW, f"stats_{y}.csv")
        if not os.path.exists(f):
            _TDG[season] = None
            return None
        st = pd.read_csv(f, low_memory=False)
        if "season_type" in st.columns:
            st = st[st.season_type == "REG"]
        tcol = "team" if "team" in st.columns else "recent_team"
        st = st[st.position.isin(list(TIERS))]
        parts.append(pd.DataFrame({"season": y, "week": st.week, "team": st[tcol].astype(str), "grp": np.where(st.position == "RB", "run", "pass"),
                                   "act": pd.to_numeric(st.fantasy_points_ppr, errors="coerce").fillna(0)}))
    act = pd.concat(parts).groupby(["season", "week", "team", "grp"]).act.sum().reset_index()
    g = games[(games.game_type == "REG") & games.season.between(TDG_FIRST, season - 1)].dropna(subset=["spread_line", "total_line"])
    ln = pd.concat([pd.DataFrame({"season": g.season, "week": g.week, "team": g.home_team, "spr": g.spread_line, "tot": g.total_line}),
                    pd.DataFrame({"season": g.season, "week": g.week, "team": g.away_team, "spr": -g.spread_line, "tot": g.total_line})])
    a = act.merge(ln.assign(imp=(ln.tot + ln.spr) / 2), on=["season", "week", "team"])
    out = {}
    for grp in ("run", "pass"):
        t = a[a.grp == grp]
        out[grp] = tuple(float(x) for x in np.linalg.lstsq(np.c_[np.ones(len(t)), t[["imp", "spr"]].values], t.act.values, rcond=None)[0])
    _TDG[season] = out
    return out


def page_num(r, w):
    """The page's PPR number for a snapshot row: the blend, or the one source that has him."""
    if r[0] is not None and r[2] is not None:
        return float(r[2]) + float(w.get(r[6], 0)) * (float(r[0]) - float(r[2]))
    return float(r[0]) if r[0] is not None else (float(r[2]) if r[2] is not None else None)


def tdg_sums(snaps, lines, season, week, w, coef):
    """{(run, team, group): (target, group sum)} for every snapshot with logged lines."""
    out = {}
    for s in snaps:
        ln = lines[(lines.run == s["run"]) & (lines.season == season) & (lines.week == week)]
        imp, spr = {}, {}
        for r in ln.itertuples():
            if pd.isna(r.total_line) or pd.isna(r.spread_line):
                continue
            imp[r.home_team], spr[r.home_team] = (r.total_line + r.spread_line) / 2, r.spread_line
            imp[r.away_team], spr[r.away_team] = (r.total_line - r.spread_line) / 2, -r.spread_line
        tot = {}
        for r in s["p"].values():
            if not r[5] or r[6] not in TIERS or str(r[4]).startswith(OUT_ST + ("Doubtful",)):
                continue
            v = page_num(r, w)
            if v is not None:
                k = (r[5], "run" if r[6] == "RB" else "pass"); tot[k] = tot.get(k, 0.0) + v
        for (tm, grp), sm in tot.items():
            if tm in imp and sm > 0:
                a, b, c = coef[grp]
                tg = a + b * imp[tm] + c * spr[tm]
                if tg > 0:   # (Gemini, patch 112 review) a target at or below zero can't be scaled toward
                    out[(s["run"], tm, grp)] = (tg, sm)
    return out


def td_factors(snaps, lines, season, week):
    """{(run, team): (factor as is, factor with TD_K, team sum, target)} for every snapshot with logged lines."""
    out = {}
    for s in snaps:
        ln = lines[(lines.run == s["run"]) & (lines.season == season) & (lines.week == week)]
        if ln.empty:
            continue
        imp = {}
        for r in ln.itertuples():
            if pd.isna(r.total_line) or pd.isna(r.spread_line):
                continue
            imp[r.home_team] = (r.total_line + r.spread_line) / 2   # nflverse: positive spread_line = home favoured
            imp[r.away_team] = (r.total_line - r.spread_line) / 2
        tot = {}
        for r in s["p"].values():
            if r[0] is None or not r[5] or r[6] not in TIERS or str(r[4]).startswith(OUT_ST + ("Doubtful",)):
                continue
            tot[r[5]] = tot.get(r[5], 0.0) + float(r[0])
        for tm, sm in tot.items():
            if tm in imp and sm > 0:
                tg = TD_A + TD_B * imp[tm]
                out[(s["run"], tm)] = ((tg / sm) ** TD_POW, (tg / (sm * TD_K)) ** TD_POW, sm, tg)
    return out
ET = ZoneInfo("America/New_York")


def kickoffs(games, season, week):
    g = games[(games.season == season) & (games.week == week) & (games.game_type == "REG")]
    ko = {}
    done = len(g) > 0 and g.home_score.notna().all()
    for r in g.itertuples():
        try:   # (Dec 2026 audit) a TBD / missing kickoff (Week 18 flex) skips that game instead of failing the run
            t = datetime.strptime(f"{r.gameday} {r.gametime}", "%Y-%m-%d %H:%M").replace(tzinfo=ET).astimezone(timezone.utc)
        except (TypeError, ValueError):
            continue   # its teams have no kickoff, so they land in teams_skipped (same as kdst_log.py)
        ko[r.home_team] = ko[r.away_team] = t
    return ko, done, set(g.home_team) | set(g.away_team)


def grade(df, cols):
    """df: rows with pos, actual, and projection columns; returns metrics per position + ALL."""
    out = {}
    for pos in ["QB", "RB", "WR", "TE", "ALL"]:
        g = df if pos == "ALL" else df[df.pos == pos]
        if g.empty:
            continue
        m = {"n": int(len(g))}
        for c in cols:
            e = g[c] - g.actual
            m[c] = {"mae": round(float(e.abs().mean()), 3), "rmse": round(float(np.sqrt((e ** 2).mean())), 3), "bias": round(float(e.mean()), 3)}
        if pos != "ALL":
            lo, hi = TIERS[pos]
            t = g.sort_values("sleeper", ascending=False).iloc[lo - 1:hi]
            y = t.actual.to_numpy(); iu = np.triu_indices(len(t), 1); dy = (y[:, None] - y[None, :])[iu]
            for c in cols:
                q = t[c].to_numpy(); dq = (q[:, None] - q[None, :])[iu]; ok = (dy != 0) & (dq != 0)
                m[c]["ss"] = round(float(((dy > 0) == (dq > 0))[ok].mean()), 3) if ok.any() else None
                m[c]["ss_n"] = int(ok.sum())
        out[pos] = m
    return out


def main():
    games = pd.read_csv(os.path.join(RAW, "games.csv"), low_memory=False)
    ids = pd.read_csv(os.path.join(RAW, "db_playerids.csv"), low_memory=False)[["gsis_id", "sleeper_id"]].dropna()
    ids["sleeper_id"] = pd.to_numeric(ids.sleeper_id, errors="coerce")
    ids = ids[ids.sleeper_id.notna()]   # (Dec 2026 audit) non-numeric ids dropped before mapping (they mapped to NaN)
    g2s = dict(zip(ids.gsis_id.astype(str), ids.sleeper_id.astype(int).astype(str)))
    weeks = {}
    lp = os.path.join(DATA, "lines-log.csv")
    lines = pd.read_csv(lp) if os.path.exists(lp) else pd.DataFrame(columns=["run", "season", "week", "home_team", "away_team", "spread_line", "total_line"])
    kseen = {}   # season -> played shares of graded weeks so far (files are read in week order)
    for f in sorted(glob.glob(os.path.join(DATA, "projlog", "*.json"))):
        if f.endswith("-kdst.json"):   # (Dec 2026 audit) K / D/ST snapshots share the folder; kdst_log.py grades those
            continue
        log = json.load(open(f))
        if "blend" not in log:
            continue
        season, week, w = int(log["season"]), int(log["week"]), log["blend"]
        ko, done, teams = kickoffs(games, season, week)
        sf = os.path.join(RAW, f"stats_{season}.csv")
        if not done or not os.path.exists(sf):
            weeks[f"{season}-{week}"] = {"season": season, "week": week, "status": "waiting for final scores"}
            continue
        st = pd.read_csv(sf, low_memory=False)
        st = st[(st.week == week) & (st.season_type == "REG")] if "season_type" in st.columns else st[st.week == week]
        tcol = "team" if "team" in st.columns else "recent_team"
        if not teams <= set(st[tcol].astype(str)):
            weeks[f"{season}-{week}"] = {"season": season, "week": week, "status": "box scores incomplete"}
            continue
        num = lambda c: pd.to_numeric(st[c], errors="coerce").fillna(0) if c in st.columns else 0
        st = st.assign(ppr=num("fantasy_points_ppr"),
                       qb6=num("passing_yards") * 0.04 + num("passing_tds") * 6 - num("passing_interceptions") * 4 + num("rushing_yards") * 0.1
                       + num("rushing_tds") * 6 - 2 * (num("rushing_fumbles_lost") + num("receiving_fumbles_lost") + num("sack_fumbles_lost")))
        act = {g2s[str(p)]: (a, b) for p, a, b in zip(st.player_id, st.ppr, st.qb6) if str(p) in g2s}
        snaps = sorted(log["snaps"], key=lambda s: s["run"])
        runs = [datetime.strptime(s["run"], "%Y-%m-%dT%H:%MZ").replace(tzinfo=timezone.utc) for s in snaps]
        TDF = td_factors(snaps, lines, season, week)
        tcoef = tdg_coef(games, season)
        TDG = tdg_sums(snaps, lines, season, week, w, tcoef) if tcoef else {}
        kw = float(np.median(kseen[season])) if kseen.get(season) else TD_K
        rows = []
        for sid, (a_ppr, a_qb6) in act.items():
            # final = last snapshot before this player's team kicked off; first = the week's earliest snapshot
            row = None
            for s, t in zip(snaps, runs):
                r = s["p"].get(sid)
                if r is None:
                    continue
                tm = r[5]
                if tm and tm in ko and t < ko[tm]:
                    row = (r, s["run"])
            first = next((s["p"][sid] for s, t in zip(snaps, runs) if sid in s["p"] and s["p"][sid][5] in ko and t < ko[s["p"][sid][5]]), None)
            if row is None or first is None:
                continue
            r, run = row
            if r[0] is None or r[2] is None or str(r[4]).startswith(OUT_ST) or r[6] not in TIERS:
                continue
            pos, wt = r[6], float(w.get(r[6], 0))
            rec = dict(sid=sid, pos=pos, tm=r[5], actual=a_ppr, ours=r[0], sleeper=r[2], blend=r[2] + wt * (r[0] - r[2]), run=run)
            f0 = first
            if f0[0] is not None and f0[2] is not None:
                rec.update(ours_first=f0[0], sleeper_first=f0[2], blend_first=f0[2] + wt * (f0[0] - f0[2]))
            if pos == "QB" and r[1] is not None and r[3] is not None:
                rec.update(actual6=a_qb6, ours6=r[1], sleeper6=r[3], blend6=r[3] + wt * (r[1] - r[3]))
            fx = TDF.get((run, r[5]))
            if fx:   # top-down test: ours scaled, then blended the same way as the page
                o1, o2, o3 = r[0] * fx[0], r[0] * fx[1], r[0] * (fx[3] / (fx[2] * kw)) ** TD_POW
                rec.update(ours_td=o1, blend_td=r[2] + wt * (o1 - r[2]), ours_tdk=o2, blend_tdk=r[2] + wt * (o2 - r[2]),
                           ours_tdw=o3, blend_tdw=r[2] + wt * (o3 - r[2]))
            gx = TDG.get((run, r[5], "run" if pos == "RB" else "pass"))
            if gx:   # top-down on the blend (patch 112): the page's number scaled toward its run / pass group's line target
                grp = "run" if pos == "RB" else "pass"
                rec.update(grp=grp, blend_tdg=rec["blend"] * (gx[0] / (gx[1] * TDG_K[grp])) ** 0.5, blend_tdgm=rec["blend"] * (gx[0] / (gx[1] * TDG_KM[grp])) ** 0.5)
            rows.append(rec)
        df = pd.DataFrame(rows)
        if df.empty:
            weeks[f"{season}-{week}"] = {"season": season, "week": week, "status": "no graded players"}
            continue
        wk = {"season": season, "week": week, "status": "graded", "players": int(len(df)),
              "teams_skipped": sorted(teams - set(df.tm)),
              "final": grade(df, ["ours", "sleeper", "blend"])}
        fd = df.dropna(subset=["ours_first"])
        if len(fd) and len(snaps) > 1:
            wk["first_vs_final"] = {"first_run": snaps[0]["run"], "n": int(len(fd)),
                                    "first": grade(fd.assign(ours=fd.ours_first, sleeper=fd.sleeper_first, blend=fd.blend_first), ["ours", "sleeper", "blend"]),
                                    "final": grade(fd, ["ours", "sleeper", "blend"])}
        t = df.dropna(subset=["ours_td"]) if "ours_td" in df.columns else pd.DataFrame()
        if len(t):   # same players for every column; diagnostics: the team sum vs what the players who played were projected
            used = {(rr, tm) for rr, tm in zip(t.run, t.tm)}
            played = t.groupby(["run", "tm"]).ours.sum()
            sh = [played[k] / TDF[k][2] for k in used if k in played.index and TDF[k][2] > 0]
            # (Dec 10, Fable R19-13) graded teams the test had to leave out: no logged lines for their snapshot's run, or no
            # line posted for their game at that run. A Doubtful player is left out of the team sum (he usually sits) but is
            # still scaled and graded if he plays, like everyone else
            missing = sorted({tm for rr, tm in zip(df.run, df.tm) if (rr, tm) not in TDF})
            wk["top_down_test"] = {"n": int(len(t)), "teams": len(used), "teams_missing": missing, "k": TD_K, "k_week": round(kw, 3), "a": TD_A, "b": TD_B,
                                   "power": TD_POW, "played_share": round(float(np.median(sh)), 3) if sh else None,
                                   "factor": round(float(np.median([TDF[k][0] for k in used])), 3),
                                   "final": grade(t, ["ours", "ours_td", "ours_tdk", "ours_tdw", "sleeper", "blend", "blend_td", "blend_tdk", "blend_tdw"])}
            if sh:
                kseen.setdefault(season, []).append(float(np.median(sh)))
        t = df.dropna(subset=["blend_tdg"]) if "blend_tdg" in df.columns else pd.DataFrame()
        if len(t):   # same players for every column; played share per group = what the players who played were projected / group sum
            used = {(rr, tm, g) for rr, tm, g in zip(t.run, t.tm, t.grp)}
            # every snapshot player in the group sum who recorded a stat line (one-source players too, as in the lab)
            pl, byrun = {}, {sn["run"]: sn["p"] for sn in snaps}
            for (rr, tm, g) in used:
                pl[(rr, tm, g)] = sum(page_num(x, w) or 0.0 for sid, x in byrun[rr].items() if sid in act and x[5] == tm and x[6] in TIERS
                                      and ("run" if x[6] == "RB" else "pass") == g and not str(x[4]).startswith(OUT_ST + ("Doubtful",)))
            sh = {g: [pl[k] / TDG[k][1] for k in used if k[2] == g] for g in ("run", "pass")}
            wk["top_down_blend_test"] = {"n": int(len(t)), "teams": len({(rr, tm) for rr, tm, _ in used}),
                                         "teams_missing": sorted({tm for rr, tm, g in zip(df.run, df.tm, np.where(df.pos == "RB", "run", "pass")) if (rr, tm, g) not in TDG}),
                                         "coef": {g: [round(x, 4) for x in tcoef[g]] for g in tcoef}, "fit": f"{TDG_FIRST}-{season - 1}", "k": TDG_K, "k_totals": TDG_KM, "power": 0.5,
                                         "played_share": {g: round(float(np.median(v)), 3) for g, v in sh.items() if v},
                                         "factor": {g: round(float(np.median([(TDG[k][0] / (TDG[k][1] * TDG_K[g])) ** 0.5 for k in used if k[2] == g])), 3) for g in ("run", "pass") if any(k[2] == g for k in used)},
                                         "final": grade(t, ["sleeper", "blend", "blend_tdg", "blend_tdgm"])}
        elif tcoef is None:
            wk["top_down_blend_test"] = {"status": f"raw stats {TDG_FIRST}-{season - 1} not all present"}
        q = df.dropna(subset=["ours6"]) if "ours6" in df.columns else pd.DataFrame()
        if len(q):
            wk["qb_6pt"] = grade(q.assign(actual=q.actual6, ours=q.ours6, sleeper=q.sleeper6, blend=q.blend6), ["ours", "sleeper", "blend"])["QB"]
        weeks[f"{season}-{week}"] = wk
    out = {"updated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "note": __doc__.split("\n\n")[1], "weeks": weeks}
    path = os.path.join(DATA, "proj-scorecard.json"); tmp = path + ".tmp"   # (Dec 17, Batch A) temp -> re-read -> replace
    with open(tmp, "w") as f:
        json.dump(out, f, separators=(",", ":"), allow_nan=False)
    with open(tmp) as f:
        json.load(f)
    os.replace(tmp, path)
    print(f"scorecard: {sum(1 for v in weeks.values() if v.get('status') == 'graded')} graded week(s), {len(weeks)} logged")


if __name__ == "__main__":
    main()
