"""The rest-of-season projection's last step (ROS lab run 4): expert consensus rank and injury status.

One place for the arithmetic, used by the daily build (build_ros.py) and the backtest (scripts/backtests/ros_lab/run4.py),
so the site can't drift from what was graded. Every weight is fit there (ros_coefficients.json, "consensus"); hand-set:
  UNRANKED 150   the rank given to a player the consensus leaves out (its position lists end near 100-150)
  limits         availability 0.01-1, the stat line scaled by 0.25-4 times: guards against wild inputs, wide enough to
                 matter only for fringe players
"""
import re

import numpy as np

# FantasyPros' rest-of-season PPR position pages, as DynastyProcess names them
PAGES = ["/nfl/rankings/ros-qb.php", "/nfl/rankings/ros-ppr-rb.php", "/nfl/rankings/ros-ppr-wr.php", "/nfl/rankings/ros-ppr-te.php"]
UNRANKED = 150   # see above


def flags(tag):
    """(on a long-absence list, Out or Doubtful, Questionable) from an injury tag (Sleeper's or the NFL report's)."""
    t = str(tag or "")
    return (float(bool(re.match(r"IR|PUP|NFI", t, re.I))), float(bool(re.match(r"Out|Doubtful|Sus", t, re.I))),
            float(bool(re.match(r"Questionable", t, re.I))))


def features(avail, pg, ecr, tags, left, consensus=True):
    """Design matrices without the constant: availability and points per game. Arrays of one position's players;
    left = his team's games left through Week 17."""
    avail, pg, left = (np.asarray(x, float) for x in (avail, pg, left))
    ecr = np.asarray(ecr, float)
    f = np.array([flags(t) for t in tags]).reshape(-1, 3)
    res, out, q = f.T
    A = [avail, res, res * left, out, out * left, q]
    G = [pg]
    if consensus:
        un = np.isnan(ecr).astype(float)
        lr = np.log(np.where(np.isnan(ecr), UNRANKED, np.maximum(ecr, 1)))
        A += [lr, lr ** 2, un]
        G += [lr, lr ** 2, un]
    return np.column_stack(A), np.column_stack(G)


def apply(M, avail, pg, ecr, tags, left, consensus=True):
    """(new availability, what to multiply the per-game stat line by)."""
    A, G = features(avail, pg, ecr, tags, left, consensus)
    a, g = np.asarray(M["avail"]), np.asarray(M["pg"])
    av = np.clip(A @ a[:-1] + a[-1], 0.01, 1)
    new = np.clip(G @ g[:-1] + g[-1], 0.1, None)
    return av, np.clip(new / np.maximum(np.asarray(pg, float), 0.5), 0.25, 4)
