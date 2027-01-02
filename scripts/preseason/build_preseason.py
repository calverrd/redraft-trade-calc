"""Daily: the upcoming season's Pre-Season board, once Sleeper has ADP for it.

  python3 scripts/preseason/build_preseason.py

Board: the coming season's (the one after the last season with games in data/stats/index.json) until Sleeper's /state/nfl
says it has started; then it's left as it was at kickoff and the one after it gets its turn. A look-back is never touched. Until Sleeper has preseason ADP for a season (fewer than
MIN_ADP_PLAYERS drafted players) its file says it's waiting, but a board that already has ADP is never replaced by a
waiting file: a short answer from Sleeper is treated as a hiccup (exit 1, yesterday's board kept). Uses the
model fit for that season in data/preseason_model.json (fit only on earlier seasons) and last season's stats.
Each ready board also adds a weekly snapshot to data/preseason/history/{season}.json (the changes tracker: prices, teams,
who was on which list, and what the calls rested on).
From the middle of July it also brings out the draft guide's weekly edition when one is due (editions.py,
data/preseason/editions/{season}.json): the calls as they stand that day, kept as they are from then on.
Also writes data/preseason/index.json (the seasons the tab can show) and K / DST ADP for each board.
FantasyPros' PPR consensus (DynastyProcess's weekly scrape, db_fpecr_latest.csv; offseason only) is read each morning for
the experts signal (preseason.expert_ranks) and never saved: the repo is public (the owner, January 1, 2027). If the
download fails, a board whose calls have the experts in them stays as it was for up to FP_HOLD days.
Our own order of the coming drafts with that list in it goes into data/preseason/next_season.json for the keeper pages (next_season.py).
"""
import csv, hashlib, io, json, os, sys, urllib.request
from datetime import date, datetime, timedelta, timezone
sys.path.insert(0, os.path.dirname(__file__))
import editions, next_season
from preseason import POS, MAXADP, position_of, norm, season_totals, board_entry, team_code, add_places, expert_ranks, FP_FROM

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
MIN_ADP_PLAYERS = 150   # fewer drafted QB-TE than this = Sleeper's ADP for the season isn't up yet (judgement; 2020-2026 had 263-606)
MATCHED = 0.9           # share of the drafted players Sleeper's own player list must know (judgement; 244 of 245 on December 30 2026)
URL = 'https://api.sleeper.com/projections/nfl/{y}?season_type=regular{pos}&order_by=adp_ppr'

def get_json(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'redraft-trade-calc'}), timeout=60) as r:
        return json.load(r)

def adp_for(y, positions):
    q = ''.join(f'&position%5B%5D={p}' for p in positions)
    return [x for x in get_json(URL.format(y=y, pos=q)) if (x.get('stats') or {}).get('adp_ppr') and x['stats']['adp_ppr'] < 400]

def kdst(y):
    """Kickers and defenses by ADP (no nudge: the backtest only covers QB-TE; draft them in the last two rounds)."""
    out = []
    for x in adp_for(y, ('K', 'DEF')):
        p = x.get('player') or {}; pos = 'DST' if p.get('position') == 'DEF' else p.get('position')
        name = f"{p.get('first_name', '')} {p.get('last_name', '')}".strip() or x['player_id']
        out.append(dict(id=x['player_id'], name=name, pos=pos, team=x.get('team') or p.get('team') or '', adp=round(x['stats']['adp_ppr'], 1)))
    return sorted(out, key=lambda e: e['adp'])

