"""data/venues.json, the Weather tab's schedule (scripts/proj/build_venues.py, Dec 23 2026): made-up seasons through the real builder, a bad one kept out, and the committed
file against the real 2026 schedule the page checks use. Usage: python3 tests/proj/test_venues.py [repo root]"""
import json, os, subprocess, sys, tempfile
from datetime import datetime, timedelta, timezone

ROOT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else ".")
HEAD = "season,week,game_type,gameday,gametime,home_team,away_team,stadium_id,stadium\n"
S = json.load(open(os.path.join(ROOT, "scripts/proj/stadiums.json"), encoding="utf-8"))
fails, n_checks = [], [0]
ok = lambda n, c, d="": (n_checks.__setitem__(0, n_checks[0] + 1), print(("ok   " if c else "FAIL ") + n + ("" if c else f"  ({str(d)[:300]})")), None if c else fails.append(n))
TEAMS = sorted("ARI ATL BAL BUF CAR CHI CIN CLE DAL DEN DET GB HOU IND JAX KC LA LAC LV MIA MIN NE NO NYG NYJ PHI PIT SEA SF TB TEN WAS".split())


def season(y=2026, weeks=17):
    """17 weeks of 16 games, everyone at PHI00's address: a season the builder's own check accepts."""
    return [[y, w, "REG", f"{y}-{10 + (w > 9):02d}-{1 + w % 28:02d}", "13:00", TEAMS[i], TEAMS[31 - i], "PHI00", "Lincoln Financial Field"] for w in range(1, weeks + 1) for i in range(16)]


def run(d, rows, out="venues.json"):
    with open(os.path.join(d, "games.csv"), "w", encoding="utf-8") as f:
        f.write(HEAD + "".join(",".join("" if x is None else str(x) for x in g) + "\n" for g in rows))
    p = subprocess.run([sys.executable, os.path.join(ROOT, "scripts/proj/build_venues.py"), d, os.path.join(d, out)], capture_output=True, text=True)
    path = os.path.join(d, out)
    return p.returncode, p.stdout + p.stderr, json.load(open(path, encoding="utf-8")) if os.path.exists(path) else None


def with_(rows, i, **k):
    c = HEAD.strip().split(","); r = list(rows[i])
    for a, b in k.items():
        r[c.index(a)] = b
    return rows[:i] + [r] + rows[i + 1:]


