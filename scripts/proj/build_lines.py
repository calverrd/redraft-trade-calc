"""Write data/lines.json: this season's regular-season games with their betting lines (nflverse schedules).

Used by Stats -> Schedule Edge for D/ST and K (Dec 2026, from public research on D/ST and kickers):
  - games with a posted line use it (spread_line = expected home margin, total_line);
  - games without one use market ratings built from each team's last 6 posted lines (index.html).
Usage: python scripts/proj/build_lines.py <raw dir with games.csv> data/lines.json
"""
import json
import os
import sys
from datetime import datetime, timezone

import pandas as pd

TEAM = {"OAK": "LV", "LVR": "LV", "SD": "LAC", "SDG": "LAC", "STL": "LA", "LAR": "LA", "JAC": "JAX"}


def main(raw, out):
    g = pd.read_csv(f"{raw}/games.csv", low_memory=False)
    g = g[g.game_type == "REG"]
    cur = int(g.season.max())
    g = g[g.season == cur].sort_values(["week", "gameday", "gametime"])
    # (Dec 17, swarm Pass 2 Batch A; NUMBERS N119) same guard as build_proj.py: Feb-Aug with next season's schedule and no
    # game played, a hand-started run keeps the file it has (PROJ_OFFSEASON=1 to build anyway)
    if datetime.now(timezone.utc).month in range(2, 9) and not g.home_score.notna().any() and not os.environ.get("PROJ_OFFSEASON"):
        print(f"lines.json: offseason ({cur} schedule, no game played): nothing written"); return
    num = lambda v, nd=1: None if pd.isna(v) else round(float(v), nd)
    rows = [[int(r.week), TEAM.get(r.home_team, r.home_team), TEAM.get(r.away_team, r.away_team),
             num(r.spread_line), num(r.total_line), r.roof if isinstance(r.roof, str) else None,
             None if pd.isna(r.home_score) else int(r.home_score), None if pd.isna(r.away_score) else int(r.away_score)]
            for r in g.itertuples(index=False)]
    doc = {"season": cur, "built": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
           "cols": ["w", "home", "away", "spread", "total", "roof", "hs", "as"],
           "note": "spread = expected home margin (nflverse spread_line); null = no line posted yet",
           "g": rows}
    tmp = out + ".tmp"   # (Dec 17, Batch A) temp file -> re-read -> replace
    with open(tmp, "w") as f:
        json.dump(doc, f, separators=(",", ":"), allow_nan=False)
    with open(tmp) as f:
        json.load(f)
    os.replace(tmp, out)
    print(f"lines.json: {cur}, {len(rows)} games, {sum(r[3] is not None for r in rows)} with a line")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
