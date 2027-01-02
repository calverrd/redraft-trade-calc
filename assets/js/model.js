// Shared data for the Phase 2 tabs: the player list, rest-of-season projections and market values; which games have kicked
// off; and the value table for the synced league (or default settings), cached until the league or the data changes.
// Views read league data only from the saved LeagueState, which is read again here when it's too old to advise from (sync.js).
import { loadIndex } from './adapters/players.js?v=4a849f44';
import { load } from './state/leagueState.js?v=08fe8704';
import { earlierSeason, withEarlierSeason } from './state/earlierSeason.js?v=f9a2d410';
import { currentLeague, isOld } from './sync.js?v=b8a87838';
import { gameClock, fileClock, weekInProgress } from './engines/gameClock.js?v=a6614dfd';
import { dataStatus, noteLines, timeText } from './engines/freshness.js?v=bf483296';
import { leagueKdst, needsOwnScoring, kdstKeys } from './engines/kdst.js?v=8740fb5e';
import { buildValueTable } from './engines/trade.js?v=0e4b964c';
import { DEFAULT_SETTINGS, injuryStatus, siteWeeks, sleeperLines } from './engines/vorp.js?v=c2444648';
import { PLAYERS_URL, ROS_URL, VALUES_URL, NEXT_URL, USAGE_URL, KDST_URL, WEEK_PROJ_URL, SLEEPER_WEEK_URL, DEPTH_URL, LINES_URL, EDGES_URL, statsUrl, kdstStatsUrl } from './config.js?v=80027ecf';

// Files are kept for the visit but read again once they're 10 minutes old (GitHub Pages' own cache time), so a page left open overnight moves on with
// the morning's build. A failed read isn't kept: the next tab asks again, and a good copy already here stays in use (Dec 22; a file that failed
// once used to count as missing until the page was reloaded).
const FILE_TTL = 10 * 60 * 1000;
const SCHED_TTL = 60 * 1000;   // Sleeper's schedule: which games have kicked off, so a minute (hand-set)
const SCHED_OLD = 15 * 60 * 1000;   // Sleeper stops answering: the last schedule still counts for this long, then the page says it can't tell (hand-set)
const cache = {};
function keep(key, read, ttl = FILE_TTL) {
  const c = (cache[key] ||= { at: 0, busy: null });
  if (c.busy) return c.busy;
  if ('val' in c && Date.now() - c.at < ttl) return Promise.resolve(c.val);
  c.busy = read('val' in c).then(v => { c.val = v; c.at = Date.now(); return v; }, e => { if ('val' in c) return c.val; throw e; }).finally(() => { c.busy = null; });
  return c.busy;
}
const json = (url, again) => fetch(url, again ? { cache: 'no-cache' } : {}).then(r => { if (!r.ok) throw new Error(`${url.split('/').pop()}: HTTP ${r.status}`); return r.json(); });

export const playersIndex = () => keep('players', async again => { const ix = await loadIndex(PLAYERS_URL, u => fetch(u, again ? { cache: 'no-cache' } : {})); if (!ix.size) throw new Error('players.json: no players in it'); return ix; });
// projections and values are optional: a tab still works (market only, or VORP only) when one is missing. `has`: the part a page can't do without; a
// file without it counts as missing
const optional = (key, url, has) => keep(key, async again => { const v = await json(url, again); if (!v || !v[has]) throw new Error(`${key}: nothing in it`); return v; }).catch(() => null);

let tableKey = '', tableVal = null;
/** Season usage (Buy & Sell, Waivers); null when it isn't there. */
export const getUsage = () => optional('usage', USAGE_URL, 'players');
// the kicker and defense rows: the small file, else the whole season's (Dec 24: 7 KB against 167)
const kdstRows = async season => (await optional(`kdst rows ${season}`, kdstStatsUrl(season), 'def')) || optional(`stats ${season}`, statsUrl(season), 'def');
/** The files a league's own K and D/ST scoring is worked out from (engines/kdst.js): [stats, lines], or nothing for a league that doesn't need them. */
const ownScoringFiles = (settings, season) => (settings && season && needsOwnScoring(settings) ? Promise.all([kdstRows(season), optional('lines', LINES_URL, 'g')]) : Promise.resolve([null, null]));
/** Which games have kicked off this season (engines/gameClock.js), from Sleeper's schedule; null when it can't be read. Sleeper's servers hand out a
 *  saved copy up to 10 minutes old (20 after a quiet spell), so a game would look unstarted that long after kickoff: ?t= gets the current one. */
