"""Offline tests for scripts/proj/ranges.py. Run: python3 -m unittest discover -s tests/proj -p "test_ranges.py" -v"""
import sys
import unittest
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts" / "proj"))
import ranges as RG  # noqa: E402

RNG = np.random.default_rng(5)


def panel(n=3000, seasons=(2021, 2022, 2023, 2024, 2025)):
    pos = RNG.choice(["QB", "RB", "WR", "TE"], n)
    proj = RNG.gamma(3.0, 3.0, n)
    d = pd.DataFrame({"season": RNG.choice(seasons, n), "position": pos, "proj": proj,
                      "isQB": (pos == "QB").astype(float), "isRB": (pos == "RB").astype(float), "isWR": (pos == "WR").astype(float),
                      "snap_l4": RNG.uniform(0, 1, n), "targets_l4": RNG.uniform(0, 9, n), "carries_l4": RNG.uniform(0, 15, n),
                      "xfp_l4": proj + RNG.normal(0, 1, n), "ppr_sd": RNG.uniform(1, 8, n), "games_played_std": RNG.integers(0, 16, n),
                      "td_dep": RNG.uniform(0, 0.6, n), "implied_team_total": RNG.uniform(14, 30, n),
                      "team_spread": RNG.normal(0, 5, n), "total_line": RNG.uniform(36, 54, n)})
    d["ppr"] = np.maximum(0, proj * RNG.lognormal(0, 0.5, n) + RNG.normal(0, 2, n))
    return d


class RangeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.hist = panel()
        cls.test = panel(400, seasons=(2026,))
        cls.center = cls.test.proj.values * 1.05
        cls.P = RG.player_ranges(cls.hist, cls.test, cls.center)

    def test_shape_sorted_and_floored(self):
        self.assertEqual(self.P.shape, (len(self.test), 3))
        self.assertTrue((np.diff(self.P, axis=1) >= 0).all())
        self.assertTrue((self.P >= 0).all())

    def test_te_uses_the_quantile_model(self):   # Dec 18: TE on qgbm_swap (Gate 2); no position on the flat band
        self.assertEqual(RG.FLAT_POS, set())
        te = (self.test.position == "TE").values
        flat = np.maximum(np.sort(self.center[te, None] * RG.flat_ratios(self.hist, "TE")[None, :], axis=1), 0)
        self.assertGreater((np.abs(self.P[te] - flat) > 0.1).any(axis=1).mean(), 0.5)

    def test_non_degenerate_quantile_model_differs_from_flat(self):
        wr = (self.test.position == "WR").values
        flat = self.center[wr, None] * RG.flat_ratios(self.hist, "WR")[None, :]
        moved = (np.abs(self.P[wr] - flat) > 0.1).any(axis=1).mean()
        self.assertGreater(moved, 0.5)

    def test_swap_uses_the_centre(self):
        lo = RG.player_ranges(self.hist, self.test, self.test.proj.values * 0.5)
        hi = RG.player_ranges(self.hist, self.test, self.test.proj.values * 1.5)
        qb = (self.test.position == "QB").values
        self.assertGreater(hi[qb, 1].mean(), lo[qb, 1].mean())

    def test_coverage_reports_each_position(self):
        cov = RG.coverage(self.hist, 2025)
        self.assertEqual(set(cov), {"QB", "RB", "WR", "TE"})
        for below, above, n in cov.values():
            self.assertTrue(0 <= below <= 1 and 0 <= above <= 1 and n > 0)

    def test_coverage_empty_season(self):
        self.assertEqual(RG.coverage(self.hist, 2030), {})


if __name__ == "__main__":
    unittest.main()
