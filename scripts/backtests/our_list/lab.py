"""J176: every summer drafted straight off our list (PLAN.md).

    P=~/draft_lab/venv/bin/python
    $P -W ignore lab.py --selftest | --run      (WORKERS=n)
J171's simulator and J169's calls are called, not copied (DYNASTY = a checkout of the dynasty repo with guide_pick_again). Prints totals, no player."""
import copy, importlib.util, os, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); DYN = os.path.expanduser(os.environ.get("DYNASTY", "~/code/dtc-switch")); os.environ.setdefault("GUIDE", os.path.abspath(os.path.join(HERE, "..", "..", "..")))


def by_path(name, path):
    s = importlib.util.spec_from_file_location(name, path); m = importlib.util.module_from_spec(s); sys.modules[name] = m; s.loader.exec_module(m); return m


D = by_path("strategy_lab", os.path.join(HERE, "..", "draft_strategy", "lab.py")); J = by_path("pick_again_lab", os.path.join(DYN, "scripts/backtests/guide_pick_again/lab.py")); F, S = D.F, D.S
YEARS, EARLIER = tuple(range(2012, 2027)), tuple(range(2016, 2027)); DRAWS, NEED = 200, 8      # PLAN.md, hand-set numbers
ADP, OURS, STRICT, OURS_P, STRICT_P = D.BASE, "our list", "our list, strict", "our list and the plan", "our list, strict, and the plan"
LISTS = {ADP: D.plan(), OURS: D.plan(order="ours"), STRICT: D.plan(order="strict"), OURS_P: D.plan(order="ours_young", **D.FIVE), STRICT_P: D.plan(order="strict_young", **D.FIVE)}
COL = dict(points=0, first=1, playoffs=2, title=3)


def load():
    """the drafted men, without the experts' ranks as in 2027; 2026 stops at Week 15"""
    rows, totals = D.load()
    for r in rows:
        r["expert_place"] = None
        if r["season"] == 2026: r["wk"] = {w: v for w, v in r["wk"].items() if w <= 15}
    return rows, totals


def set_ten(rows, years=YEARS):
    """the guide's ten signals: each summer's calls from the other seasons, and from earlier ones"""
    ok = F.usable(rows); fit = [r for r in ok if r["season"] in D.SEASONS]
    F.set_calls(ok, years, lambda y: [r for r in fit if r["season"] != y], "ours_others"); F.set_calls(ok, [y for y in years if y in EARLIER], lambda y: [r for r in fit if r["season"] < y], "ours_earlier")


def set_strict(rows):
    """J169's calls: signals and settings picked again without the summer"""
    ok = J.load(); w = J.World(ok); can, most = J.ARMS["without them, as in 2027"]; calls, _ = J.nested(w, J.ix(w, can), most); me = {(r["season"], r["pos"], r["name"], r["adp"]): r for r in rows}; n = 0
    for key, c in zip(("strict_others", "strict_earlier"), calls):
        for y, v in c.items():
            for j, x in zip(np.flatnonzero(w.season == y), v): r = ok[j]; me[r["season"], r["pos"], r["name"], r["adp"]][key] = float(x); n += 1
    return n


def order_of(how):
    def f(Z, teams):
        price = S.line([r for r in Z.rest if how == "others" or r["season"] < Z.season], "spot_half" if Z.half else "spot_ppr"); k, old = 0, []
        for r in Z.te: k += r["pos"] == "RB"; old.append(r["pos"] == "RB" and (r.get("yexp") or 0) >= D.VET and D.RISKY[0] <= k <= D.RISKY[1])
        o = dict(adp=-np.array([r["adp"] for r in Z.te]))
        for q in ("ours", "strict"): m = np.array([S.moved_adp(price, r, 0.0 if r["out"] else r.get(f"{q}_{how}") or 0.0, teams) for r in Z.te]); o[q] = -m; o[q + "_young"] = -(m + D.LATER * np.array(old))
        return o
    return f


def drafts(rows, totals, half, how, years, sizes, draws=DRAWS):
    """{(teams, year): {list: slots x numbers}}"""
    D.binary(); made = {y: D.Season(rows, totals, y, half) for y in years}; f = order_of(how); jobs = [(n, y) for n in sizes for y in years if y not in D.SHORT.get(n, ())]
    with ThreadPoolExecutor(D.WORKERS) as ex: return dict(ex.map(lambda j: (j, D.simulate(made[j[1]], j[0], LISTS, f(made[j[1]], j[0]), draws=draws)), jobs))


def series(res, name, col, years, n=12): return np.array([res[n, y][name][:, COL[col]].mean() for y in years if (n, y) in res])


def told(d, unit=1.0, dp=2): m, a, z = D.rng(d * unit); return f"{m:+.{dp}f} [95% {a:+.{dp}f}, {z:+.{dp}f}], better in {(d > 0).sum()} of {len(d)}"


def show(res, years, tag, say):
    full = [y for y in years if y < 2026]; unit = lambda c: 1 if c == "points" else 100
    say(f"\n{tag}\n  year | points a week against the other teams: our list, strict, ADP | first in points in 100: the same three | playoffs in 100 | titles in 100 (luck: first and titles 8.3, playoffs 50)")
    for y in years: say(f"    {y} | " + " | ".join(" ".join("-" if y == 2026 and c in ("playoffs", "title") else f"{unit(c) * res[12, y][q][:, COL[c]].mean():.1f}" for q in (OURS, STRICT, ADP)) for c in COL))
    for q in (OURS, STRICT, ADP): say(f"    all, {q}: " + ", ".join(f"{c} {unit(c) * series(res, q, c, years if c in ('points', 'first') else full).mean():.1f}" for c in COL))
    for q in (OURS, STRICT):
        less = lambda c, ys: series(res, q, c, ys) - series(res, ADP, c, ys)
        say(f"  {q} against ADP: points a week {told(less('points', years))} | first in points in 100 {told(less('first', years), 100, 1)} | titles in 100 {told(less('title', full), 100, 1)}")
        say(f"    titles in 100 by draft spot, {q} and ADP: " + "; ".join(f"{a + 1}-{a + 3} " + " ".join(f"{100 * np.mean([res[12, y][k][a:a + 3, 3].mean() for y in full]):.1f}" for k in (q, ADP)) for a in (0, 3, 6, 9)) + " | men QB RB WR TE " + " ".join(f"{x:.1f}" for x in np.mean([res[12, y][q].mean(0)[4:] for y in years], 0)))


