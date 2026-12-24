"""(redraft-trade-calc) Copied from dynasty-trade-calc (Dec 24 2026); only the last test differs, for this site's daily job.
Team context in the shown projection (scripts/proj/team_context.py, Dec 24 2026) and how the build uses it.

  - Same answer as the scikit-learn model that was scored: 64 player-games (fixtures/mix_team_parity.json), with the roster inputs in and with them blank.
  - A teammate ruled out counts now; one back from missing games counts as a minus; a player's own share never counts; nothing from the week itself or later is read.
  - Sleeper's feed added up by team: against the betting line, his share, his place at his position, this week's QB against the team's QBs so far.
  - Fails soft: no feed, the consensus on, or any trouble means the model from before (mix_model.json); no rosters means those inputs are blank.
  - Each past week's QBs are read from Sleeper once and kept.
  - data/next-game.json, the usage forecast's next game: who is in it, and that an empty feed leaves it alone.
Usage: python3 tests/proj/test_team_context.py
"""
import ast, contextlib, io, json, os, sys, tempfile, unittest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "scripts", "proj"))
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
import mix as MX  # noqa: E402
import team_context as TC  # noqa: E402

SRC = open(os.path.join(ROOT, "scripts", "proj", "build_proj.py"), encoding="utf-8").read()


def builder(*names, **ns):
    """functions out of build_proj.py without running the script"""
    ns = {"pd": pd, "np": np, "os": os, "json": json, **ns}
    for n in ast.parse(SRC).body:
        if isinstance(n, ast.FunctionDef) and n.name in names: exec(compile(ast.Module([n], []), n.name, "exec"), ns)
    return ns


def quiet(f, *a, **k):
    with contextlib.redirect_stdout(io.StringIO()) as o: r = f(*a, **k)
    return r, o.getvalue()


class Parity(unittest.TestCase):
    def test_equals_the_scored_model(self):
        m = MX.load_model(MX.MODEL_TEAM); R = json.load(open(os.path.join(ROOT, "tests", "proj", "fixtures", "mix_team_parity.json")))["rows"]; X = pd.DataFrame([r["x"] for r in R]).astype(float).assign(position=[r["position"] for r in R])
        for blank, key in (([], "correction"), (TC.MATES, "correction_no_rosters")):
            got = MX.correction(m, X.assign(**{c: np.nan for c in blank})); self.assertLess(np.abs(got - np.array([r[key] for r in R])).max(), 1e-6, key)
        a, b = (np.array([r[k] for r in R]) for k in ("correction", "correction_no_rosters")); self.assertGreater(np.abs(a - b).max(), .05)
        self.assertTrue(set(TC.NEW) <= set(m["features"])); self.assertFalse({"ep", "epgap", "ecr_sd"} & set(m["features"])); self.assertFalse(set(TC.NEW) & set(MX.load_model()["features"]))


class Teammates(unittest.TestCase):
    """AAA: A (30% of targets), B (20%), C (10%), D (RB, 60% of carries), E (RB, 40%). A missed Weeks 3-4; D is out this week, Week 5."""
    def setUp(self):
        T = dict(A=("WR", .3, 0.), B=("WR", .2, 0.), C=("TE", .1, 0.), D=("RB", .05, .6), E=("RB", .05, .4)); rows = []; self.played = {}
        for w in range(1, 5):
            for p, (pos, t, r) in T.items():
                if p == "A" and w >= 3: continue
                rows.append((p, 2026, w, "AAA", pos, t, r)); self.played.setdefault((2026, "AAA", w), set()).add(p)
        self.stat = pd.DataFrame(rows, columns=["player_id", "season", "week", "team", "position", "tsh", "rsh"]); self.roster = {(2026, "AAA", w): set("ABCDE") for w in range(1, 6)}
        self.rows = pd.DataFrame([(p, 2026, 5, "AAA", T[p][0]) for p in "BCE"], columns=["player_id", "season", "week", "team", "position"], index=[10, 11, 12])

    def go(self, out=((2026, 5, "D"),), **k):
        a = dict(stat=self.stat, played=self.played, roster=self.roster); a.update(k); return TC.teammates(self.rows, a["stat"], a["played"], a["roster"], set(out))

    def test_out_and_back(self):
        M = self.go(); a, d = .6 / 4, 2.4 / 6                                   # A: 2 games of 30% over 2 + 2; D: 4 games of 60% over 4 + 2
        self.assertEqual(list(M.index), [10, 11, 12]); self.assertAlmostEqual(M.mt_now_r[12], d); self.assertAlmostEqual(M.mt_d_r[12], d); self.assertAlmostEqual(M.mt_d_pos[12], d)
        self.assertAlmostEqual(M.mt_was_t[10], a / 2)                           # A missed two of B's last four games
        self.assertAlmostEqual(M.mt_d_t[10], .2 / 6 - a / 2); self.assertLess(M.mt_d_t[10], 0)          # A is back: less for B
        self.assertAlmostEqual(M.mt_d_pos[10], -a / 2); self.assertAlmostEqual(M.mt_d_pos[11], 0.0)      # A is a WR like B, not a TE like C
        self.assertAlmostEqual(self.go(out=()).mt_now_t.abs().sum(), 0.0)

    def test_himself_and_the_gone_dont_count(self):
        self.assertAlmostEqual(self.go(out=((2026, 5, "B"),)).mt_now_t[10], 0.0)
        M = self.go(roster={k: v - {"A", "D"} for k, v in self.roster.items()}); self.assertAlmostEqual(M[["mt_now_r", "mt_was_t"]].abs().sum().sum(), 0.0)   # off the roster: nobody's waiting on him

    def test_reads_nothing_from_the_week_or_later(self):
        late = pd.DataFrame([("A", 2026, 5, "AAA", "WR", .9, 0.), ("Z", 2026, 6, "AAA", "WR", .9, 0.)], columns=self.stat.columns)
        P = {**self.played, (2026, "AAA", 5): {"A", "B"}, (2026, "AAA", 6): {"Z"}}; pd.testing.assert_frame_equal(self.go(), self.go(stat=pd.concat([self.stat, late]), played=P))

    def test_first_week(self):
        r = self.rows.assign(week=1); self.assertEqual(float(TC.teammates(r, self.stat, self.played, self.roster, {(2026, 1, "D")}).abs().sum().sum()), 0.0)


