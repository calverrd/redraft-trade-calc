"""J173: who is worth more than his draft price when titles are decided (PLAN.md)?

    P=~/draft_lab/venv/bin/python
    $P -W ignore lab.py --selftest | --power | --run
Reads ~/guide_lab/cache/rows_mended.pkl (ROWS) with this repo's own code; the title part uses draft_strategy/ (J171). Prints totals, no player."""
import importlib.util, math, os, sys
import numpy as np
from scipy.stats import t as student
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, "..", "..", "preseason"))
import preseason as P
spec = importlib.util.spec_from_file_location("strategy", os.path.join(HERE, "..", "draft_strategy", "lab.py")); D = importlib.util.module_from_spec(spec); spec.loader.exec_module(D)
SEASONS = D.SEASONS      # 2012-2025: 2026's Weeks 16 and 17 stay shut
EARLY, LATE = (1, 9), 10      # weeks; late runs to the end of the fantasy season: 16 through 2020, 17 since
OLD = dict(RB=28, WR=30, TE=31)      # age at the start of the season
GROUPS = {"rookies": (lambda r: r["pos"] != "QB" and r.get("yexp") == 0, 1), "second-year men": (lambda r: r["pos"] != "QB" and r.get("yexp") == 1, 1), "older men": (lambda r: r["pos"] != "QB" and (r.get("age") or 0) >= OLD[r["pos"]], -1)}      # 1: should be worth more late, -1: less
SURE, NEED = 1 - .05 / 3, 10      # three questions; of 14 seasons
MOVE = 12.0      # title part: picks sooner (or later)


def last(y): return 16 if y <= 2020 else 17


def windows(rows, totals):
    """early, late, finals: his roster spot's points a week against his price in those weeks (a missed week = the waiver man; the price = that season's curve for those weeks at his position)"""
    for y in sorted({r["season"] for r in rows}):
        lev = P.waiver_levels(totals, y); S = [r for r in rows if r["season"] == y]
        for k, (a, b) in (("early", EARLY), ("late", (LATE, last(y))), ("finals", (last(y) - 2, last(y)))):
            for r in S: p = [v[0] for w, v in r["wk"].items() if a <= w <= b]; r["_s"] = (sum(p) + (b - a + 1 - len(p)) * lev[r["pos"]]) / (b - a + 1)
            for q in P.POS:
                t = [r for r in S if r["pos"] == q and r["adp"] <= P.CURVE_MAXADP]; cf = np.polyfit([math.log(r["adp"]) for r in t], [r["_s"] for r in t], 2)
                for r in t: r[k] = r["_s"] - float(np.polyval(cf, math.log(r["adp"])))
    return rows


def load():
    rows, totals = D.load(); rows = [r for r in rows if r["season"] in SEASONS]; return windows(rows, totals), totals


def usable(rows): return [r for r in rows if r["adp"] <= P.MAXADP and not r["out"]]


def rng(d, sure=.95): d = np.array(d, float); m, e = d.mean(), d.std(ddof=1) / math.sqrt(len(d)) * student.ppf(1 - (1 - sure) / 2, len(d) - 1); return m, m - e, m + e


def group(rows, name, key):
    """by season: the group's average less everybody else's at the same positions"""
    f, _ = GROUPS[name]; out = []
    for y in SEASONS:
        t = [r for r in rows if r["season"] == y and r["pos"] != "QB"]; g, o = [r[key] for r in t if f(r)], [r[key] for r in t if not f(r)]; out.append(np.mean(g) - np.mean(o) if g else np.nan)
    return np.array(out)


def verdict(rows, say=lambda t: None):
    ok = usable(rows); out = {}
    for n, (f, sign) in GROUPS.items():
        d = sign * group(ok, n, "late"); m, lo, hi = rng(d, SURE); right = int((d > 0).sum()); out[n] = lo > 0 and right >= NEED
        e, z, c = (rng(group(ok, n, k)) for k in ("early", "finals", "late")); g = rng(group(ok, n, "late") - group(ok, n, "early"))
        say(f"  {n} ({sum(f(r) for r in ok)} men): from Week {LATE} on {c[0]:+.2f} a week against the price [98.3% {min(sign * lo, sign * hi):+.2f}, {max(sign * lo, sign * hi):+.2f}], the expected way in {right} of 14: {'PASSES' if out[n] else 'no pass'} | Weeks 1-9 {e[0]:+.2f} [95% {e[1]:+.2f}, {e[2]:+.2f}] | late less early {g[0]:+.2f} [{g[1]:+.2f}, {g[2]:+.2f}] | the last three weeks {z[0]:+.2f} [{z[1]:+.2f}, {z[2]:+.2f}]")
        for p in ("RB", "WR", "TE"):
            t = [r for r in ok if f(r) and r["pos"] == p]; say(f"      {p} ({len(t)}): early {np.mean([r['early'] for r in t]):+.2f}, late {np.mean([r['late'] for r in t]):+.2f}") if t else None
    return out


