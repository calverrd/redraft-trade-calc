"""J175: who can have a league-winning season (PLAN.md)?

    P=~/draft_lab/venv/bin/python
    $P -W ignore lab.py --selftest | --power N | --run
Reads ~/guide_lab/cache/rows_mended.pkl (ROWS) with this repo's own code. Prints totals, no player."""
import math, os, pickle, sys
import numpy as np
from scipy.stats import t as student
from sklearn.linear_model import LogisticRegression
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, "..", "..", "preseason"))
import preseason as P, fit_model as F
ROWS = os.path.expanduser(os.environ.get("ROWS", "~/guide_lab/cache/rows_mended.pkl")); POS = P.POS
ALL, WF = tuple(range(2012, 2027)), tuple(range(2016, 2027)); BIG, LAST = 5.0, 120      # a league winner: 5+ points a week over his price; rounds 1-10
PICKS, NEED, NEED_WF = 12, 11, 7      # men named a season; of 15 seasons, of 11
AGE = dict(QB=28, RB=25, WR=26, TE=27)      # a man's age against about his position's average


def load():
    rows, totals = pickle.load(open(ROWS, "rb")); rows = [r for r in rows if r["season"] in ALL]
    for r in rows: r["expert_place"] = None      # as in 2027: no experts' ranks
    ok = F.usable(rows); F.set_calls(ok, ALL, lambda y: [r for r in ok if r["season"] != y], "call"); F.set_calls(ok, WF, lambda y: [r for r in ok if r["season"] < y], "call_wf")
    for y in WF:      # what the seasons before y say of each other: what a model for season y could have been taught on
        past = [r for r in ok if r["season"] < y]; F.set_calls(past, sorted({r["season"] for r in past}), lambda s: [r for r in past if r["season"] != s], f"in{y}")
    return [r for r in ok if r["adp"] <= LAST]


def young(r):
    """what December's calls don't hold: first, second or third season, his age, and a season cut short last year (six games or more missed)"""
    y, g = r.get("yexp"), (r.get("prev") or {}); return [float(y == 0), float(y == 1), float(y == 2), ((r.get("age") or AGE[r["pos"]]) - AGE[r["pos"]]) / 4, float(bool(g) and max(0, g.get("games", 0) - g.get("g", 0)) >= 6)]


NAMES = ("rookie", "second season", "third season", "four years older", "missed six games last year")


def X(rows, key, more): return np.array([[*(float(r["pos"] == p) for p in POS), *(float(r["pos"] == p) * math.log(r["adp"] / 50) for p in POS), r[key] / 1.5, *(young(r) if more else [])] for r in rows])


def chances(rows, seasons, before, key, more, out):
    for y in seasons:
        t = [r for r in rows if (r["season"] < y if before else r["season"] != y)]; h = [r for r in rows if r["season"] == y]; m = LogisticRegression(C=1.0, fit_intercept=False, max_iter=5000).fit(X(t, f"in{y}" if before else key, more), [r["big"] for r in t])
        for r, q in zip(h, m.predict_proba(X(h, key, more))[:, 1]): r[out] = float(q)


def rng(d, sure=.95): d = np.array(d, float); m, e = d.mean(), d.std(ddof=1) / math.sqrt(len(d)) * student.ppf(1 - (1 - sure) / 2, len(d) - 1); return m, m - e, m + e


GROUPS = {"men in their first two seasons": lambda r: r.get("yexp") in (0, 1), "men who missed six games or more last year": lambda r: bool(young(r)[4])}      # two questions: 97.5% ranges


def verdict(rows, say=lambda t: None):
    for r in rows: r["big"] = r["vs_price_ppr"] >= BIG
    res = {g: [] for g in GROUPS}
    for tag, seasons, before in (("from the others", ALL, False), ("from earlier seasons only", WF, True)):
        chances(rows, seasons, before, "call_wf" if before else "call", False, "q0")
        for g, f in GROUPS.items():
            d = []
            for y in seasons: t = [r for r in rows if r["season"] == y]; over = lambda q: 100 * np.mean([r["big"] - r["q0"] for r in q]); d.append(over([r for r in t if f(r)]) - over([r for r in t if not f(r)]))
            m, lo, hi = rng(d, .975); res[g].append((m, lo, sum(x > 0 for x in d)))
            say(f"  {g}, {tag}: {m:+.1f} in 100 more league winners than men of the same price, position and call [97.5% {lo:+.1f}, {hi:+.1f}], the right way in {sum(x > 0 for x in d)} of {len(seasons)}")
    win = {g: v[0][1] > 0 and v[0][2] >= NEED and v[1][0] > 0 and v[1][2] >= NEED_WF for g, v in res.items()}; [say(f"  {g}: {'PASSES' if w else 'no pass'}") for g, w in win.items()]
    for tag, seasons, before in (("from the others", ALL, False), ("from earlier seasons only", WF, True)):
        key = "call_wf" if before else "call"; chances(rows, seasons, before, key, False, "q0"); chances(rows, seasons, before, key, True, "q1"); n = PICKS * len(seasons); got = {k: [] for k in ("q1", "q0", key)}
        for y in seasons: t = [r for r in rows if r["season"] == y]; [got[k].extend(sorted(t, key=lambda r: -r[k])[:PICKS]) for k in got]
        h = lambda q: f"{sum(r['big'] for r in q)} of {len(q)} ({100 * np.mean([r['big'] for r in q]):.0f}%)"; bust = lambda q: f"{100 * np.mean([r['vs_price_ppr'] <= -P.FLOP for r in q]):.0f}%"; e = [r for r in rows if r["season"] in seasons]
        say(f"  named {PICKS} a season, {tag}: league winners {h(got['q1'])} by price, call, years, age and games missed (busts {bust(got['q1'])}); {h(got['q0'])} by price and call (busts {bust(got['q0'])}); {h(got[key])} by the call alone; everyone {h(e)} (busts {bust(e)})")
    return win, res


