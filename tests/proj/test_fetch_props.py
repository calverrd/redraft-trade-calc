"""Tests for scripts/proj/fetch_props.py (shadow-only prop logger). Run:
    python3 -m unittest discover -s tests/proj -p "test_fetch_props.py" -v
No network: every call goes through a fake client or a fake opener.
"""
import email.message
import gzip
import json
import sys
import tempfile
import unittest
import urllib.error
from datetime import datetime, timedelta, timezone
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "scripts" / "proj"))
import fetch_props as fp  # noqa: E402

NOW = datetime(2026, 12, 19, 18, 0, tzinfo=timezone.utc)


def iso(dt):
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


EVENTS = [
    {"id": "g1", "commence_time": iso(NOW + timedelta(hours=20)), "home_team": "A", "away_team": "B"},
    {"id": "g2", "commence_time": iso(NOW + timedelta(days=1)), "home_team": "C", "away_team": "D"},
    {"id": "far", "commence_time": iso(NOW + timedelta(days=10)), "home_team": "E", "away_team": "F"},
]


def prop_event(eid):
    return {
        "id": eid,
        "bookmakers": [{
            "key": "bk1",
            "markets": [{
                "key": "player_pass_yds",
                "outcomes": [
                    {"name": "Over", "description": "QB One", "point": 250.5, "price": -115},
                    {"name": "Under", "description": "QB One", "point": 250.5, "price": -105},
                ],
            }],
        }],
    }


def read_doc(path):
    with gzip.open(path, "rt", encoding="utf-8") as f:
        return json.load(f)


class FakeApi:
    """Path -> response value, or an exception instance to raise. Mirrors the quota floor of the real client."""

    def __init__(self, routes, remaining=500):
        self.routes = routes
        self.calls = []
        self.remaining = remaining

    def get(self, path, params=None):
        self.calls.append(path)
        if self.remaining is not None and self.remaining < fp.MIN_REMAINING:
            raise fp.StopRun("quota_floor")
        r = self.routes.get(path)
        if isinstance(r, Exception):
            raise r
        if r is None:
            raise fp.ApiError(f"{path}: no route in fake")
        return r


class Resp:
    def __init__(self, body, headers=None):
        self._body = body
        self.headers = headers or {}

    def read(self):
        return self._body

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


class ParseAndSelectTests(unittest.TestCase):
    def test_horizon_excludes_far_game(self):
        got = fp.upcoming_events(EVENTS, NOW)
        self.assertEqual([e["id"] for e in got], ["g1", "g2"])
        self.assertLess(len(got), len(EVENTS))  # non-degenerate: the filter removes a row

    def test_parse_props_keeps_only_player_markets(self):
        payload = [prop_event("g1")]
        payload[0]["bookmakers"][0]["markets"].append({"key": "h2h", "outcomes": [{"name": "A", "price": 2.0}]})
        props, covered = fp.parse_props(payload)
        self.assertEqual(len(props), 1)
        self.assertEqual(props[0]["prices"], {"over": -115, "under": -105})
        self.assertEqual(covered, {"g1"})


