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

## Gemini review (Dec 19): confirmed with fixes, all fixed

| Finding | Fix | Test (fails on the old code) |
| --- | --- | --- |
| Dynasty-only players (no redraft value or projection now, e.g. out injured) were in `nextYear` but not in the table, so the Trade Calc couldn't add them | They're in the table: 0 this season, their dynasty value next season (keeper surplus) | Phase 2: an "out" player is in the table at 0 with next season 7,000 (1 fail) |
| The Trade Calc valued them at 1.0 x dynasty next season, the Keepers tab at 0.4 x dynasty (no redraft value counted as 0) | Keepers tab: no redraft value -> the dynasty value stands in (the mirror of the prototype's own fallback), so both give 1.0 x dynasty. The prototype parity test still passes | Keepers: next season = his dynasty value (1 fail) |
| A QB-TE missing from FantasyCalc's redraft list got two games of stretched points as his whole value (Puka Nacua today: 4,683) | His dynasty value stands in for the market, with the faded points part on top (Puka Nacua: 5,917) | Phase 2: a made-up QB-TE off the redraft list (1 fail) |
| No tests for dynasty-only players or a values file with no dynasty block | Added | Phase 2: no dynasty values -> next season = redraft value |

Left as a documented trade-off (Gemini's option): kickers and defenses have no market value, so they keep their
points-only value and don't fade. The K/DST discount question raised with the owner earlier is still open.
Gemini confirmed these; its one minor note (the stand-in also overwrote the redraft value the rental-sellers list reads) is applied as it suggested: the stand-in is used only for the next-season blend. Test: the redraft value stays 0 (1 fail without it).
Checks now: Phase 2 104, Keepers 54, browser 218; the live check on the real Sleeper keeper league passes.

## K / D/ST value (owner, Dec 19: "discount them", Gemini's suggestion)
Players with no market value at all (kickers and defenses, which FantasyCalc doesn't price, and any player off both
FantasyCalc lists) now count their market part as 0: value = points weight x scaled points (`wP x scaled`). No new
constant: half their scaled points in Week 1, fading with the season (about 6% now). Two guards: with no market file at
all (FantasyCalc down) values stay points-only at full scale; dynasty stand-ins for QB-TE are unchanged.
In the real Sleeper keeper league today every K and D/ST is already at 0 (with two weeks left, none projects above the
streaming level Schedule Edge sets), so the change shows mainly earlier in a season.
Tests: Phase 2 builds a table with Schedule Edge K/DST that beat streaming (made-up) and checks value = wP x scaled
(1 fail on the old full-scale value). Browser: the keeper-badge check accepts "keeper: can't be kept" (the first
roster player in the made-up league at 390 px became a Round 1 draftee once K/DST values dropped).