def describe(rows, say):
    m = LogisticRegression(C=1.0, fit_intercept=False, max_iter=5000).fit(X(rows, "call", True), [r["big"] for r in rows]); say("\n  the odds of a league winner, all seasons (times, at the same price, position and call): " + "; ".join(f"{n} {math.exp(b):.2f}" for n, b in zip(NAMES, m.coef_[0][9:])))
    f = lambda q: f"{100 * np.mean([r['big'] for r in q]):.0f}% of {len(q)}, busts {100 * np.mean([r['vs_price_ppr'] <= -P.FLOP for r in q]):.0f}%"
    say("  how often, by season in the league: " + "; ".join(f"{n} {f([r for r in rows if c(r.get('yexp'))])}" for n, c in (("first", lambda y: y == 0), ("second", lambda y: y == 1), ("third", lambda y: y == 2), ("fourth to seventh", lambda y: y in (3, 4, 5, 6)), ("eighth on", lambda y: y is not None and y > 6))))
    say("  by position: " + "; ".join(f"{p} {f([r for r in rows if r['pos'] == p])}" for p in POS) + " | by round: " + "; ".join(f"{a + 1}-{b} {f([r for r in rows if 12 * a < r['adp'] <= 12 * b])}" for a, b in ((0, 2), (2, 5), (5, 8), (8, 10))))


def dealt(rows, seed, plant=0.0):
    """results dealt among men of the same position and half of the draft, in the same season; plant: rookies and second-season men get a wider spread (share of them lifted by 6 points)"""
    g = np.random.default_rng(seed); out = [dict(r) for r in rows]; by = {}
    for i, r in enumerate(out): by.setdefault((r["season"], r["pos"], r["adp"] > 60), []).append(i)
    for ix in by.values(): v = g.permutation([out[i]["vs_price_ppr"] for i in ix]); [out[i].__setitem__("vs_price_ppr", float(x)) for i, x in zip(ix, v)]
    for r in out:
        if (r.get("yexp") or 0) <= 1 and g.uniform() < plant: r["vs_price_ppr"] += 6.0
    return out


if __name__ == "__main__":
    a = sys.argv[1:] or ["--selftest"]; rows = load()
    if a[0] == "--selftest":
        bad = []
        def ok(n, x, more=""): print(("ok   " if x else "FAIL ") + n + (f": {more}" if more else "")); bad.append(n) if not x else None
        ok("men a season", min(sum(r["season"] == y for r in rows) for y in ALL) > 90, f"{len(rows)} in {len(ALL)} seasons"); v = np.array([young(r) for r in rows]); ok("every new input takes more than one value, 25 men or more", all(min((v[:, j] != v[0, j]).sum(), (v[:, j] == v[0, j]).sum()) >= 25 for j in range(5)), " ".join(f"{n} {int((v[:, j] > 0).sum())}" for j, n in enumerate(NAMES)))
        ok("a big plant passes", verdict(dealt(rows, 3, .35))[0]["men in their first two seasons"]); z = dealt(rows, 4); [r.update(vs_price_ppr=99.0) for r in z if r["season"] >= 2021]; w = dealt(rows, 4)
        for q in (z, w):
            for r in q: r["big"] = r["vs_price_ppr"] >= BIG
            chances(q, (2021,), True, "call_wf", True, "c")
        ok("from earlier seasons only: 2021's chances don't see 2021 or later", np.allclose([r["c"] for r in z if r["season"] == 2021], [r["c"] for r in w if r["season"] == 2021])); print("self-test: " + ("all passed" if not bad else "FAILED: " + ", ".join(bad))); sys.exit(bool(bad))
    if a[0] == "--power":
        for plant in (0.0, .05, .1, .2): v = [verdict(dealt(rows, 70 + k, plant)) for k in range(int(a[1]))]; print(f"{100 * plant:.0f} in 100 of first- and second-season men lifted by 6 points: passes {sum(list(x[0].values())[0] for x in v)} of {len(v)}, the other question {sum(list(x[0].values())[1] for x in v)}; seen {np.mean([list(x[1].values())[0][0][0] for x in v]):+.1f} in 100", flush=True)
    if a[0] == "--run":
        sys.path.insert(0, os.path.expanduser("~/code/dtc-switch/scripts/backtests")); from stamp import stamp
        f = open(os.path.join(HERE, "out", "lab.txt"), "x")      # once
        def say(t): print(t, flush=True); f.write(t + "\n")
        say(stamp(__file__)); say(f"J175. {len(rows)} drafted men, rounds 1-10 (picks 1-{LAST}), 2012-2026, Weeks 1-15, PPR, no experts' ranks; a league winner = {BIG:.0f}+ points a week over his price"); verdict(rows, say); describe(rows, say); f.close()
