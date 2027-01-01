"""data/preseason/next_season.json: what the keeper pages' next-season values stand on in one-QB leagues (assets/js/engines/nextSeason.js; J121).

  places   where the nth man at a position usually goes in August drafts, rookies left out: the average of the BACK summers up to the last one drafted. Written by
           the yearly refit (fit_model.py), which reads those summers anyway.
  own      from February on: our own order of the coming season's drafts, best first, as Sleeper ids, with the season it is for. Every man's place in our order
           (ours(), the page's own rule) averaged with his place on the experts' newest PPR draft list of `date`. The daily build (build_preseason.py) keeps it up
           to date. The list itself is read and never saved: the repo is public (the owner, January 1, 2027; J156, scripts/backtests/next_values/OWN_PLAN.md).

FantasyPros takes its draft page off during the season and puts it back in January, first with last summer's list on it, until some day between January 10 and 31
(six winters, 2021 to 2026). With no list kept to hold it against, a list counts as the coming season's once
  - it was read from February on (NEW_FROM; all six winters had the new one by then), and
  - it is like our own order: among the men of its top 100 who are in that too, the rank correlation is over NEW_LIST.
"""
import json, os

BACK = 5      # summers averaged, as in J121's test
ALIKE = 0.85  # only the labs still read it: the line between last summer's list shown again and a new one, when one was kept (J121)
NEW_LIST = 0.776   # halfway between the most last summer's list had in common with our order of the winter after (0.754, 18 lists) and the least a new one had (0.798, 40 lists); six winters, 2021 to 2026 (J156)
NEW_FROM = (2, 1)  # month, day: the first day a list may count as the coming season's; the latest of six winters' new lists came on January 31
NEXT_ORDER = dict(r=0.2, d=0.8)   # nextSeason.js's NEXT_ORDER (J121): what orders each position. check_keepers.mjs holds the two rules against each other
FMT = '1qb-ppr1'   # the only kind of league the order is tested for
LEAST = 250   # judgement: players a list needs. The new lists of six Januaries had 281 to 374 with an id; the guide's own floor (300) would have refused those of 2025 and 2026
TOP_LOST = 5  # judgement: of the page's top 100, how many may lack a Sleeper id (0 on every list since 2020 but one, with 1). More: the id file came back short
DEEP = 300    # men kept of a list (the test's depth)
POS = ('QB', 'RB', 'WR', 'TE')

def usual_places(rows, last):
    """{position: [place of the 1st non-rookie there, the 2nd, ...]} from history.py's rows. Stops if a summer isn't there."""
    out = dict(summers=[last - BACK + 1, last]); by = {p: [] for p in POS}
    for y in range(last - BACK + 1, last + 1):
        men = sorted((r for r in rows if r['season'] == y and r['pos'] in POS), key=lambda r: r['adp'])
        if len(men) < 200: raise ValueError(f'summer {y}: {len(men)} players with a draft place')
        for p in POS: by[p].append([i + 1 for i, r in enumerate(men) if r['pos'] == p and r['yexp'] != 0])
    for p in POS:
        n = min(map(len, by[p])); out[p] = [round(sum(b[k] for b in by[p]) / BACK, 1) for k in range(n)]
    return out

def listed(snap):
    """A snapshot's players, best first ({date, p: {sleeper id: [rank, spread]}}, build_preseason.parse_fp)."""
    return [i for i, _ in sorted(((i, v[0]) for i, v in snap['p'].items() if v[0]), key=lambda x: (x[1], x[0]))][:DEEP]

def alike(a, b, n=100):
    """Rank correlation of two lists (best first) among the men of a's top n who are on b too; 0.0 when fewer than half are: another list."""
    at = {x: i for i, x in enumerate(b)}; men = [x for x in a[:n] if x in at]; m = len(men)
    if m < n / 2: return 0.0
    rank = {x: i for i, x in enumerate(sorted(men, key=at.get))}
    return 1 - 6 * sum((i - rank[x]) ** 2 for i, x in enumerate(men)) / (m * (m * m - 1))