def write(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    json.dump(obj, open(path, 'w'), separators=(',', ':'))

HISTORY_WEEKS = 26   # weekly snapshots kept per board for the changes tracker (judgement: a full offseason)

def newest_fit(fits, target):
    """The season whose fit this board uses: its own, else the newest one before it (until the yearly refit). Never a later
    one: that would have seen the season's results."""
    return max((k for k in fits if int(k) <= target), key=int)

def basis_of(model, coef, experts, unpublished):
    """What the calls rest on: the fit, and the signals that come in partway through the year. When one of these changes,
    every player's call shifts at once, and the changes tracker says so instead of passing it off as player news.
    beat2 stays out: it came later (Jan 1 2027) and no call, list or order hangs on it."""
    coef = {k: v for k, v in coef.items() if k != 'beat2'}
    return dict(model=hashlib.sha1(json.dumps([model, coef], sort_keys=True).encode()).hexdigest()[:8], experts=bool(experts), routes=not unpublished)

def add_snapshot(hist, date, players, keep=HISTORY_WEEKS, basis=None):
    """One snapshot per ISO week, the week's latest build replacing earlier ones, oldest first, at most `keep`. Per player:
    [ADP, team, name, position, call, odds of a starter's points, superflex ADP, out], the last four so the page can work out
    the lists as they stood (null when there's none). basis: basis_of() that day."""
    snap = dict(date=date, basis=basis, p={e['id']: [e['adp'], e.get('team') or '', e['name'], e['pos'], e.get('call'), e.get('start'), e.get('adp_sf'), 1 if e.get('inj') else None] for e in players})
    week = lambda d: datetime.strptime(d, '%Y-%m-%d').isocalendar()[:2]
    hist = [h for h in hist if h['date'] != date]
    if hist and week(hist[-1]['date']) == week(date): hist[-1] = snap
    else: hist.append(snap)
    return sorted(hist, key=lambda h: h['date'])[-keep:]

def update_history(target, players, built, basis):
    """Adds today's snapshot. Returns the ids in the top MAXADP of the newest one from an earlier week."""
    path = os.path.join(ROOT, f'data/preseason/history/{target}.json')
    hist = json.load(open(path)) if os.path.exists(path) else []
    write(path, add_snapshot(hist, built[:10], players, basis=basis))
    week = lambda d: datetime.strptime(d, '%Y-%m-%d').isocalendar()[:2]
    past = [h for h in hist if week(h['date']) < week(built[:10])]
    return [i for i, r in past[-1]['p'].items() if r[0] <= MAXADP] if past else []

DP = 'https://raw.githubusercontent.com/dynastyprocess/data/master/files/'
FP_HOLD = 3    # days a board with expert ranks in its calls waits for a failed download before it's built without them (judgement:
               # the page itself says its prices are old after three days)

MIN_FP = 300   # players a file of ranks needs (judgement: the weekly files of June to September, 2020-2026, matched 417 to 682). A
               # thinner one would count every place among the few it has

def get_text(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'redraft-trade-calc'}), timeout=90) as r:
        return r.read().decode('utf-8')

def parse_fp(latest_csv, ids_csv):
    """FantasyPros' redraft PPR draft ranks (the cheatsheet page; absent in season, when FantasyPros shows rest-of-season
    ranks) as {date, p: {sleeper id: [ecr, sd]}}, or None."""
    fp2sl = {}
    for r in csv.DictReader(io.StringIO(ids_csv)):
        a, b = (r.get('fantasypros_id') or '').split('.')[0], (r.get('sleeper_id') or '').split('.')[0]
        if a and b and a != 'NA' and b != 'NA': fp2sl[a] = b
    rows = [r for r in csv.DictReader(io.StringIO(latest_csv)) if r.get('ecr_type') == 'ro' and 'ppr-cheatsheets' in (r.get('fp_page') or '')
            and (r.get('pos') or '')[:2] in POS]
    if not rows: return None
    num = lambda v: float(v) if v not in (None, '', 'NA') else None
    p = {fp2sl[r['id']]: [num(r['ecr']), num(r['sd'])] for r in rows if r.get('id') in fp2sl and num(r.get('ecr'))}
    return dict(date=max(r['scrape_date'] for r in rows), p=p) if p else None

def top_lost(latest_csv, ids_csv, n=100):
    """How many of the draft page's first n players have no Sleeper id: next_season.py's check that the id file came back whole."""
    known = {(r.get('fantasypros_id') or '').split('.')[0] for r in csv.DictReader(io.StringIO(ids_csv)) if (r.get('sleeper_id') or 'NA') != 'NA'}
    rows = [r for r in csv.DictReader(io.StringIO(latest_csv)) if r.get('ecr_type') == 'ro' and 'ppr-cheatsheets' in (r.get('fp_page') or '') and (r.get('pos') or '')[:2] in POS and r.get('ecr') not in (None, '', 'NA')]
    return sum(r.get('id') not in known for r in sorted(rows, key=lambda r: float(r['ecr']))[:n])

