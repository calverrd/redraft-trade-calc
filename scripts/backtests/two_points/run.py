"""Adds `beat2` (beats his price by 2+ points a week) to the model on file and to the two boards. Plan: PLAN.md beside this.
Run: python scripts/backtests/two_points/run.py ROWS.pkl [--write]   
ROWS: history.build's answer as it was on Dec 22 2026, when the model on file was fitted: CONSENSUS empty, no Travis Hunter in 2025 (on the board since c717293), Hollywood Brown in 2019 without stats
(found since c0f50a0), and both repos' stats files of that day."""
import json, os, pickle, sys
import numpy as np
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'); sys.path.insert(0, os.path.join(ROOT, 'scripts', 'preseason'))
import fit_model as F, preseason as P
MODEL = f'{ROOT}/data/preseason_model.json'; M = json.load(open(MODEL)); WRITE = '--write' in sys.argv
rows, totals = pickle.load(open(sys.argv[1], 'rb'))
F.mark_starters(rows, totals); ok = F.usable(rows); fitted = [r for r in ok if r['season'] <= F.LAST_FIT]; seasons = range(F.FIRST, F.LAST_FIT + 1); recent = range(F.RECORD_FROM, F.LAST_FIT + 1)
F.set_calls(ok, seasons, lambda y: [r for r in fitted if r['season'] != y], 'left_out'); F.set_calls(ok, recent, lambda y: [r for r in fitted if r['season'] < y], 'earlier'); F.set_calls(rows, [F.TEST], lambda y: fitted, 'left_out')
for r in ok:
    if r['season'] == F.TEST: r['earlier'] = r['left_out']
test = [r for r in ok if r['season'] == F.TEST]
# 1. the file's own numbers first
coef = {str(F.TEST): F.fit_odds(fitted, 'left_out'), '2027': F.fit_odds(fitted + test, 'left_out')}
off = {y: max(abs(a - b) for k in ('beat', 'flop', 'start') for a, b in zip(coef[y][k], M['odds'][y][k])) for y in coef}
lists = {s: F.grade_lists([r for r in ok if r['season'] == s], 'earlier', F.past_odds(ok, s)) for s in [*recent, F.TEST]}
# 2026's lists are counted on the board on file, which has every man's call and result (PLAN.md, the amendment)
B26 = [dict(r, vs_price_ppr=r['vs_price'], earlier=r['call']) for r in json.load(open(f'{ROOT}/data/preseason/2026.json'))['players'] if r.get('beat') is not None and not r.get('out') and r['adp'] <= P.MAXADP]
for r in B26: r.setdefault('starter', False)
lists[F.TEST] = F.grade_lists(B26, 'earlier', F.past_odds(ok, F.TEST))
KEYS = ('target_early', 'avoid_early', 'target_mid', 'avoid_mid'); wrong = [(e['season'], k, e[k][:3], lists[e['season']][k][:3]) for e in M['record'] for k in KEYS if e[k][1:3] != lists[e['season']][k][1:3] or abs(e[k][0] - lists[e['season']][k][0]) > (.03 if e['season'] == F.TEST else 0)]
wrong += [(e['season'], 'typical', e['typical'][:2], lists[e['season']]['typical'][:2]) for e in M['record'] if e['typical'][:2] != lists[e['season']]['typical'][:2]]
far = max(abs(P.odds(r['pos'], r['adp'], r['left_out'], coef[y])[k] - P.odds(r['pos'], r['adp'], r['left_out'], M['odds'][y])[k]) for y in coef for r in ok for k in ('beat', 'flop', 'start'))
print('the widest gap between the two sets of odds, on any man:', round(100 * far, 2), 'points'); print('men fitted', len(fitted), '+ 2026', len(test), '| the file\'s odds fits come back to within', off, '| lists that differ:', wrong)
if far > .005 or wrong: raise SystemExit('not the rows the model was fitted on: nothing written')
# 2. the new odds on seasons left out
said, got, mid, near = [], [], [], []
for s in seasons:
    c = F.fit_odds([r for r in fitted if r['season'] != s], 'left_out')
    for r in fitted:
        if r['season'] == s: o = P.odds(r['pos'], r['adp'], r['left_out'], c); said.append(o['beat2']); got.append(r['vs_price_ppr'] >= P.FLOP); mid.append(1 - o['beat2'] - o['flop']); near.append(abs(r['vs_price_ppr']) < P.FLOP)
