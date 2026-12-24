"""usage: python3 kdst.py TAG   (after kdst.mjs)"""
import json, os, sys
import pandas as pd
from byweek import byweek
D = pd.DataFrame([json.loads(l) for l in open(f"{os.environ['LAB_DIR']}/kdst-{sys.argv[1]}.jsonl")], columns=["lg", "w", "pos", "me", "site", "fa", "sl", "same", "pj", "pjme", "team"]).dropna()
for p, q in D.groupby("pos"):
    print(p, len(q), "starts", q.lg.nunique(), f"leagues: manager {q.me.mean():.2f}, site {q.site.mean():.2f}, best free agent {q.fa.mean():.2f}, Sleeper's pick {q.sl.mean():.2f} | site - manager", byweek(q.site - q.me, q.w), "| site - Sleeper", byweek(q.site - q.sl, q.w))
