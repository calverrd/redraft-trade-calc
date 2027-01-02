#!/usr/bin/env python3
"""A whole season projected step by step from past seasons alone (PLAN.md): his team's throws and runs, his share of them, what he does with each, his touchdowns, the games he plays. No draft price and no expert is in it.
Each season from the seasons before it. Known in August: last seasons' stats, Week 1's roster, starting quarterback and head coach, age, the NFL draft.
usage: RAW_DIR=~/dec22_raw ROSTERS=~/guide_lab/raw/rosters PICKS=~/draft_lab/raw/draft_picks.csv python3 season.py OUT.pkl [QB|RB|WR|TE ...] | --leak [QB|RB|WR|TE ...]      (one position takes 20 seconds)"""
import os, sys
import numpy as np, pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor as GB
from sklearn.linear_model import Ridge
H = os.path.expanduser; RAW, ROS, PICKS = (H(os.environ[k]) for k in ("RAW_DIR", "ROSTERS", "PICKS")); FIRST, LAST, FROM = 2012, 2025, 2014; POS = ("QB", "RB", "WR", "TE"); WEEKS = 15
MOVED = {"OAK": "LV", "SD": "LAC", "STL": "LA", "SL": "LA", "LAR": "LA", "JAC": "JAX", "ARZ": "ARI", "BLT": "BAL", "CLV": "CLE", "HST": "HOU"}
S = ["tgt", "rec", "cyd", "ctd", "car", "ryd", "rtd", "att", "pyd", "ptd", "int", "xrt", "xct", "ay"]
AGO = (1., .5, .25)          # how much a season one, two and three back counts in a man's rates. Hand-set before any run
SHRINK = dict(cr=40, ypt=60, ypc=80, ypa=200, intr=300, xtt=60, xtc=60, tdt=150, tdc=150, tdp=300)      # so many targets, carries or throws of the average man added to his own. The weekly build's (N352), touchdowns hand-set
SMALL = dict(max_iter=100, learning_rate=.05, max_leaf_nodes=6, min_samples_leaf=30, l2_regularization=5., random_state=7); LINE = 20.


def weeks(change=None):
    """every man's games, one row each, 2010 on (the first season the raw files here have)"""
    a = []
    for y in range(FIRST - 2, LAST + 1):
        d = pd.read_csv(f"{RAW}/stats_{y}.csv", low_memory=False); d = d[(d.season_type == "REG") & (d.week <= 18)]; e = pd.read_csv(f"{RAW}/ep_{y}.csv", low_memory=False)[["week", "player_id", "rec_touchdown_exp", "rush_touchdown_exp"]].dropna(subset=["week", "player_id"]).drop_duplicates(["week", "player_id"]) if os.path.exists(f"{RAW}/ep_{y}.csv") else pd.DataFrame(columns=["week", "player_id", "rec_touchdown_exp", "rush_touchdown_exp"])
        e["week"] = e.week.astype(int); e["player_id"] = e.player_id.astype(str); d["player_id"] = d.player_id.astype(str); a.append(d.merge(e, on=["week", "player_id"], how="left"))
    d = pd.concat(a, ignore_index=True).rename(columns={"targets": "tgt", "receptions": "rec", "receiving_yards": "cyd", "receiving_tds": "ctd", "carries": "car", "rushing_yards": "ryd", "rushing_tds": "rtd", "attempts": "att", "passing_yards": "pyd", "passing_tds": "ptd", "passing_interceptions": "int", "rec_touchdown_exp": "xrt", "rush_touchdown_exp": "xct", "receiving_air_yards": "ay"})
    d["team"] = d.team.replace(MOVED); d[S] = d[S].fillna(0).astype(float); d["ppr"] = d.fantasy_points_ppr.fillna(0); d = d[["season", "week", "player_id", "position", "team", "ppr"] + S]
    if change is not None: m = d.season >= change; d.loc[m, S + ["ppr"]] = d.loc[m, S + ["ppr"]] * 2 + 3
    return d


