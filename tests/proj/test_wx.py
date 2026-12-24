"""Weather in the shown projection (scripts/proj/wx.py, Dec 23 2026) and everything it goes through on the way to the page.

  - The kinds of weather in a game: every cut point typed in, and 340 games shared with the page's own rule (tests/site/fixtures/wx_classes.json; check_weather.mjs holds stats.html to the same file).
  - Hours: temperature and wind of the hour, what falls from the stamp an hour later; an empty hour means no forecast for that game.
  - The percents, worked out here from data/weather-effect.json and the shares as the lab printed them (weather_proj/out/skill.txt, kdst.txt), within 12 hours and from 12 to 36.
  - Which games: not under way, a time posted, 36 hours or less, open air; one request for all of them; indoor games and roofs that open listed, never asked for.
  - Trouble: no answer, an answer for the wrong number of places, one stadium without hours, no last run, a last run too old or from another week. Never an exception, never half a week.
  - After the build: a team that has played keeps the weather its number had; the log has the shown number with it, and the percents; kickers in their log too, D/ST untouched.
(redraft-trade-calc: the dynasty repo's test without the parts for files that aren't here, its lab printouts, scorecard and streamer log. The refresh before kickoffs: test_refresh_wx.py.)
Usage: python3 tests/proj/test_wx.py [--write]   (--write: the shared games again, after a change of the rule on purpose)"""
import ast, contextlib, io, json, os, random, re, sys, tempfile, unittest
from datetime import datetime, timedelta, timezone

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")); sys.path.insert(0, os.path.join(ROOT, "scripts", "proj"))
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
import wx  # noqa: E402

FIX = os.path.join(ROOT, "tests", "site", "fixtures", "wx_classes.json"); FX = json.load(open(os.path.join(ROOT, "data", "weather-effect.json"), encoding="utf-8"))
SRC = open(os.path.join(ROOT, "scripts", "proj", "build_proj.py"), encoding="utf-8").read(); UTC = timezone.utc
NOW = datetime(2026, 12, 24, 14, 30, tzinfo=UTC)   # Thursday 8:30 a.m. in Wisconsin, Week 16


def flat(**k): return [{"temp": 55, "wind": 4, "pop": 0, "mm": 0, "snow": 0, **k} for _ in range(4)]


CUTS = [("6 mm", flat(mm=1.5), "heavy"), ("just under 6 mm", flat(mm=1.49), "rain"), ("1 mm", flat(mm=.25), "rain"), ("just under 1 mm", flat(mm=.24), "little"), ("0.2 mm", flat(mm=.05), "little"), ("under 0.2 mm", flat(mm=.04), ""),
        ("a 50% chance", flat(pop=50), "rain"), ("49%", flat(pop=49), "little"), ("30%", flat(pop=30), "little"), ("29%", flat(pop=29), ""), ("10 mph", flat(wind=10), "w10"), ("9.9 mph", flat(wind=9.9), ""), ("20 mph", flat(wind=20), "w20"),
        ("19.9 mph", flat(wind=19.9), "w10"), ("32 °F", flat(temp=32), "cold"), ("32.1 °F", flat(temp=32.1), ""), ("20 °F", flat(temp=20), "bitter"), ("20.1 °F", flat(temp=20.1), "cold"), ("85 °F", flat(temp=85), ""), ("85.1 °F", flat(temp=85.1), "hot"),
        ("rain at 34 °F is snow", flat(temp=34, mm=.4), "deep"), ("at 34.1 °F it is rain", flat(temp=34.1, mm=.4), "rain"), ("half an inch of snow", flat(temp=33, mm=.45, snow=.3175), "deep"), ("just under", flat(temp=33, mm=.45, snow=.317), "snow"),
        ("mostly rain at 37 °F, some flakes", flat(temp=37, mm=1.6, snow=.1), "heavy"), ("mostly snow at 37 °F", flat(temp=37, mm=.6, snow=.42), "deep"), ("a 40% chance of flurries", flat(temp=30, pop=40), "cold"), ("no chance on file", flat(pop=None, mm=.3), "rain")]


