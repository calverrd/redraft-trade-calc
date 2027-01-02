"""J171: which position when, and what VORP is good for in a draft (PLAN.md). Plans graded on winning the league, by league size.

    P=~/draft_lab/venv/bin/python
    $P -W ignore lab.py --selftest | --dry | --power | --run     (three seasons at a time; WORKERS=n)
Reads ~/guide_lab/cache/rows_mended.pkl (ROWS) with this repo's own code; builds strategy_sim.c with gcc. Prints totals, no player."""
import copy, itertools, math, os, pickle, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from scipy.stats import t as student
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, "..", "..", "preseason"))
import preseason as P, fit_model as F, simulate as S
from preseason import POS, WAIVER_BAND, WAIVER_SEASONS, WEEKS, CURVE_MAXADP, MAXADP
ROWS = os.path.expanduser(os.environ.get("ROWS", "~/guide_lab/cache/rows_mended.pkl")); WORKERS = int(os.environ.get("WORKERS", 3))
SEASONS = tuple(range(2012, 2026))      # a champion needs Weeks 16 and 17: 2026's stay shut until the season is final
SIZES = {8: dict(rounds=13, po=4), 10: dict(rounds=13, po=6), 12: dict(rounds=13, po=6), 16: dict(rounds=13, po=6), 24: dict(rounds=11, po=6)}      # teams: skill rounds, playoff teams
STARTS, FLEX = (1, 2, 2, 1), 1      # QB, RB, WR, TE and one flex: the guide's default
SHORT = {16: (2014,), 24: (2012, 2014)}      # summers whose ADP file has too few men for that many teams
MAIN = (8, 10, 12, 16)      # the sizes averaged for the rule; 24 is shown by itself
DRAWS, SCHEDULES = 120, 5      # drafts a slot, seasons' schedules a draft
VET, RISKY, LATER = 2, (19, 36), 24.0      # a back with two seasons or more behind him, 19th to 36th back by ADP, is taken this many picks later
ANY = 9
NEED, ALPHA = 10, .05      # of 14 seasons


def plan(least=(), most=(), one=0, order="adp", late=False, other=None):
    """least: (position, by the end of round, how many); most: (position, through round, how many); one: at most one of QB and TE through
    that round; late: only for the back half of the draft slots, the others follow the plan `other`."""
    lo = np.zeros((16, 4), int); hi = np.full((16, 4), ANY); joint = np.full(16, ANY)
    for p, by, n in least: lo[by - 1, POS.index(p)] = max(lo[by - 1, POS.index(p)], n)
    for p, through, n in most: hi[:through, POS.index(p)] = np.minimum(hi[:through, POS.index(p)], n)
    joint[:one] = 1
    return dict(lo=lo, hi=hi, joint=joint, order=order, late=late, other=other)


FIVE = dict(least=[("RB", 2, 1), ("WR", 5, 2)], most=[("RB", 5, 2)], one=5)
BASE = "best player by ADP"
PLANS = {
    BASE: plan(),
    # the first family: what the owner and the guides say matters most
    "first back by round 2": plan(least=[("RB", 2, 1)]),
    "pass on veteran backs 19-36": plan(order="young"),
    "the whole plan": plan(order="young", **FIVE),
    "ADP moved by VORP for the league's size": plan(order="sized"),
    "half ADP, half VORP": plan(order="half"),
    # the second family
    "straight VORP": plan(order="vorp"),
    "backs in rounds 1 and 2": plan(least=[("RB", 1, 1), ("RB", 2, 2)]),
    "two backs from a late slot, else one": plan(least=[("RB", 1, 1), ("RB", 2, 2)], late=True, other="first back by round 2"),
    "one or two backs, two or more receivers, one QB or TE in five rounds": plan(**FIVE),
    "one back early, no more until round 6": plan(least=[("RB", 2, 1)], most=[("RB", 5, 1)]),
    "no back until round 6": plan(most=[("RB", 5, 0)]),
    "three backs in four rounds": plan(least=[("RB", 4, 3)]),
    "three receivers in four rounds": plan(least=[("WR", 4, 3)]),
    "not both a QB and a TE in six rounds": plan(one=6),
    "no QB or TE in six rounds": plan(most=[("QB", 6, 0), ("TE", 6, 0)]),
    "QB by round 3": plan(least=[("QB", 3, 1)]),
    "TE by round 3": plan(least=[("TE", 3, 1)]),
    "no QB before round 8": plan(most=[("QB", 7, 0)]),
    "no QB before round 10": plan(most=[("QB", 9, 0)]),
    "no TE before round 8": plan(most=[("TE", 7, 0)]),
}
NAMES = list(PLANS); FIRST = NAMES[1:6]; SECOND = NAMES[6:]
ORDERS = ("adp", "young", "sized", "half", "vorp")
_bin = None


