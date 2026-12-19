"""Daily: the upcoming season's Pre-Season board, once Sleeper has ADP for it.

  python3 scripts/preseason/build_preseason.py

Boards: this season and next (data/stats/index.json's current season, + 1), each until its regular season starts
(Sleeper's /state/nfl); then it's left as it was at kickoff. Until Sleeper has preseason ADP for a season (fewer than
MIN_ADP_PLAYERS drafted players) its file says it's waiting, but a board that already has ADP is never replaced by a
waiting file: a short answer from Sleeper is treated as a hiccup (exit 1, yesterday's board kept). Uses the
model fit for that season in data/preseason_model.json (fit only on earlier seasons) and last season's stats.
Each ready board also adds a weekly snapshot to data/preseason/history/{season}.json (the changes tracker).
Also writes data/preseason/index.json (the seasons the tab can show) and K / DST ADP for each board.
FantasyPros' PPR consensus (DynastyProcess's weekly scrape, db_fpecr_latest.csv; offseason only) is kept as snapshots in
data/preseason/fp_history.json for the Avoids model's two signals (preseason.fp_signals); a failed fetch keeps the old
snapshots and the board is built without anything new.
"""
import csv, io, json, os, sys, urllib.request
from datetime import datetime, timezone
sys.path.insert(0, os.path.dirname(__file__))
from preseason import POS, norm, season_totals, board_rows, board_entry, team_code, fp_signals

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
MIN_ADP_PLAYERS = 150   # fewer drafted QB-TE than this = Sleeper's ADP for the season isn't up yet (judgement; 2020-2026 had 263-606)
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

def add_snapshot(hist, date, players, keep=HISTORY_WEEKS):
    """One snapshot per ISO week, the week's latest build replacing earlier ones, oldest first, at most `keep`."""
    snap = dict(date=date, p={e['id']: [e['adp'], e.get('team') or '', e['name'], e['pos']] for e in players})
    week = lambda d: datetime.strptime(d, '%Y-%m-%d').isocalendar()[:2]
    hist = [h for h in hist if h['date'] != date]
    if hist and week(hist[-1]['date']) == week(date): hist[-1] = snap
    else: hist.append(snap)
    return sorted(hist, key=lambda h: h['date'])[-keep:]

def update_history(target, players, built):
    path = os.path.join(ROOT, f'data/preseason/history/{target}.json')
    hist = json.load(open(path)) if os.path.exists(path) else []
    write(path, add_snapshot(hist, built[:10], players))

DP = 'https://raw.githubusercontent.com/dynastyprocess/data/master/files/'
FP_KEEP = 60   # FantasyPros snapshots kept (weekly: over a year, so last July's base is still there in August)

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

def add_fp(hist, snap, keep=FP_KEEP):
    """One snapshot per FantasyPros scrape date, oldest first."""
    hist = [h for h in hist if h['date'] != snap['date']] + [snap]
    return sorted(hist, key=lambda h: h['date'])[-keep:]

def update_fp():
    path = os.path.join(ROOT, 'data/preseason/fp_history.json')
    hist = json.load(open(path)) if os.path.exists(path) else []
    try:
        snap = parse_fp(get_text(DP + 'db_fpecr_latest.csv'), get_text(DP + 'db_playerids.csv'))
    except Exception as e:   # FantasyPros is extra: the board builds without it
        print(f'WARNING FantasyPros ranks not fetched ({e}); using the saved snapshots', file=sys.stderr); return hist
    if snap: hist = add_fp(hist, snap); write(path, hist)
    return hist

def current_season(idx):
    """The stats index's current season; from its seasons list if the key is missing; 2026 as a last resort."""
    if idx.get('current'): return int(idx['current'])
    played = [int(x['season']) for x in idx.get('seasons', []) if (x.get('weeks') or 0) > 0]
    return max(played) if played else 2026

def open_seasons(current, state):
    """Boards to build: this season and next, while still before their regular season. Sleeper's state says where
    the NFL is (season + season_type: pre / regular / post / off). In August the stats index already names the new
    season, so the new season's board keeps updating through draft season and freezes at kickoff."""
    s_season, s_type = int(state.get('season') or current), state.get('season_type') or 'regular'
    return [s for s in sorted({current, current + 1}) if s > s_season or (s == s_season and s_type in ('pre', 'off'))]

