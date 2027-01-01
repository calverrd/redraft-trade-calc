"""J124, the build's Tuesday (PLAN.md, "The Tuesday number", filed before this ran): the August form as the daily build makes it before the injury report turns over.

Usage: python3 tuesday.py DATA_DIR STATUS_DIR FP_DIR ROWS.pkl [--selftest]
Same rows, weights and seasons as lab.py's August form; only the tag it is applied to changes: the long-absence list as it stood in the week just played, nothing else (scripts/proj/build_ros.py standing()). Prints totals only.
"""
import pickle, sys
import numpy as np
import pandas as pd
import lab

L, RB = lab.L, lab.RB


def known(b, status):
    """The tag on Tuesday: "IR" if the week k roster file has him on reserve, else none."""
    res = set()
    for s in range(lab.TAGS_FROM, lab.LAST + 1):
        r = pd.read_csv(f"{status}/roster_weekly_{s}.csv", low_memory=False); r = r[(r.game_type == "REG") & r.week.isin(lab.CUTS) & (r.status == "RES")]
        res |= set(zip(r.season, r.week, r.gsis_id))
    return np.array(["IR" if key in res else "" for key in zip(b.season, b.k, b.pid)], dtype=object)


def tuesday(b, tags):
    """lab.call's August step: fit on earlier seasons with the coming week's tags, applied to the tags given."""
    out = np.full(len(b), np.nan)
    for S in range(lab.TAGS_FROM + 2, lab.LAST + 1):
        for pos in L.POS:
            t = b[(b.position == pos) & (b.season >= lab.TAGS_FROM) & (b.season < S)]; m = ((b.position == pos) & (b.season == S)).values
            A, G = RB.features(t.avail_f, t.pg_PPR, t.aug, t.tag, t.ros_team_games); played = (t.ros_games > 0).values
            M = {"avail": lab.lstsq(A, t.y_avail.values), "pg": lab.lstsq(G[played], (t.ros_PPR / t.ros_games.replace(0, np.nan)).values[played], t.ros_games.values[played].astype(float))}
            z = b[m]; av, sc = RB.apply(M, z.avail_f, z.pg_PPR, z.aug, tags[m], z.ros_team_games); out[m] = z.pg_PPR.values * sc * av
    return out


data, status, fp, rows = sys.argv[1:5]
f, tg = lab.frames(data); f = lab.attach(f, status, fp, pickle.load(open(rows, "rb"))[0]); test = "--selftest" in sys.argv
b = lab.call(lab.made_up(f, 1, 1.0) if test else f, tg); tags = known(b, status); b["tuesday_PPR"] = tuesday(b, tags)
same = pd.Series(tuesday(b, b.tag.values)); g = b.august_PPR.notna()
assert np.allclose(same[g], b.august_PPR[g]) and same[~g].isna().all(), "with the coming week's tags it is lab.py's August form"
assert (tags != b.tag.values)[g].any() and (tags[g] == "IR").any() and (b.tuesday_PPR[g] - b.august_PPR[g]).abs().max() > 0.1, "the Tuesday tags change something"
if test: print("PASS: with the coming week's tags it is lab.py's August form\nPASS: the Tuesday tags change something"); sys.exit()
d = lab.pool(b[g]); miss = lambda c, z=d: (z[f"{c}_PPR"] - z.y_PPR).abs().mean()
print(f"The build's Tuesday: {d.season.min()}-{d.season.max()}, {d.season.nunique()} seasons, {len(d)} rows of {(d.pid + d.season.astype(str)).nunique()} player-seasons, after Weeks 1 to 3; PPR points a remaining team game (missed games 0)")
for c, n in (("b1", "points a game so far"), ("price", "his August place"), ("august", "August form, the coming week's report"), ("tuesday", "August form, as known on Tuesday")):
    print(f"  {n:<40} {miss(c):.2f}   " + "  ".join(f"Week {k} {miss(c, d[d.k == k]):.2f}" for k in lab.CUTS))
for c in ("b1", "price"):
    m, lo, hi, n, N = lab.compare(d, "tuesday", c, 95); print(f"  Tuesday against {c}: {m:+.2f} [95% {lo:+.2f}, {hi:+.2f}], lower in {n} of {N} seasons")
print("built: " + ("every day" if miss("tuesday") < min(miss("b1"), miss("price")) else "from Thursday only"))
