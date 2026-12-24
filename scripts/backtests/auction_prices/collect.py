"""Real one-quarterback auctions on Sleeper, 2026 and 2025: the drafts of people reached from a few seed leagues, then of people already in an auction.
usage: SEED_LEAGUES=<id,id,...> LAB_DIR=<folder outside the repo> python3 collect.py [people, default 3600] [auction people, default 2600]
Writes LAB_DIR/auc.json: redraft, 8-14 teams, no superflex, no keepers, at least 85% of the money spent; and auc_keepers.json: the same with keepers. League and user IDs
never leave LAB_DIR (a draft is known by a hash of its id); names are never read. 13 calls a second, under Sleeper's 1,000 a minute."""
import collections, hashlib, json, os, random, sys, threading, time, urllib.request as u
from concurrent.futures import ThreadPoolExecutor
LAB = os.environ["LAB_DIR"]; SEEDS = os.environ["SEED_LEAGUES"].split(","); MAXU = int(sys.argv[1]) if len(sys.argv) > 1 else 3600; MAXA = int(sys.argv[2]) if len(sys.argv) > 2 else 2600
random.seed(16); lock = threading.Lock(); nxt = [time.time()]; RATE = 13.0


def get(p):
    for i in range(4):
        with lock:
            t = max(nxt[0], time.time()); nxt[0] = t + 1 / RATE
        time.sleep(max(0, t - time.time()))
        try:
            return json.load(u.urlopen(u.Request("https://api.sleeper.app/v1" + p, headers={"User-Agent": "league research"}), timeout=30))
        except Exception as e:  # noqa: BLE001
            if getattr(e, "code", 0) == 404:
                return None
            time.sleep(3 * (i + 1))
    return None


owners = lambda lid: [x["owner_id"] for x in (get(f"/league/{lid}/rosters") or []) if x.get("owner_id")]
auctions, seen, q, inq, leagues = {}, set(), collections.deque(), set(), set()
keep = lambda s, x: auctions.setdefault(x["draft_id"], {"season": s, "league_id": x.get("league_id"), "settings": x.get("settings")}) if x.get("type") == "auction" and x.get("status") == "complete" else None
with ThreadPoolExecutor(12) as ex:
    for os_ in ex.map(owners, SEEDS):
        for o in os_:
            if o not in inq:
                inq.add(o); q.append(o)
    while q and len(seen) < MAXU:                       # who shares a league with whom
        batch = [q.popleft() for _ in range(min(len(q), 60))]; seen.update(batch); want = []
        for ls, ds in ex.map(lambda o: (get(f"/user/{o}/leagues/nfl/2026") or [], get(f"/user/{o}/drafts/nfl/2026") or []), batch):
            for x in ls:
                if x["league_id"] not in leagues:
                    leagues.add(x["league_id"]); want.append(x["league_id"])
            for x in ds:
                keep(2026, x)
        if len(q) < 4000:
            random.shuffle(want)
            for os_ in ex.map(owners, want[:90]):
                random.shuffle(os_)
                for o in os_[:4]:
                    if o not in inq:
                        inq.add(o); q.append(o)
    first = list(auctions); random.shuffle(first); people = []
    for os_ in ex.map(owners, [auctions[i]["league_id"] for i in first[:420] if auctions[i]["league_id"]]):   # people already in an auction, their others
        people += [o for o in os_ if o not in people]
    for r in ex.map(lambda o: [(s, x) for s in (2026, 2025) for x in (get(f"/user/{o}/drafts/nfl/{s}") or [])], people[:MAXA]):
        for s, x in r:
            keep(s, x)
    IDP = ("slots_dl", "slots_lb", "slots_db", "slots_idp_flex", "slots_de", "slots_dt", "slots_cb", "slots_s")
    ok = lambda s: 8 <= (s.get("teams") or 0) <= 14 and s.get("slots_qb") == 1 and not s.get("slots_super_flex") and (s.get("budget") or 0) >= 50 and not any(s.get(k) for k in IDP)
    G = {i: d for i, d in auctions.items() if ok(d["settings"] or {})}

    def full(i):
        d = G[i]; l = (get(f"/league/{d['league_id']}") if d["league_id"] else None) or {}
        return i, d, l, get(f"/draft/{i}/picks") or []

    out, kept, why = [], [], collections.Counter(); START = {"QB", "RB", "WR", "TE", "FLEX", "K", "DEF", "REC_FLEX", "WRRB_FLEX"}
    for i, d, l, pk in ex.map(full, list(G)):
        st, T, B = l.get("settings") or {}, d["settings"]["teams"], d["settings"]["budget"]; pos = l.get("roster_positions") or []; start = [x for x in pos if x not in ("BN", "IR", "TAXI")]
        p = [(str(x["player_id"]), int((x.get("metadata") or {}).get("amount") or 0), bool(x.get("is_keeper"))) for x in pk if x.get("player_id")]; amt = [a for _, a, _ in p]
        row = dict(id=hashlib.sha256(i.encode()).hexdigest()[:16], season=d["season"], half=int(hashlib.sha256(i.encode()).hexdigest(), 16) % 2, teams=T, budget=B, rec=(l.get("scoring_settings") or {}).get("rec") or 0, pos=pos)
        if st.get("best_ball"): why["best ball"] += 1; continue
        if not start or set(start) - START or start.count("QB") != 1 or not p: why["slots"] += 1; continue
        if any(k for *_, k in p):
            if sum(k for *_, k in p) >= T / 2 and sum(amt) >= .8 * T * B and len(p) / T >= 12: kept.append({**row, "picks": [list(x) for x in p]})
            continue
        if st.get("type") != 0: why["not redraft"] += 1; continue
        if sum(amt) < .85 * T * B or len(p) / T < 13: why["not finished"] += 1; continue
        if sum(a <= 1 for a in amt) / len(amt) > .75 or max(amt) > B * .75: why["not a real auction"] += 1; continue
        out.append({**row, "picks": [[a, b] for a, b, _ in p]})
json.dump(out, open(LAB + "/auc.json", "w")); json.dump(kept, open(LAB + "/auc_keepers.json", "w"))
print(len(seen), "people,", len(leagues), "leagues,", len(auctions), "auctions ->", len(out), "used", collections.Counter((d["season"], d["half"]) for d in out), "+", len(kept), "with keepers; left out", dict(why))
