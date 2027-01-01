"""J128, PLAN.md: does the crowd on the wire know something our Tuesday number doesn't. One run.

Usage: python3 lab.py CLAIMS.json PROJ.pkl DATA_DIR PLAYERS.json [--count | --selftest]        (faab_bids/collect.py's claims, faab_bids/project.py's Tuesday numbers, nflverse stats_<y>.csv ep_<y>.csv games.csv, data/players.json)
2023-2025 only: 2026 is kept back. Prints totals only.
"""
import json, os, pickle, sys
import numpy as np
import pandas as pd
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, "..", "early_weeks"))
import lab as E  # noqa: E402
L = E.L
DAYS = (1, 2, 3)      # Tuesday to Thursday after a Monday night: the claims run 2 counts
SEASONS, WEEKS, LEAST, MARGIN, DRAWS, LAST = [2023, 2024, 2025], range(5, 15), 0.02, 0.10, 10000, 17       # 2% of the leagues; points a team game the lift must win by; bootstrap draws by player
POS = ["QB", "RB", "WR", "TE"]


def shares(claims, names):
    """{(season, week, sleeper id): (share of the leagues whose managers won him in a claim that week, the middle price of those as a share of the budget)}"""
    n, won = {}, {}
    for g in claims:
        if g["season"] not in SEASONS: continue
        n[g["season"]] = n.get(g["season"], 0) + 1; seen = {}
        for w, p, bid, ok, other, day in g["claims"]:
            if ok and day in DAYS and names.get(p, ["", ""])[1] in POS: seen[(w, p)] = max(seen.get((w, p), 0), min(1.0, bid / g["budget"]))
        for (w, p), x in seen.items(): won.setdefault((g["season"], w, p), []).append(x)
    return {k: (len(v) / n[k[0]], float(np.median(v))) for k, v in won.items()}, n


def rows(claims, proj, data, names, stats=None):
    """One row a season, week and man won in 2% of the leagues or more: our number of the Tuesday before (PPR points a team game left, missed games 0), what he then scored, from that week on and from the week after."""
    sh, n = shares(claims, names); gsis = {i: r[5] for i, r in names.items() if r[5]}
    L.DATA, L.SEASONS = data, SEASONS; df, tg = stats or L.load(); tg = tg[tg.week <= LAST]
    pts = df[df.week <= LAST].groupby(["season", "pid", "week"]).pts_PPR.sum(); by = {k: v.droplevel([0, 1]) for k, v in pts.groupby(level=[0, 1])}; team = df.sort_values("week"); team = {(s, p): list(zip(x.week, x.team)) for (s, p), x in team.groupby(["season", "pid"])}
    games = {k: sorted(v.week) for k, v in tg.groupby(["season", "team"])}; cols = proj["stats"]; out = []
    for (S, w, i), (a, price) in sh.items():
        if w not in WEEKS or a < LEAST: continue
        pos = names[i][1]; pid = gsis.get(i); before = [t for k, t in team.get((S, pid), []) if k < w]; r = proj["rows"].get((S, w - 1, i))
        if not before: out.append((S, w, i, pos, a, price, np.nan, np.nan, np.nan, np.nan)); continue       # no game yet that season: the page has him at 0
        left = [k for k in games.get((S, before[-1]), []) if k >= w]; got = by.get((S, pid)); y = lambda ks: float(got.reindex(ks).fillna(0).sum()) / len(ks) if ks else np.nan
        nx = proj["rows"].get((S, w, i)); val = lambda q: float(L.score(pd.DataFrame([q[1]], columns=cols).assign(position=q[0]), "PPR").iloc[0]) if q else np.nan
        out.append((S, w, i, pos, a, price, val(r), y(left), y([k for k in left if k > w]), val(nx)))
    return pd.DataFrame(out, columns=["season", "week", "id", "pos", "share", "price", "p", "y", "y_later", "p_next"]), n


def lift(tr, te, p, y, flat=False):
    """The one form: a man's number goes up by his position's own rate times log(1 + the percent of leagues that won him), learned from other seasons. flat: the same for anybody won in 2% or more (reported, no bar)."""
    f = lambda d: np.ones(len(d)) if flat else np.log1p(100 * d.share.values); out = te[p].values.copy(); b = {}
    for k in POS:
        t, m = tr[(tr.pos == k) & tr[p].notna() & tr[y].notna()], (te.pos == k).values; x = f(t); b[k] = float(x @ (t[y] - t[p]).values / (x @ x)) if len(t) else 0.0; out[m] = np.clip(out[m] + b[k] * f(te[m]), 0, None)
    return out, b


