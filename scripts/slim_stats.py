"""The kicker and defense rows of a season's box scores, on their own: 7 KB to download instead of 167.

The League, Trades, Waivers and Cheat Sheet tabs score a league's kickers and defenses from these rows (engines/kdst.js leagueKdst) and use nothing else in data/stats/<season>.json. On a slow phone that file was
what they waited for. The Stats page still reads the whole one. Without this file the tabs read the whole one too (model.js).
Usage: python3 scripts/slim_stats.py data/stats/<season>.json data/stats/kdst-<season>.json   (after build_stats.py)
"""
import json
import os
import sys

KEEP = ("season", "final", "built", "weeks", "k_cols", "k", "def")


def slim(stats):
    out = {k: stats[k] for k in KEEP if k in stats}
    if not out.get("k") or not (out.get("def") or {}).get("rows"):
        raise ValueError("no kicker or defense rows in it")
    return out


def main(src, dst):
    with open(src, encoding="utf-8") as f:
        out = slim(json.load(f))
    with open(dst + ".tmp", "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"), allow_nan=False)
    os.replace(dst + ".tmp", dst)
    print(f"{os.path.basename(dst)}: {len(out['k'])} kicker rows, {len(out['def']['rows'])} defense rows, {os.path.getsize(dst) // 1024} KB")


if __name__ == "__main__":
    main(*sys.argv[1:3])