with tempfile.TemporaryDirectory() as d:
    base = season(); G = lambda doc, i: doc["g"][i]
    rc, o, doc = run(d, base); ok("a whole season: written, 272 games", rc == 0 and len(doc["g"]) == 272 and doc["season"] == 2026 and doc["cols"] == ["w", "home", "away", "ko", "st"], o)
    ok("the stadium's name, city, place and roof", doc["st"]["PHI00"][:2] == ["Lincoln Financial Field", "Philadelphia, PA"] and doc["st"]["PHI00"][2:] == S["ids"]["PHI00"], doc["st"])
    ok("a nickname for each of the 32 teams", sorted(doc["tm"]) == TEAMS and len(set(doc["tm"].values())) == 32)
    # kickoff in UTC, summer and winter time, the night game that is the next day in UTC, the morning game abroad
    r = with_(with_(with_(with_(base, 0, gameday="2026-10-31", gametime="13:00"), 1, gameday="2026-11-01", gametime="13:00"), 2, gameday="2026-11-02", gametime="20:15"), 3, gameday="2026-10-11", gametime="09:30")
    by = {(g[1], g[2]): g[3] for g in run(d, r, "t.json")[2]["g"] if g[0] == 1}; at = lambda i: by[(r[i][5], r[i][6])]
    ok("kickoffs in UTC: the day before the clocks go back, the day they do, a night game, a morning one", [at(0), at(1), at(2), at(3)] == ["2026-10-31T17:00Z", "2026-11-01T18:00Z", "2026-11-03T01:15Z", "2026-10-11T13:30Z"], [at(i) for i in range(4)])
    # gaps: no time, no date, a stadium nobody has heard of, a game abroad that nflverse files under the home team's own stadium
    r = with_(with_(with_(with_(base, 0, gametime=None), 1, gameday=None, gametime=None), 2, stadium_id="XYZ99", stadium="New Park"), 3, stadium_id="JAX00", stadium="Tottenham Hotspur Stadium")
    rc, o, q = run(d, r, "g.json"); by = {(g[1], g[2]): g for g in q["g"] if g[0] == 1}; g = lambda i: by[(r[i][5], r[i][6])]
    ok("no time or no date posted: no kickoff, the game still listed", rc == 0 and g(0)[3] is None and g(1)[3] is None and len(q["g"]) == 272, [g(0), g(1)])
    ok("an unknown stadium: listed with no place, and the run says so", q["st"]["XYZ99"] == ["New Park", "", None, None, None] and "no place on file for XYZ99" in o, o)
    ok("a game abroad filed under the home team's own stadium goes by the stadium's name", g(3)[4] == "LON02" and q["st"]["LON02"][1:] == ["London, England"] + S["ids"]["LON02"], g(3))
    # which games: the newest season's regular season
    rc, o, q = run(d, season(2025) + base + [[2026, 19, "WC", "2027-01-16", "13:00", "PHI", "SF", "PHI00", "Lincoln Financial Field"]], "n.json"); ok("the newest season, regular season only", rc == 0 and q["season"] == 2026 and len(q["g"]) == 272 and max(x[0] for x in q["g"]) == 17, o)
    rc, o, q = run(d, with_(with_(base, 14, home_team="JAC"), 15, away_team="LAR"), "a.json"); ok("other spellings of a team become ours", rc == 0 and q["g"] == doc["g"], o)
    # nothing new: the file isn't touched; a moved kickoff is
    was = json.dumps(run(d, base)[2]); rc, o, q = run(d, base); ok("the same games again: the file stays as it was, its date too", rc == 0 and "nothing changed" in o and json.dumps(q) == was, o)
    rc, o, q = run(d, with_(base, 5, gametime="20:20")); ok("a moved kickoff is written", rc == 0 and len({tuple(x) for x in q["g"]} - {tuple(x) for x in json.loads(was)["g"]}) == 1, o); was = json.dumps(q)
    # a bad schedule: exit 1, the old file kept
    for nm, bad in {"half a season": base[:120], "a team twice in one week": with_(base, 1, home_team=base[0][5]), "a team that doesn't exist": with_(base, 0, home_team="XXX"), "most stadiums unknown": [x[:7] + [f"X{i:03d}", "?"] for i, x in enumerate(base)]}.items():
        rc, o, q = run(d, bad); ok(f"{nm}: refused, the last good file stays", rc == 1 and "::error::" in o and json.dumps(q) == was, o)

# the committed file: the real 2026 schedule, game by game
V = json.load(open(os.path.join(ROOT, "data/venues.json"), encoding="utf-8"))
if V["season"] == 2026:
    F = json.load(open(os.path.join(ROOT, "tests/site/fixtures/sched-2026.json"), encoding="utf-8"))["g"]; T = lambda t: {"LAR": "LA"}.get(t, t)
    a, b = {(w, T(h), T(v)) for w, _, v, h, _ in F}, {(g[0], g[1], g[2]) for g in V["g"]}
    ok("the committed file: the same 272 games as the page checks' schedule", a == b, sorted(a ^ b)[:4])
    day = {(w, T(h)): dt for w, dt, v, h, _ in F}; off = [g for g in V["g"] if g[0] <= 16 and g[3] and (datetime.strptime(g[3], "%Y-%m-%dT%H:%MZ") - timedelta(hours=4)).strftime("%Y-%m-%d") != day[(g[0], g[1])]]
    ok("and the same days, through Week 16 (later games can still move)", len(off) <= 1, off[:4])   # the opener in Australia is the evening before in the United States
    ok("every stadium in it is one we know, with a city, a place on Earth and a roof", all(x[1] and abs(x[2]) <= 60 and abs(x[3]) <= 180 and x[4] in ("open", "dome", "retractable") for x in V["st"].values()), [k for k, x in V["st"].items() if not x[1] or x[2] is None])
ok("every game has its stadium", all(g[4] in V["st"] for g in V["g"]))
print(f"\n## build_venues: {n_checks[0] - len(fails)} of {n_checks[0]} passed"); sys.exit(1 if fails else 0)