def why(e):
    """An error for the job's log: a failed download in its own words, anything else by its kind alone, since a parse error can quote a cell of the list."""
    return str(e) if isinstance(e, OSError) else type(e).__name__

def read_fp():
    """(the guide's snapshots: [today's list] or [], today's list for next_season.py or None, True when there should have been one: the download failed or came back
    thin). The second has a floor of its own: the first lists of a new year are thinner. Nothing of it is ever written: an expert's rank doesn't go into this public
    repo (the owner, January 1, 2027)."""
    try:
        latest, ids = get_text(DP + 'db_fpecr_latest.csv'), get_text(DP + 'db_playerids.csv'); snap = parse_fp(latest, ids)
    except Exception as e:   # FantasyPros is extra: the board builds without it
        print(f'WARNING FantasyPros ranks not fetched ({why(e)})', file=sys.stderr); return [], None, True
    now = dict(snap, lost=top_lost(latest, ids)) if snap else None
    if snap and len(snap['p']) < MIN_FP:
        print(f"WARNING FantasyPros ranks of {snap['date']} hold {len(snap['p'])} players; left out", file=sys.stderr); return [], now, True
    return ([snap] if snap else []), now, False

def fp_on(day):
    """FantasyPros' list as it was read on `day`, from the history of DynastyProcess's own public file, or None: what last week's edition was made with isn't kept here."""
    try:
        c = get_json(f'https://api.github.com/repos/dynastyprocess/data/commits?path=files/db_fpecr_latest.csv&until={day}T23:59:59Z&per_page=1')[0]['sha']
        snap = parse_fp(get_text(f'https://raw.githubusercontent.com/dynastyprocess/data/{c}/files/db_fpecr_latest.csv'), get_text(DP + 'db_playerids.csv'))
    except Exception as e:
        print(f"WARNING FantasyPros' ranks of {day} not fetched again ({why(e)})", file=sys.stderr); return None
    return snap if snap and snap['date'] == day and len(snap['p']) >= MIN_FP else None

def waits(old, built, failed):
    """Keep yesterday's board: the experts' list couldn't be downloaded, and the board has them in its calls. After FP_HOLD days it goes on without."""
    if not failed or not old or old.get('status') != 'ready' or not (old.get('basis') or {}).get('experts'): return False
    return (date.fromisoformat(built[:10]) - date.fromisoformat(old['built'][:10])).days <= FP_HOLD

def last_played(idx):
    """The last season with games in the stats index; its current season if no weeks are listed; 2026 as a last resort."""
    played = [int(x['season']) for x in idx.get('seasons', []) if (x.get('weeks') or 0) > 0]
    return max(played) if played else int(idx.get('current') or 2026)

def kickoff(season):
    """The season's first game: the Thursday after Labor Day (2012-2026: right but for 2012 and 2026, a day earlier)."""
    d = date(season, 9, 1); return d + timedelta(days=(7 - d.weekday()) % 7 + 3)

def coming_season(played, state, today):
    """The season whose board is built: the one after the last season played, or after the one that is under way (Sleeper
    says regular / post, and the first game's day is past: it may say regular before then, and that is when people draft).
    So the board updates through kickoff day, then stays, and a season already played is never built again, whatever
    Sleeper calls the offseason. today: 'YYYY-MM-DD'."""
    s = int(state.get('season') or played)
    under_way = state.get('season_type') in ('regular', 'post') and today > kickoff(s).isoformat()
    return max(played, s if under_way else s - 1) + 1

def years_in(player, target, state_season):
    """Seasons in the league before `target`: from Sleeper's rookie year. Its years_exp moves on a date of its own in the
    offseason, so it's only the fallback (counted as of Sleeper's current season)."""
    ry = str((player.get('metadata') or {}).get('rookie_year') or '')
    return max(0, target - int(ry)) if ry.isdigit() and int(ry) > 1990 else int(player.get('years_exp') or 0) + target - state_season

