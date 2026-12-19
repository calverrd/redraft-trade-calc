"""Checks data/projections_ros.json after a build (run by build-data.yml before committing).
Usage: python3 tests/proj/check_ros_output.py [PATH]"""
import json
import math
import sys

d = json.load(open(sys.argv[1] if len(sys.argv) > 1 else "data/projections_ros.json"))
errs = []
n = len(d["stats"])
pos_count = {}
for sid, x in d["players"].items():
    pos_count[x["pos"]] = pos_count.get(x["pos"], 0) + 1
    if len(x["pg"]) != n or any((not isinstance(v, (int, float))) or math.isnan(v) or v < 0 for v in x["pg"]):
        errs.append(f"{sid}: bad stat line")
    if not (0 < x["avail"] <= 1):
        errs.append(f"{sid}: availability {x['avail']}")
    if not (len(x["range"]) == 2 and 0 <= x["range"][0] < 1 < x["range"][1]):
        errs.append(f"{sid}: range {x['range']}")
    if any(not (d["asofWeek"] < w <= d["throughWeek"]) for w in x["games"]):
        errs.append(f"{sid}: game week outside the remaining weeks")
    st = dict(zip(d["stats"], x["pg"]))
    ppr = .04 * st["pass_yd"] + 4 * st["pass_td"] + .1 * st["rush_yd"] + 6 * st["rush_td"] + st["rec"] + .1 * st["rec_yd"] + 6 * st["rec_td"]
    if ppr > 45:   # no player has averaged 45 PPR a game over a season; a bigger projection is a model blowup
        errs.append(f"{sid}: {ppr:.1f} PPR per game")
for pos, lo in {"QB": 30, "RB": 60, "WR": 80, "TE": 40}.items():   # floors: a normal week has well over these
    if pos_count.get(pos, 0) < lo:
        errs.append(f"only {pos_count.get(pos, 0)} {pos}s")
print(f"{len(d['players'])} players {pos_count}, after Week {d['asofWeek']}: {'OK' if not errs else f'{len(errs)} problem(s)'}")
for e in errs[:20]:
    print("  ", e)
sys.exit(1 if errs else 0)
