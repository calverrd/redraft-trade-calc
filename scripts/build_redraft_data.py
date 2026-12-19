"""Build data/players.json (player ID crosswalk) and data/values_redraft.json (cached FantasyCalc redraft values).

Usage:  python3 scripts/build_redraft_data.py [OUT_DIR]          (default OUT_DIR: data)

Sources (all public):
  - Sleeper's player list, https://api.sleeper.app/v1/players/nfl. Sleeper asks callers to fetch it at most once a
    day; this script is meant for a once-a-day run.
  - DynastyProcess' ID table (github.com/dynastyprocess/data, files/db_playerids.csv): fills ESPN and NFL (gsis) ids
    Sleeper's own list leaves blank.
  - FantasyCalc redraft values, https://api.fantasycalc.com/values/current with isDynasty=false: 6 formats
    (numQbs 1 / 2 x ppr 0 / 0.5 / 1), all at numTeams=12. FantasyCalc's terms (fantasycalc.com/terms-of-usage) ask
    for cached responses reused across users, each query refreshed at most every 3 hours, so visitors' browsers never
    call FantasyCalc: they read values_redraft.json. 12 teams: the same choice the dynasty site documents (its
    NUMBERS.md N75: other league sizes moved values about 1%); to be re-checked for redraft values in Phase 2.

players.json  { updated, sources, fields: [name, pos, team, espn, fc, gsis], count, p: { sleeperId: [...] } }
  Every Sleeper player at QB / RB / WR / TE / K, plus the 32 team defenses (keyed by team abbreviation, pos "DST").
  Retired players are kept: an old league's draft picks and a stale roster can still hold them.
values_redraft.json  { updated, source, params, fields: [sleeperId, value, trend30, adp], formats: { "1qb-ppr1": [...] },
                       dynasty: { "1qb-ppr1": [[sleeperId, value], ...] } }   (dynasty: FantasyCalc dynasty values, same formats)

Offline testing: set SLEEPER_PLAYERS_FILE, DP_IDS_FILE and FC_FILES_DIR (holding fc-<format>.json raw responses) to
read local copies instead of the network. A failed or too-small download keeps the previous output file and makes the
script exit 1 after writing everything else.
"""
from __future__ import annotations

import csv
import io
import json
import os
import re
import sys
import time
import urllib.request
from datetime import datetime, timezone

SLEEPER_URL = "https://api.sleeper.app/v1/players/nfl"
DP_URL = "https://raw.githubusercontent.com/dynastyprocess/data/master/files/db_playerids.csv"
FC_URL = "https://api.fantasycalc.com/values/current?isDynasty=false&numQbs={qbs}&numTeams=12&ppr={ppr}&includeAdp=true"
# Dynasty values: only for the Keepers tab's next-year and year-after values (the old keeper page's blend, kept:
# next year = 0.6 redraft + 0.4 dynasty, the year after = 0.35 redraft + 0.65 dynasty). Same caching and terms as above.
FC_DYN_URL = "https://api.fantasycalc.com/values/current?isDynasty=true&numQbs={qbs}&numTeams=12&ppr={ppr}"
MIN_FC_DYN_ROWS = 200   # the dynasty site's own floor for FantasyCalc dynasty lists (scripts/fetch-fc-cache.mjs MIN_PLAYERS)
FORMATS = [(1, 0, "1qb-ppr0"), (1, 0.5, "1qb-ppr05"), (1, 1, "1qb-ppr1"), (2, 0, "sf-ppr0"), (2, 0.5, "sf-ppr05"), (2, 1, "sf-ppr1")]
POS = {"QB": "QB", "RB": "RB", "WR": "WR", "TE": "TE", "K": "K", "DEF": "DST"}
# Sanity floors: a response smaller than this is treated as broken and the previous file is kept. Hand-set:
# - MIN_PLAYERS: the dynasty site's filtered Sleeper list (data/sleeper-names.json) held 3,404 players on
#   Dec 18, 2026; this file keeps more (retired players too), so fewer than 3,000 means a broken download.
# - MIN_FC_ROWS: the dynasty site's FantasyCalc floor is 200 (scripts/fetch-fc-cache.mjs MIN_PLAYERS); redraft lists
#   can be shorter, so 150. Not yet checked against a live redraft response: re-check after the first live run.
MIN_PLAYERS = 3000
MIN_FC_ROWS = 150
FC_DELAY_S = 1.0   # pause between FantasyCalc calls, to stay gentle on their API
UA = {"User-Agent": "redraft-trade-calc data build (github.com/calverrd/redraft-trade-calc)"}


