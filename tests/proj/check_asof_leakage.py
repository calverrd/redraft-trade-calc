#!/usr/bin/env python3
"""As-of leakage audit of the weekly projection builder (scripts/proj/build_proj.py; SWARM_BOARD test_asof_leakage_audit).

Runs the builder's own feature code twice on the same cached nflverse files, the second time with one finished week's
box score changed (every numeric stats / snaps / expected-points value that week x 2 + 1), and checks:
  1. every model input (the builder's F list) for that week's rows is identical in both runs: a pregame input can't
     see its own game;
  2. non-degenerate: the next week's lag inputs DO change for the same players (the perturbation reached the builder);
  3. failure injection: a builder copy with a lag that skips its shift (an input that sees its own game) is caught.
The builder runs from a temporary copy with three patches (each anchor must exist, or the test fails): stop after the
feature frame (dump it), no fresh downloads (so the changed week stays changed), and a schedule with the season's last
week unplayed when every game has a score (outside the season the builder would stop before building anything).
Writes nothing in the repo. Usage: python3 tests/proj/check_asof_leakage.py RAW_DIR [SEASON WEEK]
RAW_DIR: the builder's cache folder (downloads go there when a file is missing).
"""
import os, pickle, shutil, subprocess, sys, tempfile
import numpy as np, pandas as pd
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RAW = os.path.abspath(sys.argv[1]); fails = []
def ok(name, cond, detail=""):
    print(("ok   " if cond else "FAIL ") + name + (f"  [{detail}]" if detail and not cond else "")); cond or fails.append(name)

SRC = open(os.path.join(ROOT, "scripts/proj/build_proj.py")).read()
HOOK = '    test = df[(df.fut == 1) & df.implied_team_total.notna()].copy()\n'
PATCH = [(HOOK, HOOK + '    import pickle; pickle.dump((df, F + [c for c in locals().get("F_COMP", []) + locals().get("F_TIER", []) + [x for x in ("ppr_sd", "td_dep") if x in df.columns] if c not in F]), open(os.environ["LEAK_DUMP"], "wb")); return   # leakage test copy (F plus the bundle and range inputs, when the builder has them)\n'),
         ('fresh=(y == cur))', 'fresh=False)'), ('get(GAMES_URL, "games.csv", fresh=True)', 'get(GAMES_URL, "games.csv", fresh=False)')]
for a, _ in PATCH: ok(f"builder anchor present: {a.strip()[:60]}", SRC.count(a) == 1)
if fails: sys.exit(1)
def builder(extra=None):
    s = SRC
    for a, b in PATCH: s = s.replace(a, b)
    if extra: s = s.replace(*extra)
    return s

def frame(raw, src):
    d = tempfile.mkdtemp(); f = os.path.join(d, "build_proj.py"); open(f, "w").write(src)
    open(os.path.join(d, "sl.json"), "w").write("{}")
    env = dict(os.environ, LEAK_DUMP=os.path.join(d, "dump.pkl"), PROJ_LOCAL_IDS="1", PROJ_OFFSEASON="1", PROJ_SLEEPER_PLAYERS=os.path.join(d, "sl.json"))
    r = subprocess.run([sys.executable, f, raw, os.path.join(d, "out.json")], env=env, capture_output=True, text=True, timeout=1800)
    if not os.path.exists(env["LEAK_DUMP"]): print(r.stdout[-2000:], r.stderr[-3000:]); sys.exit("the builder stopped before the feature frame")
    df, F = pickle.load(open(env["LEAK_DUMP"], "rb")); shutil.rmtree(d, ignore_errors=True); return df, F

# the cache, filled by one builder run if empty; then a working copy with the schedule patched if the season is over
base_raw = tempfile.mkdtemp(); os.makedirs(RAW, exist_ok=True)
df0, F = frame(RAW, builder())   # also downloads anything missing into RAW
for n in os.listdir(RAW): os.symlink(os.path.join(RAW, n), os.path.join(base_raw, n))
g = pd.read_csv(os.path.join(RAW, "games.csv"), low_memory=False); cur = int(g[g.game_type == "REG"].season.max())
reg = g[(g.game_type == "REG") & (g.season == cur)]
if reg.home_score.notna().all():   # season over: blank its last week so the builder still has a week to project
    lw = reg.week.max(); m = (g.game_type == "REG") & (g.season == cur) & (g.week == lw); g.loc[m, ["home_score", "away_score"]] = np.nan
    os.remove(os.path.join(base_raw, "games.csv")); g.to_csv(os.path.join(base_raw, "games.csv"), index=False)
    df0, F = frame(base_raw, builder())
