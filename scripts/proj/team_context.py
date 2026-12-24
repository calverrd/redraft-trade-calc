"""Team context for the shown projection (Dec 24 2026): the inputs mix.py's correction reads besides the builder's own. Sleeper projects players one at a time; these say
whether his team's numbers add up, which teammates are out or back, who his QB is, and the rest days on each side. Lab: scripts/backtests/dec24_day (PLAN.md, part W): on
2022-2025, seasons it never saw, squared error against the number before it -0.17 (95% range -0.21 to -0.12), better in 4 of 4.

The lab and the live build call the same functions, so a past week and this week get their inputs the same way. Nothing here reads who ended up playing the week it describes.
  teammates()  the target / carry share his missing teammates normally hold: now, over his own last 4 games, and the difference (a teammate back = negative)
  sums()       Sleeper's feed added up by team against the betting line and against itself, his share of it, his place at his position, the QB against this team's QBs so far
  rest()       days since the last game, his team's and the opponent's
"""
from __future__ import annotations

import numpy as np
import pandas as pd

MATES = ["mt_now_t", "mt_now_r", "mt_was_t", "mt_was_r", "mt_d_t", "mt_d_r", "mt_d_pos"]
SUMS = ["c_tdgap", "c_ygap", "c_ptdgap", "tm_td", "tm_py", "tm_sl", "c_tsh", "c_rsh", "c_ssh", "c_tshd", "c_rshd"]
GROUP = ["prk", "pgrp"]
QBF = ["same", "qb_d", "qb_sl"]
REST = ["rest", "opp_rest"]
NEW = MATES + SUMS + GROUP + QBF + REST
TEAM = {"OAK": "LV", "SD": "LAC", "STL": "LA", "SL": "LA", "LAR": "LA", "JAC": "JAX", "ARZ": "ARI", "BLT": "BAL", "CLV": "CLE", "HST": "HOU"}   # any feed's code -> nflverse's
OFF_ROSTER = {"CUT", "UFA", "RFA", "RET", "TRD", "TRC", "TRT", "NWT", "DEV"}          # weekly-roster statuses: not on the active roster or a reserve list
RESERVE = {"RES", "PUP", "NFI", "SUS", "EXE", "NON", "RSN", "RSR"}                      # on a reserve list: can't play this week
PULL = 2.0      # games of zero share added to a teammate's average, so one big game isn't his "normal" share (NUMBERS N221)
LAST = 4        # his own last games that "was" averages over, the builder's own short window (NUMBERS N2)
TD_PTS = 6.9    # points a team scores per projected touchdown, its kick included (NUMBERS N222)
REST_CAP = (4, 15)   # days: Sunday to Thursday, and a bye (NUMBERS N223)
PARTS = ["rec_tgt", "rec_yd", "rec_td", "rush_att", "rush_td", "pass_yd", "pass_td"]   # what sums() needs of Sleeper's line


def teammates(rows, stat, played, roster, out):
    """rows: player_id, season, week, team, position, the players to describe. stat: one row a player-game (player_id, season, week, team, position, tsh, rsh).
    played: {(season, team, week): set of ids on the field}. roster: {(season, team, week): ids on it}. out: set of (season, week, id) who can't play that week.
    Returns rows' index with MATES."""
    st = {k: d for k, d in stat[stat.position.isin(["RB", "WR", "TE"])].groupby(["season", "team"])}
    weeks = {}
    for s, t, w in played:
        weeks.setdefault((s, t), []).append(w)
    got = {}
    for (s, t), d in rows.groupby(["season", "team"]):
        q = st.get((s, t)); wk = sorted(weeks.get((s, t), []))
        for w in sorted(d.week.unique()):
            r = d[d.week == w]
            z = q[q.week < w] if q is not None else None
            if z is None or not len(z) or not wk:     # his team hasn't played yet: nobody is missing
                got.update({i: (0.0,) * 7 for i in r.index}); continue
            a = z.groupby("player_id").agg(t=("tsh", "sum"), r=("rsh", "sum"), n=("tsh", "size"), pos=("position", "last"))
            T, R = (a.t / (a.n + PULL)).to_dict(), (a.r / (a.n + PULL)).to_dict(); P = a.pos.to_dict()
            on = roster.get((s, t, w), set()) | roster.get((s, t, w - 1), set())
            mates = [p for p in T if p in on]; now = [p for p in mates if (s, w, p) in out]
            past = [u for u in wk if u < w]; gone = {u: [p for p in mates if p not in played[(s, t, u)]] for u in past}
            for x in r.itertuples():
                me = x.player_id; mine = [u for u in past if me in played[(s, t, u)]][-LAST:]
                tot = lambda D, L, pos=None: sum(D[p] for p in L if p != me and (pos is None or P[p] == pos))
                n_t, n_r = tot(T, now), tot(R, now)
                w_t = float(np.mean([tot(T, gone[u]) for u in mine])) if mine else n_t
                w_r = float(np.mean([tot(R, gone[u]) for u in mine])) if mine else n_r
                D = R if x.position == "RB" else T
                w_p = float(np.mean([tot(D, gone[u], x.position) for u in mine])) if mine else 0.0
                got[x.Index] = (n_t, n_r, w_t, w_r, n_t - w_t, n_r - w_r, tot(D, now, x.position) - w_p)
    return pd.DataFrame.from_dict(got, orient="index", columns=MATES).reindex(rows.index)


