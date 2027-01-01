"""J126, PLAN.md: what a waiver claim costs. A 67% price from the projections against a plain week-by-position table of real prices.

Usage: python3 score.py CLAIMS.json PROJ.pkl NAMES.json [--count | --selftest]        (collect.py, project.py, data/sleeper-names.json). Prints totals only.
"""
import json, pickle, sys
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor

Q, FREE, WEEKS, FOLDS, DRAWS = 0.67, 10, range(5, 17), 5, 3000            # two times in three; the unclaimed men a week; Weeks 5-16 (2026: 5-15); league groups; bootstrap draws by league
SKILL, KIND = ["QB", "RB", "WR", "TE"], ["QB", "QB (superflex)", "RB", "WR", "TE"]
KEYS = dict(pass_yd="pass_yd", pass_td="pass_td", pass_int="pass_int", rush_yd="rush_yd", rush_td="rush_td", rec="rec", rec_yd="rec_yd", rec_td="rec_td", fum_lost="fum_lost")


def value(rows, stats, scoring):
    """{key: {id: points a team game in this scoring}} for {key: (ids, positions, stat lines)}: the page's scoring for the stats both sides have."""
    w = np.array([scoring.get(KEYS.get(s, "?"), 0) or 0 for s in stats]); tw = stats.index("two_pt"); out = {}
    te = w.copy(); te[stats.index("rec")] += scoring.get("bonus_rec_te", 0) or 0
    for key, (ids, pos, M) in rows.items():
        v = M @ w + M[:, tw] * 2; t = pos == "TE"; v[t] = M[t] @ te + M[t][:, tw] * 2; out[key] = dict(zip(ids, v))
    return out


def table(claims, proj, names):
    """One row a league, week and player somebody claimed, and the ten best-projected free agents nobody did."""
    stats = proj["stats"]; by = {}
    for (s, k, i), (pos, q) in proj["rows"].items(): by.setdefault((s, k), []).append((i, pos, q))
    by = {key: (np.array([r[0] for r in v]), np.array([r[1] for r in v]), np.array([r[2] for r in v], dtype=float)) for key, v in by.items()}; pos_of = {key: dict(zip(v[0], v[1])) for key, v in by.items()}; rows = []
    for g in claims:
        sf = g["pos"].count("SUPER_FLEX") > 0 or g["pos"].count("QB") > 1; S = g["season"]
        end = min(17, g["playoffs"] + int(np.ceil(np.log2(max(2, g["field"] or 4)))) - 1); spent, won = 0.0, {}
        for w, p, bid, ok, other, *_ in g["claims"]:
            if ok: won[w] = won.get(w, 0) + bid
        for w in WEEKS:
            if str(w - 1) not in g["on"] or (S, w - 1) not in by or w > end: continue
            on, pts, where = set(g["on"][str(w - 1)]) - {c[1] for c in g["claims"] if c[0] == w and c[3]}, value({0: by[(S, w - 1)]}, stats, g["scoring"])[0], pos_of[(S, w - 1)]; free = sorted(((v, i) for i, v in pts.items() if i not in on), reverse=True); best = {}
            for v, i in free: best.setdefault(where[i], []).append((v, i))
            mine = {}
            for x, p, bid, ok, other, *_ in g["claims"]:
                if x == w and names.get(p, ["", ""])[1] in SKILL: c = mine.setdefault(p, dict(win=0, n=0, lose=0)); c["n"] += 1; c["win"] = max(c["win"], bid) if ok else c["win"]; c["lose"] = c["lose"] if ok else max(c["lose"], bid); c["ok"] = c.get("ok") or ok
            mine = {p: c for p, c in mine.items() if c.get("ok")}      # somebody got him; a claim nobody won (a full roster, the player gone) has no price
            spent = sum(won.get(x, 0) for x in range(1, w)) / g["teams"] / g["budget"]
            for p, c in [*mine.items(), *[(i, dict(win=0, n=0, lose=0)) for v, i in free if i not in mine][:FREE]]:
                pos = where.get(p) or names[p][1]; v = pts.get(p, 0.0); others = [x for x, i in best.get(pos, [])[:2] if i != p]
                rows.append((g["no"], S, w, KIND.index("QB (superflex)" if pos == "QB" and sf else pos), v - (others[0] if others else 0.0), end - w + 1, min(1.0, c["win"] / g["budget"]), g["budget"], c["n"], min(1.0, c["lose"] / g["budget"]), spent, max(0.0, 1 - spent)))
    return pd.DataFrame(rows, columns=["league", "season", "week", "kind", "gain", "left", "price", "budget", "bids", "lose", "spent", "money"])