def shared():
    """the shared games: the cut points, then made-up ones that reach every kind"""
    r = random.Random(41); L = [x[1] for x in CUTS]
    for _ in range(312):
        T, W, P, R = r.choice([12, 20, 26, 32.4, 33.5, 36, 48, 70, 86, 93]), r.choice([2, 7, 9.7, 11, 16, 19.6, 21, 27]), r.choice([0, 12, 28, 34, 47, 55, 90, None]), r.choice([0, 0, .02, .07, .2, .3, .9, 1.6, 3])
        L.append([{"temp": round(T + 2 * r.random() - 1, 2), "wind": round(W + r.random() - .5, 2), "pop": None if P is None else round(max(0, P - 9 * r.random())), "mm": round(R * (.5 + r.random()), 2),
                   "snow": round(r.choice([0, R * .7, R * .3]), 2) if T < 38 else 0} for _ in range(4)])
    return [{"rows": x, "parts": wx.classes(x)[0]} for x in L]


class Kinds(unittest.TestCase):
    def test_cut_points(self):
        for nm, rows, want in CUTS:
            self.assertEqual("+".join(wx.classes(rows)[0]), want, nm)
        self.assertEqual(wx.classes(flat(mm=2, wind=22, temp=18, snow=1.4, pop=95))[0], ["deep", "w20", "bitter"])

    def test_shared_games(self):
        G = json.load(open(FIX, encoding="utf-8"))["games"]; self.assertEqual(len(G), 340)
        for i, x in enumerate(G):
            self.assertEqual(wx.classes(x["rows"])[0], x["parts"], i)
        self.assertEqual({p for x in G for p in x["parts"]}, set(FX["parts"]) - {"indoors"})   # every kind is among them


def block(start, hours, f):
    """an hourly block of the service: f(hour number) -> (temp, wind, chance, mm, snow)"""
    T = [start + timedelta(hours=h) for h in range(hours)]; v = [f(h) for h in range(hours)]; k = list(wx.HOURLY)
    return {"time": [t.strftime("%Y-%m-%dT%H:%M") for t in T], **{a: [x[i] for x in v] for i, a in enumerate(k)}}


class Hours(unittest.TestCase):
    def test_stamps(self):
        d = datetime(2026, 12, 25, tzinfo=UTC); h = block(d, 48, lambda i: (i, 100 + i, 200 + i, 300 + i, 400 + i)); r = wx.game_hours(h, d + timedelta(hours=18, minutes=25))
        self.assertEqual([(x["temp"], x["wind"], x["pop"], x["mm"], x["snow"]) for x in r], [(18 + i, 118 + i, 219 + i, 319 + i, 419 + i) for i in range(4)])   # what falls is stamped at the end of its hour

    def test_gaps(self):
        d = datetime(2026, 12, 25, tzinfo=UTC); ko = d + timedelta(hours=18); f = lambda i: (40, 5, None, None, None) if i == 20 else (40, 5, 10, 0, 0)
        self.assertEqual(wx.classes(wx.game_hours(block(d, 48, f), ko))[0], [])                                      # an hour with no chance or amount still reads
        for hole in (0, 1):
            g = lambda i, hole=hole: tuple(None if i == 19 and j == hole else v for j, v in enumerate((40, 5, 10, 0, 0)))
            self.assertIsNone(wx.game_hours(block(d, 48, g), ko))                                                    # no temperature or no wind: no forecast
        self.assertIsNone(wx.game_hours(block(d, 20, lambda i: (40, 5, 10, 0, 0)), ko)); self.assertIsNone(wx.game_hours({"time": []}, ko)); self.assertIsNone(wx.game_hours({}, ko))
        self.assertIsNone(wx.game_hours(block(d, 48, lambda i: (float("nan"), 5, 10, 0, 0)), ko))


