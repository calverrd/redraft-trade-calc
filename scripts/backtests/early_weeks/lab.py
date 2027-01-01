"""J124: a rest-of-season number after Weeks 1, 2 and 3 (PLAN.md beside this, filed first; one run).

Usage: python3 lab.py DATA_DIR STATUS_DIR FP_DIR ROWS.pkl [--selftest | --count]
  DATA_DIR    nflverse stats_<y>.csv, ffopportunity ep_<y>.csv (2010 on), games.csv; 2026 cut to Week 15
  STATUS_DIR  injuries_<y>.csv, roster_weekly_<y>.csv (nflverse, 2016 on)
  FP_DIR      db_fpecr.parquet, db_playerids.csv (DynastyProcess)
  ROWS.pkl    the Pre-Season model's table (scripts/preseason/history.py): August draft places 2012-2026
Prints totals only. The model is scripts/backtests/ros_lab/ros_lab.py's own code and the last step scripts/proj/ros_blend.py's, at earlier weeks.
"""
import importlib.util, os, pickle, sys, warnings
import numpy as np
import pandas as pd
from scipy.stats import spearmanr

warnings.filterwarnings("ignore")
HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("ros_lab", os.path.join(HERE, "..", "ros_lab", "ros_lab.py"))
L = importlib.util.module_from_spec(spec); spec.loader.exec_module(L)
sys.path.insert(0, os.path.join(HERE, "..", "..", "proj"))
import ros_blend as RB  # noqa: E402

CUTS = [1, 2, 3]
FIRST, LAST = 2011, 2026          # training frames; 2010 is read only as 2011's season before
MODEL_FROM = 2014                 # first season the model calls: three seasons to learn from
TAGS_FROM = 2016                  # before it the roster file's reserve status is the season's end, not the week's
RANKS_FROM = 2021                 # the experts' rest-of-season lists after Weeks 1 to 3 start there
POOL = L.POOL                     # 30 QB, 60 RB, 72 WR, 30 TE: by points so far, and again by August place (both sets count)
STATS = [s for s in L.STATS if s not in ("rec_1d", "rush_1d")]
MARGIN, DRAWS = 0.10, 10000       # points a team game the number must win by; bootstrap draws
FMT = ["PPR", "HALF", "TEP6"]


def lstsq(X, y, w=None):
    X1 = np.column_stack([X, np.ones(len(X))]); sw = np.sqrt(np.ones(len(X)) if w is None else w)
    return np.linalg.lstsq(X1 * sw[:, None], y * sw, rcond=None)[0]


def frames(data):
    """One row per player with a game played, season and cutoff. 2026 is graded through Week 15, the others through 17."""
    L.DATA, L.SEASONS = data, list(range(FIRST - 1, LAST + 1))
    df, tg = L.load(); out = []
    for s in range(FIRST, LAST + 1):
        L.LAST_WEEK = 15 if s == 2026 else 17
        out += [L.cutoff_frame(df, tg, s, k) for k in CUTS]
    f = pd.concat(out, ignore_index=True)
    f["k"] = f.k.astype(int)
    return f, tg


def attach(f, status, fp, rows):
    """August place at his position, the experts' place after the week, and the coming week's injury status."""
    seen, place = {}, {}
    for r in sorted((r for r in rows if r.get("adp") and r.get("gsis")), key=lambda r: r["adp"]):
        key = (r["season"], r["pos"]); seen[key] = seen.get(key, 0) + 1; place.setdefault((r["season"], r["gsis"]), seen[key])
    f["aug"] = [place.get((s, p), np.nan) for s, p in zip(f.season, f.pid)]
    ids = pd.read_csv(f"{fp}/db_playerids.csv", dtype=str)[["fantasypros_id", "gsis_id"]].dropna()
    ids = ids[(ids.fantasypros_id != "NA") & (ids.gsis_id != "NA")].drop_duplicates("fantasypros_id").set_index("fantasypros_id").gsis_id
    e = pd.read_parquet(f"{fp}/db_fpecr.parquet", columns=["fp_page", "scrape_date", "id", "ecr"])
    e = e[e.fp_page.isin(RB.PAGES)].assign(day=lambda x: pd.to_datetime(x.scrape_date), pid=lambda x: x.id.astype(str).str.replace(r"\.0$", "", regex=True).map(ids)).dropna(subset=["pid"])
    days = np.sort(e.day.unique())
    g = pd.read_csv(f"{L.DATA}/games.csv"); g = g[g.game_type == "REG"]
    end = pd.to_datetime(g.gameday).groupby([g.season, g.week]).max()
    ecr = np.full(len(f), np.nan); have = np.zeros(len(f), bool)
    for (s, k), ix in f.groupby(["season", "k"]).indices.items():
        if s < RANKS_FROM: continue
        c = [t for t in days if t > end[(s, k)]]
        if not c or (pd.Timestamp(c[0]) - end[(s, k)]).days > 8: continue
        snap = e[e.day == c[0]].sort_values("ecr").drop_duplicates("pid").set_index("pid").ecr
        ecr[ix] = f.pid.iloc[ix].map(snap).values; have[ix] = True
    f["ecr"], f["ranks"] = ecr, have
    tag = np.full(len(f), "", dtype=object)
    for s in range(TAGS_FROM, LAST + 1):
        inj = pd.read_csv(f"{status}/injuries_{s}.csv", low_memory=False); inj = inj[inj.game_type == "REG"].drop_duplicates(["week", "gsis_id"]).set_index(["week", "gsis_id"]).report_status
        ros = pd.read_csv(f"{status}/roster_weekly_{s}.csv", low_memory=False); ros = ros[ros.game_type == "REG"].drop_duplicates(["week", "gsis_id"]).set_index(["week", "gsis_id"]).status
        for i in np.flatnonzero(f.season.values == s):
            key = (int(f.k.values[i]) + 1, f.pid.values[i]); a, r = ros.get(key), inj.get(key)
            tag[i] = "IR" if a == "RES" else r if isinstance(r, str) else ""
    f["tag"] = tag
    return f


