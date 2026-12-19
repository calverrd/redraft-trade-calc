"""Offline tests for scripts/proj/props_implied.py. Run: python3 -m unittest discover -s tests/proj -p "test_props_implied.py" -v"""
import math
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts" / "proj"))
import props_implied as PI  # noqa: E402


def row(player, market, point, over=None, under=None, yes=None, no=None, book="bk"):
    return {"player": player, "book": book, "market": market, "point": point, "over": over, "under": under, "yes": yes, "no": no}


class DevigTests(unittest.TestCase):
    def test_american(self):
        self.assertAlmostEqual(PI.american_to_prob(-110), 110 / 210)
        self.assertAlmostEqual(PI.american_to_prob(150), 0.4)
        self.assertIsNone(PI.american_to_prob(None)); self.assertIsNone(PI.american_to_prob(0))

    def test_shin_symmetric_line_is_half(self):
        p = PI.shin([PI.american_to_prob(-110)] * 2)
        self.assertAlmostEqual(p[0], 0.5, places=9); self.assertAlmostEqual(sum(p), 1.0, places=9)

    def test_shin_lopsided_stays_in_bounds_and_sums_to_one(self):
        for a, b in ((-1000, 600), (-5000, 2000), (-120, 100), (300, -400)):
            p = PI.shin([PI.american_to_prob(a), PI.american_to_prob(b)])
            self.assertTrue(all(0 < x < 1 for x in p), (a, b, p)); self.assertAlmostEqual(sum(p), 1.0, places=9)
            # the favourite keeps more of its implied probability than an equal cut would give it (Shin's long-shot bias)
            fav = 0 if PI.american_to_prob(a) > PI.american_to_prob(b) else 1
            q = [PI.american_to_prob(a), PI.american_to_prob(b)]
            self.assertGreaterEqual(p[fav], q[fav] / sum(q) - 1e-12)

    def test_no_overround_is_normalised(self):
        self.assertEqual(PI.shin([0.4, 0.5]), [0.4 / 0.9, 0.5 / 0.9])

    def test_one_way_price_is_cut_and_clamped(self):
        orr = {"bk": 0.05}
        p, how = PI.p_over_of(row("A", "player_anytime_td", None, yes=-100000), orr, 0.05)
        self.assertEqual(how, "one_way"); self.assertGreater(p, 0.95); self.assertLessEqual(p, PI.P_MAX)   # a huge favourite stays a strong favourite
        p, _ = PI.p_over_of(row("A", "player_anytime_td", None, yes=150), orr, 0.05)
        self.assertAlmostEqual(p, PI.shin([0.4, 0.65])[0])                                              # missing side filled to a 5% overround
        self.assertLess(p, 0.4)                                                                          # the vig comes out
        p, _ = PI.p_over_of(row("A", "player_anytime_td", None, yes=1000000), orr, 0.05)
        self.assertEqual(p, PI.P_MIN)
        for price in (-1000000, -5000, -300, -110, 100, 400, 3000, 1000000):                            # never out of bounds
            q, _ = PI.p_over_of(row("A", "player_anytime_td", None, yes=price), {"bk": 0.08}, 0.05)
            self.assertTrue(PI.P_MIN <= q <= PI.P_MAX, (price, q))

    def test_no_price_is_skipped(self):
        self.assertEqual(PI.p_over_of(row("A", "player_receptions", 4.5), {}, 0.05), (None, None))


class MeanTests(unittest.TestCase):
    def test_poisson_roundtrip(self):
        for lam in (0.3, 1.7, 4.2, 9.0):
            for line in (0.5, 1.5, 4.5):
                p = PI.poisson_sf(math.floor(line) + 1, lam)
                if 0.01 < p < 0.99:
                    self.assertAlmostEqual(PI.poisson_mean(line, p), lam, places=4)

    def test_normal_roundtrip(self):
        for stat, mu in (("rec_yds", 55.0), ("rush_yds", 80.0), ("pass_yds", 245.0), ("k_pts", 8.0)):
            a, b = PI.SD_FIT[stat]; sd = a * mu ** b
            line = mu - 0.4 * sd
            p = 0.5 * math.erfc((line - mu) / sd / math.sqrt(2))   # P(X > line)
            self.assertAlmostEqual(PI.normal_mean(line, p, stat), mu, places=2)

    def test_norm_ppf(self):
        for p in (0.01, 0.2, 0.5, 0.8, 0.99):
            z = PI.norm_ppf(p)
            self.assertAlmostEqual(0.5 * math.erfc(-z / math.sqrt(2)), p, places=7)