def expert_note(built, target, snaps=()):
    """Why the calls have no expert ranks: too early in the year, or (from FP_FROM of the draft year on) none recent enough."""
    last = snaps[-1]['date'] if snaps else 'never'
    return (f"FantasyPros' draft rankings are missing or out of date (last read: {last}), so expert ranks aren't in the calls. They work without them, a little less well."
            if built[:10] >= '%d-%02d-%02d' % ((target,) + FP_FROM)
            else "Expert ranks join in June, when FantasyPros' draft rankings are out. The calls work without them, a little less well.")

INJURY_FROM = (8, 1)   # month, day: Sleeper's injury tags are last season's until camp, so they're read from August on
OUT_TAGS = ('IR', 'PUP', 'Sus', 'NA', 'DNR')   # Sleeper's tags for a player likely to miss Week 1 (not 'Out': in August that can mean one preseason game)

def build_board(target, built, state, model_file, fp_hist=(), fp_failed=False):
    """Build one season's board. Returns False (and keeps the old file) on a problem a rerun should fix."""
    path = os.path.join(ROOT, f'data/preseason/{target}.json')
    old = json.load(open(path)) if os.path.exists(path) else None
    if old and old.get('kind') == 'lookback':     # fit_model.py's, with the season's results in it: nothing here can remake it
        print(f'{target} is a look-back; left alone'); return True
    if waits(old, built, fp_failed):
        print(f'ERROR {target}: no expert ranks this morning; keeping the board that has them', file=sys.stderr); return False
    raw = adp_for(target, POS)
    if len(raw) < MIN_ADP_PLAYERS:
        if old and old.get('status') == 'ready':
            # a board that had ADP doesn't lose it: a short answer from Sleeper is a hiccup, so keep yesterday's
            print(f'ERROR {target}: Sleeper returned {len(raw)} players with ADP; keeping the ready board', file=sys.stderr)
            return False
        write(path, dict(season=target, built=built, kind='upcoming', status='waiting', players=[], kdst=[],
                         note=f'Sleeper has no {target} ADP yet ({len(raw)} players); it usually appears in late spring.'))
        return True
    fit_for = newest_fit(model_file['models'], target); model, coef = model_file['models'][fit_for], model_file['odds'][fit_for]
    last = target - 1
    prev_path = os.path.join(ROOT, f'data/stats/{last}.json')
    if not os.path.exists(prev_path):
        print(f'ERROR {target}: no {last} stats file; keeping the old board', file=sys.stderr)
        return False
    sp = get_json('https://api.sleeper.app/v1/players/nfl')
    pj = json.load(open(os.path.join(ROOT, 'data/players.json'))); gi = pj['fields'].index('gsis')
    gsis_of = {k: v['gsis_id'].strip() for k, v in sp.items() if v.get('gsis_id')}
    for k, fl in pj['p'].items():
        if isinstance(fl, list) and fl[gi]: gsis_of[k] = fl[gi]
    prev_raw = json.load(open(prev_path)); prev = season_totals(prev_raw)
    byname = {(norm(p['n']), p['pos']): g for g, p in prev_raw['players'].items()}
    # last season's route counts are published after the season (nflverse); until then first downs per route are unknown
    unpublished = not any(s.get('rt') for s in prev.values())
    experts = expert_ranks(target, list(fp_hist), built[:10])
    today = built[5:10]; tags = today >= '%02d-%02d' % INJURY_FROM and int(built[:4]) == target
    rows = []
    for x in raw:
        sid = x['player_id']; i = sp.get(sid, {}); pos = position_of(i)
        if pos not in POS: continue
        name = i.get('full_name') or f"{i.get('first_name', '')} {i.get('last_name', '')}".strip()
        p = prev.get(gsis_of.get(sid) or byname.get((norm(name), pos)))
        b = i.get('birth_date'); sf = x['stats'].get('adp_2qb')
        rows.append(dict(id=sid, name=name, pos=pos, team=team_code(i.get('team')), adp=round(x['stats']['adp_ppr'], 1),
                         adp_sf=round(sf, 1) if sf and sf < 400 else None, season=target, prev=p if p and p['g'] >= 1 else None,
                         yexp=years_in(i, target, int(state.get('season') or target)), ecr=experts.get(sid), routes_unpublished=unpublished,
                         age=target - int(b[:4]) - ((9, 1) < tuple(map(int, b[5:].split('-')))) if b else None,   # on September 1
                         inj=i.get('injury_status') if tags and i.get('injury_status') in OUT_TAGS else None))
    if len(rows) < MATCHED * len(raw):   # Sleeper's player list came back empty or cut short: the board would lose its players
        print(f"ERROR {target}: only {len(rows)} of {len(raw)} drafted players are in Sleeper's player list; keeping the old board", file=sys.stderr)
        return False
    add_places(rows)
    notes = []
    if state.get('season_type') != 'off' and int(state.get('season') or 0) < target:
        notes.append(f'Early days: few {target} drafts happen before the offseason, so ADP will move a lot.')
    if unpublished:
        notes.append(f'First downs per route for {last} come out after the season, so that signal isn\'t in the calls yet.')
    if not experts:
        notes.append(expert_note(built, target, list(fp_hist)))
    if int(fit_for) < target:
        notes.append(f'The calls still use the model made for {fit_for}. It gets refit once the {last} season is in.')
    entries, basis = [], basis_of(model, coef, experts, unpublished)
    for r in sorted(rows, key=lambda r: r['adp']):
        e = board_entry(r, model, coef)
        if r['inj']: e['inj'] = r['inj']
        entries.append(e)
    write(path, dict(season=target, built=built, kind='upcoming', status='ready', adp_source='Sleeper PPR ADP (live)', notes=notes, basis=basis,
                     players=entries, kdst=kdst(target)))
    before = update_history(target, entries, built, basis)
    try:
        e = editions.update(ROOT, target, built, rows, entries, model, coef, fp_hist[-1]['date'] if experts else None, basis, int(fit_for), before, fp_on)
        if e: print(f"edition {e['no']} for {e['due']}: {len(e['p'])} players, expert ranks of {e['experts']}")
    except Exception as x:   # the board and its history are written by now; the run shows red, and tomorrow tries again
        print(f'ERROR {target}: no edition ({x})', file=sys.stderr); return False
    return True

