"""Keep one copy a week of FantasyCalc's values, so what the site builds on them can be graded against the real market later.

Usage:  python3 scripts/snapshot_values.py [VALUES_FILE] [OUT_DIR]      (default data/values_redraft.json data/snapshots/values)

Why (Dec 23, 2026, Fable's audit N12; the owner: "save FantasyCalc values weekly from now on"): FantasyCalc has no archive of
redraft values, so the 50 / 50 blend of market and points, Buy & Sell's score and next season's 0.6 / 0.4 blend have never been
tested against them. The daily build commits its file, so every day since Dec 19, 2026 is in git's history too; this keeps one a
week where a script can read it, whatever happens to that history.

It reads the file the daily build has just written: no extra request to FantasyCalc (its terms: cached, each query at most every
3 hours). A week runs Wednesday to Tuesday (UTC): the first good build from Wednesday on is the one kept, after Monday night's game
and before the next Thursday's. Later builds that week change nothing; if Wednesday's fails, Thursday's makes up for it. All year:
August's values are what a keeper blend is graded on.

Writes OUT_DIR/<the file's date>.json.gz, the whole file as it was (six redraft and six dynasty lists), about 15 KB; the same file
gives the same bytes. Exit 1, and nothing written, when the values file is missing, broken or short.
"""
from __future__ import annotations

import gzip
import json
import os
import re
import sys
from datetime import date

FORMATS = ["1qb-ppr0", "1qb-ppr05", "1qb-ppr1", "sf-ppr0", "sf-ppr05", "sf-ppr1"]
MIN_ROWS = {"formats": 150, "dynasty": 200}   # the floors build_redraft_data.py has for the same lists
WEDNESDAY = date(1970, 1, 7)                   # any Wednesday


def week(d: date) -> int:
    """The Wednesday-to-Tuesday week a day is in."""
    return (d - WEDNESDAY).days // 7


def problem(doc) -> str | None:
    """What's wrong with a values file, or None."""
    if not isinstance(doc, dict) or not re.match(r"\d{4}-\d\d-\d\dT", str(doc.get("updated") or "")):
        return "no date in it"
    for part, floor in MIN_ROWS.items():
        for k in FORMATS:
            n = len((doc.get(part) or {}).get(k) or [])
            if n < floor:
                return f"{part} {k} has {n} players"
    return None


def main() -> int:
    src = sys.argv[1] if len(sys.argv) > 1 else "data/values_redraft.json"
    out = sys.argv[2] if len(sys.argv) > 2 else "data/snapshots/values"
    try:
        with open(src, "rb") as f:
            raw = f.read()
        bad = problem(json.loads(raw))
    except (OSError, ValueError) as e:
        bad = str(e)
    if bad:
        print(f"{src}: {bad}; no copy kept", file=sys.stderr)
        return 1
    day = date.fromisoformat(json.loads(raw)["updated"][:10])
    kept = [f[:10] for f in (os.listdir(out) if os.path.isdir(out) else []) if re.fullmatch(r"\d{4}-\d\d-\d\d\.json\.gz", f)]
    have = [d for d in kept if week(date.fromisoformat(d)) == week(day)]
    if have:
        print(f"this week's copy is {have[0]}: nothing to do")
        return 0
    os.makedirs(out, exist_ok=True)
    path = os.path.join(out, f"{day.isoformat()}.json.gz")
    with open(path + ".tmp", "wb") as f:
        f.write(gzip.compress(raw, 9, mtime=0))
    os.replace(path + ".tmp", path)
    print(f"{path}: kept ({len(kept) + 1} so far)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
