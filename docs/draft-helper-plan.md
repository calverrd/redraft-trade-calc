# The live draft helper: what to take right now (built for snake drafts and auctions Jan 1 2027; not live)

The owner, Jan 1 2027: "We would then need to build a draft tool around it as well. Are we able to build something that as I draft, it updates with optimal picks to make at each position based on what we've learned?" and "It would need to sync with
sleeper and espn and update basically constantly during a draft."

The owner, later that night, after J176 and J177: "build the draft assistant that way, starting from ADP": who's left, who will last to your next pick, what waiting costs and your roster's needs, with our Targets and Avoids as tags and the board left in ADP order.

## Built (branch `guide-editions`; not live)
- **One card on top, snake drafts** (`engines/assistant.js`, `assistant()` in `views/draft.js`): your next pick and the one after, the starting spots you still have to fill, the best man left by ADP, and a tile each for QB, RB, WR and TE with the three best left by ADP,
  the chance each is there at both picks, and what waiting costs. Targets and Avoids are tags. The card says our list about tied plain ADP on 2012-2026, so use the tags to break a tie.
- **The same card for auctions** (`auctionAssist`): your money, spots and highest legal bid, how many teams can bid more, the spots still to fill, and the three dearest left at each position with what each would go for now, from the tab's own live prices. The price is the most to pay, not what he's worth to your team.
  In one-quarterback leagues those prices come from 176 real 2026 auctions; in superflex leagues they're worked out from value and untested. The calls were tested in snake drafts only, and the card says so.
- **Best available** is in ADP order too, without our moves. The late dart throws are off this tab.
- **Faster reads:** Sleeper every 3 seconds and ESPN every 5 while a draft is on (10 and 20 before it, or after a failed read), and at once when the phone comes back to the page. ESPN reads only its draft parts.
- **Gone:** mark a man by hand when a feed is late or the league is private, with Undo. The league's own pick wins. "Forget this league" clears the marks.
  In an auction (Jan 2 2027, the owner: "add a Gone button for auctions too") it asks who got him and for how much: a team with a spot left, whole dollars, no more than that team can legally pay. "Mark another sale" takes anybody else by name. Money, spots and prices follow. A sale has no number by hand, so the league's own sale replaces the mark by the player alone, at its own team and price. Each mark has an Undo in the picks list.
- **A bug found on the way:** ESPN lists picks nobody has made yet with player id -1, and the tab would have read each as a defense (`isMade` in `adapters/espn.js`). The live site still has it.

## Still to build or try
- **Kickers and defenses:** no tile for them yet; the card says when they're still to start, and they're in the list under it.
- **Auctions with defensive players:** a sale of a player the site doesn't carry (an IDP) is left out of the feed, so that team's money and spots read too high. Older than the helper; to be fixed before an IDP auction uses it.
- **A practice draft** on each site, on a phone, in July and August.

## The open question: ESPN
One public project's notes say ESPN gives out no picks until the draft is over, and other draft helpers ask for a browser add-on for ESPN. Not checked by us. Test it in a practice league as soon as ESPN opens 2027. If the picks don't come,
the choices are a small browser add-on for a computer, or marking by hand on a phone.

## Before it says "take him"
- **J176 (Jan 1, `scripts/backtests/our_list/`): drafted strictly off our list, 2,400 times a summer, the strict version is level with ADP; the plan on top adds nothing we can show.** J177 then used smaller moves: the same answer. Until a list beats ADP on summers it hasn't seen, the card shows the best men and the facts and doesn't claim an edge.
- Its own filed plan and pass rule first. The rule drafts 2012-2025 by itself in J171's simulator, from every spot, against the best man by ADP; the calls come from earlier seasons only.
- It must not do worse than the plan followed by hand. If it does, the card shows the facts and leaves out "we'd take".
- Fable reads it with its own code; Neon reads the finished page; the owner uses it in practice drafts in July and August.

## When
The rest by May, practice drafts from July, used for real in August. Nothing goes live before the guide does.

## The late dart throws
The owner, Jan 1 2027: "Drop it for now but I want us to continue testing it when we work on the preseason guide." The list comes off the page with the next change to the guide; new ideas for late picks get their own plans.

## Check 48 (Fable, Jan 2 2027) and what was done
- **Your own pick counted as one that could take him.** At the turn (picks 12 and 13) the card said 74% and a cost of waiting where nobody picks in between. `availability.js` now leaves your picks out (`passing`): each man's odds are his odds if you pass on him.
  Played out 8,000 times from two spots: within 1.3 points everywhere; before, up to 4 points off at picks 11 and 14, and no worse far from the turn. The Players and Odds views use the same numbers.
- **"Likely best left"** named the first man by ADP with a 10% chance. It names the one likeliest to be the best left, with his chance.
- **An ESPN player the site knows only as `espn:<id>`** could be counted twice beside a mark. On this page he's now the board's man of that name and position.
- **Last sale** is the latest of the league's and yours; marks from before a draft was started over are dropped.
- Not read in a browser by Fable; an iPhone's keyboard when a pick lands while typing: try it at July's practice.
- **Check 50 (Jan 2): the mends hold,** played out again with Fable's own code in ten cases (within 2.1 points). Taken from it: keepers don't hide a restarted draft, a short first name matches on the same team, and the Players and Odds views say the odds are if you pass on him. Left: the Odds view works out 15 picks on every poll (0.1 seconds on a Mac): time it on a phone in July.
- **Neon's read (Jan 2), and what was done:** the board now follows the league. A pick that is undone comes off when two reads in a row lack it, a changed team, price or keeper is put right, and a draft started over empties the board. Every read has a time limit (15 seconds Sleeper, 25 ESPN): one that hung used to stop the live draft for good. Every 30 seconds the Sleeper board also reads who owns the picks now and whether the league has a new draft. Undo stays after your last pick. An auction has a box to look up any player's price. Superflex leagues are told what is untested. Players at the same whole dollar stay in order.
  - Left: ESPN's traded picks, and teams with different auction budgets (neither seen in a real league yet). A pick undone in ESPN and made again with a man the site can't name keeps the old name.
  - The time limits, the 30 seconds and the two reads are judgement: NUMBERS rows on the move-in day.
