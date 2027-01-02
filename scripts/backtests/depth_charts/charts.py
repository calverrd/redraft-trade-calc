"""J172: each summer's last depth chart before the games start, by NFL id. Reads outside the repo.
2013-2024: nflverse's weekly file, Week 1's chart (a week's chart is the one that stood at the game before; 2014's is the game's own). 2025 on: ESPN's daily chart, the last one before the season's first game."""
import csv, os
from collections import defaultdict
DC = os.path.expanduser(os.environ.get("DC", "~/scout_lab/dc")); PRE = os.path.expanduser(os.environ.get("PRE", "~/guide_lab/raw/dc"))
SAME = {"HB": "RB", "FB": "RB", "QB": "QB", "RB": "RB", "WR": "WR", "TE": "TE"}


def chart(y):
    """{gsis: (team, position, line on the chart: 1 = first string)}; the best line a man has at his position"""
    out = {}
    def put(g, team, pos, line):
        if g and pos in SAME and (g not in out or line < out[g][2]): out[g] = (team, SAME[pos], line)
    if y <= 2024:
        rows = [r for r in csv.DictReader(open(f"{DC}/dc_{y}.csv")) if r["game_type"] == "REG"]; begun = {}
        for r in rows: begun[r["club_code"]] = min(begun.get(r["club_code"], 99), int(float(r["week"])))      # a storm moved two teams' first game to Week 2 in 2017
        for r in rows:
            if int(float(r["week"])) == begun[r["club_code"]] and r["formation"] == "Offense" and r["depth_position"].strip() != "FB": put(r["gsis_id"], r["club_code"], r["position"], int(float(r["depth_team"])))
    else:
        rows = list(csv.DictReader(open(f"{PRE}/pre_{y}.csv"))); last = {}
        for r in rows: last[r["team"]] = max(last.get(r["team"], ""), r["dt"])
        for r in rows:
            if r["dt"] == last[r["team"]] and r["pos_abb"] != "FB": put(r["gsis_id"], r["team"], r["pos_abb"], (int(r["pos_rank"]) - 1) // (3 if r["pos_abb"] == "WR" else 1) + 1)      # three receivers start
    return out


def add(rows):
    """first: 1 = first string. ahead: lines higher on the chart than his draft price puts him among his team's men at his position (1 = drafted as a backup, listed as the starter), two at most. None = not on it"""
    for y in sorted({r["season"] for r in rows}):
        c = chart(y) if y >= 2013 else {}; team = defaultdict(list)
        for r in sorted((r for r in rows if r["season"] == y), key=lambda r: r["adp"]):
            k = team[r.get("team"), r["pos"]]; k.append(r); at = (len(k) - 1) // (3 if r["pos"] == "WR" else 1) + 1; m = c.get(r["gsis"])
            r["first"] = None if m is None or m[1] != r["pos"] else float(m[2] == 1); r["ahead"] = None if r["first"] is None or not r.get("team") else float(max(-2, min(2, at - m[2])))
    return rows


if __name__ == "__main__":
    for y in range(2013, 2027):
        c = chart(y); n = defaultdict(int)
        for t, p, l in c.values(): n[p, min(l, 4)] += 1
        print(y, len({t for t, _, _ in c.values()}), "teams", " ".join(f"{p}{l}:{n[p, l]}" for p in ("QB", "RB", "WR", "TE") for l in (1, 2, 3, 4)))
