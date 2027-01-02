"""The draft guide's weekly editions: from the middle of July the calls and the lists come out once a week, dated, and are
never changed afterwards. Prices, injury tags and teams go on moving every morning (build_preseason.py); a call moves only
with an edition, so the guide can say what changed, when and why, and every edition can be graded after the season.

  data/preseason/editions/{season}.json   {season, fields, words, dates, editions: [{no, due, built, experts, basis, fit, last, p}]}
    dates     every edition's day, so the page can say when the next one comes
    fit       the season whose fit the calls are from (the newest there was, build_preseason.newest_fit)
    p         one row a player drafted in the top MAX_ADP, in the order of `fields`. reasons: places in `words`.
              moves: what each thing that changed since the edition before did to him on its own (moves(), below), or null
              experts: which way the experts moved him since then (way(), below). Their ranks and places are never in the file: the repo is
              public (the owner, January 1, 2027). What the edition before was made with is read again when it's needed (build_preseason.fp_on)

The lists aren't in the file: which rounds a pick falls in depends on the league, so the page works them out from an
edition's own numbers (assets/js/engines/editions.js).

An edition stays as it came out, so it comes out only from a whole morning's board (short(), below); a short one shows red
and the next morning tries again. A new fit in the middle of the summer is fine, new signals too: the page says every call
moved. The file's columns (`fields`) can't change before kickoff.

build_preseason.py calls update() after each good board. Nothing here fetches anything.
"""
import json, os, sys
from datetime import date, timedelta
sys.path.insert(0, os.path.dirname(__file__))
from preseason import MAXADP, add_places, predict, odds

FIRST = (7, 15)     # month, day. The owner, Dec 30 2026: "start having the website update weekly starting in the middle of July"
WEEKDAY = 5         # Saturday (Monday is 0). Judgement: FantasyPros' weekly ranks reach us on Fridays (June 19 to September 11, 2026,
                    # between 02:00 and 11:20 UTC, some after our own morning build), and most drafts are on weekends
FRESH = 7           # days: an edition waits for expert ranks no older than this on its day (judgement: they come weekly)
WAIT = 2            # days it waits for them, then comes out with the ones there are, and says so (judgement). The last one never waits: two
                    # days later the season has started
MAX_ADP = 300       # players an edition keeps: as many as the expert places are counted among (preseason.add_places)
# What a whole morning needs (judgement, each under the least seen; counts by ~/guide_lab/weekly/floors.py, December 30 2026):
MIN_PLAYERS = 150   # players in the top MAXADP: 165 to 173 at the kickoffs of 2020 to 2026, 179 in December 2026 for 2027
KEEP = 0.9          # share of last week's top MAXADP still on the board (all 179 were, three snapshots running), of the top MAXADP
                    # with an expert place when there are expert ranks (99% and up), and of the ones who aren't rookies with a last
                    # season (96% and up)
FIELDS = ('id', 'name', 'pos', 'team', 'adp', 'adp_sf', 'call', 'beat', 'beat2', 'flop', 'start', 'inj', 'experts', 'price_place', 'reasons', 'moves')


def kickoff(season):
    """The Thursday after Labor Day, as build_preseason.kickoff."""
    d = date(season, 9, 1); return d + timedelta(days=(7 - d.weekday()) % 7 + 3)

def dates(season):
    """Every edition's day: the Saturdays from the middle of July on, and a last one the day before the season's first
    game (Wednesday: in 2012 and 2026 that was already game day, so the morning's build still comes first)."""
    d = date(season, *FIRST); d += timedelta(days=(WEEKDAY - d.weekday()) % 7); last = kickoff(season) - timedelta(days=1); out = []
    while d < last: out.append(d.isoformat()); d += timedelta(days=7)
    return out + [last.isoformat()]

def due(season, today, have, experts=None):
    """The day of the edition to bring out today, or None. have: the editions already out. experts: the date of the expert
    ranks in today's calls. One that was missed for a whole week is skipped, never made up afterwards."""
    past = [d for d in dates(season) if d <= today]
    if not past or today > kickoff(season).isoformat() or any(e['due'] >= past[-1] for e in have): return None
    if past[-1] == dates(season)[-1]: return past[-1]
    day = date.fromisoformat(past[-1]); old = experts is None or (day - date.fromisoformat(experts)).days > FRESH
    return None if old and (date.fromisoformat(today) - day).days < WAIT else past[-1]

def short(rows, before=(), experts=None):
    """What this morning's board is missing, in words, or None. before: ids of the players who were in the top MAXADP of last week's
    board: a measure that rolls on, so men who leave for good hold the editions up a week at most."""
    top = [r for r in rows if r['adp'] <= MAXADP]; here = {r['id'] for r in rows}; vets = [r for r in top if (r.get('yexp') or 0) > 0]
    if len(top) < MIN_PLAYERS: return f'{len(top)} players in the top {MAXADP}, {MIN_PLAYERS} is the least'
    lost = [i for i in before if i not in here]
    if len(lost) > (1 - KEEP) * len(before): return f"{len(lost)} of the {len(before)} players in last week's top {MAXADP} are gone"
    if experts and sum(1 for r in top if r.get('expert_place')) < KEEP * len(top): return 'the expert ranks cover too few players'
    if sum(1 for r in vets if r.get('prev')) < KEEP * len(vets): return 'too few players have their last season'
    return None