def fit(d):
    """The one form: a 67% quantile of the price from the gain (more gain never costs less), the position and the weeks left.
    Eight in ten prices are $0. Where they're level the trees have nothing to go by (at a start of $0 every price is "not below it", so no split helps) and whole folds stayed at $0: run 1 did. So each $0 goes in as a hair under $0, each its own (at most a tenth of a cent
    on the dollar); a price that comes out under $0 is $0."""
    y = d.price.values.copy(); nil = y == 0; y[nil] = -0.001 * np.random.default_rng(5).random(nil.sum())
    m = HistGradientBoostingRegressor(loss="quantile", quantile=Q, max_iter=200, learning_rate=0.05, max_leaf_nodes=15, min_samples_leaf=200, categorical_features=[1], monotonic_cst=[1, 0, 0], early_stopping=False)
    return m.fit(d[["gain", "kind", "left"]].values, y)


def held_out(d):
    """Each season's price in each fifth of the leagues, from a fit that saw neither that season nor those leagues."""
    d = d.copy(); d["group"] = d.league % FOLDS; d["fit"] = d["plain"] = np.nan
    for S in sorted(d.season.unique()):
        for g in range(FOLDS):
            t, m = d[(d.season != S) & (d.group != g)], (d.season == S) & (d.group == g)
            if not m.any(): continue
            d.loc[m, "fit"] = np.clip(fit(t).predict(d.loc[m, ["gain", "kind", "left"]].values), 0, 1); T = t.groupby(["week", "kind"]).price.quantile(Q); d.loc[m, "plain"] = [T.get((w, k), t.price.quantile(Q)) for w, k in zip(d.week[m], d.kind[m])]
    for c in ("fit", "plain"): d[c] = np.round(d[c] * d.budget) / d.budget                       # whole dollars, as a bid is
    d["rule"] = np.round(np.minimum(1, 0.04 * d.gain.clip(lower=0)) * d.money * d.budget) / d.budget
    return d


pin = lambda b, y: np.where(y >= b, Q * (y - b), (1 - Q) * (b - y))
wins = lambda b, y: np.where(b > y, 1.0, np.where(b == y, 0.5, 0.0))


def report(d, say=print):
    v = pd.DataFrame({"league": d.league, "season": d.season, "v": 100 * (pin(d.fit, d.price) - pin(d.plain, d.price))}); g = v.groupby("league").v.agg(["sum", "size"]).values; rng = np.random.default_rng(7); i = rng.integers(0, len(g), (DRAWS, len(g)))
    lo, hi = np.percentile(g[i, 0].sum(1) / g[i, 1].sum(1), [2.5, 97.5]); by = v.groupby("season").v.mean(); on = d.fit > 0; p = d[on]; w = pd.Series(wins(p.fit, p.price), p.index); mid = p.fit.median(); halves = [w[p.fit <= mid].mean(), w[p.fit > mid].mean()]
    third = pd.cut(d.spent.rank(pct=True), [0, 1 / 3, 2 / 3, 1], labels=False)[on]; thirds = [w[third == x].mean() for x in range(3)]
    say(f"{len(d)} rows of {d.season.min()}-{d.season.max()}, {d.groupby(['league', 'season']).ngroups} league-seasons of {d.league.nunique()} leagues, Weeks {d.week.min()} to {d.week.max()}; {100 * (d.bids > 0).mean():.0f}% claimed and won by somebody. Prices are shares of the starting budget")
    say(f"  priced above $0 by the fit: {100 * on.mean():.0f}% of rows; the plain table: {100 * (d.plain > 0).mean():.0f}%")
    say("  loss at 67% (x100): " + ", ".join(f"{n} {100 * pin(d[c], d.price).mean():.3f}" for c, n in (("fit", "fit"), ("plain", "week-by-position table"), ("rule", "4% rule, on the gain over the next man"))))
    one = v.v.mean() < 0 and hi < 0 and (by < 0).sum() >= len(by) - 1; say(f"  1. fit minus table: {v.v.mean():+.4f} [95% {lo:+.4f}, {hi:+.4f}], lower in {(by < 0).sum()} of {len(by)} seasons (needs {len(by) - 1}): {'yes' if one else 'no'}")
    two = all(.62 <= x <= .72 for x in [w.mean(), *halves]); say(f"  2. where it's above $0 it wins {100 * w.mean():.0f}% (cheaper half {100 * halves[0]:.0f}%, dearer half {100 * halves[1]:.0f}%; needs 62 to 72 each): {'yes' if two else 'no'}")
    three = all(.57 <= x <= .77 for x in thirds); say(f"  3. by what the league had spent (low, middle, high third): {', '.join(f'{100 * x:.0f}%' for x in thirds)} (needs 57 to 77 each): {'yes' if three else 'no'}")
    c = d[d.bids > 0]; say(f"  beside it, no bar: wins {100 * wins(c.fit, c.price).mean():.0f}% on players somebody won, {100 * wins(c.fit, c.price)[c.bids > 1].mean():.0f}% on those with two or more bids; the table {100 * wins(c.plain, c.price).mean():.0f}% and {100 * wins(c.plain, c.price)[c.bids > 1].mean():.0f}%; the highest losing bid was {100 * (c.price - c.lose)[c.bids > 1].median():.1f}% of the budget under the winning one (the middle case)")
    say("  the table's price by week, RB: " + " ".join(f"{int(x)}:{100 * y:.0f}%" for x, y in d[d.kind == 2].groupby("week").price.quantile(Q).items())); say("passes" if one and two and three else "passes but for the leagues' spending: the owner's call" if one and two else "does not pass"); return one, two, three