def sums(rows, feed, qbs=None):
    """rows: season, week, sid, opp, sl, rec_tgt, rush_att, implied_team_total, target_share_l4, carry_share_l4 (nflverse team codes). feed: season, week, sid, pos, team, sl and PARTS for
    every player Sleeper projects. qbs: each team's top projected QB of earlier weeks (season, week, team, sid, sl), for a feed that holds one week; None takes them from the feed.
    Returns rows' index with SUMS, GROUP and QBF."""
    K = ["season", "week", "team"]; S = feed.copy(); S["team"] = S.team.replace(TEAM); S["pos"] = S.pos.replace({"FB": "RB"}); S[PARTS] = S[PARTS].fillna(0.0); S["td"] = S.rush_td + S.rec_td
    T = S.groupby(K).agg(tm_td=("td", "sum"), tm_tgt=("rec_tgt", "sum"), tm_ry=("rec_yd", "sum"), tm_py=("pass_yd", "sum"), tm_ru=("rush_att", "sum"), tm_ptd=("pass_td", "sum"), tm_rtd=("rec_td", "sum"), tm_sl=("sl", "sum")).reset_index()
    g = S.groupby(K + ["pos"]).sl; S["prk"], S["pgrp"] = g.rank(ascending=False, method="first"), g.transform("sum") - S.sl
    q = top_qbs(S)
    if qbs is not None and len(qbs):
        q = pd.concat([qbs[K + ["sid", "sl"]], q]).drop_duplicates(K, keep="last")
    q = q.sort_values(["team", "season", "week"]); h = q.groupby(["team", "season"]); prev = h.sid.shift(1)
    q["same"] = (prev.isna() | (prev == q.sid)).astype(float); q["qb_d"] = (q.sl - h.sl.transform(lambda x: x.shift(1).expanding().mean())).fillna(0.0); q["qb_sl"] = q.sl
    G = rows.reset_index(names="_i").merge(S[["season", "week", "sid", "team", "prk", "pgrp"]].rename(columns={"team": "_tm"}).drop_duplicates(["season", "week", "sid"]), on=["season", "week", "sid"], how="left")
    G = G.merge(T.rename(columns={"team": "_tm"}), on=["season", "week", "_tm"], how="left").merge(q[K + QBF].rename(columns={"team": "_tm"}), on=["season", "week", "_tm"], how="left")
    G["c_tdgap"] = G.implied_team_total - TD_PTS * G.tm_td; G["c_ygap"] = G.tm_py - G.tm_ry; G["c_ptdgap"] = G.tm_ptd - G.tm_rtd
    for a, b, c in (("c_tsh", "rec_tgt", "tm_tgt"), ("c_rsh", "rush_att", "tm_ru"), ("c_ssh", "sl", "tm_sl")):
        G[a] = (G[b].fillna(0) / G[c].replace(0, np.nan)).fillna(0.0)
    G["c_tshd"] = G.c_tsh - G.target_share_l4.fillna(G.c_tsh); G["c_rshd"] = G.c_rsh - G.carry_share_l4.fillna(G.c_rsh)
    return G.set_index("_i")[SUMS + GROUP + QBF].reindex(rows.index)


def feed_rows(feed, season, week):
    """Sleeper's weekly projections (its raw list) as sums() wants them: season, week, sid, pos, team, sl (PPR, QBs at -2 an interception, as mix.sleeper_lines) and PARTS"""
    rows = []
    for x in feed or []:
        st, pl = x.get("stats") or {}, x.get("player") or {}; pos = pl.get("position"); v = st.get("pts_ppr")
        if pos not in ("QB", "RB", "WR", "TE", "FB") or not x.get("player_id") or not x.get("team") or v is None or not float(v) > 0:
            continue
        rows.append((season, week, str(x["player_id"]), pos, TEAM.get(x["team"], x["team"]), float(v) - (float(st.get("pass_int") or 0) if pos == "QB" else 0.0), *(float(st.get(c) or 0) for c in PARTS)))
    return pd.DataFrame(rows, columns=["season", "week", "sid", "pos", "team", "sl", *PARTS]).drop_duplicates("sid")


def top_qbs(feed):
    """each team-week's highest-projected QB: season, week, team, sid, sl"""
    q = feed[feed.pos == "QB"].sort_values("sl", ascending=False, kind="stable").drop_duplicates(["season", "week", "team"])
    return q[["season", "week", "team", "sid", "sl"]].copy()


def rest(rows, games):
    """rows: season, week, team (nflverse codes). games: nflverse's schedule. Days since each side's last game, held to 4-15."""
    g = games[games.game_type == "REG"] if "game_type" in games else games
    h = pd.concat([g[["season", "week", "home_team", "home_rest", "away_rest"]].set_axis(["season", "week", "team", *REST], axis=1), g[["season", "week", "away_team", "away_rest", "home_rest"]].set_axis(["season", "week", "team", *REST], axis=1)])
    h["team"] = h.team.replace(TEAM); h[REST] = h[REST].apply(pd.to_numeric, errors="coerce").clip(*REST_CAP)
    return rows.reset_index(names="_i").merge(h.drop_duplicates(["season", "week", "team"]), on=["season", "week", "team"], how="left").set_index("_i")[REST].reindex(rows.index)


def rosters(ro):
    """nflverse weekly rosters -> (roster for teammates(), {(season, week, id)} on a reserve list)"""
    ro = ro.dropna(subset=["gsis_id"]); t = ro.team.replace(TEAM); on, res = {}, set()
    for s, tm, w, g, x in zip(ro.season, t, ro.week, ro.gsis_id, ro.status):
        if x not in OFF_ROSTER: on.setdefault((int(s), tm, int(w)), set()).add(g)
        if x in RESERVE: res.add((int(s), int(w), g))
    return on, res
