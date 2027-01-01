"""J157 (PLAN.md). The rest-of-season build as it stands, graded.
  DATA=<stats_, ep_, games> INJ=<injuries_, roster_weekly_, games> DP=<db_fpecr.parquet, db_playerids.csv> TMP=<folder outside the repo> python3 read.py {preds SEASON | grade | --selftest}
preds: one season's projections by both builds (TMP). grade: once, out/read.txt; PAGE=<pickle of the dynasty page's own number> adds it. No file or line holds an expert's rank."""
import os, re, sys, warnings
import numpy as np, pandas as pd
warnings.filterwarnings("ignore"); HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.join(HERE, "..", "..", ".."); LAB = os.path.join(HERE, "..", "ros_lab")
DATA, INJ, DP, TMP = (os.path.expanduser(os.environ[k]) for k in ("DATA", "INJ", "DP", "TMP")); SIDES, SETS = ("before", "mended"), {"early": "Tuesday", "late": "weekend"}; KEEP, REFIT, DRAWS = .010, .005, 4000      # PLAN.md, "Hand-set"


def preds(S, last=2025):
    sys.argv = ["build_ros"]; sys.path.insert(0, os.path.join(ROOT, "scripts", "proj")); import build_ros as B; L = B.L; L.DATA = DATA; L.SEASONS = list(range(2015, S + 1)); moved = L.MOVED
    for side in SIDES:
        L.MOVED = moved if side == "mended" else {"none": "none"}; df, tg = L.load(); train = pd.concat([L.cutoff_frame(df, tg, s, k) for s in range(2016, S) for k in L.CUTOFFS]); models = L.fit_models(train, {})
        if side == "mended": B.steady(models, train)
        out = pd.concat([L.baseline_std(train, L.predict(models, L.cutoff_frame(df, tg, S, k), None, tg, {})) for k in L.CUTOFFS]); out = out.reset_index() if "pid" not in out else out; out.to_csv(f"{TMP}/{side}_{S}.csv", index=False); print(side, S, len(train), "rows taught,", len(out), "projected", flush=True)


def lab(side):
    """run 3 and run 4's own code, up to the grading, on one side's projections"""
    f = f"{TMP}/{side}.csv"; pd.concat([pd.read_csv(f"{TMP}/{side}_{S}.csv", low_memory=False) for S in range(2018, 2026)]).to_csv(f, index=False); ns = {"__file__": os.path.join(LAB, "run4.py"), "__name__": "run4"}; was, sys.argv = sys.argv, ["run4", f, INJ, DP, TMP]
    exec(compile(open(os.path.join(LAB, "run4.py")).read().split("mae = lambda x, c, f:")[0], "run4", "exec"), ns); sys.argv = was; return ns


def combine(ns, teach, b):
    """run 3's step on b's rows with weights from teach's: run 3 itself when the two are the same"""
    b, L3 = b.copy(), ns["lstsq"]; b["avail_f"] = b.p_avail; fin = b[[f"c_{s}" for s in ns["STATS"]]].copy(); fin.columns = ns["STATS"]
    for S in sorted(b.season.unique()):
        for p in ns["POOL"]:
            tr = teach[(teach.season < S) & (teach.position == p)]; te = (b.season == S) & (b.position == p)
            if tr.empty: continue
            a = L3(tr[["p_avail", "avail_to"]].values, tr.y_avail.values, np.ones(len(tr))); b.loc[te, "avail_f"] = np.clip(b.loc[te, ["p_avail", "avail_to"]].values @ a[:2] + a[2], .02, 1); t2 = tr[tr.ros_games > 0]
            for s in ns["STATS"]: c = L3(t2[[f"c_{s}", f"std_{s}"]].values, t2[f"y_{s}"].fillna(0).values, t2.ros_games.values.astype(float)); fin.loc[te, s] = np.clip(b.loc[te, [f"c_{s}", f"std_{s}"]].values @ c[:2] + c[2], 0, None)
    return ns["score_frame"](b, fin)


def numbers(ns, teach, b, mode):
    """run 4's step: season S by weights from teach's rows before it"""
    return pd.concat([ns["apply"](ns["fit"](teach[mode][teach[mode].season < S], mode), b[mode][b[mode].season == S], mode) for S in range(2021, 2026)])


def against(D, a, b, al=2.5):
    d = (D[a] - D.y).abs() - (D[b] - D.y).abs(); v = pd.DataFrame(dict(pid=D.pid, d=d)).groupby("pid").d.agg(["sum", "count"]).values; r = v[np.random.default_rng(7).integers(0, len(v), (DRAWS, len(v)))].sum(1); return d.mean(), *np.percentile(r[:, 0] / r[:, 1], [al, 100 - al]), d.groupby(D.season).mean()


