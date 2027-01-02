"""The draft guide's weekly editions: python3 tests/preseason/test_editions.py"""
import contextlib, copy, io, json, os, shutil, sys, tempfile
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', '..', 'scripts', 'preseason'))
import build_preseason as bp, editions as E
from preseason import add_places, board_entry

passed, failed = 0, []
def ok(c, name):
    global passed
    if c: passed += 1
    else: failed.append(name)
M = json.load(open(os.path.join(bp.ROOT, 'data/preseason_model.json'))); model, coef = M['models']['2027'], M['odds']['2027']

# ---------- when they come out ----------
ok(E.dates(2027) == ['2027-07-17', '2027-07-24', '2027-07-31', '2027-08-07', '2027-08-14', '2027-08-21', '2027-08-28', '2027-09-04', '2027-09-08'], '2027: Saturdays from July 17, and the day before the first game')
for y in range(2020, 2041):
    d = E.dates(y); ok('07-15' <= d[0][5:] <= '07-21' and all(E.date.fromisoformat(x).weekday() == 5 for x in d[:-1]) and d == sorted(set(d)) and (bp.kickoff(y) - E.date.fromisoformat(d[-1])).days == 1, f'{y}: first in the middle of July, Saturdays, last the day before the season')
ok(all(E.kickoff(y) == bp.kickoff(y) for y in range(2010, 2040)), 'the same kickoff as the board')
out = lambda *d: [dict(due=x) for x in d]
for today, have, experts, want, name in [
    ('2027-07-16', [], '2027-07-16', None, 'the day before the first'), ('2027-07-17', [], '2027-07-16', '2027-07-17', 'the first'),
    ('2027-07-17', out('2027-07-17'), '2027-07-16', None, 'out already: a second build that day adds nothing'), ('2027-07-20', out('2027-07-17'), '2027-07-16', None, 'between two'),
    ('2027-07-26', out('2027-07-17'), '2027-07-23', '2027-07-24', 'Saturday and Sunday failed: Monday brings it out'), ('2027-08-02', out('2027-07-17'), '2027-07-30', '2027-07-31', 'a whole week missed is skipped'),
    ('2027-07-24', out('2027-07-17'), '2027-07-16', None, "Friday's ranks didn't come: wait"), ('2027-07-25', out('2027-07-17'), '2027-07-16', None, 'wait a second day'),
    ('2027-07-26', out('2027-07-17'), '2027-07-16', '2027-07-24', 'then come out with the old ones'), ('2027-07-17', [], None, None, 'no ranks at all: wait'), ('2027-07-19', [], None, '2027-07-17', 'then come out without'),
    ('2027-07-24', out('2027-07-17'), '2027-07-17', '2027-07-24', 'ranks a week old will do'),
    ('2027-09-08', out('2027-09-04'), '2027-09-03', '2027-09-08', 'the last, with the ranks of the Friday before'), ('2027-09-09', out('2027-09-04'), '2027-09-03', '2027-09-08', 'the last, a day late'), ('2027-09-10', out('2027-09-04'), '2027-09-03', None, 'the season has started'),
    ('2027-09-08', out('2027-09-04'), '2027-08-27', '2027-09-08', "the last doesn't wait for ranks that didn't come"), ('2027-09-09', out('2027-09-04'), None, '2027-09-08', 'nor the day after, with none at all'),
    ('2027-03-01', [], None, None, 'spring')]:
    ok(E.due(2027, today, have, experts) == want, name)
i = E.date(2027, 6, 1); have = []
while i < E.date(2027, 10, 1):      # a whole summer of mornings, ranks every Friday but one
    t = i.isoformat(); fri = [(i - E.timedelta(days=k)).isoformat() for k in range(0, 21) if (i - E.timedelta(days=k)).weekday() == 4 and (i - E.timedelta(days=k)).isoformat() != '2027-08-13']; d = E.due(2027, t, have, fri[0])
    if d: have.append(dict(due=d, on=t))
    i += E.timedelta(days=1)