def line(f, pre):
    return pd.DataFrame({s: f[f"{pre}{s}"].values for s in STATS}, index=f.index)


def call(f, tg):
    """Every form's points per remaining team game, each season from earlier seasons only."""
    for x in FMT: f[f"y_{x}"] = f[f"ros_{x}"] / f.ros_team_games
    f["y_avail"] = (f.ros_games / f.ros_team_games).clip(0, 1)
    lr = np.log(f.aug.fillna(RB.UNRANKED).clip(lower=1)); f["_lr"], f["_lr2"], f["_un"] = lr, lr ** 2, f.aug.isna().astype(float)
    out = []
    for S in range(MODEL_FROM, LAST + 1):
        tr, te = f[f.season < S], f[f.season == S]
        p = L.baseline_std(tr, L.predict(L.fit_models(tr, {}), te, None, tg, {}))   # b1_*: points a game so far, pulled to the average (what a manager sees)
        for s in STATS:                                                            # the live build's cap (run 3)
            best = p[[f"std_{s}", f"l4_{s}", f"pr_{s}"]].max(axis=1).fillna(p[f"std_{s}"])
            p[f"c_{s}"] = np.minimum(p[f"p_{s}"], 2.0 * best + p.groupby(["k", "position"])[f"std_{s}"].transform("mean")); p[f"f_{s}"] = p[f"c_{s}"]
        p["avail_f"] = p.p_avail
        for pos in L.POS:
            m, t = p.position == pos, tr[(tr.position == pos) & (tr.season >= 2012)]
            for x in FMT:                                                          # price: what his August place gave after such a week
                c = lstsq(t[["_lr", "_lr2", "_un"]].values, t[f"y_{x}"].values); p.loc[m, f"price_{x}"] = np.clip(p.loc[m, ["_lr", "_lr2", "_un"]].values @ c[:-1] + c[-1], 0, None)
            if out:                                                                # the live build's combining (run 3), from the seasons already called
                q = pd.concat(out); q = q[q.position == pos]
                a = lstsq(q[["p_avail", "avail_to"]].values, q.y_avail.values); p.loc[m, "avail_f"] = np.clip(p.loc[m, ["p_avail", "avail_to"]].values @ a[:2] + a[2], .02, 1)
                q = q[q.ros_games > 0]
                for s in STATS:
                    c = lstsq(q[[f"c_{s}", f"std_{s}"]].values, q[f"y_{s}"].fillna(0).values, q.ros_games.values.astype(float))
                    p.loc[m, f"f_{s}"] = np.clip(p.loc[m, [f"c_{s}", f"std_{s}"]].values @ c[:2] + c[2], 0, None)
        st = line(p, "f_")
        for x in FMT: p[f"pg_{x}"] = L.score(st.assign(position=p.position), x).values; p[f"model_{x}"] = p[f"pg_{x}"] * p.avail_f
        out.append(p)
    b = pd.concat(out, ignore_index=True)
    # the last step (run 4): status with the August place, or with the experts' place after the week
    for form, col, first, ok in (("august", "aug", TAGS_FROM, np.ones(len(b), bool)), ("ranks", "ecr", RANKS_FROM, b.ranks.values)):
        for x in FMT: b[f"{form}_{x}"] = np.nan
        for S in range(first + (2 if form == "august" else 1), LAST + 1):
            for pos in L.POS:
                t = b[ok & (b.position == pos) & (b.season >= first) & (b.season < S)]; m = ok & (b.position == pos).values & (b.season == S).values
                if not m.any(): continue
                A, G = RB.features(t.avail_f, t.pg_PPR, t[col], t.tag, t.ros_team_games); played = (t.ros_games > 0).values
                M = {"avail": lstsq(A, t.y_avail.values), "pg": lstsq(G[played], (t.ros_PPR / t.ros_games.replace(0, np.nan)).values[played], t.ros_games.values[played].astype(float))}
                z = b[m]; av, sc = RB.apply(M, z.avail_f, z.pg_PPR, z[col], z.tag, z.ros_team_games)
                for x in FMT: b.loc[m, f"{form}_{x}"] = z[f"pg_{x}"].values * sc * av
    return b