class Percents(unittest.TestCase):
    # left / held for what falls, wind and temperature, as the dynasty repo's lab printed them (scripts/backtests/weather_proj/out/skill.txt and kdst.txt, "fit on every season")
    LAB = {"skill": ([.839, 1.0, .555], [.807, .927, .967], [.678, .728, .958]), "K": ([.381, 1.0, .624], [.918, .903, .918], [.797, .720, .851])}

    def test_shares_are_the_labs(self):
        for key, (left, near, far) in self.LAB.items():
            for i, fam in enumerate(wx.FAM):
                self.assertAlmostEqual(wx.SHARE[key][fam][0], left[i] * near[i], places=9); self.assertAlmostEqual(wx.SHARE[key][fam][1], left[i] * far[i], places=9)

    def test_by_hand(self):
        v = lambda t, p: FX["parts"][t]["v"][FX["cols"].index(p)][0]; a = wx.percent(["rain", "w10"], 5, FX); b = wx.percent(["rain", "w10"], 20, FX)
        self.assertEqual(a["QB"], round(v("rain", "QB") * .839 * .807 + v("w10", "QB") * .927, 1)); self.assertEqual(a["K"], round(v("rain", "K") * .381 * .918 + v("w10", "K") * .903, 1))
        self.assertEqual(b["WR"], round(v("rain", "WR") * .839 * .678 + v("w10", "WR") * .728, 1)); self.assertEqual((a["QB"], a["WR"], a["K"]), (-9.4, -8.5, -6.3))   # the numbers themselves, from the count as it stands
        self.assertGreater(wx.percent(["deep"], 5, FX)["RB"], 5); self.assertEqual(wx.percent([], 5, FX), dict.fromkeys(wx.POS, 0.0)); self.assertNotIn("DST", a)
        self.assertEqual(wx.percent(["rain"], 12, FX), wx.percent(["rain"], 1, FX)); self.assertNotEqual(wx.percent(["rain"], 12.1, FX), wx.percent(["rain"], 12, FX))


COL = ["home_team", "away_team", "gameday", "gametime", "stadium_id", "stadium"]
WEEK = pd.DataFrame([("PHI", "HOU", "2026-12-24", "20:15", "PHI00", "Lincoln Financial Field"), ("CHI", "GB", "2026-12-25", "13:00", "CHI98", "Soldier Field"), ("SEA", "LA", "2026-12-25", "20:15", "SEA00", "Lumen Field"),
                     ("IND", "CIN", "2026-12-25", "16:30", "IND00", "Lucas Oil Stadium"), ("MIN", "WAS", "2026-12-25", "20:00", "MIN01", "U.S. Bank Stadium"), ("PIT", "CAR", "2026-12-27", "13:00", "PIT00", "Acrisure Stadium"),
                     ("DEN", "BUF", "2026-12-24", "08:00", "DEN00", "Empower Field"), ("NYJ", "NE", None, None, "NYC01", "MetLife Stadium"), ("KC", "SF", "2026-12-25", "12:00", "XYZ99", "A new stadium"),
                     ("JAX", "DAL", "2026-12-25", "09:30", "JAX00", "Tottenham Hotspur Stadium")], columns=COL)
PLACE = {tuple(v[:2]): k for k, v in wx.weather.load_stadiums()["ids"].items()}


def service(sky, seen=None, spoil=None):
    """sky: stadium -> (temp, wind, chance, mm, snow) for every hour"""
    def ask(places, first, last):
        if seen is not None: seen.append((places, first, last))
        d = datetime(first.year, first.month, first.day, tzinfo=UTC); L = [block(d, 24 * ((last - first).days + 1), lambda i, p=p: sky.get(PLACE[tuple(p)], (55, 4, 0, 0, 0))) for p in places]
        return spoil(L) if spoil else L
    return ask


RAIN = {"PHI00": (51, 11, 84, 1.3, 0), "LON02": (45, 5, 60, .3, 0)}


def quiet(f, *a, **k):
    with contextlib.redirect_stdout(io.StringIO()) as o: x = f(*a, **k)
    return x, o.getvalue()


