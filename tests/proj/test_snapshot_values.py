"""The weekly copy of FantasyCalc's values (scripts/snapshot_values.py): one a Wednesday-to-Tuesday week, never a broken one. python3 tests/proj/test_snapshot_values.py"""
import gzip
import json
import os
import subprocess
import sys
import tempfile
import unittest

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
SCRIPT = os.path.join(ROOT, "scripts", "snapshot_values.py")
F = ["1qb-ppr0", "1qb-ppr05", "1qb-ppr1", "sf-ppr0", "sf-ppr05", "sf-ppr1"]


def values(day, n=190, dyn=399, top=10000):
    return {"updated": f"{day}T09:55:05Z", "formats": {k: [[str(i), top - i, 0, None] for i in range(n)] for k in F}, "dynasty": {k: [[str(i), top - i] for i in range(dyn)] for k in F}}


class Weekly(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.src, self.out = os.path.join(self.tmp.name, "v.json"), os.path.join(self.tmp.name, "values")

    def tearDown(self):
        self.tmp.cleanup()

    def run_on(self, doc):
        with open(self.src, "w") as f:
            f.write(doc if isinstance(doc, str) else json.dumps(doc))
        r = subprocess.run([sys.executable, SCRIPT, self.src, self.out], capture_output=True, text=True)
        return r.returncode, sorted(os.listdir(self.out)) if os.path.isdir(self.out) else []

    def test_one_a_week(self):
        # Wednesday Dec 23, 2026, the days after it, then Wednesday Dec 30
        self.assertEqual(self.run_on(values("2026-12-23")), (0, ["2026-12-23.json.gz"]))
        for d in ("2026-12-23", "2026-12-24", "2026-12-28", "2026-12-29"):
            self.assertEqual(self.run_on(values(d, top=9000)), (0, ["2026-12-23.json.gz"]), d)
        self.assertEqual(self.run_on(values("2026-12-30"))[1], ["2026-12-23.json.gz", "2026-12-30.json.gz"])
        with gzip.open(os.path.join(self.out, "2026-12-23.json.gz"), "rt") as f:
            self.assertEqual(json.load(f), values("2026-12-23"))   # the whole file, as it was on the day

    def test_a_missed_wednesday_is_made_up(self):
        self.run_on(values("2026-12-23"))
        # Wednesday's download failed: the file on the site is still Tuesday's, which is last week's
        self.assertEqual(self.run_on(values("2026-12-29"))[1], ["2026-12-23.json.gz"])
        self.assertEqual(self.run_on(values("2026-12-31"))[1], ["2026-12-23.json.gz", "2026-12-31.json.gz"])
        self.assertEqual(self.run_on(values("2027-01-05"))[1], ["2026-12-23.json.gz", "2026-12-31.json.gz"])
        self.assertEqual(self.run_on(values("2027-01-06"))[1][-1], "2027-01-06.json.gz")

    def test_a_broken_file_is_not_kept(self):
        for bad in ("{", "[]", json.dumps({"updated": "2026-12-23T09:55:05Z"}), values("2026-12-23", n=149), values("2026-12-23", dyn=0), {**values("2026-12-23"), "updated": None}):
            self.assertEqual(self.run_on(bad), (1, []))

    def test_same_file_same_bytes(self):
        self.run_on(values("2026-12-23"))
        with open(os.path.join(self.out, "2026-12-23.json.gz"), "rb") as f:
            a = f.read()
        os.remove(os.path.join(self.out, "2026-12-23.json.gz"))
        self.run_on(values("2026-12-23"))
        with open(os.path.join(self.out, "2026-12-23.json.gz"), "rb") as f:
            self.assertEqual(a, f.read())

    def test_the_copies_in_the_repo(self):
        # every copy kept so far opens, is dated as its name says, and is the only one of its week
        d = os.path.join(ROOT, "data", "snapshots", "values")
        sys.path.insert(0, os.path.join(ROOT, "scripts"))
        from datetime import date
        import snapshot_values as S
        names = sorted(os.listdir(d))
        self.assertGreaterEqual(len(names), 2)
        for n in names:
            with gzip.open(os.path.join(d, n), "rt") as f:
                doc = json.load(f)
            self.assertIsNone(S.problem(doc), n)
            self.assertEqual(doc["updated"][:10], n[:10])
        self.assertEqual(len({S.week(date.fromisoformat(n[:10])) for n in names}), len(names))

    def test_the_daily_build_runs_it_and_commits_it(self):
        with open(os.path.join(ROOT, ".github", "workflows", "build-data.yml")) as f:
            y = f.read()
        self.assertIn("python3 scripts/snapshot_values.py", y)
        self.assertIn("git add data/snapshots/values", y)
        self.assertLess(y.index("scripts/build_redraft_data.py data"), y.index("python3 scripts/snapshot_values.py"))


if __name__ == "__main__":
    unittest.main()
