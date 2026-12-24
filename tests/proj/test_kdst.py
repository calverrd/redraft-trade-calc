"""K and D/ST (Dec 22 2026): the scoring rows (scripts/build_stats.py build_def / build_k) and the kicker projection (scripts/proj/kdst_log.py ours()).

Scoring, on made-up plays through the real functions (build_stats.py runs on import, so they are taken out of its source). Each rule was read off Sleeper's own box scores
(scripts/backtests/kdst_v2/audit_scores.py):
  - points allowed leaves out an interception / fumble-return TD and a safety the team's own offense gave up, and a TD off a kick its returner muffed; a kick return TD, a blocked punt
    taken back and the PAT after any TD still count;
  - the muffed-kick TD is a defensive TD, not a special-teams one; a returner caught in his own end zone is a safety for the punting team;
  - the second fumble on a play counts for whoever takes it back;
  - a blocked field goal or PAT is a miss;
  - a failed fourth down is a stop, unless it ends in a return TD or a safety.
Projection: the formula by hand on a small season (favorite, underdog, fixed dome, retractable roof before and after the game, cold outdoor weeks, an estimated line), the weights the
same in stats.html.
Failure injection: each old rule put back gives a different number.
Usage: python3 tests/proj/test_kdst.py
(redraft-trade-calc) Copied from dynasty-trade-calc (branch models-dec22, Dec 22 2026).
"""
import ast, contextlib, gzip, importlib.util, io, json, math, os, re, sys, tempfile, unittest, warnings
import pandas as pd

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SRC = open(os.path.join(ROOT, "scripts", "build_stats.py"), encoding="utf-8").read()
PAGE = open(os.path.join(ROOT, "stats.html"), encoding="utf-8").read()
COLS = ["game_id", "week", "season_type", "home_team", "away_team", "posteam", "defteam", "play_type", "sack", "interception", "fumble_lost", "touchdown", "td_team", "fumbled_1_team",
        "fumble_recovery_1_team", "fumbled_2_team", "fumble_recovery_2_team", "forced_fumble_player_1_team", "forced_fumble_player_2_team", "safety", "punt_blocked", "field_goal_result",
        "extra_point_result", "defensive_two_point_conv", "yards_gained", "two_point_attempt", "total_home_score", "total_away_score", "posteam_score", "posteam_score_post", "fourth_down_failed"]


def builder(src=SRC):
    keep = {"build_def", "build_k", "col", "num"}; body = [n for n in ast.parse(src).body if (isinstance(n, ast.FunctionDef) and n.name in keep)
            or (isinstance(n, ast.Assign) and getattr(n.targets[0], "id", "") in ("DEF_COLS", "K_COLS", "ST_PLAYS", "TEAM"))]
    ns = {"pd": pd, "math": math, "os": os}; exec(compile(ast.Module(body, []), "build_stats", "exec"), ns); return ns


def defense(plays, home=0, away=0, src=SRC):
    """{team: row} for one game, HOM hosting AWY, from plays given as dicts; the final score is home / away"""
    base = dict.fromkeys(COLS, ""); base.update(game_id="g", week=5, season_type="REG", home_team="HOM", away_team="AWY", total_home_score=home, total_away_score=away)
    df = pd.DataFrame([{**base, "posteam": "HOM", "defteam": "AWY", "play_type": "run", **p} for p in plays], columns=COLS)
    with tempfile.TemporaryDirectory() as d:
        f = os.path.join(d, "p.csv.gz"); df.to_csv(f, index=False, compression="gzip")
        with contextlib.redirect_stdout(io.StringIO()): r = builder(src)["build_def"](f)
    return {x[1]: dict(zip(r["cols"], x)) for x in r["rows"]}


