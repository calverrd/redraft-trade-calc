"""The Pre-Season model's training table (offline): every QB, RB, WR and TE drafted 2012-2026, with his price, expert
rank and last season as they stood at kickoff, and what he then scored each week. Used by fit_model.py.

Sources, all public; the raw files stay out of the repo (--raw is a folder laid out like this):
  adp/adp_ppr_{2012..2020}.csv     FantasyPros consensus PPR ADP at kickoff (github.com/dvazquez25/Fantasy-Football-Analysis,
                                   data/raw/adp). 2021 on is Sleeper's own PPR ADP, frozen at kickoff; the two agree
                                   0.97-0.99 in the years both exist
  fp_rankings_history.rda          FantasyPros preseason position ranks, 2012-2019 used (github.com/ffverse/ffsimulator, data/)
  db_fpecr.parquet, db_playerids.csv  FantasyPros' PPR draft ranks 2020 on, and player ids (github.com/dynastyprocess/data, files/)
  rosters/rw_{2011..2026}.csv      nflverse weekly rosters
--stats-dir: season stats in this site's data/stats format, 2009-2025 (the dynasty site's data/stats); 2026 is this repo's.

out: a drafter at the end of August could see he'd miss Week 1, so he is on no list and isn't graded. From 2016 that is his
Week 1 roster status (IR, PUP, suspended, off the roster), the same thing the live board reads from Sleeper's tags. A player
ruled out on game day or on the final injury report is a pick like any other: nobody knew in August (Christian McCaffrey
2024, first by ADP). Before 2016 there is no such status, so it's the 16 players with no stats all season (hurt in camp,
cut or suspended, nearly all); putting them back moves no season's score by more than 0.01.

The older ADP and ranks are honest preseason ones: players hurt in Week 1 (David Johnson 2017, Keenan Allen 2016) still
have their full price, and players out before the season (Andrew Luck 2019) are gone or falling.
"""
import json, os, re, urllib.request
from collections import defaultdict
from preseason import POS, position_of, norm, season_totals, team_code, waiver_levels, add_places, results

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SEASONS = range(2012, 2027)   # 2012: the first summer the consensus ADP files above have; each season's inputs are the one before
SLEEPER_FROM = 2020   # the first summer read from Sleeper's own feed; the consensus files before it (see above)
# (Dec 31, 2026) Sleeper's feed for 2020 has no draft position (999) for 21 of the 140 men the consensus file has in its top 150, the first pick (Christian McCaffrey)
# among them, so they were in no list, no price curve and no grade. That summer comes from the consensus file, as the years before it do. 2021 to 2025 lack 0 to 1.
CONSENSUS = {2020}
SLEEPER = 'https://api.sleeper.com/projections/nfl/{y}?season_type=regular&position%5B%5D=QB&position%5B%5D=RB&position%5B%5D=WR&position%5B%5D=TE&order_by=adp_ppr'
# Week 1 kickoffs (nflverse schedules): the expert ranks used are the newest in the 14 days before
KICKOFF = {2020: '2020-09-10', 2021: '2021-09-09', 2022: '2022-09-08', 2023: '2023-09-07', 2024: '2024-09-05', 2025: '2025-09-04', 2026: '2026-09-09'}
OUT_STATUS = ('RES', 'PUP', 'SUS', 'NWT', 'CUT', 'DEV', 'RSR', 'EXE', 'RET')   # off the active roster in Week 1 (not INA: inactive on game day)
STATUS_FROM = 2016    # nflverse's Week 1 roster status is the end-of-season one before 2016

# the ADP files' names for players the stats list under another name
ALIAS = {'trentonrichardson': ['trentrichardson'], 'chrisbeaniewells': ['beaniewells', 'chriswells'], 'stevejohnson': ['steviejohnson'], 'timwright': ['timothywright'],
         'williamfuller': ['willfuller'], 'robertkelley': ['robkelley'], 'mitchelltrubisky': ['mitchtrubisky'], 'nyheimmillerhines': ['nyheimhines'],
         'robbieanderson': ['robbyanderson', 'robbiechosen', 'chosenanderson'], 'robbyanderson': ['robbieanderson', 'robbiechosen', 'chosenanderson'],
         'marquisebrown': ['hollywoodbrown'], 'hollywoodbrown': ['marquisebrown'], 'jeffwilson': ['jefferywilson', 'jeffrywilson'], 'benwatson': ['benjaminwatson'], 'scottmiller': ['scottymiller'],
         'ptwalker': ['phillipwalker'], 'demetriusthomas': ['demaryiusthomas'], 'ceceliashorts': ['cecilshorts'], 'zachertz': ['zacharyertz'],
         'christophergodwin': ['chrisgodwin'], 'dukejohnson': ['randyjohnson'], 'joshcribbs': ['joshuacribbs'], 'chrisherndon': ['christopherherndon'],
         'kennygainwell': ['kennethgainwell'], 'camskattebo': ['cameronskattebo'], 'camward': ['cameronward']}

