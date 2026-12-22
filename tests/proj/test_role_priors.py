"""scripts/build_stats.py role_priors (Dec 22 2026): "rf" on each RB / WR / TE, what the Role Forecast needs besides this season's games:
[PPR points a game last season (null under 4 games), NFL season, draft pick (262 = undrafted)].

The real function on made-up nflverse files (build_stats.py runs on import, so the function is taken out of its source):
  - a game he was on the field for with no stat row counts, as 0 points; a special-teams-only row (no offensive snap, nothing in the box score)
    doesn't; a playoff game doesn't;
  - 3 games last season = null; 4 = a number;
  - a rookie is season 1 with his own pick; an undrafted player is pick 262; a player players.csv doesn't know keeps null for his season;
  - QBs get no "rf"; with last season's snap file missing nobody does, and nothing fails.
Failure injection: counting only games with a stat row (the old files' rule) gives the on-field-with-no-touch player a different number.
Usage: python3 tests/proj/test_role_priors.py
(redraft-trade-calc) Copied from dynasty-trade-calc (branch models-dec22, Dec 22 2026).
"""
import ast, os, tempfile, unittest
import pandas as pd

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SRC = open(os.path.join(ROOT, "scripts", "build_stats.py"), encoding="utf-8").read()
PLAYERS = pd.DataFrame([("A", "pA", 2024, 12), ("B", "pB", 2020, None), ("C", "pC", 2025, 88), ("R", "pR", 2026, 3), ("Q", "pQ", 2021, 1)],
                       columns=["gsis_id", "pfr_id", "rookie_season", "draft_pick"])


def run(stats, snaps, players, snap_file=True):
    """role_priors(2026, players) with the module's own helpers, on 2025 files written here."""
    names = {"role_priors", "col"}
    body = [n for n in ast.parse(SRC).body if (isinstance(n, ast.FunctionDef) and n.name in names)
            or (isinstance(n, ast.Assign) and getattr(n.targets[0], "id", "") in ("UDFA", "PRIOR_MIN"))]
    with tempfile.TemporaryDirectory() as d:
        with open(os.path.join(d, "stats_player_week_2025.csv"), "w") as f:
            f.write("player_id,week,season_type,fantasy_points_ppr,carries,targets,attempts\n" + "\n".join(",".join(map(str, r)) for r in stats) + "\n")
        if snap_file:
            with open(os.path.join(d, "snap_counts_2025.csv"), "w") as f:
                f.write("pfr_player_id,week,game_type,offense_snaps\n" + "\n".join(",".join(map(str, r)) for r in snaps) + "\n")
        ns = {"pd": pd, "os": os, "RAW": d, "REL": "", "get": lambda url, path, optional=False: os.path.exists(path),
              "pl": PLAYERS, "pfr2gsis": PLAYERS[["pfr_id", "gsis_id"]]}
        exec(compile(ast.Module(body, []), "build_stats", "exec"), ns)
        n = ns["role_priors"](2026, players)
    return n


STATS = [("A", w, "REG", 10, 5, 1, 0) for w in (1, 2, 3)] + [("A", 4, "REG", 0, 0, 0, 0), ("A", 19, "POST", 40, 20, 5, 0)] \
    + [("B", w, "REG", 8, 0, 4, 0) for w in (1, 2, 3)] + [("Q", w, "REG", 20, 2, 0, 30) for w in range(1, 10)]
# A: weeks 1-3 on offense, week 4 special teams only (0 offensive snaps), week 5 on offense with no stat row at all
SNAPS = [("pA", w, "REG", 40) for w in (1, 2, 3)] + [("pA", 4, "REG", 0), ("pA", 5, "REG", 22), ("pA", 19, "POST", 50)] + [("pB", w, "REG", 30) for w in (1, 2, 3)]
fresh = lambda: {"A": {"pos": "RB"}, "B": {"pos": "WR"}, "C": {"pos": "TE"}, "R": {"pos": "WR"}, "Q": {"pos": "QB"}, "X": {"pos": "WR"}}


class RolePriors(unittest.TestCase):
    def test_values(self):
        P = fresh()
        self.assertEqual(run(STATS, SNAPS, P), 5)
        self.assertEqual(P["A"]["rf"], [7.5, 3, 12])         # 30 points over weeks 1, 2, 3 and 5; not week 4, not the playoffs
        self.assertEqual(P["B"]["rf"], [None, 7, 262])       # 3 games; undrafted
        self.assertEqual(P["C"]["rf"], [None, 2, 88])        # didn't play
        self.assertEqual(P["R"]["rf"], [None, 1, 3])         # rookie
        self.assertEqual(P["X"]["rf"], [None, None, 262])    # not in players.csv
        self.assertNotIn("rf", P["Q"])

    def test_old_rule_would_differ(self):
        P = fresh()
        run(STATS, [s for s in SNAPS if s[1] != 5], P)       # week 5 gone: only stat rows left
        self.assertNotEqual(P["A"]["rf"][0], 7.5)

    def test_missing_snap_file(self):
        P = fresh()
        self.assertEqual(run(STATS, SNAPS, P, snap_file=False), 0)
        self.assertFalse(any("rf" in p for p in P.values()))


if __name__ == "__main__":
    unittest.main(verbosity=1)
