"""Offline tests for scripts/proj/fetch_fp_ecr.py. Run: python3 -m unittest discover -s tests/proj -p "test_fetch_fp_ecr.py" -v"""
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts" / "proj"))
import fetch_fp_ecr as fe  # noqa: E402

HDR = "page,pos,scrape_date,fantasypros_id,player_name,team,rank,ecr,sd,best,worst,player_opponent,player_game_kickoff_ts,r2p_pts\n"
def csv_text(rows):
    return HDR + "".join(",".join(str(x) for x in r) + "\n" for r in rows)

SAT = datetime(2026, 12, 19, 21, 0, tzinfo=timezone.utc).timestamp()    # Sat 4 pm ET
SUN = datetime(2026, 12, 20, 18, 0, tzinfo=timezone.utc).timestamp()    # Sun 1 pm ET
TEXT = csv_text([
    ["k", "K", "2026-12-19", {"k":1,"dst":2,"wr":3}['k'], "Kicker A", "PHI", 1, 2.1, 1.2, 1, 6, "vs. SEA", SAT, 9.5],
    ["k", "K", "2026-12-19", {"k":1,"dst":2,"wr":3}['k'], "Kicker B", "JAC", 2, 3.0, 2.0, 1, 9, "at HOU", SUN, 9.0],
    ["dst", "DST", "2026-12-19", {"k":1,"dst":2,"wr":3}['dst'], "Defense C", "WSH", 4, 5.5, 3.0, 1, 12, "vs. ATL", SUN, 7.0],
    ["wr", "WR", "2026-12-19", {"k":1,"dst":2,"wr":3}['wr'], "Receiver D", "BUF", 1, 1.0, 0.5, 1, 2, "vs. CHI", SAT, 20.0],
])


class EcrTests(unittest.TestCase):
    def test_parse_keeps_all_six_positions_and_maps_teams(self):
        rows = fe.parse(TEXT)
        self.assertEqual(sorted((r["pos"], r["team"]) for r in rows), [("DST", "WAS"), ("K", "JAX"), ("K", "PHI"), ("WR", "BUF")])
        phi = next(r for r in rows if r["team"] == "PHI"); self.assertEqual((phi["rank"], phi["proj_pts"]), (1, 9.5))
        wr = next(r for r in rows if r["pos"] == "WR"); self.assertEqual(fe.key_of(wr), "WR|3")

    def test_two_kickers_on_a_team_keep_the_best_ranked(self):
        rows = fe.parse(TEXT + "k,K,2026-12-19,9,Backup E,PHI,30,29.0,1.0,25,32,vs. SEA," + str(SAT) + ",5.0\n")
        phi = [r for r in rows if r["team"] == "PHI"]
        self.assertEqual([r["name"] for r in phi], ["Kicker A"])

    def test_after_kickoff_the_pre_lock_row_is_kept(self):
        sat = fe.merge(None, fe.parse(TEXT), 2026, 15, datetime(2026, 12, 19, 20, 0, tzinfo=timezone.utc))
        later = fe.parse(TEXT.replace("Kicker A,PHI,1,2.1", "Kicker A,PHI,7,8.0"))
        sun = fe.merge(sat, later, 2026, 15, datetime(2026, 12, 20, 16, 0, tzinfo=timezone.utc))
        self.assertEqual(sun["rows"]["K|PHI"][fe.COLS.index("rank")], 1)            # PHI played Saturday: Saturday's rank stays
        self.assertEqual(sun["runs"][-1]["kept"], 2)              # PHI K and BUF WR both played Saturday
        self.assertEqual(len(sun["runs"]), 2)

    def test_before_kickoff_the_row_is_replaced(self):
        a = fe.merge(None, fe.parse(TEXT), 2026, 15, datetime(2026, 12, 19, 12, 0, tzinfo=timezone.utc))
        b = fe.merge(a, fe.parse(TEXT.replace("Kicker B,JAC,2,3.0", "Kicker B,JAC,5,6.0")), 2026, 15,
                     datetime(2026, 12, 20, 16, 0, tzinfo=timezone.utc))
        self.assertEqual(b["rows"]["K|JAX"][fe.COLS.index("rank")], 5)

    def test_week_from_the_schedule(self):
        games = ("game_type,season,week,gameday,home_team,away_team\nREG,2026,15,2026-12-19,PHI,SEA\n"
                 "REG,2026,15,2026-12-20,HOU,JAX\nREG,2026,15,2026-12-20,WAS,ATL\nREG,2026,16,2026-12-27,PHI,DAL\n")
        self.assertEqual(fe.week_from_games(fe.parse(TEXT), games), (2026, 15))
        self.assertIsNone(fe.week_from_games(fe.parse(TEXT), "game_type,season,week,gameday,home_team,away_team\n"))

    def test_new_week_starts_a_new_file(self):
        a = fe.merge(None, fe.parse(TEXT), 2026, 15, datetime(2026, 12, 19, 12, 0, tzinfo=timezone.utc))
        b = fe.merge(a, fe.parse(TEXT), 2026, 16, datetime(2026, 12, 23, 12, 0, tzinfo=timezone.utc))
        self.assertEqual(b["week"], 16); self.assertEqual(len(b["runs"]), 1)


if __name__ == "__main__":
    unittest.main()
