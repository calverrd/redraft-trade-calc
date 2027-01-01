"""Save Sleeper's projections for every remaining week of the season, as they stand today.

Usage: python3 scripts/snapshot_sleeper_future.py [OUT_DIR]        (default data/snapshots/sleeper)

Why: Sleeper's archive (and the API for a past week) only keeps each week's projection as last updated before that
week, so it already knows that week's injuries and benchings. That makes it unusable as a fair rest-of-season
benchmark (ROS lab run 1). A snapshot taken now of Weeks w..18 is what Sleeper "thought" about the rest of the season
at Week w, so next season the ROS model can be graded against it fairly.

Writes OUT_DIR/<season>-asof-w<NN>.csv.gz, one row per player per future week, with the projected stat line (so any
league's scoring can be applied later). Skips the offseason and the postseason. A week that fails to load is retried
and then reported; if any week fails, nothing is written for that run (no partial snapshot). Exit 1 on failure.
Offline testing: SLEEPER_STATE_FILE (a /state/nfl response) and SLEEPER_PROJ_DIR (proj-<week>.json responses).
"""
from __future__ import annotations

import csv
import gzip
import io
import json
import os
import sys
import time
import urllib.request

STATE_URL = "https://api.sleeper.app/v1/state/nfl"
PROJ_URL = ("https://api.sleeper.com/projections/nfl/{s}/{w}?season_type=regular"
            "&position[]=QB&position[]=RB&position[]=WR&position[]=TE&position[]=K&position[]=DEF")
POS = {"QB", "RB", "WR", "TE", "K", "DEF"}
STAT_KEYS = ["pass_att", "pass_cmp", "pass_yd", "pass_td", "pass_int", "pass_2pt", "rush_att", "rush_yd", "rush_td",
             "rush_2pt", "rec_tgt", "rec", "rec_yd", "rec_td", "rec_2pt", "fum_lost", "pts_ppr", "pts_half_ppr"]
LAST_WEEK = 18   # the regular season's last week, since 2021
UA = {"User-Agent": "redraft-trade-calc snapshot (github.com/calverrd/redraft-trade-calc)"}


def get(url: str, tries: int = 3):
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
                return json.load(r)
        except Exception as e:  # noqa: BLE001 - retried, then reported
            if i == tries - 1:
                print(f"failed: {url.split('?')[0]} ({e})", file=sys.stderr)
                return None
            time.sleep(5 * (i + 1))


def num(x) -> str:
    try:
        v = float(x)
    except (TypeError, ValueError):
        return ""
    return f"{v:.2f}".rstrip("0").rstrip(".")


def main() -> int:
    out_dir = sys.argv[1] if len(sys.argv) > 1 else "data/snapshots/sleeper"
    sf = os.environ.get("SLEEPER_STATE_FILE")
    state = json.load(open(sf)) if sf else get(STATE_URL)
    if not state:
        return 1
    season, week, kind = str(state.get("season")), int(state.get("week") or 0), state.get("season_type")
    if kind not in ("regular", "pre"):
        print(f"season type {kind!r}: nothing to snapshot")
        return 0
    first = 1 if kind == "pre" else max(1, week)
    asof = 0 if kind == "pre" else week
    rows = []
    pdir = os.environ.get("SLEEPER_PROJ_DIR")
    for w in range(first, LAST_WEEK + 1):
        payload = json.load(open(f"{pdir}/proj-{w}.json")) if pdir else get(PROJ_URL.format(s=season, w=w))
        if payload is None:
            print("a week failed to load; no snapshot written", file=sys.stderr)
            return 1
        for x in payload if isinstance(payload, list) else []:
            st, pl = (x or {}).get("stats") or {}, (x or {}).get("player") or {}
            pos = pl.get("position") or x.get("position") or ""
            if not x.get("player_id") or pos not in POS or not float(st.get("pts_ppr") or 0) > 0:
                continue
            rows.append([asof, w, str(x["player_id"]), pos, x.get("team") or pl.get("team") or "", x.get("opponent") or ""]
                        + [num(st.get(k)) for k in STAT_KEYS])
        if not pdir:
            time.sleep(0.5)   # gentle on Sleeper's API
    if not rows:
        print("Sleeper returned no projections; nothing written", file=sys.stderr)
        return 1
    os.makedirs(out_dir, exist_ok=True)
    path = os.path.join(out_dir, f"{season}-asof-w{asof:02d}.csv.gz")
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["asof_week", "week", "sleeper_id", "pos", "team", "opp"] + STAT_KEYS)
    w.writerows(rows)
    with open(path, "wb") as f, gzip.GzipFile(fileobj=f, mode="wb", mtime=0) as g:   # no timestamp: reruns don't churn git
        g.write(buf.getvalue().encode())
    weeks = sorted({r[1] for r in rows})
    print(f"{path}: {len(rows)} rows, weeks {weeks[0]}-{weeks[-1]}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