def ours(places, values, pos):
    """Our own order of next summer's drafts, as the page makes it (nextSeason.js nextSeasonValues): each position by 0.2 redraft / 0.8 dynasty value, a man missing from one
    standing on the other, and the nth man there where the nth usually goes. values: {'formats': {FMT: [[id, value]]}, 'dynasty': ...}; pos: {id: position}."""
    red, dyn = ({str(r[0]): r[1] for r in (values.get(k) or {}).get(FMT) or [] if r[1] and r[1] > 0} for k in ('formats', 'dynasty'))
    if not red or not dyn: return []
    men, n, out = [(NEXT_ORDER['r'] * (red.get(i) or dyn[i]) + NEXT_ORDER['d'] * (dyn.get(i) or red[i]), i) for i in red.keys() | dyn.keys() if places.get(pos.get(i))], {}, []
    for s, i in sorted(men, key=lambda x: (-x[0], x[1])):
        q = pos[i]; n[q] = n.get(q, 0) + 1; u = places[q]; out.append((u[n[q] - 1] if n[q] <= len(u) else u[-1] + 10 * (n[q] - len(u)), -s, i))
    return [i for _, _, i in sorted(out)]

def averaged(a, b):
    """Two orders averaged by each man's two places (J156); off one of them he stands below it, in the order of the other."""
    A, B = ({x: i + 1 for i, x in enumerate(l)} for l in (a, b)); two = {}
    for x in dict.fromkeys([*b, *a]): two[x] = (A.get(x) or len(a) + B[x], B.get(x) or len(b) + A[x])
    return sorted(two, key=lambda x: (sum(two[x]), two[x][0]))[:DEEP]

def with_list(doc, snap, target, mine):
    """doc with our order and this snapshot's list averaged as `target`'s, or None when there is nothing new to write: no list, a short one, last summer's still up, or no order of ours."""
    if not snap or not mine or len(snap['p']) < LEAST or snap.get('lost', 0) > TOP_LOST or snap['date'] < '%d-%02d-%02d' % ((target,) + NEW_FROM): return None
    old, ids = doc.get('own') or {}, listed(snap)
    if old.get('date', '') >= snap['date'] if old.get('season') == target else alike(ids, mine) <= NEW_LIST: return None
    return dict(updated=snap['date'], places=doc['places'], own=dict(season=target, date=snap['date'], ids=averaged(mine, ids)))

def update(root, snap, target):
    """The daily step. A missing file is left missing: the pages then use the blend, and the refit writes it again."""
    path = os.path.join(root, 'data/preseason/next_season.json')
    if not snap or not os.path.exists(path): return False
    doc = json.load(open(path)); players = json.load(open(os.path.join(root, 'data/players.json'))); k = players['fields'].index('pos')
    mine = ours(doc['places'], json.load(open(os.path.join(root, 'data/values_redraft.json'))), {i: f[k] for i, f in players['p'].items() if isinstance(f, list)})
    new = with_list(doc, snap, target, mine)
    if new: json.dump(new, open(path, 'w'), separators=(',', ':'))
    elif (doc.get('own') or {}).get('season') != target and snap['date'] >= '%d-%02d-%02d' % ((target,) + NEW_FROM): print(refused(snap, mine))
    return bool(new)

def refused(snap, mine):
    """Why a list read from February on isn't the coming season's yet, for the job's log: its day, how many men and how like our own order it is. Nothing of what is in it."""
    n, like = len(snap['p']), alike(listed(snap), mine) if mine else None
    return f"next season's order: the experts' list of {snap['date']} isn't in it ({n} men, {LEAST} needed; {snap.get('lost', 0)} of the first 100 without an id, {TOP_LOST} at most; " + (f"{like:.3f} like our own order, a new one is over {NEW_LIST})" if mine else 'no order of our own)')

def write_places(root, rows, last):
    """The yearly step: new places, our order left as it is."""
    path = os.path.join(root, 'data/preseason/next_season.json'); old = json.load(open(path)) if os.path.exists(path) else {}
    places = usual_places(rows, last); doc = dict(updated=old.get('updated') or f'{last}-09-01', places=places)
    json.dump(dict(doc, own=old['own']) if old.get('own') else doc, open(path, 'w'), separators=(',', ':'))
    return places