export async function schedule(season) {
  if (!season) return null;
  const k = `schedule ${season}`, rows = await keep(k, async () => { const r = await json(`https://api.sleeper.app/schedule/nfl/regular/${season}?t=${Math.floor(Date.now() / SCHED_TTL)}`, true); if (!Array.isArray(r)) throw new Error('schedule'); return r; }, SCHED_TTL).catch(() => null);
  return Date.now() - cache[k].at < SCHED_OLD ? gameClock(rows) : null;
}

// (Dec 23, audit) Sleeper's projections for the week the site is on, as they are now. The Stats page always read them; every other tab had the copy the 3:17 am
// job made (and week-refresh.yml, from an hour or so before kickoffs), so on a Wednesday evening a back who had just become the starter was 16.4 on one
// and 7.4 on the other, and bids and lineups used the 7.4. The file stands in when Sleeper doesn't answer in time.
const LINES_WAIT = 4000;   // hand-set: an answer takes well under a second; past 4 the tab goes ahead with the file, and the next one has the live lines
let linesFailed = 0;
async function liveLines(season, week) {
  if (Date.now() - linesFailed < SCHED_TTL) return null;   // it failed a moment ago: not again for a minute
  const read = keep(`lines ${season} ${week}`, async () => {
    const t = sleeperLines(await json(`https://api.sleeper.com/projections/nfl/${season}/${week}?season_type=regular&position[]=QB&position[]=RB&position[]=WR&position[]=TE`), season, week);
    if (!t) throw new Error('projections');
    return { t, at: new Date().toISOString() };
  }).catch(() => { linesFailed = Date.now(); return null; });
  return Promise.race([read, new Promise(ok => setTimeout(ok, LINES_WAIT, null))]);
}

/**
 * {state|null, saved (the league as read, without last season's ESPN prices), settings, table, ros, values, index, clock, progress(week), notes(files), sync}.
 *   progress(week): this week's lineups as they stand, once a game has kicked off (engines/gameClock.js weekInProgress)
 *   statusOf(id): his injury status, {injury: this week's tag, lastWeekTag: one left over from his last game}, for dom.js injuryMark
 *   notes(files, extra): the lines a page shows about data that's old or missing, for the files it uses ('ros', 'sleeper', 'week', 'kdst', 'depth',
 *     'values', 'clock', 'league'; 'usage' with extra = {usage}, which only the tabs that use it read; 'lineups': a page that adds up lineups over
 *     the weeks left, and has to leave out a week in progress whose lineups haven't been read)
 * sync: false = show the saved league as it is (the League tab reads it again by itself).
 */
