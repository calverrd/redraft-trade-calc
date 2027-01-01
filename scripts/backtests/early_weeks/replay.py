"""Runs the daily build (scripts/proj/build_ros.py) as if today were a day of 2026's Weeks 1 to 4 and compares its numbers with lab.py's own for that week. Totals only; nothing is graded.

Usage: python3 replay.py DATA_DIR STATUS_DIR FP_DIR ROWS.pkl [OUT_DIR]     (OUT_DIR keeps each day's projections_ros.json)
"""
import json, os, pickle, subprocess, sys, tempfile
import numpy as np
import pandas as pd
import lab

data, status, fp, rows = (os.path.abspath(x) for x in sys.argv[1:5]); keep = sys.argv[5] if len(sys.argv) > 5 else tempfile.mkdtemp(prefix="early-replay-"); os.makedirs(keep, exist_ok=True)
ROOT = os.path.abspath(os.path.join(lab.HERE, "..", "..", "..")); S = 2026; n = 0
f, tg = lab.frames(data); f = lab.attach(f, status, fp, pickle.load(open(rows, "rb"))[0]); b = lab.call(f, tg); b = b[b.season == S]
sid = {r[5]: i for i, r in json.load(open(f"{ROOT}/data/players.json"))["p"].items() if r[5]}
e = pd.read_parquet(f"{fp}/db_fpecr.parquet"); e = e[e.fp_page.isin(lab.RB.PAGES)]; g0 = pd.read_csv(f"{data}/games.csv"); g0 = g0[g0.season <= S]


def ok(c, what):
    global n; n += 1; print("PASS" if c else "FAIL", what); assert c, what


def build(day, name, tags=None, august=True):
    """The build as of a morning: games of earlier days final, that week's experts' list, the tags given."""
    d = tempfile.mkdtemp(prefix="early-day-"); g = g0.copy(); late = (g.season == S) & (g.gameday >= day); g.loc[late, ["home_score", "away_score"]] = np.nan; g.to_csv(f"{d}/games.csv", index=False)
    past = g[(g.season == S) & (g.game_type == "REG") & g.home_score.notna()]; have = set(zip(past.week, past.home_team)) | set(zip(past.week, past.away_team))
    for y in range(2010, S + 1):
        for k in ("stats", "ep"):
            if y < S: os.symlink(f"{data}/{k}_{y}.csv", f"{d}/{k}_{y}.csv"); continue
            x = pd.read_csv(f"{data}/{k}_{y}.csv", low_memory=False); c = "team" if k == "stats" else "posteam"; x[[(w, t) in have for w, t in zip(pd.to_numeric(x.week), x[c])]].to_csv(f"{d}/{k}_{y}.csv", index=False)
    days = sorted(t for t in e.scrape_date.astype(str).unique() if t <= day); e[e.scrape_date.astype(str) == days[-1]].to_csv(f"{d}/ecr.csv", index=False)
    root = f"{d}/root"; os.makedirs(f"{root}/data/preseason"); os.symlink(f"{ROOT}/scripts", f"{root}/scripts"); os.symlink(f"{ROOT}/data/players.json", f"{root}/data/players.json")
    if august: os.symlink(f"{ROOT}/data/preseason/{S}.json", f"{root}/data/preseason/{S}.json")
    json.dump({"updatedAt": day, "teams": {"X": [[i, "", "", 1, t, ""] for i, t in (tags or {}).items()]}}, open(f"{root}/data/depth-chart.json", "w")); json.dump({"updatedAt": day, "inj": {}, "out": {}}, open(f"{root}/data/depth.json", "w"))
    out = f"{keep}/{name}.json"
    if os.path.exists(out): os.remove(out)
    env = {**os.environ, "ROS_DATA_DIR": d, "ROS_ECR_CSV": f"{d}/ecr.csv", "ROS_IDS_CSV": f"{fp}/db_playerids.csv", "ROS_TODAY": day}
    r = subprocess.run([sys.executable, "-W", "ignore", "-c", f"import sys; sys.argv = ['build_ros.py', {out!r}]; sys.path.insert(0, {ROOT + '/scripts/proj'!r}); import build_ros as B; B.ROOT = {root!r}; sys.exit(B.main())"], env=env, capture_output=True, text=True)
    assert r.returncode == 0, r.stderr[-1500:]
    return (json.load(open(out)) if os.path.exists(out) else None), r.stdout


def points(doc):
    i = {s: j for j, s in enumerate(doc["stats"])}
    return {p: x["avail"] * float(lab.L.score(pd.DataFrame([x["pg"]], columns=doc["stats"]).assign(position=x["pos"]), "PPR").iloc[0]) for p, x in doc["players"].items()}


def against(doc, k, form):
    p = points(doc); z = lab.pool(b[b.k == k]); z = z.assign(got=[p.get(sid.get(i), np.nan) for i in z.pid]).dropna(subset=["got", f"{form}_PPR"])
    return len(z), float(np.corrcoef(z.got, z[f"{form}_PPR"])[0, 1]), float((z.got - z[f"{form}_PPR"]).abs().mean())


g = g0[(g0.season == S) & (g0.game_type == "REG")]; end = g.groupby("week").gameday.max(); start = g.groupby("week").gameday.min(); plus = lambda d, x: str((pd.Timestamp(d) + pd.Timedelta(days=x)).date())
doc, said = build(plus(start[1], 1), "wk1-friday"); ok(doc is None and "nothing to project" in said, "the Friday of Week 1: nothing yet")
for k in lab.CUTS:
    T = {sid[p]: t for p, t in b[(b.k == k) & (b.tag != "")][["pid", "tag"]].itertuples(index=False) if p in sid}
    doc, _ = build(plus(end[k], 1), f"wk{k}-tuesday", T); m = against(doc, k, "august"); ok(doc["early"] and doc["asofWeek"] == k and doc["consensus"]["late"] == 0 and m[0] > 150 and m[1] > .97, f"Tuesday after Week {k}: {len(doc['players'])} players; against the lab's August form {m[0]} men, r {m[1]:.3f}, {m[2]:.2f} points apart")
    doc, _ = build(plus(start[k + 1], 2), f"wk{k + 1}-saturday", T)
    if k < 3: m = against(doc, k, "ranks"); ok(doc["early"] and doc["asofWeek"] == k and doc["consensus"]["late"] > 150 and m[1] > .97, f"Saturday of Week {k + 1}: {doc['consensus']['late']} on the experts' list; against the lab's {m[0]} men, r {m[1]:.3f}, {m[2]:.2f} points apart")
    else: ok("early" not in doc and doc["statsThroughWeek"] == 4 and doc["asofWeek"] == 3, "Saturday of Week 4, one game of it played: the Week 4 model, as before")
doc, said = build(plus(end[1], 1), "no-august", {}, august=False); ok(doc is None and "no August places" in said, "no August board: nothing until Week 4")
print(n, "checks pass")
