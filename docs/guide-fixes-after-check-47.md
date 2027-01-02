# The guide's page: what changes before July (from check 47, Jan 1 2027)
1. Targets: "34% … busted 16%" becomes about 30% and 23%. Avoids: "33% … 15%" becomes 30% and 20%, and say the bust gap isn't shown. The board's tiles the same.
2. "Is it just luck? … none did as well": the shuffles kept the chosen signals. Use the picked-again test instead.
3. "Expect less in a new season": about a fifth to a third less. "Held up in seasons left out of the fit": left out of the fit, not of the choosing.
4. The squares' ends are about 6 points too sure (said 37% and 39%, happened 30% and 33%). Shrink them; the 1.2 stretch goes at the spring refit.
5. The color scale: red's top near 36, or correct the comment (the 95th man is 92% deep in green, 78% in red).
6. The late dart throws come off the page (the owner, Jan 1). Testing goes on.
7. "This order: ahead in X of Y seasons" is flattered the same way: J176 and J177 say level with ADP when the signals are picked again.
8. To file, not run: the ten signals against all 58, both with their settings chosen inside the training seasons, graded on 2027.

## Done Jan 1 2027, late evening (branch `guide-editions`, not live)
- **1, 2, 3, 7:** both pages show the picked-again shares (`PICKED_AGAIN` in `engines/preseason.js`): Targets 30% beat their ADP by 2+ and 23% busted, Avoids 30% busted and 20% beat it, everyone 24% and 26%. From J169's "without them, as in 2027", earlier seasons only.
  The order's tile says about level with ADP (J176: +0.08 a week, somewhere between -1.86 and +2.02, ahead in 9 of 15). The "half its averages" line is about the lists' points a week, which fell from +0.95 and -0.68 to +0.53 and -0.40; the calls' own strength fell by a fifth to a third.
- **4, in words only:** the full board says the highest odds came true about 1 time in 3 when they said nearly 4 in 10. The squares' numbers change at the spring refit.
- **5:** red's top is 37, so the 95th man is as deep in red as in green.
- **6:** the late dart throws are off every page (`lateList()`). The code and its tests stay: `globalThis.RTC_LATE_LIST = true`, or `LATE=1` for the page tests.
- **8** is still to file. Fable and Neon haven't read these changes.

**Jan 2, check 48:** the numbers and sentences all match their sources; one trace of the late list was left ("and 0 late-round names to start from", the first update of the summer): gone, with a test.