export async function getModel({ sync = true } = {}) {
  const was = load()?.state, season0 = was?.season, early = schedule(season0);   // read beside the files, so a tab waits once
  ownScoringFiles(was?.settings, season0);
  const [index, ros, prices, next, kdst, week, sleeperFile, depth, edges] = await Promise.all([playersIndex(), optional('ros', ROS_URL, 'players'), optional('values', VALUES_URL, 'formats'), optional('next', NEXT_URL, 'places'), optional('kdst', KDST_URL, 'teams'),
    optional('week', WEEK_PROJ_URL, 'p'), optional('sleeperWeek', SLEEPER_WEEK_URL, 'weeks'), optional('depth', DEPTH_URL, 'inj'), optional('edges', EDGES_URL, 'e')]);
  const values = prices && next ? { ...prices, next } : prices;   // next season's order (engines/nextSeason.js); without it the keeper pages use the blend
  const live = season0 ? await early : await schedule(ros?.season);
  const saved = sync ? null : load(), lg = sync ? await currentLeague(index, live) : { state: saved?.state || null, old: saved && isOld(saved, live) ? 'saved' : null };
  const state = withEarlierSeason(lg.state, earlierSeason(lg.state?.leagueId));   // a keeper league that was on ESPN last season: its prices from there
  const clock = live || (ros && (!state || ros.season === state.season) ? fileClock(ros) : null);
  const settings = state?.settings || DEFAULT_SETTINGS;
  const on1 = siteWeeks({ ros, settings, state, clock }), now = on1.inSeason && on1.weeks.length ? await liveLines(ros.season, on1.weeks[0]) : null;
  const sleeper = now ? { ...(Number(sleeperFile?.season) === Number(ros.season) ? sleeperFile : {}), season: ros.season, built: now.at, live: on1.weeks[0],
    weeks: { ...(Number(sleeperFile?.season) === Number(ros.season) ? sleeperFile.weeks : {}), [on1.weeks[0]]: now.t } } : sleeperFile;
  const [stats, lines] = kdst && state ? await ownScoringFiles(settings, kdst.season) : [null, null], kd = state ? leagueKdst(kdst, settings, stats, lines) : kdst;
  const own = kdstKeys(settings), kdStandard = !!(state && kd) && ['K', 'DST'].some(p => own[p] && !kd.inLeague[p]);   // its own scoring couldn't be worked out
  const over = clock ? Array.from({ length: 18 }, (_, i) => i + 1).filter(w => clock.weekOver(w)).length : '-';
  // (Dec 23) week.wx: the forecast in the weekly file is brought up to date by itself before kickoffs (scripts/proj/refresh_wx.py), its other numbers aren't
  const key = `${state?.leagueId || '-'}|${state?.syncedAt || '-'}|${ros?.updated || '-'}|${values?.updated || '-'}|${next?.updated || '-'}|${kdst?.updated || '-'}|${week?.built || '-'}|${week?.wx?.built || '-'}|${sleeper?.built || '-'}|${depth?.updatedAt || '-'}|${edges?.built || '-'}|${stats?.built || '-'}|${lines?.built || '-'}|${over}`;
  if (key !== tableKey) {
    tableVal = buildValueTable({ ros, values, names: id => index.player(id), settings, state, kdst: kd, news: { week, sleeper, depth, edges }, clock });
    tableKey = key;
  }
  const table = tableVal, teamOf = id => table.byId.get(id)?.nowTeam || state?.players[id]?.nflTeam || '', progress = w => weekInProgress({ state, clock, week: w, teamOf, fresh: !lg.old });
  const on = state ? progress(table.proj.nextWeek) : null;
  return {
    state, saved: lg.state, settings, table, ros, values, index, kdst, depth, sleeper, clock,
    progress, started: (w, id) => !!clock?.started(w, teamOf(id)), dayOf: (w, id) => clock?.date(w, teamOf(id)) || '',   // dayOf: his game's date
    statusOf: id => { const p = table.proj.players[id]; return p ? { injury: p.injury, lastWeekTag: p.lastWeekTag } : injuryStatus({ depth }, id, ros, teamOf(id), table.proj.behind); },
    notes: (files, extra = {}) => [...(files.includes('league') ? leagueNotes(state, lg.old) : []), ...(files.includes('lineups') && on && !on.known ? [`Week ${on.week}'s lineups haven't been read, so that week isn't counted here.`] : []), ...(files.includes('kdst') && kdStandard ? ["The team stats didn't load, so kickers and defenses here are in standard scoring, not your league's. Try again in a minute."] : []), ...noteLines(dataStatus({ files: { ros, sleeper, week, kdst, depth, values, ...extra }, proj: table.proj, state, clock }), files)]
  };
}

/** The league alone, read again when it's old (the Weekly Report's owner tags). */
export async function currentState() { return (await currentLeague(await playersIndex(), await schedule(load()?.state?.season))).state; }

/** What to say about the league itself: read a while ago and not since, or weeks missing from it. */
function leagueNotes(state, old) {
  const out = [];
  if (old === 'saved') out.push(`Rosters and lineups are from ${timeText(state.syncedAt)}.`);
  if (old === 'failed') out.push(`Sleeper didn't answer just now, so rosters and lineups are from ${timeText(state.syncedAt)}.`);
  if (old === 'espn') out.push(`Rosters and lineups are from ${timeText(state.syncedAt)}. Sync again on My League for today's.`);
  if (state?.missingWeeks?.length) out.push(`Sleeper didn't send week(s) ${state.missingWeeks.join(', ')} at the last sync, so records and odds leave them out. Sync again on My League.`);
  return out;
}

/** "Your team", remembered per league on this device (not league data, not a credential). */
const MY = 'rtc_my_team';
export function myTeam(state) {
  if (!state) return null;
  try { const m = JSON.parse(localStorage.getItem(MY) || '{}'); return state.teams.some(t => t.teamId === m[state.leagueId]) ? m[state.leagueId] : state.teams[0].teamId; }
  catch { return state.teams[0].teamId; }
}
export function setMyTeam(state, teamId) {
  try { const m = JSON.parse(localStorage.getItem(MY) || '{}'); m[state.leagueId] = teamId; localStorage.setItem(MY, JSON.stringify(m)); } catch { /* storage off: not remembered */ }
}

// (Dec 24, tab audit) -0.3 with no decimals came out as "-0": a number that rounds to nothing has no sign
export const fmt = (x, d = 0) => (x == null || !Number.isFinite(x) ? '—' : (Math.abs(x) < 0.5 * 10 ** -d ? 0 : x).toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d }));
export const teamName = (state, id) => state?.teams.find(t => t.teamId === id)?.name || '';
