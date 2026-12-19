"""Prop-implied fantasy points from the PropLine log (player_props_devig_v1; shadow, staged on swarm/dec-updates).

Reads data/propslog/<season>-w<week>.json.gz (9 markets). Per book and line: American odds -> implied probabilities;
two-way Over / Under (or Yes / No) markets de-vigged with Shin's method; one-way prices (a Yes alone, an Over with no
Under) get the missing side filled in so the pair carries that book's typical two-way overround (its median; the
all-book median when it has none), then the same Shin de-vig; every probability is clamped to [P_MIN, P_MAX] so none
can reach 0, 1 or beyond. Each book's de-vigged P(over) at its line
gives that book's mean: Poisson for counts (receptions, passing TDs, interceptions, FGs made: the mean whose P(X >= the
line rounded up) matches), Normal for yards and kicking points (sd from the fit below). The consensus is the median
over books. Anytime TD: expected TDs = -ln(1 - P(yes)) (Poisson), counted as rushing + receiving TDs.

Then fantasy points: PPR (nflverse's fantasy_points_ppr: 0.04 a passing yard, 4 a passing TD, -2 an interception,
0.1 a rushing or receiving yard, 1 a reception, 6 a TD), QB 6-point (build_proj.py's QB6, read from its source) and K
(the kicking-points market). Fumbles and 2-point conversions have no market and are left out (a slight under-count).
Hand-set numbers: NUMBERS N138-N141.
"""
from __future__ import annotations

import ast
import gzip
import json
import math
import os
import re
import statistics
import unicodedata

HERE = os.path.dirname(os.path.abspath(__file__))
P_MIN, P_MAX = 0.005, 0.995   # N138: probability clamp (keeps one-way prices and long shots finite)
# N139: sd = a x mean^b, fit Dec 18 on 2021-2025 regular-season games (nflverse weekly stats, player-seasons with 8+
# games and a mean over 5; kickers: team-seasons of data/stats kicker points)
SD_FIT = {"pass_yds": (67.008, 0.015), "rush_yds": (3.691, 0.538), "rec_yds": (3.244, 0.583), "k_pts": (2.356, 0.310)}
MARKETS = {   # PropLine key -> (our name, kind)
    "player_pass_yds": ("pass_yds", "normal"), "player_rush_yds": ("rush_yds", "normal"),
    "player_reception_yds": ("rec_yds", "normal"), "player_kicking_points": ("k_pts", "normal"),
    "player_receptions": ("rec", "poisson"), "player_pass_tds": ("pass_tds", "poisson"),
    "player_pass_interceptions": ("pass_int", "poisson"), "player_field_goals_made": ("fgm", "poisson"),
    "player_anytime_td": ("td", "anytime"),
}
PPR = {"pass_yds": 0.04, "pass_tds": 4, "pass_int": -2, "rush_yds": 0.1, "rec_yds": 0.1, "rec": 1, "td": 6}


def qb6_weights():
    """build_proj.py's QB6 scoring (pass TD 6, INT -4), read from its source so the two can't drift apart."""
    src = open(os.path.join(HERE, "build_proj.py")).read()
    q = ast.literal_eval(re.search(r"^QB6 = (\{[^}]*\})", src, re.M).group(1))
    return {"pass_yds": q["pass_yd"], "pass_tds": q["pass_td"], "pass_int": q["pass_int"], "rush_yds": q["rush_yd"],
            "rec_yds": PPR["rec_yds"], "rec": PPR["rec"], "td": q["rush_td"]}


def american_to_prob(a):
    if a is None:
        return None
    a = float(a)
    if a == 0:
        return None
    return 100.0 / (a + 100.0) if a > 0 else -a / (-a + 100.0)


def shin(q):
    """Shin's method: the outcome probabilities (summing to 1) behind implied probabilities q (summing to > 1)."""
    S = sum(q)
    if S <= 1.0:
        return [x / S for x in q]   # no overround to remove: normalise
    def total(z):
        return sum((math.sqrt(z * z + 4 * (1 - z) * x * x / S) - z) / (2 * (1 - z)) for x in q)
    lo, hi = 0.0, 0.999
    for _ in range(80):   # total(z) falls as z rises; find total(z) = 1
        mid = (lo + hi) / 2
        if total(mid) > 1:
            lo = mid
        else:
            hi = mid
    z = (lo + hi) / 2
    p = [(math.sqrt(z * z + 4 * (1 - z) * x * x / S) - z) / (2 * (1 - z)) for x in q]
    t = sum(p)
    return [x / t for x in p]