class Scoring(unittest.TestCase):
    def test_points_allowed(self):
        # HOM's offense gives up a pick-six (+ PAT) and a safety; AWY also returns a kickoff for a TD: 7 + 2 + 6 = 15 on the board, 1 + 6 = 7 charged
        d = defense([dict(play_type="pass", interception=1, touchdown=1, td_team="AWY"), dict(safety=1, posteam_score=0, posteam_score_post=0),
                     dict(posteam="AWY", defteam="HOM", play_type="kickoff", touchdown=1, td_team="AWY")], away=15)
        self.assertEqual((d["HOM"]["pa"], d["AWY"]["int"], d["AWY"]["dtd"], d["AWY"]["sfty"], d["AWY"]["sttd"]), (7, 1, 1, 1, 1)); self.assertEqual(d["AWY"]["pa"], 0)
        old = defense([dict(safety=1, posteam_score=0, posteam_score_post=0)], away=2, src=SRC.replace('- 2 * a["gave2"]', "")); self.assertEqual(old["HOM"]["pa"], 2)

    def test_muffed_punt_touchdown(self):
        # AWY punts, HOM's returner muffs it, AWY falls on it in the end zone
        p = [dict(posteam="AWY", defteam="HOM", play_type="punt", touchdown=1, td_team="AWY", fumble_lost=1, fumbled_1_team="HOM", fumble_recovery_1_team="AWY")]; d = defense(p, away=7)
        self.assertEqual((d["AWY"]["dtd"], d["AWY"]["sttd"], d["AWY"]["stfr"], d["HOM"]["pa"]), (1, 0, 1, 1))
        # a blocked punt taken back is a special-teams TD and is charged
        d = defense([dict(play_type="punt", punt_blocked=1, touchdown=1, td_team="AWY")], away=6); self.assertEqual((d["AWY"]["sttd"], d["AWY"]["blk"], d["AWY"]["dtd"], d["HOM"]["pa"]), (1, 1, 0, 6))
        # so is one its punter picked up and lost again (2012 Week 6)
        d = defense([dict(play_type="punt", punt_blocked=1, touchdown=1, td_team="AWY", fumble_lost=1, fumbled_1_team="HOM", fumble_recovery_1_team="AWY")], away=6); self.assertEqual((d["AWY"]["sttd"], d["AWY"]["dtd"], d["HOM"]["pa"]), (1, 0, 6))
        # a fumbled kickoff: the receiving team is on offense in the play-by-play
        d = defense([dict(play_type="kickoff", touchdown=1, td_team="AWY", fumble_lost=1, fumbled_1_team="HOM", fumble_recovery_1_team="AWY")], away=6); self.assertEqual((d["AWY"]["dtd"], d["AWY"]["sttd"], d["HOM"]["pa"]), (1, 0, 0))

    def test_safety_goes_to_the_team_that_scored(self):
        # HOM punts and its coverage tackles the returner in his end zone: 2 for HOM, off AWY's points allowed
        d = defense([dict(play_type="punt", safety=1, posteam_score=0, posteam_score_post=2)], home=2); self.assertEqual((d["HOM"]["sfty"], d["AWY"]["sfty"], d["AWY"]["pa"]), (1, 0, 0))
        # a punt blocked out of its own end zone: 2 for the defense
        d = defense([dict(play_type="punt", safety=1, punt_blocked=1, posteam_score=0, posteam_score_post=0)], away=2); self.assertEqual((d["AWY"]["sfty"], d["HOM"]["sfty"], d["HOM"]["pa"]), (1, 0, 0))

    def test_second_fumble(self):
        two = lambda r1, f2, r2: defense([dict(fumble_lost=1, fumbled_1_team="HOM", fumble_recovery_1_team=r1, fumbled_2_team=f2, fumble_recovery_2_team=r2)])
        d = two("HOM", "HOM", "AWY"); self.assertEqual((d["AWY"]["fr"], d["HOM"]["fr"]), (1, 0))     # HOM picks up its own, loses it again
        d = two("AWY", "AWY", "HOM"); self.assertEqual((d["AWY"]["fr"], d["HOM"]["fr"]), (1, 1))     # AWY takes it and fumbles it back
        d = two("AWY", "AWY", "AWY"); self.assertEqual((d["AWY"]["fr"], d["HOM"]["fr"]), (1, 0))     # AWY takes it, fumbles, keeps it

    def test_fourth_down_stops(self):
        stop = lambda **k: dict(fourth_down_failed=1, **k); s4 = lambda *p, **k: {t: r["stop4"] for t, r in defense(list(p), **k).items()}
        # an incompletion, a sack, a run short and an interception on fourth down, one of them against AWY; a fourth down converted
        plays = [stop(play_type="pass"), stop(play_type="pass", sack=1), stop(play_type="run"), stop(play_type="pass", interception=1), stop(posteam="AWY", defteam="HOM"), dict(fourth_down_failed=0)]
        self.assertEqual(s4(*plays), {"AWY": 4, "HOM": 1})
        # Sleeper doesn't count one that ends in a return TD or a safety (a punter running out of his own end zone)
        ends = [stop(play_type="pass", interception=1, touchdown=1, td_team="AWY"), stop(fumble_lost=1, touchdown=1, td_team="AWY", fumbled_1_team="HOM", fumble_recovery_1_team="AWY"), stop(safety=1, posteam_score=0, posteam_score_post=0)]
        self.assertEqual(s4(*ends, away=14), {"AWY": 0, "HOM": 0})
        for old in (' and col(r, "touchdown") != 1', ' and col(r, "safety") != 1'): self.assertGreater(s4(*ends, away=14, src=SRC.replace(f'"fourth_down_failed") == 1 and col(r, "touchdown") != 1 and col(r, "safety") != 1', f'"fourth_down_failed") == 1 and col(r, "touchdown") != 1 and col(r, "safety") != 1'.replace(old, "")))["AWY"], 0)

    def test_blocked_kicks_are_misses(self):
        w = pd.DataFrame([dict(position="K", week=3, team="AWY", opponent_team="HOM", fg_made_20_29=1, fg_missed=1, fg_blocked=1, pat_made=2, pat_missed=0, pat_blocked=1), dict(position="QB", week=3, team="AWY", opponent_team="HOM", fg_missed=9)])
        b = builder(); r = dict(zip(b["K_COLS"], b["build_k"](w)[0])); self.assertEqual((r["f20"], r["fmiss"], r["xpm"], r["xpmiss"]), (1, 2, 2, 1))
        self.assertEqual(kl().k_points(r), 3 - 2 + 2 - 1)