def pool(b):
    """The men worth asking about: the top of each position by points a game so far, and by August place."""
    keep = set()
    for (s, k, p), g in b.groupby(["season", "k", "position"]):
        keep |= set(g.sort_values("std_pts_PPR", ascending=False).head(POOL[p]).index) | set(g[g.aug.notna()].sort_values("aug").head(POOL[p]).index)
    return b.loc[sorted(keep)]


def compare(d, a, b, level, seed=7):
    """Miss of a minus miss of b: difference, range by drawing player-seasons, seasons lower."""
    x = pd.DataFrame({"who": d.pid + d.season.astype(str), "s": d.season, "v": (d[f"{a}_PPR"] - d.y_PPR).abs() - (d[f"{b}_PPR"] - d.y_PPR).abs()})
    g = x.groupby("who").v.agg(["sum", "size"]).values; rng = np.random.default_rng(seed); n = len(g); draw = []
    for _ in range(DRAWS // 500):
        i = rng.integers(0, n, (500, n)); draw.append(g[i, 0].sum(1) / g[i, 1].sum(1))
    lo, hi = np.percentile(np.concatenate(draw), [50 - level / 2, 50 + level / 2]); by = x.groupby("s").v.mean()
    return x.v.mean(), lo, hi, int((by < 0).sum()), len(by)


def report(b, say=print):
    b = pool(b); name = {"b1": "points a game so far", "price": "his August place", "model": "our model alone", "august": "model + August place", "ranks": "model + experts' places"}; verdict = {}
    for form, first in (("august", TAGS_FROM + 2), ("ranks", RANKS_FROM + 1)):
        d = b[b[f"{form}_PPR"].notna()]; say(f"\n{name[form]}: {d.season.min()}-{d.season.max()}, {d.season.nunique()} seasons, {len(d)} rows of {(d.pid + d.season.astype(str)).nunique()} player-seasons, after Weeks 1 to 3; PPR points a remaining team game (missed games 0)")
        cols = [c for c in ("b1", "price", "model", "august", "ranks") if d[f"{c}_PPR"].notna().all()]
        say("  miss            " + "  ".join(f"{name[c]:>24}" for c in cols)); rows = [("all", d)] + [(p, d[d.position == p]) for p in L.POS] + [(f"after Week {k}", d[d.k == k]) for k in CUTS]
        for lab, z in rows: say(f"  {lab:<14}  " + "  ".join(f"{(z[f'{c}_PPR'] - z.y_PPR).abs().mean():>24.2f}" for c in cols))
        say("  order (rank)    " + "  ".join(f"{np.mean([spearmanr(q[f'{c}_PPR'], q.y_PPR)[0] for _, q in d.groupby(['season', 'k', 'position'])]):>24.3f}" for c in cols))
        for x in ("HALF", "TEP6"): say(f"  all, {x:<9}  " + "  ".join(f"{(d[f'{c}_{x}'] - d[f'y_{x}']).abs().mean():>24.2f}" for c in cols))
        ok = True
        for base in ("b1", "price"):
            m, lo, hi, n, N = compare(d, form, base, 98.75); need = N - 1 if N <= 5 else N - 2; good = m <= -MARGIN and hi < 0 and n >= need; ok &= good
            say(f"  against {name[base]}: {m:+.2f} [98.75% {lo:+.2f}, {hi:+.2f}], lower in {n} of {N} seasons (needs {need}): {'passes' if good else 'does not pass'}")
        mm = lambda z, c: (z[f"{c}_PPR"] - z.y_PPR).abs().mean()
        out = [p for p in L.POS if not (mm(d[d.position == p], form) < min(mm(d[d.position == p], "b1"), mm(d[d.position == p], "price")))]
        say(f"  positions left out until Week 4: {', '.join(out) or 'none'}"); verdict[form] = (ok, out)
    d = b[b.ranks_PPR.notna()]; m, lo, hi, n, N = compare(d, "ranks", "august", 95); say(f"\nexperts' places against the August place, same rows: {m:+.2f} [95% {lo:+.2f}, {hi:+.2f}], lower in {n} of {N} seasons (needs 3)")
    verdict["use_ranks"] = n >= 3
    say("built: " + ("the August place" if verdict["august"][0] else "nothing from the August place") + (", and the experts' places once their list is in" if verdict["ranks"][0] and verdict["use_ranks"] else ""))
    return verdict


def made_up(f, seed, skill):
    """Outcomes nobody scored: from what is known by the week (skill) plus luck; for the self-test and the count."""
    r = np.random.default_rng(seed); f = f.copy(); n = f.ros_team_games.values; f["ros_games"] = r.binomial(n.astype(int), 0.85)
    base = skill * (0.5 * f.std_pts_PPR.values + 0.5 * 18 / np.sqrt(f.aug.fillna(120).values)) + (1 - skill) * 8; pg = np.clip(base + r.normal(0, 3, len(f)), 0, None)
    for s in L.STATS: f[f"y_{s}"] = np.where(f.ros_games > 0, pg / 20, np.nan)
    f["y_rec_yd"] = np.where(f.ros_games > 0, pg * 5, np.nan)
    for x in FMT: f[f"ros_{x}"] = pg * f.ros_games
    return f


if __name__ == "__main__":
    data, status, fp, rows = sys.argv[1:5]; mode = sys.argv[5] if len(sys.argv) > 5 else ""
    f, tg = frames(data); f = attach(f, status, fp, pickle.load(open(rows, "rb"))[0])
    if mode == "--count":
        print(f.groupby("season").agg(rows=("pid", "size"), august=("aug", lambda x: int(x.notna().sum())), ranks=("ranks", "sum"), tagged=("tag", lambda x: int((x != "").sum()))).to_string())
        for s in range(2016, LAST + 1):
            a = {r["gsis"] for r in pickle.load(open(rows, "rb"))[0] if r["season"] == s and r["adp"] and r["adp"] <= 120}; print(s, "drafted in the first ten rounds, no game yet after Week 1, 2, 3:", [len(a - set(f[(f.season == s) & (f.k <= k)].pid)) for k in CUTS])
        sys.exit()
    if mode == "--selftest":
        good, bad = call(made_up(f, 1, 1.0), tg), call(made_up(f, 2, 0.0), tg); quiet = lambda *a: None; n = 0
        def ok(c, what):
            global n; n += 1; print("PASS" if c else "FAIL", what); assert c, what
        v = report(good, quiet); ok(v["august"][0] and v["ranks"][0], "made-up seasons where both the points so far and the August place tell something: the blend passes")
        w = report(bad, quiet); ok(not w["august"][0] and not w["ranks"][0], "made-up seasons where nothing tells anything: it doesn't")
        g = made_up(f, 1, 1.0); last = g.season == LAST
        for c in [c for c in g if c.startswith("ros_") and c not in ("ros_team_games",)] + [c for c in g if c.startswith("y_")]: g.loc[last, c] = g.loc[last, c] * 3 + 1
        g["ros_games"] = g.ros_games.clip(upper=g.ros_team_games); h = call(g, tg); same = lambda c, s: np.allclose(good.loc[good.season == s, c].fillna(-1), h.loc[h.season == s, c].fillna(-1))
        ok(all(same(f"{c}_PPR", LAST) for c in ("b1", "price", "model", "august", "ranks")), "a season's own results never reach its calls")
        ok(all(good[f"{a}_PPR"].sub(good[f"{c}_PPR"]).abs().max() > 0.1 for a, c in (("b1", "price"), ("model", "b1"), ("august", "model"), ("ranks", "august"))), "every form differs from the next")
        L.LAST_WEEK = 17; df, tg2 = L.load(); cut = df[~((df.season == 2023) & (df.week > 2))]; a, c = L.cutoff_frame(df, tg2, 2023, 2), L.cutoff_frame(cut, tg2, 2023, 2)
        ok(np.allclose(L.feats(a).values, L.feats(c).values) and a.ros_PPR.sum() > 0 and c.ros_PPR.sum() == 0, "what the model reads stops at the cutoff week")
        ok(f[f.season < TAGS_FROM].tag.eq("").all() and f[f.season == 2023].tag.ne("").any() and f[(f.season == 2024) & (f.k < 3)].ranks.sum() == 0 and f[(f.season == 2024) & (f.k == 3)].ranks.all(), "status from 2016, the experts' lists where there are any")
        print(n, "checks pass"); sys.exit()
    print("J124, one run. Players with a game played; pool: the top 30 QB, 60 RB, 72 WR, 30 TE by points a game so far and by August place. 2026 graded through Week 15, the others through Week 17."); report(call(f, tg))
