# The live draft helper: what to take right now (plan, Jan 1 2027; nothing built yet)

The owner, Jan 1 2027: "We would then need to build a draft tool around it as well. Are we able to build something that as I draft, it updates with optimal picks to make at each position based on what we've learned?" and "It would need to sync with
sleeper and espn and update basically constantly during a draft."

## What the Draft tab has today (live since Dec 24)
- It reads new picks by itself: every 10 seconds from Sleeper, every 20 from a public ESPN league (`views/draft.js` `POLL_MS`).
- The board, every player greyed out once he's gone, the chance each man is still there at your next picks (fitted on 1,625 real drafts), and what waiting costs at each position.
- It never says "take him". It doesn't use the draft plan (J171), and nobody has watched it through a real ESPN draft.

## What to build
1. **One card on top: your pick.** The best man at each position for your team right now, the one we'd take first, and why in one line (price, call, chance he's back at your next pick).
2. **The pick rule:** the guide's order once its sizes are right, your roster so far, and the chance a man lasts. VORP only to show how big a drop is, never as the order (it lost in 13 of 14 summers).
3. **Auctions:** the same card with the most to pay, from the live prices the tab already has.
4. **Faster reads:** Sleeper every 2 to 3 seconds while a draft is on; ESPN's draft part only, not the whole league, about every 5. Read at once when the phone comes back to the page: phones stop a page that isn't in front.
5. **By hand:** tap a man to mark him gone, and undo. Needed when a feed is late or the league is private.

## The open question: ESPN
One public project's notes say ESPN gives out no picks until the draft is over, and other draft helpers ask for a browser add-on for ESPN. Not checked by us. Test it in a practice league as soon as ESPN opens 2027. If the picks don't come,
the choices are a small browser add-on for a computer, or marking by hand on a phone.

## Before it says "take him"
- **J176 (Jan 1, `scripts/backtests/our_list/`): drafted strictly off our list, 2,400 times a summer, the strict version is level with ADP; the plan on top adds nothing we can show.** So the calls' sizes come first. Until a list beats ADP on summers it hasn't seen, the card shows the best men and the facts and doesn't claim an edge.
- Its own filed plan and pass rule first. The rule drafts 2012-2025 by itself in J171's simulator, from every spot, against the best man by ADP; the calls come from earlier seasons only.
- It must not do worse than the plan followed by hand. If it does, the card shows the facts and leaves out "we'd take".
- Fable reads it with its own code; Neon reads the finished page; the owner uses it in practice drafts in July and August.

## When
Built by May, practice drafts from July, used for real in August. Nothing goes live before the guide does.

## The late dart throws
The owner, Jan 1 2027: "Drop it for now but I want us to continue testing it when we work on the preseason guide." The list comes off the page with the next change to the guide; new ideas for late picks get their own plans.
