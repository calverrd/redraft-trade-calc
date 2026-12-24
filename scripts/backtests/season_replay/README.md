# Season replay: is the site's advice worth following?

What the site would have said at the time, in public Sleeper leagues, against what their managers did. The method was settled on the owner's three leagues and 300 public ones of 2026; this page reports **700 other leagues of
2026 and 700 of 2025**, each counted once. Plans written first. Weeks 16-18 of 2026 aren't in it. No league, team or person is named anywhere; the leagues' files stay out of the repo.

Ranges count **weeks**, not leagues: all leagues share the same players' games, so a lucky Sunday is lucky in every one of them. (Resampling leagues gives ranges three to ten times too narrow.)

## What everyone knows by kickoff

| Advice | Against | 2026 | 2025 | Both seasons |
| --- | --- | --- | --- | --- |
| Start/sit, Weeks 4-14, managers whose lineups had nobody out or empty | The lineup they set | +1.36 a week | +1.16 | **+1.26** [0.87, 1.65], ahead in 21 of 22 weeks; +0.17 wins in 14 games |
| Start/sit | Sleeper's projections | +0.19 | +0.08 | +0.14 [-0.11, 0.39], **not clear** |
| D/ST, the best of a team's own and those nobody has, Weeks 5-14 | The one the manager started | +1.43 | +0.28 | +0.86 [-0.06, 1.77], 15 of 20 weeks, **not quite clear** |
| Kicker, the same | The one the manager started | -0.25 | -0.60 | -0.42 [-1.77, 0.93], **nothing** |

The projections themselves do beat Sleeper's: of players at one position within 3 points, 0.67 more right in 100 [0.37, 0.96], in 5 of 5 seasons 2022-2026. That's too small to show in 22 weeks of lineups. The kicker formula beats Sleeper's
projections in 7 of the 8 seasons 2018-2025 (the dynasty repo's `kdst_v2`), and one kicker is still much like another.

**How much of a promised gain comes true** (both seasons, Weeks 4-14, 143,686 lineups with nobody out or empty; the League page's "lineup you have set" card):

| The site's lineup promised | Lineups | Got | Scored more |
| --- | --- | --- | --- |
| under 1 point more | 27,341 | +0.2 [-0.2, 0.5] | 51% |
| 1-2 | 21,343 | +1.0 [0.5, 1.5] | 54% |
| 2-3 | 13,771 | +1.8 [1.2, 2.4] | 57% |
| 3-4 | 8,451 | +2.7 [1.9, 3.5] | 60% |
| 4-6 | 8,892 | +4.1 [3.3, 4.9], 22 of 22 weeks | 64% |
| 6-10 | 5,313 | +7.3 [6.2, 8.4], 22 of 22 | 71% |
| 10 and more | 1,985 | +14.1 [12.1, 16.1], 22 of 22 | 80% |

A point or more: promised 3.5, got 2.9. With lineups that had somebody out or a spot empty in, 7.9 and 7.0, so about nine tenths. Under a point is a coin flip, and the card says so instead of telling anyone to switch. (Rule filed first: name a change
only where its size paid in both seasons.)

## Moves made on a Tuesday

Sleeper keeps only its last number for a week, which knows who was ruled out on Friday. With it (the ceiling) the site knows things a Tuesday reader doesn't; with no number for the coming week at all (the floor) it knows less than it did. The
truth on a Tuesday lies between; on a Saturday it's near the ceiling.

| Advice | Against | Ceiling, both seasons | Floor, both seasons |
| --- | --- | --- | --- |
| Waivers, the first name on the list, Weeks 5-13, points over 4 weeks | The manager's own first pickup | +4.3 [2.9, 5.8], 18 of 18 weeks | **+0.8** [-0.3, 1.9], 12 of 18 weeks, **not clear** |
| Trade Calc: names the side that gains more lineup points, Weeks 5-12, 1,974 real trades | A coin | 59.3% [56, 63], 16 of 16 weeks | **58.3%** [55, 62], 15 of 16 weeks |
| ... when it says 30% or more | A coin | 64.6% | 63.4% |
| ... by the size of the gap: 5-30%, 30-50%, over 50% (660, 436 and 726 trades) | A coin | 51%, 61%, 67% | **52%, 58%, 66%** |
| Its projected lineup change, a point of it | What the lineup really gained | 0.73 | 0.61 |

A pickup's promise is low: the first name added about twice the points a week the list gives him, at every size and in both seasons, because depth pays when somebody else is hurt or on a bye. (Nobody was dropped for him in the replay.) A weight
by position on top didn't help: fit on one season, -0.06 [-0.18, 0.06] on the other.

**Who to drop** (32,000 of 81,612 real one-for-one moves, no number for the coming week, the manager's own pickup, his drop against the site's; what each cost the team's real lineups):

| | Over 4 weeks | Through Week 15 |
| --- | --- | --- |
| The rule until now (costs the projected lineup least) saves over the manager's drop | +0.18 [-0.29, 0.64] | **+0.90** [0.01, 1.78], 14 of 18 weeks |
| With the last backup QB a point dearer to drop, over the rule until now | **+0.15** [0.08, 0.22], 16 of 18 weeks | **+0.30** [0.17, 0.43], 18 of 18 weeks |
| ... and over the manager's drop | +0.33 [-0.13, 0.78] | **+1.20** [0.30, 2.09], 15 of 18 weeks |

A dropped quarterback cost 3.8 points over four weeks in 2026 and 5.6 in 2025, other positions 0.8 to 2.2. The point was fitted on 2026 and graded on 2025 (+0.40 for any quarterback, 9 of 9 weeks); then narrowed to the last backup, and never when
the pickup is a quarterback himself, because the wide rule would keep both and drop a back. It changes 1 drop in 40. Wider ties (1 to 8 points) and dropping the lowest trade value were worse.

By season, ceiling / floor: waivers +3.2 / +0.7 in 2026, +5.4 / +0.9 in 2025; the calc 63.8% / 62.7% and 55.5% / 54.5%. The later-weeks change (`../later_weeks/`) moved 22% of first names in 2026, +0.26 [-0.16, 0.68] over 4 weeks: not clear
from this alone.

## How

- **Start/sit** (`startsit.py`): the site's number for the week with everything known by kickoff, best lineup from the same roster, real points.
- **Kickers and defenses** (`kdst.mjs`, `kdst.py`): the page's own formulas, with the stats through the week before and the game's closing line.
- **Waivers** (`replay.mjs`, `waivers.py`): the Waivers tab's own code on each Tuesday. A pickup's worth = the best lineup by Sleeper's projection with him minus without him, each of the next four weeks, in real points. Only pickups
  who were free on the Tuesday. `NO_WEEK=1` for the floor.
- **Trades** (`replay.mjs`, `trades.py`): the Trade Calc's own code on player-only trades between two teams, graded through Week 14 the same way.
- **Drops** (`drops.mjs`, `drops.py`): only players seen in a game in the last three weeks, since the archive can't tell an IR spot from a bench spot.
- `collect.py` gets the leagues, `league.py` reads one, `byweek.py` is the range.

## What to doubt

- 2026's Weeks 1-3 of start/sit were a little behind Sleeper in the first 300 leagues (-0.15).
- The site's side has no waiver order: its first name may have gone to someone else.
- 2025's rest-of-season files were rebuilt from models trained on earlier seasons, but a few weights in the last step were fit on 2021-2025.
- Leading the Trade Calc with the lineup change instead of value was tried: 2 more in 100 right [0, 5] at the ceiling, 1 [-1, 3] at the floor. Not enough to change the page.