def binary():
    global _bin
    if not _bin:
        b = os.path.join(tempfile.mkdtemp(prefix="strategy-"), "strategy_sim")
        subprocess.run(["gcc", "-O3", "-march=native", "-o", b, os.path.join(HERE, "strategy_sim.c"), "-lm"], check=True); _bin = b
    return _bin


def load():
    rows, totals = pickle.load(open(ROWS, "rb")); return [r for r in rows if r["adp"] < 400], totals


def waiver(totals, season, half, teams):
    """preseason.waiver_levels with its bands (set for 12 teams) stretched to the league's size"""
    out = {}
    for p, (a, b) in WAIVER_BAND.items():
        a, b = round((a - 1) * teams / 12), round(b * teams / 12); v = []
        for y in range(season - WAIVER_SEASONS, season):
            pg = sorted((sum(x[half] for x in s["wk"].values()) / s["g"] for s in totals[y].values() if s["pos"] == p and s["g"] >= 8), reverse=True)
            part = pg[a:b] or pg[-3:]; v.append(sum(part) / len(part))
        out[p] = sum(v) / len(v)
    return out


def fits(pairs):
    x, y = zip(*pairs); return np.polyfit(np.log(x), y, 1)


class Season:
    """One summer: who was drafted where, and what the other seasons say a spot is worth. Nothing of its own results is in any order."""
    def __init__(self, rows, totals, season, half):
        self.half, self.season, self.totals = half, season, totals
        self.te = sorted((r for r in rows if r["season"] == season), key=lambda r: r["adp"])
        self.rest = [r for r in rows if r["season"] != season and r["season"] in SEASONS and r["adp"] <= CURVE_MAXADP]
        self.game = {}
        for p in POS:
            t = [(r["adp"], np.mean([v[half] for w, v in r["wk"].items() if w <= WEEKS])) for r in self.rest if r["pos"] == p and sum(w <= WEEKS for w in r["wk"]) >= 4]; self.game[p] = fits(t)
        self.v = {}

    def vorp(self, teams):
        """Each man's expected points a week over the waiver wire of a league this size: a line in log ADP per position, from the other seasons, a missed week = the waiver man"""
        if teams in self.v: return self.v[teams]
        lev = {y: waiver(self.totals, y, self.half, teams) for y in {r["season"] for r in self.rest}}; got = {p: [] for p in POS}
        for r in self.rest: got[r["pos"]].append((r["adp"], sum(v[self.half] - lev[r["season"]][r["pos"]] for w, v in r["wk"].items() if w <= WEEKS) / WEEKS))
        line = {p: fits(got[p]) for p in POS}; every = fits([x for p in POS for x in got[p]])
        self.v[teams] = (np.array([np.polyval(line[r["pos"]], math.log(r["adp"])) for r in self.te]), np.array([np.polyval(every, math.log(r["adp"])) for r in self.te])); return self.v[teams]

    def orders(self, teams):
        adp = np.array([r["adp"] for r in self.te]); place, k = np.zeros(len(adp), int), {p: 0 for p in POS}
        for i, r in enumerate(self.te): k[r["pos"]] += 1; place[i] = k[r["pos"]]
        old = np.array([r["pos"] == "RB" and (r.get("yexp") or 0) >= VET for r in self.te]) & (place >= RISKY[0]) & (place <= RISKY[1])
        v, g = self.vorp(teams); v12, g12 = self.vorp(12)
        return dict(adp=-adp, young=-(adp + LATER * old), sized=g12 + v - v12, half=(g + v) / 2, vorp=v)