ok([h['due'] for h in have] == E.dates(2027) and [h['on'] for h in have if h['on'] != h['due']] == ['2027-08-16'], 'a summer: nine editions, the one whose ranks were missing two days late')

# ---------- what one holds ----------
def players(shift=0, n=60, step=6.1):
    rows = []
    for k in range(n):
        pos = ('QB', 'RB', 'WR', 'TE')[k % 4]; prev = dict(g=14 + k % 4, games=17, fp=150.0 + k, l6=10 + k % 7, tsh_avg=.1 + (k % 9) / 60, rec=30 + k, tgt=60 + k, team_last='DET', ptd=20 if pos == 'QB' else 0, att=400 if pos == 'QB' else 0, ry=100, rtd=2, cfd=30, rt=400, cy=500, ctd=4)
        rows.append(dict(id=str(k), name=f'P{k}', pos=pos, team='DET' if k % 5 else None, adp=round(1 + k * step, 1), adp_sf=None, season=2027, prev=None if k % 11 == 10 else prev, yexp=0 if k % 11 == 10 else 3, ecr=1.0 + (k * 7 + shift) % n, age=25, routes_unpublished=False, inj='IR' if k == 8 else None))
    add_places(rows); ent = []
    for r in rows:
        e = board_entry(r, model, coef)
        if r['inj']: e['inj'] = r['inj']
        ent.append(e)
    return rows, ent
rows, ent = players(); words = ['kept from before ▲']; ed = E.make(3, '2027-07-31', '2027-07-31T09:30:00Z', rows, ent, model, coef, words, '2027-07-30', dict(model='a', experts=True, routes=True)); got = [dict(zip(E.FIELDS, p)) for p in ed['p']]; by = {e['id']: e for e in ent}
ok(len(got) == sum(e['adp'] <= E.MAX_ADP for e in ent) < len(ent), 'drafted in the top 300 only')
ok(all(all(g[k] == by[g['id']].get(k) for k in ('name', 'pos', 'team', 'adp', 'adp_sf', 'call', 'beat', 'beat2', 'flop', 'start', 'inj')) and [words[i] for i in g['reasons']] == by[g['id']]['reasons'] for g in got), "every number and reason is the board's, to the last decimal")
# what moved each man since the edition before: worked out here through board_entry, one thing changed at a time
old_rows, old_ent = players(shift=5); two = copy.deepcopy(old_rows)
for i, r in enumerate(two):
    if i % 3 == 0: r['adp'] = round(max(1, r['adp'] * (1 + (i % 7 - 3) / 40)), 1)
    if i % 4 == 0: r['team'] = 'KC' if r['team'] == 'DET' else 'DET'
    if i % 5 == 0: r['ecr'] = 1.0 + (i * 7 + 11) % 60
two[31]['adp'], old_rows[33]['adp'] = 205.0, 206.0; two[6]['ecr'] = None; two[9]['ecr'] = None; old_rows[9]['ecr'] = None; old_rows[13]['ecr'] = None; two.append(dict(two[2], id='new')); add_places(old_rows); add_places(two); old_ent = [board_entry(r, model, coef) for r in old_rows]
one = E.make(1, 'a', 'a', old_rows, old_ent, model, coef, []); file1 = {p[0]: dict(zip(E.FIELDS, p)) for p in one['p']}; list1 = dict(date='a', p={r['id']: [r['ecr'], 1.0] for r in old_rows if r['ecr']})
# the experts' places aren't in the file: the edition before gets them back from the list it was made with
def given(rows_, snap): at = E.places_then(rows_, snap); return {i: dict(r, experts_place=at[i][0], price_place=at[i][1]) for i, r in rows_.items()}
was = given(file1, list1); ok(all(was[r['id']]['experts_place'] == r['expert_place'] and was[r['id']]['price_place'] == r['adp_place'] == file1[r['id']]['price_place'] for r in old_rows if r['id'] in was) and sum(v['experts_place'] is None for v in was.values()) == 2, 'the edition before read again: every place as it was, from its own rows and its list')
ok(all(v['experts_place'] is None for v in given(file1, None).values()), 'and none without the list'); e2 = E.make(2, 'b', 'b', two, [board_entry(r, model, coef) for r in two], model, coef, [], was=was); now = {p[0]: dict(zip(E.FIELDS, p)) for p in e2['p']}
ok(all(p[E.FIELDS.index('moves')] is None for p in one['p']) and now['new']['moves'] is None and all((g['moves'] is None) == (i == 'new' or g['adp'] > 200 or was[i]['adp'] > 200) for i, g in now.items()), 'what moved him: nothing in the first edition, for a new man, or outside the top 200')
bad, moved = [], [0] * 6
for r, o in zip(two, old_rows):
    m = now.get(r['id'], {}).get('moves')
    if not m: continue
    at = board_entry(o, model, coef); both = r['expert_place'] and o['expert_place']
    for k, ch in enumerate([dict(expert_place=r['expert_place'], **({} if both else dict(adp_place=r['adp_place']))), dict(team=r['team']), dict(adp=r['adp'], **(dict(adp_place=r['adp_place']) if both else {}))]):
        x = board_entry(dict(o, **ch), model, coef); moved[k] += abs(m[k]) > .001; moved[k + 3] += abs(m[k + 3]) > .0001
        if abs(x['call'] - at['call'] - m[k]) > 2e-5 or abs(x['start'] - at['start'] - m[k + 3]) > 2e-5: bad.append((r['id'], k))
