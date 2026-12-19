#!/usr/bin/env python3
"""Smoke test: how many priced players in one props log week get a Sleeper id (props_implied.match_player).

Counts the players priced in a fantasy market beyond anytime TD (yards, receptions, passing, kicking) separately from
anytime-TD-only names (most are defenders, who have no fantasy id), and team D/STs separately again. Also prints the
old rule (the exact name key against db_playerids alone) on the same players, for comparison.
usage: python3 -I tests/proj/check_props_match.py PROPSLOG_GZ DB_PLAYERIDS_CSV SLEEPER_NAMES_JSON [MIN_RATE]
Exits 1 if the fantasy-market match rate is below MIN_RATE (default 0.98).
"""
import csv, json, os, sys
from collections import Counter

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "scripts", "proj"))
import props_implied as PI  # noqa: E402

LOG, DB, SL = sys.argv[1:4]; MIN = float(sys.argv[4]) if len(sys.argv) > 4 else 0.98
rows, _ = PI.load_week(LOG)
mk, spell = {}, {}
for r in rows:
    k = PI.player_key(r["player"])[0]
    mk.setdefault(k, set()).add(PI.MARKETS.get(r["market"], ("?",))[0]); spell.setdefault(k, r["player"])
db = list(csv.DictReader(open(DB, encoding="utf-8")))
sl = (json.load(open(SL)) or {}).get("p", {})
idx = PI.id_index(db, sl)
old = {PI.player_key(r["name"])[0] for r in db if r.get("name") and r.get("sleeper_id") and r.get("position") in PI.FANTASY_POS}
dst = [k for k in mk if PI.team_defense(spell[k])]
pl = [k for k in mk if k not in dst]
real = [k for k in pl if mk[k] - {"td"}]; tdo = [k for k in pl if not mk[k] - {"td"}]
res = {k: PI.match_player(spell[k], idx, mk[k]) for k in pl}
hit = [k for k in real if res[k]]
rate = len(hit) / len(real) if real else 1.0
print(f"## Props id match: {os.path.basename(LOG)}")
print(f"priced names {len(mk)}: team D/ST spellings {len(dst)} -> {len({PI.team_defense(spell[k]) for k in dst})} teams "
      f"({sum(1 for k in dst if not PI.team_defense(spell[k]))} unresolved)")
print(f"players with a fantasy market beyond anytime TD: {len(real)}; matched {len(hit)} ({rate:.1%}) "
      f"{dict(Counter(res[k][2] for k in hit))}; old rule {sum(1 for k in real if k in old)}")
print(f"anytime-TD-only names: {len(tdo)}; matched {sum(1 for k in tdo if res[k])}; known non-fantasy players "
      f"(defenders) {sum(1 for k in tdo if not res[k] and PI.canon(k) in idx['__other__'])}")
print("unmatched with a fantasy market: " + (", ".join(f"{spell[k]} {sorted(mk[k])}" for k in real if not res[k]) or "none"))
print("fuzzy matches (check by eye): " + (", ".join(f"{spell[k]} -> {sl.get(res[k][0], [res[k][0]])[0]}" for k in hit if res[k][2] == "fuzzy") or "none"))
sys.exit(0 if rate >= MIN else 1)
