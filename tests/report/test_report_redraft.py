"""Weekly Report port (scripts/report/, copied from dynasty-trade-calc): the redraft changes.
Run: python3 tests/report/test_report_redraft.py"""
import ast, os, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(ROOT, "scripts/report"))
import write_column as wc   # noqa: E402

ok = fail = 0
def check(c, n):
    global ok, fail
    if c: ok += 1
    else: fail += 1; print("FAIL:", n)

src_c = open(os.path.join(ROOT, "scripts/report/write_column.py")).read()
src_r = open(os.path.join(ROOT, "scripts/report/build_report.py")).read()

# the self-check catches dynasty wording, and leaves ordinary redraft text alone
check(wc.dynasty_words("For a dynasty trade, at 4,100 on KTC he's priced.") == ["dynasty", "ktc"], "dynasty words found")
check(wc.dynasty_words("only 56% of them gained on similar players' trade values over the next six weeks") == ["trade values"], "trade values found")
check(wc.dynasty_words("Plan on about 15.3 points a game from here. Wait a game before you trade for him.") == [], "redraft text passes")
check(re.search(r"dyn = dynasty_words\(text\)\n\s*if dyn: sys\.exit\(", src_c) is not None, "the column stops when the check finds dynasty wording")
# dynasty trade-value grades are never used: V is always empty, and the edition carries no graded.value
check(re.search(r"^\s*V = \{\}", src_c, re.M) is not None and "G.get(\"value\") or {}" in src_c, "column: V forced empty after it's read")
check("value=VALUE" not in src_r and "graded=dict(GRADED)" in src_r, "edition: no graded.value")
# a player running hot is a lean to sell here (dynasty: HOLD)
hot = src_c[src_c.index("if hot:"):src_c.index("cold = next(")]
check('tag="SELL-LEAN"' in hot and 'tag="HOLD"' not in hot, "running hot: SELL-LEAN")
# the rookie / Year 2-3 odds file is optional (the dynasty site's; this site has none)
check("os.path.exists(y2p)" in src_r, "rookie odds file optional")
# end to end (Gemini, Dec 19): the column on a saved edition, with the top riser's newest game made (1) a returning
# teammate, (2) a game that fell off, (3) both. Each must write a column (exit 0) with no dynasty wording.
import json, subprocess, tempfile
ED = json.load(open(os.path.join(ROOT, "tests/report/fixture_edition.json")))
COLS = ["w", "tm", "opp", "cmp", "att", "py", "ptd", "int", "p2", "pfd", "car", "ry", "rtd", "r2", "rfd", "tgt", "rec", "cy", "ctd", "c2", "cfd", "fum", "fl", "snp", "snpp", "tsh", "xfp"]
for case, late in [("teammate back", dict(w=15, off=False, snap=80, snap_was=80, role=90, role_was=90, back="Teammate Back")),
                   ("newest game fell off", dict(w=15, off=True, snap=60, snap_was=85, role=50, role_was=90, back=None)),
                   ("both", dict(w=15, off=True, snap=60, snap_was=85, role=50, role_was=90, back="Teammate Back"))]:
    with tempfile.TemporaryDirectory() as tmp:
        os.makedirs(os.path.join(tmp, "data/reports")); os.makedirs(os.path.join(tmp, "data/stats"))
        e = json.loads(json.dumps(ED)); e["up"][0]["late"] = late
        json.dump(e, open(os.path.join(tmp, "data/reports/2026-w16.json"), "w"))
        json.dump({"editions": [{"file": "2026-w16.json", "season": 2026, "week": 16, "article": False}]}, open(os.path.join(tmp, "data/reports/index.json"), "w"))
        json.dump({"season": 2026, "cols": COLS, "players": {}}, open(os.path.join(tmp, "data/stats/2026.json"), "w"))
        out = os.path.join(tmp, "col.json")
        r = subprocess.run([sys.executable, os.path.join(ROOT, "scripts/report/write_column.py"), tmp, "--out", out], capture_output=True, text=True)
        check(r.returncode == 0 and os.path.exists(out), f"column written: {case} ({(r.stderr or r.stdout).strip()[-160:]})")
        if os.path.exists(out):
            a = json.load(open(out))
            text = " ".join([a["title"], a["dek"]] + [t["h"] for t in a["takeaways"]] + [x for t in a["takeaways"] for x in t["p"]] + [v["t"] for v in a["notes"].values()])
            check(wc.dynasty_words(text) == [], f"no dynasty wording: {case}")
            check(("played again" in text) == bool(late["back"]), f"the teammate sentence shows only when a teammate came back: {case}")

# rookie odds in an edition (the dynasty site's) still give no dynasty line: dynasty() is off here
with tempfile.TemporaryDirectory() as tmp:
    os.makedirs(os.path.join(tmp, "data/reports")); os.makedirs(os.path.join(tmp, "data/stats"))
    e = json.loads(json.dumps(ED)); n0 = e["up"][0]["n"]
    e["rookies"] = [dict(n=n0, mark=10, ago4=20, now=60, was=20, sat=True, y=2)]; e["live"] = [dict(n=n0, mark=10, was=20, now=60, sat=True, y=2, hit=False)]
    json.dump(e, open(os.path.join(tmp, "data/reports/2026-w16.json"), "w"))
    json.dump({"editions": [{"file": "2026-w16.json", "season": 2026, "week": 16, "article": False}]}, open(os.path.join(tmp, "data/reports/index.json"), "w"))
    json.dump({"season": 2026, "cols": COLS, "players": {}}, open(os.path.join(tmp, "data/stats/2026.json"), "w"))
    out = os.path.join(tmp, "col.json")
    r = subprocess.run([sys.executable, os.path.join(ROOT, "scripts/report/write_column.py"), tmp, "--out", out], capture_output=True, text=True)
    check(r.returncode == 0 and "Dynasty:" not in open(out).read(), f"rookie odds in the edition: column written, no dynasty line ({(r.stderr or r.stdout).strip()[-120:]})")
