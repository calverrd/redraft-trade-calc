"""J125: players without an NFL team in the rest-of-season numbers (PLAN.md beside this, filed first; one run).

Usage: python3 lab.py DATA_DIR STATUS_DIR FP_DIR [--count | --selftest]
  DATA_DIR, STATUS_DIR, FP_DIR as in ../early_weeks/lab.py, whose loading and consensus code this uses. Prints totals only.
"""
import json, os, sys
import numpy as np
import pandas as pd
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "early_weeks"))
import lab as E  # noqa: E402

L, RB = E.L, E.RB
CUTS = [4, 6, 8, 10, 12, 14]                                  # the live model's own cutoffs
FIRST, LAST, CALL_FROM, GRADE_FROM = 2011, 2026, 2016, 2018   # training from 2011; called from 2016: before it the roster file's status is the season's end, not the week's; two seasons to learn a share from
DOWN = {"QB": .31, "RB": .28, "WR": .29, "TE": .30}           # engines/vorp.js LATER_W: how far the later weeks follow a 0 next week
GONE = {"CUT", "RET", "UFA", "TRC", "TRD"}                    # roster statuses that aren't a place on a team
COEF = json.load(open(os.path.join(E.HERE, "..", "..", "proj", "ros_coefficients.json")))
DRAWS = 10000


def frames(data):
    L.DATA, L.SEASONS = data, list(range(FIRST - 1, LAST + 1)); df, tg = L.load(); out = []
    for s in range(FIRST, LAST + 1):
        L.LAST_WEEK = 15 if s == 2026 else 17
        out += [L.cutoff_frame(df, tg, s, k) for k in CUTS if k < L.LAST_WEEK]
    f = pd.concat(out, ignore_index=True); f["k"] = f.k.astype(int)
    return f, tg


def no_team(f, status, tg):
    """True for a man on no team's list in the week after the cutoff. The list leaves out teams on a bye: for those men, the week before."""
    play = set(zip(tg.season, tg.week, tg.team)); out = np.zeros(len(f), bool)
    for s in sorted(f.season.unique()):
        r = pd.read_csv(f"{status}/roster_weekly_{s}.csv", low_memory=False); r = r[(r.game_type == "REG")]; on = set(zip(r.week[~r.status.isin(GONE)], r.gsis_id[~r.status.isin(GONE)])); weeks = set(r.week)
        for i in np.flatnonzero(f.season.values == s):
            k, p, t = int(f.k.values[i]), f.pid.values[i], f.team.values[i]; w = k + 1 if (s, k + 1, t) in play else k
            out[i] = w in weeks and (w, p) not in on and (k + 1, p) not in on
    return out


def call(f, tg):
    """The live number's parts for every row: points a game played x chance of playing, by the live weights; models from earlier seasons only."""
    out = []
    for S in range(CALL_FROM, LAST + 1):
        p = L.predict(L.fit_models(f[f.season < S], {}), f[f.season == S], None, tg, {})
        for s in E.STATS:
            best = p[[f"std_{s}", f"l4_{s}", f"pr_{s}"]].max(axis=1).fillna(p[f"std_{s}"]); p[f"c_{s}"] = np.minimum(p[f"p_{s}"], COEF["cap_mult"] * best + p.groupby(["k", "position"])[f"std_{s}"].transform("mean")); p[f"f_{s}"] = 0.0
        p["rate"] = 0.0
        for pos in L.POS:
            m = p.position == pos; a = COEF["avail_stack"][pos]; av = np.clip(p.loc[m, "p_avail"] * a[0] + p.loc[m, "avail_to"] * a[1] + a[2], .02, 1)
            for s in E.STATS: c = COEF["stat_stack"][pos][s]; p.loc[m, f"f_{s}"] = np.clip(p.loc[m, f"c_{s}"] * c[0] + p.loc[m, f"std_{s}"] * c[1] + c[2], 0, None)
            pg = L.score(E.line(p[m], "f_").assign(position=pos), "PPR").values; z = p[m]; r = np.zeros(len(z))
            for name, ok in (("late", z.ranks.values), ("none", ~z.ranks.values)):
                if ok.any(): v, sc = RB.apply(COEF["consensus"][name][pos], av.values[ok], pg[ok], z.ecr.values[ok], z.tag.values[ok], z.ros_team_games.values[ok], name != "none"); r[ok] = pg[ok] * sc * v
            p.loc[m, "rate"] = r
        out.append(p)
    return pd.concat(out, ignore_index=True)


