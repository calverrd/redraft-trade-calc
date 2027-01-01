#!/usr/bin/env python3
"""J120, PLAN.md. python3 league.py ESPN_DIR ROWS.pkl WEEKLY_ROSTER_DIR OUT.json: one league's auctions (a folder of ESPN's yearly answers, <year>.json) next to each summer's ADP.
Prints counts only: no league number, no names. OUT.json holds player ids and prices; keep it outside the repo."""
import csv, json, os, pickle, sys
D, ROWS, WK, OUT = sys.argv[1:5]; Y = range(2019, 2027); POS = {1: 'QB', 2: 'RB', 3: 'WR', 4: 'TE', 5: 'K', 16: 'DST'}
L = {y: json.load(open(f'{D}/{y}.json')) for y in Y}
gsis = {}
for y in Y:
    for r in csv.DictReader(open(f'{WK}/roster_weekly_{y}.csv')):
        if r.get('espn_id') and r.get('gsis_id'): gsis[str(int(float(r['espn_id'])))] = r['gsis_id']
rows = pickle.load(open(ROWS, 'rb'))[0]; pos = {}
for y in Y:
    for t in L[y]['teams']:
        for e in (t.get('roster') or {}).get('entries', []): pos[str(e['playerId'])] = POS.get(e['playerPoolEntry']['player']['defaultPositionId'])
out = {}
for y in Y:
    s = L[y]['settings']; assert s['draftSettings']['type'] == 'AUCTION' and s['draftSettings']['auctionBudget'] == 200 and len(L[y]['teams']) == 12, y
    adp = [[r['gsis'] or r['id'], r['pos']] for r in sorted((r for r in rows if r['season'] == y), key=lambda r: r['adp']) if r['pos'] in ('QB', 'RB', 'WR', 'TE')]; have = {a[0] for a in adp}
    picks, lost = [], []
    for p in L[y]['draftDetail']['picks']:
        e = str(p['playerId']); g = gsis.get(e)
        if int(e) < 0 or pos.get(e) in ('K', 'DST'): continue
        if g not in have and p['bidAmount'] >= 5: lost.append((p['bidAmount'], pos.get(e), e if g is None else 'known, not in that ADP'))
        picks.append([g or 'espn' + e, p['bidAmount'], bool(p['keeper'])])
    had = []
    if y > 2019:
        last = {p['playerId']: p for p in L[y - 1]['draftDetail']['picks']}; before = {p['playerId'] for p in L[y - 2]['draftDetail']['picks'] if p['keeper']} if y > 2020 else set()
        for t in L[y - 1]['teams']:
            for e in (t.get('roster') or {}).get('entries', []):
                i = e['playerId']; q = last.get(i); ps = pos.get(str(i))
                if ps not in ('QB', 'RB', 'WR', 'TE'): continue
                least = 20 if ps == 'RB' or y <= 2022 else 15; bid = q['bidAmount'] if q else None
                if q and e.get('acquisitionType') == 'ADD' and bid + 5 > least: continue   # dropped and picked up: his price isn't known
                if y >= 2025 and q and q['keeper'] and i in before: continue               # kept twice already
                had.append([gsis.get(str(i)) or 'espn' + str(i), max(bid + 5, least) if q else least])
    slots = {int(k): v for k, v in s['rosterSettings']['lineupSlotCounts'].items() if v}
    out[y] = {'adp': adp, 'picks': picks, 'had': had, 'slots': slots}
    print(y, 'ADP', len(adp), 'skill players bought', len(picks), 'kept', sum(p[2] for p in picks), '$ spent on them', sum(p[1] for p in picks), 'could have been kept', len(had), '| bought for $5+ and not in the ADP:', len(lost), sorted(lost, reverse=True)[:4])
json.dump(out, open(OUT, 'w'))
