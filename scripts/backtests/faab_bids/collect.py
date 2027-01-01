#!/usr/bin/env python3
"""J126, PLAN.md: waiver claims of public Sleeper redraft and keeper leagues with FAAB. SEED_LEAGUES=<id,id,...> python3 collect.py OUT.json GAMES.csv [league-seasons, default 1400]        OUT belongs outside the repo.
From the managers of a few seed leagues to their leagues, to those leagues' managers, and so on; every league is followed back through its earlier seasons. Written for each league-season: a running number
for the league, its shape (teams, scoring, slots, budget, playoffs), its claims (the week whose games come next, player, bid, won or lost, the day after the last game before it), and who was on a roster at the end of each week. No league, manager or transaction id and no
name is kept. 12 calls a second; Sleeper asks for under 1,000 a minute. 2026 is read through Week 15 only.
The week comes from the claim's own time (Dec 31 2026): Sleeper files a claim that runs on the Wednesday after Week 5's games under week 5 as well, and the first collection took that label for the week to come."""
import bisect, collections, csv, datetime, json, os, random, sys, threading, time, urllib.error, urllib.request, zoneinfo
from concurrent.futures import ThreadPoolExecutor
OUT = sys.argv[1]; GAMES = sys.argv[2]; MOST = int(sys.argv[3]) if len(sys.argv) > 3 else 1400; YEARS = range(2023, 2027); LOOK = (2026, 2024); PER_LEAGUE = 28
B, RATE, lock, nxt, calls, failed = 'https://api.sleeper.app/v1', 12.0, threading.Lock(), [0.0], [0], [0]
def get(path):
    for a in range(4):
        with lock: t = max(nxt[0], time.time()); nxt[0] = t + 1 / RATE; calls[0] += 1
        time.sleep(max(0, t - time.time()))
        try:
            with urllib.request.urlopen(urllib.request.Request(B + path, headers={'User-Agent': 'Mozilla/5.0'}), timeout=30) as r: return json.loads(r.read())
        except urllib.error.HTTPError as e:
            if e.code == 404: return None
            time.sleep(30 if e.code == 429 else 3 * (a + 1))
        except Exception: time.sleep(3 * (a + 1))
    failed[0] += 1; return None
LAST = {}      # {season: the last game day of each week}
for r in csv.DictReader(open(GAMES)):
    if r['game_type'] == 'REG' and int(r['season']) in YEARS: d = LAST.setdefault(int(r['season']), {}); d[int(r['week'])] = max(d.get(int(r['week']), ''), r['gameday'])
LAST = {y: [datetime.date.fromisoformat(d[w]) for w in sorted(d)] for y, d in LAST.items()}; ET = zoneinfo.ZoneInfo('America/New_York')
def when(y, ms):
    """(the week whose games come next, days since the last game before it): Tuesday after a Monday night is day 1. The night until 3 in the morning belongs to the day before."""
    d = (datetime.datetime.fromtimestamp(ms / 1000, ET) - datetime.timedelta(hours=3)).date(); i = bisect.bisect_left(LAST[y], d); return i + 1, (d - LAST[y][i - 1]).days if i else 0
def fits(g):
    s = g.get('settings') or {}
    return s.get('type') in (0, 1) and 8 <= (s.get('num_teams') or 0) <= 14 and int(g.get('season') or 0) in YEARS and not s.get('best_ball') and s.get('waiver_type') == 2 and (s.get('waiver_budget') or 0) > 0 and g.get('status') in ('in_season', 'post_season', 'complete')