class Games(unittest.TestCase):
    def test_which(self):
        seen = []; w = wx.adjust(WEEK, NOW, service(RAIN, seen)); self.assertEqual(len(seen), 1); places, first, last = seen[0]
        self.assertEqual({PLACE[tuple(p)] for p in places}, {"PHI00", "CHI98", "SEA00", "LON02"}); self.assertEqual((str(first), str(last)), ("2026-12-25", "2026-12-26"))
        self.assertEqual(set(w["games"]), {"HOU@PHI", "GB@CHI", "LA@SEA", "CIN@IND", "WAS@MIN", "SF@KC", "DAL@JAX"})   # not Sunday's, not the one under way, not the one with no time
        self.assertEqual({k: g["roof"] for k, g in w["games"].items()}, {"HOU@PHI": "open", "GB@CHI": "open", "LA@SEA": "open", "CIN@IND": "retractable", "WAS@MIN": "dome", "SF@KC": None, "DAL@JAX": "open"})
        self.assertEqual(set(w["adj"]), {"HOU", "PHI", "DAL", "JAX"}); self.assertEqual(w["adj"]["HOU"], w["adj"]["PHI"]); self.assertEqual(w["adj"]["PHI"], wx.percent(["rain", "w10"], 10.8, FX))
        self.assertEqual(w["games"]["HOU@PHI"], {"lead": 10.8, "roof": "open", "parts": ["rain", "w10"], "temp": 51, "wind": 11, "pop": 84, "mm": 5.2, "snow": 0.0}); self.assertEqual(w["games"]["GB@CHI"]["parts"], [])
        self.assertEqual(w["games"]["DAL@JAX"]["parts"], ["rain"]); self.assertEqual(w["adj"]["DAL"], wx.percent(["rain"], 24, FX))   # a game abroad goes by the stadium's name, and by the day-ahead share
        json.dumps(w, allow_nan=False)

    def test_the_edges_of_the_window(self):
        g = WEEK[WEEK.home_team == "PHI"]; ko = datetime(2026, 12, 25, 1, 15, tzinfo=UTC); n = lambda h: wx.adjust(g, ko - timedelta(hours=h), service(RAIN))["games"]
        self.assertEqual((len(n(36)), len(n(36.02)), len(n(.01)), len(n(0)), len(n(-1))), (1, 0, 1, 0, 0)); self.assertEqual(wx.adjust(g, ko - timedelta(hours=40), None), {"built": (ko - timedelta(hours=40)).strftime("%Y-%m-%dT%H:%MZ"), "games": {}, "adj": {}})   # nothing to ask for

    def test_request(self):
        urls, naps = [], []

        class R:
            def __init__(self, x): self.x = x
            def __enter__(self): return self
            def __exit__(self, *a): return False
            def read(self): return json.dumps(self.x).encode()

        def opener(answers):
            it = iter(answers)

            def f(req, timeout):
                urls.append(req.full_url); x = next(it)
                if isinstance(x, Exception): raise x
                return R(x)
            return f
        one = {"hourly": {"time": ["2026-12-25T00:00"]}}; d = NOW.date(); two = [(39.901, -75.167), (41.862, -87.617)]
        self.assertEqual(len(wx.fetch(two, d, d, opener([[one, one]]), naps.append)), 2); self.assertEqual(len(wx.fetch(two[:1], d, d, opener([one]), naps.append)), 1)   # one place comes back by itself
        u = urls[0]; self.assertIn("latitude=39.901,41.862&longitude=-75.167,-87.617&", u); self.assertIn("temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=GMT&start_date=2026-12-24&end_date=2026-12-24", u)
        self.assertRegex(u, r"hourly=[^&]*\bprecipitation\b(,|&)"); self.assertNotRegex(u, r"hourly=([^&]*,)?rain(,|&)")   # all that falls, showers too
        urls.clear(); self.assertEqual(len(wx.fetch(two, d, d, opener([OSError("lost"), [one], [one, one]]), naps.append)), 2); self.assertEqual((len(urls), naps), (3, [3, 6]))   # lost, then one place short, then right
        for bad in ([one], {"error": True}, [one, {"hourly": {}}], [one, {}]):
            with self.assertRaises(Exception): wx.fetch(two, d, d, opener([bad] * 3), lambda s: None)


