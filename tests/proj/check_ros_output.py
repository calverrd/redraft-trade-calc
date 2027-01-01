"""Checks data/projections_ros.json after a build (the daily job runs it before committing: a file it refuses never reaches the repo).
Usage: python3 tests/proj/check_ros_output.py [PATH]"""
import json
import math
import re
import sys

# Every field the file may have. The experts' rest-of-season ranks are read by the build and must never be in it (the owner, Jan 1 2027: "keep them private in the repo"):
# a field that isn't here stops the job, so a new one has to be looked at and added by hand
HEAD = {"updated", "season", "asofWeek", "statsThroughWeek", "byes", "throughWeek", "stats", "provisional", "model", "count", "early", "consensus", "lastGame", "returns", "players", "notes"}
ONE = {"pos", "team", "avail", "well", "miss", "tag", "old", "pg", "games", "range"}
# The most a stat can be in a man's game, so that no other number fits in its place: about twice the most of Jan 1 2027 (40.5 attempts, 297 passing yards, 2.2 touchdown passes, 0.33 fumbles lost,
# 0.11 two-point conversions). Hand-set that day, with half of all men having missed 3 games in a row or fewer (77% then)
MOST = {"pass_att": 70, "pass_yd": 600, "pass_td": 5, "pass_int": 3, "carries": 40, "rush_yd": 220, "rush_td": 2.5, "targets": 22, "rec": 16, "rec_yd": 220, "rec_td": 2, "fum_lost": 1, "two_pt": 0.5}
SAID = {"10", "90", "1", "3", "2018", "2025", "2026"}                        # the numbers in the notes


def shape(d):
    """What could stand in a field of its own name and be something else (Fable's check 37: made-up ranks inside lastGame, byes, notes, provisional, miss and the last slot of pg got through)."""
    team, out = lambda k: bool(re.fullmatch(r"[A-Z]{2,3}", str(k))), []
    if not all(team(k) and re.fullmatch(r"20\d\d-\d\d-\d\d( 00:00:00)?", str(v)) for k, v in d["lastGame"].items()) or len(d["lastGame"]) > 32:
        out.append("lastGame: not a day for each team")
    if not all(team(k) and isinstance(v, list) and len(v) <= 2 and all(type(w) is int and d["asofWeek"] < w <= d["throughWeek"] for w in v) for k, v in d["byes"].items()) or len(d["byes"]) > 32:
        out.append("byes: not the weeks left without a game for each team")
    if not isinstance(d["notes"], str) or len(d["notes"]) > 700 or set(re.findall(r"\d+", d["notes"])) - SAID:
        out.append("notes: not the words it has always held")
    if not isinstance(d["model"], str) or len(d["model"]) > 80 or not isinstance(d["provisional"], list) or set(map(str, d["provisional"])) - set(d["stats"]):
        out.append("model or provisional: more than a name and a list of stats")
    men = list(d["players"].values())
    if sum(x.get("miss", 99) <= 3 for x in men) < len(men) / 2 or any(x.get("miss", 0) > d["statsThroughWeek"] for x in men):
        out.append("miss: more games in a row than men miss")
    if len({(x["pos"], json.dumps(x["range"])) for x in men}) > 4 or any(x.get("old", 1) != 1 for x in men):
        out.append("range or old: more than one line a position, or more than a mark")
    for i, s in enumerate(d["stats"]):
        if s not in MOST or any(len(x["pg"]) > i and x["pg"][i] > MOST[s] for x in men):
            out.append(f"{s}: not a stat of one game")
    return out


def unknown(d):
    """Fields nobody has looked at, or more numbers than a field should hold."""
    c, out = d.get("consensus", {}), [f"{k}: not a field this file may have" for k in set(d) - HEAD]
    if set(c) != {"used", "date", "players", "late"} or not all(isinstance(c[k], int) for k in ("used", "players", "late")) or not isinstance(c["date"], (str, type(None))):
        out.append("consensus: more than whether it was used, its date and how many")
    r = d.get("returns", {})
    if set(r) != {"out", "ir", "ir_min"} or len(r["out"]) != 8 or len(r["ir"]) != 7:
        out.append("returns: not the three return rates")
    return out + [f"{sid}: {', '.join(set(x) - ONE) or 'a field missing'}" for sid, x in d["players"].items() if set(x) - ONE or ONE - {"old"} - set(x)]


def problems(d):
    errs, n, pos_count = unknown(d) + shape(d), len(d["stats"]), {}
    for sid, x in d["players"].items():
        pos_count[x["pos"]] = pos_count.get(x["pos"], 0) + 1
        if len(x["pg"]) != n or any((not isinstance(v, (int, float))) or math.isnan(v) or v < 0 for v in x["pg"]):
            errs.append(f"{sid}: bad stat line")
        if not (0 < x["avail"] <= 1):
            errs.append(f"{sid}: availability {x['avail']}")
        # the dynasty page's: his chance with no tag, games missed in a row, the kind of tag
        if not (0 < x.get("well", 0) <= 1) or not (isinstance(x.get("miss"), int) and 0 <= x["miss"] <= 18) or x.get("tag") not in ("", "ir", "out", "q") or not x.get("tag") and abs(x["well"] - x["avail"]) > .0011:
            errs.append(f"{sid}: chance with no tag {x.get('well')}, missed {x.get('miss')}, tag {x.get('tag')}")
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
    return errs, pos_count


if __name__ == "__main__":
    doc = json.load(open(sys.argv[1] if len(sys.argv) > 1 else "data/projections_ros.json"))
    bad, count = problems(doc)
    print(f"{len(doc['players'])} players {count}, after Week {doc['asofWeek']}: {'OK' if not bad else f'{len(bad)} problem(s)'}")
    for e in bad[:20]:
        print("  ", e)
    sys.exit(1 if bad else 0)
