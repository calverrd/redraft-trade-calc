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
for f in ("write_column.py", "build_report.py"): ast.parse(open(os.path.join(ROOT, "scripts/report", f)).read())

print(f"{ok} passed, {fail} failed")
sys.exit(1 if fail else 0)