class Trouble(unittest.TestCase):
    PREV = {"season": 2026, "week": 16, "wx": {"built": "2026-12-23T20:00Z", "games": {"HOU@PHI": {"parts": ["rain"]}, "CLE@BAL": {"parts": ["rain"]}}, "adj": {"HOU": {"WR": -5.0}, "PHI": {"WR": -5.0}, "BAL": {"WR": -5.0}}}}

    def down(self, *a): raise OSError("no route")

    def test_last_run_stands_in(self):
        w, o = quiet(wx.for_build, WEEK, self.PREV, 2026, 16, NOW, self.down); self.assertEqual((w["adj"], set(w["games"]), w["built"], w["kept"]), ({"HOU": {"WR": -5.0}, "PHI": {"WR": -5.0}}, {"HOU@PHI"}, "2026-12-23T20:00Z", 1)); self.assertIn("::warning::", o)

    def test_or_nothing(self):
        for prev in (None, {}, {**self.PREV, "week": 15}, {**self.PREV, "season": 2025}, {**self.PREV, "wx": {**self.PREV["wx"], "built": "2026-12-23T14:00Z"}}, {**self.PREV, "wx": {"built": None, "adj": {}}}, {**self.PREV, "wx": {"adj": {}}}, {"season": 2026, "week": 16}):
            w, o = quiet(wx.for_build, WEEK, prev, 2026, 16, NOW, self.down); self.assertIsNone(w, prev); self.assertIn("::warning::", o)

    def test_a_game_under_way_keeps_its_weather(self):   # Sunday, 2 p.m. in Wisconsin: the noon games have kicked off and their scores aren't posted, so the builder still has them in todo
        sun = pd.DataFrame([("PIT", "CAR", "2026-12-27", "13:00", "PIT00", "Acrisure Stadium"), ("BAL", "CLE", "2026-12-27", "13:00", "BAL00", "M&T Bank Stadium"), ("KC", "SF", "2026-12-27", "16:25", "KAN00", "GEHA Field at Arrowhead Stadium")], columns=COL)
        noon, two = datetime(2026, 12, 27, 16, 41, tzinfo=UTC), datetime(2026, 12, 27, 20, 5, tzinfo=UTC); sky = {"PIT00": (24, 21, 90, .6, .6), "KAN00": (41, 12, 0, 0, 0)}
        first = quiet(wx.for_build, sun, None, 2026, 16, noon, service(sky))[0]; self.assertEqual(set(first["adj"]), {"PIT", "CAR", "KC", "SF"}); prev = {"season": 2026, "week": 16, "wx": first}
        calm, o = quiet(wx.for_build, sun, prev, 2026, 16, two, service({"KAN00": (41, 4, 0, 0, 0)}))   # Kansas City has calmed down since; Pittsburgh is playing in it
        self.assertEqual(calm["adj"], {t: first["adj"]["PIT"] for t in ("PIT", "CAR")}); self.assertEqual(calm["games"]["CAR@PIT"], {"at": "2026-12-27T16:41Z", **first["games"]["CAR@PIT"]}); self.assertEqual(calm["games"]["SF@KC"]["parts"], []); self.assertEqual(calm["games"]["CLE@BAL"]["parts"], [])
        self.assertEqual(calm["built"], "2026-12-27T20:05Z"); self.assertIn("under way", o)
        third = quiet(wx.for_build, sun, {**prev, "wx": calm}, 2026, 16, two + timedelta(hours=1), service({}))[0]; self.assertEqual(third["games"]["CAR@PIT"]["at"], "2026-12-27T16:41Z")   # and again an hour later: still its own time
        old = {**prev, "wx": {**first, "built": "2026-12-26T15:00Z"}}; w = quiet(wx.for_build, sun, old, 2026, 16, two, self.down)[0]; self.assertEqual((set(w["adj"]), w["built"], "kept" in w), ({"PIT", "CAR"}, "2026-12-26T15:00Z", False))   # the service down and the last run too old for a game still to come: only the one under way
        w = quiet(wx.for_build, sun, prev, 2026, 16, two, self.down)[0]; self.assertEqual((set(w["adj"]), w["kept"]), ({"PIT", "CAR", "KC", "SF"}, 1))
        self.assertEqual(quiet(wx.for_build, sun, {**prev, "week": 15}, 2026, 16, two, service({}))[0]["adj"], {}); self.assertEqual(quiet(wx.for_build, sun, None, 2026, 16, two, service({}))[0]["adj"], {})   # another week's file, or none

    def test_one_stadium_empty(self):
        w, _ = quiet(wx.for_build, WEEK, None, 2026, 16, NOW, service({**RAIN, "CHI98": (None, None, None, None, None)})); self.assertEqual(w["games"]["GB@CHI"], {"lead": 27.5, "roof": "open", "none": 1}); self.assertNotIn("CHI", w["adj"]); self.assertIn("PHI", w["adj"])

    def test_fewer_places_than_asked(self):   # zip would quietly give the wrong stadium's weather: fetch refuses it (test_request), and nothing here lines up by luck
        w, _ = quiet(wx.for_build, WEEK, None, 2026, 16, NOW, service(RAIN, spoil=lambda L: L[:1])); self.assertEqual({k for k, g in w["games"].items() if "parts" in g} - {"HOU@PHI"}, set())

    def test_of(self):
        w = {"adj": {"PHI": {"WR": -8.5}}}; self.assertAlmostEqual(wx.of(w, "PHI", "WR"), .915); self.assertEqual([wx.of(w, "PHI", "DST"), wx.of(w, "HOU", "WR"), wx.of(None, "PHI", "WR"), wx.of({}, None, None)], [1, 1, 1, 1])