p, g = np.array(said), np.array(got); q = np.quantile(p, [0, .1, .3, .7, .9, 1])
check = [[round(100 * float(p[m].mean())), round(100 * float(g[m].mean())), int(m.sum())] for m in ((p >= lo) & (p <= hi) for lo, hi in zip(q[:-1], q[1:]))]
pm, gm = np.array(mid), np.array(near); qm = np.quantile(pm, [0, .1, .3, .7, .9, 1]); print('the middle square, what the two fits leave over (read only, no rule): said -> happened', [[round(100 * float(pm[m].mean())), round(100 * float(gm[m].mean())), int(m.sum())] for m in ((pm >= lo) & (pm <= hi) for lo, hi in zip(qm[:-1], qm[1:]))])
worst = max(abs(a - b) for a, b, _ in check); print('beat2: said -> happened', check, '| worst', worst, '| PASSES' if worst <= 5 else '| NO PASS')
tot = lambda ks: [sum(lists[s][k][i] for s in lists for k in ks) for i in (1, 2, 3, 4)]
for nm, ks in (('Targets', KEYS[0::2]), ('Avoids', KEYS[1::2])):
    b, n, b2, f = tot(ks); print(f'{nm}: {n} men, beat it {b} ({100 * b / n:.1f}%), by 2+ {b2} ({100 * b2 / n:.1f}%), busts {f} ({100 * f / n:.1f}%)')
b, n, b2, f = [sum(lists[s]['typical'][i] for s in lists) for i in range(4)]; print(f'Everyone, rounds 1-10: {n} men, beat it {b} ({100 * b / n:.1f}%), by 2+ {b2} ({100 * b2 / n:.1f}%), busts {f} ({100 * f / n:.1f}%)')
if worst > 5 or not WRITE: raise SystemExit(0)
# 3. into the files: one line each where they were one line
for y in coef: M['odds'][y] = {k: coef[y]['beat2'] if k == 'beat2' else M['odds'][y][k] for k in P.ODDS}
M['odds_check'] = {k: check if k == 'beat2' else M['odds_check'][k] for k in P.ODDS}
for e in M['record']:
    for k in KEYS: e[k] = [*e[k][:3], *lists[e['season']][k][3:]]
    e['typical'] = [*e['typical'][:2], *lists[e['season']]['typical'][2:]]
def put(path, obj, like):
    t = json.dumps(obj, **like); json.loads(t); open(path, 'w').write(t)
was = open(MODEL).read()
def style(text, obj):
    for kw in (dict(separators=(',', ':')), dict(), dict(indent=1), dict(indent=2), dict(separators=(',', ':'), ensure_ascii=False), dict(ensure_ascii=False), dict(indent=1, ensure_ascii=False)):
        for end in ('', '\n'):
            if json.dumps(obj, **kw) + end == text: return kw, end
    raise SystemExit('the file is written in a way I don\'t know')
kw, end = style(was, json.loads(was)); open(MODEL, 'w').write(json.dumps(M, **kw) + end)
for y in ('2026', '2027'):
    path = f'{ROOT}/data/preseason/{y}.json'; t = open(path).read(); B = json.loads(t); kw, end = style(t, json.loads(t)); n = 0; gap = 0
    for i, e in enumerate(B['players']):
        if 'beat' not in e: continue
        call = e['call']
        if e.get('out'):          # a man ruled out before kickoff is filed with no call, his odds are from the call he had: read it back from them
            b = M['odds'][y]['beat']; x = P.odds_features(e['pos'], e['adp'], 0.0); call = (float(np.log(e['beat'] / (1 - e['beat']))) - sum(u * v for u, v in zip(b, x))) / b[1]
        o = P.odds(e['pos'], e['adp'], call, M['odds'][y]); gap = max(gap, abs(o['beat'] - e['beat']), abs(o['flop'] - e['flop'])); n += 1
        B['players'][i] = {k2: v2 for k, v in e.items() for k2, v2 in ([(k, v), ('beat2', round(o['beat2'], 6))] if k == 'beat' else [(k, v)])}
    if gap > 2e-4: raise SystemExit(f'{y}: the board\'s own odds don\'t come back ({gap})')
    open(path, 'w').write(json.dumps(B, **kw) + end); print(y, n, 'men; the board\'s other odds come back to within', round(gap, 7))