def clamp(p):
    return min(P_MAX, max(P_MIN, p))


def poisson_sf(k, lam):
    """P(X >= k)."""
    if k <= 0:
        return 1.0
    term = math.exp(-lam); cdf = term
    for i in range(1, k):
        term *= lam / i; cdf += term
    return max(0.0, 1.0 - cdf)


def poisson_mean(line, p_over):
    k = math.floor(line) + 1   # over 4.5 = 5 or more
    lo, hi = 1e-6, 60.0
    for _ in range(80):
        mid = (lo + hi) / 2
        if poisson_sf(k, mid) < p_over:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


def norm_ppf(p):
    """Inverse standard normal (Acklam's rational approximation; |error| < 1.2e-9)."""
    a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00]
    b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01]
    c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00]
    d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00]
    if p < 0.02425:
        q = math.sqrt(-2 * math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    if p > 1 - 0.02425:
        q = math.sqrt(-2 * math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    q = p - 0.5; r = q * q
    return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)


def normal_mean(line, p_over, stat):
    """mean with P(X > line) = p_over, X ~ Normal(mean, a x mean^b): solved by fixed point."""
    a, b = SD_FIT[stat]; z = norm_ppf(p_over); mu = max(line, 1.0)
    for _ in range(50):
        mu = max(0.0, line + z * a * max(mu, 1.0) ** b)
    return mu


def book_overrounds(rows):
    """Each book's median two-way overround (sum of implied probabilities - 1)."""
    by = {}
    for r in rows:
        pair = [(r.get("over"), r.get("under")), (r.get("yes"), r.get("no"))]
        for x, y in pair:
            qx, qy = american_to_prob(x), american_to_prob(y)
            if qx and qy:
                by.setdefault(r["book"], []).append(qx + qy - 1)
    med = {k: statistics.median(v) for k, v in by.items() if v}
    allv = [x for v in by.values() for x in v]
    return med, (statistics.median(allv) if allv else 0.05)


def p_over_of(r, over_round, default_or):
    """De-vigged P(over / yes) for one book's row, or None. Two-way: Shin. One-way: the other side filled in as
    1 + the book's overround - this side, then Shin (a price so short that the filled side is ~0 is just clamped)."""
    for x, y in ((r.get("over"), r.get("under")), (r.get("yes"), r.get("no"))):
        qx, qy = american_to_prob(x), american_to_prob(y)
        if qx and qy:
            return clamp(shin([qx, qy])[0]), "two_way"
        if qx and not qy:
            fill = 1 + over_round.get(r["book"], default_or) - qx
            return (clamp(shin([qx, fill])[0]) if fill > 0.001 else clamp(qx)), "one_way"
    return None, None


def player_key(name):
    """One key per player across books' spellings: "AJ Barner (SEA)", "josh allen", "Anthony Richardson Sr." -> the
    name without a team tag, accents, punctuation, case or suffix. Returns (key, team tag or None)."""
    m = re.match(r"^(.*?)\s*\(([A-Za-z]{2,3})\)\s*$", str(name or ""))
    base, team = (m.group(1), m.group(2).upper()) if m else (str(name or ""), None)
    x = unicodedata.normalize("NFKD", base).encode("ascii", "ignore").decode().lower()
    x = re.sub(r"\b([a-z])\.(?=[a-z]{2,})", r"\1 ", x)   # "J.Michael" -> "j michael" ("A.J." stays "aj")
    x = re.sub(r"['’`.]", "", x); x = re.sub(r"\b(jr|sr|ii|iii|iv|v)\b", "", x)
    return re.sub(r"[^a-z0-9]+", " ", x).strip(), team


# Nicknames that books and the id tables spell both ways; each name maps to one canonical first name. Hand-set Dec 18
# 2026 from the Week 15 unmatched list (NUMBERS N143); a first name not here is used as written.
NICK = {"cam": "cameron", "chig": "chigoziem", "mike": "michael", "matt": "matthew", "mitch": "mitchell",
        "nick": "nicholas", "chris": "christopher", "greg": "gregory", "jake": "jacob", "ben": "benjamin",
        "reggie": "reginald", "irv": "irvin", "drew": "andrew", "pat": "patrick", "kc": "kevin", "bam": "zonovan",
        "andy": "andrew", "tony": "anthony", "joe": "joseph", "will": "william", "zach": "zachary", "josh": "joshua",
        "dan": "daniel", "danny": "daniel", "jon": "jonathan", "sam": "samuel", "tom": "thomas", "woody": "joquavious", "andres": "andrew"}
FANTASY_POS = ("QB", "RB", "WR", "TE", "K")
TEAMS = {"ARI": "arizona cardinals", "ATL": "atlanta falcons", "BAL": "baltimore ravens", "BUF": "buffalo bills",
         "CAR": "carolina panthers", "CHI": "chicago bears", "CIN": "cincinnati bengals", "CLE": "cleveland browns",
         "DAL": "dallas cowboys", "DEN": "denver broncos", "DET": "detroit lions", "GB": "green bay packers",
         "HOU": "houston texans", "IND": "indianapolis colts", "JAX": "jacksonville jaguars", "KC": "kansas city chiefs",
         "LV": "las vegas raiders", "LAC": "los angeles chargers", "LAR": "los angeles rams", "MIA": "miami dolphins",
         "MIN": "minnesota vikings", "NE": "new england patriots", "NO": "new orleans saints", "NYG": "new york giants",
         "NYJ": "new york jets", "PHI": "philadelphia eagles", "PIT": "pittsburgh steelers", "SF": "san francisco 49ers",
         "SEA": "seattle seahawks", "TB": "tampa bay buccaneers", "TEN": "tennessee titans", "WAS": "washington commanders"}
TEAM_ALIAS = {"JAC": "JAX", "LA": "LAR", "WSH": "WAS", "GBP": "GB", "KCC": "KC", "NEP": "NE", "NOS": "NO", "SFO": "SF",
              "TBB": "TB", "LVR": "LV"}


def canon(key):
    """A player key with its first name made canonical (NICK): "cam ward" and "cameron ward" -> "cameron ward"."""
    w = key.split(" ", 1)
    return (NICK.get(w[0], w[0]) + (" " + w[1] if len(w) > 1 else "")).strip()


def team_defense(name):
    """A team D/ST spelling ("BUF Bills D/ST", "Houston Texas Defense", "Green Bay Packers Defense/ST") -> its team
    abbreviation, else None."""
    k = player_key(name)[0]
    if not re.search(r"\b(d st|dst|defense|defence)\b", k):
        return None
    head = re.sub(r"\b(d st|dst|defense|defence|st)\b", " ", k).split()
    if head and head[0].upper() in TEAMS or head and head[0].upper() in TEAM_ALIAS and head[0].upper() != "LA":
        return TEAM_ALIAS.get(head[0].upper(), head[0].upper())
    words = set(head)
    by_nick = [ab for ab, full in TEAMS.items() if full.rsplit(" ", 1)[1] in words]
    if len(by_nick) == 1:
        return by_nick[0]
    by_city = [ab for ab, full in TEAMS.items() if all(c in words for c in full.rsplit(" ", 1)[0].split())]
    return by_city[0] if len(by_city) == 1 else None   # "New York" / "Los Angeles" alone name two teams


def id_index(db_rows, sleeper_names):
    """{canonical key: {sleeper id: (pos, team)}} from DynastyProcess's db_playerids rows (dicts with name,
    merge_name, position, team, sleeper_id) and data/sleeper-names.json's "p" map ({id: [name, pos, team, ...]}),
    fantasy positions only (other positions' names go in idx["__other__"], so a defender is never fuzzy-matched to an
    offensive player). Sleeper's list covers rookies db_playerids hasn't given a Sleeper id yet; its team is the
    current one (db_playerids' can be years old), kept as the third item. A hyphenated surname is also indexed under
    each part ("Jacory Croskey-Merritt" -> "jacory merritt")."""
    idx = {"__other__": set()}
    def keys(name):
        k = canon(player_key(name)[0]); out = {k}
        w = re.sub(r"\b(jr|sr|ii|iii|iv|v)\b\.?", "", str(name)).split()
        if len(w) >= 2 and "-" in w[-1]:
            out |= {canon(player_key(" ".join(w[:-1] + [part]))[0]) for part in w[-1].split("-") if part}
        return out
    def put(name, sid, pos, team, current=False):
        if not name:
            return
        if pos not in FANTASY_POS:
            idx["__other__"].update(keys(name)); return
        if sid in (None, ""):
            return
        try:
            sid = str(int(float(sid)))
        except (TypeError, ValueError):
            return
        t = TEAM_ALIAS.get(str(team or "").upper(), str(team or "").upper()) or None
        t = None if t in ("FA", "") else t
        for k in keys(name):
            old = idx.setdefault(k, {}).get(sid)
            if old is None or (current and t):
                idx[k][sid] = (pos, t if (current or old is None) else old[1], bool(current and t) or bool(old and old[2]))
    for r in db_rows:
        for nm in (r.get("name"), r.get("merge_name")):
            if isinstance(nm, str):
                put(nm, r.get("sleeper_id"), r.get("position"), r.get("team"))
    for sid, v in (sleeper_names or {}).items():
        if isinstance(v, list) and len(v) >= 3:
            put(v[0], sid, v[1], v[2], current=True)
    return idx


def _market_pos(markets):
    m = set(markets or ())
    if m & {"k_pts", "fgm"}:
        return {"K"}
    if m & {"pass_yds", "pass_tds"}:
        return {"QB"}
    if m & {"rec_yds", "rec", "rush_yds"}:
        return {"RB", "WR", "TE"}
    return set(FANTASY_POS)


def match_player(name, idx, markets=None, fuzzy=0.92):
    """(sleeper id, position, how) for a priced player, or None. how: exact (the canonical key), fuzzy (one close
    spelling, ratio >= `fuzzy`, unique), or ambiguous candidates broken by the name's team tag, then by the markets'
    position, then by having a team. Team D/STs aren't players: team_defense() handles them."""
    key, tag = player_key(name)
    tag = TEAM_ALIAS.get(tag or "", tag)
    k = canon(key); how = "exact"; cands = idx.get(k) if k != "__other__" else None
    # a close spelling only for a name with a fantasy market beyond anytime TD (defenders get anytime TD prices) and
    # not a known non-fantasy player's name
    real = markets is None or bool(set(markets) - {"td"})
    if not cands and fuzzy and k and real and k not in idx.get("__other__", ()):
        import difflib
        near = [c for c in difflib.get_close_matches(k, [x for x in idx if x != "__other__"], n=3, cutoff=fuzzy)]
        if len(near) == 1:
            cands, how = idx[near[0]], "fuzzy"
    if not cands:
        return None
    pool = list(cands.items())
    for keep in (lambda c: tag and c[1][1] == tag, lambda c: c[1][0] in _market_pos(markets), lambda c: c[1][2], lambda c: c[1][1]):
        if len(pool) > 1 and any(keep(c) for c in pool):
            pool = [c for c in pool if keep(c)]
    if len(pool) > 1:
        return None
    if markets is not None and pool[0][1][0] not in _market_pos(markets):
        return None
    return pool[0][0], pool[0][1][0], how


def consensus(rows):
    """{player key: {stat: (mean, books)}} from one week's rows (dicts with the propslog columns); spellings of one
    name are merged (player_key)."""
    orr, d_or = book_overrounds(rows)
    per = {}
    for r in rows:
        m = MARKETS.get(r["market"])
        if not m:
            continue
        stat, kind = m
        p, how = p_over_of(r, orr, d_or)
        if p is None:
            continue
        if kind == "anytime":
            if r.get("point") not in (None, 0.5) and r.get("yes") is None:
                continue   # an Over line above 0.5 TDs is a 2+ TD market, not anytime
            mean = -math.log(1 - p)
        elif r.get("point") is None:
            continue
        elif kind == "poisson":
            mean = poisson_mean(float(r["point"]), p)
        else:
            mean = normal_mean(float(r["point"]), p, stat)
        per.setdefault(player_key(r["player"])[0], {}).setdefault(stat, []).append(mean)
    return {pl: {s: (statistics.median(v), len(v)) for s, v in st.items()} for pl, st in per.items()}


def fantasy(stats, weights):
    return sum(w * stats[s][0] for s, w in weights.items() if s in stats)


CORE = {"QB": ("pass_yds", "pass_tds", "pass_int"), "RB": ("rush_yds", "td"), "WR": ("rec_yds", "rec", "td"),
        "TE": ("rec_yds", "rec", "td"), "K": ("k_pts",)}   # N140: markets a position needs for a complete number


def implied(stats, pos):
    """prop_implied_ppr / _qb6 / _k for one player, and whether his position's core markets are all there."""
    out = {"complete": all(s in stats for s in CORE.get(pos, ())), "markets": sorted(stats)}
    if pos == "K":
        out["prop_implied_k"] = stats["k_pts"][0] if "k_pts" in stats else None
        return out
    out["prop_implied_ppr"] = fantasy(stats, PPR)
    if pos == "QB":
        out["prop_implied_qb6"] = fantasy(stats, qb6_weights())
    return out


def load_week(path):
    with gzip.open(path, "rt", encoding="utf-8") as f:
        doc = json.load(f)
    cols = doc.get("cols") or []
    return [dict(zip(cols, r)) for g in doc.get("games", {}).values() for r in g.get("rows", [])], doc
