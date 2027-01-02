"""J177: J176's drafts with each call cut to what calls have been worth (PLAN.md).

    P=~/draft_lab/venv/bin/python
    $P -W ignore lab.py --calls K N      part K of N of the calls behind the sizes (run the parts side by side), into CACHE
    $P -W ignore lab.py --selftest | --power | --run
Prints totals, no player."""
import glob, importlib.util, os, pickle, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); CACHE = os.path.expanduser(os.environ.get("CACHE", "~/guide_lab/cache/j177"))
s_ = importlib.util.spec_from_file_location("our_list", os.path.join(HERE, "..", "our_list", "lab.py")); A = importlib.util.module_from_spec(s_); sys.modules["our_list"] = A; s_.loader.exec_module(A); D, J, S = A.D, A.J, A.S
YEARS, EARLIER, NEED, LOOKS = A.YEARS, A.EARLIER, 11, 2      # PLAN.md, hand-set numbers
ADP, FULL, SIZED, OURS, OURS_S = D.BASE, "strict, full moves", "strict, right-sized", "our list, full moves", "our list, right-sized"
LISTS = {ADP: D.plan(), FULL: D.plan(order="strict"), SIZED: D.plan(order="strict_s"), OURS: D.plan(order="ours"), OURS_S: D.plan(order="ours_s")}


def jobs():
    """every (training summers, summers called from them) the sizes need: each pair left out once, and for earlier-only each summer before y"""
    a = [(tuple(t for t in YEARS if t not in (x, y)), (x, y)) for i, x in enumerate(YEARS) for y in YEARS[i + 1:]]
    return a + [j for y in EARLIER for s in YEARS if s < y for j in [(tuple(t for t in YEARS if t < y and t != s), (s,))]]


def make(k, n):
    w = J.World(J.load()); can, most = J.ARMS["without them, as in 2027"]; can = J.ix(w, can); ten = J.ix(w, [s for s in J.ELEVEN if s != "expert"]); out = {}
    for train, tests in jobs()[k::n]:
        w.cache.clear(); _, sig, r, d = w.pick(list(train), can, most)
        for t in tests: out[train, t] = (w.call(list(train), t, sig, r, d), w.call(list(train), t, ten))
    os.makedirs(CACHE, exist_ok=True); pickle.dump(out, open(f"{CACHE}/part{k}of{n}.pkl", "wb")); print(f"part {k} of {n}: {len(out)} sets of calls")


def sizes(w, C, ppr):
    """{(how, which, year): what a call of 1 point was worth in the other summers (or the earlier ones), from calls that never saw the year}"""
    out = {}
    for how, ys in (("others", YEARS), ("earlier", EARLIER)):
        for y in ys:
            pool = [t for t in YEARS if (t != y if how == "others" else t < y)]
            for i, q in enumerate(("strict", "ours")):
                c = np.concatenate([C[tuple(t for t in pool if t != s), s][i] for s in pool]); r = np.concatenate([ppr[w.season == s] for s in pool]); out[how, q, y] = float(np.clip(np.polyfit(c, r, 1)[0], 0, 1))
    return out


def cached():
    C = {}
    for f in glob.glob(f"{CACHE}/part*.pkl"): C.update(pickle.load(open(f, "rb")))
    return C


def order_of(how, Z_):
    base = A.order_of(how)
    def f(Z, teams):
        o = base(Z, teams); price = S.line([r for r in Z.rest if how == "others" or r["season"] < Z.season], "spot_half" if Z.half else "spot_ppr")
        for q in ("strict", "ours"): o[q + "_s"] = -np.array([S.moved_adp(price, r, 0.0 if r["out"] else Z_[how, q, Z.season] * (r.get(f"{q}_{how}") or 0.0), teams) for r in Z.te])
        return {k: o[k] for k in ("adp", "strict", "strict_s", "ours", "ours_s")}
    return f


def drafts(rows, totals, half, how, years, Z_, draws=A.DRAWS):
    D.binary(); made = {y: D.Season(rows, totals, y, half) for y in years}; f = order_of(how, Z_)
    with A.ThreadPoolExecutor(D.WORKERS) as ex: return dict(ex.map(lambda y: ((12, y), D.simulate(made[y], 12, LISTS, f(made[y], 12), draws=draws)), years))