# the column step in build-data.yml runs only when the edition step says it wrote one
check('f.write("wrote=true\\n")' in src_r and "GITHUB_OUTPUT" in src_r, "edition step reports wrote=true for the column step")
wf = open(os.path.join(ROOT, ".github/workflows/build-data.yml")).read()
check("id: report" in wf and "steps.report.outputs.wrote == 'true'" in wf, "workflow: column step keyed on the edition step")

# (Dec 22) an edition recaps the last week with every game final: from Friday on the stats hold a game or two of the new week
import build_report as br   # noqa: E402
def fin(rows, newest=16, season=2026):
    with tempfile.TemporaryDirectory() as raw:
        if rows is not None:
            with open(os.path.join(raw, "games.csv"), "w") as f: f.write("season,game_type,week,home_score\n" + "".join(",".join(map(str, r)) + "\n" for r in rows))
        return br.finished_week(raw, season, newest)
done15 = [(2026, "REG", 15, 24)] * 16
check(fin(done15 + [(2026, "REG", 16, 27)] + [(2026, "REG", 16, "")] * 15) == 15, "Friday morning: one game of Week 16 is in, so the report stays on Week 15")
check(fin(done15 + [(2026, "REG", 16, 27)] * 15 + [(2026, "REG", 16, "NA")]) == 15, "Monday morning: still Week 15 until Monday's game is over")
check(fin(done15 + [(2026, "REG", 16, 27)] * 16 + [(2026, "REG", 17, "")] * 16) == 16, "Tuesday morning: Week 16")
check(fin(done15 + [(2026, "REG", 16, 0)] * 16) == 16, "a home team shut out (0) is a final score")
check(fin([(2025, "REG", 16, "")] + [(2026, "REG", 16, 20)] * 16 + [(2026, "WC", 16, "")]) == 16, "other seasons and playoff rows don't count")
check(fin(None) == 16, "no games.csv: the newest week, as before")
with tempfile.TemporaryDirectory() as tmp:   # end to end: nothing of the week in progress gets into the edition
    os.makedirs(os.path.join(tmp, "raw")); os.makedirs(os.path.join(tmp, "data/stats")); os.makedirs(os.path.join(tmp, "data/reports"))
    C = ["w", "tm", "opp", "car", "ry", "rtd", "r2", "rec", "tgt", "cy", "ctd", "c2", "py", "ptd", "int", "p2", "sttd", "fl", "snpp", "tsh", "aysh", "xfp"]
    def line(w, tm, big): return [w, tm, "OPP", 15, 80 if big < 2 else 300, 1, 0, 3, 4, 20, 0, 0, 0, 0, 0, 0, 0, 0, 40 + 5 * big * (w > 3), 0.1, 0.1, 12 + big]
    json.dump({"season": 2026, "weeks": 6, "cols": C, "players": {str(i): {"n": f"Back {i}", "pos": "RB", "sl": str(i), "rows": [line(w, f"T{i}", i % 2) for w in range(1, 6)] + ([line(6, f"T{i}", 2)] if i < 2 else [])} for i in range(60)}}, open(os.path.join(tmp, "data/stats/2026.json"), "w"))
    with open(os.path.join(tmp, "raw/games.csv"), "w") as f: f.write("season,game_type,week,home_score\n" + "2026,REG,5,20\n" * 16 + "2026,REG,6,20\n" + "2026,REG,6,\n" * 15)
    r = subprocess.run([sys.executable, os.path.join(ROOT, "scripts/report/build_report.py"), os.path.join(tmp, "raw"), tmp, "--stale-ok"], capture_output=True, text=True)
    files = sorted(f for f in os.listdir(os.path.join(tmp, "data/reports")) if f != "index.json")
    check(r.returncode == 0 and files == ["2026-w06.json"], f"one game of Week 6 in: the edition is still Week 5's ({files} {(r.stderr or r.stdout).strip()[-200:]})")
    if files == ["2026-w06.json"]:
        e = json.load(open(os.path.join(tmp, "data/reports", files[0]))); check(e["recap"] == 5 and "320" not in json.dumps(e) and not any(x[3] > 20 for x in e["xfp_week"]), "none of Week 6's numbers are in it")

# no blue left from the dynasty look (Gemini, Dec 19: dark-mode tints were still blue): Tailwind blue / sky / indigo hexes
# and their rgb forms, in the report page and the site's stylesheets
BLUE = re.compile(r"#(2563eb|3b82f6|1d4ed8|1e40af|60a5fa|93c5fd|bfdbfe|dbeafe|eff6ff|38bdf8|0ea5e9|0284c7|6366f1|818cf8|007aff|0a84ff)\b"
                  r"|rgba?\(\s*(37,\s*99,\s*235|59,\s*130,\s*246|96,\s*165,\s*250|147,\s*197,\s*253|56,\s*189,\s*248|14,\s*165,\s*233|0,\s*122,\s*255|10,\s*132,\s*255|99,\s*102,\s*241)\s*,", re.I)
for f in ("report.html", "assets/css/newlook.css", "assets/css/glass.css"):
    hits = BLUE.findall(open(os.path.join(ROOT, f)).read())
    check(not hits, f"no dynasty blue in {f} ({len(hits)} found)")

for f in ("write_column.py", "build_report.py"): ast.parse(open(os.path.join(ROOT, "scripts/report", f)).read())

print(f"{ok} passed, {fail} failed")
sys.exit(1 if fail else 0)
