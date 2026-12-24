# Draft Board: Players, Odds, and what waiting costs (Dec 24, 2026)

Status: built locally (branch `draft-views`). Not pushed. Held until after Week 18, like every model change; needs Gemini's audit, a confirmation pass on its fixes, and the owner's push.

**Owner's ask (Dec 24):** refine the dynasty draft board until noon; "Your work will also influence our redraft draft board too." He liked boards that grey players out as they're drafted, and a heat map of how likely
a player is to be there.

## What a visitor sees (snake drafts, both views of `#draft`)

- **Picks | Players | Odds**, one switch, kept in this browser (`rtc_draft_view_v1`).
- **Players:** every player a tile in ADP order. Drafted ones go grey, with the pick and how far it was from his ADP. A yellow ring: he has slid. A tap opens his card: his chance to be there at each of your picks.
- **Odds:** a heat map. Rows are the players still there, columns are your picks or every pick.
- **Your next pick:** who has a real chance to be there, and "if you wait": points a week lost at each position between this pick and your next one.
- **Planned keepers** on the *Next draft* board are grey, and the picks they cost are skipped.
- Auctions are unchanged.

## The numbers

| Number | Value | Where it's from |
| --- | --- | --- |
| Odds (`RACE`) | shape L, a 10.06, s 0.0914 | Fitted on 1,625 real snake drafts, 2023-2026. Passed on 2025 and 2026, each opened once (`scripts/backtests/draft_avail/RESULTS.md`) |
| Extra names behind the list | 30 | Judgement; the same in the test |
| "Slid" (`SLID`) | 25% or less to last this long, by the odds from before pick 1 | Judgement, the same as on the dynasty site |
| "A real chance to be there" | 40% or more | Judgement, the same as on the dynasty site |
| Folded into one line on the heat map | Under 3% at every pick shown | Judgement, the same as on the dynasty site |
| Points a week | The Pre-Season tab's own curves | Already on the site |

**Tested and left out:** other teams' needs. The odds got worse in both development seasons.

## Not covered

- Odds go by Sleeper's ADP. A room that drafts from another list will surprise them, and ESPN rooms weren't tested.
- Dark mode has styles, but the site never turns it on (`january-list.md`).
- A live draft with keepers on the board has still never been seen.

**Tests:** `tests/engines/check_availability.mjs` (the engine against the lab's own program, with a wrong shape failing), and a new part of `tests/site/check_draft_page.mjs`.
