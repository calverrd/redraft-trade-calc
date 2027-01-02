"""J174 (PLAN.md): after Weeks 4, 6 and 8, is our rest-of-season number too low on rookies?
  DATA= INJ= DP= TMP= (as ros_mends/read.py)  python3 lab.py {--selftest | --luck N | --run}
Reads the projections J157 wrote to TMP and that lab's own code. Prints totals, no player, no expert's rank."""
import importlib.util, io, os, sys, contextlib, warnings
import numpy as np, pandas as pd
warnings.filterwarnings("ignore"); HERE = os.path.dirname(os.path.abspath(__file__))
argv, sys.argv = sys.argv, sys.argv[:1]; sp = importlib.util.spec_from_file_location("read157", os.path.join(HERE, "..", "ros_mends", "read.py")); R = importlib.util.module_from_spec(sp); sp.loader.exec_module(R); sys.argv = argv
WHEN, LATER, POS = (4, 6, 8), (10, 12, 14), ("RB", "WR", "TE"); NEED, DRAWS = 4, 4000      # of 5 seasons


def rows():
    """the build as it stands on J157's pool: season, k, pid, position, got (points a team game left), said; both sets; and whether it was his first season"""
    with contextlib.redirect_stdout(io.StringIO()):
        A, B = R.lab("before"), R.lab("mended"); a, b = A["base"], B["base"]; out = {}
        for m in R.SETS:
            N = R.numbers(A, {m: A["attach"](R.combine(A, a, a), m)}, {m: A["attach"](R.combine(A, a, b), m)}, m); D = A["pool"](N)[["pid", "season", "k", "position", "y_PPR", "new_PPR"]]; out[m] = D.rename(columns={"y_PPR": "got", "new_PPR": "said"})
    first = pd.concat([pd.read_csv(f"{R.DATA}/stats_{y}.csv", usecols=["player_id", "season"], low_memory=False).drop_duplicates() for y in range(2011, 2026)]).groupby("player_id").season.min()
    ids = pd.read_csv(f"{R.DP}/db_playerids.csv", dtype=str)[["gsis_id", "draft_year"]].dropna(); ids = ids[ids.gsis_id != "NA"].drop_duplicates("gsis_id").set_index("gsis_id").draft_year
    for D in out.values(): y = pd.to_numeric(D.pid.map(ids), errors="coerce"); D["rookie"] = np.where(y.notna(), y == D.season, D.pid.map(first) == D.season); D["off"] = D.got - D.said
    return out


def edge(D, ks=WHEN):
    """rookies' miss less the other men's at the same position, signed (+: the number was too low on them): all, its range redrawing men, by season"""
    D = D[D.k.isin(ks) & D.position.isin(POS)].copy(); D["d"] = D.off - D[~D.rookie].groupby(["season", "position"]).off.mean().reindex(pd.MultiIndex.from_frame(D[["season", "position"]])).values
    Q = D[D.rookie]; v = Q.groupby(["pid"]).d.agg(["sum", "count"]).values; r = v[np.random.default_rng(7).integers(0, len(v), (DRAWS, len(v)))].sum(1); return Q.d.mean(), *np.percentile(r[:, 0] / r[:, 1], [2.5, 97.5]), Q.groupby("season").d.mean(), len(Q), Q.pid.nunique(), Q.groupby("position").d.agg(["mean", "count"])


def verdict(F, say=lambda t: None):
    res = {m: edge(D) for m, D in F.items()}
    for m, (d, lo, hi, s, n, men, p) in res.items():
        say(f"  {R.SETS[m]}, after Weeks 4, 6 and 8: rookies went on to score {d:+.2f} a game more than we said, next to the other men [95% {lo:+.2f}, {hi:+.2f}] ({n} rows of {men} rookies) | " + " ".join(f"{y} {v:+.2f}" for y, v in s.items()) + " | " + " ".join(f"{q} {x['mean']:+.2f} ({x['count']:.0f})" for q, x in p.iterrows()))
        x = edge(F[m], LATER); say(f"      after Weeks 10, 12 and 14: {x[0]:+.2f} [{x[1]:+.2f}, {x[2]:+.2f}] ({x[5]} rookies)")
    return all(r[1] > 0 and (r[3] > 0).sum() >= NEED for r in res.values()), res


def dealt(F, seed, plant=0.0):
    """the rookie label dealt to other men of the same position and season; plant: points a game added to the dealt ones"""
    g = np.random.default_rng(seed); men = F["early"].groupby(["season", "position", "pid"]).rookie.first().reset_index(); men["rookie"] = men.groupby(["season", "position"]).rookie.transform(lambda x: g.permutation(x.values)); lab = men.set_index(["season", "pid"]).rookie; out = {}
    for m, D in F.items(): D = D.copy(); D["rookie"] = lab.reindex(pd.MultiIndex.from_frame(D[["season", "pid"]])).fillna(False).values.astype(bool); D["off"] = D.off + plant * D.rookie; out[m] = D
    return out


if __name__ == "__main__":
    a = sys.argv[1:] or ["--selftest"]; F = rows()
    if a[0] == "--selftest":
        bad = []
        def ok(n, x, more=""): print(("ok   " if x else "FAIL ") + n + (f": {more}" if more else "")); bad.append(n) if not x else None
        D = F["early"]; ok("J157's pool", abs(len(D) - 5760) <= 5, f"{len(D)} rows of {D.pid.nunique()} men"); ok("J157's miss comes back", abs((D.got - D.said).abs().mean() - 3.743) < .002, f"{(D.got - D.said).abs().mean():.3f}; weekend {(F['late'].got - F['late'].said).abs().mean():.3f}")
        c = D[D.rookie & D.k.isin(WHEN) & D.position.isin(POS)].groupby("season").pid.nunique(); ok("rookies every season", c.min() >= 10, " ".join(f"{y} {v}" for y, v in c.items())); ok("nobody is a rookie twice", D[D.rookie].groupby("pid").season.nunique().max() == 1)
        ok("three points planted on dealt rookies pass", verdict(dealt(F, 1, 3.0))[0]); print("self-test: " + ("all passed" if not bad else "FAILED: " + ", ".join(bad))); sys.exit(bool(bad))
    if a[0] == "--luck":
        for plant in (0.0, .5, 1.0, 1.5): v = [verdict(dealt(F, 100 + k, plant)) for k in range(int(a[1]))]; print(f"dealt rookies worth {plant} more: passes {sum(x[0] for x in v)} of {len(v)}; spread of the edge {np.std([x[1]['early'][0] for x in v]):.2f}", flush=True)
    if a[0] == "--run":
        sys.path.insert(0, os.path.expanduser("~/code/dtc-switch/scripts/backtests")); from stamp import stamp
        f = open(os.path.join(HERE, "out", "lab.txt"), "x")      # once
        def say(t): print(t, flush=True); f.write(t + "\n")
        say(stamp(__file__)); say("J174. The rest-of-season build as it stands (J157), 2021-2025, PPR, points a team game left through Week 17"); w, _ = verdict(F, say); say(f"  THE RULE: {'PASSES' if w else 'no pass'}"); f.close()