def fetch(url: str, timeout: int = 120) -> bytes:
    last = None
    for attempt in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
                return r.read()
        except Exception as e:   # noqa: BLE001 - retried, then raised
            last = e
            time.sleep(3 * (attempt + 1))
    raise RuntimeError(f"{url}: {last}")


def read_local_or(url: str, env: str, name: str | None = None) -> bytes:
    base = os.environ.get(env)
    if base:
        path = os.path.join(base, name) if name else base
        with open(path, "rb") as f:
            return f.read()
    return fetch(url)


def clean(v) -> str | None:
    v = (v or "").strip() if isinstance(v, str) else (str(v) if v is not None else None)
    return None if v in (None, "", "NA", "None", "nan") else v


DP_POS = {"QB": "QB", "RB": "RB", "WR": "WR", "TE": "TE", "PK": "K", "K": "K"}
SUFFIX = {"jr", "sr", "ii", "iii", "iv", "v"}


def norm_name(n: str) -> str:
    """Lowercase, letters only, suffixes dropped: "D.J. Moore Jr." -> "djmoore"."""
    words = re.sub(r"[^a-z ]", "", (n or "").lower().replace("-", " ")).split()
    return "".join(w for w in words if w not in SUFFIX)


def fantasy_pos(pl: dict) -> str | None:
    """Sleeper's main position, or else the first fantasy position it lists (two-way players such as a CB/WR are
    listed under their defensive position but score as WRs)."""
    pos = POS.get(pl.get("position") or "")
    if pos:
        return pos
    for fp in pl.get("fantasy_positions") or []:
        if fp in POS and fp != "DEF":
            return POS[fp]
    return None


def build_players(sleeper: dict, dp_rows: list[dict], fc_ids: dict[str, int]) -> dict:
    dp, by_name = {}, {}
    for r in dp_rows:
        sid = clean(r.get("sleeper_id"))
        if sid:
            dp[sid] = r
        # DynastyProcess rows with no Sleeper id yet (often rookies), by name + position, for a unique-match fallback
        pos = DP_POS.get((r.get("position") or "").strip())
        if pos and not sid and clean(r.get("espn_id")):
            by_name.setdefault((norm_name(r.get("name") or ""), pos), []).append(r)
    # The name fallback is used only when it's unambiguous on both sides: one DynastyProcess row AND one Sleeper player
    # (with no DynastyProcess link) share the name + position, and no other Sleeper player already has that ESPN id.
    # Sleeper's list includes retired players, so a rookie can share a name with an old player.
    def full_name(pl, sid):
        return clean(pl.get("full_name")) or f"{pl.get('first_name') or ''} {pl.get('last_name') or ''}".strip() or sid
    need, own_espn = {}, set()
    for sid, pl in sleeper.items():
        if pl.get("espn_id") is not None and clean(str(pl["espn_id"])):
            own_espn.add(clean(str(pl["espn_id"])))
        pos = fantasy_pos(pl)
        if pos and pos != "DST" and str(sid) not in dp:
            k = (norm_name(full_name(pl, str(sid))), pos)
            need[k] = need.get(k, 0) + 1
    out = {}
    for sid, pl in sleeper.items():
        pos = fantasy_pos(pl)
        if not pos:
            continue
        sid = str(sid)
        if pos == "DST":
            name = f"{pl.get('first_name') or ''} {pl.get('last_name') or ''}".strip() or sid
            out[sid] = [name, "DST", sid, None, fc_ids.get(sid), None]
            continue
        name = full_name(pl, sid)
        d = dp.get(sid)
        if d is None:
            k = (norm_name(name), pos)
            cands = by_name.get(k, [])
            ok = len(cands) == 1 and need.get(k) == 1 and clean(cands[0].get("espn_id")) not in own_espn
            d = cands[0] if ok else {}   # only an unambiguous match; any doubt gets nothing
        espn = clean(str(pl["espn_id"])) if pl.get("espn_id") is not None else None
        out[sid] = [name, pos, pl.get("team") or "", espn or clean(d.get("espn_id")), fc_ids.get(sid),
                    clean(pl.get("gsis_id")) or clean(d.get("gsis_id"))]
    return out


