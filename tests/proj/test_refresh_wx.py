"""The forecast refresh before kickoffs (scripts/proj/refresh_wx.py): it gives a week's games the same percents a build would, from data/venues.json alone; touches nothing but "wx" in
proj.json; keeps what a game had once it has kicked off; and with no answer, no games or an old forecast does no harm. Made-up weather, the real 2026 schedule, no network.
Usage: python3 tests/proj/test_refresh_wx.py"""
import json, os, shutil, sys, tempfile, unittest
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from test_wx import ROOT, UTC, functions, pd, quiet, service, wx  # noqa: E402
import refresh_wx as R  # noqa: E402

SCHED = json.load(open(os.path.join(ROOT, "tests/site/fixtures/sched-2026.json"), encoding="utf-8"))["g"]; VEN = json.load(open(os.path.join(ROOT, "tests/site/fixtures/venues-2026.json"), encoding="utf-8"))
SKY = {"PHI00": (50, 14, 95, 4, 0), "PIT00": (24, 21, 90, .6, .6), "KAN00": (41, 12, 0, 0, 0)}
T = lambda s: datetime.strptime(s, "%Y-%m-%dT%H:%MZ").replace(tzinfo=UTC)
adj = lambda parts, lead: wx.percent(parts, lead, json.load(open(os.path.join(ROOT, "data/weather-effect.json"), encoding="utf-8")))


def down(*a): raise OSError("no route")


