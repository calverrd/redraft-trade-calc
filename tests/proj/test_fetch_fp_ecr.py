"""Offline tests for scripts/proj/fetch_fp_ecr.py. Run: python3 -m unittest discover -s tests/proj -p "test_fetch_fp_ecr.py" -v"""
import gzip
import json
import re
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "proj"))
import fetch_fp_ecr as fe  # noqa: E402

# a column or a key of the experts' lists: ecr, fp_id, FantasyPros' own id, points worked out from a rank (the log's until Jan 1 2027), or a list of their order. By name only
RANK = re.compile(rb"""["',\n](?:\w+_)?(?:ecr|fp_id|fantasypros_id)(?:_\w+)?["',\r\n]|["'](?:consensus_ppr|expert_rank)["']|"experts"\s*:\s*[\[{]""", re.I)


def holds(f: Path) -> bool:
    b = f.read_bytes()
    return bool(RANK.search(b"\n" + (gzip.decompress(b) if f.name.endswith(".gz") else b) + b"\n"))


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

    def test_week_from_the_schedule(self):
        games = ("game_type,season,week,gameday,home_team,away_team\nREG,2026,15,2026-12-19,PHI,SEA\n"
                 "REG,2026,15,2026-12-20,HOU,JAX\nREG,2026,15,2026-12-20,WAS,ATL\nREG,2026,16,2026-12-27,PHI,DAL\n")
        self.assertEqual(fe.week_from_games(fe.parse(TEXT), games), (2026, 15))
        self.assertIsNone(fe.week_from_games(fe.parse(TEXT), "game_type,season,week,gameday,home_team,away_team\n"))

    # (Jan 1 2027, owner: "We should take them out of the public repo") the ranks are read and used, and never saved
    def test_the_reader_writes_nothing(self):
        src = (ROOT / "scripts" / "proj" / "fetch_fp_ecr.py").read_text()
        self.assertFalse([w for w in ("open(", "write", "json", "def main", "REPO") if w in src.split('"""', 2)[2]])
        self.assertFalse((ROOT / "data" / "ecrlog").exists()); self.assertFalse((ROOT / ".github" / "workflows" / "ecrlog.yml").exists())

    def test_no_data_file_holds_a_rank(self):
        files = [f for d in ("data", "redraft/data") if (ROOT / d).is_dir() for f in sorted((ROOT / d).rglob("*")) if f.is_file()] + sorted(ROOT.glob("*.json"))
        self.assertGreater(len(files), 30); self.assertEqual([str(f.relative_to(ROOT)) for f in files if holds(f)], [])

    def test_it_would_see_one(self):
        with tempfile.TemporaryDirectory() as d:
            row = {"cols": ["pos", "team", "name", "fp_id", "rank", "ecr"], "rows": [["QB", "AAA", "Made Up", "1", 1, 1.1]]}
            for name, text in (("a.json", json.dumps(row)), ("b.json.gz", json.dumps(row)), ("c.csv", HDR), ("d.json", '{"experts": {"season": 2027, "ids": ["1", "2"]}}'), ("e.csv.gz", "player,rank_ecr\n"), ("f.json", '{"fields": ["shown_ppr", "consensus_ppr"]}')):
                f = Path(d) / name; f.write_bytes(gzip.compress(text.encode()) if name.endswith(".gz") else text.encode()); self.assertTrue(holds(f), name)
            f = Path(d) / "ok.json"; f.write_text('{"basis": {"experts": false}, "reasons": ["experts rank him above his price"], "fields": ["ours_ppr", "ranks_in"]}'); self.assertFalse(holds(f))


if __name__ == "__main__":
    unittest.main()