def made_up(d, seed, says):
    """Prices nobody paid: from the gain (says) or from nothing but the week and position."""
    r = np.random.default_rng(seed); d = d.copy(); base = np.clip(0.02 + 0.03 * d.gain, 0, 1) if says else 0.03 + 0.004 * (d.week % 4) + 0.01 * d.kind
    d["price"] = np.round(np.clip(base * r.lognormal(0, .8, len(d)), 0, 1) * d.budget) / d.budget; d["bids"] = 1 + r.integers(0, 3, len(d)); d["lose"] = d.price * .7; return d


if __name__ == "__main__":
    claims, proj, names = json.load(open(sys.argv[1])), pickle.load(open(sys.argv[2], "rb")), json.load(open(sys.argv[3]))["p"]; mode = sys.argv[4] if len(sys.argv) > 4 else ""
    if mode == "--selftest":                                   # on a sample: it only has to run the same code
        rng = np.random.default_rng(3); claims = [claims[i] for i in sorted(rng.choice(len(claims), min(400, len(claims)), replace=False))]; d = table(claims, proj, names); quiet = lambda *a: None; n = 0
        def ok(c, what):
            global n; n += 1; print("PASS" if c else "FAIL", what); assert c, what
        big = d.assign(budget=1000)      # whole dollars of a $100 budget alone cost a right price up to 5 points in its cheaper half (PLAN.md, "Before the run")
        a, b = report(held_out(made_up(big, 1, True)), quiet), report(held_out(made_up(big, 2, False)), quiet); ok(a[0] and a[1], f"prices that follow the gain: the fit beats the table and wins about two in three {a}"); m = made_up(big, 1, True); m["price"] = np.where(np.random.default_rng(9).random(len(m)) < .35, 0, m.price); c = report(held_out(m), quiet); ok((m.price == 0).mean() > .75 and all(c), f"the same with eight in ten at $0, as the real ones are: all three bars {c}"); ok(not b[0], f"prices that follow only week and position: it doesn't beat the table {b}")
        twice = [{**g, "budget": g["budget"] * 10, "claims": [[w, p, x * 10, o, z] for w, p, x, o, z, *_ in g["claims"]]} for g in claims]; t = table(twice, proj, names); ok(np.allclose(t.price, d.price) and np.allclose(t.gain, d.gain), "a budget ten times as big, bids too: the same shares")
        h = held_out(d.assign(price=np.where(d.season == d.season.max(), 1.0, d.price))); k = held_out(d); s = h.season == d.season.max(); ok(np.allclose(h.fit[s], k.fit[s]) and np.allclose(h.plain[s], k.plain[s]), "a season's own prices never reach its fit or its table")
        ok((d.week.between(5, 16)).all() and not ((d.season == 2026) & (d.week > 15)).any() and (d.price.between(0, 1)).all() and (d.bids == 0).any() and (d.bids > 1).any(), "Weeks 5 to 16, 2026 to 15; prices are shares; claimed and unclaimed men"); print(n, "checks pass"); sys.exit()
    d = table(claims, proj, names)
    if mode == "--count": print(d.groupby("season").agg(rows=("league", "size"), leagues=("league", "nunique"), claimed=("bids", lambda x: int((x > 0).sum())), unknown=("gain", lambda x: int((x < 0).sum()))).to_string()); sys.exit()
    print("J126, one run."); report(held_out(d))