def functions(names, consts=()):
    keep = [n for n in ast.parse(SRC).body if (isinstance(n, ast.FunctionDef) and n.name in names) or (isinstance(n, ast.Assign) and getattr(n.targets[0], "id", "") in consts)]; ns = {"pd": pd, "np": np, "os": os, "json": json}
    exec(compile(ast.Module(keep, []), "build_proj", "exec"), ns); return ns


class AfterTheBuild(unittest.TestCase):
    A, B = {"WR": -8.5, "K": -6.3}, {"WR": -3.0, "K": -4.0}

    def carry(self, now, was, left):
        prev = {"season": 2026, "week": 16, "p": {}, "m": {}, "wx": was}; doc = {"season": 2026, "week": 16, "p": {}, **({"wx": now} if now else {})}; prev = {k: v for k, v in prev.items() if v is not None}
        return quiet(functions({"carry_over"})["carry_over"], doc, prev, {}, {}, set(left))[0].get("wx")

    def test_a_played_team_keeps_its_weather(self):
        was = {"built": "t1", "games": {"HOU@PHI": {"parts": ["rain"]}, "CAR@PIT": {"parts": ["w10"]}}, "adj": {"HOU": self.A, "PHI": self.A, "CAR": self.B, "PIT": self.B}}; now = {"built": "t2", "games": {"CAR@PIT": {"parts": []}}, "adj": {}}
        self.assertEqual(self.carry(now, was, {"CAR", "PIT"}), {"built": "t2", "games": {**{"HOU@PHI": {"at": "t1", "parts": ["rain"]}}, "CAR@PIT": {"parts": []}}, "adj": {"HOU": self.A, "PHI": self.A}})   # Pittsburgh is still to play: this run's word counts
        self.assertEqual(self.carry(None, was, {"CAR", "PIT"})["adj"], {"HOU": self.A, "PHI": self.A})                        # no forecast this run: the played game keeps its own all the same
        self.assertEqual(self.carry(now, None, {"CAR", "PIT"}), now); self.assertIsNone(self.carry(None, None, set())); self.assertEqual(self.carry(now, was, {"HOU", "PHI", "CAR", "PIT"}), now)

    def test_log(self):
        ns = functions({"snapshot", "write_json_atomic"}, ("RULED_OUT", "QB6", "TEAM_FIX")); feed = [{"player_id": i, "team": t, "stats": {"pts_ppr": 14.0}, "player": {"position": p}} for i, t, p in (("1", "PHI", "WR"), ("2", "LAR", "WR"), ("3", "PHI", "RB"))]
        mx = pd.DataFrame({"sid": ["1", "2", "3"], "position": ["WR", "WR", "RB"], "shown": [20.0, 10.0, 8.0], "consensus": [np.nan] * 3})
        for doc_wx in ({"built": "t", "games": {}, "adj": {"PHI": self.A, "LA": self.B}}, None):
            with tempfile.TemporaryDirectory() as d:
                ns.update(OUT=os.path.join(d, "proj.json"), SL_STATUS_SID={}, FIRST_TRAIN=2013); quiet(ns["snapshot"], {"season": 2026, "week": 16, "built": "b", "teams": ["PHI"], "blend": {}, "p": {}, **({"wx": doc_wx} if doc_wx else {})}, None, feed, mx); s = json.load(open(os.path.join(d, "projlog", "2026-w16.json")))["snaps"][0]
            self.assertEqual([s["p"][i][8] for i in "123"], [18.3, 9.7, 8.0] if doc_wx else [20.0, 10.0, 8.0]); self.assertEqual(s.get("wx"), doc_wx and doc_wx["adj"])   # Sleeper's LAR is the file's LA; the back has no number for it

    def test_ranges_centre(self):   # the same percent on the centre a range is built around
        self.assertIn("c = c * np.array([wx.of(wx_doc, tm.get(sid) or team, p) for sid, team, p in zip(t.sleeper_id, t.team, t.position)])", SRC); self.assertEqual(SRC.count("build_ranges(test, train, predict_ppr, sl_feed, games, cur, MX, WX)"), 1)

    def test_kicker_log(self):
        import importlib.util
        argv = sys.argv; d = tempfile.mkdtemp(); sys.argv = ["kdst_log.py", "/none", d]
        try: sp = importlib.util.spec_from_file_location("kdst_wx", os.path.join(ROOT, "scripts/proj/kdst_log.py")); KL = importlib.util.module_from_spec(sp); sp.loader.exec_module(KL)
        finally: sys.argv = argv
        KL.DATA = d; KL.ours = lambda s, w: {"PHI": [10.0, 7.0, "line"], "HOU": [None, 6.0, "line"], "KC": [9.0, 5.0, "line"]}; KL.sleeper = lambda s, w: {"PHI": [8.8, 6.6]}
        json.dump({"season": 2026, "week": 16, "built": "b", "teams": ["PHI", "HOU", "KC"], "wx": {"adj": {"PHI": self.A, "HOU": self.A}}}, open(os.path.join(d, "proj.json"), "w")); quiet(KL.snapshot); s = json.load(open(os.path.join(d, "projlog", "2026-w16-kdst.json")))["snaps"][0]
        self.assertEqual(s["t"], {"PHI": [9.37, 8.8, 7.0, 6.6, "line"], "HOU": [None, None, 6.0, None, "line"], "KC": [9.0, None, 5.0, None, "line"]}); self.assertEqual(s["wx"], {"HOU": -6.3, "PHI": -6.3})



if __name__ == "__main__":
    if "--write" in sys.argv:
        json.dump({"note": "A game's four hours and its kinds of weather, by scripts/proj/wx.py classes(); index.html wxRead must agree. Written by tests/proj/test_wx.py --write", "games": shared()}, open(FIX, "w", encoding="utf-8"), separators=(",", ":")); print("written"); sys.exit()
    unittest.main(verbosity=1, warnings="ignore")