def report(d, say=print):
    d = d[d.p.notna() & d.y.notna()].copy(); B = {}
    for S in SEASONS:
        m = d.season == S
        if not m.any(): say(f"no rows in {S}: not run"); return False
        d.loc[m, "m"], B[S] = lift(d[~m], d[m], "p", "y"); d.loc[m, "flat"], _ = lift(d[~m], d[m], "p", "y", True)
    err = lambda c, y="y": (d[c] - d[y]).abs()
    v = pd.DataFrame({"k": d.id + d.season.astype(str), "v": err("m") - err("p"), "l": err("m", "y_later") - err("p", "y_later")}); g = v.groupby("k").v.agg(["sum", "size"]).values; rng = np.random.default_rng(7); lo, hi = np.percentile([(lambda x: x[:, 0].sum() / x[:, 1].sum())(g[rng.integers(0, len(g), len(g))]) for _ in range(DRAWS)], [2.5, 97.5])
    by = v.v.groupby(d.season).mean(); one = v.v.mean() <= -MARGIN and hi < 0; two = (by < 0).all(); three = v.l.mean() < 0
    say(f"{len(d)} rows of {d.season.min()}-{d.season.max()}, Weeks {d.week.min()} to {d.week.max()}, {v.k.nunique()} player-seasons; PPR points a team game left, missed games 0")
    say(f"  miss: our number {err('p').mean():.3f}, with the crowd {err('m').mean():.3f}, with the same lift for anybody added {err('flat').mean():.3f}; our number is {(d.p - d.y).mean():+.3f} off on average (minus: too low)")
    say("  the rate by position (left out: season): " + "; ".join(f"{S} " + " ".join(f"{k} {b:+.2f}" for k, b in B[S].items()) for S in SEASONS))
    say(f"  1. the crowd's lift: {v.v.mean():+.3f} [95% {lo:+.3f}, {hi:+.3f}] (needs {-MARGIN:.2f} or better, range below 0): {'yes' if one else 'no'}")
    say(f"  2. season by season: {', '.join(f'{S} {x:+.3f}' for S, x in by.items())} (needs all three): {'yes' if two else 'no'}")
    say(f"  3. from the week after on: {v.l.mean():+.3f} (needs below 0): {'yes' if three else 'no'}")
    say("  by position: " + ", ".join(f"{k} {v.v[d.pos == k].mean():+.3f} ({int((d.pos == k).sum())})" for k in POS if (d.pos == k).any()))
    for a, b in ((.02, .05), (.05, .1), (.1, .2), (.2, .4), (.4, 1.01)):
        x = d[(d.share >= a) & (d.share < b)]
        if len(x): say(f"  won in {100 * a:.0f}-{min(100, 100 * b):.0f}% of leagues: {len(x)} men, we said {x.p.mean():.1f}, they scored {x.y.mean():.1f}; the middle price {100 * x.price.median():.0f}% of the budget")
    n = d[d.p_next.notna() & d.y_later.notna()]; say(f"  a week later (our next Tuesday's number, the weeks after): said {n.p_next.mean():.2f}, scored {n.y_later.mean():.2f}; miss {(n.p_next - n.y_later).abs().mean():.3f}")
    say("passes" if one and two and three else "does not pass"); return bool(one and two and three)


def made_up(d, seed, says):
    r = np.random.default_rng(seed); d = d[d.p.notna() & d.y.notna()].copy(); up = 1.0 * np.log1p(100 * d.share) if says else 0
    d["y"] = np.clip(d.p + up + r.normal(0, 2.5, len(d)), 0, None); d["y_later"] = np.clip(d.p + up + r.normal(0, 2.7, len(d)), 0, None); return d


if __name__ == "__main__":
    claims, proj, names = json.load(open(sys.argv[1])), pickle.load(open(sys.argv[2], "rb")), json.load(open(sys.argv[4]))["p"]; mode = sys.argv[5] if len(sys.argv) > 5 else ""
    d, n = rows(claims, proj, sys.argv[3], names)
    if mode == "--count":        # sizes only: nobody's points
        print("league-seasons", n); print(d.assign(ours=d.p.notna()).groupby(["season", "pos"]).agg(rows=("id", "size"), men=("id", "nunique"), with_a_number=("ours", "sum")).to_string()); print("share of leagues, middle and top tenth:", d.share.quantile([.5, .9]).round(3).tolist()); sys.exit()
    if mode == "--selftest":     # made-up points only
        quiet, k = (lambda *a: None), 0
        def ok(c, what):
            global k; k += 1; print("PASS" if c else "FAIL", what); assert c, what
        ok(report(made_up(d, 1, True), quiet), "points that follow the crowd: the lift passes"); ok(not report(made_up(d, 2, False), quiet), "points that follow our number alone: it doesn't")
        ok(not report(made_up(d, 1, True)[lambda x: x.season != 2024], quiet), "a season with no claims: not run"); late = [{**g, "claims": [[*c[:5], 5] for c in g["claims"]]} for g in claims]; ok(not shares(late, names)[0], "claims that ran on a Saturday or later don't count"); ok(set(d.season) == set(SEASONS) and d.week.between(5, 14).all() and (d.share >= LEAST).all() and (d.share <= 1).all(), "2023-2025, Weeks 5 to 14, shares from 2% to all of the leagues; nothing of 2026")
        a, b = made_up(d, 1, True), made_up(d, 1, True); b.loc[b.season == 2025, "y"] = 99.0; m = (a.season == 2025).values; ok(np.allclose(lift(a[~m], a[m], "p", "y")[0], lift(b[~m], b[m], "p", "y")[0]) and not np.allclose(lift(a[m], a[~m], "p", "y")[0], lift(b[m], b[~m], "p", "y")[0]), "a season's own points never reach its lift")
        L.DATA, L.SEASONS = sys.argv[3], SEASONS; df, tg = L.load(); w0 = 8; df2 = df.copy(); df2.loc[df2.week < w0, "pts_PPR"] = 50.0; c = [g for g in claims if g["season"] in SEASONS][:60]; e, _ = rows(c, proj, sys.argv[3], names, (df, tg)); f, _ = rows(c, proj, sys.argv[3], names, (df2, tg)); m = (e.week >= w0).values
        ok(m.any() and np.allclose(e.y[m], f.y[m], equal_nan=True) and not np.allclose(e.y[~m], f.y[~m], equal_nan=True), "what he scored before that week never counts as what he scored after"); print(k, "checks pass"); sys.exit()
    print("J128, one run."); report(d); z = d[d.p.isna()]; print(f"  won with no number of ours (no game yet that season, or not in the file): {len(z)} rows")
