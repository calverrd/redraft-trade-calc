"""J172: do August's depth charts know something the draft price doesn't? (PLAN.md)

    P=~/draft_lab/venv/bin/python
    $P -W ignore lab.py --selftest | --power | --run
Reads ~/guide_lab/cache/rows_mended.pkl (ROWS) and the charts (charts.py) with this repo's own code. Prints totals, no player."""
import math, os, pickle, sys, tempfile
import numpy as np
from scipy.stats import t as student
from sklearn.linear_model import LogisticRegression
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE, os.path.join(HERE, "..", "..", "preseason")]
import charts, preseason as P, fit_model as F
ROWS = os.path.expanduser(os.environ.get("ROWS", "~/guide_lab/cache/rows_mended.pkl")); POS = P.POS
ALL, WF = tuple(range(2013, 2027)), tuple(range(2017, 2027))      # charts on hand from 2013; from earlier seasons only once four are in
NEW = ("first", "ahead"); LATE, END = 120, 250      # a dart throw: the guide's "from pick 121 on", to the end of its price curves
SURE = .975      # two questions: each range is 97.5%
NEED = 10      # of 14 seasons
OLD = (P.SIGNALS, P.signals)


def load():
    rows, totals = pickle.load(open(ROWS, "rb")); rows = [r for r in rows if r["season"] in ALL and r["adp"] < 400]
    for r in rows: r["expert_place"] = None      # as in 2027: no experts' ranks
    F.mark_starters(rows, totals); return charts.add(rows), totals


def with_signals(names):
    P.SIGNALS = (*OLD[0], *names); P.signals = lambda r: {**OLD[1](r), **{k: r[k] for k in names}}
    F.fit, F.predict = P.fit, P.predict


def calls(ok, names, key):
    with_signals(names)
    try:
        F.set_calls(ok, ALL, lambda y: [r for r in ok if r["season"] != y], key); F.set_calls(ok, WF, lambda y: [r for r in ok if r["season"] < y], key + "_wf")
    finally: with_signals(())


def rng(d, sure=SURE):
    d = np.array(d, float); m, e = d.mean(), d.std(ddof=1) / math.sqrt(len(d)) * student.ppf(1 - (1 - sure) / 2, len(d) - 1); return m, m - e, m + e


def by_season(ok, key, seasons): return np.array([np.mean([F.season_corr([r for r in ok if r["season"] == y], key, v) for v in ("vs_price_ppr", "vs_price_half")]) for y in seasons])


# ---------- darts ----------
def X(rows, chart):
    """log price by position; with the chart: first string, and how far ahead of his price, one weight each for all positions (about 12 late men in 100 hit: too few for more)"""
    out = []
    for r in rows:
        p = [float(r["pos"] == q) for q in POS]; L = math.log(r["adp"] / 170); f = 0.0 if r["first"] is None else r["first"] - .5; a = 0.0 if r["ahead"] is None else r["ahead"]
        out.append([*p, *(x * L for x in p)] + ([f, a] if chart else []))
    return np.array(out)


def late(rows): return [r for r in rows if LATE < r["adp"] <= END and not r["out"]]


def chances(rows, chart, seasons, train, key):
    for y in seasons:
        t = [r for r in rows if train(r["season"], y)]; te = [r for r in rows if r["season"] == y]
        m = LogisticRegression(C=1.0, fit_intercept=False, max_iter=5000).fit(X(t, chart), [r["starter"] for r in t])
        for r, q in zip(te, m.predict_proba(X(te, chart))[:, 1]): r[key] = float(q)


def picks(rows, key): return [r for p in POS for r in sorted((r for r in rows if r["pos"] == p), key=lambda r: -r[key])[:F.DARTS[p]]]


def darts(rows, seasons, train):
    """by season: (first-string men's hits over what their price says less the others', in 100; starters among the chart's picks, among the price's picks, picks; log loss saved per 100 men)"""
    L = late(rows); chances(L, False, seasons, train, "q0"); chances(L, True, seasons, train, "q1"); out = []
    for y in seasons:
        t = [r for r in L if r["season"] == y]; ll = lambda k: -sum(math.log(r[k] if r["starter"] else 1 - r[k]) for r in t); a, b = picks(t, "q1"), picks(t, "q0")
        over = lambda q: 100 * np.mean([r["starter"] - r["q0"] for r in q])
        out.append((over([r for r in t if r["first"] == 1]) - over([r for r in t if r["first"] == 0]), sum(r["starter"] for r in a), sum(r["starter"] for r in b), len(a), 100 * (ll("q0") - ll("q1")) / len(t)))
    return np.array(out)