def moves(r, was, model, coef):
    """What each thing that changed since the edition before (was: his row in it, by field, with places_then's) did to him on its own, everything
    else as it was then: [his call by the experts' place, by a new team, by his price, and the same three for his odds of
    starting], in points a week and as a share. None when he had or has no call. These are today's fit's numbers; they need
    not add up to the whole change, because two things that move together can do more or less than each alone."""
    if not was or was['adp'] > MAXADP or r['adp'] > MAXADP: return None
    then = dict(r, adp=was['adp'], adp_place=was['price_place'], expert_place=was['experts_place'], team=was['team'])
    ranked = bool(then['expert_place'] and r.get('expert_place'))      # the two places come and go together; coming or going is the experts' doing
    each = [('expert_place',) if ranked else ('expert_place', 'adp_place'), ('team',), ('adp', 'adp_place') if ranked else ('adp',)]
    def score(q): call = predict(q, model)[0]; return call, odds(q['pos'], q['adp'], call, coef)['start']
    at, one = score(then), [score(dict(then, **{k: r.get(k) for k in ks})) for ks in each]
    return [round(x[i] - at[i], 5) for i in (0, 1) for x in one]

def places_then(rows, snap):
    """{id: (his place by the experts, by price)} in an edition that is out: its own rows ({id: row by field}) with the experts' list it was made with."""
    p = (snap or {}).get('p') or {}; return {r['id']: (r['expert_place'], r['adp_place']) for r in add_places([dict(id=i, pos=r['pos'], adp=r['adp'], ecr=p.get(i, [None])[0]) for i, r in rows.items()])}

def way(a, b):
    """Which way the experts moved him, from place a to place b: 1 up, -1 down, 0 nowhere, 2 they rank him now, -2 they no longer do; None when they never did."""
    return None if not a and not b else 2 if not a else -2 if not b else (a > b) - (a < b)

def make(no, day, built, rows, entries, model, coef, words, experts=None, basis=None, last=False, fit=None, was=None):
    """One edition. rows: build_board's rows (with the places add_places gave them); entries: the same players as they are on
    the board. words: the file's list of reasons, added to when a new one turns up. was: the edition before, {id: his row by field, with places_then's two}."""
    at = {r['id']: r for r in rows}; p = []
    for e in entries:
        if e['adp'] > MAX_ADP: continue
        r = at[e['id']]
        for w in e['reasons']:
            if w not in words: words.append(w)
        then = (was or {}).get(r['id'])
        row = dict(e, inj=e.get('inj'), experts=way(then['experts_place'], r.get('expert_place')) if then else None, price_place=r.get('adp_place'), reasons=[words.index(w) for w in e['reasons']],
                   moves=moves(r, then, model, coef))
        p.append([row.get(f) for f in FIELDS])
    return dict(no=no, due=day, built=built, experts=experts, basis=basis, fit=fit, last=last, p=p)

def update(root, season, built, rows, entries, model, coef, experts=None, basis=None, fit=None, before=(), list_of=None):
    """Adds today's edition to the season's file if one is due. The ones already out are written back as they were read.
    before: the ids in the top MAXADP of last week's board. list_of(day): the experts' list of that day, read again. Can't it be, the edition
    waits as it does for a fresh list (WAIT); then it comes out without what each thing did, and the page says only how his call moved."""
    path = os.path.join(root, f'data/preseason/editions/{season}.json')
    f = json.load(open(path)) if os.path.exists(path) else dict(season=season, fields=list(FIELDS), words=[], dates=dates(season), editions=[])
    day = due(season, built[:10], f['editions'], experts)
    if not day: return None
    if f['fields'] != list(FIELDS): raise ValueError(f"{path}: its columns are not today's; the editions already out would be read wrong. Go back to the columns they were written in")
    gap = short(rows, before, experts)
    if gap: raise ValueError(f'the edition for {day} waits for a whole board: {gap}')
    was = {p[0]: dict(zip(FIELDS, p)) for p in f['editions'][-1]['p']} if f['editions'] else None; of = was and f['editions'][-1]['experts']
    if was:
        snap = list_of(of) if of and list_of else None
        if of and not snap:
            if day != f['dates'][-1] and (date.fromisoformat(built[:10]) - date.fromisoformat(day)).days < WAIT: raise ValueError(f"the edition for {day} waits: the experts' list of {of} can't be read again")
            was = None
        else:
            at = places_then(was, snap); was = {i: dict(r, experts_place=at[i][0], price_place=at[i][1]) for i, r in was.items()}
    e = make(len(f['editions']) + 1, day, built, rows, entries, model, coef, f['words'], experts, basis, last=day == f['dates'][-1], fit=fit, was=was); f['editions'].append(e)
    os.makedirs(os.path.dirname(path), exist_ok=True); tmp = path + '.new'
    with open(tmp, 'w') as o: json.dump(f, o, separators=(',', ':'))
    os.replace(tmp, path); return e