def tables(d):
    """season sums: each man's (with his team's in the games he played), his last six games, and each team's a game"""
    t = d.groupby(["season", "week", "team"], as_index=False)[S].sum(); d = d.merge(t[["season", "week", "team", "att", "car", "xrt", "xct"]].rename(columns={"att": "T_att", "car": "T_car", "xrt": "T_xrt", "xct": "T_xct"}), on=["season", "week", "team"]); d["on"] = (d[["tgt", "car", "att"]].sum(axis=1) > 0) | (d.ppr != 0); p = d[d.on].sort_values(["season", "week"])
    c = S + ["ppr", "T_att", "T_car", "T_xrt", "T_xct"]; g = p.groupby(["player_id", "season"]); M = g[c].sum(); M["g"] = g.size(); M["g15"] = p[p.week <= WEEKS].groupby(["player_id", "season"]).size(); M["team"] = g.team.last(); l = p.groupby(["player_id", "season"]).tail(6).groupby(["player_id", "season"])[["tgt", "car", "T_att", "T_car", "ppr"]].sum(); M["l_ts"], M["l_cs"] = l.tgt / l.T_att.clip(lower=1), l.car / l.T_car.clip(lower=1)
    M["g15"] = M.g15.fillna(0); M["ts"], M["cs"], M["as"] = M.tgt / M.T_att.clip(lower=1), M.car / M.T_car.clip(lower=1), M.att / M.T_att.clip(lower=1); M["xrs"], M["xcs"] = M.xrt / M.T_xrt.clip(lower=1), M.xct / M.T_xct.clip(lower=1); M["ppg"] = M.ppr / M.g
    w = t.groupby(["team", "season"]); W = w[S].mean(); W["ypa"] = W.pyd / W.att; W["ypc"] = W.ryd / W.car; return M, W


def who():
    """Week 1: who is on which team, at what position, how old, how long in the league, where he was drafted; the starter and the head coach"""
    a = []
    for y in range(FIRST, LAST + 1):
        r = pd.read_csv(f"{ROS}/rw_{y}.csv", low_memory=False); r = r[(r.game_type == "REG") & r.gsis_id.notna() & r.position.isin([*POS, "FB", "HB"])].drop_duplicates(["gsis_id", "week"]); r = r[r.week == r.week.min()].copy(); r["position"] = r.position.replace({"FB": "RB", "HB": "RB"}); a.append(pd.DataFrame(dict(season=y, player_id=r.gsis_id.values, pos=r.position.values, team=r.team.replace(MOVED).values, age=(pd.Timestamp(f"{y}-09-01") - pd.to_datetime(r.birth_date, errors="coerce")).dt.days.values / 365.25, exp=pd.to_numeric(r.years_exp, errors="coerce").values)))
    X = pd.concat(a, ignore_index=True); p = pd.read_csv(PICKS, low_memory=False)[["gsis_id", "pick"]].dropna().drop_duplicates("gsis_id"); X["pick"] = np.log(X.player_id.map(p.set_index("gsis_id").pick).fillna(280)); g = pd.read_csv(f"{RAW}/games.csv", low_memory=False); g = g[(g.game_type == "REG") & g.season.between(FIRST - 3, LAST)]
    C = pd.concat([pd.DataFrame(dict(season=g.season, week=g.week, team=g[f"{s}_team"].replace(MOVED), coach=g[f"{s}_coach"], qb=g[f"{s}_qb_id"], line=(g.total_line + k * g.spread_line) / 2)) for s, k in (("home", 1), ("away", -1))]).sort_values("week"); C1 = C.drop_duplicates(["season", "team"]); return X, C1, C