def simulate(S_, teams, plans, orders=None, draws=DRAWS, schedules=SCHEDULES, trace=0, starts=STARTS, flex=FLEX):
    """{plan: array of slots x (points over the league, first in points, playoffs, champion, QB, RB, WR, TE)}"""
    o = orders or S_.orders(teams); keys = list(o); names = list(plans); lev = waiver(S_.totals, S_.season, S_.half, teams); reg = 13 if S_.season <= 2020 else 14
    out = [f"{len(S_.te)} {len(keys)} {len(names)} " + " ".join("%.3f" % lev[p] for p in POS)]
    for n in names:
        q = plans[n]; rest = names.index(q["other"]) if q["late"] else 0
        out.append(f"{keys.index(q['order'])} {teams // 2 + 1 if q['late'] else 1} {rest} " + " ".join(" ".join(map(str, [*q["lo"][r], *q["hi"][r], q["joint"][r]])) for r in range(16)))
    for i, r in enumerate(S_.te):
        out.append(f"{POS.index(r['pos'])} {r['adp']:.2f} {max(0.0, np.polyval(S_.game[r['pos']], math.log(r['adp']))):.3f} " + " ".join("%.2f" % r["wk"][w][S_.half] if w in r["wk"] else "-999" for w in range(1, 18)) + " " + " ".join("%.5f" % o[k][i] for k in keys))
    with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False) as f: f.write("\n".join(out) + "\n")
    a = [binary(), f.name, teams, *starts, flex, SIZES[teams]["rounds"], draws, S.NOISE, S.PRIOR_GAMES, reg, SIZES[teams]["po"], schedules, trace]
    r = subprocess.run([str(x) for x in a], capture_output=True, text=True); os.unlink(f.name)
    if r.returncode: raise RuntimeError(f"strategy_sim failed ({r.returncode})")
    res = {n: np.zeros((teams, 8)) for n in names}; picks = []
    for l in r.stdout.splitlines():
        x = l.split()
        if x[0] == "T": picks.append(tuple(map(int, x[1:])))
        else: res[names[int(x[0])]][int(x[1]) - 1] = [float(y) for y in x[2:]]
    return (res, picks) if trace else res


def every(rows, totals, half, plans=PLANS, sizes=tuple(SIZES), seasons=SEASONS, order_of=None, **k):
    """{(teams, season): {plan: means over the slots}}"""
    binary(); made = {s: Season(rows, totals, s, half) for s in seasons}; jobs = [(n, s) for n in sizes for s in seasons if s not in SHORT.get(n, ())]
    def one(j):
        n, s = j; r = simulate(made[s], n, plans, order_of(made[s], n) if order_of else None, **{"draws": DRAWS, **k}); return j, {p: v.mean(0) for p, v in r.items()}
    with ThreadPoolExecutor(WORKERS) as ex: return dict(ex.map(one, jobs))


def against(res, name, col, sizes=MAIN, base=BASE, seasons=SEASONS):
    """One number a season: the plan less the base, averaged over the league sizes. Titles in fair shares (1 = one team's share)."""
    out = []
    for s in seasons:
        v = [(res[n, s][name][col] - res[n, s][base][col]) * (n if col in (1, 3) else 1) for n in sizes if (n, s) in res]
        if v: out.append(np.mean(v))
    return np.array(out)


def rng(d):
    m, e = d.mean(), d.std(ddof=1) / math.sqrt(len(d)) * student.ppf(.975, len(d) - 1); return m, m - e, m + e


def family(D):
    """Two-sided p for each plan, corrected for the number tried: every way of turning the seasons' signs, the largest |t| of the family"""
    X = np.array(D); n = X.shape[1]; T = lambda Y: Y.mean(-1) / (Y.std(-1, ddof=1) / math.sqrt(n) + 1e-12); t = np.abs(T(X)); big = []
    for s in itertools.batched(itertools.product((1, -1), repeat=n), 1024): big.append(np.abs(T(X[None] * np.array(s)[:, None, :])).max(1))
    big = np.concatenate(big); return [(big >= x - 1e-9).mean() for x in t]