def grade(b, say=print):
    """Only the men without a team. Next week 0 both ways (Sleeper lists none of them); the weeks after: today's rate less DOWN, or the rate x the share earlier ones kept."""
    d = b[b.off & (b.ros_team_games > 1)].copy(); n = d.ros_team_games; d["y"] = d.ros_PPR / n; d["site"] = d.rate * (1 - d.position.map(DOWN)) * (n - 1) / n; d["full"] = d.rate * (n - 1) / n; d["new"] = np.nan; share = {}
    for S in range(GRADE_FROM, LAST + 1): t = d[d.season < S]; share[S] = float(np.clip(t.ros_PPR.sum() / (t.full * t.ros_team_games).sum(), 0, 1)); d.loc[d.season == S, "new"] = d.full[d.season == S] * share[S]
    d = d[d.season >= GRADE_FROM]; v = (d.new - d.y).abs() - (d.site - d.y).abs(); g = pd.DataFrame({"who": d.pid + d.season.astype(str), "v": v}).groupby("who").v.agg(["sum", "size"]).values
    rng = np.random.default_rng(7); i = rng.integers(0, len(g), (DRAWS, len(g))); lo, hi = np.percentile(g[i, 0].sum(1) / g[i, 1].sum(1), [2.5, 97.5]); by = v.groupby(d.season).mean(); need = len(by) - 2
    ok = v.mean() < 0 and hi < 0 and (by < 0).sum() >= need; final = float(np.clip((lambda t: t.ros_PPR.sum() / (t.full * t.ros_team_games).sum())(b[b.off & (b.ros_team_games > 1)].assign(full=lambda t: t.rate * (t.ros_team_games - 1) / t.ros_team_games)), 0, 1))
    say(f"{d.season.min()}-{d.season.max()}, {len(by)} seasons, {len(d)} rows of {len(g)} player-seasons without a team after Weeks 4 to 14; PPR points a team game left")
    say(f"  they scored {d.y.mean():.2f}; the site says {d.site.mean():.2f}, the share {d.new.mean():.2f}   played again at all: {(d.ros_games > 0).mean():.0%} of rows")
    say(f"  miss: site {(d.site - d.y).abs().mean():.2f}, share {(d.new - d.y).abs().mean():.2f}: {v.mean():+.2f} [95% {lo:+.2f}, {hi:+.2f}], lower in {(by < 0).sum()} of {len(by)} seasons (needs {need})")
    big = d.site >= 3; say(f"  the {big.sum()} rows the site gives 3 or more: scored {d.y[big].mean():.2f}, site {d.site[big].mean():.2f}, share {d.new[big].mean():.2f}")
    say(f"  share by season: " + " ".join(f"{s} {x:.2f}" for s, x in share.items()) + f"; from all seasons {final:.2f}"); say("passes" if ok else "does not pass")
    return ok, final


if __name__ == "__main__":
    data, status, fp = sys.argv[1:4]; mode = sys.argv[4] if len(sys.argv) > 4 else ""
    f, tg = frames(data); f = E.attach(f, status, fp, []); f["off"] = no_team(f, status, tg)
    if mode == "--count":
        b = call(f, tg); print(b.groupby("season").agg(rows=("pid", "size"), no_team=("off", "sum"), rate3=("rate", lambda x: int(((x >= 3) & b.off[x.index]).sum())), ranks=("ranks", "mean")).to_string()); sys.exit()
    if mode == "--selftest":
        n = 0
        def ok(c, what):
            global n; n += 1; print("PASS" if c else "FAIL", what); assert c, what
        r = np.random.default_rng(1); b = call(f, tg); kept = 1 - b.position.map(DOWN)
        def made(share): z = b.copy(); k = np.where(z.off, share, 1.0); z["ros_PPR"] = z.rate * k * (z.ros_team_games - 1) * r.uniform(0, 2, len(z)); z["ros_games"] = np.where(z.ros_PPR > 0, 1, 0); return z
        q = lambda *a: None; ok(grade(made(.1), q)[0] and abs(grade(made(.1), q)[1] - .1) < .05, "made-up seasons where men without a team keep a tenth: passes, and finds about that")
        ok(not grade(made(kept), q)[0], "where they keep what the site gives them: it doesn't")
        ok(b.off.any() and not b.off.all() and b.off.mean() < .2, "some men have no team, most have"); ok((b.rate > 0).any() and (b.rate <= 60).all(), "rates are points"); print(n, "checks pass"); sys.exit()
    print("J125, one run."); grade(call(f, tg))