class Refresh(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp(); self.addCleanup(shutil.rmtree, self.d); json.dump(VEN, open(os.path.join(self.d, "venues.json"), "w"))

    def put(self, week=16, wx_=None, season=2026):
        doc = {"season": season, "week": week, "built": "2026-12-24T09:55Z", "p": {"1": [12.31], "2": [18.0, 20.25]}, "m": {"1": -0.4}, **({"wx": wx_} if wx_ else {}), "r": {"1": [5.1, 11.0, 17.9, 12.0]}, "late_out": []}
        self.raw = json.dumps(doc, separators=(",", ":")); open(os.path.join(self.d, "proj.json"), "w").write(self.raw); return doc

    def run_(self, now, ask):
        rc, o = quiet(R.main, self.d, T(now), ask); self.assertEqual(rc, 0); raw = open(os.path.join(self.d, "proj.json")).read(); self.assertEqual(sorted(os.listdir(self.d)), ["proj.json", "venues.json"]); return json.loads(raw), raw, o

    def test_thursday_night(self):   # Texans at Eagles, 7:15 pm Central: the 3 am build had the day-ahead share, the run at 5:55 pm has the game-day one
        am = {"built": "2026-12-24T09:55Z", "games": {"HOU@PHI": {"lead": 15.3, "roof": "open", "parts": ["rain"]}}, "adj": {t: adj(["rain"], 15.3) for t in ("HOU", "PHI")}}; was = self.put(wx_=am); seen = []
        now, _, o = self.run_("2026-12-24T23:55Z", service(SKY, seen)); self.assertEqual(now["wx"]["adj"]["PHI"], adj(["heavy", "w10"], 1.3)); self.assertEqual(now["wx"]["adj"]["PHI"], now["wx"]["adj"]["HOU"]); self.assertLess(now["wx"]["adj"]["PHI"]["QB"], am["adj"]["PHI"]["QB"])
        self.assertEqual((now["wx"]["built"], now["wx"]["games"]["HOU@PHI"]["lead"], now["wx"]["games"]["HOU@PHI"]["parts"]), ("2026-12-24T23:55Z", 1.3, ["heavy", "w10"])); self.assertEqual(len(seen), 1)
        self.assertEqual({k: v for k, v in now.items() if k != "wx"}, {k: v for k, v in was.items() if k != "wx"}); self.assertEqual(list(now), list(was))   # nothing else moves, and the projections' own date stays

    def test_the_same_as_a_build(self):   # every week that is still to come or behind us: the same games, times, places and percents as from nflverse's own schedule rows
        P = wx.weather.load_stadiums(); of = {(g[0], g[1]): g for g in VEN["g"]}; n = 0
        for week in range(1, 19):
            rows = [{"home_team": {"LAR": "LA"}.get(h, h), "away_team": {"LAR": "LA"}.get(a, a), "gameday": day, "gametime": hm} for w, day, a, h, hm in SCHED if w == week]
            for r in rows: r["stadium_id"] = of[(week, r["home_team"])][4]; r["stadium"] = VEN["st"][r["stadium_id"]][0]
            sky = {s: ((18, 24, 60, .5, .4) if i % 3 == 0 else (88, 8, 10, 0, 0) if i % 3 == 1 else (47, 13, 90, 2, 0)) for i, s in enumerate(P["ids"])}
            for now in sorted({T(g[3]) - timedelta(hours=h) for g in VEN["g"] if g[0] == week and g[3] for h in (1.3, 16)})[::3]:
                self.put(week); mine = self.run_(now.strftime("%Y-%m-%dT%H:%MZ"), service(sky))[0]["wx"]; same = {k: v for k, v in mine["games"].items()}
                moved = {f"{g[2]}@{g[1]}" for g in VEN["g"] if g[0] == week for r in rows if r["home_team"] == g[1] and g[3] and wx.weather.kickoff_utc(r["gameday"], r["gametime"]) != T(g[3])}   # a game that has moved since the fixture was written
                built = quiet(wx.for_build, pd.DataFrame(rows), None, 2026, week, now, service(sky))[0]
                self.assertEqual({k: v for k, v in same.items() if k not in moved}, {k: v for k, v in built["games"].items() if k not in moved}, (week, now)); n += len(same)
                self.assertEqual({t: v for t, v in mine["adj"].items() if not any(t in k.split("@") for k in moved)}, {t: v for t, v in built["adj"].items() if not any(t in k.split("@") for k in moved)})
        self.assertGreater(n, 500)

    def test_sunday_afternoon(self):   # the noon games keep what they had, their own time with it; the later ones get today's forecast
        am = {"built": "2026-12-27T16:47Z", "games": {}, "adj": {}}; self.put(wx_=am); noon = self.run_("2026-12-27T16:47Z", service(SKY))[0]["wx"]; on = {f"{g[2]}@{g[1]}": T(g[3]) for g in VEN["g"] if g[0] == 16}
        self.assertTrue(noon["adj"]); self.put(wx_=noon); late = self.run_("2026-12-27T20:03Z", service({}))[0]["wx"]; played = {k for k, t in on.items() if t <= T("2026-12-27T20:03Z")}
        for k in noon["games"]:
            for t in k.split("@"):
                self.assertEqual(late["adj"].get(t), noon["adj"].get(t) if k in played else None, k)   # the sky has cleared: only a game under way still has weather in it
            if k in played: self.assertEqual(late["games"][k], {"at": "2026-12-27T16:47Z", **noon["games"][k]})
        self.assertEqual(noon["adj"]["PIT"], adj(["deep", "w20", "cold"], 1.2)); self.assertIn("PIT", late["adj"]); self.assertIn("KC", noon["adj"]); self.assertNotIn("KC", late["adj"])   # Pittsburgh at noon, Kansas City at 3:25

    def test_the_morning_after(self):   # Friday's 3 am build starts from the file the Thursday refresh wrote (build-data.yml copies it next to the build's output): the played game keeps the last forecast before its kickoff
        self.put(); thu = self.run_("2026-12-24T23:55Z", service(SKY))[0]; self.assertEqual(sorted(thu["wx"]["adj"]), ["HOU", "PHI"]); had = thu["wx"]["games"]["HOU@PHI"]
        rows = [r for r in R.week_games(VEN, 2026, 16) if r.home_team != "PHI"]; left = {t for r in rows for t in (r.home_team, r.away_team)}; self.assertEqual(len(left), 30)
        def build(prev):   # as build_proj.py does it: this run's forecast for the games left, then what the last file had for the teams that have played
            w = quiet(wx.for_build, R.Games(rows), prev, 2026, 16, T("2026-12-25T09:17Z"), service(SKY))[0]
            return quiet(functions({"carry_over"})["carry_over"], {"season": 2026, "week": 16, "p": {}, "wx": w}, prev, {}, {}, left)[0]["wx"]
        fri = build(thu); self.assertEqual({t: fri["adj"].get(t) for t in ("HOU", "PHI")}, thu["wx"]["adj"]); self.assertEqual(fri["games"]["HOU@PHI"], {"at": "2026-12-24T23:55Z", **had}); self.assertEqual(fri["built"], "2026-12-25T09:17Z")
        self.assertEqual(build(json.loads(json.dumps({**thu, "wx": fri})))["games"]["HOU@PHI"], fri["games"]["HOU@PHI"])   # and the morning after that, with its own time still
        self.assertNotIn("HOU", build(None)["adj"])   # without the copy it would be gone: check_stats_page.mjs holds the workflow to it

    def test_no_answer(self):
        w = {"built": "2026-12-24T09:55Z", "games": {"HOU@PHI": {"lead": 15.3, "roof": "open", "parts": ["rain"]}}, "adj": {"HOU": {"WR": -5.0}, "PHI": {"WR": -5.0}}}
        self.put(wx_=w); _, raw, o = self.run_("2026-12-24T23:55Z", down); self.assertEqual(raw, self.raw); self.assertIn("::warning::", o)                      # 14 hours old: it stands, to the byte
        self.put(wx_={**w, "built": "2026-12-23T09:55Z"}); now, _, _ = self.run_("2026-12-24T23:55Z", down); self.assertNotIn("wx", now); self.assertEqual(now["m"], {"1": -0.4})   # over a day old: out, as in a build
        self.put(); _, raw, _ = self.run_("2026-12-24T23:55Z", down); self.assertEqual(raw, self.raw)                                                          # none before and none now

    def test_nothing_to_go_by(self):   # another season's schedule, or a week it doesn't have: the numbers keep their weather
        w = {"built": "2026-12-24T09:55Z", "games": {}, "adj": {"PHI": {"WR": -5.0}}}
        for a in ({"season": 2027}, {"week": 19}):
            self.put(wx_=w, **a); _, raw, o = self.run_("2026-12-24T23:55Z", service(SKY)); self.assertEqual(raw, self.raw); self.assertIn("::warning::", o)

    def test_the_real_files(self):   # the committed files read, and a rewrite changes nothing but the weather
        for f in ("proj.json", "venues.json"): shutil.copy(os.path.join(ROOT, "data", f), self.d)
        raw = open(os.path.join(self.d, "proj.json"), encoding="utf-8").read(); doc = json.loads(raw); self.assertEqual(json.dumps(doc, separators=(",", ":")), raw.rstrip("\n"))
        self.assertEqual(json.load(open(os.path.join(self.d, "venues.json"), encoding="utf-8"))["season"], doc["season"]); self.assertTrue(R.week_games(json.load(open(os.path.join(self.d, "venues.json"), encoding="utf-8")), doc["season"], doc["week"]))


if __name__ == "__main__":
    unittest.main(verbosity=1, warnings="ignore")