OTHERS, BEFORE = (lambda s, y: s != y), (lambda s, y: s < y)


def verdict(rows, say=lambda t: None):
    ok = F.usable(rows); calls(ok, (), "base"); calls(ok, NEW, "both"); out = []
    for tag, k, seasons in (("from the others", "", ALL), ("from earlier seasons only", "_wf", WF)):
        a, b = by_season(ok, "base" + k, seasons), by_season(ok, "both" + k, seasons); m, lo, hi = rng(b - a); out.append((m, lo, (b > a).sum()))
        say(f"  {tag}: the ten signals {a.mean():+.3f}, with the chart {b.mean():+.3f}; the chart adds {m:+.3f} [97.5% {lo:+.3f}, {hi:+.3f}], better in {(b > a).sum()} of {len(seasons)}")
    one = out[0][1] > 0 and out[0][2] >= NEED and out[1][0] > 0
    say(f"  QUESTION 1 (the calls, picks 1-200): {'PASSES' if one else 'no pass'}\n"); say(f"  late picks, {LATE + 1} to {END}"); res = []
    for tag, train, seasons in (("from the others", OTHERS, ALL), ("from earlier seasons only", BEFORE, WF)):
        d = darts(rows, seasons, train); m, lo, hi = rng(d[:, 0]); res.append((m, lo, (d[:, 0] > 0).sum(), d[:, 1].sum(), d[:, 2].sum()))
        u = rng((d[:, 1] - d[:, 2]) / d[:, 3] * 100)
        say(f"  {tag}: listed first string, hits over the price less the others' {m:+.1f} in 100 [97.5% {lo:+.1f}, {hi:+.1f}], the right way in {(d[:, 0] > 0).sum()} of {len(seasons)}; log loss saved per 100 men {d[:, 4].mean():+.2f} | dart throws that became weekly starters: by the chart {d[:, 1].sum():.0f} of {d[:, 3].sum():.0f} ({100 * d[:, 1].sum() / d[:, 3].sum():.1f}%), by the price {d[:, 2].sum():.0f} ({100 * d[:, 2].sum() / d[:, 3].sum():.1f}%); {u[0]:+.1f} in 100 [{u[1]:+.1f}, {u[2]:+.1f}]")
    two = res[0][1] > 0 and res[0][2] >= NEED and res[0][3] > res[0][4] and res[1][0] > 0 and res[1][3] > res[1][4]
    say(f"  QUESTION 2 (dart throws): {'PASSES' if two else 'no pass'}"); return one, two, out, res


def describe(rows, say):
    L = late(rows); t = [r for r in L if r["first"] is not None]; f = lambda q: f"{sum(r['starter'] for r in q)} of {len(q)} ({100 * np.mean([r['starter'] for r in q]):.0f}%), picked {np.median([r['adp'] for r in q]):.0f}th" if q else "none"
    say("\n  what the chart says about late picks, 2013-2026 (not corrected for the price)"); [say(f"    {p}: first string {f([r for r in t if r['pos'] == p and r['first'] == 1])} | second or lower {f([r for r in t if r['pos'] == p and r['first'] == 0])} | not on a chart {f([r for r in L if r['pos'] == p and r['first'] is None])}") for p in POS]
    ok = F.usable(rows); g = lambda q: f"{np.mean([r['vs_price_ppr'] for r in q]):+.2f} a week against the price ({len(q)} men)" if q else "none"
    say("  listed against drafted, picks 1-200: " + "; ".join(f"{n} {g([r for r in ok if r['ahead'] is not None and c(r['ahead'])])}" for n, c in (("higher than his price", lambda a: a > 0), ("as his price", lambda a: a == 0), ("lower", lambda a: a < 0))))


def planted(rows, seed, size):
    """the real prices and charts with made-up results: a man's result is luck plus `size` x (first string, less what's usual) in points a week; starters drawn from a late man's price with the odds moved by it"""
    g = np.random.default_rng(seed); out = [dict(r) for r in rows]
    for r in out:
        f = 0 if r["first"] is None else r["first"] - .5; r["vs_price_ppr"] = r["vs_price_half"] = g.normal(0, 4) + size * f
        z = -2.0 - 1.2 * math.log(r["adp"] / 170) + size * f * .8; r["starter"] = bool(g.uniform() < 1 / (1 + math.exp(-z)))
    return out


