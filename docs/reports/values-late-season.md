# Change report: Trade Calc values late in the season (and next-season value in keeper leagues)

Status: built locally Dec 19, 2026; **not pushed** (waiting for the Gemini pass and the owner's OK).

## The problem (owner, Dec 19, with a screenshot of his ESPN keeper league)
"Trade Calc values seem to be way off": Josh Allen 8,134 against Jalen Coker 987 and Jaylen Waddle 579. Every value was
0.5 x FantasyCalc redraft + 0.5 x points over replacement for the rest of the season, scaled so the best players reach
the market's top values. With Weeks 16-17 left that second half covers two games, so small gaps were stretched onto the
0-10,000 scale. Today's data, 12-team PPR:

| Player | FantasyCalc | Points part (scaled) | Before | After |
| --- | --- | --- | --- | --- |
| Josh Allen | 4,863 | 10,127 | 7,495 | 5,173 |
| Jalen Coker | 1,508 | 1,135 | 1,321 | 1,486 |
| Jaylen Waddle | 1,165 | 0 (below replacement over 2 games) | 583 | 1,097 |
| Ja'Marr Chase | 9,109 | 4,408 | 6,758 | 8,833 |

## What changed (owner's choice: "Both")
1. **The points part fades as the season ends** (`pointsWeight` in `engines/trade.js`): its weight is
   0.5 x (fantasy weeks left / the league's last fantasy week), linear by judgement. Week 1 = 0.5 as before; Week 15 in a
   Week-17 league = 0.06. Players with no FantasyCalc value (K, D/ST, and a few others FantasyCalc drops late in the
   season) keep their points-only value as the spec asks (VORP-only fallback), so they don't fade.
2. **Keeper leagues value next season the Keepers tab's way**: the value table carries `nextYear` = 0.6 x FantasyCalc
   redraft + 0.4 x FantasyCalc dynasty (`VALUE_BLEND.y1`, the keeper prototype's weights; a player with only a dynasty
   value gets that). Keeper surplus (next season's value minus his keeper cost) and next year's picks / auction dollars
   are priced from it (they were priced from this season's redraft value). The Trade Calc's keeper mode, on by default
   in keeper leagues, adds that surplus to each player.

Also in this commit (Gemini, minor, on the keeper-rules fixes): the Trade Calc's "undrafted" hint follows the calc's own
round step and never shows round 0 (`max(1, min(latest round, waiver round + step))`).

## Checks
- Phase 2 (101): the blend test now uses the table's points weight; points weight 0.5 at the start, 0.5 x 2/17 at
  Week 15, 0 at the end; next-year value = 0.6 redraft + 0.4 dynasty; next year's picks priced from it; keeper surplus
  = next-year value minus keeper cost (break tests: fixed 0.5 weight, 2 fails; surplus from this season's value, 1 fail).
- Browser 218: the undrafted hint follows a "3 rounds earlier" step (a 7th).
- Phase 1 146, Phase 3 52, Keepers 52, Stats page 30, syntax.
