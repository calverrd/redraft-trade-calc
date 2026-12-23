# Change report: traded picks on the Draft board, who to drop on Waivers

Status: built locally Dec 23, 2026 (branch `traded-picks-board` off main 8ca6090); **not pushed**. Gemini's pass on the first version (faff9cd) came back Dec 23 with one bug, fixed below; the fix needs its confirmation, then the owner's `push`.
Asked for by the owner: "yes" to fixing traded picks on the Draft tab, then "fix anything that we currently need to fix."

## What was wrong

1. **The Draft tab ignored traded picks.** Every cell belonged to its column, though the league file already had the trades. A pick made by its new owner sat in the old owner's column with no word about it, your orange edge was on picks you had traded away and not on ones you had bought, and in the next-draft plan a keeper paid for with a bought pick was
   listed as "Not placed" or put in a pick his team no longer owns. In the owner's keeper league 19 of 150 picks of this year's draft were made by another team than the column says, and 8 picks of next year's have moved.
2. **Linear and third-round-reversal drafts were drawn as snake drafts**, so half their rounds were in the wrong columns. (Found while fixing 1: with owners shown, every one of those cells would have grown an arrow.)
3. **Waivers never said who to drop.** On a full roster each add costs a player, and the lineup gain left that cost out.
4. **In a league's last week the bid note still read as if money could be saved.**

## What changed

| File | Change |
| --- | --- |
| `assets/js/engines/draft.js` | `pickNoAt` (new): the overall pick of a slot in a round, for snake, linear and reversal drafts. `boardGrid`: each cell has `ownerId` (the team that made the pick, else the pick's new owner, else the column) and `moved`. A planned keeper goes in the latest free pick his team owns in that round, the one the Keepers tab spends (`pickCurve`). |
| `assets/js/views/draft.js` | "→ Team" under a traded pick; the orange edge follows the owner; an open pick is labeled by its order in the round (slot 1 of round 2 in a 10-team snake is 2.10, it said 2.01); the note explains the arrow when there is one. |
| `assets/js/adapters/sleeper.js`, `assets/js/state/schema.json` | `draft.order` and `draft.reversalRound`, both optional: a league saved before this reads as snake until its next sync. |
| `assets/js/engines/waivers.js` | On a full roster each bid names the drop: whoever your best lineup misses least over the same weeks. Within 0.05 points, the one with the least trade value (keeper leagues: this season's or next season's, whichever is more). While a week is on, each add is priced two ways and the better one shown: now, for somebody who hasn't played, or after the week ("drop … after week 16"), for anybody, counting only the weeks after it. The gain shown is what's left after the drop. `lastWeek`. |
| `assets/js/views/waivers.js` | "drop …" under the gain; the note says what it means, and in the last week that unspent money is worth nothing. |
| `scripts/backtests/faab_bids/PLAN.md` | A January test of the 4% bid rule against real bids. A draft; nothing has run. |

Hand-set: `SAME_COST` 0.05 points, the cut below which a bid already isn't listed (comment at the line). No model, projection, value or ranking changed. Bid numbers change only where the drop would have cost lineup points.

## Checks

- **The owner's league, live from Sleeper:** all 150 picks of 2026 agree with the team Sleeper says made them (19 arrows, 19 expected); next draft 8 arrows for 8 trades, 26 planned keepers placed, none left over. Waivers: 15 bids over the ten teams, each naming a drop; the slowest redraw took 34 ms.
- `check_phase4.mjs` 72 (was 63), `check_moments_engine.mjs` 104 (was 91), `check_draft_page.mjs` 63 (was 57), `check_shell.mjs` 244 (was 242). The drop numbers were worked out by hand first.
- On main's code the new checks on the board fail: 6 in `check_draft_page.mjs` and the first 4 written in `check_phase4.mjs` (the later ones import `pickNoAt`, which main doesn't have). 11 deliberate breaks of the new code, all caught; one got through at first (a drop whose game has started) and its test was tightened.
- Season moments, every tab at every moment: 14,381 passed, 0 failed. The first full run failed once (`divisions-wk10`, Waivers): the page now takes off what the drop costs and the test still added him for free. The test now does that sum itself, and checks that the player named is on the roster, hasn't played, and that nobody else would cost less.
- Every other suite: same results as main.

## Known limits

- A pick traded *during* a live draft shows its arrow once the pick is made, or after a sync: the live poll reads picks, not trades.
- The Keepers tab still prices next year's picks in snake order, whatever the league drafts.
- "After week 16" takes the whole week as over at once. Sleeper lets go of players when its week turns, usually Tuesday or Wednesday.
- Each drop is worked out for that one claim. Two claims can name the same player; the note says so.
- A player on your bench who could go to an open IR spot isn't treated as a free spot.
- ESPN doesn't give us traded picks before a draft, so ESPN boards show a moved pick only once it's made.

## Where I'd look hardest for my own error

- **The drop.** It looks only at the weeks left and trade value. In a keeper league late in the season that could name somebody worth keeping at his price: the note says to check him against your keepers, but the engine doesn't.
- **Reversal.** No league of the owner's uses it, so it's tested on Sleeper's description of the setting and made-up drafts, not on a real one.
- **Trades that move the same pick twice.** Sleeper's list holds one row per pick with its latest owner; the owner's league agrees row for row with the draft's own list, but it's one league.

## Gemini's review (Dec 23)

| Finding | Checked | Fix | Test |
| --- | --- | --- | --- |
| On a full roster, once everyone has played, a bid shows with no drop and no cost (`waivers.js`, `if (!cost.length)`) | Real, on a made-up league. **And wider than reported:** on a Monday with only your quarterback left, he was the only player who could be named, so the cost was a starter and a good bid vanished from the list | Now or after the week, as above, in place of skipping. When it's the league's last week and everyone has played, there's no bid and the page says why | 6 new in `check_moments_engine.mjs`; 7 deliberate breaks of the fix, all caught (2 only after a test was added). `check_moments.mjs` works out both ways itself at every live moment |
| The Draft tab says "snake" for a reversal draft | Right | "snake with a round 3 reversal" | read by eye |
| The last-week note tells a team with $0 to bid up | Right | It says only $0 claims are open to them, if the league allows those | read by eye |
| `pickNoAt`, `boardGrid`, the early stop, ties, keeper values, the wording | Confirmed by Gemini | none | |
| Waiver-bid plan: units, $0 rows, price against worth | Two right, one half right: see the plan's last section | plan only | |

**For the confirmation pass:** the block from `if (!openSpots && spots)` to `bids.splice(BID_SIZE)` in `engines/waivers.js` is new since the last look, and so are `locked` and the two notes. Where I'd look hardest: a claim "after the week" gives up this week's points, so when both ways are within 0.05 the page says now.