def grade(page=None, say=print):
    A, B = lab("before"), lab("mended"); a, b = A["base"], B["base"]; same = combine(A, a, a); gap = (same.final_PPR - a.final_PPR).abs().max(); assert gap < 1e-6, gap      # the step above is run 3's own
    F = {n: {m: A["attach"](combine(A, t, x), m) for m in SETS} for n, t, x in (("before", a, a), ("as it stands", a, b), ("refitted", b, b))}; res = {}
    for m, day in SETS.items():
        N = {n: numbers(A, F["before"] if n != "refitted" else F["refitted"], F[n], m) for n in F}; k = ["pid", "season", "k"]; D = A["pool"](N["before"]); D = D[[*k, "position", "y_PPR", "new_PPR", "b1_PPR"]].rename(columns={"new_PPR": "before", "y_PPR": "y"})
        for n in ("as it stands", "refitted"): D = D.merge(N[n][[*k, "new_PPR", "y_PPR"]].rename(columns={"new_PPR": n, "y_PPR": f"y_{n}"}), on=k, how="left", validate="1:1"); assert D[n].notna().all() and np.allclose(D.y, D[f"y_{n}"]), (m, n)
        say(f"\n{day}: {len(D)} rows of {D.pid.nunique()} men, 2021-2025. Points a team game left, the miss: " + ", ".join(f"{n} {(D[n] - D.y).abs().mean():.3f}" for n in F) + f", his points a game so far by itself {(D.b1_PPR - D.y).abs().mean():.3f}")
        for x, o in (("as it stands", "before"), ("refitted", "before"), ("as it stands", "refitted")): d, lo, hi, s = against(D, x, o); res[m, x, o] = d; say(f"  {x} against {o}: {d:+.4f} [{lo:+.4f}, {hi:+.4f}] | " + " ".join(f"{y} {v:+.3f}" for y, v in s.items()))
        if page is not None:
            P = page[page.set == m]; Q = D.merge(P[[*k, "page", "y"]].rename(columns={"y": "y_page"}), on=k, how="inner", validate="1:1"); off = (Q.y - Q.y_page).abs(); assert len(Q) > .97 * len(D) and off.max() < .02, (len(Q), len(D), off.describe()); say(f"  the page's rule, {len(Q)} of them: {(Q.page - Q.y).abs().mean():.3f}")
            for x in ("before", "as it stands", "refitted"):
                d, lo, hi, s = against(Q, x, "page"); base = (Q.page - Q.y).abs(); say(f"  {x} against the page: {(Q[x] - Q.y).abs().mean():.3f}, {d:+.3f} [{lo:+.3f}, {hi:+.3f}], {100 * d / base.mean():+.1f}% | " + " ".join(f"{y} {100 * v / base[Q.season == y].mean():+.1f}%" for y, v in s.items()) + " | " + " ".join(f"{p} {((q[x] - q.y).abs() - (q.page - q.y).abs()).mean():+.3f}" for p, q in Q.groupby("position")))
    return res


def verdict(r):
    if any(r[m, "refitted", "before"] > KEEP for m in SETS): return "THE MENDS COME OUT"
    return "THE MENDS STAY, " + ("THE WEIGHTS ARE FITTED AGAIN NOW" if any(r[m, "as it stands", "refitted"] > REFIT for m in SETS) else "THE WEIGHTS WAIT FOR THE REFIT WITH 2026")


def main():
    if sys.argv[1:2] == ["preds"]: return preds(int(sys.argv[2]))
    if sys.argv[1:] == ["--selftest"]:
        f = lambda re_, st: verdict({**{(m, "refitted", "before"): re_ for m in SETS}, **{(m, "as it stands", "refitted"): st for m in SETS}}); assert "OUT" in f(.011, 0) and "WAIT" in f(.0099, .0049) and "AGAIN" in f(0, .0051); g = np.random.default_rng(1)
        D = pd.DataFrame(dict(pid=g.integers(0, 300, 4000), season=g.integers(2021, 2026, 4000), y=g.normal(10, 4, 4000))); D["a"], D["b"] = D.y + g.normal(0, 3, 4000), D.y + g.normal(0, 3.5, 4000); d, lo, hi, s = against(D, "a", "b"); assert lo < d < hi < 0 and len(s) == 5 and against(D, "a", "a")[0] == 0; print("self-test passes"); return
    out = os.path.join(HERE, "out", "read.txt")
    if os.path.exists(out): sys.exit("this has been run: out/read.txt is there")
    lines = []; say = lambda s: (print(s, flush=True), lines.append(s)); say("J157. " + "Training from 2016, projected 2018-2025, graded 2021-2025 (five seasons: the ranks' archive starts in October 2020), PPR, weeks left through Week 17")
    r = grade(pd.read_pickle(os.path.expanduser(os.environ["PAGE"])) if os.environ.get("PAGE") else None, say); say("\n-> " + verdict(r)); os.makedirs(os.path.dirname(out), exist_ok=True); open(out, "w").write("\n".join(lines) + "\n")


if __name__ == "__main__": main()
