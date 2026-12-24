# Results: will he still be there? Snake drafts (Dec 24 2026)

Population: completed public Sleeper snake drafts, 8-14 teams, 13+ rounds, no keepers, started Aug 10 to Sep 12: 319 (2023), 401 (2024), 405 (2025) and 500 (2026, the cap).
Target: still undrafted after m more picks. Score: log loss, lower is better. [Brackets]: 90% range from resampling a season's drafts. Printouts: `out/dev.txt`, `out/confirm.txt`.

| Season | Race | Best available goes next | Gap | Plain spread around ADP | Gap |
|---|---|---|---|---|---|
| 2023 (numbers from 2024) | 0.4165 | 0.4935 | -0.0770 [-0.0793, -0.0745] | 0.4396 | -0.0230 [-0.0280, -0.0193] |
| 2024 (numbers from 2023) | 0.4194 | 0.4923 | -0.0729 [-0.0757, -0.0700] | 0.4421 | -0.0227 [-0.0353, -0.0145] |
| **2025, once, frozen** | **0.4065** | 0.4870 | -0.0806 [-0.0824, -0.0785] | 0.4388 | -0.0323 [-0.0617, -0.0160] |
| **2026, once, frozen** | **0.4047** | 0.4840 | -0.0792 [-0.0807, -0.0777] | 0.4235 | -0.0188 [-0.0203, -0.0174] |

**1. Race: passes.** On 2025 and 2026 together every 10-point bin is within 2.4 points (said 45.1%, happened 47.3%; said 65.2%, happened 67.6%).
**2. Needs ("he has a QB already"): fails.** Worse in both development seasons (+0.0060 [+0.0051, +0.0069], +0.0008 [+0.0005, +0.0011]). It helped quarterbacks a little and hurt tight ends
and defenses more. Not opened on 2025 or 2026, not built.

**What ships:** shape L, a 10.06, s 0.0914, fitted on all four seasons.

**In plain words.** The odds don't name a different player than "best available goes next" does (right side of 50%: 81% against 80 to 81%). They say how sure to be.

**Limits, and where I'd look hardest for my own error**
1. **ADP is the value at kickoff**, so a little of each season's drafts is in it. No earlier copy exists. It flatters all three methods.
2. **The site updates ADP daily;** a draft on August 10 goes by an ADP that's three weeks younger than the tested one. Odds that early are probably a little too sure.
3. **Keeper leagues weren't tested.** Kept players are simply gone and their picks don't count.
4. **Your room isn't the average room.** League-mates who draft by another site's list make the odds too sure. ESPN rooms weren't tested at all.
5. Four seasons share their surprises; the brackets are about drafts and are too narrow for a new season.
