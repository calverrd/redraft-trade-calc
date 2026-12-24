"""Public Sleeper leagues, one season, as files the replays read. Nothing that names a league or a person is kept: files are called by a hash of the id, and only settings, matchups, moves and the bracket are saved.
usage: LEAGUES_DIR=<folder outside the repo> python3 collect.py IDS.json SEASON COUNT   (IDS.json: league ids in random order, e.g. from ../auction_prices/collect.py's walk; 13 calls a second, under Sleeper's 1,000 a minute)"""
import gzip, hashlib, json, os, sys, threading, time, urllib.request as u
from concurrent.futures import ThreadPoolExecutor
OUT, (IDS, SEASON, WANT) = os.environ["LEAGUES_DIR"], sys.argv[1:4]; WANT = int(WANT); os.makedirs(OUT, exist_ok=True); lock = threading.Lock(); nxt = [time.time()]; n = [0]
OK = {"QB", "RB", "WR", "TE", "FLEX", "SUPER_FLEX", "K", "DEF", "BN", "IR", "REC_FLEX", "WRRB_FLEX"}


def get(p):
    for i in range(5):
        with lock:
            t = max(nxt[0], time.time()); nxt[0] = t + 1 / 13
        time.sleep(max(0, t - time.time()))
        try:
            return json.load(u.urlopen(u.Request("https://api.sleeper.app/v1" + p, headers={"User-Agent": "league research"}), timeout=30))
        except Exception as e:  # noqa: BLE001
            if getattr(e, "code", 0) == 404:
                return None
            time.sleep(3 * (i + 1))
    return None


def fit(l):
    """Redraft and keeper leagues of 8-14 teams with ordinary lineups, a real bench and playoffs from Week 14 on; no best ball, no dynasty."""
    r, t = l.get("roster_positions") or [], l.get("settings") or {}; s = {p for p in r if p not in ("BN", "IR", "TAXI")}
    return l.get("season") == SEASON and t.get("type") in (0, 1) and not t.get("best_ball") and 8 <= (l.get("total_rosters") or 0) <= 14 and not set(r) - OK and {"QB", "RB", "WR", "TE"} <= s and not {"REC_FLEX", "WRRB_FLEX"} <= s and r.count("BN") >= 4 and (t.get("playoff_week_start") or 0) >= 14


def one(i):
    f = f"{OUT}/{hashlib.sha256(str(i).encode()).hexdigest()[:16]}.json.gz"
    if n[0] >= WANT or os.path.exists(f):
        return
    l = get(f"/league/{i}")
    if not l or not fit(l) or n[0] >= WANT:
        return
    n[0] += 1; keep = lambda rows, ks: [{k: x.get(k) for k in ks} for x in rows or []]
    d = {"league": {k: l.get(k) for k in ("settings", "scoring_settings", "roster_positions", "total_rosters", "season")}, "bracket": get(f"/league/{i}/winners_bracket"),
         "matchups": {w: keep(get(f"/league/{i}/matchups/{w}"), ("roster_id", "matchup_id", "points", "starters", "starters_points", "players", "players_points")) for w in range(1, 18)},
         "tx": {w: keep(get(f"/league/{i}/transactions/{w}"), ("type", "status", "status_updated", "created", "adds", "drops", "roster_ids", "draft_picks", "waiver_budget", "settings")) for w in range(1, 16)}}
    with gzip.open(f + ".tmp", "wt") as h:
        json.dump(d, h, separators=(",", ":"))
    os.replace(f + ".tmp", f)


with ThreadPoolExecutor(12) as ex:
    list(ex.map(one, json.load(open(IDS))))
print(n[0], "leagues of", SEASON)