def build_board(target, built, state, model_file, fp_hist=()):
    """Build one season's board. Returns False (and keeps the old file) on a problem a rerun should fix."""
    path = os.path.join(ROOT, f'data/preseason/{target}.json')
    old = json.load(open(path)) if os.path.exists(path) else None
    model = model_file['models'].get(str(target)) or model_file['models'][max(model_file['models'])]
    am = model_file.get('avoid_models') or {}
    avoid_model = am.get(str(target)) or (am[max(am)] if am else None)
    raw = adp_for(target, POS)
    if len(raw) < MIN_ADP_PLAYERS:
        if old and old.get('status') == 'ready':
            # a board that had ADP doesn't lose it: a short answer from Sleeper is a hiccup, so keep yesterday's
            print(f'ERROR {target}: Sleeper returned {len(raw)} players with ADP; keeping the ready board', file=sys.stderr)
            return False
        write(path, dict(season=target, built=built, kind='upcoming', status='waiting', players=[], kdst=[],
                         note=f'Sleeper has no {target} ADP yet ({len(raw)} players); it usually appears in late spring.'))
        return True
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
    prev_raw = json.load(open(prev_path))
    prev = season_totals(prev_raw)
    byname = {(norm(p['n']), p['pos']): g for g, p in prev_raw['players'].items()}
    adp = {x['player_id']: x['stats']['adp_ppr'] for x in raw}
    players = {}
    for sid in adp:
        i = sp.get(sid, {}); pos = i.get('position')
        if pos not in POS: continue
        name = i.get('full_name') or f"{i.get('first_name', '')} {i.get('last_name', '')}".strip()
        players[sid] = dict(name=name, pos=pos, gsis=gsis_of.get(sid) or byname.get((norm(name), pos)))
    team_by_gsis = {gsis_of[k]: team_code(v.get('team')) for k, v in sp.items() if k in gsis_of}
    # Sleeper counts years in the league as of its current season; for next season's board, add the difference
    shift = target - int(state.get('season') or target)
    # last season's route counts are published after the season (nflverse); until then the per-route numbers are unknown
    c = {k: i for i, k in enumerate(prev_raw['cols'])}
    unpublished = not any((r[c['rt']] or 0) > 0 for p in prev_raw['players'].values() for r in p['rows']) if 'rt' in c else True
    def age_of(sid):
        b = sp.get(sid, {}).get('birth_date')
        if not b: return None
        yy, mm, dd = map(int, b.split('-')); return target - yy - ((12, 31) < (mm, dd))
    rows = board_rows(target, adp, players, prev, lambda sid: team_code(sp.get(sid, {}).get('team')),
                      lambda sid: int(sp.get(sid, {}).get('years_exp') or 0) + shift, age_of, roster_team=lambda g: team_by_gsis.get(g))
    for r in rows: r['routes_unpublished'] = unpublished
    sig, fp_status = fp_signals(target, list(fp_hist))
    for r in rows: r.update(sig.get(r['id']) or {'fp_split': None, 'fp_move': None})
    notes = []
    if state.get('season_type') != 'off' and int(state.get('season') or 0) < target:
        notes.append(f'Early ADP: {target} drafts are few before the offseason, so prices will move.')
    if unpublished:
        notes.append(f'{last} route counts come out after the season, so per-route efficiency isn\'t in the nudge yet.')
    # without FantasyPros draft ranks (before June) the Avoids model isn't used: the tab falls back to the main nudge
    if fp_status == 'off': avoid_model = None
    entries = [board_entry(r, model, avoid_model=avoid_model) for r in sorted(rows, key=lambda r: r['adp'])]
    write(path, dict(season=target, built=built, kind='upcoming', status='ready', adp_source='Sleeper PPR ADP (live)', notes=notes, fp_status=fp_status,
                     players=entries, kdst=kdst(target)))
    update_history(target, entries, built)
    return True

def main():
    built = datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    idx = json.load(open(os.path.join(ROOT, 'data/stats/index.json')))
    state = get_json('https://api.sleeper.app/v1/state/nfl')
    model_file = json.load(open(os.path.join(ROOT, 'data/preseason_model.json')))
    ok = True
    fp_hist = update_fp()
    for target in open_seasons(current_season(idx), state):
        ok = build_board(target, built, state, model_file, fp_hist) and ok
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
                           history=os.path.exists(os.path.join(ROOT, f'data/preseason/history/{s}.json'))))
    write(os.path.join(ROOT, 'data/preseason/index.json'), dict(built=built, boards=boards))
    print('boards:', boards)
    if not ok: sys.exit(1)   # the workflow step is continue-on-error: the other data still commits, the run shows red

if __name__ == '__main__':
    main()
