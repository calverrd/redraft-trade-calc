"""scripts/build_kdst.py on a made-up season (32 teams, weeks 1-3 played, 4-5 left): python3 tests/proj/test_build_kdst.py"""
import csv, json, os, subprocess, sys, tempfile

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
TEAMS = ["ARI", "ATL", "BAL", "BUF", "CAR", "CHI", "CIN", "CLE", "DAL", "DEN", "DET", "GB", "HOU", "IND", "JAX", "KC",
         "LA", "LAC", "LV", "MIA", "MIN", "NE", "NO", "NYG", "NYJ", "PHI", "PIT", "SEA", "SF", "TB", "TEN", "WAS"]
fails = []
def ok(c, name):
    print(("PASS " if c else "FAIL ") + name)
    if not c: fails.append(name)


def build(raw, weeks_played=3, last=5, teams=TEAMS, bye=("KC", 5), off=()):
    games, krows, drows, pw = [], [], [], []
    for w in range(1, last + 1):
        tms = [t for t in teams if t not in (bye[0], "LV")] if w == bye[1] else [t for t in teams if t not in off] if w == weeks_played + 1 else list(teams)   # KC and LV off in the bye week
        for i in range(0, len(tms) - 1, 2):
            h, a = tms[i], tms[i + 1]
            played = w <= weeks_played
            games.append(dict(game_type="REG", season=2026, week=w, gameday=f"2026-09-{10 + w:02d}", gametime="13:00", home_team=h, away_team=a,
                              spread_line=3.0 if w <= 4 else "", total_line=44.5 if w <= 4 else "", roof="dome" if h == "DET" else "outdoors",
                              home_score=24 if played else "", away_score=17 if played else ""))
            if played:
                for tm, opp, pa in ((h, a, 17), (a, h, 24)):
                    krows.append([w, tm, opp, 0, 1, 1, 1, 0, 0, 0, 2, 0, 100])
                    drows.append([w, tm, opp, pa, 300, 2, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0])
                    pw.append(dict(player_id=f"00-K{tm}", player_display_name=f"Kicker {tm}", position="K", season_type="REG", team=tm, week=w, fg_att=3, pat_att=2))
    with open(os.path.join(raw, "games.csv"), "w", newline="") as f:
        wr = csv.DictWriter(f, fieldnames=list(games[0])); wr.writeheader(); wr.writerows(games)
    with open(os.path.join(raw, "stats_player_week_2026.csv"), "w", newline="") as f:
        wr = csv.DictWriter(f, fieldnames=list(pw[0])); wr.writeheader(); wr.writerows(pw)
    with open(os.path.join(raw, "db_playerids.csv"), "w", newline="") as f:   # DynastyProcess knows all kickers but two
        wr = csv.writer(f); wr.writerow(["gsis_id", "sleeper_id"])
        for i, t in enumerate(teams):
            if t not in ("GB", "NYG"):
                wr.writerow([f"00-K{t}", f"{5000 + i}.0"])
    stats = {"season": 2026, "final": False, "weeks": weeks_played, "cols": [], "players": {},
             "k_cols": ["w", "tm", "opp", "f0", "f20", "f30", "f40", "f50", "f60", "fmiss", "xpm", "xpmiss", "fgyd"], "k": krows,
             "def": {"cols": ["w", "tm", "opp", "pa", "ya", "sack", "int", "fr", "ff", "dtd", "sfty", "blk", "d2pt", "sttd", "stfr", "stff"], "rows": [r[:16] for r in drows]}}
    sp = os.path.join(raw, "stats.json"); json.dump(stats, open(sp, "w"))
    pl = {"p": {"9001": ["Kicker GB", "K", "GB", None, None, "00-KGB"], "9002": ["Kicker NYG", "K", "NYG", None, None, None],   # gsis match; name match
                "9003": ["Kicker NYG", "K", "", None, None, None]}}   # a retired kicker with the same name: no team, never matched
    pp = os.path.join(raw, "players.json"); json.dump(pl, open(pp, "w"))
    return sp, pp


def run(*a):
    p = subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "build_kdst.py"), *a], capture_output=True, text=True)
    return p.returncode, p.stdout + p.stderr


raw = tempfile.mkdtemp(); sp, pp = build(raw); out = os.path.join(raw, "kdst.json")
code, log = run(raw, sp, out, pp)
ok(code == 0 and os.path.exists(out), "builds" + ("" if code == 0 else f": {log[-300:]}"))
d = json.load(open(out))
ok(d["weeks"] == [4, 5] and d["season"] == 2026, "projects the weeks left (4 and 5)")
ok("LAR" in d["teams"] and "LA" not in d["teams"], "the Rams are keyed LAR (this site's id), not nflverse's LA")
ok(len(d["teams"]) == 32 and all(isinstance(v, float) or isinstance(v, int) for t in d["teams"].values() for v in list(t["k"].values()) + list(t["dst"].values())), "32 teams, numbers only")
ok("5" not in d["teams"]["KC"]["dst"] and "4" in d["teams"]["KC"]["dst"], "a bye week has no projection")
ok(d["teams"]["DAL"]["src"]["4"] == "line" and d["teams"]["DAL"]["src"]["5"] == "est", "posted line in week 4, estimated from past lines in week 5")
ok(d["teams"]["ARI"]["kicker"] == "5000" and d["teams"]["GB"]["kicker"] == "9001" and d["teams"]["NYG"]["kicker"] == "9002", "kickers: DynastyProcess id, else the crosswalk's gsis id, else a unique kicker name")
raw2 = tempfile.mkdtemp(); sp2, pp2 = build(raw2, weeks_played=5)
code2, _ = run(raw2, sp2, os.path.join(raw2, "kdst.json"), pp2)
ok(code2 == 0 and not os.path.exists(os.path.join(raw2, "kdst.json")), "no week left: nothing written, exit 0")
raw3 = tempfile.mkdtemp(); sp3, pp3 = build(raw3, teams=TEAMS[:20])
code3, _ = run(raw3, sp3, os.path.join(raw3, "kdst.json"), pp3)
ok(code3 == 1 and not os.path.exists(os.path.join(raw3, "kdst.json")), "too few teams projected: nothing written, exit 1")
raw4 = tempfile.mkdtemp(); sp4, pp4 = build(raw4)
st4 = json.load(open(sp4)); del st4["def"]; json.dump(st4, open(sp4, "w"))   # play-by-play missing that day
code4, log4 = run(raw4, sp4, os.path.join(raw4, "kdst.json"), pp4)
ok(code4 == 1 and "0 defenses" in log4 and not os.path.exists(os.path.join(raw4, "kdst.json")), "kickers but no defenses: nothing written, exit 1")
raw5 = tempfile.mkdtemp(); sp5, pp5 = build(raw5, off=("ARI", "ATL", "BAL", "BUF", "CAR", "CHI"))
code5, log5 = run(raw5, sp5, os.path.join(raw5, "kdst.json"), pp5)
ok(code5 == 0, "a week with six teams on a bye still builds" + ("" if code5 == 0 else f": {log5[-200:]}"))
sys.exit(1 if fails else 0)
