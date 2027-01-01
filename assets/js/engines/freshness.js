// Is the data on the page today's? (Dec 22, season-moments check: a week-old file, or one that didn't load, used to look like any other.)
// Pure: engines and views read it through model.js.

// A file is old after 30 hours. The daily build puts new files up by about 10:10 UTC, so a good one is never more than about 25 hours old; past 30 at
// least one morning's update didn't run (hand-set).
export const OLD_FILE_MS = 30 * 60 * 60 * 1000;

const NAME = { ros: 'rest-of-season projections', sleeper: "Sleeper's weekly projections", week: 'matchup model', kdst: 'kicker and D/ST projections', depth: 'injury tags', values: 'market values', usage: 'usage stats' };
// what a page does without the file
const WITHOUT = {
  ros: 'so there are no points or lineups here', sleeper: "so this week's points are from our own model alone", week: "so this week's points are Sleeper's alone",
  kdst: 'so kickers and defenses are valued from their points in your league so far', depth: "so players who are out may still show points", values: 'so values here are projected points alone', usage: 'so there are no role reads here'
};
const stamp = { ros: f => f.updated, sleeper: f => f.built, week: f => f.built, kdst: f => f.updated, depth: f => f.updatedAt, values: f => f.updated, usage: f => f.updated };

export const dayText = t => new Date(t).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
export const timeText = t => new Date(t).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const list = a => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);

/** What's wrong with the data, for noteLines. files: {ros, sleeper, week, kdst, depth, values, usage} (null = didn't load); proj: buildProjections' result. */
export function dataStatus({ files, proj, state, clock, now = Date.now() }) {
  const on = !!(proj?.inSeason && proj.weeks.length), missing = [], old = [];   // on: there are fantasy weeks left to project
  // the model starts once Week 1 is over; with no league, September on counts as the new season
  const d = new Date(now), early = !!files.ros && (state ? files.ros.season < state.season && state.currentWeek >= 1 && state.currentWeek <= 18 : files.ros.season < d.getFullYear() && d.getMonth() >= 8);
  const starts = pos => !state || state.settings.starterSlots.some(s => s.count > 0 && s.eligible.includes(pos));
  const matters = { ros: on || !files.ros, sleeper: on, week: on, kdst: on && (starts('K') || starts('DST')), depth: on, values: true, usage: on };
  for (const k of Object.keys(NAME)) {
    if (!(k in files) || !matters[k]) continue;
    if (!files[k]) { missing.push(k); continue; }
    const at = Date.parse(String(stamp[k](files[k])).replace(/(T\d\d:\d\d)Z$/, '$1:00Z'));
    if (Number.isFinite(at) && now - at > OLD_FILE_MS) old.push({ k, at });
  }
  // right after a week turns over the matchup model is still on the old week until the next morning: that's how it works, not a fault
  if (on && files.sleeper && !missing.includes('sleeper') && !proj.sleeperWeek && !old.some(o => o.k === 'sleeper')) missing.push('sleeper');
  return { missing, old, early, noValues: on && !!proj?.early, week: state?.currentWeek ?? 0, blind: on && !clock?.live };
}

/** The lines a page shows, for the files it uses. */
export function noteLines(s, keys) {
  const out = [], miss = s.missing.filter(k => keys.includes(k)), old = s.old.filter(o => keys.includes(o.k));
  if (s.early && keys.includes('ros')) out.push(`No projections for this season yet: they start the morning after Week 1 is over${s.week > 1 ? ", or in Week 4 if this summer's draft board didn't load" : ''}.`);
  // before Week 4 the early points count for nothing in a trade value (trade.js), so without the market there are none
  for (const k of miss) out.push(`The ${NAME[k].replace(/^Sleeper's/, 'Sleeper')} didn't load, ${k === 'values' && s.noValues ? 'so there are no trade values here' : WITHOUT[k]}. Try again in a minute.`);
  const days = new Map(); for (const o of old) { const d = dayText(o.at); if (!days.has(d)) days.set(d, []); days.get(d).push(NAME[o.k]); }
  for (const [d, names] of days) out.push(`Old data: the ${list(names)} haven't been updated since ${d}. Check the news yourself before you act on this page.`);
  if (s.blind && keys.includes('clock')) out.push("Sleeper's schedule didn't load, so games that have kicked off since this morning's update aren't known here. Check kickoff times yourself.");
  return out;
}
