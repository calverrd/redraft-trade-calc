#!/usr/bin/env python3
"""Shadow-only weekly NFL player-prop logger (PropLine API).

Appends one run to data/propslog/<season>-w<week>.json. Nothing in the live site reads that folder.
data/proj.json is only READ, and only for season and week when those are not passed in. Nothing else
in the repo is written.

Fails soft: every failure is recorded in the output file and the script exits 0, so the workflow
commits whatever was logged. Hand-set numbers are documented in NUMBERS.md, rows N121-N127.
"""
from __future__ import annotations

import argparse
import gzip
import json
import os
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

BASE_URL = "https://api.prop-line.com/v1"
SPORT = "football_nfl"
HORIZON_DAYS = 7  # N121: games starting within this many days from now count as the upcoming week
MIN_REMAINING = 25  # N122: stop calling once X-Daily-Remaining drops below this
MAX_RETRIES = 1  # N123: one retry on 429 (honouring Retry-After) or a network error
RETRY_CAP_S = 60  # N123: longest Retry-After wait honoured
TIMEOUT_S = 20  # N124: per-request timeout
MAX_EVENTS = 16  # N125: most per-event odds calls in one run (fallback when the bulk call has no props)
MAX_RUNS = 8  # N126: runs kept per week file
CORE_MARKETS = [  # N127: the only markets logged (filter and fallback); the other 27 confirmed keys are dropped
    "player_pass_yds",
    "player_pass_tds",
    "player_pass_interceptions",
    "player_rush_yds",
    "player_reception_yds",
    "player_receptions",
    "player_anytime_td",
    "player_field_goals_made",
    "player_kicking_points",
]

REPO = Path(__file__).resolve().parents[2]
PROPLOG = REPO / "data" / "propslog"
PROJ_JSON = REPO / "data" / "proj.json"  # read only: season and week


class StopRun(Exception):
    """Ends the run cleanly with a status (quota, auth, rate limit)."""

    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


class ApiError(Exception):
    """One request failed; the run records it and keeps going where it can."""


class Api:
    """GET client: X-API-Key header, gzip, a quota floor, and one retry on 429 or a network error."""

    def __init__(self, key: str, opener=None, sleep=time.sleep):
        self.key = key
        self.opener = opener or urllib.request.urlopen
        self.sleep = sleep
        self.calls = 0
        self.remaining: int | None = None

    def get(self, path: str, params: dict | None = None):
        if self.remaining is not None and self.remaining < MIN_REMAINING:
            raise StopRun("quota_floor")
        url = BASE_URL + path
        if params:
            url += "?" + urllib.parse.urlencode(params)
        attempt = 0
        while True:
            req = urllib.request.Request(
                url,
                headers={"X-API-Key": self.key, "Accept-Encoding": "gzip", "Accept": "application/json"},
            )
            self.calls += 1
            try:
                with self.opener(req, timeout=TIMEOUT_S) as resp:
                    self._take_quota(resp.headers)
                    body = resp.read()
                    enc = resp.headers.get("Content-Encoding", "").lower()
                    status = getattr(resp, "status", None) or 200
                    ctype = resp.headers.get("Content-Type", "")
                    try:
                        # urllib does not decompress: gunzip when the header says gzip OR the bytes start with the gzip magic
                        if enc == "gzip" or body[:2] == b"\x1f\x8b":
                            body = gzip.decompress(body)
                        return json.loads(body.decode("utf-8"))
                    except (OSError, ValueError) as e:
                        # record what came back so the next run shows it (the key is never in the body; redact anyway)
                        snippet = body[:160].decode("utf-8", "replace").replace(self.key, "[key]")
                        raise ApiError(
                            f"{path}: unreadable response ({type(e).__name__}, HTTP {status}, "
                            f"content-type {ctype!r}, encoding {enc!r}, body starts {snippet!r})"
                        )
            except urllib.error.HTTPError as e:
                if e.headers is not None:
                    self._take_quota(e.headers)
                if e.code in (401, 403):
                    raise StopRun(f"auth_http_{e.code}")
                if e.code == 429:
                    if attempt < MAX_RETRIES:
                        attempt += 1
                        self.sleep(_retry_after(e.headers))
                        continue
                    raise StopRun("rate_limited")
                raise ApiError(f"{path}: HTTP {e.code}")
            except (urllib.error.URLError, OSError) as e:
                if attempt < MAX_RETRIES:
                    attempt += 1
                    self.sleep(5)
                    continue
                raise ApiError(f"{path}: network {type(e).__name__}")
            except ValueError as e:  # raised while sending the request or reading the response
                msg = str(e).replace(self.key, "[key]")[:160]
                raise ApiError(f"{path}: request failed ({type(e).__name__}: {msg})")

    def _take_quota(self, headers) -> None:
        rem = headers.get("X-Daily-Remaining") if headers is not None else None
        if rem is not None and str(rem).strip().isdigit():
            self.remaining = int(str(rem).strip())


