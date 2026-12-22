"""Role Forecasts v2 and v3 after every game, 2021-2025, v3 by fits on earlier seasons only; players who never play again included. Needs the dynasty repo's lab (scripts/backtests/role_v3, its LAB_DIR).
usage: LAB_DIR=... RAW_DIR=... python3 role.py DYNASTY_REPO OUT.csv.gz"""
import os, sys
REPO, OUT = sys.argv[1:3]; sys.argv = ["x"]; sys.path.insert(0, REPO + "/scripts/backtests/role_v3")
from role_confirm import *
N = pd.read_pickle(LAB + "/role_new.pkl"); F = feats(N, 4.)
for c in ("snpp", "tsh", "rsh"): F[c + "_1d"] = F[c] - F[c + "_s"]
out = []
for S in range(2021, 2026):
    for p in ("RB", "WR", "TE"):
        tr, te = F[(F.season < S) & (F.position == p) & (F.nf >= 1)], F[(F.season == S) & (F.position == p)].copy(); te["v3"] = rfit(tr, te, RF3); out.append(te)
o = pd.concat(out).rename(columns={"player_id": "pid", "live": "v2"})[["pid", "season", "week", "v2", "v3"]]; o.round(4).to_csv(OUT, index=False); print(len(o), "forecasts,", o.pid.nunique(), "players")