def verdicts(res, seasons=SEASONS):
    out = {}
    for fam in (FIRST, SECOND):
        D = [against(res, n, 3, seasons=seasons) for n in fam]
        for n, d, p in zip(fam, D, family(D)): out[n] = (d, p, "PASSES" if p < ALPHA and d.mean() > 0 and (d > 0).sum() >= NEED else "COSTS YOU" if p < ALPHA and d.mean() < 0 and (d < 0).sum() >= NEED else "level")
    return out


def show(res, tag, say):
    say(f"\n{tag}")
    b = {n: np.mean([res[n, s][BASE] for s in SEASONS if (n, s) in res], 0) for n in SIZES}
    say("  " + BASE + ": " + "; ".join(f"{n} teams {b[n][0]:+.1f} a week, champion {100 * b[n][3]:.1f}% (fair share {100 / n:.1f}%), {b[n][4]:.1f} QB {b[n][5]:.1f} RB {b[n][6]:.1f} WR {b[n][7]:.1f} TE" for n in SIZES))
    V = verdicts(res)
    for head, fam in (("the first family", FIRST), ("the second family", SECOND)):
        say(f"  {head}: champion against {BASE}, in fair shares (8 to 16 teams; +0.10 is a tenth more titles) | seasons better | p for the family | points a week at 8, 10, 12, 16, 24 teams | titles in 100 at 12 | men QB RB WR TE at 12")
        for n in fam:
            d, p, w = V[n]; m, a, z = rng(d); x = np.mean([res[12, s][n] for s in SEASONS], 0)
            say(f"    {n}: {m:+.2f} [95% {a:+.2f}, {z:+.2f}] | {(d > 0).sum()} of {len(d)} | {p:.3f} {w} | " + " ".join(f"{against(res, n, 0, (k,)).mean():+.1f}" for k in SIZES) + f" | {100 * x[3]:.1f} | {x[4]:.1f} {x[5]:.1f} {x[6]:.1f} {x[7]:.1f}")
    return V


def by_size(res, say):
    """Small leagues (8, 10) less large ones (16, 24), points a week"""
    for n in ("QB by round 3", "TE by round 3", "no QB before round 10", "ADP moved by VORP for the league's size", "first back by round 2"):
        d = []
        for s in SEASONS:
            lo = [res[k, s][n][0] - res[k, s][BASE][0] for k in (8, 10)]; hi = [res[k, s][n][0] - res[k, s][BASE][0] for k in (16, 24) if (k, s) in res]
            if hi: d.append(np.mean(lo) - np.mean(hi))
        m, a, z = rng(np.array(d)); say(f"    {n}: {m:+.2f} a week better in small leagues [95% {a:+.2f}, {z:+.2f}], {(np.array(d) > 0).sum()} of {len(d)}")


def vorp_sizes(res, say):
    """The three VORP orders at each size, and the plan's second way in for the league's size: 8 and 24 teams together, points a week"""
    for n in (FIRST[3], FIRST[4], "straight VORP"):
        say(f"    {n}: " + "; ".join(f"{k} teams {100 * (x := rng(against(res, n, 3, (k,))))[0] / k:+.1f} titles in 100 [{100 * x[1] / k:+.1f}, {100 * x[2] / k:+.1f}]" for k in SIZES if not (n == FIRST[3] and k == 12)))
    d = against(res, FIRST[3], 0, (8, 24), seasons=[s for s in SEASONS if (24, s) in res]); m, a, z = rng(d); w = "HOLDS" if a > 0 else "doesn't hold"
    say(f"    {FIRST[3]}, 8 and 24 teams together: {m:+.2f} points a week [95% {a:+.2f}, {z:+.2f}], {(d > 0).sum()} of {len(d)}: {w}"); return w


# ---------- part two: our players in ADP's pattern of positions ----------
OWN = tuple(range(2016, 2026)); OWN_NEED = 8      # of 10
OWN_PLANS = {BASE: plan(), "our order (one round at most)": plan(order="ours"), "ADP's positions, our players": plan(order="pattern")}