class RunWeekTests(unittest.TestCase):
    def test_happy_path_uses_markets_endpoint_and_bulk_odds(self):
        api = FakeApi({
            "/sports/football_nfl/events": EVENTS,
            "/sports/football_nfl/events/g1/markets": [{"key": "player_pass_yds"}, {"key": "h2h"}],
            "/sports/football_nfl/odds": [prop_event("g1"), prop_event("g2")],
        })
        run = fp.run_week(api, NOW)
        self.assertEqual(run["status"], "ok")
        self.assertEqual(run["market_keys"]["source"], "markets_endpoint")
        self.assertEqual(run["market_keys"]["keys"], ["player_pass_yds"])
        self.assertEqual(len(run["props"]), 2)
        self.assertEqual(run["per_event_fallback"], 0)
        self.assertNotIn("/sports/football_nfl/events/g1/odds", api.calls)

    def test_bulk_without_props_falls_back_per_event(self):
        api = FakeApi({
            "/sports/football_nfl/events": EVENTS,
            "/sports/football_nfl/events/g1/markets": [{"key": "player_pass_yds"}],
            "/sports/football_nfl/odds": [{"id": "g1", "bookmakers": []}],
            "/sports/football_nfl/events/g1/odds": prop_event("g1"),
            "/sports/football_nfl/events/g2/odds": prop_event("g2"),
        })
        run = fp.run_week(api, NOW)
        self.assertEqual(run["status"], "ok")
        self.assertEqual(run["per_event_fallback"], 2)
        self.assertEqual(len(run["props"]), 2)

    def test_markets_failure_uses_default_keys_and_marks_partial(self):
        api = FakeApi({
            "/sports/football_nfl/events": EVENTS,
            "/sports/football_nfl/events/g1/markets": fp.ApiError("markets: HTTP 500"),
            "/sports/football_nfl/odds": [prop_event("g1")],
        })
        run = fp.run_week(api, NOW)
        self.assertEqual(run["status"], "partial")
        self.assertEqual(run["market_keys"]["source"], "default_unconfirmed")
        self.assertEqual(run["market_keys"]["keys"], fp.CORE_MARKETS)
        self.assertIn("markets: HTTP 500", run["errors"][0])

    def test_bulk_failure_is_recorded_and_props_empty(self):
        api = FakeApi({
            "/sports/football_nfl/events": EVENTS,
            "/sports/football_nfl/events/g1/markets": [{"key": "player_pass_yds"}],
            "/sports/football_nfl/odds": fp.ApiError("odds: HTTP 503"),
        })
        run = fp.run_week(api, NOW)
        self.assertEqual(run["status"], "failed")
        self.assertEqual(run["props"], [])

    def test_quota_floor_stops_before_odds_calls(self):
        api = FakeApi({"/sports/football_nfl/events": EVENTS}, remaining=fp.MIN_REMAINING - 1)
        run = fp.run_week(api, NOW)
        self.assertEqual(run["status"], "quota_floor")
        self.assertFalse(any(c.endswith("/odds") for c in api.calls))

    def test_no_upcoming_games(self):
        api = FakeApi({"/sports/football_nfl/events": [EVENTS[2]]})
        self.assertEqual(fp.run_week(api, NOW)["status"], "no_events")