ok(not bad and min(moved) >= 4, f'each number is what that one thing does alone, to his call and to his odds of starting: {bad[:4]} {moved}')
ok(all(now[r['id']]['moves'][k] == 0 for r, o in zip(two, old_rows) for k, same in enumerate([r['expert_place'] == o['expert_place'], r['team'] == o['team'], r['adp'] == o['adp'] and r['adp_place'] == o['adp_place']]) if same and now.get(r['id'], {}).get('moves')), 'and nothing for what stood still')
ok(words[0] == 'kept from before ▲' and len(set(words)) == len(words), 'new reasons are added at the end, none twice')
ok([g['id'] for g in got if g['inj']] == ['8'] and got[0]['price_place'] == 1, 'a tag and the place by price are kept')
ok([E.way(*x) for x in ((5, 2), (2, 5), (3, 3), (None, 4), (4, None), (None, None), (1, 1), (2, 1))] == [1, -1, 0, 2, -2, None, 0, 1], 'which way the experts moved him')
ok({i: g['experts'] for i, g in now.items()} == {r['id']: E.way(was[r['id']]['experts_place'], r['expert_place']) if r['id'] in was else None for r in two if r['adp'] <= 300} and {1, -1, 0, 2, -2, None} == {g['experts'] for g in now.values()} and all(v['experts'] is None for v in file1.values()), 'each man has it in the second edition, all six kinds are there, and nobody in the first')

ok(all(g['price_place'] == r.get('adp_place') for g, r in zip(got, rows)) and not any('expert' in k and k != 'experts' for g in got for k in g) and ed['due'] == '2027-07-31', "the place by price in its column, the experts' place in none")

# ---------- a morning that isn't whole ----------
full, _ = players(n=200, step=1.2); ids = [r['id'] for r in full if r['adp'] <= 200]
ok(E.short(full, ids, '2027-07-16') is None and E.short(full) is None, 'a whole morning')
for name, r, before, experts, says in [('nobody', [], ids, '2027-07-16', '0 players'), ('149 in the top 200', full[:149], (), None, '149 players'), ('11 in 100 of last time gone', full, ids + [f'x{i}' for i in range(25)], None, '25 of the'),
    ('ranks for a few', [dict(r, expert_place=r['expert_place'] if i < 6 else None) for i, r in enumerate(full)], ids, '2027-07-16', 'expert ranks cover'), ('last season gone', [dict(r, prev=None) if i % 5 == 0 else r for i, r in enumerate(full)], ids, None, 'last season')]:
    ok(says in (E.short(r, before, experts) or ''), f'{name}: {E.short(r, before, experts)}')