def steer(res, say, a=STRICT_P, b=STRICT, years=tuple(y for y in EARLIER if y < 2026)):
    by = lambda c, k: np.array([np.mean([(res[n, y][a][:, c].mean() - res[n, y][b][:, c].mean()) * (n if k else 1) for n in D.MAIN if (n, y) in res]) for y in years]); d, p = by(3, 1), by(0, 0); t = [100 * series(res, q, "title", years).mean() for q in (a, b)]
    say(f"    {a} against {b}: fair shares of titles {told(d)} | points a week {told(p)} | titles in 100 at 12 teams {t[0]:.1f} and {t[1]:.1f}"); return D.rng(d)[1] > 0 and (d > 0).sum() >= NEED


def selftest():
    bad = []
    def ok(name, x, more=""):
        print(("ok   " if x else "FAIL ") + name + (f": {more}" if more else ""), flush=True)
        if not x: bad.append(name)
    rows, totals = load(); y, T = 2023, (2022, 2023); one = lambda: drafts(rows, totals, False, "others", (y,), (12,), 20)[12, y]; week = lambda r, q: r[q][:, 0].mean()
    ok("2026 stops at Week 15", max(w for r in rows if r["season"] == 2026 for w in r["wk"]) == 15)
    x = one(); ok("with no calls our list is ADP", (x[OURS] == x[ADP]).all() and (x[STRICT] == x[ADP]).all()); ok("and the plan still changes the team", (x[OURS_P] != x[ADP]).any())
    for r in rows: r["ours_others"] = (r.get("vs_price_ppr") or 0.0) if r["season"] == y else 0.0
    x = one(); ok("a list that knew the results wins a lot", week(x, OURS) > week(x, ADP) + 5, f"{week(x, OURS):+.1f} a week, ADP {week(x, ADP):+.1f}")
    for r in rows: r["ours_others"] = -r["ours_others"]
    x = one(); ok("and one that had them backwards loses", week(x, OURS) < week(x, ADP) - 5, f"{week(x, OURS):+.1f}")
    mine = lambda R, k: np.array([r[k] for r in R if r["season"] == y and r["adp"] <= 200 and not r["out"]], float)
    set_ten(rows, T); a, e = mine(rows, "ours_others"), mine(rows, "ours_earlier"); other = copy.deepcopy(rows)
    for r in other:
        if r["season"] == y: r["vs_price_ppr"] = r["vs_price_half"] = 50.0 * (r["pos"] == "WR")
    set_ten(other, T); ok("a summer's own results are not in its calls", np.allclose(a, mine(other, "ours_others")) and np.allclose(e, mine(other, "ours_earlier")), f"{len(a)} men")
    for r in other:
        if r["season"] > y and r.get("vs_price_ppr") is not None: r["vs_price_ppr"], r["vs_price_half"] = -r["vs_price_ppr"], -r["vs_price_half"]
    set_ten(other, T); ok("later summers are not in the earlier-only calls", np.allclose(e, mine(other, "ours_earlier"))); ok("and are in the others' calls", not np.allclose(a, mine(other, "ours_others")))
    print(f"self-test: {'all passed' if not bad else 'FAILED: ' + ', '.join(bad)}"); return not bad


def run():
    sys.path.insert(0, os.path.join(DYN, "scripts/backtests")); import stamp
    f = open(os.path.join(HERE, "out", "lab.txt"), "x")      # once
    def say(t): print(t, flush=True); f.write(t + "\n"); f.flush()
    say(stamp.stamp(__file__) or ""); rows, totals = load(); set_ten(rows); n = set_strict(rows); verdict = False
    say(f"J176. {sum(r['season'] in YEARS for r in rows)} drafted men, 2012-2026 (ADP under 400); 12 teams, one QB two RB two WR one TE one flex; {DRAWS * 12:,} drafts a summer a list; 2026 Weeks 1-14, no champion; {n} strict calls")
    for half in (False, True):
        word = "HALF PPR" if half else "FULL PPR"; show(drafts(rows, totals, half, "others", YEARS, (12,)), YEARS, f"{word}, calls from the other seasons, 2012-2026", say)
        early = drafts(rows, totals, half, "earlier", EARLIER, D.MAIN); show(early, EARLIER, f"{word}, calls from earlier seasons only, 2016-2026", say)
        say(f"  {word}, THE PLAN ON TOP OF OUR LIST, 2016-2025, earlier seasons only, leagues of 8 to 16"); yes = steer(early, say); steer(early, say, OURS_P, OURS)
        if not half: verdict = yes
    say(f"\nTHE RULE, full PPR: the helper {'STEERS BY THE PLAN on top of our list' if verdict else 'goes by the list alone; the plan stays advice in words'}"); f.close()


if __name__ == "__main__":
    a = (sys.argv[1:] or ["--selftest"])[0]
    if a == "--selftest": sys.exit(0 if selftest() else 1)
    elif a == "--run": run()
