"""The guide's Positions tab: how each position's Targets, Avoids and everyone in rounds 1-10 did by 2+ points a week, on the calls of the record (2016-2026). Counts only, nothing is fitted or picked.
Run after run.py --write: python scripts/backtests/two_points/by_position.py ROWS.pkl [--write]      (ROWS as in run.py)
It stops unless the same men give back the counts already in data/preseason/positions.json (by any amount, lab J91), and the record's own by 2+ when the positions are added up."""
import json, os, pickle, sys
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'); sys.path.insert(0, os.path.join(ROOT, 'scripts', 'preseason'))
import fit_model as F, preseason as P
PATH = f'{ROOT}/data/preseason/positions.json'; D = json.load(open(PATH)); M = json.load(open(f'{ROOT}/data/preseason_model.json'))
rows, _ = pickle.load(open(sys.argv[1], 'rb')); ok = F.usable(rows); recent = range(F.RECORD_FROM, F.LAST_FIT + 1)
F.set_calls(ok, recent, lambda y: [r for r in ok if r['season'] < y], 'earlier')
t = [r for r in ok if r['season'] in recent] + [dict(r, season=F.TEST, vs_price_ppr=r['vs_price'], earlier=r['call']) for r in json.load(open(f'{ROOT}/data/preseason/2026.json'))['players'] if r.get('beat') is not None and not r.get('out') and r['adp'] <= P.MAXADP]
on = {'target': [], 'avoid': [], 'all': []}
for s in [*recent, F.TEST]:
    for _, lo, hi in F.POOLS:      # as grade_lists cuts them
        pool = sorted((r for r in t if r['season'] == s and lo < r['adp'] <= hi), key=lambda r: -r['earlier']); n = round(len(pool) * F.LIST_SHARE)
        on['target'] += [r for r in pool[:n] if r['earlier'] > 0]; on['avoid'] += [r for r in pool[-n:] if r['earlier'] < 0]; on['all'] += pool
up = lambda q: sum(r['vs_price_ppr'] >= P.FLOP for r in q); dn = lambda q: sum(r['vs_price_ppr'] <= -P.FLOP for r in q); tot = dict.fromkeys(('target2', 'targetBust', 'avoid2', 'avoidBust', 'typical2', 'typicalBust'), 0)
for p in P.POS:
    c = D['pos'][p]['calls']; q = {k: [r for r in v if r['pos'] == p] for k, v in on.items()}
    got = [sum(r['vs_price_ppr'] > 0 for r in q['target']), len(q['target']), sum(r['vs_price_ppr'] < 0 for r in q['avoid']), len(q['avoid']), sum(r['vs_price_ppr'] > 0 for r in q['all']), len(q['all'])]
    was = [c[k] for k in ('target', 'targets', 'avoid', 'avoids', 'typical', 'everyone')]
    if got != was: raise SystemExit(f'{p}: not the men of the file: {got} against {was}')
    new = dict(target2=up(q['target']), targetBust=dn(q['target']), avoid2=up(q['avoid']), avoidBust=dn(q['avoid']), typical2=up(q['all']), typicalBust=dn(q['all'])); c.update(new); print(p, was, new)
    for k, v in new.items(): tot[k] += v
rec = dict(target2=sum(e[k][3] for e in M['record'] for k in ('target_early', 'target_mid')), targetBust=sum(e[k][4] for e in M['record'] for k in ('target_early', 'target_mid')), avoid2=sum(e[k][3] for e in M['record'] for k in ('avoid_early', 'avoid_mid')), avoidBust=sum(e[k][4] for e in M['record'] for k in ('avoid_early', 'avoid_mid')), typical2=sum(e['typical'][2] for e in M['record']), typicalBust=sum(e['typical'][3] for e in M['record']))
print('all four', tot, '| the record', rec)
if tot != rec: raise SystemExit('the positions don\'t add up to the record')
if '--write' in sys.argv: open(PATH, 'w').write(json.dumps(D, separators=(',', ':'), ensure_ascii=False) + '\n'); print('written')