def titles(rows, totals, names, say, **k):
    """ADP with the group moved up (or down) twelve picks, against ADP: shares of titles, by season, 8 to 16 teams"""
    plans = {D.BASE: D.plan(), **{n: D.plan(order=n) for n in names}}
    def order(S, teams): adp = np.array([r["adp"] for r in S.te]); return dict(adp=-adp, **{n: -(adp - GROUPS[n][1] * MOVE * np.array([GROUPS[n][0](r) for r in S.te])) for n in names})
    res = D.every(rows, totals, False, plans, sizes=D.MAIN, seasons=SEASONS, order_of=order, **k); out = {}
    for n in names:
        d, q = D.against(res, n, 3), D.against(res, n, 0); m, lo, hi = rng(d); u = rng(q); out[n] = lo > 0 and (d > 0).sum() >= NEED
        say(f"  {n}, {MOVE:.0f} picks {'sooner' if GROUPS[n][1] > 0 else 'later'} than ADP: {m:+.2f} fair shares of titles [95% {lo:+.2f}, {hi:+.2f}], better in {(d > 0).sum()} of 14 | {u[0]:+.2f} points a week [{u[1]:+.2f}, {u[2]:+.2f}]: {'PASSES' if out[n] else 'no pass'}")
    return out


def planted(rows, totals, seed, late):
    g = np.random.default_rng(seed); out = []
    for r in D.made_up(rows, seed, spread=4.0):
        if GROUPS["rookies"][0](r): r["wk"] = {w: (v[0] + late * (w >= LATE), v[1]) for w, v in r["wk"].items()}
        out.append(r)
    return windows(out, totals)


def selftest():
    bad = []
    def ok(n, x, more=""): print(("ok   " if x else "FAIL ") + n + (f": {more}" if more else ""), flush=True); bad.append(n) if not x else None
    rows, totals = load(); u = usable(rows)
    for n, (f, _) in GROUPS.items(): c = [sum(f(r) for r in u if r["season"] == y) for y in SEASONS]; ok(f"{n}: some every season", min(c) >= 5, " ".join(map(str, c)))
    ok("age and years known", np.mean([r.get("age") is not None and r.get("yexp") is not None for r in u]) > .95, f"{np.mean([r.get('age') is not None and r.get('yexp') is not None for r in u]):.3f}")
    ok("no week after the fantasy season counts", all(last(y) in (16, 17) for y in SEASONS) and last(2020) == 16 and last(2021) == 17); ok("a group's late and early numbers aren't the same", any(abs(r["early"] - r["late"]) > 1 for r in u))
    ok("everybody together is level with the price in both parts", all(abs(np.mean([r[k] for r in rows if r["adp"] <= 250 and r["season"] == y])) < .01 for k in ("early", "late") for y in SEASONS))
    z = verdict(planted(rows, totals, 5, 5.0)); ok("five points a week planted on rookies from Week 10 passes, the others don't", z["rookies"] and not z["older men"], str(z))
    t = titles(planted(rows, totals, 5, 8.0), totals, ["rookies"], print, draws=6); print(f"self-test: {'all passed' if not bad else 'FAILED: ' + ', '.join(bad)}"); return not bad


def power(n=20):
    rows, totals = load()
    for late in (0.0, 1.0, 2.0):
        v = [verdict(planted(rows, totals, 300 + k, late)) for k in range(n)]; print(f"rookies worth {late} more from Week 10 on ({n} made-up histories): rookies pass in {sum(x['rookies'] for x in v)}, second-year men in {sum(x['second-year men'] for x in v)}, older men in {sum(x['older men'] for x in v)}", flush=True)


def run():
    sys.path.insert(0, os.path.expanduser("~/code/dtc-switch/scripts/backtests")); from stamp import stamp
    f = open(os.path.join(HERE, "out", "lab.txt"), "x")      # once
    def say(t): print(t, flush=True); f.write(t + "\n"); f.flush()
    say(stamp(__file__)); rows, totals = load(); say(f"J173. {len(usable(rows))} drafted men at picks 1-200, 2012-2025, full PPR, a missed week = the waiver man; against everybody else at RB, WR and TE"); v = verdict(rows, say)
    names = [n for n in GROUPS if v[n]]; say("\n  TITLES" + ("" if names else ": not run, no group passed")); titles(rows, totals, names, say) if names else None; f.close()


if __name__ == "__main__":
    a = sys.argv[1:] or ["--selftest"]
    if a[0] == "--selftest": sys.exit(0 if selftest() else 1)
    elif a[0] == "--power": power(*map(int, a[1:]))
    elif a[0] == "--run": run()
