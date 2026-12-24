"""The shown projection (Dec 22 2026): Sleeper and our number mixed, then a small learned correction. It can also take the expert consensus ranks;
that part is built and tested but switched off (build_proj.CONSENSUS_ON), the owner's call.

Why (scripts/backtests/stack_lab/PLAN.md): the page mixed ours and Sleeper with one fixed weight per position. On seasons this never saw,
2022-2025, squared error fell 0.14 against that blend (95% range -0.19 to -0.08, better in 4 of 4 seasons) and 0.16 in 2026 Weeks
1-15 (-0.32 to -0.01); start/sit pairs ordered right 57.1% against 56.8%. With the consensus ranks in: 0.28 (-0.38 to -0.17) and 0.32
(-0.51 to -0.12), pairs 56.8% against 56.2% (the pair counts differ because each comparison sets its own tiers).

  today    = Sleeper + BLEND x (ours - Sleeper)                                       (build_proj.py; Sleeper alone where we have no number)
  mixed    = today + WE x (consensus points - today)                                  (NUMBERS N177; = today with the consensus off or no rank;
                                                                                        consensus points = a curve on his position rank)
  shown    = mixed + (ridge + boosting) / 2, both fit to what "mixed" missed           (NUMBERS N176; only where we have a number of ours)

All in full PPR, QBs at -2 an interception. The page gets `delta` = shown - Sleeper and adds it to Sleeper's live number, so late news in
Sleeper's feed moves the shown number in full. The fitted numbers live in mix_model.json, written by
scripts/backtests/stack_lab/export_model.py (trained on 2018-2025, the exact model 2026 was checked with); refit each January.
Every function fails soft: no model, no feed or no ranks means fewer corrections, never a broken build.
"""
from __future__ import annotations

import json
import math
import os
from datetime import datetime, timezone

import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
MODEL = os.path.join(HERE, "mix_model.json")
MODEL_TEAM = os.path.join(HERE, "mix_model_team.json")   # (Dec 24 2026) the same form with team_context.py's inputs; build_proj.TEAM_ON picks it
POS = ["QB", "RB", "WR", "TE"]
LINE = {"s_rec_tgt": "rec_tgt", "s_rec": "rec", "s_rec_yd": "rec_yd", "s_rec_td": "rec_td", "s_rush_att": "rush_att", "s_rush_yd": "rush_yd",
        "s_rush_td": "rush_td", "s_pass_att": "pass_att", "s_pass_yd": "pass_yd", "s_pass_td": "pass_td", "s_int_": "pass_int"}


def load_model(path=MODEL):
    try:
        with open(path) as f:
            m = json.load(f)
        assert m["features"] and m["trees"] and set(m["ridge"]) == set(POS) and set(m["curve"]) == set(POS)
        return m
    except (OSError, ValueError, KeyError, AssertionError) as e:
        print(f"  mix: no usable model ({type(e).__name__}: {str(e)[:120]}); the page keeps the fixed-weight blend")
        return None


def consensus_points(model, pos, ecr):
    """Expected PPR points for a consensus position rank (average rank, 1 = first): a + b ln(r) + c r + d sqrt(r)."""
    if ecr is None or not np.isfinite(ecr) or ecr <= 0:
        return np.nan
    a, b, c, d = model["curve"][pos]
    return a + b * math.log(ecr) + c * ecr + d * math.sqrt(ecr)


def _trees(model, X):
    """The boosting part: plain decision trees, numpy only (no scikit-learn version to match)."""
    out = np.full(len(X), float(model["trees_base"]))
    for t in model["trees"]:
        f, th, ml, lt, rt, v = (np.asarray(a) for a in t)      # feature (-1 = leaf), threshold, missing goes left, left, right, value
        at = np.zeros(len(X), dtype=int)
        for _ in range(12):
            leaf = f[at] < 0
            if leaf.all():
                break
            x = X[np.arange(len(X)), np.where(leaf, 0, f[at])]
            left = np.where(np.isnan(x), ml[at].astype(bool), x <= th[at])
            at = np.where(leaf, at, np.where(left, lt[at], rt[at]))
        out += v[at]
    return out


OWN = ["sl", "oursf", "gap", "has_ours", *LINE, "ep", "epgap", "ecr_sd", "isQB", "isRB", "isWR"]   # made in shown(); every other input comes from the builder


def check_inputs(model, test):
    """(inputs the model expects from the builder that aren't columns of its frame, the ones there but blank for everyone, how many it expects).
    correction() fills a gap with the input's usual value, so a renamed column would change the number quietly."""
    need = [c for c in model["features"] if c not in OWN]
    return [c for c in need if c not in test.columns], [c for c in need if c in test.columns and pd.to_numeric(test[c], errors="coerce").isna().all()], len(need)


