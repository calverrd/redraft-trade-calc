#!/usr/bin/env python3
"""Weekly Report column, written automatically every Tuesday from the edition's own numbers.

Usage: python scripts/report/write_column.py REPO_DIR [--force] [--out FILE]

Reads   data/reports/index.json -> the newest edition (data/reports/<season>-wNN.json),
        data/stats/<season>.json  (game rows: who missed the games a riser played, and how big their role was before),
        data/depth-chart.json     (Sleeper depth order and injury status, refreshed every morning by update-ktc).
Writes  data/reports/<season>-wNN.article.json with "auto": true, and sets the edition's article flag in index.json.
A column without "auto" (written by hand) is never replaced unless --force. --out writes somewhere else (a dry run).

What it says, and why (the rates quoted are the edition's own graded numbers, 2016-2025):
 - Biggest role jumps -> BUY: plan on "expect next" for points (risers keep under half their jump), but their trade values
   kept rising after the flag (graded value block, Dec 8 2026). A jump that came while the team's usual player at that
   position (bigger role before) missed those games -> HOLD: plan on less once he plays, but don't rush to sell (risers
   whose starter came back still gained value). Small roles (expect under 8) -> WATCH.
 - (Dec 8, patch 61) A riser whose newest game fell off (snap share or that game's role score 15+ under his other recent
   games) -> WATCH, "wait a game": those risers' trade values beat similar players by about 4% over six weeks against 26%
   for the rest (2020-2025, both halves; GRADED late in build_report.py). A teammate back in his newest game is a points
   caution only (35 risers, too few to grade value). Expect next is the same rule for every riser.
 - Biggest role drops -> DOWNGRADE (drops stick more than jumps). Newest game under half his usual snaps -> WATCH,
   or INJURY when Sleeper lists him.
 - A riser and a faller on the same team and position share one takeaway.
 - Running hot (most points over workload) -> HOLD: his points likely dip, but values of players running hot kept rising,
   so it is not a dynasty sell. Running cold on a big workload -> SELL-LEAN (Dec 9; was SELL): the points rebound is small and their values kept
   sliding. (Until Dec 8 2026 these were SELL HIGH and BUY; the value grading reversed both.)
 - Rookie or Year 2-3 hit odds that moved a lot -> a dynasty line on that player.
 - Top-24 / top-12 odds for each featured mover (the code calls them starter_odds; the page never says "starter" for them,
   since starter elsewhere means a 12+ PPG season): the chance he scores like a top-24 RB / WR (top-12 TE) over the next five weeks,
   from Expect next and his season PPG against this week's cut line, and for TEs his current role score too (Dec 10;
   logistic, scripts/report/bt_odds.py). Fit on 2016-2021 flagged movers and tested on 2022-2025: Brier skill 28% RB,
   26% WR, 26% TE (23% before the role score; walk-forward 2019-25 21.6% -> 24.0%, better in 6 of 7 seasons); most
   probability bins within 10 points of what happened, the worst off by 16 (RB 40-60%: said 49%, got 65%). A single "WR2" label was tested too and dropped: right about half the time, no better than season rank.
(redraft-trade-calc) Copied from dynasty-trade-calc (commit e9be521). Changed for this site: no dynasty trade-value lines
(V is always empty, so every "for a dynasty trade" sentence and the rookie lines stay out), data/depth-chart.json comes from
scripts/build_redraft_data.py, and a player running hot is a SELL-LEAN, not a HOLD: the dynasty HOLD rested on his trade
value still rising over six months, which a redraft league doesn't care about; his points from here are what the edition grades.
It does not read the news. Self-check: every number in the text must come from the data it was built from, and the
column needs at least two takeaways; otherwise nothing is written and the Report tab shows the numbers alone.
"""
import json, math, os, re, sys
from datetime import datetime, timezone