def _retry_after(headers) -> float:
    try:
        return min(float(headers.get("Retry-After", 5)), RETRY_CAP_S)
    except (TypeError, ValueError):
        return 5.0


def as_list(payload) -> list:
    if isinstance(payload, list):
        return payload
    if isinstance(payload, dict):
        for k in ("data", "events", "markets", "bookmakers"):
            if isinstance(payload.get(k), list):
                return payload[k]
    return []


def parse_time(s: str) -> datetime:
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def upcoming_events(events: list, now: datetime) -> list[dict]:
    out = []
    for ev in events:
        eid, t = ev.get("id"), ev.get("commence_time")
        if eid is None or not t:
            continue
        try:
            start = parse_time(t)
        except ValueError:
            continue
        if now <= start <= now + timedelta(days=HORIZON_DAYS):
            out.append({"id": eid, "commence_time": t, "home": ev.get("home_team"), "away": ev.get("away_team")})
    out.sort(key=lambda e: e["commence_time"])
    return out


def confirm_markets(api: Api, event_id) -> tuple[list[str], str]:
    """One call to the markets endpoint: returns the player_ market keys it lists, plus a raw sample for audit."""
    payload = api.get(f"/sports/{SPORT}/events/{event_id}/markets")
    keys: set[str] = set()
    for item in as_list(payload):
        k = item if isinstance(item, str) else (item.get("key") or item.get("market")) if isinstance(item, dict) else None
        if isinstance(k, str) and k.startswith("player_"):
            keys.add(k)
    if not keys and isinstance(payload, dict):
        keys = {k for k in payload if isinstance(k, str) and k.startswith("player_")}
    return sorted(keys), json.dumps(payload, separators=(",", ":"))[:400]


def parse_props(payload, default_event_id=None) -> tuple[list[dict], set]:
    """Flattens bookmaker -> market -> outcome into one row per (player, line, book, market)."""
    if isinstance(payload, dict) and "bookmakers" in payload:
        events = [payload]
    else:
        events = as_list(payload)
    props: list[dict] = []
    covered: set = set()
    for ev in events:
        eid = ev.get("id", default_event_id)
        for bk in ev.get("bookmakers") or []:
            for mk in bk.get("markets") or []:
                key = mk.get("key")
                if not isinstance(key, str) or not key.startswith("player_"):
                    continue
                groups: dict = {}
                for oc in mk.get("outcomes") or []:
                    player, price = oc.get("description"), oc.get("price")
                    if not player or price is None:
                        continue
                    point = oc.get("point")
                    g = groups.setdefault(
                        (player, point),
                        {"event_id": eid, "book": bk.get("key"), "market": key, "player": player, "point": point, "prices": {}},
                    )
                    g["prices"][str(oc.get("name", "")).lower()] = price
                for g in groups.values():
                    props.append(g)
                    covered.add(eid)
    return props, covered


def run_week(api: Api, now: datetime) -> dict:
    run: dict = {
        "pulled_at": now.isoformat(timespec="seconds"),
        "status": "ok",
        "errors": [],
        "events": [],
        "market_keys": {},
        "props": [],
    }
    try:
        events = upcoming_events(as_list(api.get(f"/sports/{SPORT}/events")), now)
        run["events"] = events
        if not events:
            run["status"] = "no_events"
            return run
        try:
            keys, sample = confirm_markets(api, events[0]["id"])
            use = [k for k in CORE_MARKETS if k in keys]
            if not use:
                raise ApiError("markets endpoint listed none of the core player_ keys")
            keys = use
            run["market_keys"] = {"source": "markets_endpoint", "keys": keys, "listed": len(keys), "sample": sample}
        except ApiError as e:
            keys = CORE_MARKETS
            run["errors"].append(str(e))
            run["market_keys"] = {"source": "default_unconfirmed", "keys": keys}
            run["status"] = "partial"
        markets = ",".join(keys)
        try:
            props, covered = parse_props(api.get(f"/sports/{SPORT}/odds", {"markets": markets}))
            run["props"].extend(p for p in props if p["market"] in keys)
        except ApiError as e:
            run["errors"].append(str(e))
            run["status"] = "failed"
            return run
        missing = [ev for ev in events if ev["id"] not in covered][:MAX_EVENTS]
        run["per_event_fallback"] = len(missing)
        for ev in missing:
            try:
                p, _ = parse_props(api.get(f"/sports/{SPORT}/events/{ev['id']}/odds", {"markets": markets}), ev["id"])
                run["props"].extend(x for x in p if x["market"] in keys)
            except ApiError as e:
                run["errors"].append(str(e))
                run["status"] = "partial"
        if run["errors"] and run["status"] == "ok":
            run["status"] = "partial"
    except StopRun as e:
        run["status"] = e.reason
        run["errors"].append(e.reason)
    except ApiError as e:
        run["status"] = "failed"
        run["errors"].append(str(e))
    except Exception:  # fail soft even on a bug in this script; the traceback goes in the file
        run["status"] = "failed"
        run["errors"].append("unexpected: " + traceback.format_exc(limit=3)[-400:])
    run["calls"] = api.calls
    run["quota_remaining"] = api.remaining
    return run