class ConsensusTests(unittest.TestCase):
    def test_median_over_books_and_anytime_td(self):
        rows = [row("WR A", "player_reception_yds", 60.5, -110, -110, book="b1"),
                row("WR A", "player_reception_yds", 62.5, -110, -110, book="b2"),
                row("WR A", "player_reception_yds", 70.5, -110, -110, book="b3"),
                row("WR A", "player_anytime_td", None, yes=150, no=-190, book="b1"),
                row("WR A", "player_anytime_td", 0.5, over=140, under=-180, book="b2"),
                row("WR A", "player_anytime_td", 1.5, over=900, book="b3"),   # 2+ TDs: not anytime
                row("WR A", "player_receptions", 4.5, -120, -105, book="b1")]
        c = PI.consensus(rows)["wr a"]
        self.assertAlmostEqual(c["rec_yds"][0], 62.5, places=6); self.assertEqual(c["rec_yds"][1], 3)
        self.assertEqual(c["td"][1], 2)
        p = PI.shin([PI.american_to_prob(150), PI.american_to_prob(-190)])[0]
        p2 = PI.shin([PI.american_to_prob(140), PI.american_to_prob(-180)])[0]
        self.assertAlmostEqual(c["td"][0], (-math.log(1 - p) - math.log(1 - p2)) / 2)

    def test_spellings_of_one_player_merge(self):
        self.assertEqual(PI.player_key("AJ Barner (SEA)"), ("aj barner", "SEA"))
        self.assertEqual(PI.player_key("Anthony Richardson Sr.")[0], PI.player_key("anthony richardson")[0])
        self.assertEqual(PI.player_key("Amon-Ra St. Brown (DET)")[0], "amon ra st brown")
        rows = [row("Josh Allen", "player_pass_yds", 250.5, -110, -110, book="b1"), row("josh allen", "player_pass_yds", 240.5, -110, -110, book="b2"),
                row("Josh Allen (BUF)", "player_pass_yds", 245.5, -110, -110, book="b3")]
        c = PI.consensus(rows)
        self.assertEqual(list(c), ["josh allen"]); self.assertEqual(c["josh allen"]["pass_yds"][1], 3)

    def test_implied_points(self):
        st = {"rec_yds": (60.0, 3), "rec": (5.0, 2), "td": (0.4, 2)}
        out = PI.implied(st, "WR")
        self.assertTrue(out["complete"]); self.assertAlmostEqual(out["prop_implied_ppr"], 6 + 5 + 2.4)
        self.assertFalse(PI.implied({"rec_yds": (60.0, 1)}, "TE")["complete"])

    def test_qb6_from_the_builder(self):
        w = PI.qb6_weights()
        self.assertEqual((w["pass_tds"], w["pass_int"]), (6, -4))
        st = {"pass_yds": (250.0, 5), "pass_tds": (1.8, 5), "pass_int": (0.7, 5), "rush_yds": (20.0, 3)}
        o = PI.implied(st, "QB")
        self.assertAlmostEqual(o["prop_implied_ppr"], 10 + 7.2 - 1.4 + 2.0)
        self.assertAlmostEqual(o["prop_implied_qb6"], 10 + 10.8 - 2.8 + 2.0)

    def test_kicker(self):
        self.assertEqual(PI.implied({"k_pts": (8.4, 4)}, "K")["prop_implied_k"], 8.4)
        self.assertIsNone(PI.implied({"fgm": (1.8, 4)}, "K")["prop_implied_k"])