def get_json(url, cache=None):
    if cache and os.path.exists(cache): return json.load(open(cache))
    with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'redraft-trade-calc'}), timeout=60) as r:
        d = json.load(r)
    if cache: json.dump(d, open(cache, 'w'))
    return d

class Rosters:
    """nflverse weekly rosters of one season: who was where in Week 1, years in the league, birth dates, names."""
    def __init__(self, path):
        import pandas as pd
        r = pd.read_csv(path, low_memory=False)
        r = r[(r.game_type == 'REG') & r.gsis_id.notna() & r.position.isin(['QB', 'RB', 'WR', 'TE', 'FB', 'HB'])].copy()
        r['position'] = r.position.replace({'FB': 'RB', 'HB': 'RB'})
        r['nm'] = r.full_name.map(norm); r['nm2'] = (r.football_name.fillna('') + r.last_name.fillna('')).map(norm)
        self.r = r; w1 = r[r.week == r.week.min()]
        self.status = dict(zip(w1.gsis_id, w1.status)); self.team = {}
        for g, t in zip(r.sort_values('week').gsis_id, r.sort_values('week').team): self.team.setdefault(g, team_code(t))
        self.info = {x.gsis_id: x for x in r.drop_duplicates('gsis_id').itertuples()}

    def entry(self, g, y):
        x = self.info.get(g)
        if x is None: return None
        for k in ('rookie_year', 'entry_year'):
            v = getattr(x, k, None)
            if v == v and v: return int(v)
        return y - int(x.years_exp) if x.years_exp == x.years_exp else None

    def born(self, g):
        x = self.info.get(g); return str(x.birth_date)[:10] if x is not None and isinstance(x.birth_date, str) else None

    def match(self, name, pos, prev, cur):
        """gsis id of the player with this (normalised) name and position that season."""
        r = self.r; points = lambda g: prev.get(g, {}).get('fp', 0) + cur.get(g, {}).get('fp', 0)
        for n in [name] + ALIAS.get(name, []):
            hit = r[(r.nm == n) | (r.nm2 == n)]; c = set(hit[hit.position == pos].gsis_id)
            if not c: c = {g for s in (cur, prev) for g, p in s.items() if norm(p['n']) == n and p['pos'] == pos}
            if not c and hit.position.nunique() == 1: c = set(hit.gsis_id)
            if c: return max(c, key=points)
        return None

def old_adp(path):
    """FantasyPros' consensus ADP file: [(name, pos, adp)]."""
    import pandas as pd
    out = []
    for r in pd.read_csv(path).itertuples():
        pos = re.sub(r'\d', '', str(r.POS))
        if pos not in POS: continue
        n = re.sub(r'\s+[A-Z]{2,3}(\s+\(\d+\))?\s*$', '', r._2); n = re.sub(r'\s+\(\d+\)\s*$', '', n)
        out.append((re.sub(r'\s+(FA|O|IR|PUP|SUS|DTD|Q|D|NA)$', '', n), pos, float(r.AVG)))
    return out

def expert_history(raw):
    """{season: {gsis: expert rank}}: position ranks 2012-2019, the overall PPR draft page's at kickoff from 2020."""
    import pandas as pd, pyreadr
    ids = pd.read_csv(f'{raw}/db_playerids.csv', dtype=str)
    gsis = {a: b for a, b in zip(ids.fantasypros_id, ids.gsis_id) if isinstance(a, str) and isinstance(b, str) and 'NA' not in (a, b)}
    h = next(iter(pyreadr.read_r(f'{raw}/fp_rankings_history.rda').values())); names = {}; out = defaultdict(dict)
    pos_col = 'page_pos' if 'page_pos' in h.columns else 'pos'
    for r in h[h[pos_col].isin(POS) & (h.season < SLEEPER_FROM)].itertuples():
        g = gsis.get(str(r.fantasypros_id).split('.')[0]) or (norm(r.player_name), getattr(r, pos_col))   # a name, matched later
        out[int(r.season)].setdefault(g, float(r.ecr))
    e = pd.read_parquet(f'{raw}/db_fpecr.parquet', columns=['fp_page', 'ecr_type', 'scrape_date', 'id', 'pos', 'ecr'])
    e = e[(e.ecr_type == 'ro') & e.fp_page.str.contains('ppr-cheatsheets')]; e = e.assign(d=pd.to_datetime(e.scrape_date))
    for y, k in KICKOFF.items():
        k = pd.Timestamp(k); w = e[(e.d < k) & (e.d >= k - pd.Timedelta(days=14))]; w = w[w.d == w.d.max()]
        out[y] = {gsis[str(i)]: float(x) for i, x in zip(w.id, w.ecr) if str(i) in gsis}
    return out