FEED = [{"player_id": "1", "team": "LAR", "stats": {"pts_ppr": 18.0, "pass_int": 1.0, "pass_yd": 250, "pass_td": 2}, "player": {"position": "QB"}}, {"player_id": "2", "team": "LAR", "stats": {"pts_ppr": 12.0, "rec_tgt": 9, "rec_yd": 80, "rec_td": .5}, "player": {"position": "WR"}},
        {"player_id": "3", "team": "LAR", "stats": {"pts_ppr": 6.0, "rec_tgt": 3, "rec_yd": 30, "rec_td": .2}, "player": {"position": "WR"}}, {"player_id": "4", "team": "LAR", "stats": {"pts_ppr": 10.0, "rush_att": 15, "rush_td": .6}, "player": {"position": "FB"}},
        {"player_id": "5", "team": "SEA", "stats": {"pts_ppr": 0}, "player": {"position": "WR"}}, {"player_id": "6", "team": "SEA", "stats": {"pts_ppr": 8.0}, "player": {"position": "K"}}, {"player_id": "7", "team": None, "stats": {"pts_ppr": 8.0}, "player": {"position": "WR"}}]


class Sums(unittest.TestCase):
    def go(self, qbs=None):
        f = TC.feed_rows(FEED, 2026, 5); r = pd.DataFrame({"season": 2026, "week": 5, "sid": ["2", "9"], "opp": "SEA", "sl": [12.0, np.nan], "rec_tgt": [9.0, np.nan], "rush_att": [0.0, np.nan], "implied_team_total": 24.0, "target_share_l4": [.5, .1], "carry_share_l4": 0.0}, index=[7, 8])
        return f, TC.sums(r, f, qbs)

    def test_feed(self):
        f, _ = self.go(); self.assertEqual(sorted(f.sid), ["1", "2", "3", "4"]); self.assertEqual(set(f.team), {"LA"}); self.assertAlmostEqual(float(f.set_index("sid").sl["1"]), 17.0)      # no projection, a kicker, no team: out; QBs at -2 an interception

    def test_team_sums(self):
        _, U = self.go(); x = U.loc[7]; self.assertAlmostEqual(x.tm_td, 1.3); self.assertAlmostEqual(x.c_tdgap, 24 - 6.9 * 1.3); self.assertAlmostEqual(x.c_ygap, 140); self.assertAlmostEqual(x.c_ptdgap, 1.3); self.assertAlmostEqual(x.tm_sl, 45.0)
        self.assertAlmostEqual(x.c_tsh, .75); self.assertAlmostEqual(x.c_tshd, .25); self.assertEqual((x.prk, x.pgrp), (1.0, 6.0)); self.assertTrue(np.isnan(U.loc[8].tm_td)); self.assertEqual(list(U.index), [7, 8])

    def test_qb(self):
        Q = lambda *v: pd.DataFrame([(2026, w, "LA", s, p) for w, s, p in v], columns=["season", "week", "team", "sid", "sl"])
        _, U = self.go(); self.assertEqual((U.same[7], U.qb_d[7], U.qb_sl[7]), (1.0, 0.0, 17.0))                                    # no earlier week on file
        _, U = self.go(Q((3, "1", 20.0), (4, "1", 18.0))); self.assertEqual((U.same[7], U.qb_d[7]), (1.0, -2.0))
        _, U = self.go(Q((3, "1", 20.0), (4, "8", 10.0))); self.assertEqual((U.same[7], U.qb_d[7]), (0.0, 2.0))                      # a different QB last week

    def test_rest(self):
        g = pd.DataFrame({"game_type": "REG", "season": 2026, "week": 5, "home_team": ["LA"], "away_team": ["SEA"], "home_rest": [3], "away_rest": [21]}); r = pd.DataFrame({"season": 2026, "week": 5, "team": ["SEA", "LA", "NYJ"]}, index=[3, 4, 5]); H = TC.rest(r, g)
        self.assertEqual(H.loc[3].tolist(), [15, 4]); self.assertEqual(H.loc[4].tolist(), [4, 15]); self.assertTrue(H.loc[5].isna().all())