def frame(d):
    M, W = tables(d); X, C1, C = who(); X["player_id"] = X.player_id.astype(str)
    lag = {k: M[["ts", "cs", "as", "l_ts", "l_cs", "xrs", "xcs", "g", "ppg", "team", *S, "T_att", "T_car"]].reset_index().assign(season=lambda q: q.season + k).set_index(["player_id", "season"]) for k in (1, 2, 3)}; ix = pd.MultiIndex.from_frame(X[["player_id", "season"]]); L = {k: v.reindex(ix).reset_index(drop=True) for k, v in lag.items()}
    for k in (1, 2, 3):
        for c in ("ts", "cs", "as", "g", "ppg"): X[f"{c}{k}"] = L[k][c]
    for c in ("l_ts", "l_cs", "xrs", "xcs"): X[c] = L[1][c]
    X["was"] = L[1].team; X["moved"] = ((X.was != X.team) & X.was.notna()) * 1.0; sm = lambda c: sum(w * L[k][c].fillna(0) for k, w in zip((1, 2, 3), AGO)); n = sum(w * L[k].g.fillna(0) for k, w in zip((1, 2, 3), AGO)); X["n"] = n
    for a, top, bot in (("m_ts", "tgt", "T_att"), ("m_cs", "car", "T_car"), ("m_as", "att", "T_att")): X[a] = sm(top) / sm(bot).replace(0, np.nan)
    base = M[M.index.get_level_values(1) < FIRST].copy(); base["pos"] = d.drop_duplicates("player_id").set_index("player_id").position.reindex(base.index.get_level_values(0)).replace({"FB": "RB", "HB": "RB"}).values; b = base.groupby("pos")[S].sum()
    for r, top, bot in (("cr", "rec", "tgt"), ("ypt", "cyd", "tgt"), ("ypc", "ryd", "car"), ("ypa", "pyd", "att"), ("intr", "int", "att"), ("tdt", "ctd", "tgt"), ("tdc", "rtd", "car"), ("tdp", "ptd", "att")): av = X.pos.map(b[top] / b[bot].clip(lower=1)); X["r_" + r] = (sm(top) + SHRINK[r] * av) / (sm(bot) + SHRINK[r])
    X["depth"] = (sm("ay") + 30 * 8) / (sm("tgt") + 30)
    # the men around him: what left the team since last year, and what the others on Week 1's roster had last year, at his position and in all
    old = M.reset_index(); gone = old.merge(X[["player_id", "season", "team"]].assign(season=X.season - 1).rename(columns={"team": "next"}), on=["player_id", "season"], how="left"); gone = gone[(gone.next != gone.team)]; av = W.reset_index().set_index(["team", "season"]); g = gone.groupby(["team", "season"])[["tgt", "car"]].sum(); tot = d.groupby(["team", "season"])[["tgt", "car"]].sum()
    v = (g / tot).fillna(0).reset_index(); v["season"] += 1; X = X.merge(v.rename(columns={"tgt": "left_t", "car": "left_c"}), on=["team", "season"], how="left")
    for c, s in (("ts1", "t"), ("cs1", "c")):
        z = X[c].fillna(0); X[f"all_{s}"] = z.groupby([X.team, X.season]).transform("sum") - z; X[f"same_{s}"] = z.groupby([X.team, X.season, X.pos]).transform("sum") - z; X[f"rank_{s}"] = X[c].fillna(0).groupby([X.team, X.season, X.pos]).rank(ascending=False, method="min")
    X["young"] = X.assign(z=(X.exp == 0) * (5.7 - X.pick)).groupby(["team", "season", "pos"]).z.transform("sum") - (X.exp == 0) * (5.7 - X.pick)      # rookies picked early at his position
    # his team: last year and the two before, the coach's own teams, the starter
    T = C1[["season", "team", "coach", "qb", "line"]].reset_index(drop=True); R = ["att", "car", "ptd", "rtd", "ypa", "ypc"]; ly = lambda k: W[R].reset_index().assign(season=lambda q: q.season + k).set_index(["team", "season"]).reindex(pd.MultiIndex.from_frame(T[["team", "season"]])).reset_index(drop=True)
    for c in R: T[f"{c}1"], T[f"{c}2"] = ly(1)[c], (ly(1)[c].fillna(ly(2)[c]) + ly(2)[c].fillna(ly(1)[c]) + ly(3)[c].fillna(ly(1)[c])) / 3
    cw = C.merge(W[R].reset_index(), on=["season", "team"]).groupby(["coach", "season"])[R].mean().reset_index()
    for c in R: T[f"c_{c}"] = [q[(q.season < s) & (q.season >= s - 3)][c].mean() for s, q in ((s, cw[cw.coach == h]) for s, h in zip(T.season, T.coach))]; T[f"c_{c}"] = T[f"c_{c}"].fillna(T[f"{c}2"])
    was = T.set_index(["team", "season"]).coach; T["newc"] = [float(was.get((t, s - 1)) != h) if s > FIRST - 3 else 0. for t, s, h in zip(T.team, T.season, T.coach)]
    Q = X[X.pos == "QB"].set_index(["player_id", "season"]); q = Q.reindex(pd.MultiIndex.from_frame(T[["qb", "season"]])).reset_index(drop=True); T["q_ypa"], T["q_td"], T["q_run"], T["q_n"], T["q_int"] = q.r_ypa, q.r_tdp, q.m_cs, q.n, q.r_intr; T["newq"] = (q.moved.fillna(1) > 0) * 1.0
    for c in ("att", "car", "ptd", "rtd", "ypa"): T["y_" + c] = W[c].reindex(pd.MultiIndex.from_frame(T[["team", "season"]])).values
    return X, T[T.season >= FIRST].reset_index(drop=True), M


