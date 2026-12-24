"""Ranges that count weeks, not leagues: every league shares the same players' games, so 700 leagues in one week are one draw of that week's luck, not 700."""
import numpy as np
from scipy import stats
def byweek(v, w):
    g = v.groupby(w).mean(); m, s = g.mean(), g.std(ddof=1) / len(g) ** .5; t = stats.t.ppf(.975, len(g) - 1)
    return f"{m:+.2f} [{m - t * s:+.2f}, {m + t * s:+.2f}], above 0 in {(g > 0).sum()} of {len(g)} weeks"