ODDS = {"RB": {"k": 24, "b0": -0.3109, "w": [0.0375, 0.2367], "n": 2178}, "WR": {"k": 24, "b0": -0.2724, "w": [0.1868, 0.126], "n": 3920}, "TE": {"k": 12, "b0": -0.8471, "w": [0.0963, 0.1435, 0.2654], "n": 1670}}   # bt_odds.py, all 2016-2025 movers
OUTISH = re.compile(r"^(IR|PUP|NFI|Sus|Out|Doubtful)", re.I)        # Questionable players usually play: not "out"
TEAM = {"ARI": "Arizona", "ATL": "Atlanta", "BAL": "Baltimore", "BUF": "Buffalo", "CAR": "Carolina", "CHI": "Chicago",
        "CIN": "Cincinnati", "CLE": "Cleveland", "DAL": "Dallas", "DEN": "Denver", "DET": "Detroit", "GB": "Green Bay",
        "HOU": "Houston", "IND": "Indianapolis", "JAX": "Jacksonville", "KC": "Kansas City", "LA": "the Rams", "LAR": "the Rams",
        "LAC": "the Chargers", "LV": "Las Vegas", "MIA": "Miami", "MIN": "Minnesota", "NE": "New England", "NO": "New Orleans",
        "NYG": "the Giants", "NYJ": "the Jets", "PHI": "Philadelphia", "PIT": "Pittsburgh", "SEA": "Seattle", "SF": "San Francisco",
        "TB": "Tampa Bay", "TEN": "Tennessee", "WAS": "Washington"}


def a_n(num):
    """'a' or 'an' before a printed number (an 8.2, an 11.5, an 18-point)."""
    head = num.split(".")[0]
    return "an" if head.startswith("8") or head in ("11", "18") else "a"


class Col:
    """Builds the text and remembers every number it prints, so the self-check can prove none was made up."""
    def __init__(self): self.used = set()

    def n(self, x, d=1):                     # a number as printed: d decimals
        s = f"{float(x):.{d}f}"; self.used.add(s); return s

    def pc(self, x):                         # a percentage that is already 0-100
        s = f"{float(x):.0f}"; self.used.add(s); return s + "%"

    def take(self, text):                    # text that already carries numbers from the data (build_report's "why" lines)
        for t in re.findall(r"\d+(?:\.\d+)?", text): self.used.add(t)
        return text


def _br():
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import build_report as br                               # the same loader, PPR scoring and Sleeper statuses as the edition
    return br


DYNASTY_WORDS = re.compile(r"\b(dynasty|KTC|KeepTradeCut|trade values?|rookie hit odds|six months)\b", re.I)


def dynasty_words(text):
    """(redraft-trade-calc) dynasty-only wording found in the column text (sorted, lower case); [] = clean."""
    return sorted({m.group(0).lower() for m in DYNASTY_WORDS.finditer(text)})


def load_stats(root, season):
    return _br().load_stats(root, season)[1]


def cut_lines(S, W):
    """PPG of the k-th best player at each position through week W (k = 24 RB/WR, 12 TE), half the weeks played."""
    mg, out = max(3, math.ceil(W / 2)), {}
    for pos, o in ODDS.items():
        v = sorted([sum(r["fp"] for r in g) / len(g) for p in S.values() if p["pos"] == pos
                    for g in [[r for r in p["rows"] if r["w"] <= W]] if len(g) >= mg], reverse=True)
        if len(v) >= o["k"]: out[pos] = v[o["k"] - 1]
    return out


def starter_odds(S, CUT, m, W):
    o, c = ODDS.get(m["pos"]), CUT.get(m["pos"])
    gid, p = find(S, m, W)
    if not o or c is None or not p: return None
    g = [r for r in p["rows"] if r["w"] <= W]
    if not g: return None
    z = o["b0"] + o["w"][0] * (m["exp"] - c) + o["w"][1] * (sum(r["fp"] for r in g) / len(g) - c)
    if len(o["w"]) > 2: z += o["w"][2] * (m["now"] - 50) / 10   # TE: his current role score (Dec 10)
    # (Dec 18, Gemini WR-A4) never "about a 0%" or "100% chance": 5-point steps held to 5-95%
    return max(5, min(95, 5 * round(20 / (1 + math.exp(-z))))), o["k"]


def depth_index(root):
    try: dc = json.load(open(os.path.join(root, "data/depth-chart.json")))
    except Exception: return {}
    out = {}
    for tm, rows in (dc.get("teams") or {}).items():
        for r in rows:                       # [sleeper id, name, depth position, order, injury, gsis id]
            # (Dec 17, swarm Pass 2) the depth chart uses Sleeper's LAR, the stats files and editions nflverse's LA (the only
            # code that differs): before, borrowed() never matched a Rams player
            if len(r) >= 6 and r[5]: out[r[5]] = dict(tm={"LAR": "LA"}.get(tm, tm), dpos=r[2], o=r[3], inj=r[4] or "")
    return out


def same_group(pos, dpos):
    return (pos == "WR" and dpos in ("WR", "LWR", "RWR", "SWR")) or pos == dpos