def main():
    built = datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    idx = json.load(open(os.path.join(ROOT, 'data/stats/index.json')))
    state = get_json('https://api.sleeper.app/v1/state/nfl')
    model_file = json.load(open(os.path.join(ROOT, 'data/preseason_model.json')))
    fp_hist, fp_now, fp_failed = read_fp()
    target = coming_season(last_played(idx), state, built[:10])
    # the keeper pages' next season: our own order, with the experts' new list in it once it is one (next_season.py)
    if next_season.update(ROOT, fp_now, target): print(f"next season's order: {target}, with the list of {fp_now['date']}")
    ok = build_board(target, built, state, model_file, fp_hist, fp_failed)
    # the 2026 look-back board gets its K / DST list once (fit_model.py writes the rest)
    look = os.path.join(ROOT, 'data/preseason/2026.json')
    if os.path.exists(look):
        b = json.load(open(look))
        if 'kdst' not in b: b['kdst'] = kdst(2026); write(look, b)
    seasons = sorted({int(f[:4]) for f in os.listdir(os.path.join(ROOT, 'data/preseason')) if f[:4].isdigit() and f.endswith('.json')}, reverse=True)
    boards = []
    for s in seasons:
        b = json.load(open(os.path.join(ROOT, f'data/preseason/{s}.json')))
        boards.append(dict(season=s, kind=b.get('kind'), status=b.get('status', 'ready'), players=len(b.get('players', [])),
                           history=os.path.exists(os.path.join(ROOT, f'data/preseason/history/{s}.json')),
                           editions=os.path.exists(os.path.join(ROOT, f'data/preseason/editions/{s}.json')),
                           first=editions.dates(s)[0]))   # the day the weekly editions start: the page says it until the first is out
    write(os.path.join(ROOT, 'data/preseason/index.json'), dict(built=built, boards=boards))
    print('boards:', boards)
    if not ok: sys.exit(1)   # the run shows red; the other data still commits (the workflow's last step runs either way)

if __name__ == '__main__':
    main()
