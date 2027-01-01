#!/usr/bin/env python3
"""J122, PLAN.md: trades of public Sleeper keeper leagues. SEED_LEAGUES=<id,id,...> python3 collect.py OUT.json [people, default 3600]        OUT belongs outside the repo.
From the managers of a few seed leagues to their keeper leagues, to those leagues' managers, and so on; every league is followed back through its earlier seasons. A league-season is read whole
only if a pick of the next season's draft changed hands in it. What is written: a running number for the league, its shape, its draft (round, player, keeper), its trades (week, who by the league's
own 1-14, players, next season's picks) and each team's record. No league, draft, transaction or manager id and no name is kept. 12 calls a second; Sleeper asks for under 1,000 a minute."""
import collections, json, os, random, sys, threading, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor
OUT = sys.argv[1]; PEOPLE = int(sys.argv[2]) if len(sys.argv) > 2 else 3600; YEARS = range(2020, 2027); LOOK = (2026, 2024, 2022, 2021)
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
def fits(g):
    s = g.get('settings') or {}
    return s.get('type') == 1 and 8 <= (s.get('num_teams') or 0) <= 14 and int(g.get('season') or 0) in YEARS and not s.get('best_ball') and g.get('status') in ('in_season', 'post_season', 'complete')
def whole(a):
    no, g = a; y, lid = int(g['season']), g['league_id']
    if not any(str(p.get('season')) == str(y + 1) for p in get(f'/league/{lid}/traded_picks') or []): return dict(no=no, season=y, read=False)
    s, rp = g['settings'], g.get('roster_positions') or []; d = get(f"/draft/{g.get('draft_id')}") or {}; picks = get(f"/draft/{g.get('draft_id')}/picks") or []
    trades = []
    for w in range(1, 19):
        for t in get(f'/league/{lid}/transactions/{w}') or []:
            if t.get('type') == 'trade' and t.get('status') == 'complete':
                trades.append(dict(week=w, at=t.get('status_updated') or t.get('created'), teams=t.get('roster_ids'), adds=t.get('adds') or {}, faab=[[x['sender'], x['receiver'], x['amount']] for x in t.get('waiver_budget') or []],
                                   picks=[[int(p['season']), p['round'], p['roster_id'], p['previous_owner_id'], p['owner_id']] for p in t.get('draft_picks') or []]))
    ros = [[r['roster_id'], *[(r.get('settings') or {}).get(k) or 0 for k in ('wins', 'losses', 'fpts')]] for r in get(f'/league/{lid}/rosters') or []]
    return dict(no=no, season=y, read=True, teams=s['num_teams'], keep=s.get('max_keepers'), deadline=s.get('trade_deadline'), playoffs=s.get('playoff_week_start'), rec=(g.get('scoring_settings') or {}).get('rec') or 0, tep=(g.get('scoring_settings') or {}).get('bonus_rec_te') or 0,
                sf=rp.count('SUPER_FLEX') > 0 or rp.count('QB') > 1, pos=rp, draft=d.get('type'), rounds=(d.get('settings') or {}).get('rounds'), picks=[[p['round'], str(p.get('player_id')), bool(p.get('is_keeper')), p.get('roster_id')] for p in picks], trades=trades, record=ros)
def main():
    rng = random.Random(122); L, chain, seen, no, out = {}, {}, set(), [0], []; front = [x for x in os.environ['SEED_LEAGUES'].split(',') if x]; t0 = time.time()
    with ThreadPoolExecutor(12) as ex:
        while front and len(seen) < PEOPLE:
            users = sorted({u['user_id'] for r in ex.map(lambda l: get(f'/league/{l}/users'), front) for u in r or [] if u.get('user_id')} - seen); rng.shuffle(users); users = users[:min(500, PEOPLE - len(seen))]; seen |= set(users); new, other = [], set()
            for r in ex.map(lambda a: get(f'/user/{a[0]}/leagues/nfl/{a[1]}'), [(u, y) for u in users for y in LOOK]):
                for g in r or []:
                    if fits(g) and g['league_id'] not in L: L[g['league_id']] = g; new.append(g['league_id'])
                    elif g['league_id'] not in L: other.add(g['league_id'])
            front = rng.sample(sorted(new), min(80, len(new))); front += rng.sample(sorted(other), min(100 - len(front), len(other))); print(f'{len(seen)} people, {len(L)} keeper league-seasons, {calls[0]} calls, {failed[0]} failed, {time.time() - t0:.0f} s', flush=True)
        todo = sorted(L)
        while todo:   # back through each league's earlier seasons
            prev = [p for p in {str(L[i].get('previous_league_id') or '') for i in todo} if p not in ('', '0', 'None') and p not in L and p not in chain]; todo = []
            for p, g in zip(prev, ex.map(lambda p: get(f'/league/{p}'), prev)):
                chain[p] = 1
                if g and fits(g): L[p] = g; todo.append(p)
        def root(i):
            while (p := str(L[i].get('previous_league_id') or '')) in L: i = p
            return i
        num = {}; ids = sorted(L); rng.shuffle(ids); jobs = [(num.setdefault(root(i), len(num) + 1), L[i]) for i in ids]; print(f'{len(jobs)} league-seasons of {len(num)} leagues to look at', flush=True)
        for k, r in enumerate(ex.map(whole, jobs)):
            out.append(r)
            if k % 500 == 499: print(k + 1, sum(x['read'] for x in out), 'read whole,', calls[0], 'calls', failed[0], 'failed', f'{time.time() - t0:.0f} s', flush=True); json.dump(out, open(OUT + '.part', 'w'))
    json.dump(out, open(OUT, 'w')); os.path.exists(OUT + '.part') and os.remove(OUT + '.part')
    print(collections.Counter(r['season'] for r in out if r['read']), len(out), 'league-seasons,', sum(len(r.get('trades', [])) for r in out), 'trades;', calls[0], 'calls,', failed[0], 'failed')
if __name__ == '__main__': main()