class TestIdMatch(unittest.TestCase):
    """Names a book spells differently from the id tables (Week 15, 2026 smoke test)."""
    DB = [dict(name="Cam Ward", merge_name="cam ward", position="QB", team="TEN", sleeper_id="12522"),
          dict(name="Chigoziem Okonkwo", merge_name="chigoziem okonkwo", position="TE", team="WAS", sleeper_id="8210"),
          dict(name="Kyle Williams", merge_name="kyle williams", position="WR", team="DEN", sleeper_id="638"),
          dict(name="Kyle Williams", merge_name="kyle williams", position="WR", team="NEP", sleeper_id="12547"),
          dict(name="Jacory Croskey-Merritt", merge_name="jacory croskey merritt", position="RB", team="WAS", sleeper_id="12533"),
          dict(name="J Michael Sturdivant", merge_name="j michael sturdivant", position="WR", team="GBP", sleeper_id="13770"),
          dict(name="Matthew Hibner", merge_name="matthew hibner", position="TE", team="BAL", sleeper_id=""),
          dict(name="Odell Beckham Jr.", merge_name="odell beckham", position="WR", team="MIN", sleeper_id="2078"),
          dict(name="Jaylon Johnson", merge_name="jaylon johnson", position="CB", team="CHI", sleeper_id="6839"),
          dict(name="Jaylen Johnson", merge_name="jaylen johnson", position="WR", team="FA", sleeper_id="11874"),
          dict(name="Josh Allen", merge_name="josh allen", position="QB", team="BUF", sleeper_id="4984"),
          dict(name="Josh Allen", merge_name="josh allen", position="LB", team="JAX", sleeper_id="5844")]
    SL = {"12547": ["Kyle Williams", "WR", "NE", 1], "13324": ["Matt Hibner", "TE", "BAL", 0], "12474": ["Woody Marks", "RB", "HOU", 1]}

    def setUp(self):
        self.idx = PI.id_index(self.DB, self.SL)

    def m(self, name, markets=("rec", "rec_yds")):
        r = PI.match_player(name, self.idx, set(markets)); return r and r[:2]

    def test_nicknames_both_ways(self):
        self.assertEqual(self.m("Cameron Ward", ("pass_yds",)), ("12522", "QB"))
        self.assertEqual(self.m("Chig Okonkwo (WAS)"), ("8210", "TE"))
        self.assertEqual(self.m("Jo'Quavious Marks"), ("12474", "RB"))

    def test_suffixes_punctuation_and_initials(self):
        self.assertEqual(self.m("Odell Beckham"), ("2078", "WR"))
        self.assertEqual(self.m("J.Michael Sturdivant (GB)"), ("13770", "WR"))
        self.assertEqual(PI.player_key("A.J. Brown")[0], "aj brown")
        self.assertEqual(PI.player_key("Ka'imi Fairbairn")[0], "kaimi fairbairn")

    def test_hyphenated_surname_part(self):
        self.assertEqual(self.m("Jacory Merritt"), ("12533", "RB"))

    def test_rookie_from_sleepers_list(self):   # no Sleeper id in db_playerids yet
        self.assertEqual(self.m("Matt Hibner"), ("13324", "TE"))

    def test_same_name_broken_by_current_team_then_position(self):
        self.assertEqual(self.m("Kyle Williams"), ("12547", "WR"))          # Sleeper's current team beats an old record
        self.assertEqual(self.m("Josh Allen", ("pass_yds",)), ("4984", "QB"))  # the LB isn't a fantasy position

    def test_fuzzy_only_for_real_markets_and_never_a_defender(self):
        self.assertEqual(self.m("Chigoziem Okonokwo"), ("8210", "TE"))      # a book's typo
        self.assertIsNone(self.m("Jaylon Johnson", ("td",)))                # the CB, not the WR one letter away
        self.assertIsNone(self.m("Jaylon Johnson"))                         # a known defender is never fuzzy-matched
        self.assertIsNone(self.m("Nobody Atall"))

    def test_market_position_must_agree(self):
        self.assertIsNone(self.m("Cam Ward", ("rec",)))   # a QB priced only in receiving markets is someone else

    def test_team_defenses(self):
        for nm, ab in (("BUF Bills D/ST", "BUF"), ("Houston Texas Defense", "HOU"), ("Green Bay Packers Defense/ST", "GB"),
                       ("LA Rams D/ST", "LAR"), ("JAC Jaguars D/ST", "JAX"), ("New York Jets Defense", "NYJ")):
            self.assertEqual(PI.team_defense(nm), ab, nm)
        self.assertIsNone(PI.team_defense("Josh Allen"))


if __name__ == "__main__":
    unittest.main()