def calls(rows):
    """Each summer's calls from the seasons before it, without the experts' ranks: the ten signals of 2027's guide"""
    for r in rows: r["expert_place"] = None      # as in 2027: the ranks are out, and a signal that isn't there counts for nothing
    ok = F.usable(rows); F.set_calls(ok, OWN, lambda y: [r for r in ok if r["season"] < y], "own")


def own_orders(S_, teams):
    past = [r for r in S_.rest if r["season"] < S_.season]; price = S.line(past, "spot_half" if S_.half else "spot_ppr")
    moved = [S.moved_adp(price, r, r.get("own", 0.0) if not r["out"] else 0.0, teams) for r in S_.te]; pattern = [0.0] * len(S_.te)
    for p in POS:
        spots = [i for i, r in enumerate(S_.te) if r["pos"] == p]
        for spot, i in zip(spots, sorted(spots, key=lambda i: moved[i])): pattern[i] = -S_.te[spot]["adp"]
    return dict(adp=-np.array([r["adp"] for r in S_.te]), ours=-np.array(moved), pattern=np.array(pattern))


def own(rows, totals, half, say):
    calls(rows); res = every(rows, totals, half, OWN_PLANS, seasons=OWN, order_of=own_orders); names = list(OWN_PLANS)
    for a, b in ((names[2], names[1]), (names[1], BASE), (names[2], BASE)):
        d = against(res, a, 3, base=b, seasons=OWN); q = against(res, a, 0, base=b, seasons=OWN); m, x, z = rng(d); u = rng(q)
        say(f"    {a} against {b}: {m:+.2f} fair shares of titles [95% {x:+.2f}, {z:+.2f}], {(d > 0).sum()} of {len(d)} | {u[0]:+.2f} a week [{u[1]:+.2f}, {u[2]:+.2f}], {(q > 0).sum()} of {len(q)}")
    d = against(res, names[2], 3, base=names[1], seasons=OWN); m, x, z = rng(d); w = "PASSES" if x > 0 and (d > 0).sum() >= OWN_NEED else "level" if z > 0 else "WORSE"
    say(f"    ADP's pattern with our players against our order: {w}"); return w


# ---------- checks ----------
def made_up(rows, seed, worth=None, spread=3.2):
    """The real summers' prices with made-up results: a spot is worth the same over the waiver wire at every position (so no plan should matter much), plus worth = {(position, from ADP, to ADP): points a week}"""
    g = np.random.default_rng(seed); out = []
    for r in rows:
        r = dict(r); base = dict(QB=15.5, RB=8.0, WR=8.0, TE=7.5)[r["pos"]]; x = base + max(0.0, 11.5 - 2.1 * math.log(r["adp"])) + g.normal(0, spread)
        for (p, a, b), d in (worth or {}).items():
            if r["pos"] == p and a <= r["adp"] <= b: x += d
        r["wk"] = {w: (v := max(0.0, g.normal(max(x, 0.5), 6.0)), v) for w in range(1, 18) if g.uniform() > .15}; out.append(r)
    return out