def wide(d, a): h = D.student.ppf(1 - a / 2, len(d) - 1) * d.std(ddof=1) / len(d) ** .5; return d.mean() - h, d.mean() + h


def gain(res, a, b, years, col="points"): return A.series(res, a, col, years) - A.series(res, b, col, years)


def passes(d): return wide(d, .05 / LOOKS)[0] > 0 and (d > 0).sum() >= NEED


def show(res, years, tag, say):
    full = [y for y in years if y < 2026]; say(f"\n{tag}\n  points a week against the other teams | " + " | ".join(LISTS))
    for y in years: say(f"    {y} | " + " | ".join(f"{res[12, y][q][:, 0].mean():.1f}" for q in LISTS))
    say("    average | " + " | ".join(f"{A.series(res, q, 'points', years).mean():.2f}" for q in LISTS))
    for c, ys in (("first", years), ("playoffs", full), ("title", full)): say(f"    {c} in 100 | " + " | ".join(f"{100 * A.series(res, q, c, ys).mean():.1f}" for q in LISTS))
    for a, b in ((SIZED, ADP), (SIZED, FULL), (FULL, ADP), (OURS_S, ADP), (OURS_S, OURS)):
        d = gain(res, a, b, years); z = wide(d, .05 / LOOKS); say(f"  {a} against {b}: points a week {A.told(d)}; 97.5% [{z[0]:+.2f}, {z[1]:+.2f}] | titles in 100 {A.told(gain(res, a, b, full, 'title'), 100, 1)}")


def setup():
    rows, totals = A.load(); A.set_ten(rows); A.set_strict(rows); ok = J.load(); w = J.World(ok); C = cached(); assert all((a, t) in C for a, b in jobs() for t in b), "run --calls first"; return rows, totals, w, C


def moved(rows, totals, Z_):
    """how far the first 120 men go, full and right-sized"""
    out = []
    for q in ("strict", "strict_s"):
        x = []
        for y in YEARS: Z = D.Season(rows, totals, y, False); o = order_of("others", Z_)(Z, 12); x += list(np.abs(o[q] - o["adp"])[:120])
        x = np.array(x); out.append(f"{x.mean():.1f} picks on average, {100 * (x > 11.99).mean():.0f} in 100 a whole round")
    return f"full moves {out[0]}; right-sized {out[1]}"


def selftest():
    bad = []
    def ok(name, x, more=""):
        print(("ok   " if x else "FAIL ") + name + (f": {more}" if more else ""), flush=True)
        if not x: bad.append(name)
    rows, totals, w, C = setup(); ok("every set of calls leaves out the summer it calls", all(t not in tr for tr, t in C), f"{len(C)} sets")
    Z_ = sizes(w, C, w.ppr); y = 2020
    other = w.ppr.copy(); other[w.season == y] = 99 * (w.P[w.season == y] == 2); z2 = sizes(w, C, other); ok("a summer's own results don't touch its size", all(z2[h, q, y] == Z_[h, q, y] for h in ("others", "earlier") for q in ("strict", "ours")) and z2["others", "strict", 2019] != Z_["others", "strict", 2019])
    late = w.ppr.copy(); late[w.season > y] *= -1; z3 = sizes(w, C, late); ok("nor later summers' the earlier-only one", z3["earlier", "strict", y] == Z_["earlier", "strict", y] and z3["others", "strict", y] != Z_["others", "strict", y])
    g = np.random.default_rng(5); own = {s: np.zeros((w.season == s).sum()) for s in YEARS}
    for t in (.3, .8):
        fake = {k: (c := g.normal(0, 1, (w.season == k[1]).sum()), c) for k in C}; r = np.zeros(len(w.ppr)); last = {}
        for (tr, s), (c, _) in fake.items(): last.setdefault(s, c); fake[tr, s] = (last[s], last[s])
        for s in YEARS: r[w.season == s] = t * last[s] + g.normal(0, 3, (w.season == s).sum())
        m = np.mean([v for k, v in sizes(w, fake, r).items() if k[0] == "others"]); ok(f"a planted size of {t} is found", abs(m - t) < .15, f"{m:.2f}")
    one = {k: 1.0 for k in Z_}; nil = {k: 0.0 for k in Z_}; a = drafts(rows, totals, False, "others", (y,), one, 10)[12, y]; b = drafts(rows, totals, False, "others", (y,), nil, 10)[12, y]
    ok("size 1 is J176's list and size 0 is ADP", (a[SIZED] == a[FULL]).all() and (b[SIZED] == b[ADP]).all() and (b[FULL] != b[ADP]).any())
    print(f"self-test: {'all passed' if not bad else 'FAILED: ' + ', '.join(bad)}"); return not bad