def whole(a):
    no, g = a; y, lid = int(g['season']), g['league_id']; s, sc = g['settings'], g.get('scoring_settings') or {}; end = 15 if y == 2026 else 16; claims, on = [], {}
    for w in range(1, end + 1):
        for t in get(f'/league/{lid}/transactions/{w}') or []:
            if t.get('type') == 'waiver' and t.get('adds') and t.get('status') in ('complete', 'failed'): w2, day = when(y, t.get('status_updated') or t['created']); claims += [[w2, p, (t.get('settings') or {}).get('waiver_bid') or 0, t['status'] == 'complete', 'another owner' in ((t.get('metadata') or {}).get('notes') or ''), day] for p in t['adds'] if w2 <= end]
    if sum(1 for c in claims if c[0] >= 5) < 10: return None      # nobody plays the wire there: nothing to learn a price from
    for w in range(4, end): on[w] = sorted({p for m in get(f'/league/{lid}/matchups/{w}') or [] for p in m.get('players') or []})
    if min(map(len, on.values())) < 60: return None
    return dict(no=no, season=y, teams=s['num_teams'], keeper=s['type'] == 1, budget=s['waiver_budget'], playoffs=s.get('playoff_week_start') or 15, field=s.get('playoff_teams') or 0, pos=g.get('roster_positions') or [], scoring={k: v for k, v in sc.items() if v}, claims=claims, on=on)
def main():
    rng = random.Random(126); L, chain, seen, out = {}, set(), set(), []; front = [x for x in os.environ['SEED_LEAGUES'].split(',') if x]; t0 = time.time()
    with ThreadPoolExecutor(12) as ex:
        while front and len(L) < MOST:
            users = sorted({u['user_id'] for r in ex.map(lambda l: get(f'/league/{l}/users'), front) for u in r or [] if u.get('user_id')} - seen); rng.shuffle(users); users = users[:300]; seen |= set(users); new, other = [], set()
            for r in ex.map(lambda a: get(f'/user/{a[0]}/leagues/nfl/{a[1]}'), [(u, y) for u in users for y in LOOK]):
                for g in r or []:
                    if fits(g) and g['league_id'] not in L: L[g['league_id']] = g; new.append(g['league_id'])
                    elif g['league_id'] not in L: other.add(g['league_id'])
            front = rng.sample(sorted(new), min(80, len(new))); front += rng.sample(sorted(other), min(100 - len(front), len(other))); print(f'{len(seen)} people, {len(L)} league-seasons, {calls[0]} calls, {failed[0]} failed, {time.time() - t0:.0f} s', flush=True)
        todo = sorted(L)
        while todo:   # back through each league's earlier seasons
            prev = [p for p in {str(L[i].get('previous_league_id') or '') for i in todo} if p not in ('', '0', 'None') and p not in L and p not in chain]; todo = []
            for p, g in zip(prev, ex.map(lambda p: get(f'/league/{p}'), prev)):
                chain.add(p)
                if g and fits(g): L[p] = g; todo.append(p)
        def root(i):
            while (p := str(L[i].get('previous_league_id') or '')) in L: i = p
            return i
        fam = collections.defaultdict(list)
        for i in sorted(L): fam[root(i)].append(i)
        order = sorted(fam); rng.shuffle(order); jobs = []
        for no, r in enumerate(order, 1):   # whole leagues, drawn at random, until there are enough
            if len(jobs) >= MOST: break
            jobs += [(no, L[i]) for i in fam[r]]
        print(f'{len(L)} league-seasons of {len(fam)} leagues found; reading {len(jobs)}, about {len(jobs) * PER_LEAGUE / RATE / 60:.0f} minutes', flush=True)
        for k, r in enumerate(ex.map(whole, jobs)):
            if r: out.append(r)
            if k % 200 == 199: print(k + 1, len(out), 'kept,', calls[0], 'calls', failed[0], 'failed', f'{time.time() - t0:.0f} s', flush=True); json.dump(out, open(OUT + '.part', 'w'))
    json.dump(out, open(OUT, 'w')); print(collections.Counter(r['season'] for r in out), len(out), 'league-seasons of', len({r['no'] for r in out}), 'leagues;', calls[0], 'calls,', failed[0], 'failed: done')
if __name__ == '__main__': main()