def walk(d, y, X, w=None, kind="both", on=None, loss="squared_error", first=FIRST + 1):
    o = pd.Series(np.nan, index=d.index); on = pd.Series(True, index=d.index) if on is None else on
    for s in range(first, LAST + 1):
        tr, te = d.index[(d.season < s) & on & y.notna()], d.index[d.season == s]; W = None if w is None else w[tr]; p = []; Z = X; X = [c for c in dict.fromkeys(Z) if d.loc[tr, c].nunique() > 1]      # an input with nothing in it yet (three seasons back, in the first year) sits out
        if kind != "line": p.append(GB(loss=loss, **SMALL).fit(d.loc[tr, X], y[tr], sample_weight=W).predict(d.loc[te, X]))
        if kind != "trees": m, sd = d.loc[tr, X].mean().fillna(0), d.loc[tr, X].std().replace(0, 1).fillna(1); f = lambda q: ((q[X].fillna(m) - m) / sd).clip(-4, 4); p.append(Ridge(LINE).fit(f(d.loc[tr]), y[tr], sample_weight=W).predict(f(d.loc[te])))
        o[te] = np.mean(p, axis=0); X = Z
    return o


def build(d, only=POS):
    X, T, M = frame(d); base = [c for c in T if c not in ("season", "team", "coach", "qb") and not c.startswith("y_")]
    for c in ("att", "car", "ptd", "rtd", "ypa"): T["t_" + c] = walk(T, T["y_" + c], base, kind="line")
    X = X.merge(T[["season", "team", "t_att", "t_car", "t_ptd", "t_rtd", "t_ypa", "q_ypa", "q_td", "q_run", "newq", "newc", "line"]], on=["season", "team"], how="left"); X = X.merge(T[["season", "team", "qb"]], on=["season", "team"], how="left"); X["starts"] = (X.player_id == X.qb) * 1.0; y = M.reindex(pd.MultiIndex.from_frame(X[["player_id", "season"]])).reset_index(drop=True); y["g15"] = y.g15.fillna(0); out = []
    for p in only:
        m = X.pos == p; d_ = X[m].copy(); Y = y[m.values].set_axis(d_.index); w = Y.g.fillna(0); on = w >= 3; qb = p == "QB"; P = pd.DataFrame(index=d_.index); me = ["age", "exp", "pick", "moved", "n", "g1", "g2", "g3", "ppg1", "ppg2", "newq", "newc", "depth", "line"]
        t_ = ["ts1", "ts2", "ts3", "m_ts", "l_ts", "xrs", "left_t", "all_t", "same_t", "rank_t", "young"]; c_ = ["cs1", "cs2", "cs3", "m_cs", "l_cs", "xcs", "left_c", "all_c", "same_c", "rank_c", "young", "q_run"]; a_ = ["as1", "as2", "m_as", "starts"]
        P["ts"] = 0. if qb else walk(d_, Y.ts, me + t_ + (["m_cs"] if p == "RB" else []), w, on=on).clip(lower=0); P["cs"] = walk(d_, Y.cs, me + c_ + (["starts", "m_as"] if qb else ["m_ts"] if p == "RB" else []), w, on=on).clip(lower=0) if p != "TE" else 0.; P["as"] = walk(d_, Y["as"], me + a_, w, on=on).clip(0, 1) if qb else 0.
        r = lambda top, bot, x: walk(d_, Y[top] / Y[bot].clip(lower=1), x, Y[bot].fillna(0), kind="line", on=Y[bot] > 0); z = pd.Series(0., index=d_.index); hz = ["age", "exp", "pick", "moved"]
        cr, ypt, tdt = (z, z, z) if qb else (r("rec", "tgt", ["r_cr", "depth", "q_ypa", "t_ypa", *hz]), r("cyd", "tgt", ["r_ypt", "r_cr", "depth", "q_ypa", "t_ypa", *hz]), r("ctd", "tgt", ["r_tdt", "xrs", "m_ts", "depth", "q_td", "t_ptd", *hz]))
        ypc, tdc = (z, z) if p == "TE" else (r("ryd", "car", ["r_ypc", "t_car", *hz]), r("rtd", "car", ["r_tdc", "xcs", "m_cs", "t_rtd", *hz])); ypa, tdp, intr = (r("pyd", "att", ["r_ypa", "t_ypa", *hz]), r("ptd", "att", ["r_tdp", "t_ptd", "r_ypa", *hz]), r("int", "att", ["r_intr", *hz])) if qb else (z, z, z)
        tg, ca, at = P.ts * d_.t_att, P.cs * d_.t_car, P["as"] * d_.t_att; P["steps"] = tg * (cr + .1 * ypt + 6 * tdt) + ca * (.1 * ypc + 6 * tdc) + at * (.04 * ypa + 4 * tdp - 2 * intr); P["games"] = walk(d_, Y.g15, ["age", "exp", "pick", "g1", "g2", "g3", "ppg1", "n", "moved", "rank_t", "rank_c", "starts"]).clip(0, 14.3); d_["steps"] = P.steps
        P["straight"] = walk(d_, Y.ppg, me + (a_ + ["r_ypa", "r_tdp", "m_cs", "t_ptd", "t_att"] if qb else t_ + c_ + ["r_ypt", "r_tdt", "t_att", "t_ptd", "q_ypa"]), w, on=on); out.append(d_[["player_id", "season", "pos", "team"]].join(P).assign(ppg=Y.ppg, g15=Y.g15))
    return pd.concat(out, ignore_index=True)


if __name__ == "__main__":
    if "--leak" in sys.argv:      # every stat from 2019 on changed: no projection up to 2019 may move, and 2020's must
        only = [x for x in sys.argv[2:] if x in POS] or POS; a, b = build(weeks(), only), build(weeks(2019), only); c = ["steps", "straight", "games"]; ch = (a[c] - b[c]).abs().max(axis=1) > 1e-9; e = int(ch[a.season <= 2019].sum()); n = a.season == 2020; print(f"2013-2019: {int((a.season <= 2019).sum())} rows, moved {e}; 2020: {int(ch[n].sum())} of {int(n.sum())} moved"); print("ok" if e == 0 and ch[n].mean() > .5 else "FAIL"); sys.exit(e > 0)
    o = build(weeks(), sys.argv[2:] or POS); o = o[o.season >= FROM]; o["own"] = (o.steps + o.straight) / 2; o.to_pickle(sys.argv[1]); q = o[(o.season <= 2019) & (o.g15 >= 4)]; print(len(o), "rows | 2015-2019, men with 4+ games:", ", ".join(f"{p} {len(g)}: correlation with points a game " + "/".join(f"{g[c].corr(g.ppg):.3f}" for c in ("steps", "straight", "own")) for p, g in q.groupby("pos")))