S = int(sys.argv[2]) if len(sys.argv) > 2 else cur - 1; W = int(sys.argv[3]) if len(sys.argv) > 3 else 10
print(f"season {S}, week {W}; builder inputs {len(F)}; frame rows {len(df0)}")

def perturbed_raw():
    d = tempfile.mkdtemp(); changed = 0
    for n in os.listdir(base_raw):
        src = os.path.join(base_raw, n)
        if n in (f"stats_{S}.csv", f"snaps_{S}.csv", f"ep_{S}.csv"):
            x = pd.read_csv(src, low_memory=False); wk = x.week == W
            for c in x.columns:
                if c in ("season", "week") or not pd.api.types.is_numeric_dtype(x[c]): continue
                x.loc[wk, c] = x.loc[wk, c] * 2 + 1
            x.to_csv(os.path.join(d, n), index=False); changed += int(wk.sum())
        else: os.symlink(os.path.realpath(src), os.path.join(d, n))
    return d, changed
praw, nchg = perturbed_raw()
ok(f"the changed week has rows in the stats / snaps / expected-points files ({nchg})", nchg > 0)
df1, _ = frame(praw, builder())
key = ["player_id", "season", "week"]
def cmp(a, b, s, w):
    A = a[(a.season == s) & (a.week == w)].drop_duplicates(key).set_index(key)[F + ["position"]]; B = b[(b.season == s) & (b.week == w)].drop_duplicates(key).set_index(key)[F]
    J = A.join(B, rsuffix="_p", how="inner"); dif = {c: float(np.nanmax(np.abs(J[c].astype(float) - J[c + "_p"].astype(float)).fillna(0).values)) if len(J) else 0.0 for c in F}
    nan_flip = {c: int((J[c].isna() != J[c + "_p"].isna()).sum()) for c in F}
    return J, dif, nan_flip
J, dif, nf = cmp(df0, df1, S, W)
bad = {c: v for c, v in dif.items() if v > 0 or nf[c]}
ok(f"week {W} inputs identical after its own box score changed ({len(J)} player rows, {len(F)} inputs)", len(J) > 0 and not bad, str(bad)[:400])
for p in ["QB", "RB", "WR", "TE"]:
    Jp = J[J.position == p]
    ok(f"  {p}: {len(Jp)} rows checked, none moved", len(Jp) > 0 and all(float(np.nanmax(np.abs(Jp[c].astype(float) - Jp[c + "_p"].astype(float)).fillna(0).values)) == 0 for c in F))
J2, dif2, _ = cmp(df0, df1, S, W + 1)
moved = [c for c, v in dif2.items() if v > 0]
ok(f"non-degenerate: week {W + 1}'s lag inputs change ({len(moved)} of {len(F)}: {', '.join(moved[:6])}...)", len(moved) >= 5)
# failure injection: a builder copy whose last-3 PPG skips its shift must be caught by the same comparison
inj = ('        df[f"{c}_l3"] = sh.groupby(key).transform(lambda x: x.rolling(3, min_periods=1).mean())',
       '        df[f"{c}_l3"] = df.groupby(["player_id", "season"])[c].transform(lambda x: x.rolling(3, min_periods=1).mean())   # injected leak')
ok("failure injection anchor present", SRC.count(inj[0]) == 1)
if SRC.count(inj[0]) == 1:
    a, _ = frame(base_raw, builder(inj)); b, _ = frame(praw, builder(inj))
    _, difi, _ = cmp(a, b, S, W)
    ok("failure injection: a lag that sees its own game is caught", difi.get("ppr_l3", 0) > 0 or difi.get("xfp_l3", 0) > 0, str({k: v for k, v in difi.items() if v})[:200])
shutil.rmtree(praw, ignore_errors=True); shutil.rmtree(base_raw, ignore_errors=True)
print(f"\n## As-of leakage audit: {'all passed' if not fails else f'{len(fails)} failed'}")
sys.exit(1 if fails else 0)