def find(S, m, W=None):
    # (Dec 18, Gemini's note on WR-A6) his team as of week W (his last row at or before it), not his newest row: on a rerun of
    # an old week, a player traded since would otherwise not be found
    for gid, p in S.items():
        rs = [r for r in p["rows"] if W is None or r["w"] <= W]
        if p["n"] == m["n"] and p["pos"] == m["pos"] and rs and rs[-1]["tm"] == m["tm"]: return gid, p
    return None, None


def borrowed(S, DI, m, W):
    """The team's usual player at his position who missed the games this riser's jump came in, if any."""
    gid, p = find(S, m, W)
    if not p: return None
    nw = [r["w"] for r in p["rows"] if r["w"] <= W][-m["g_now"]:]
    if not nw: return None
    start, best = min(nw), None
    for tid, t in S.items():
        if tid == gid or t["pos"] != m["pos"]: continue
        before = [r for r in t["rows"] if r["tm"] == m["tm"] and r["w"] < start]
        played = [r for r in t["rows"] if r["tm"] == m["tm"] and r["w"] in nw]
        if len(before) < 2 or len(played) > 1: continue
        x = sum(r["xfp"] for r in before) / len(before)
        # borrowed role: teammate 8+ xFP, 3+ above him: NUMBERS.md N44, no source (R24)
        if x < max(8.0, (m["xfp_was"] or 0) + 3): continue
        dep = DI.get(tid)
        if not dep or dep["tm"] != m["tm"] or not same_group(m["pos"], dep["dpos"]): continue   # traded or released since
        me = DI.get(gid)
        ahead = bool(me and m["pos"] == "RB" and me["dpos"] == dep["dpos"] and dep["o"] < me["o"])
        cand = dict(n=t["n"], xfp=x, missed=len(nw) - len(played), games=len(nw), inj=dep["inj"], out=bool(OUTISH.match(dep["inj"])), ahead=ahead)
        if not best or x > best["xfp"]: best = cand
    return best


def dynasty(C, E, name):
    return None   # (redraft-trade-calc) rookie / Year 2-3 odds lines are dynasty-only; never written here (the code below is the original)
    for r in E.get("rookies") or []:
        if r["n"] == name and r.get("ago4") is not None:
            return f"Dynasty: his rookie hit odds ({C.n(r['mark'], 0)}+ PPG in Year 2 or 3) went from {C.pc(r['ago4'])} to {C.pc(r['now'])} in four games."
    # (Dec 18, Gemini WR-A3) the rules report.html's oddsLbl follows (Swarm Pass 2): a settled player already hit ("hit", not
    # "100%"); a Year 2 player's odds cover Year 2 or 3; a QB who sat as a rookie moved from his pre-draft odds; a player who
    # hit as a rookie is chasing another such season
    for r in E.get("live") or []:
        if r["n"] == name:
            mk, again = C.n(r["mark"], 0), bool(r.get("rky_hit"))
            base = "his pre-draft odds" if r.get("sat") else "after his rookie year"
            if r.get("stage") == "settled":
                return f"Dynasty: he has hit {'another' if again else 'a'} {mk}+ PPG season in Year {C.n(2, 0)} (his odds were {C.pc(r['was'])}, {base})."
            when = f"this year (his Year {C.n(3, 0)})" if r.get("stage") == "y3" else f"in Year {C.n(2, 0)} or {C.n(3, 0)}"
            return (f"Dynasty: his odds of {'another' if again else 'a'} {mk}+ PPG season {when} moved from {C.pc(r['was'])} ({base}) "
                    f"to {C.pc(r['now'])}{' (he hit as a rookie)' if again else ''}.")
    return None