def selftest():
    bad = []
    def ok(n, x, more=""): print(("ok   " if x else "FAIL ") + n + (f": {more}" if more else "")); bad.append(n) if not x else None
    rows, totals = load(); u = F.usable(rows); L = late(rows); on = lambda q: np.mean([r["first"] is not None for r in q])
    ok("drafted men found on a chart, picks 1-200, every season", all(on([r for r in u if r["season"] == y]) > .9 for y in ALL), " ".join(f"{y} {on([r for r in u if r['season'] == y]):.2f}" for y in ALL))
    ok("late men too", all(on([r for r in L if r["season"] == y]) > .6 for y in ALL), " ".join(f"{y} {on([r for r in L if r['season'] == y]):.2f} of {sum(r['season'] == y for r in L)}" for y in ALL))
    ok("32 teams a season", all(len({t for t, _, _ in charts.chart(y).values()}) == 32 for y in ALL))
    ok("most first-round picks are first string", np.mean([r["first"] for r in u if r["adp"] <= 12 and r["first"] is not None]) > .9)
    for k in NEW: ok(f"{k}: takes more than one value at every position, early and late", all(len({r[k] for r in q if r["pos"] == p and r[k] is not None}) > 1 for p in POS for q in (u, L)))
    calls(u, (), "a"); keep = [r["a"] for r in u]; P.SIGNALS, P.signals = OLD; F.set_calls(u, ALL, lambda y: [r for r in u if r["season"] != y], "b"); ok("without the chart the calls are the guide's own", np.allclose(keep, [r["b"] for r in u]))
    for k in NEW: calls(u, (k,), "c"); ok(f"{k} by itself changes the calls", sum(abs(r["a"] - r["c"]) > 1e-6 for r in u) > 100)
    chances(L, False, ALL, OTHERS, "q0"); chances(L, True, ALL, OTHERS, "q1"); ok("the chart changes which late men are picked", {id(r) for r in picks([r for r in L if r["season"] == 2023], "q0")} != {id(r) for r in picks([r for r in L if r["season"] == 2023], "q1")})
    z = [dict(r) for r in L]; [r.update(starter=not r["starter"]) for r in z if r["season"] >= 2020]; chances(z, True, (2020,), BEFORE, "q2"); chances(L, True, (2020,), BEFORE, "q2"); ok("from earlier seasons only: 2020's chances don't see 2020 or later", np.allclose([r["q2"] for r in z if r["season"] == 2020], [r["q2"] for r in L if r["season"] == 2020]))
    a = verdict(planted(rows, 1, 4.0)); ok("a big planted effect passes both", a[0] and a[1]); print(f"self-test: {'all passed' if not bad else 'FAILED: ' + ', '.join(bad)}"); return not bad


def power(n=20):
    rows, totals = load()
    for size in (0.0, .75, 1.5):
        v = [verdict(planted(rows, 50 + k, size)) for k in range(n)]; print(f"first string worth {size} points a week more than second, and {math.exp(.8 * size):.1f} times the odds of a late hit ({n} made-up histories): question 1 passes in {sum(x[0] for x in v)}, question 2 in {sum(x[1] for x in v)} | the chart adds {np.mean([x[2][0][0] for x in v]):+.3f}, first string's late hits over the price {np.mean([x[3][0][0] for x in v]):+.1f} in 100", flush=True)


def run():
    sys.path.insert(0, os.path.expanduser("~/code/dtc-switch/scripts/backtests")); from stamp import stamp
    f = open(os.path.join(HERE, "out", "lab.txt"), "x")      # once
    def say(t): print(t, flush=True); f.write(t + "\n"); f.flush()
    say(stamp(__file__)); rows, totals = load(); say(f"J172. {len(F.usable(rows))} drafted men at picks 1-200 and {len(late(rows))} at picks {LATE + 1}-{END}, 2013-2026, Weeks 1-15, no experts' ranks; the last depth chart before Week 1"); verdict(rows, say); describe(rows, say); f.close()


if __name__ == "__main__":
    a = sys.argv[1:] or ["--selftest"]
    if a[0] == "--selftest": sys.exit(0 if selftest() else 1)
    elif a[0] == "--power": power(*map(int, a[1:]))
    elif a[0] == "--run": run()