def kl(data="/none"):
    argv = sys.argv; sys.argv = ["kdst_log.py", "/none", data]
    try:
        s = importlib.util.spec_from_file_location("kdst_log_t", os.path.join(ROOT, "scripts", "proj", "kdst_log.py")); m = importlib.util.module_from_spec(s); s.loader.exec_module(m); return m
    finally: sys.argv = argv


def season(week, games, k_pts):
    """a DATA folder: kicker rows (points as extra points) for weeks before `week`, lines [w, home, away, spread, total, roof]"""
    d = tempfile.mkdtemp(); os.makedirs(os.path.join(d, "stats")); kc = ["w", "tm", "opp", "f0", "f20", "f30", "f40", "f50", "f60", "fmiss", "xpm", "xpmiss", "fgyd"]
    dc = ["w", "tm", "opp", "pa", "ya", "sack", "int", "fr", "ff", "dtd", "sfty", "blk", "d2pt", "sttd", "stfr", "stff"]
    K = [[w, t, "X", 0, 0, 0, 0, 0, 0, 0, p, 0, 0] for t, v in k_pts.items() for w, p in enumerate(v, 1)]; D = [[w, t, "X", 22, 300, 2] + [0] * 10 for t, v in k_pts.items() for w, _ in enumerate(v, 1)]
    for name, x in (("stats/2026.json", {"k_cols": kc, "k": K, "def": {"cols": dc, "rows": D}}), ("lines.json", {"season": 2026, "g": [list(g) + [None, None] for g in games]})):
        with open(os.path.join(d, name), "w") as f: json.dump(x, f)
    with warnings.catch_warnings(): warnings.simplefilter("ignore", ResourceWarning); return kl(d).ours(2026, week)


W = json.loads(re.sub(r"(\w+):", r'"\1":', re.search(r"const K2_W = (\{.*?\}), K2_COLD_WK", PAGE).group(1)))


class Projection(unittest.TestCase):
    PTS = {"AAA": [10, 10], "BBB": [6, 6], "CCC": [8, 8], "DDD": [8, 8]}      # league average 8; pace pulled with 8 games: AAA +0.4, BBB -0.4

    def expect(self, own, imp, opp, lgi, dome=0, cold=0): return round(8 + W["own"] * own + W["imp"] * (imp - lgi) + W["sp"] * (imp - opp) + W["dome"] * dome + W["cold"] * cold + W["c0"], 2)

    def test_by_hand(self):
        o = season(3, [(3, "AAA", "BBB", 7, 45, "outdoors"), (3, "CCC", "DDD", 0, 41, "dome")], self.PTS); lgi = 21.5   # implied 26 / 19 / 20.5 / 20.5
        self.assertEqual(o["AAA"][0], self.expect(.4, 26, 19, lgi)); self.assertEqual(o["BBB"][0], self.expect(-.4, 19, 26, lgi)); self.assertEqual(o["CCC"][0], self.expect(0, 20.5, 20.5, lgi, dome=1))
        self.assertGreater(o["AAA"][0] - o["BBB"][0], 14 * W["sp"])                                                   # the favorite's kicker is ahead by the spread as well as the points

    def test_roof_and_cold(self):
        g = lambda w, r: season(w, [(w, "AAA", "BBB", 0, 43, r), (w, "CCC", "DDD", 0, 43, "outdoors")], self.PTS)["AAA"][0]
        self.assertEqual(g(3, "closed"), g(3, None)); self.assertEqual(g(3, "closed"), g(3, "outdoors")); self.assertAlmostEqual(g(3, "dome") - g(3, "closed"), W["dome"], delta=.011)   # a retractable roof earns nothing, posted or not
        self.assertEqual(g(12, "outdoors"), g(12, "closed")); self.assertAlmostEqual(g(13, "outdoors") - g(13, "closed"), W["cold"], delta=.011); self.assertAlmostEqual(g(13, "dome") - g(13, None), W["dome"], delta=.011)

    def test_estimated_line_keeps_the_spread(self):
        o = season(4, [(3, "AAA", "BBB", 7, 45, "outdoors"), (3, "CCC", "DDD", 0, 45, "outdoors"), (4, "AAA", "CCC", None, None, "outdoors"), (4, "BBB", "DDD", None, None, "outdoors")], self.PTS)
        lgi, off, de = 22.5, {"AAA": 3.5, "BBB": -3.5, "CCC": 0, "DDD": 0}, {"AAA": -3.5, "BBB": 3.5, "CCC": 0, "DDD": 0}; hi, ai = lgi + off["AAA"] + de["CCC"] + .8, lgi + off["CCC"] + de["AAA"] - .8
        self.assertEqual(o["AAA"], [self.expect(.4, hi, ai, lgi), o["AAA"][1], "est"])

    def test_page_and_script_share_the_weights(self):
        m = kl(); self.assertEqual(m.K2_W, W); self.assertEqual(m.K2_COLD_WK, int(re.search(r"K2_COLD_WK = (\d+)", PAGE).group(1)))


if __name__ == "__main__":
    unittest.main()
