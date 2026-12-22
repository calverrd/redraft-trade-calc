"""Two bug fixes (Dec 22 2026): kicker and D/ST scoring, and retractable roofs.

Scoring, on made-up plays through the real functions (build_stats.py runs on import, so they are taken out of its source). Each rule was read off Sleeper's own box scores,
every team-game of 2021-2026:
  - points allowed leaves out an interception / fumble-return TD and a safety the team's own offense gave up, and a TD off a kick its returner muffed; a kick return TD, a blocked punt
    taken back and the PAT after any TD still count;
  - the muffed-kick TD is a defensive TD, not a special-teams one; a returner caught in his own end zone is a safety for the punting team;
  - the second fumble on a play counts for whoever takes it back;
  - a blocked field goal or PAT is a miss.
Roofs (build_proj.fill_roofs): a blank roof counts as closed at a retractable stadium only, and only before the game.
Usage: python3 tests/proj/test_dec22_fixes.py
(redraft-trade-calc) Copied from dynasty-trade-calc (branch models-dec22, Dec 22 2026).
"""
import ast, contextlib, gzip, importlib.util, io, json, math, os, subprocess, sys, tempfile, unittest
import pandas as pd

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SRC = open(os.path.join(ROOT, "scripts", "build_stats.py"), encoding="utf-8").read()
PROJ = open(os.path.join(ROOT, "scripts", "proj", "build_proj.py"), encoding="utf-8").read()
COLS = ["game_id", "week", "season_type", "home_team", "away_team", "posteam", "defteam", "play_type", "sack", "interception", "fumble_lost", "touchdown", "td_team", "fumbled_1_team",
        "fumble_recovery_1_team", "fumbled_2_team", "fumble_recovery_2_team", "forced_fumble_player_1_team", "forced_fumble_player_2_team", "safety", "punt_blocked", "field_goal_result",
        "extra_point_result", "defensive_two_point_conv", "yards_gained", "two_point_attempt", "total_home_score", "total_away_score", "posteam_score", "posteam_score_post"]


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

    def test_blocked_kicks_are_misses(self):
        w = pd.DataFrame([dict(position="K", week=3, team="AWY", opponent_team="HOM", fg_made_20_29=1, fg_missed=1, fg_blocked=1, pat_made=2, pat_missed=0, pat_blocked=1), dict(position="QB", week=3, team="AWY", opponent_team="HOM", fg_missed=9)])
        b = builder(); r = dict(zip(b["K_COLS"], b["build_k"](w)[0])); self.assertEqual((r["f20"], r["fmiss"], r["xpm"], r["xpmiss"]), (1, 2, 2, 1))
        self.assertEqual(k_points(r), 3 - 2 + 2 - 1)


def k_points(r):
    argv = sys.argv; sys.argv = ["kdst_log.py", "/none", "/none"]
    try:
        s = importlib.util.spec_from_file_location("kdst_log_t", os.path.join(ROOT, "scripts", "proj", "kdst_log.py")); m = importlib.util.module_from_spec(s); s.loader.exec_module(m); return m.k_points(r)
    finally: sys.argv = argv


def lift(name):
    """one function out of build_proj.py, without running the script"""
    ns = {"pd": pd}; exec(compile(ast.Module([next(n for n in ast.parse(PROJ).body if isinstance(n, ast.FunctionDef) and n.name == name)], []), name, "exec"), ns); return ns[name]


class Roofs(unittest.TestCase):
    def test_fill(self):
        g = []
        for s in (2024, 2025):
            for wk in range(1, 9):
                g += [dict(season=s, week=wk, home_team="RET", roof="closed" if wk % 4 else "open", home_score=20.0),
                      dict(season=s, week=wk, home_team="OUT", roof="outdoors", home_score=20.0),
                      dict(season=s, week=wk, home_team="DOM", roof="dome", home_score=20.0)]
        g += [dict(season=2025, week=9, home_team="OUT", roof="closed", home_score=20.0)]   # one odd neutral-site game doesn't make it retractable
        g += [dict(season=2026, week=16, home_team=t, roof=None, home_score=None) for t in ("RET", "OUT", "DOM")]
        g += [dict(season=2026, week=15, home_team="RET", roof=None, home_score=24.0)]      # already played: left as the source has it
        G = pd.DataFrame(g)
        self.assertEqual(lift("fill_roofs")(G, 2026), ["16|RET"])
        now = G[(G.season == 2026) & (G.week == 16)].set_index("home_team").roof
        self.assertEqual(now["RET"], "closed")
        self.assertTrue(pd.isna(now["OUT"]) and pd.isna(now["DOM"]))
        self.assertTrue(G[(G.season == 2026) & (G.week == 15)].roof.isna().all())

    def test_main_uses_it_after_the_lines_are_filled(self):
        main = PROJ[PROJ.index("def main():"):]; at = [main.rindex(x) for x in ("kept = fill_games(", "roofs = fill_roofs(games, cur)", "g_cur = games[games.season == cur]")]; self.assertEqual(at, sorted(at))   # g_cur, the coming games, is read again after both


if __name__ == "__main__":
    unittest.main()