# compact row layout, stored once per file. (Dec 18) yes / no added: Anytime TD prices come as "Yes" / "No" outcomes, and
# the first layout kept only over / under, so every Anytime TD price without a 0.5 line was dropped
COLS = ["player", "book", "market", "point", "over", "under", "yes", "no"]


def write_week(path: Path, season, week, run: dict) -> None:
    """Upserts one snapshot per game: a game's rows are replaced only by a run that has rows for it, so the last
    pre-kickoff pull stays. Games that kicked off are never listed by a run, so they are never touched."""
    doc: dict = {"season": season, "week": week, "shadow_only": True, "cols": COLS, "games": {}, "runs": []}
    if path.exists():
        try:
            with gzip.open(path, "rt", encoding="utf-8") as f:
                old = json.load(f)
            if isinstance(old.get("games"), dict):
                doc["games"] = old["games"]
                oc = old.get("cols") or COLS[:6]
                if oc != COLS:   # an earlier layout: rows padded to this one (missing columns as None)
                    for g in doc["games"].values():
                        g["rows"] = [[dict(zip(oc, r)).get(c) for c in COLS] for r in g.get("rows", [])]
            if isinstance(old.get("runs"), list):
                doc["runs"] = old["runs"]
        except (OSError, EOFError, ValueError, AttributeError):
            # never overwrite a file we cannot read: move it aside and say so
            path.replace(path.with_name(path.name + ".bad"))
            doc["previous_file_unreadable"] = True
    rows_by_game: dict = {}
    for p in run.get("props", []):
        rows_by_game.setdefault(str(p["event_id"]), []).append(
            [p["player"], p["book"], p["market"], p["point"], p["prices"].get("over"), p["prices"].get("under"),
             p["prices"].get("yes"), p["prices"].get("no")]
        )
    written = 0
    for ev in run.get("events", []):
        gid = str(ev["id"])
        rows = rows_by_game.get(gid, [])
        if not rows and gid in doc["games"]:
            continue  # this run saw no lines for the game: keep the last good snapshot
        doc["games"][gid] = {"commence_time": ev.get("commence_time"), "home": ev.get("home"), "away": ev.get("away"),
                             "pulled_at": run.get("pulled_at"), "rows": rows}
        written += len(rows)
    mk = run.get("market_keys") or {}
    summary = {k: run.get(k) for k in ("pulled_at", "status", "errors", "calls", "quota_remaining")}
    summary.update({"market_source": mk.get("source"), "market_keys": mk.get("keys"), "rows_written": written})
    doc["runs"] = (doc["runs"] + [summary])[-MAX_RUNS:]
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    with gzip.open(tmp, "wt", encoding="utf-8") as f:
        json.dump(doc, f, separators=(",", ":"))
    os.replace(tmp, path)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Shadow-only NFL prop logger (PropLine).")
    ap.add_argument("--season", type=int)
    ap.add_argument("--week", type=int)
    ap.add_argument("--out-dir", type=Path, default=PROPLOG)
    args = ap.parse_args(argv)
    try:
        season, week = args.season, args.week
        if season is None or week is None:
            try:
                proj = json.loads(PROJ_JSON.read_text(encoding="utf-8"))
                season = season if season is not None else proj.get("season")
                week = week if week is not None else proj.get("week")
            except (OSError, ValueError, AttributeError):
                pass
        if not season or not week:
            print("propslog: no season/week (pass --season/--week); nothing written")
            return 0
        now = datetime.now(timezone.utc)
        key = os.environ.get("PROPLINE_API_KEY", "").strip()  # never printed
        path = args.out_dir / f"{season}-w{week}.json.gz"
        if not key:
            run = {"pulled_at": now.isoformat(timespec="seconds"), "status": "no_key",
                   "errors": ["PROPLINE_API_KEY not set"], "events": [], "market_keys": {}, "props": [], "calls": 0}
        else:
            api = Api(key)
            run = run_week(api, now)
        write_week(path, season, week, run)
        print(f"{path.name}: status={run['status']} events={len(run['events'])} props={len(run['props'])} "
              f"calls={run.get('calls', 0)} remaining={run.get('quota_remaining')}")
        if run["status"] != "ok" and os.environ.get("GITHUB_ACTIONS"):
            print("::warning::propslog " + run["status"] + ": " + "; ".join(run["errors"])[:300])
    except Exception:  # fail soft: the workflow still commits and stays green
        print("propslog: unexpected failure, nothing committed:\n" + traceback.format_exc(limit=3))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
