"""Write data/lines.json: this season's regular-season games with their betting lines (nflverse schedules).

Used by Stats -> Schedule Edge for D/ST and K (Dec 2026, from public research on D/ST and kickers):
  - games with a posted line use it (spread_line = expected home margin, total_line);
  - games without one use market ratings built from each team's last 6 posted lines (index.html).
(Dec 21 2026) nflverse blanks the coming week's lines for a while on Sunday afternoons (seen Dec 20: 16 lines at 17:33Z, none at
20:57Z, back by Monday). A blank then replaced the posted line until Tuesday's run. Now an unplayed game keeps the last line this
file had while the source has none; a line the source does have always wins.
(Dec 22 2026) A retractable roof is blank at the source until the game is over, so upcoming games in Arizona, Atlanta, Dallas, Houston and Indianapolis
read as outdoors in Schedule Edge. They count as closed until played (fill_roofs, the same function as build_proj.py's; tests/proj/test_mix.py keeps the two
alike). "roofs_assumed" lists them. Kickers take no roof credit from it: only a fixed dome counts there (NUMBERS N144).
Usage: python scripts/proj/build_lines.py <raw dir with games.csv> data/lines.json
"""
import json
import os
import sys
from datetime import datetime, timezone

import pandas as pd

TEAM = {"OAK": "LV", "LVR": "LV", "SD": "LAC", "SDG": "LAC", "STL": "LA", "LAR": "LA", "JAC": "JAX"}


def keep_posted(rows, out, season):
    """Fill an unplayed game's missing spread or total from the file already there (same season, week and teams).
    Returns {"week|home|away": the last run that saw the line at the source}, written to the file as "kept"."""
    try:
        with open(out) as f:
            old = json.load(f)
    except (OSError, ValueError):
        return {}
    if old.get("season") != season:
        return {}
    was = {(r[0], r[1], r[2]): r for r in old.get("g", [])}
    since, before = {}, old.get("kept") or {}
    for r in rows:
        o = was.get((r[0], r[1], r[2]))
        # both or neither: a spread from one run with a total from another would be a line nobody posted
        if o and r[6] is None and r[7] is None and (r[3] is None or r[4] is None) and o[3] is not None and o[4] is not None:
            r[3], r[4] = o[3], o[4]; k = f"{r[0]}|{r[1]}|{r[2]}"; since[k] = before.get(k) or old.get("built")
    return since


def fill_roofs(games, season):
    """(Dec 22 2026) nflverse posts "open" / "closed" for a retractable roof only once the game is over, so an upcoming game there came with a
    blank roof and read as outdoors, while the model learned those stadiums as indoors (closed 5 times in 6 since 2021). In those
    games our number ran 0.55 points low for QBs and 0.37 for WRs (2020-2026; -0.10 and -0.01 with the roof known). A blank roof at
    a home team whose last two seasons of home games were mostly posted open / closed now counts as closed (NUMBERS N180). In place; returns the games filled."""
    past = games[games.season.between(season - 2, season) & games.roof.notna()]
    share = past.roof.isin(["open", "closed"]).groupby(past.home_team).mean()
    retract = set(share[share > 0.5].index)   # by stadium: ARI, ATL, DAL, HOU, IND today; the odd neutral-site game doesn't make a team one
    blank = (games.season == season) & games.home_score.isna() & games.roof.isna() & games.home_team.isin(retract)
    games.loc[blank, "roof"] = "closed"
    return [f"{int(r.week)}|{r.home_team}" for r in games[blank].itertuples()]


def main(raw, out):
    g = pd.read_csv(f"{raw}/games.csv", low_memory=False)
    g = g[g.game_type == "REG"].copy()
    cur = int(g.season.max())
    roofs = fill_roofs(g, cur)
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
    since = keep_posted(rows, out, cur); kept = len(since)
    doc = {"season": cur, "built": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
           "cols": ["w", "home", "away", "spread", "total", "roof", "hs", "as"],
           "note": "spread = expected home margin (nflverse spread_line); null = no line posted yet, or none now and none on file. "
                   "kept = games whose line is blank at the source now, with the last run that saw it posted",
           "kept": since,
           "roofs_assumed": roofs,
           "g": rows}
    tmp = out + ".tmp"   # (Dec 17, Batch A) temp file -> re-read -> replace
    with open(tmp, "w") as f:
        json.dump(doc, f, separators=(",", ":"), allow_nan=False)
    with open(tmp) as f:
        json.load(f)
    os.replace(tmp, out)
    print(f"lines.json: {cur}, {len(rows)} games, {sum(r[3] is not None for r in rows)} with a line" + (f" ({kept} kept from the last run: blank at the source)" if kept else "")
          + (f"; {len(roofs)} retractable roofs not posted yet, counted as closed" if roofs else ""))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