class ClientTests(unittest.TestCase):
    def test_gzip_body_and_quota_header_are_read(self):
        body = gzip.compress(json.dumps([{"id": "g1"}]).encode())
        seen = {}

        def opener(req, timeout):
            seen["key"] = req.get_header("X-api-key")
            seen["enc"] = req.get_header("Accept-encoding")
            return Resp(body, {"Content-Encoding": "gzip", "X-Daily-Remaining": "412"})

        api = fp.Api("SECRET", opener=opener, sleep=lambda s: None)
        self.assertEqual(api.get("/x"), [{"id": "g1"}])
        self.assertEqual(seen, {"key": "SECRET", "enc": "gzip"})
        self.assertEqual(api.remaining, 412)

    def test_429_twice_stops_with_rate_limited(self):
        sleeps = []

        def opener(req, timeout):
            hdrs = email.message.Message()
            hdrs["Retry-After"] = "2"
            raise urllib.error.HTTPError(req.full_url, 429, "Too Many", hdrs, None)

        api = fp.Api("k", opener=opener, sleep=sleeps.append)
        with self.assertRaises(fp.StopRun) as cm:
            api.get("/x")
        self.assertEqual(cm.exception.reason, "rate_limited")
        self.assertEqual(sleeps, [2.0])  # one retry, honouring Retry-After
        self.assertEqual(api.calls, 2)

    def test_unreadable_body_is_reported_with_key_redacted(self):
        def opener(req, timeout):
            return Resp(b"<html>blocked, token SECRET</html>", {"Content-Type": "text/html"})

        api = fp.Api("SECRET", opener=opener, sleep=lambda s: None)
        with self.assertRaises(fp.ApiError) as cm:
            api.get("/sports/football_nfl/events")
        msg = str(cm.exception)
        self.assertIn("text/html", msg)
        self.assertIn("<html>blocked", msg)
        self.assertNotIn("SECRET", msg)  # key redacted

    def test_gzip_magic_decompressed_without_header(self):
        body = gzip.compress(b'[{"id": "g1"}]')

        def opener(req, timeout):
            return Resp(body, {"Content-Type": "application/octet-stream"})

        api = fp.Api("k", opener=opener, sleep=lambda s: None)
        self.assertEqual(api.get("/x"), [{"id": "g1"}])

    def test_send_side_valueerror_is_reported_and_key_redacted(self):
        def opener(req, timeout):
            raise ValueError("Invalid header value b'SECRET\\n'")

        api = fp.Api("SECRET", opener=opener, sleep=lambda s: None)
        with self.assertRaises(fp.ApiError) as cm:
            api.get("/x")
        self.assertIn("ValueError", str(cm.exception))
        self.assertNotIn("SECRET", str(cm.exception))

    def test_core_filter_drops_non_core_markets(self):
        api = FakeApi({
            "/sports/football_nfl/events": EVENTS,
            "/sports/football_nfl/events/g1/markets": [{"key": "player_pass_yds"}, {"key": "player_tackles_assists"}, {"key": "player_1st_td"}],
            "/sports/football_nfl/odds": [prop_event("g1"), {"id": "g2", "bookmakers": [{"key": "bk", "markets": [
                {"key": "player_tackles_assists", "outcomes": [{"name": "Over", "description": "LB", "point": 4.5, "price": -110}]}]}]}],
        })
        run = fp.run_week(api, NOW)
        self.assertEqual(run["market_keys"]["keys"], ["player_pass_yds"])
        self.assertEqual({p["market"] for p in run["props"]}, {"player_pass_yds"})

    def test_upsert_keeps_last_good_snapshot_when_run_is_empty(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "2026-w15.json.gz"
            full = {"status": "ok", "pulled_at": "A", "events": [EVENTS[0]], "props": fp.parse_props([prop_event("g1")])[0]}
            fp.write_week(path, 2026, 15, full)
            fp.write_week(path, 2026, 15, {"status": "partial", "pulled_at": "B", "events": [EVENTS[0]], "props": []})
            game = read_doc(path)["games"]["g1"]
            self.assertEqual(game["pulled_at"], "A")
            self.assertEqual(len(game["rows"]), 1)
            self.assertEqual(game["rows"][0][:3], ["QB One", "bk1", "player_pass_yds"])

    def test_upsert_replaces_game_with_new_rows(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "2026-w15.json.gz"
            fp.write_week(path, 2026, 15, {"status": "ok", "pulled_at": "A", "events": [EVENTS[0]], "props": fp.parse_props([prop_event("g1")])[0]})
            b_props = fp.parse_props([prop_event("g1")])[0]
            b_props[0]["prices"]["over"] = -130
            fp.write_week(path, 2026, 15, {"status": "ok", "pulled_at": "B", "events": [EVENTS[0]], "props": b_props})
            doc = read_doc(path)
            self.assertEqual(doc["games"]["g1"]["pulled_at"], "B")
            self.assertEqual(doc["games"]["g1"]["rows"][0][4], -130)
            self.assertEqual(len(doc["runs"]), 2)

    def test_yes_no_prices_are_kept_and_old_rows_padded(self):
        ev = {"id": "g1", "bookmakers": [{"key": "bk", "markets": [{"key": "player_anytime_td", "outcomes": [
            {"name": "Yes", "description": "RB One", "price": 150}, {"name": "No", "description": "RB One", "price": -190}]}]}]}
        props, _ = fp.parse_props([ev])
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "2026-w15.json.gz"
            old = {"season": 2026, "week": 15, "cols": fp.COLS[:6], "games": {"g0": {"rows": [["X", "b", "player_receptions", 4.5, -110, -110]]}}, "runs": []}
            with gzip.open(path, "wt", encoding="utf-8") as f:
                json.dump(old, f)
            fp.write_week(path, 2026, 15, {"status": "ok", "pulled_at": "A", "events": [EVENTS[0]], "props": props})
            doc = read_doc(path)
            self.assertEqual(doc["cols"], fp.COLS)
            self.assertEqual(doc["games"]["g1"]["rows"][0][fp.COLS.index("yes")], 150)
            self.assertEqual(doc["games"]["g0"]["rows"][0], ["X", "b", "player_receptions", 4.5, -110, -110, None, None])

    def test_401_is_not_retried(self):
        def opener(req, timeout):
            raise urllib.error.HTTPError(req.full_url, 401, "no", email.message.Message(), None)

        api = fp.Api("k", opener=opener, sleep=lambda s: None)
        with self.assertRaises(fp.StopRun) as cm:
            api.get("/x")
        self.assertEqual(cm.exception.reason, "auth_http_401")
        self.assertEqual(api.calls, 1)


class MainTests(unittest.TestCase):
    def test_failure_injection_still_writes_and_exits_zero(self):
        import os
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "propslog"
            real_api = fp.Api
            fp.Api = lambda key: FakeApi({"/sports/football_nfl/events": fp.ApiError("events: network OSError")})
            old = os.environ.get("PROPLINE_API_KEY")
            os.environ["PROPLINE_API_KEY"] = "fake-key-not-printed"
            try:
                rc = fp.main(["--season", "2026", "--week", "15", "--out-dir", str(out)])
            finally:
                fp.Api = real_api
                if old is None:
                    os.environ.pop("PROPLINE_API_KEY", None)
                else:
                    os.environ["PROPLINE_API_KEY"] = old
            self.assertEqual(rc, 0)
            doc = read_doc(out / "2026-w15.json.gz")
            self.assertEqual(doc["runs"][-1]["status"], "failed")
            self.assertTrue(doc["shadow_only"])

    def test_missing_key_writes_no_key_status(self):
        import os
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            old = os.environ.pop("PROPLINE_API_KEY", None)
            try:
                self.assertEqual(fp.main(["--season", "2026", "--week", "15", "--out-dir", str(out)]), 0)
            finally:
                if old is not None:
                    os.environ["PROPLINE_API_KEY"] = old
            self.assertEqual(read_doc(out / "2026-w15.json.gz")["runs"][-1]["status"], "no_key")

    def test_isolated_from_proj_json(self):
        import os
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "propslog"
            proj = Path(tmp) / "proj.json"
            proj.write_text('{"season":2026,"week":15,"sentinel":true}')
            before = proj.read_bytes()
            real_api = fp.Api
            fp.Api = lambda key: FakeApi({"/sports/football_nfl/events": []})
            os.environ["PROPLINE_API_KEY"] = "k"
            try:
                fp.main(["--season", "2026", "--week", "15", "--out-dir", str(out)])
            finally:
                fp.Api = real_api
                os.environ.pop("PROPLINE_API_KEY", None)
            self.assertEqual(proj.read_bytes(), before)
            self.assertEqual(sorted(p.name for p in out.iterdir()), ["2026-w15.json.gz"])

    def test_run_history_is_capped(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "2026-w15.json"
            for i in range(fp.MAX_RUNS + 3):
                fp.write_week(path, 2026, 15, {"status": "ok", "pulled_at": str(i)})
            runs = read_doc(path)["runs"]
            self.assertEqual(len(runs), fp.MAX_RUNS)
            self.assertEqual(runs[-1]["pulled_at"], str(fp.MAX_RUNS + 2))


if __name__ == "__main__":
    unittest.main()