def selftest():
    bad = []
    def ok(name, x, more=""): print(("ok   " if x else "FAIL ") + name + (f": {more}" if more else ""), flush=True); bad.append(name) if not x else None
    rows, totals = load(); Z = Season(rows, totals, 2023, False)
    ok("plans", len(PLANS) == 21 and len(FIRST) == 5 and len(SECOND) == 15, f"{len(FIRST)} and {len(SECOND)} against the base")
    o = Z.orders(12); lev = P.waiver_levels(totals, 2023, False); ok("waiver levels at 12 teams are the guide's", all(abs(lev[p] - waiver(totals, 2023, False, 12)[p]) < 1e-9 for p in POS))
    big = {n: waiver(totals, 2023, False, n) for n in SIZES}; ok("the waiver wire gets thinner in bigger leagues, at every position", all(big[a][p] > big[b][p] for a, b in itertools.pairwise(SIZES) for p in POS), "; ".join(f"{n}: " + " ".join(f"{p} {big[n][p]:.1f}" for p in POS) for n in SIZES))
    old = S.play(S.season_file(Z.te, [list(-np.array([r["adp"] for r in Z.te]))], lev, Z.game, False), dict(teams=12, starts=STARTS, flex=1, rounds=13), draws=40, weeks=(1, 14))[0]; new = simulate(Z, 12, {BASE: plan()}, draws=40)[BASE].mean(0)
    ok("the same drafts as the guide's own simulator (points a week, first in points)", abs(old[0] - new[0]) < .002 and abs(old[2] - new[1]) < .002, f"{old[0]:.3f} and {new[0]:.3f}; {old[2]:.3f} and {new[1]:.3f}")
    i12 = np.argsort(-o["sized"], kind="stable"); ok("VORP for the league's size leaves a 12-team league's order alone", (i12 == np.argsort(-o["adp"], kind="stable")).all())
    ok("and moves it in every other size", all((np.argsort(-Z.orders(n)["sized"], kind="stable")[:60] != i12[:60]).any() for n in SIZES if n != 12))
    for n in (8, 12, 24):
        res, picks = simulate(Z, n, PLANS, draws=6, trace=6); kept = {k: [0, 0] for k in PLANS}; teams = {}
        for l, slot, d, r, p, man, y in picks: teams.setdefault((l, slot, d), []).append((r, p, man))
        for (l, slot, d), t in teams.items():
            q = PLANS[NAMES[l]]; q = PLANS[q["other"]] if q["late"] and slot < n // 2 + 1 else q; c = np.zeros(4, int); fine = True
            for r, p, man in t: c[p] += 1; fine &= bool((c >= q["lo"][r - 1]).all() and (c <= q["hi"][r - 1]).all() and c[0] + c[3] <= q["joint"][r - 1])
            kept[NAMES[l]][0] += fine; kept[NAMES[l]][1] += 1
        ok(f"{n} teams: every draft keeps its plan", all(a == b for a, b in kept.values()), "; ".join(f"{k} {a} of {b}" for k, (a, b) in kept.items() if a < b))
        sets = {NAMES[l]: [] for l in range(len(NAMES))}
        for (l, slot, d), t in sorted(teams.items()): sets[NAMES[l]].append(sorted(m for _, _, m in t))
        same = [k for k in NAMES[1:] if sets[k] == sets[BASE]]; ok(f"{n} teams: every plan changes somebody's team", same == (["ADP moved by VORP for the league's size"] if n == 12 else []), ", ".join(same) + (" (as it must at 12)" if n == 12 else ""))
    flat = [Season([dict(r, wk={w: (v := float(np.random.default_rng([k, i, w]).normal(12, 5)), v) for w in range(1, 18)}) for i, r in enumerate(rows) if r["season"] in (2022, 2023)], totals, 2023, False) for k in range(8)]
    for n in (8, 12, 24):
        x = np.mean([simulate(z, n, {BASE: plan()}, draws=40)[BASE].mean(0) for z in flat], 0); ok(f"{n} teams, players who are all alike: a fair share of titles and playoffs", abs(x[3] * n - 1) < .1 and abs(x[2] - SIZES[n]["po"] / n) < .04, f"{x[3] * n:.2f} shares, playoffs {x[2]:.2f} of {SIZES[n]['po'] / n:.2f}")
    noise = [dict(r, wk={w: (99.0, 99.0) for w in range(1, 18)}) if r["season"] == 2023 else r for r in rows]; z = Season(noise, totals, 2023, False); ok("a season's own results are in none of its orders", all(np.allclose(z.orders(16)[k], Z.orders(16)[k]) for k in ORDERS))
    d = np.random.default_rng(3).normal(0, 1, (5, 14)); p = family(d); ok("the family's p is never under the plain one", all(a >= 2 * student.sf(abs(x.mean() / (x.std(ddof=1) / math.sqrt(14))), 13) * .9 for a, x in zip(p, d)), " ".join(f"{x:.2f}" for x in p))
    ok("a plan that always gains passes, one that always loses costs you", family(np.vstack([np.ones(14) + d[0] * .1, d[1:]]))[0] < .01)
    calls(rows); k = own_orders(Season(rows, totals, 2023, False), 12); te = Season(rows, totals, 2023, False).te; seq = lambda v: [te[i]["pos"] for i in np.argsort(-v, kind="stable")]
    ok("our players in ADP's pattern: the same positions in the same order, other men", seq(k["pattern"]) == seq(k["adp"]) and (np.argsort(-k["pattern"]) != np.argsort(-k["adp"])).any() and seq(k["ours"]) != seq(k["adp"]))
    print(f"self-test: {'all passed' if not bad else 'FAILED: ' + ', '.join(bad)}"); return not bad