def correction(model, df):
    """df: one row a player with `position` and every column in model["features"] (missing allowed). Points to add to `mixed`."""
    F = model["features"]
    X = df.reindex(columns=F).apply(pd.to_numeric, errors="coerce").to_numpy(dtype=float)
    lin = np.zeros(len(df))
    for p in POS:
        m = (df.position == p).to_numpy()
        if not m.any():
            continue
        r = model["ridge"][p]
        ix = [F.index(c) for c in r["f"]]
        x = X[np.ix_(m, ix)]
        x = np.where(np.isnan(x), np.asarray(r["med"]), x)
        lin[m] = ((x - np.asarray(r["mu"])) / np.asarray(r["sd"])) @ np.asarray(r["b"]) + r["b0"]
    return (lin + _trees(model, X)) / 2


def sleeper_lines(feed):
    """{Sleeper id: {pos, sl (PPR, QBs at -2 an interception), s_* line parts}} from Sleeper's weekly projections."""
    out = {}
    for x in feed or []:
        st, pl = x.get("stats") or {}, x.get("player") or {}
        pos = pl.get("position")
        if pos not in POS or not x.get("player_id"):
            continue
        g = lambda k: float(st[k]) if st.get(k) is not None else np.nan
        sl = g("pts_ppr") - (0.0 if pos != "QB" or st.get("pass_int") is None else float(st["pass_int"]))
        if not np.isfinite(g("pts_ppr")) or g("pts_ppr") <= 0:
            continue
        r = {c: g(k) for c, k in LINE.items()}
        out[str(x["player_id"])] = {"pos": pos, "team": x.get("team") or "", "sl": sl, **{c: (v if c == "s_rec_tgt" or np.isfinite(v) else 0.0) for c, v in r.items()}}
    return out


def consensus(rows, week_key, season, week, sid_of, teams):
    """{Sleeper id: (average rank, spread)} for this week's games still to play. rows: fetch_fp_ecr.parse(). An older week's list (it turns over
    midweek) or a game already kicked off gives nothing."""
    if week_key != (season, week):
        return {}
    now, out = datetime.now(timezone.utc), {}
    for r in rows:
        if r["pos"] not in POS or r.get("ecr") is None or r.get("team") not in teams:
            continue
        if r.get("kickoff_utc") and datetime.fromisoformat(r["kickoff_utc"]) <= now:
            continue
        sid = sid_of.get(str(r.get("fp_id")))
        if sid:
            out[sid] = (float(r["ecr"]), float(r["sd"]) if r.get("sd") is not None else np.nan)
    return out


def shown(test, lines, ranks, model, blend):
    """One row a Sleeper player: sid, sleeper, today, consensus, mixed, shown, delta. test: this run's players with sleeper_id, position, proj
    and the builder's inputs; players Sleeper projects but we don't get the mix without the correction."""
    T = test[test.sleeper_id.map(lambda v: isinstance(v, str)) & test.proj.notna()].drop_duplicates("sleeper_id").set_index("sleeper_id")
    L = pd.DataFrame.from_dict(lines, orient="index")
    if L.empty:
        return pd.DataFrame(columns=["sid", "position", "sleeper", "today", "consensus", "mixed", "shown", "delta"])
    D = L.join(T.drop(columns=[c for c in L.columns if c in T.columns]), how="left")
    D["position"] = D.pos
    has = D.proj.notna()
    D["oursf"] = D.proj.where(has, D.sl)
    D["gap"], D["has_ours"] = D.oursf - D.sl, has.astype(float)
    D["today"] = D.sl + D.pos.map(blend).astype(float) * D.gap
    D["ecr"] = [ranks.get(s, (np.nan, np.nan))[0] for s in D.index]
    D["ecr_sd"] = [ranks.get(s, (np.nan, np.nan))[1] for s in D.index]
    D["ep"] = [consensus_points(model, p, e) for p, e in zip(D.pos, D.ecr)]
    D["epgap"] = D.ep - D.sl
    D["mixed"] = (D.today + model["we"] * (D.ep - D.today)).fillna(D.today)
    for p in POS[:3]:
        D[f"is{p}"] = (D.pos == p).astype(float)
    add = pd.Series(0.0, index=D.index)
    if has.any():
        add[has] = correction(model, D[has])
    D["shown"] = (D.mixed + add).clip(lower=0)
    out = D.assign(sid=D.index, sleeper=D.sl, consensus=D.ep, delta=D.shown - D.sl)
    out = out[np.isfinite(out.delta)]
    return out[["sid", "position", "sleeper", "today", "consensus", "mixed", "shown", "delta"]].reset_index(drop=True)