ok(E.short(full[:150]) is None and E.short(full, ids + ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k']) is None, 'just enough is enough')
ok(E.short([dict(r, adp=230.0) if int(r['id']) >= 145 else r for r in full] + [dict(r, id=f"n{r['id']}") for r in full[:20]], ids) is None, 'men who fell out of the top 200 are still on the board')
ok(E.short([dict(r, prev=None, yexp=0) if int(r['id']) % 4 == 0 else r for r in full], ids) is None, 'a rookie has no last season, and needs none')
ok(E.short([dict(r, expert_place=None) for r in full], ids, None) is None, "no ranks this week: that alone isn't short")

# ---------- the file: added to, never changed ----------
big = lambda shift=0: players(shift, 200, 1.05)
rows, ent = big(); tmp = tempfile.mkdtemp(); asked = []; lists = {}
def keep_list(day, rs): lists[day] = dict(date=day, p={r['id']: [r['ecr'], 1.0] for r in rs}); return rs
def list_of(day): asked.append(day); return lists.get(day)
try:
    path = os.path.join(tmp, 'data/preseason/editions/2027.json'); basis = dict(model='a', experts=True, routes=True)
    ok(E.update(tmp, 2027, '2027-07-12T09:30:00Z', rows, ent, model, coef, '2027-07-09', basis) is None and not os.path.exists(path), 'before the first: no file')
    a = E.update(tmp, 2027, '2027-07-17T09:30:00Z', keep_list('2027-07-16', rows), ent, model, coef, '2027-07-16', basis, list_of=list_of); one = open(path).read(); f1 = json.loads(one)
    ok(a['no'] == 1 and f1['dates'] == E.dates(2027) and f1['fields'] == list(E.FIELDS) and not a['last'], 'the first makes the file')
    ok(E.update(tmp, 2027, '2027-07-17T17:00:00Z', *big(9), model, coef, '2027-07-16', basis) is None and open(path).read() == one, 'the same day again: not a byte moves')
    was_ = open(path).read(); lost = lambda when, get=lambda d: None: E.update(tmp, 2027, when, *big(9), model, coef, '2027-07-23', basis, list_of=get)
    try: lost('2027-07-25T09:30:00Z'); said = ''
    except ValueError as x: said = str(x)
    ok("waits: the experts' list of 2027-07-16 can't be read again" in said and open(path).read() == was_, "last week's list can't be read again: the edition waits, nothing written")
    late = lost('2027-07-26T09:30:00Z'); ok(late['no'] == 2 and late['due'] == '2027-07-24' and all(p[E.FIELDS.index(k)] is None for p in late['p'] for k in ('moves', 'experts')), 'two days on it comes out without what moved each man'); open(path, 'w').write(was_)
    keep_list('2027-07-23', big(9)[0]); asked.clear(); b = E.update(tmp, 2027, '2027-07-24T09:30:00Z', *big(9), model, coef, '2027-07-23', basis, list_of=list_of); f2 = json.load(open(path)); ok(asked == ['2027-07-16'], f'it asks for one list, the one the edition before was made with: {asked}')
    prev = given({p[0]: dict(zip(E.FIELDS, p)) for p in f1['editions'][0]['p']}, lists['2027-07-16']); ok(all(p[E.FIELDS.index('moves')] is None for p in f1['editions'][0]['p']) and {p[0]: p[E.FIELDS.index('moves')] for p in b['p']} == {r['id']: E.moves(r, prev[r['id']], model, coef) for r in big(9)[0] if r['adp'] <= 300} and any(any(p[E.FIELDS.index('moves')] or []) for p in b['p']), 'what moved each man, since the one before')
    ok(b['no'] == 2 and f2['editions'][0] == f1['editions'][0] and f2['words'][:len(f1['words'])] == f1['words'] and f2['editions'][1]['p'] != f1['editions'][0]['p'], 'the next is added; the one before is as it was, its reasons still the same words')
    c = E.update(tmp, 2027, '2027-09-08T09:30:00Z', *big(4), model, coef, '2027-09-03', basis, list_of=list_of); prev = given({p[0]: dict(zip(E.FIELDS, p)) for p in b['p']}, lists['2027-07-23']); ok({p[0]: p[E.FIELDS.index('moves')] for p in c['p']} == {r['id']: E.moves(r, prev[r['id']], model, coef) for r in big(4)[0] if r['adp'] <= 300}, 'the third is measured from the second, not the first'); ok(c['last'] and c['no'] == 3 and json.load(open(path))['editions'][:2] == f2['editions'], 'the last one says so; missed weeks leave no hole in the numbers')
    was = open(path).read(); bad = json.loads(was); bad['fields'] = bad['fields'][:-1]; json.dump(bad, open(path, 'w')); keep = open(path).read(); os.environ.pop('X', None)
    try: json.loads(keep)['editions'].pop(); E.update(tmp, 2027, '2027-09-09T09:30:00Z', rows, ent, model, coef, '2027-09-03', basis); stopped = False
    except ValueError: stopped = True
    ok(not stopped and open(path).read() == keep, 'nothing due: an odd file is left alone')
    bad['editions'].pop(); json.dump(bad, open(path, 'w')); keep = open(path).read()
    try: E.update(tmp, 2027, '2027-09-08T09:30:00Z', rows, ent, model, coef, '2027-09-03', basis); stopped = False
    except ValueError: stopped = True
    ok(stopped and open(path).read() == keep and not os.path.exists(path + '.new'), 'other columns than today\'s: it stops before writing')
    bad = json.loads(was); bad['editions'].pop(); json.dump(bad, open(path, 'w')); keep = open(path).read(); less = [r for r in rows if int(r['id']) % 7]      # 1 in 7 of them gone
    try: E.update(tmp, 2027, '2027-09-08T09:30:00Z', less, [e for e in ent if int(e['id']) % 7], model, coef, '2027-09-03', basis, before=[r['id'] for r in rows if r['adp'] <= 200]); said = ''
    except ValueError as x: said = str(x)
    ok('waits for a whole board' in said and open(path).read() == keep, "a short morning is measured against last week's board, and nothing is written")
    d = E.update(tmp, 2027, '2027-09-09T09:30:00Z', rows, ent, model, coef, '2027-09-03', basis, 2027); ok(d['due'] == '2027-09-08' and d['built'][:10] == '2027-09-09' and d['last'] and d['fit'] == 2027, 'the next morning is whole: it comes out under its own day, with the season its fit is from')
    open(path, 'w').write(json.dumps(dict(f2, editions=f2['editions'][:2]))); z = E.update(tmp, 2027, '2027-09-08T09:30:00Z', *big(4), model, coef, '2027-09-03', basis, list_of=lambda d: None); ok(z['last'] and all(p[E.FIELDS.index('moves')] is None for p in z['p']), 'the last one never waits for an old list')
    open(path, 'w').write('{"season": 2027, "edit'); 
    try: E.update(tmp, 2027, '2027-09-08T09:30:00Z', rows, ent, model, coef, '2027-09-03', basis); stopped = False
    except ValueError: stopped = True
    ok(stopped and open(path).read() == '{"season": 2027, "edit', 'a broken file is never written over')
finally: shutil.rmtree(tmp)

# ---------- through the daily build ----------
tmp = tempfile.mkdtemp(); keep = (bp.ROOT, bp.adp_for, bp.get_json, bp.season_totals, bp.fp_on)
try:
    os.makedirs(os.path.join(tmp, 'data/stats')); json.dump(dict(players={}), open(os.path.join(tmp, 'data/stats/2026.json'), 'w')); json.dump(dict(fields=['gsis'], p={}), open(os.path.join(tmp, 'data/players.json'), 'w'))
    rows, _ = players(n=240, step=1.1); sl = {r['id']: dict(position=r['pos'], full_name=r['name'], team=r['team'], gsis_id='g' + r['id'], years_exp=3, birth_date='2001-01-01', injury_status='IR' if r['id'] == '4' else None) for r in rows}
    bp.ROOT, bp.adp_for, bp.get_json, bp.season_totals = tmp, lambda y, pos: [dict(player_id=r['id'], stats=dict(adp_ppr=1 + int(r['id']) * 1.1)) for r in rows] if 'QB' in pos else [], lambda url: sl, lambda d: {'g' + r['id']: r['prev'] for r in rows if r['prev']}
    snap = lambda d, k=0: dict(date=d, p={r['id']: [1.0 + (int(r['id']) * 7 + k) % 240, 1.0] for r in rows}); mdl = dict(models={'2027': model}, odds={'2027': coef}); st = dict(season='2027', season_type='off'); path = os.path.join(tmp, 'data/preseason/editions/2027.json'); err = io.StringIO(); bp.fp_on = snap
    with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(err):
        r = [bp.build_board(2027, '2027-07-16T09:30:00Z', st, mdl, [snap('2027-07-09')]), os.path.exists(path)]
        r += [bp.build_board(2027, '2027-07-17T09:30:00Z', st, mdl, [snap('2027-07-09'), snap('2027-07-16')])]; f = json.load(open(path)); board = json.load(open(os.path.join(tmp, 'data/preseason/2027.json')))
    ok(f['editions'][0]['fit'] == 2027 and f['editions'][0]['basis'] == board['basis'], 'the season the fit is from')
    ok(r == [True, False, True] and len(f['editions']) == 1 and f['editions'][0]['experts'] == '2027-07-16', 'the build brings it out on its day, with the newest ranks')
    e = [dict(zip(f['fields'], p)) for p in f['editions'][0]['p']]; ok({x['id']: x['call'] for x in e} == {p['id']: p['call'] for p in board['players'] if p['adp'] <= 300} and not any(x['inj'] for x in e), "the same calls as that morning's board; no injury tags in July")
    with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(err):
        r = bp.build_board(2027, '2027-08-07T09:30:00Z', st, mdl, [snap('2027-07-16')]); n = len(json.load(open(path))['editions'])      # ranks three weeks old: not in the calls (FP_MAX_AGE), so it waits
        r2 = bp.build_board(2027, '2027-08-09T09:30:00Z', st, mdl, [snap('2027-07-16')]); f = json.load(open(path))
    ok(r is True and n == 1 and r2 is True and len(f['editions']) == 2 and f['editions'][1]['experts'] is None and f['editions'][1]['basis']['experts'] is False, 'no fresh ranks: two days of waiting, then out without them, and it says so')
    ok([p[0] for p in f['editions'][1]['p'] if p[E.FIELDS.index('inj')]] == ['4'], 'injury tags from August on')
    # bad answers on an edition's day: no edition, red, the board of the day before kept where it is the one that would suffer; the next good morning brings the edition out
    good = (bp.adp_for, bp.get_json, sl); keep_file, day = open(path).read(), json.load(open(os.path.join(tmp, 'data/preseason/2027.json')))
    def morning(when, fp='2027-08-13', **k):
        for a, b in k.items(): setattr(bp, a, b)
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(err): r = bp.build_board(2027, when, st, mdl, [snap(fp)])
        bp.adp_for, bp.get_json = good[:2]; return r
    ok(morning('2027-08-14T09:30:00Z', get_json=lambda url: {}) is False and open(path).read() == keep_file and json.load(open(os.path.join(tmp, 'data/preseason/2027.json')))['built'] == day['built'], "Sleeper's player list comes back empty: yesterday's board stays, no edition")
    ok(morning('2027-08-14T10:30:00Z', get_json=lambda url: dict(list(sl.items())[:170])) is False and open(path).read() == keep_file, 'or cut short')
    ok(morning('2027-08-14T11:30:00Z', adp_for=lambda y, pos: good[0](y, pos)[25:]) is False and open(path).read() == keep_file and 'waits for a whole board' in err.getvalue(), '25 of the 182 men in the top 200 missing: no edition')
    ok(morning('2027-08-15T09:30:00Z') is True and [x['due'] for x in json.load(open(path))['editions']][-1] == '2027-08-14', "the next morning is whole: out, under Saturday's date")
    import shutil as _s; first = tempfile.mkdtemp(); root = bp.ROOT; _s.copytree(os.path.join(tmp, 'data'), os.path.join(first, 'data'), ignore=_s.ignore_patterns('editions', 'history')); bp.ROOT = first
    ok(morning('2027-07-10T09:30:00Z', '2027-07-09') is True and morning('2027-07-17T09:30:00Z', '2027-07-16', adp_for=lambda y, pos: good[0](y, pos)[25:]) is False and not os.path.exists(os.path.join(first, 'data/preseason/editions/2027.json')), "the first edition is measured against last week's board")
    bp.ROOT = root; _s.rmtree(first)
    open(path, 'w').write('broken'); os.remove(os.path.join(tmp, 'data/preseason/2027.json'))
    with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(err): r = bp.build_board(2027, '2027-08-21T09:30:00Z', st, mdl, [snap('2027-08-20')])
    ok(r is False and open(path).read() == 'broken' and os.path.exists(os.path.join(tmp, 'data/preseason/2027.json')) and 'no edition' in err.getvalue(), "an edition that can't be written: the board still comes out, and the run shows red")
finally: bp.ROOT, bp.adp_for, bp.get_json, bp.season_totals, bp.fp_on = keep; shutil.rmtree(tmp)

# ---------- last week's board, which an edition is measured against ----------
tmp = tempfile.mkdtemp(); keep = bp.ROOT
try:
    bp.ROOT = tmp; m = lambda *ids: [dict(id=i, name=i, pos='WR', team='KC', adp=a) for i, a in ids]; go = lambda day, *ids: bp.update_history(2027, m(*ids), day + 'T09:30:00Z', {})
    r = [go('2027-07-11', ('a', 10), ('b', 200), ('c', 201)), go('2027-07-13', ('d', 5)), go('2027-07-17', ('e', 5)), go('2027-07-20', ('f', 5)), go('2027-07-24', ('g', 5))]
    ok(r == [[], ['a', 'b'], ['a', 'b'], ['e'], ['e']], f'the top 200 of the newest board from an earlier week: {r}')
    # men who leave for good hold the editions up until the week turns, not for the summer
    full, _ = players(n=240, step=.9); left = [r for r in full if int(r['id']) >= 30]; on = lambda day, rows: bp.update_history(2028, [dict(id=r['id'], name='', pos='WR', team='', adp=r['adp']) for r in rows], day, {})
    on('2028-07-16', full); ok([bool(E.short(left, on(d, left))) for d in ('2028-07-22', '2028-07-23', '2028-07-24', '2028-07-29')] == [True, True, False, False], 'thirty men gone for good: Saturday and Sunday wait, Monday comes out')
finally: bp.ROOT = keep; shutil.rmtree(tmp)

# ---------- a thin file of ranks ----------
tmp = tempfile.mkdtemp(); keep = (bp.ROOT, bp.get_text, bp.get_json)
try:
    bp.ROOT = tmp; os.makedirs(os.path.join(tmp, 'data/preseason')); fp = os.path.join(tmp, 'data/preseason/fp_history.json')
    csvs = lambda n, d: {'db_fpecr_latest.csv': 'ecr_type,fp_page,pos,id,ecr,sd,scrape_date\n' + ''.join(f'ro,/nfl/rankings/ppr-cheatsheets.php,WR,{i},{i},1,{d}\n' for i in range(1, n + 1)), 'db_playerids.csv': 'fantasypros_id,sleeper_id\n' + ''.join(f'{i},s{i}\n' for i in range(1, 500))}
    def fetch(n, d): bp.get_text = lambda url: csvs(n, d)[url.split('/')[-1]]; return bp.read_fp()
    err = io.StringIO()
    with contextlib.redirect_stderr(err): (one, n1, f1_), (two, n2, f2_), (three, n3, f3_) = fetch(400, '2027-07-09'), fetch(6, '2027-07-16'), fetch(299, '2027-07-20'); last, n4, f4_ = fetch(300, '2027-07-23')
    ok([h['date'] for h in one] == ['2027-07-09'] and two == three == [] and '6 players' in err.getvalue() and [h['date'] for h in last] == ['2027-07-23'] and [f1_, f2_, f3_, f4_] == [False, True, True, False], 'ranks for six players are left out, as if the download had failed')
    ok(not os.path.exists(fp) and not os.listdir(os.path.join(tmp, 'data/preseason')), 'and not one rank is written anywhere')
    ok([(n['date'], len(n['p']), n['lost']) for n in (n1, n2, n3, n4)] == [('2027-07-09', 400, 0), ('2027-07-16', 6, 0), ('2027-07-20', 299, 0), ('2027-07-23', 300, 0)], "next season's list (next_season.py) gets every read, thin ones too: it has a floor of its own")
    # a short id file (Fable, Dec 31: dropping `lost=` in read_fp (update_fp then) passed every test): six of the page's first hundred without a Sleeper id, counted there and refused by next season's guard; five is the most it takes
    import next_season as NS
    def lose(k): bp.get_text = lambda url: csvs(400, '2027-02-05')[url.split('/')[-1]] if 'playerids' not in url else 'fantasypros_id,sleeper_id\n' + ''.join(f'{i},{"NA" if i <= k else f"s{i}"}\n' for i in range(1, 500)); return bp.read_fp()[1]
    five, six, doc, mine = lose(5), lose(6), dict(places={}), [f's{i}' for i in range(1, 401)]
    ok((five['lost'], six['lost']) == (5, 6) and NS.with_list(doc, five, 2027, mine)['own']['season'] == 2027 and NS.with_list(doc, six, 2027, mine) is None, f"a short id file is counted and next season's list waits: {five['lost']}, {six['lost']}")
    bp.get_text = lambda url: (_ for _ in ()).throw(OSError('down'))
    with contextlib.redirect_stderr(io.StringIO()): ok(bp.read_fp() == ([], None, True), 'nothing read: nothing for it')
    # an edition's list read again out of the public file's own history
    api = []; bp.get_json = lambda url: api.append(url) or [dict(sha='abc')]
    def at(day, n=400): bp.get_text = lambda url: csvs(n, day)[url.split('/')[-1]] if 'playerids' in url or '/abc/' in url else ''; return bp.fp_on('2027-07-16')
    with contextlib.redirect_stderr(io.StringIO()):
        got_ = at('2027-07-16'); ok(got_ and got_['date'] == '2027-07-16' and len(got_['p']) == 400 and 'until=2027-07-16T23:59:59Z' in api[0], "last week's list, by its day")
        ok(at('2027-07-09') is None and at('2027-07-16', 6) is None, 'another day\'s list, or a thin one: none'); bp.get_json = lambda url: []; ok(at('2027-07-16') is None, 'nothing in the history: none')
finally: bp.ROOT, bp.get_text, bp.get_json = keep; shutil.rmtree(tmp)
# ---------- the list of boards says which have editions ----------
tmp = tempfile.mkdtemp(); keep = (bp.ROOT, bp.build_board, bp.get_json, bp.read_fp)
try:
    os.makedirs(os.path.join(tmp, 'data/stats')); os.makedirs(os.path.join(tmp, 'data/preseason/editions'))
    for f, o in [('stats/index.json', dict(seasons=[dict(season=2026, weeks=18)])), ('preseason_model.json', {}), ('preseason/2027.json', dict(kind='upcoming', kdst=[])), ('preseason/2025.json', dict(kind='lookback', kdst=[])), ('preseason/editions/2027.json', {})]: json.dump(o, open(os.path.join(tmp, 'data', f), 'w'))
    bp.ROOT, bp.build_board, bp.get_json, bp.read_fp = tmp, lambda *a: True, lambda url: dict(season='2027', season_type='off'), lambda: ([], None, False)
    with contextlib.redirect_stdout(io.StringIO()): bp.main()
    ok({b['season']: b['editions'] for b in json.load(open(os.path.join(tmp, 'data/preseason/index.json')))['boards']} == {2027: True, 2025: False}, 'index.json says which seasons have editions')
finally: bp.ROOT, bp.build_board, bp.get_json, bp.read_fp = keep; shutil.rmtree(tmp)
print(f'{passed} passed, {len(failed)} failed'); [print('  FAIL', x) for x in failed]; sys.exit(bool(failed))
