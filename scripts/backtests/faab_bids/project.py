"""J126, PLAN.md: every skill player's projected line a team game as of the Tuesday after Weeks 4 to 15, 2023-2026, by the live rest-of-season model.

Usage: python3 project.py DATA_DIR STATUS_DIR FP_DIR players.json OUT.pkl | --check OUT.pkl SAVED_ros.json players.json
As of Tuesday: the last experts' list from before the week ended and that week's own injury report and reserve list (ros_blend.py's "early" set), never the coming week's. Models from earlier seasons only, 2011 on; the
weights are the live ones. --check is the plan's step 0: the rebuild after Week 15 of 2026 against the file the site saved that Tuesday.
"""
import json, os, pickle, sys
import numpy as np
import pandas as pd
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, "..", "early_weeks"))
import lab as E  # noqa: E402
L, RB = E.L, E.RB
COEF = json.load(open(os.path.join(HERE, "..", "..", "proj", "ros_coefficients.json")))
TRAIN, CUTS, ASK = [4, 6, 8, 10, 12, 14], list(range(4, 16)), range(2023, 2027)


def main(data, status, fp, players, out):
    sid = {r[5]: i for i, r in json.load(open(players))["p"].items() if r[5]}
    L.DATA, L.SEASONS = data, list(range(2010, 2027)); df, tg = L.load(); L.LAST_WEEK = 17; tr = pd.concat([L.cutoff_frame(df, tg, s, k) for s in range(2011, 2026) for k in TRAIN], ignore_index=True)
    ids = pd.read_csv(f"{fp}/db_playerids.csv", dtype=str)[["fantasypros_id", "gsis_id"]].dropna(); ids = ids[(ids.fantasypros_id != "NA") & (ids.gsis_id != "NA")].drop_duplicates("fantasypros_id").set_index("fantasypros_id").gsis_id
    e = pd.read_parquet(f"{fp}/db_fpecr.parquet", columns=["fp_page", "scrape_date", "id", "ecr"]); e = e[e.fp_page.isin(RB.PAGES)].assign(day=lambda x: pd.to_datetime(x.scrape_date), pid=lambda x: x.id.astype(str).str.replace(r"\.0$", "", regex=True).map(ids)).dropna(subset=["pid"]); days = np.sort(e.day.unique())
    g = pd.read_csv(f"{data}/games.csv"); g = g[g.game_type == "REG"]; end = pd.to_datetime(g.gameday).groupby([g.season, g.week]).max(); rows = {}
    for S in ASK:
        M = L.fit_models(tr[tr.season < S], {}); inj = pd.read_csv(f"{status}/injuries_{S}.csv", low_memory=False); inj = inj[inj.game_type == "REG"].drop_duplicates(["week", "gsis_id"]).set_index(["week", "gsis_id"]).report_status
        ros = pd.read_csv(f"{status}/roster_weekly_{S}.csv", low_memory=False); ros = ros[ros.game_type == "REG"].drop_duplicates(["week", "gsis_id"]).set_index(["week", "gsis_id"]).status
        for k in CUTS:
            L.LAST_WEEK = 18 if k == 15 else 17; f = L.cutoff_frame(df[~((df.season == S) & (df.week > k))], tg, S, k); p = L.predict(M, f, None, tg, {})   # nothing after week k is in the table it reads
            for s in E.STATS:
                best = p[[f"std_{s}", f"l4_{s}", f"pr_{s}"]].max(axis=1).fillna(p[f"std_{s}"]); p[f"c_{s}"] = np.minimum(p[f"p_{s}"], COEF["cap_mult"] * best + p.groupby("position")[f"std_{s}"].transform("mean"))
            c = [t for t in days if t <= end[(S, k)]]; day = c[-1] if c and (end[(S, k)] - pd.Timestamp(c[-1])).days <= 8 else None
            ecr = p.pid.map(e[e.day == day].sort_values("ecr").drop_duplicates("pid").set_index("pid").ecr) if day is not None else pd.Series(np.nan, p.index)
            tag = np.array(["IR" if ros.get((k, i)) == "RES" else r if isinstance(r := inj.get((k, i)), str) else "" for i in p.pid], dtype=object); left = p.team.map(tg[(tg.season == S) & (tg.week > k) & (tg.week <= 17)].groupby("team").size()).fillna(0)
            for pos in L.POS:
                m = (p.position == pos).values; z = p[m]; a = COEF["avail_stack"][pos]; av = np.clip(z.p_avail * a[0] + z.avail_to * a[1] + a[2], .02, 1)
                st = np.column_stack([np.clip(z[f"c_{s}"] * COEF["stat_stack"][pos][s][0] + z[f"std_{s}"] * COEF["stat_stack"][pos][s][1] + COEF["stat_stack"][pos][s][2], 0, None) for s in E.STATS])
                pg = L.score(pd.DataFrame(st, columns=E.STATS).assign(position=pos), "PPR").values; name = "early" if day is not None else "none"; v, sc = RB.apply(COEF["consensus"][name][pos], av, pg, ecr.values[m], tag[m], left.values[m], name != "none")
                for i, q in zip(z.pid, st * (sc * v)[:, None]):
                    if i in sid: rows[(S, k, sid[i])] = (pos, np.round(q, 4).astype(np.float32))
            print(S, k, "list of", str(day)[:10], len(p), "players", flush=True)
    pickle.dump(dict(stats=E.STATS, rows=rows), open(out, "wb"))


def check(out, saved, players):
    d, s = pickle.load(open(out, "rb")), json.load(open(saved)); assert s["season"] == 2026 and s["asofWeek"] == 15, "the file of the Tuesday after Week 15"
    val = lambda pos, line, cols: float(L.score(pd.DataFrame([line], columns=cols).assign(position=pos), "PPR").iloc[0]); a, b = [], []
    for i, x in s["players"].items():
        if (2026, 15, i) in d["rows"]: pos, q = d["rows"][(2026, 15, i)]; a.append(val(pos, q, d["stats"])); b.append(val(pos, np.array(x["pg"]) * x["avail"], s["stats"]))
    a, b = np.array(a), np.array(b); t = np.argsort(-b)[:192]; r = np.corrcoef(a[t], b[t])[0, 1]; print(f"step 0: {len(a)} players in both, the 192 the site has highest: r {r:.3f}, {np.abs(a[t] - b[t]).mean():.2f} points apart on average (needs r 0.97 and 0.75)"); return r >= .97 and np.abs(a[t] - b[t]).mean() <= .75


if __name__ == "__main__":
    if sys.argv[1] == "--check": sys.exit(0 if check(*sys.argv[2:5]) else 1)
    main(*sys.argv[1:6])
