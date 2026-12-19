"""Daily: the upcoming season's Pre-Season board, once Sleeper has ADP for it.

  python3 scripts/preseason/build_preseason.py

The upcoming season = the latest season in data/stats/index.json + 1 (from the 2026 season on, 2027). Until Sleeper
has preseason ADP for it (fewer than MIN_ADP_PLAYERS drafted players), the board file says it's waiting. Uses the
model fit for that season in data/preseason_model.json (fit only on earlier seasons) and last season's stats.
Also writes data/preseason/index.json (the seasons the tab can show) and K / DST ADP for each board.
"""
import json, os, sys, urllib.request
from datetime import datetime, timezone
sys.path.insert(0, os.path.dirname(__file__))
from preseason import POS, norm, season_totals, board_rows, board_entry, team_code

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

def main():
    built = datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    idx = json.load(open(os.path.join(ROOT, 'data/stats/index.json')))
    last = int(idx.get('current') or 2026)   # the stats index names the current season
    target = last + 1
    model_file = json.load(open(os.path.join(ROOT, 'data/preseason_model.json')))
    model = model_file['models'].get(str(target)) or model_file['models'][max(model_file['models'])]
    raw = adp_for(target, POS)
    path = os.path.join(ROOT, f'data/preseason/{target}.json')
    if len(raw) < MIN_ADP_PLAYERS:
        write(path, dict(season=target, built=built, kind='upcoming', status='waiting', players=[], kdst=[],
                         note=f'Sleeper has no {target} ADP yet ({len(raw)} players); it usually appears in late spring.'))
    else:
        sp = get_json('https://api.sleeper.app/v1/players/nfl')
        pj = json.load(open(os.path.join(ROOT, 'data/players.json'))); gi = pj['fields'].index('gsis')
        gsis_of = {k: v['gsis_id'].strip() for k, v in sp.items() if v.get('gsis_id')}
        for k, fl in pj['p'].items():
            if isinstance(fl, list) and fl[gi]: gsis_of[k] = fl[gi]
        prev_raw = json.load(open(os.path.join(ROOT, f'data/stats/{last}.json')))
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
        state = get_json('https://api.sleeper.app/v1/state/nfl'); shift = target - int(state.get('season') or target)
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
        notes = []
        if state.get('season_type') != 'off' and int(state.get('season') or 0) < target:
            notes.append(f'Early ADP: {target} drafts are few before the offseason, so prices will move.')
        if unpublished:
            notes.append(f'{last} route counts come out after the season, so per-route efficiency isn\'t in the nudge yet.')
        write(path, dict(season=target, built=built, kind='upcoming', status='ready', adp_source='Sleeper PPR ADP (live)', notes=notes,
                         players=[board_entry(r, model) for r in sorted(rows, key=lambda r: r['adp'])], kdst=kdst(target)))
    # the 2026 look-back board gets its K / DST list once (fit_model.py writes the rest)
    look = os.path.join(ROOT, 'data/preseason/2026.json')
    if os.path.exists(look):
        b = json.load(open(look))
        if 'kdst' not in b: b['kdst'] = kdst(2026); write(look, b)
    seasons = sorted({int(f[:4]) for f in os.listdir(os.path.join(ROOT, 'data/preseason')) if f[:4].isdigit()}, reverse=True)
    boards = []
    for s in seasons:
        b = json.load(open(os.path.join(ROOT, f'data/preseason/{s}.json')))
        boards.append(dict(season=s, kind=b.get('kind'), status=b.get('status', 'ready'), players=len(b.get('players', []))))
    write(os.path.join(ROOT, 'data/preseason/index.json'), dict(built=built, boards=boards))
    print('boards:', boards)

if __name__ == '__main__':
    main()