def why(C, m):
    return C.take("; ".join(m["why"])) if m.get("why") else None


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    force = "--force" in sys.argv
    out_path = sys.argv[sys.argv.index("--out") + 1] if "--out" in sys.argv else None
    if out_path in args: args.remove(out_path)
    ROOT = args[0]; rep = os.path.join(ROOT, "data/reports")
    idx = json.load(open(os.path.join(rep, "index.json")))["editions"]
    if not idx: print("no edition yet"); return
    ed = idx[0]; E = json.load(open(os.path.join(rep, ed["file"])))
    art_path = out_path or os.path.join(rep, ed["file"][:-5] + ".article.json")
    if not out_path and os.path.exists(art_path) and not force:
        try: cur = json.load(open(art_path))
        except Exception: cur = {}
        if not cur.get("auto"): print(f"{os.path.basename(art_path)} was written by hand; leaving it"); return
    season, W = E["season"], E["recap"]
    S, DI = load_stats(ROOT, season), depth_index(ROOT)
    # (Dec 8) Sleeper's status, every player: depth.json (all IR / PUP / NFI / Sus / Out / Doubtful players), then the depth
    # chart's injury column (only players with a depth-chart slot, so IR players are often missing there)
    INJ = _br().sleeper_injuries(ROOT)
    def status(n, pos, tm, m=None):
        if m is not None and m.get("inj"): return m["inj"]
        for gid, p in S.items():
            rs = [r for r in p["rows"] if r["w"] <= W]   # (Dec 18) his team as of the edition's week, as find()
            if p["n"] == n and p["pos"] == pos and rs and rs[-1]["tm"] == tm:
                st = INJ.get(str(p.get("sl") or ""), [""])[0]
                return st or (DI.get(gid) or {}).get("inj", "")
        return ""
    CUT = cut_lines(S, W)
    G, C = E.get("graded") or {}, Col()
    for k in ("up_kept", "up_beat", "down_kept", "down_bust", "field_bust", "hot_back", "hot_less", "cold_closed", "cold_more"):
        if k not in G: sys.exit(f"graded.{k} missing from the edition; no column written")
    # the graded rates and the week numbers are data too
    for v in [W, W + 1, 8] + [G[k] for k in G if isinstance(G[k], (int, float))] + re.findall(r"\d+", str(G.get("seasons", "2016-2025"))): C.used.add(str(v))
    # (Dec 8) trade value after a flag (build_report.py VALUE); older editions don't have it and keep the points-only text
    V = G.get("value") or {}
    V = {}   # (redraft-trade-calc) no dynasty trade-value grades on this site   # (Dec 10) older records were in DynastyProcess units; say nothing rather than overstate
    for v in [abs(V[k]) for k in V if isinstance(V[k], (int, float))] + re.findall(r"\d+", str(V.get("seasons", ""))): C.used.add(str(v))
    # (Dec 11) the site writes year ranges with an en dash ("2016–2025"); the edition stores them with a hyphen
    G = dict(G, seasons=re.sub(r"(\d{4})-(\d{4})", "\\1–\\2", str(G.get("seasons", "2016-2025"))))
    if V: V = dict(V, seasons=re.sub(r"(\d{4})-(\d{4})", "\\1–\\2", str(V.get("seasons", ""))))

    # (Dec 8, patch 61) what a riser's newest game says (build_report.py newest_game; GRADED late). Older editions have no "late".
    L = G.get("late") or {}
    for v in [L[k] for k in L if isinstance(L[k], (int, float))]: C.used.add(str(v))

    def late_bits(z):
        b_ = []
        if z["snap"] <= z["snap_was"] - 15: b_.append(f"{C.pc(z['snap'])} of snaps ({C.pc(z['snap_was'])} in his other recent games)")
        if z["role"] <= z["role_was"] - 15: b_.append(f"a role score of {C.n(z['role'], 0)} ({C.n(z['role_was'], 0)} before it)")
        return " and ".join(b_)

    def late_txt(m, skip_back=None):
        """(sentence or None, fell off?) for a riser's newest game."""
        z = m.get("late")
        if not z or not L: return None, False
        out = []
        if z["off"]:
            out.append(f"One caution: in Week {C.n(z['w'], 0)}, his newest game, he had {late_bits(z)}. Risers whose newest game fell off like this kept "
                       f"about {C.pc(L['off_kept'])} of their points jump ({C.pc(L['clean_kept'])} for risers whose newest game held, {G.get('seasons', '2016-2025')}). "
                       # (redraft-trade-calc) the dynasty text went on to trade values six weeks out (L off_beat / clean_beat); left out here
                       "Expect next already counts that game. Wait a game before you trade for him.")
        if z.get("back") and z["back"] != skip_back:
            out.append(f"{z['back']} played again in Week {C.n(z['w'], 0)}. Risers whose teammate came back like that kept about {C.pc(L['back_kept'])} of their points jump "
                       f"({C.n(L['back_n'], 0)} risers, {G.get('seasons', '2016-2025')}). Plan on a smaller share while both play.")   # (redraft-trade-calc) dynasty: "too few to say what it does to trade value"
        return (" ".join(out) or None), bool(z["off"])

    big = lambda m: max(m["xfp_now"] or 0, m["xfp_was"] or 0) >= 8
    imp = lambda m: abs(m["d"]) * max(m["xfp_now"] or 0, m["xfp_was"] or 0)
    # a role score also moves with points scored; only call it more (less) work when the workload itself moved the same way
    ups = sorted([m for m in E.get("up") or [] if big(m) and (m["xfp_now"] or 0) > (m["xfp_was"] or 0)
                  and not OUTISH.match(status(m["n"], m["pos"], m["tm"], m))], key=imp, reverse=True)
    downs = sorted([m for m in E.get("down") or [] if big(m) and (m["xfp_now"] or 0) < (m["xfp_was"] or 0)], key=imp, reverse=True)
    takes, notes, seen = [], {}, set()

    def odds_line(m):
        so = starter_odds(S, CUT, m, W)
        if not so: return None
        pct, k = so
        pp = C.pc(pct)
        return f"Next five weeks: about {a_n(pp[:-1])} {pp} chance he scores like a top-{C.n(k, 0)} {m['pos']}."

    def up_take(m, pair=None):
        b = borrowed(S, DI, m, W)
        if b and pair and b["n"] == pair["n"]: pair = None        # he mostly missed those games: a borrowed role, not a lost one
        lt, off = late_txt(m, skip_back=b["n"] if b else None)
        p = [f"Over his last {C.n(m['g_now'], 0)} games: {why(C, m) or 'a steadier role'}. His role score went from {C.n(m['was'], 0)} to {C.n(m['now'], 0)}, "
             f"worth {C.n(m['xfp_now'])} expected points a game (it was {C.n(m['xfp_was'])})."]
        if pair:
            p.append(f"{pair['n']} went the other way: {why(C, pair) or 'a smaller role'}, role score {C.n(pair['was'], 0)} to {C.n(pair['now'], 0)}.")
        if b and not b["out"]:
            tag = "HOLD"
            p.append(f"Most of this came while {b['n']} missed {('all ' + C.n(b['games'], 0)) if b['missed'] == b['games'] else (C.n(b['missed'], 0) + ' of those ' + C.n(b['games'], 0))} games. {b['n']} averaged {C.n(b['xfp'])} expected points a game before that, "
                     f"and Sleeper no longer lists him as out{' and has him ahead on the depth chart' if b['ahead'] else ''}. That makes this a borrowed role: plan on less once {b['n']} plays."
                     + (f" Don't rush to sell, though: on {V['seasons']}, risers whose starter came back still tended to gain trade value on similar players over the next six weeks." if V else ""))
            h = f"{m['n']}'s bigger role came with {b['n']} out"
        elif b:
            tag = "HOLD"
            p.append(f"{b['n']}, who averaged {C.n(b['xfp'])} expected points a game before this, is listed {b['inj']} on Sleeper. The role is {m['n']}'s while {b['n']} is out; "
                     f"start him, but it is borrowed, not won.")
            h = f"{m['n']} has the {TEAM.get(m['tm'], m['tm'])} role while {b['n']} is out"
        else:
            # BUY at 8+ expected xFP: NUMBERS.md N44, no source (R24)
            tag = "BUY" if (m["exp"] or 0) >= 8 and not off else "WATCH"          # a bigger role that is still small, or one that fell off in his newest game: watch
            h = (f"{m['n']} has passed {pair['n']}" if pair and m["now"] > pair["now"] else
                 f"{m['n']} is closing on {pair['n']}" if pair else f"{m['n']} is getting a bigger role")
            if off: h += f", but Week {C.n(m['late']['w'], 0)} fell off"
        p.append(f"Plan on about {C.n(m['exp'])} points a game from here, not the {C.n(m['fp_now'])} he has averaged lately: on {G.get('seasons', '2016-2025')}, "
                 f"flagged risers kept about {C.pc(G['up_kept'])} of their jump and {C.pc(G['up_beat'])} beat their own season average afterward.")
        kv = m.get("ktc_sf")   # (Dec 17, swarm Pass 2) his KTC superflex value today, from the edition (build_report.py)
        if V and not b and not off and kv and kv >= V["cheap"]:
            # priced: the backtest says the market had mostly caught up, so no "buy before the price catches up" (N120)
            C.used.add(str(int(kv)))
            p.append(f"For a dynasty trade, he's already priced: at {int(kv):,} on KTC he's above the {V['cheap']:,} line, and on {V['seasons']} "
                     f"{C.pc(V['up_priced_beat'])} of risers that pricey gained on similar players (about {V['up_priced_6w']}% in six weeks, {V['up_priced_6m']}% by six months), "
                     f"against {C.pc(V['up_cheap_beat'])} of cheaper ones. Start him; don't pay up for the role.")
        elif V and not b and not off: p.append(f"For a dynasty trade, the market is slow on this: on {V['seasons']}, {C.pc(V['up_beat'])} of flagged risers gained on similar players (same "
                                 f"position, age and price) over the next six weeks, about {V['up_6w']}% in value and {V['up_6m']}% by six months. The edge is in the cheaper ones: "
                                 f"{C.pc(V['up_cheap_beat'])} of risers valued under {V['cheap']:,} gained on their peers, against {C.pc(V['up_priced_beat'])} of pricier ones, whose bigger role the market had mostly priced."
                                 + (f" At {int(kv):,} he's one of the cheaper ones. Buy before the price catches up." if kv and not C.used.add(str(int(kv))) else " Buy before the price catches up."))
        if lt: p.append(lt)
        ol = odds_line(m)
        if ol: p.append(ol)
        dy = dynasty(C, E, m["n"])
        if dy: p.append(dy)
        takes.append(dict(h=h, tag=tag, who=[m["n"]] + ([pair["n"]] if pair else []) + ([b["n"]] if b else []), p=p))
        k = len(takes)
        notes[m["n"]] = dict(tag=tag, t=f"Takeaway {k}. Role score {C.n(m['was'], 0)} to {C.n(m['now'], 0)}; expect about {C.n(m['exp'])} a game." + (" His newest game fell off: wait a game." if off else ""))   # the specifics show beside the note (report.html / Scout)
        if pair: notes[pair["n"]] = dict(tag="DOWNGRADE", t=f"Takeaway {k}. Role score {C.n(pair['was'], 0)} to {C.n(pair['now'], 0)} as {m['n']} took work.")
        seen.update([m["n"]] + ([pair["n"]] if pair else []))

    def down_take(m):
        st_ = status(m["n"], m["pos"], m["tm"], m); dep = dict(inj=st_) if st_ else None
        p = [f"Over his last {C.n(m['g_now'], 0)} games: {why(C, m) or 'a smaller role'}. Role score {C.n(m['was'], 0)} to {C.n(m['now'], 0)}, "
             f"{C.n(m['xfp_now'])} expected points a game (it was {C.n(m['xfp_was'])})."]
        if dep and dep["inj"]:
            tag, h = "INJURY", f"{m['n']} is listed {dep['inj']}"
            p.append(f"Sleeper lists him {dep['inj']}, which may explain the drop. Check the news before you sell.")
        elif m.get("lim"):
            tag, h = "WATCH", f"{m['n']}'s newest game was a fraction of his usual snaps"
            p.append("His newest game was under half his usual snaps: hurt, benched or eased in. Check which before you sell.")
        else:
            tag, h = "DOWNGRADE", f"{m['n']} is losing work"
        p.append(f"Drops stick more than jumps: on {G.get('seasons', '2016-2025')}, {C.pc(G['down_bust'])} of flagged fallers went under 8 points a game over the next "
                 f"two to three games, against {C.pc(G['field_bust'])} of everyone. Expect about {C.n(m['exp'])} a game."
                 + (f" His trade value is mostly priced already: flagged fallers trailed similar players about as often as not ({C.pc(100 - V['down_beat'])}), by about {abs(V['down_6w'])}% over the next six weeks." if V else ""))
        ol = odds_line(m)
        if ol: p.append(ol)
        dy = dynasty(C, E, m["n"])
        if dy: p.append(dy)
        takes.append(dict(h=h, tag=tag, who=[m["n"]], p=p))
        notes[m["n"]] = dict(tag=tag, t=f"Takeaway {len(takes)}. Role score {C.n(m['was'], 0)} to {C.n(m['now'], 0)}.")
        seen.add(m["n"])

    # 1-2: the biggest jumps (paired with a same-team faller when there is one), 3-4: the biggest drops
    for m in ups[:2]:
        pair = next((x for x in downs if x["tm"] == m["tm"] and x["pos"] == m["pos"] and x["n"] not in seen), None)
        up_take(m, pair)
    for m in [x for x in downs if x["n"] not in seen][:2]: down_take(m)
    # 5: running hot (hold: points dip, value keeps rising), 6: running cold on a big workload (sell: values keep sliding)
    # hot / cold picks (6+ games, 4+ over; 12+ xFP, 3+ under): NUMBERS.md N44, no source (R24)
    hot = next((r for r in E.get("hot") or [] if r[0] not in seen and r[3] >= 6 and r[4] - r[5] >= 4 and not OUTISH.match(status(r[0], r[1], r[2]))), None)
    if hot:
        n_, pos, tm, g, fp, xfp = hot
        hp = [f"{n_} has scored {C.n(fp)} points a game on a workload worth {C.n(xfp)} ({g} games). On {G.get('seasons', '2016-2025')}, players running this hot gave back "
              f"about {C.pc(G['hot_back'])} of the extra and {C.pc(G['hot_less'])} scored less from here"
              + (f", though so did {C.pc(V['hot_ctl_less'])} of players scoring as much without the gap. Plan on less for your lineup." if V else ". Plan on less for your lineup.")]
        if V: hp.append(f"Don't sell him on that: on {V['seasons']}, {C.pc(V['hot_beat'])} of players running this hot gained trade value on similar players "
                        f"(same position, age and price) over the next six weeks, about {V['hot_6w']}% then and {V['hot_6m']}% by six months.")
        # (redraft-trade-calc) only this season counts here: a lean to sell, not a hold (the hold was about dynasty value)
        hp.append("In a redraft league only the rest of this season counts. Keep starting him if you need him, but he's a fair one to sell "
                  "if a league-mate pays for the recent points.")
        takes.append(dict(h=f"{n_} is scoring well over his workload", tag="SELL-LEAN", who=[n_], p=hp))
        C.used.add(str(g)); notes[n_] = dict(tag="SELL-LEAN", t=f"Takeaway {len(takes)}. {C.n(fp)} points a game on {a_n(C.n(xfp))} {C.n(xfp)}-point workload."); seen.add(n_)
    cold = next((r for r in E.get("cold") or [] if r[0] not in seen and r[3] >= 6 and r[5] >= 12 and r[5] - r[4] >= 3 and not OUTISH.match(status(r[0], r[1], r[2]))), None)
    if cold:
        n_, pos, tm, g, fp, xfp = cold
        cp = [f"{n_} has a workload worth {C.n(xfp)} points a game but has scored {C.n(fp)} ({g} games). Players this cold closed only about {C.pc(G['cold_closed'])} "
              f"of the gap and {C.pc(G['cold_more'])} scored more from here, so don't count on a bounce."]
        if V: cp.append(f"The market doesn't wait for one either: on {V['seasons']}, only {C.pc(V['cold_beat'])} of them kept up with similar players' trade values "
                        f"over the next six weeks (about {abs(V['cold_6w'])}% behind then, {abs(V['cold_6m'])}% by six months). Don't buy the dip; if he's yours, sell while the workload still props up his price.")
        tag_c = "SELL-LEAN" if V else "WATCH"   # (Dec 9 Scout audit S-08) one word with Scout: a lean, not a hard sell
        takes.append(dict(h=f"{n_}'s points are lagging his workload", tag=tag_c, who=[n_], p=cp))
        C.used.add(str(g)); notes[n_] = dict(tag=tag_c, t=f"Takeaway {len(takes)}. {a_n(C.n(xfp)).capitalize()} {C.n(xfp)}-point workload, {C.n(fp)} points a game."); seen.add(n_)
    # role score moved but the workload went the other way: the points moved it (a hot or cold stretch), say so
    for m in (E.get("up") or []) + (E.get("down") or []):
        if m["n"] in seen or m["n"] in notes: continue
        if (m["d"] > 0) != ((m["xfp_now"] or 0) > (m["xfp_was"] or 0)):
            notes[m["n"]] = dict(tag="HOLD", t=f"Role score {C.n(m['was'], 0)} to {C.n(m['now'], 0)}, but his workload went the other way "
                                               f"({C.n(m['xfp_was'])} to {C.n(m['xfp_now'])} expected points a game): the points moved it, not the role.")
    # risers Sleeper lists out (weekly Out / Doubtful; long-term ones never reach the edition): say so, no plan-on number
    for m in E.get("up") or []:
        st_ = status(m["n"], m["pos"], m["tm"], m)
        if OUTISH.match(st_) and m["n"] not in seen and m["n"] not in notes:
            notes[m["n"]] = dict(tag="INJURY", t=f"Role score {C.n(m['was'], 0)} to {C.n(m['now'], 0)}, but Sleeper lists him {st_}.")
    # short notes on the rest of the movers, for the Risers / Fallers cards
    for m in ups[2:10]:
        if m["n"] in seen or m["n"] in notes: continue
        b = borrowed(S, DI, m, W)
        if b and not b["out"]: notes[m["n"]] = dict(tag="HOLD", t=f"Role score {C.n(m['was'], 0)} to {C.n(m['now'], 0)}, mostly while {b['n']} missed games. {b['n']} is no longer listed out: plan on less, but don't rush to sell.")
        elif b: notes[m["n"]] = dict(tag="HOLD", t=f"Role score {C.n(m['was'], 0)} to {C.n(m['now'], 0)} with {b['n']} listed {b['inj']}. Borrowed while {b['n']} is out.")
        else:
            z = (m.get("late") or {}) if L else {}
            notes[m["n"]] = dict(tag="BUY" if (m["exp"] or 0) >= 8 and not z.get("off") else "WATCH",
                                 t=f"Role score {C.n(m['was'], 0)} to {C.n(m['now'], 0)}. Plan on about {C.n(m['exp'])} a game."
                                 + (" His newest game fell off: wait a game." if z.get("off") else ""))
    for m in downs[2:10]:
        if m["n"] in seen or m["n"] in notes: continue
        st_ = status(m["n"], m["pos"], m["tm"], m); dep = dict(inj=st_) if st_ else None
        if dep and dep["inj"]: notes[m["n"]] = dict(tag="INJURY", t=f"Role score {C.n(m['was'], 0)} to {C.n(m['now'], 0)}. Listed {dep['inj']} on Sleeper.")
        elif m.get("lim"): notes[m["n"]] = dict(tag="WATCH", t=f"Role score {C.n(m['was'], 0)} to {C.n(m['now'], 0)}; his newest game was under half his usual snaps.")
        else: notes[m["n"]] = dict(tag="DOWNGRADE", t=f"Role score {C.n(m['was'], 0)} to {C.n(m['now'], 0)}. Expect about {C.n(m['exp'])} a game.")

    C.used.update(str(i) for i in range(1, len(takes) + 1))   # "Takeaway 3." labels
    if len(takes) < 2: print(f"only {len(takes)} takeaway(s) this week; no column written (the tab shows the numbers alone)"); return
    lead = [t["who"][0] for t in takes[:2]]
    title = f"Week {W} roles: {lead[0]} and {lead[1]} lead the moves"
    # (Dec 9 audit W-02) the totals, not the 15 the edition keeps each way (older editions have no totals: the list length)
    n_up, n_dn = E.get("up_n", len(E.get("up") or [])), E.get("down_n", len(E.get("down") or []))
    dek = (f"{n_up} players' role scores jumped 8 or more over their last three games and {n_dn} fell. "
           f"Here is what the biggest moves mean for your lineup and your trades.")
    C.used.update({str(n_up), str(n_dn)})
    art = dict(season=season, week=E["week"], written=datetime.now(timezone.utc).strftime("%Y-%m-%d"), by="Automatic (from this week's numbers)",
               auto=True, title=title, dek=dek, takeaways=takes, notes=notes, sources=[])
    # self-check: every number printed must be one the data supplied
    text = " ".join([title, dek] + [t["h"] for t in takes] + [x for t in takes for x in t["p"]] + [v["t"] for v in notes.values()])
    names = " ".join(set([t2 for t in takes for t2 in t["who"]] + list(notes)))
    # (Dec 10, Gemini) thousands separators: "4,100" is one number, not "4" and "100"
    bad = [t for t in re.findall(r"\d+(?:\.\d+)?", re.sub(r"(?<=\d),(?=\d)", "", text)) if t not in C.used and t not in re.findall(r"\d+", names)]
    if bad: sys.exit(f"self-check failed, numbers not from the data: {sorted(set(bad))}; no column written")
    # (redraft-trade-calc) no dynasty market talk in a redraft column: a sentence that slipped through stops the write
    dyn = dynasty_words(text)
    if dyn: sys.exit(f"self-check failed, dynasty wording in a redraft column: {dyn}; no column written")
    tags = {"UPGRADE", "DOWNGRADE", "SELL HIGH", "SELL", "SELL-LEAN", "BUY", "HOLD", "WATCH", "INJURY"}
    assert all(t["tag"] in tags for t in takes) and all(v["tag"] in tags for v in notes.values())
    tmp = art_path + ".tmp"
    with open(tmp, "w") as f: json.dump(art, f, ensure_ascii=False, separators=(",", ":"))
    json.load(open(tmp)); os.replace(tmp, art_path)
    if not out_path:
        for e in idx:
            if e["file"] == ed["file"]: e["article"] = True
        with open(os.path.join(rep, "index.json"), "w") as f: json.dump(dict(editions=idx), f, separators=(",", ":"))
    print(f"wrote {os.path.basename(art_path)}: {len(takes)} takeaways, {len(notes)} notes ({', '.join(t['tag'] for t in takes)})")


if __name__ == "__main__":
    main()