def power(n=8, worth=.5):
    """made-up results in which a call is worth half of what it says; the sizes are set to that half"""
    rows, totals, w, C = setup(); half = {k: worth for k in sizes(w, C, w.ppr)}; got = []
    for k in range(n):
        g = np.random.default_rng(700 + k); R = []
        for r in rows:
            c = 0.0 if r["out"] else r.get("strict_others") or 0.0; x = {"QB": 15.5, "RB": 8.0, "WR": 8.0, "TE": 7.5}[r["pos"]] + max(0.0, 11.5 - 2.1 * np.log(r["adp"])) + worth * c + g.normal(0, 3.2)
            R.append(dict(r, wk={j: (v := max(0.0, g.normal(max(x, .5), 6.0)), v) for j in range(1, 18) if g.uniform() > .15}))
        D.P.add_places(R); [D.P.results([r for r in R if r["season"] == y], D.P.waiver_levels(totals, y, h), h) for y in YEARS for h in (False, True)]
        res = drafts(R, totals, False, "others", YEARS, half, 20); d, f = gain(res, SIZED, ADP, YEARS), gain(res, FULL, ADP, YEARS); got.append((d.mean(), f.mean(), passes(d), (wide(d, .025)[1] - wide(d, .025)[0]) / 2))
    m = np.mean(got, 0); print(f"a call worth {worth} of what it says ({n} made-up histories): right-sized {m[0]:+.2f} a week over ADP, full moves {m[1]:+.2f}; the rule says yes in {sum(x[2] for x in got)} of {n}; half the 97.5% range {m[3]:.2f}")


def run():
    sys.path.insert(0, os.path.join(A.DYN, "scripts/backtests")); import stamp
    f = open(os.path.join(HERE, "out", "lab.txt"), "x")      # once
    def say(t): print(t, flush=True); f.write(t + "\n"); f.flush()
    say(stamp.stamp(__file__) or ""); rows, totals, w, C = setup(); Z_ = sizes(w, C, w.ppr); verdict = None
    say(f"J177. {sum(r['season'] in YEARS for r in rows)} drafted men, 2012-2026; 12 teams; {A.DRAWS * 12:,} drafts a summer a list; 2026 Weeks 1-14, no champion")
    for h, ys in (("others", YEARS), ("earlier", EARLIER)):
        for q in ("strict", "ours"): say(f"  what a call of 1 point was worth, {q}, from {h}: " + " ".join(f"{y} {Z_[h, q, y]:.2f}" for y in ys))
    say("  the first 120 men: " + moved(rows, totals, Z_))
    for half in (False, True):
        word = "HALF PPR" if half else "FULL PPR"; res = drafts(rows, totals, half, "others", YEARS, Z_); show(res, YEARS, f"{word}, calls from the other summers, 2012-2026", say)
        if not half: verdict = passes(gain(res, SIZED, ADP, YEARS))
        show(drafts(rows, totals, half, "earlier", EARLIER, Z_), EARLIER, f"{word}, calls from earlier summers only, 2016-2026", say)
    say(f"\nTHE RULE: the strict list with right-sized moves {'BEATS ADP' if verdict else 'is NOT SHOWN to beat ADP'}"); f.close()


if __name__ == "__main__":
    a = sys.argv[1:] or ["--selftest"]
    if a[0] == "--calls": make(int(a[1]), int(a[2]))
    elif a[0] == "--selftest": sys.exit(0 if selftest() else 1)
    elif a[0] == "--power": power()
    elif a[0] == "--run": run()
