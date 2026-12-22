"""Buy & Sell score with the old and the new Role Forecast (PLAN.md). usage: python3 run.py RAW_DIR ROLE_CSV WORK_DIR
RAW_DIR: stats_<season>.csv, ep_<season>.csv, games.csv, injuries_<season>.csv, roster_weekly_<season>.csv, db_fpecr.parquet, db_playerids.csv. ROLE_CSV: pid, season, week, v2, v3 after every game (role.py)."""
import hashlib, importlib.util, os, subprocess, sys, warnings
from datetime import datetime
import numpy as np, pandas as pd
from scipy.stats import spearmanr
warnings.filterwarnings("ignore")
HERE = os.path.dirname(os.path.abspath(__file__)); LAB = os.path.join(HERE, "..", "ros_lab"); RAW, ROLE, WORK = sys.argv[1:4]; os.makedirs(WORK, exist_ok=True)
git = lambda *a: subprocess.run(["git", *a], cwd=HERE, capture_output=True, text=True).stdout.strip()
print(f"stamp: PLAN.md sha256 {hashlib.sha256(open(HERE + '/PLAN.md', 'rb').read()).hexdigest()[:12]}, commit {git('log', '-1', '--format=%h at %cI', '--', 'PLAN.md') or 'NONE'}{', EDITED SINCE' if git('status', '--porcelain', '--', 'PLAN.md') else ''}; run {datetime.now().astimezone().isoformat(timespec='seconds')}")
preds = WORK + "/preds.csv.gz"
if not os.path.exists(preds):   # the lab's run 1, its ridge models only (what the live build uses)
    s = importlib.util.spec_from_file_location("ros_lab", LAB + "/ros_lab.py"); L = importlib.util.module_from_spec(s); s.loader.exec_module(L); L.DATA = RAW
    df, tg = L.load(); fr = {(y, k): L.cutoff_frame(df, tg, y, k) for y in range(2016, 2026) for k in L.CUTOFFS}; out = []
    for S in L.TEST:
        tr = pd.concat([fr[(y, k)] for y in range(2016, S) for k in L.CUTOFFS]); M = L.fit_models(tr, {})
        out += [L.baseline_std(tr, L.predict(M, fr[(S, k)], None, tg, {})) for k in L.CUTOFFS]; print("  season", S, "projected", flush=True)
    pd.concat(out).to_csv(preds, index=False)
argv, sys.argv = sys.argv, ["run4", preds, RAW, RAW, WORK]
src = open(LAB + "/run4.py").read().replace("HERE = os.path.dirname(os.path.abspath(__file__))", f"HERE = {LAB!r}").split('lines = ["# ROS lab, run 4')[0]
exec(compile(src, "run4", "exec")); sys.argv = argv
D = attach(base, "late"); D = pd.concat([apply(fit(D[D.season < S], "late"), D[D.season == S], "late") for S in range(2021, 2026)])
R = pd.read_csv(ROLE); D["season"], D["k"] = D.season.astype(int), D.k.astype(int); got = []
for (S, k), x in D.groupby(["season", "k"]):
    r = R[(R.season == S) & (R.week <= k)].sort_values("week").groupby("pid").tail(1).set_index("pid"); got.append(x.assign(v2=x.pid.map(r.v2), v3=x.pid.map(r.v3)))
D = pd.concat(got); n0 = len(D[D.position != "QB"]); D = D[D.position.isin(["RB", "WR", "TE"]) & (D.games >= 4) & D.ecr.notna() & D.v2.notna() & D.v3.notna()].copy()
D["y"] = D.y_PPR; D["lr"] = np.log(D.ecr); X = lambda d: np.column_stack([np.ones(len(d)), d.lr, d.lr ** 2])
for (S, p), x in D.groupby(["season", "position"]):
    o = D[(D.season != S) & (D.position == p)]; D.loc[x.index, "res"] = x.y - X(x) @ np.linalg.lstsq(X(o), o.y, rcond=None)[0]
D = D.reset_index(drop=True); g = D.groupby(["season", "k", "position"]); pct = lambda s: 100 * (s.rank() - 1) / max(1, len(s) - 1)
D["pm"] = 100 - g.ecr.transform(pct)
for c, n in (("new_PPR", "pr"), ("v2", "p2"), ("v3", "p3")): D[n] = g[c].transform(pct)
D["forecast alone, now live"] = D.p2 - D.pm; D["forecast alone, new"] = D.p3 - D.pm; D["projection alone"] = D.pr - D.pm
D["score, now live"] = (D.pr + D.p2) / 2 - D.pm; D["score, new forecast"] = (D.pr + D.p3) / 2 - D.pm
def sig(d, c): q = [(spearmanr(x[c], x.res)[0], len(x)) for _, x in d.groupby(["season", "k", "position"]) if len(x) > 5]; return np.average([a for a, _ in q], weights=[b for _, b in q])
print(f"\n{len(D)} player-cutoffs, {D.pid.nunique()} players, 2021-2025 ({n0} before asking for 4+ games, a rank and a forecast); {int((D.ros_games == 0).sum())} of them never played again and count 0")
cols = ["forecast alone, now live", "forecast alone, new", "projection alone", "score, now live", "score, new forecast"]
print(f"{'':28s} pooled   " + "  ".join(str(s) for s in range(2021, 2026)) + "     RB     WR     TE   | top 15% beat their rank by, share | bottom 15%")
for c in cols:
    hi, lo = D[D[c] >= g[c].transform(lambda s: s.quantile(.85))], D[D[c] <= g[c].transform(lambda s: s.quantile(.15))]
    print(f"{c:28s} {sig(D, c):+.3f}   " + " ".join(f"{sig(D[D.season == s], c):+.2f}" for s in range(2021, 2026)) + "   " + " ".join(f"{sig(D[D.position == p], c):+.3f}" for p in ("RB", "WR", "TE")) + f"   | {hi.res.mean():+.2f}, {100 * (hi.res > 0).mean():.0f}% | {lo.res.mean():+.2f}, {100 * (lo.res > 0).mean():.0f}%")
a, b = "score, new forecast", "score, now live"; d = sig(D, a) - sig(D, b); wins = sum(sig(D[D.season == s], a) >= sig(D[D.season == s], b) for s in range(2021, 2026)); rng = np.random.default_rng(5); P = D.pid.unique(); idx = {p: i.values for p, i in D.groupby("pid").groups.items()}; bo = []
for _ in range(400): q = D.loc[np.concatenate([idx[p] for p in rng.choice(P, len(P))])]; bo.append(sig(q, a) - sig(q, b))
print(f"\nnew forecast minus the live one in the score: {d:+.4f} [{np.percentile(bo, 2.5):+.4f}, {np.percentile(bo, 97.5):+.4f}] (95%, players resampled, 400 draws); at least as good in {wins} of 5 seasons")
print("=> the score takes the new forecast" if d >= -0.005 and wins >= 3 else "=> the score keeps the live forecast; only the number shown changes")