class Build(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.TemporaryDirectory(); self.asked = []; self.ro = pd.DataFrame({"season": 2026, "team": "LA", "gsis_id": ["g2", "g3", "g9"], "week": 5, "status": ["ACT", "ACT", "RES"], "game_type": "REG"})
        def fetch(s, w): self.asked.append(w); return [{"player_id": str(100 + i), "team": t, "stats": {"pts_ppr": 15.0 + w}, "player": {"position": "QB"}} for i, t in enumerate(["LAR", "SEA"] + [f"T{k}" for k in range(20)])] if w != 2 else []
        self.ns = builder("add_context", "qb_weeks", "write_json_atomic", "build_mix", OUT=os.path.join(self.d.name, "proj.json"), MIX_ON=True, TEAM_ON=True, CONSENSUS_ON=False, SL_STATUS={}, TEAM_FIX={"LAR": "LA"}, BLEND={"QB": .6, "RB": .25, "WR": .3, "TE": .45}, fetch_sleeper=fetch, read=lambda k, y, c: self.ro, consensus_ranks=None)
        self.test = pd.DataFrame({"player_id": ["g2", "g3"], "season": 2026, "week": 5, "team": "LA", "opp": "SEA", "position": "WR", "sleeper_id": ["2", None], "proj": [11.0, 5.0], "implied_team_total": 24.0, "target_share_l4": [.3, .1], "carry_share_l4": 0.0})
        self.stat = pd.DataFrame([(p, 2026, w, "LA", "WR", .2, 0.0, 8.0, 0, 0, 5) for p in ("g2", "g3", "g9") for w in (3, 4)], columns=["player_id", "season", "week", "team", "position", "target_share", "carry_share", "ppr", "attempts", "carries", "targets"])
        self.on = pd.DataFrame({"season": 2026, "week": [4], "team": ["LA"], "gsis_id": ["g2"]}); self.games = pd.DataFrame({"game_type": "REG", "season": 2026, "week": 5, "home_team": ["LA"], "away_team": ["SEA"], "home_rest": [7], "away_rest": [7]})
    def tearDown(self): self.d.cleanup()
    def go(self, out=(), feed=FEED): return quiet(self.ns["add_context"], self.test, self.stat, self.on, set(out), feed, self.games, 2026, 5)

    def test_whole(self):
        t, said = self.go(); self.assertTrue(set(TC.NEW) <= set(t.columns)); self.assertAlmostEqual(t.mt_now_t[0], .4 / 4); self.assertAlmostEqual(t.tm_sl[0], 45.0); self.assertTrue(np.isnan(t.tm_sl[1])); self.assertEqual(t.rest[0], 7); self.assertEqual(list(t.proj), [11.0, 5.0]); self.assertIn("1 players", said)   # g9 is on a reserve list
        self.assertAlmostEqual(self.go(out=["g3"])[0].mt_now_t[0], .8 / 4)                                  # the report's Out adds to it
        self.ns["SL_STATUS"]["g3"] = "IR"; self.assertAlmostEqual(self.go()[0].mt_now_t[0], .8 / 4)         # so does Sleeper's reserve tag, before the roster file has it
        self.ns["SL_STATUS"]["g3"] = "Out"; self.assertAlmostEqual(self.go()[0].mt_now_t[0], .4 / 4)        # an Out tag may be left over from last week: only the report's counts

    def test_soft(self):
        self.assertIsNone(self.go(feed=[])[0]); self.ns["read"] = lambda *a: None; t, said = self.go(); self.assertTrue(t[TC.MATES].isna().all().all()); self.assertFalse(np.isnan(t.tm_sl[0])); self.assertIn("no weekly rosters", said)
        self.games = None; t, said = self.go(); self.assertIsNone(t); self.assertIn("skipped", said)
        for k, v in (("CONSENSUS_ON", True), ("TEAM_ON", False), ("MIX_ON", False)): self.setUp(); self.ns[k] = v; self.assertIsNone(self.go()[0], k)

    def test_qb_weeks_read_once(self):
        q, _ = quiet(self.ns["qb_weeks"], 2026, 5); self.assertEqual(self.asked, [1, 2, 3, 4]); self.assertEqual(sorted(set(q.week)), [1, 3, 4])                     # Week 2 didn't answer
        self.asked.clear(); q, _ = quiet(self.ns["qb_weeks"], 2026, 6); self.assertEqual(self.asked, [2, 5]); self.assertEqual(sorted(set(q.week)), [1, 3, 4, 5]); self.assertIn("LA", set(q.team))
        self.asked.clear(); q, _ = quiet(self.ns["qb_weeks"], 2026, 4); self.assertEqual(sorted(set(q.week)), [1, 3])                                                # nothing from the week being projected or later
        self.assertEqual(os.listdir(os.path.join(self.d.name, "projlog")), ["qbs"])                                                                                    # the scorecard reads every .json in projlog itself

    def test_build_mix_picks_the_model(self):
        m = MX.load_model(MX.MODEL_TEAM); need = [c for c in m["features"] if c not in MX.OWN]; feed = [{"player_id": str(i), "team": "AAA", "stats": {"pts_ppr": 8.0 + i}, "player": {"position": "WR"}} for i in range(6)]; t = pd.DataFrame({c: np.arange(6, dtype=float) for c in need}).assign(sleeper_id=[str(i) for i in range(6)], position="WR", proj=10.0)
        (D, a), _ = quiet(self.ns["build_mix"], t, feed, None, None, 2026, 16, {"AAA"}, team=True); (E, b), _ = quiet(self.ns["build_mix"], t, feed, None, None, 2026, 16, {"AAA"}); self.assertIn("team context", a["form"]); self.assertNotIn("team context", b["form"]); self.assertGreater(np.abs(D.delta - E.delta).max(), 0)
        (D, a), said = quiet(self.ns["build_mix"], t.drop(columns=["mt_d_t"]), feed, None, None, 2026, 16, {"AAA"}, team=True); self.assertIsNone(D); self.assertIn("mt_d_t", said)

    def test_main_uses_it(self):
        self.assertEqual(SRC.count("ctx = add_context("), 1); self.assertEqual(SRC.count("team=ctx is not None"), 1)


class NextGame(unittest.TestCase):
    """data/next-game.json (build_proj.next_game): what the usage forecast reads of his next game; the page's side is tests/site/check_role.mjs."""
    def test_file(self):
        from datetime import datetime, timezone
        with tempfile.TemporaryDirectory() as d:
            f = os.path.join(d, "next-game.json"); go = builder("next_game", "write_json_atomic", OUT=os.path.join(d, "proj.json"), datetime=datetime, timezone=timezone)["next_game"]
            g = pd.DataFrame({"week": [5, 5, 6], "home_team": ["LA", "DEN", "KC"], "away_team": ["SEA", "NYJ", "BUF"]}); go(FEED, g, 2026, 5)
            with open(f) as fh: x = json.load(fh)
            self.assertEqual((x["season"], x["week"], x["teams"]), (2026, 5, ["DEN", "LA", "NYJ", "SEA"])); self.assertEqual(x["p"], {"2": 12.0, "3": 6.0, "4": 10.0, "7": 8.0})      # no QB, no kicker, nobody at 0
            self.assertIsNone(go([], g, 2026, 6))                                                                                                                             # no feed: the last file stays, and the page won't use it for another week
            with open(f) as fh: self.assertEqual(json.load(fh), x)

    def test_main_writes_it(self):
        self.assertEqual(SRC.count("next_game(sl_feed, g_cur, cur, wk)"), 1)
        with open(os.path.join(ROOT, ".github", "workflows", "build-data.yml")) as fh: y = fh.read()   # (redraft-trade-calc) this site's daily job copies and commits it
        self.assertIn("cp /tmp/projout/next-game.json data/next-game.json", y); self.assertIn("git add data/next-game.json data/projlog/qbs", y)


if __name__ == "__main__":
    unittest.main()