def build_fc(raw: list) -> tuple[list, dict[str, int]]:
    rows, ids = [], {}
    for r in raw if isinstance(raw, list) else []:
        pl = (r or {}).get("player") or {}
        sid = clean(str(pl.get("sleeperId"))) if pl.get("sleeperId") is not None else None
        if not sid or pl.get("position") == "PICK":
            continue
        val = r.get("value")
        if not isinstance(val, (int, float)) or val <= 0:
            continue
        adp = r.get("maybeAdp")
        rows.append([sid, round(val), round(r.get("trend30Day") or 0), round(adp, 1) if isinstance(adp, (int, float)) else None])
        if isinstance(pl.get("id"), int):
            ids[sid] = pl["id"]
    rows.sort(key=lambda x: -x[1])
    return rows, ids


def write_json(path: str, obj) -> None:
    tmp = path + ".tmp"
    with open(tmp, "w") as f:
        json.dump(obj, f, separators=(",", ":"))
    with open(tmp) as f:
        json.load(f)   # parses back before it replaces the old file
    os.replace(tmp, path)


def main() -> int:
    out_dir = sys.argv[1] if len(sys.argv) > 1 else "data"
    os.makedirs(out_dir, exist_ok=True)
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    failed = []

    # FantasyCalc first: its ids go into players.json
    formats, fc_ids = {}, {}
    for i, (qbs, ppr, key) in enumerate(FORMATS):
        try:
            raw = json.loads(read_local_or(FC_URL.format(qbs=qbs, ppr=ppr), "FC_FILES_DIR", f"fc-{key}.json"))
            rows, ids = build_fc(raw)
            if i == 0 and isinstance(raw, list) and raw:   # field names, so a renamed field (e.g. ADP) shows in the log
                print(f"FantasyCalc row fields: {sorted(raw[0].keys())}; player fields: {sorted((raw[0].get('player') or {}).keys())}")
            if len(rows) < MIN_FC_ROWS:
                raise RuntimeError(f"only {len(rows)} valued players")
            formats[key] = rows
            fc_ids.update(ids)
        except Exception as e:   # noqa: BLE001
            failed.append(f"FantasyCalc {key}: {e}")
        if not os.environ.get("FC_FILES_DIR") and i < len(FORMATS) - 1:
            time.sleep(FC_DELAY_S)
    # dynasty values (optional: a failed format keeps its previous rows; the redraft values never wait on them)
    dyn = {}
    for i, (qbs, ppr, key) in enumerate(FORMATS):
        try:
            raw = json.loads(read_local_or(FC_DYN_URL.format(qbs=qbs, ppr=ppr), "FC_FILES_DIR", f"fc-dyn-{key}.json"))
            rows, _ = build_fc(raw)
            if len(rows) < MIN_FC_DYN_ROWS:
                raise RuntimeError(f"only {len(rows)} valued players")
            dyn[key] = [[r[0], r[1]] for r in rows]
        except FileNotFoundError:
            pass   # offline test without dynasty files
        except Exception as e:   # noqa: BLE001
            failed.append(f"FantasyCalc dynasty {key}: {e}")
        if not os.environ.get("FC_FILES_DIR"):
            time.sleep(FC_DELAY_S)
    vpath = os.path.join(out_dir, "values_redraft.json")
    if formats:
        prev = {}
        if len(formats) < len(FORMATS) and os.path.exists(vpath):
            with open(vpath) as f:
                prev = json.load(f).get("formats", {})
        prev_dyn = {}
        if len(dyn) < len(FORMATS) and os.path.exists(vpath):
            with open(vpath) as f:
                prev_dyn = json.load(f).get("dynasty", {})
        merged, merged_dyn = {}, {}
        for _, _, k in FORMATS:   # a failed format keeps its previous rows
            if formats.get(k) or prev.get(k):
                merged[k] = formats.get(k) or prev.get(k)
            if dyn.get(k) or prev_dyn.get(k):
                merged_dyn[k] = dyn.get(k) or prev_dyn.get(k)
        write_json(vpath, {"updated": now, "source": "fantasycalc.com (redraft values, cached; see footer attribution)",
                           "params": {"isDynasty": False, "numTeams": 12, "formats": [f[2] for f in FORMATS]},
                           "fields": ["sleeperId", "value", "trend30", "adp"], "formats": merged,
                           **({"dynasty": merged_dyn} if merged_dyn else {})})

    try:
        sleeper = json.loads(read_local_or(SLEEPER_URL, "SLEEPER_PLAYERS_FILE"))
        dp_rows = list(csv.DictReader(io.StringIO(read_local_or(DP_URL, "DP_IDS_FILE").decode("utf-8"))))
        p = build_players(sleeper, dp_rows, fc_ids)
        if len(p) < MIN_PLAYERS:
            raise RuntimeError(f"only {len(p)} players")
        dst = sum(1 for r in p.values() if r[1] == "DST")
        if dst != 32:
            raise RuntimeError(f"{dst} team defenses, expected 32")
        write_json(os.path.join(out_dir, "players.json"), {
            "updated": now, "sources": ["sleeper players/nfl", "dynastyprocess db_playerids", "fantasycalc ids"],
            "fields": ["name", "pos", "team", "espn", "fc", "gsis"], "count": len(p), "p": p})
        # (after the sanity checks above, Gemini Dec 19: a bad Sleeper list must not replace these either)
        # injury list for the Weekly Report (scripts/report/build_report.py reads depth.json's "inj": Sleeper id ->
        # [status, body part, notes]; it leaves long-term statuses, IR / PUP / NFI / Sus, off its mover lists)
        inj = {str(sid): [pl.get("injury_status"), pl.get("injury_body_part") or "", pl.get("injury_notes") or ""]
               for sid, pl in sleeper.items() if pl.get("injury_status") and fantasy_pos(pl)}
        write_json(os.path.join(out_dir, "depth.json"), {"updated": now, "source": "sleeper players/nfl injury fields", "inj": inj})
        # depth chart for the column writer (scripts/report/write_column.py reads data/depth-chart.json, the dynasty site's
        # format): team -> [[sleeper id, name, depth position, depth order, injury status, gsis id]], Sleeper's team codes
        dc = {}
        for sid, row in p.items():
            pl = sleeper.get(sid) or {}
            if row[2] and pl.get("depth_chart_order") is not None:
                dc.setdefault(row[2], []).append([sid, row[0], pl.get("depth_chart_position") or row[1], pl.get("depth_chart_order"),
                                                  pl.get("injury_status") or "", row[5] or ""])
        for rows in dc.values(): rows.sort(key=lambda r: (str(r[2]), r[3]))
        write_json(os.path.join(out_dir, "depth-chart.json"), {"updated": now, "source": "sleeper players/nfl depth fields", "teams": dc})
        print(f"players.json: {len(p)} players ({dst} DST), "
              f"{sum(1 for r in p.values() if r[3])} with ESPN ids, {sum(1 for r in p.values() if r[4])} with FantasyCalc ids")
        espn_seen, dup = {}, []
        for sid, r in p.items():
            if r[3]:
                if r[3] in espn_seen:
                    dup.append(f"{r[3]} ({espn_seen[r[3]]}, {sid})")
                espn_seen[r[3]] = sid
        if dup:   # the ESPN adapter can map an ESPN id to only one Sleeper player; report any clash (from Sleeper's own data)
            print(f"WARNING: {len(dup)} ESPN id(s) shared by two Sleeper players: {', '.join(dup[:5])}")
    except Exception as e:   # noqa: BLE001
        failed.append(f"players: {e}")

    print(f"values_redraft.json: {', '.join(f'{k} {len(v)}' for k, v in formats.items()) or 'not written'}; dynasty: {', '.join(f'{k} {len(v)}' for k, v in dyn.items()) or 'none fetched'}")
    if formats and not any(r[3] is not None for v in formats.values() for r in v):
        print("NOTE: FantasyCalc sends maybeAdp but it is empty for every player (expected outside draft season); the draft tabs (Phase 4) need it")
    for f in failed:
        print("FAILED:", f, file=sys.stderr)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