def build(raw, stats_dir, cache):
    """All seasons' rows, each with its results. Returns (rows, {season: totals})."""
    import pandas as pd
    os.makedirs(cache, exist_ok=True)
    totals = {y: season_totals(json.load(open(f'{stats_dir}/{y}.json'))) for y in range(2009, 2026)}
    totals[2026] = season_totals(json.load(open(f'{ROOT}/data/stats/2026.json')))
    experts = expert_history(raw)
    sp = get_json('https://api.sleeper.app/v1/players/nfl', f'{cache}/players.json')
    ids = pd.read_csv(f'{raw}/db_playerids.csv', dtype=str)
    sl2g = {a: b for a, b in zip(ids.sleeper_id, ids.gsis_id) if isinstance(a, str) and isinstance(b, str) and 'NA' not in (a, b)}
    rows = []
    for y in SEASONS:
        prev, cur, R = totals[y - 1], totals[y], Rosters(f'{raw}/rosters/rw_{y}.csv')
        drafted = {}
        if y < SLEEPER_FROM or y in CONSENSUS:
            for name, pos, adp in old_adp(f'{raw}/adp/adp_ppr_{y}.csv'):
                g = R.match(norm(name), pos, prev, cur) or f'x_{norm(name)}_{pos}'
                drafted.setdefault(g, dict(id=g, name=name, pos=pos, adp=adp))
        else:
            for x in get_json(SLEEPER.format(y=y), f'{cache}/adp{y}.json'):
                st = x.get('stats') or {}; i = sp.get(x['player_id'], {}); pos = position_of(i)
                if pos not in POS or not st.get('adp_ppr') or st['adp_ppr'] >= 400: continue
                name = i.get('full_name') or f"{i.get('first_name', '')} {i.get('last_name', '')}".strip()
                g = (i.get('gsis_id') or '').strip() or sl2g.get(x['player_id']) or R.match(norm(name), pos, prev, cur) or f'x_{norm(name)}_{pos}'
                drafted.setdefault(g, dict(id=x['player_id'], name=name, pos=pos, adp=round(st['adp_ppr'], 1), adp_sf=st.get('adp_2qb')))
        ecr = {(g if isinstance(g, str) else R.match(g[0], g[1], prev, cur)): v for g, v in experts.get(y, {}).items()}
        routes = any(s.get('rt') for s in prev.values()); season = []
        for g, d in drafted.items():
            e, born, p = R.entry(g, y), R.born(g), prev.get(g)
            wk = (cur.get(g) or {}).get('wk', {})
            # someone who played in Week 1 was not out, whatever the roster file says (three such rows, all in 2016)
            out = 1 not in wk and (R.status.get(g, 'ACT') in OUT_STATUS if y >= STATUS_FROM else g not in cur)
            season.append(dict(d, gsis=g, season=y, team=R.team.get(g), yexp=max(0, y - e) if e else None, age=int((pd.Timestamp(f'{y}-09-01') - pd.Timestamp(born)).days / 365.25) if born else None,
                               prev=p if p and p['g'] >= 1 else None, ecr=ecr.get(g), routes_unpublished=not routes, wk=wk, out=out))
        add_places(season)
        for half in (False, True): results(season, waiver_levels(totals, y, half), half)
        rows += season
        print(y, 'drafted', len(season), '| top 200:', sum(r['adp'] <= 200 for r in season), '| with an expert rank', sum(r['ecr'] is not None and r['adp'] <= 200 for r in season),
              '| no stats', [r['name'] for r in season if r['adp'] <= 150 and not r['wk']][:8], '| known out', sum(r['out'] and r['adp'] <= 200 for r in season))
    return rows, totals