def power(n=6):
    """Made-up results: how wide the yes-or-no numbers are, how often a family passes with nothing planted, and how big an edge has to be"""
    rows, totals = load()
    for tag, worth in (("nothing planted", None), ("backs inside pick 30 worth 2 points a week more", {("RB", 1, 30): 2.0}), ("backs inside pick 30 worth 4 more", {("RB", 1, 30): 4.0})):
        wide, hit, means = [], [], []
        for k in range(n):
            res = every(made_up(rows, 1000 + k, worth), totals, False, draws=20, sizes=MAIN); V = verdicts(res); d = V["first back by round 2"][0]; r2 = V["backs in rounds 1 and 2"]
            wide.append(np.mean([rng(V[q][0])[2] - V[q][0].mean() for q in FIRST])); hit.append((V["first back by round 2"][2], r2[2], sum(v[2] != "level" for v in V.values()))); means.append((d.mean(), r2[0].mean(), against(res, "backs in rounds 1 and 2", 0).mean()))
        m = np.mean(means, 0); print(f"{tag} ({n} made-up histories): half a range is {np.mean(wide):.2f} fair shares | first back by round 2 {m[0]:+.2f}, passes in {sum(h[0] == 'PASSES' for h in hit)} | backs in rounds 1 and 2 {m[1]:+.2f} ({m[2]:+.1f} a week), passes in {sum(h[1] == 'PASSES' for h in hit)} | plans called in all {[h[2] for h in hit]}", flush=True)


def run(fake=None):
    sys.path.insert(0, os.path.expanduser("~/code/dtc-switch/scripts/backtests")); import stamp
    f = open(os.path.join(HERE, "out", "lab.txt"), "x") if fake is None else tempfile.TemporaryFile("w")      # once
    def say(t): print(t, flush=True); f.write(t + "\n"); f.flush()
    say(stamp.stamp(__file__) or ""); rows, totals = load(); n = sum(r["season"] in SEASONS for r in rows)
    if fake is not None:
        global DRAWS
        DRAWS = 4; rows = P.add_places(made_up(rows, fake)); [P.results([r for r in rows if r["season"] == y], P.waiver_levels(totals, y, h), h) for y in range(2012, 2027) for h in (False, True)]
    say(f"J171. {n} drafted men, 2012-2025 (ADP under 400), one QB two RB two WR one TE one flex; {DRAWS} drafts a slot, {SCHEDULES} schedules each; regular season Weeks 1-13 to 2020, 1-14 since; waiver fill-ins for that league size")
    res = every(rows, totals, False); V = show(res, "FULL PPR (decides)", say); say("  league size, points a week:"); by_size(res, say); say("  VORP by league size:"); vorp_sizes(res, say)
    say("\n  OUR PLAYERS IN ADP'S PATTERN OF POSITIONS, 2016-2025, calls from earlier seasons, no experts' ranks"); own(rows, totals, False, say)
    half = every(rows, totals, True); show(half, "HALF PPR (printed beside it)", say); vorp_sizes(half, say); own(rows, totals, True, say)
    if fake is None: pickle.dump(dict(ppr=res, half=half), open(os.path.join(HERE, "out", "cells.pkl"), "wb"))
    say("\nTHE RULE, full PPR: " + "; ".join(f"{k}: {v[2]}" for k, v in V.items() if v[2] != "level") if any(v[2] != "level" for v in V.values()) else "\nTHE RULE, full PPR: every plan is level with taking the best player by ADP"); f.close()


if __name__ == "__main__":
    a = sys.argv[1:] or ["--selftest"]
    if a[0] == "--selftest": sys.exit(0 if selftest() else 1)
    elif a[0] == "--power": power(*map(int, a[1:]))
    elif a[0] == "--dry": run(int(a[1]) if len(a) > 1 else 7)      # the whole printout on made-up results, few drafts
    elif a[0] == "--run": run()
