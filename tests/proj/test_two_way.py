"""scripts/build_stats.py, players nflverse lists at a defensive position (Dec 23 2026, audit: Travis Hunter showed 0 catches for 0 yards, nflverse has 12 for 123).

The whole builder on made-up nflverse files, one season being played (nothing is downloaded: every file it asks for is here):
  - T, a CB the snap counts list at WR: his stats count, at WR, and a game he played with no stat row is still added with zeros;
  - F, a fullback the snap counts list at FB: still left out, touches or not (counting him would move every RB list);
  - H, a fullback the snap counts list at TE most weeks and FB in one: at TE, with the stats of every week;
  - D, a CB the snap counts list at CB: left out, even with a carry on a trick play;
  - S, a CB listed at WR in the snap counts who never had an offensive snap: left out;
  - W, an ordinary WR: the same row whether T is there or not;
  - no snap file: the same players as before, and nothing fails.
Fails on the builder before the fix: T has 0 catches, H has 0 yards.
Usage: python3 tests/proj/test_two_way.py          (BUILD_STATS=path runs another copy of the builder)
"""
import gzip, json, os, subprocess, sys, tempfile, unittest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SCRIPT = os.environ.get("BUILD_STATS") or os.path.join(ROOT, "scripts", "build_stats.py")
MEN = {"T": "CB", "F": "FB", "H": "FB", "D": "CB", "S": "CB", "W": "WR", "Q": "QB"}
STAT = "player_id,player_display_name,position,team,opponent_team,week,season_type,carries,rushing_yards,targets,receptions,receiving_yards,receiving_tds,attempts,fantasy_points_ppr"
#        who, week, carries, rush yards, targets, catches, yards, TDs, passes
ROWS = [("T", 1, 0, 0, 4, 4, 59, 1, 0), ("T", 2, 1, 9, 2, 2, 29, 0, 0), ("F", 1, 3, 11, 1, 1, 6, 0, 0), ("H", 1, 0, 0, 2, 2, 14, 0, 0), ("H", 2, 2, 5, 1, 1, 8, 0, 0),
        ("H", 3, 0, 0, 1, 1, 9, 0, 0), ("D", 1, 1, 7, 0, 0, 0, 0, 0), ("W", 1, 0, 0, 9, 6, 88, 1, 0), ("W", 2, 0, 0, 7, 5, 51, 0, 0), ("Q", 1, 2, 6, 0, 0, 0, 0, 33)]
#        who, week, position in the snap counts, offensive snaps
SNAPS = [("T", 1, "WR", 9), ("T", 2, "WR", 6), ("T", 3, "WR", 5), ("F", 1, "FB", 20), ("F", 2, "FB", 18), ("H", 1, "TE", 22), ("H", 2, "FB", 19), ("H", 3, "TE", 24),
         ("D", 1, "CB", 1), ("S", 1, "WR", 0), ("W", 1, "WR", 60), ("W", 2, "WR", 55), ("Q", 1, "QB", 64)]


def build(men=MEN, snaps=True):
    with tempfile.TemporaryDirectory() as d:
        raw, out = os.path.join(d, "raw"), os.path.join(d, "out"); os.makedirs(raw)
        def put(name, head, rows, gz=False):
            t = head + "\n" + "".join(",".join(map(str, r)) + "\n" for r in rows)
            with (gzip.open if gz else open)(os.path.join(raw, name), "wt") as f: f.write(t)
        put("games.csv", "season,game_type,week,home_team,away_team,home_score,away_score", [(2026, "REG", w, "JAX", "TEN", 20, 17) for w in (1, 2, 3)] + [(2026, "REG", 4, "JAX", "TEN", "", "")])
        put("players.csv", "gsis_id,pfr_id,position,display_name,rookie_season,draft_pick", [(k, "p" + k, p, "Player " + k, 2025, 2) for k, p in men.items()])
        put("db_playerids.csv", "gsis_id,sleeper_id", [(k, 100 + i) for i, k in enumerate(men)])
        stat = [(i, "Player " + i, men[i], "JAX", "TEN", w, "REG", c, ry, t, r, y, td, a, r + (y + ry) / 10 + 6 * td) for i, w, c, ry, t, r, y, td, a in ROWS if i in men]
        put("stats_player_week_2026.csv", STAT, stat); put("stats_player_week_2025.csv", STAT, [])
        sh = "pfr_player_id,player,position,team,opponent,week,game_type,offense_snaps,offense_pct"
        put("snap_counts_2026.csv", sh, [("p" + i, "Player " + i, p, "JAX", "TEN", w, "REG", n, n / 65) for i, w, p, n in SNAPS if i in men] if snaps else [])
        put("snap_counts_2025.csv", sh, [])
        put("play_by_play_2026.csv.gz", "game_id,play_id,week,season_type,yards_gained,pass_touchdown,rush_touchdown,passer_player_id,receiver_player_id,rusher_player_id,qb_dropback", [], gz=True)
        put("ep_weekly_2026.csv", "player_id,week,posteam,position,total_fantasy_points_exp", [("T", 1, "JAX", "CB", 7.4)]); put("stats_team_week_2026.csv", "season_type,week,team,passing_yards,sack_yards_lost,rushing_yards", [])
        r = subprocess.run([sys.executable, SCRIPT, raw, out], capture_output=True, text=True, env={**os.environ, "https_proxy": "http://127.0.0.1:9", "HTTPS_PROXY": "http://127.0.0.1:9"})
        if r.returncode: raise AssertionError(r.stdout[-1500:] + r.stderr[-1500:])
        with open(os.path.join(out, "2026.json"), encoding="utf-8") as f: j = json.load(f)
        c = {k: i for i, k in enumerate(j["cols"])}
        return {i: {"pos": p["pos"], "w": [x[c["w"]] for x in p["rows"]], **{k: [x[c[k]] for x in p["rows"]] for k in ("rec", "cy", "ctd", "car", "ry", "tgt", "snp", "xfp")}} for i, p in j["players"].items()}, r.stdout


class TwoWay(unittest.TestCase):
    @classmethod
    def setUpClass(cls): cls.p, cls.log = build()

    def test_two_way_player(self):
        t = self.p["T"]
        self.assertEqual((t["pos"], t["w"], t["rec"], t["cy"], t["ctd"], t["car"], t["ry"]), ("WR", [1, 2, 3], [4, 2, 0], [59, 29, 0], [1, 0, 0], [0, 1, 0], [0, 9, 0]))
        self.assertEqual((t["snp"], t["xfp"][0]), ([9, 6, 5], 7.4))   # his snaps and expected points are still his
        self.assertIn("WR Player T", self.log)

    def test_fullbacks(self):
        self.assertNotIn("F", self.p)
        self.assertEqual((self.p["H"]["pos"], self.p["H"]["w"], self.p["H"]["cy"], self.p["H"]["ry"]), ("TE", [1, 2, 3], [14, 8, 9], [0, 5, 0]))

    def test_defenders_stay_out(self):
        self.assertNotIn("D", self.p); self.assertNotIn("S", self.p)

    def test_nobody_else_moves(self):
        q, _ = build({k: v for k, v in MEN.items() if k in "WQ"})
        self.assertEqual({k: self.p[k] for k in "WQ"}, q)

    def test_no_snap_counts(self):
        q, _ = build(snaps=False)
        self.assertEqual(sorted(q), ["Q", "W"])


if __name__ == "__main__":
    unittest.main(verbosity=1)
