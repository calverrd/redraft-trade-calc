"""scripts/build_usage.py on a made-up stats file (build_stats.py's format): python3 tests/proj/test_build_usage.py"""
import json, os, subprocess, sys, tempfile

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
COLS = ["w", "tm", "opp", "cmp", "att", "py", "ptd", "int", "p2", "pfd", "car", "ry", "rtd", "r2", "rfd", "tgt", "rec", "cy", "ctd", "c2",
        "cfd", "fum", "fl", "sttd", "ptd40", "ptd50", "rtd40", "rtd50", "ctd40", "ctd50", "snp", "snpp", "tsh", "ay", "aysh", "wopr", "epa",
        "xfp", "rt", "rec_x", "ptd_x", "int_x", "td_x", "pxfp", "rxfp"]


def row(w, tm, **kv):
    r = {c: 0 for c in COLS}; r.update(w=w, tm=tm, opp="X"); r.update(kv)
    return [r[c] for c in COLS]


def run(players):
    d = tempfile.mkdtemp()
    src, out = os.path.join(d, "2026.json"), os.path.join(d, "usage.json")
    json.dump({"season": 2026, "final": False, "weeks": 6, "cols": COLS, "players": players}, open(src, "w"))
    p = subprocess.run([sys.executable, "-I", os.path.join(ROOT, "scripts", "build_usage.py"), src, out], capture_output=True, text=True)
    return p.returncode, (json.load(open(out)) if os.path.exists(out) else None), p.stdout


fails = []
def ok(c, name):
    print(("PASS " if c else "FAIL ") + name)
    if not c: fails.append(name)

players = {}
# two RBs on team AAA: 15 and 5 carries a game -> rush shares 0.75 / 0.25
players["g1"] = {"n": "Back One", "pos": "RB", "sl": "1", "rf": [12.5, 4, 33], "rows": [row(w, "AAA", car=15, ry=60, rtd=1 if w == 6 else 0, snpp=70 if w < 6 else 90, tgt=3, rec=2, cy=10, tsh=0.1 if w < 5 else 0.3, xfp=14, rec_x=2, td_x=0.5) for w in range(1, 7)]}
players["g2"] = {"n": "Back Two", "pos": "RB", "sl": "2", "rows": [row(w, "AAA", car=5, ry=20, snpp=30, xfp=None if w == 6 else 4, td_x=0.1 if w < 6 else None) for w in range(1, 7)]}
players["g3"] = {"n": "No Sleeper", "pos": "WR", "rows": [row(1, "BBB", tgt=5)]}   # no Sleeper id: left out
for i in range(320):   # filler so the size check passes
    players[f"f{i}"] = {"n": f"F{i}", "pos": "WR", "sl": str(1000 + i), "rows": [row(w, f"T{i % 30}", tgt=4, rec=3, cy=30, tsh=0.15, aysh=0.2, snpp=60, xfp=8) for w in range(1, 4)]}
code, u, out = run(players)
ok(code == 0 and u is not None, "builds")
p1, p2 = u["players"]["1"], u["players"]["2"]
m = dict(zip(u["m"], p1["s"]["m"]))
ok(abs(m["rsh"] - 0.75) < 1e-9 and abs(dict(zip(u["m"], p2["s"]["m"]))["rsh"] - 0.25) < 1e-9, "rush share = his carries / his team's carries that game")
ok(abs(m["snpp"] - (5 * 70 + 90) / 6) < 1e-4 and abs(m["tsh"] - (4 * 0.1 + 2 * 0.3) / 6) < 1e-4, "snap % and target share averaged over his games")
ok(p1["l2"] == [80, 0.75, 0.3] and p1["l1"] == [90, 0.75, 0.3] and p1["rf"] == [12.5, 4, 33], "third Role Forecast: last 2 games and last game (snaps, rushes, targets), last season / NFL season / draft pick")
ok("rf" not in p2 and "l2" not in p2, 'a player without "rf" in the stats file gets none of it (the page keeps the second version)')
ok(abs(m["ppr"] - (6 + 2 + 1 + 6 / 6)) < 1e-9, "full-PPR PPG on dynasty-trade-calc's standard scoring (60 rush yd + 2 catches + 10 yd + one TD in 6 games)")
ok(p1["s"]["g"] == 6 and p1["l4"]["g"] == 4 and p1["l4"]["box"][u["box"].index("car")] == 60, "last 4 games = weeks 3-6")
ok(p1["s"]["td"] == 1 and abs(p1["s"]["x"][u["x"].index("td_x")] - 3.0) < 1e-9, "actual vs expected touchdowns")
ok(p2["s"]["xg"] == 5 and abs(p2["s"]["x"][0] - 20) < 1e-9, "a game with no expected points is left out of xFP (5 of 6 games)")
# Back One's only TD is in week 6; make week 6 a game with no expected points yet: his TD must leave the TD count too
players["g1"]["rows"][-1][COLS.index("xfp")] = None
players["g1"]["rows"][-1][COLS.index("td_x")] = None
code3, u3, _ = run(players)
ok(u3["players"]["1"]["s"]["td"] == 0 and u3["players"]["1"]["s"]["xg"] == 5, "actual TDs count only games with expected points (same window as td_x)")
ok("" not in u["players"] and not any(v.get("pos") == "WR" and k == "None" for k, v in u["players"].items()) and len(u["players"]) == 322, "players without a Sleeper id are left out")
ok(u["throughWeek"] == 6 and u["season"] == 2026, "season and week carried over")
code2, u2, out2 = run({"g1": players["g1"]})
ok(code2 == 1 and u2 is None, "too few players: nothing written, exit 1")
sys.exit(1 if fails else 0)
