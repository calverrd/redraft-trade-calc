// Reading a league and saving it: one path for the League tab's Sync button and for any tab that finds the saved league too old to give advice from.
import { validate, unresolvedIds, save, load } from './state/leagueState.js?v=23d65e3d';
import { syncSleeper } from './adapters/sleeper.js?v=91bbf900';
import { syncEspn } from './adapters/espn.js?v=cf95d18d';
import { playedSince } from './engines/gameClock.js?v=a6614dfd';
import { ESPN_WORKER_URL } from './config.js?v=f57e15f9';

let schemaP = null;
// no-cache: asked for again each visit, so new code never checks a league against an old copy of the schema (Pages caches files for 10 minutes)
const schema = () => (schemaP ||= fetch('./assets/js/state/schema.json', { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(`schema.json: HTTP ${r.status}`); return r.json(); }).catch(e => { schemaP = null; throw e; }));

/** Runs the checks every synced state must pass before it is saved. */
export async function checkState(state) {
  const errors = validate(state, await schema());
  const missing = unresolvedIds(state);
  return { errors, missing, ok: errors.length === 0 && missing.length === 0 };
}

/** Read a league from its platform, check it, and save it if its shape is right: {state, warnings, check}. auto: a tab reading the saved league again
 *  by itself; if you've synced another league in the meantime, that one stays. */
export async function readLeague({ platform, leagueId, season, creds = null, index, auto = false }) {
  const { state, warnings } = platform === 'espn'
    ? await syncEspn(leagueId, season, { index, creds, workerUrl: ESPN_WORKER_URL })
    : await syncSleeper(leagueId, { index, prev: load()?.state || null });
  if (warnings.length) state.warnings = warnings;   // (Dec 23, audit) kept with the league: a rule that isn't mapped is still not mapped on the next visit
  const check = await checkState(state);
  if (check.errors.length === 0 && !(auto && load()?.state?.leagueId !== state.leagueId)) save(state);
  return { state, warnings, check };
}

// While games are on, a saved league older than this is read again: lineups lock and points move. Hand-set: long enough that going from tab to tab
// doesn't re-read it, short enough to have the last kickoff.
export const GAME_DAY_SYNC_MS = 10 * 60 * 1000;
/** Is the saved league ({state, stale} from load()) too old to advise from? Over 6 hours (STALE_AFTER_MS); a game has kicked off since; or it was saved
 *  before the site kept this week's lineups (Dec 22). */
export function isOld(saved, clock, now = Date.now()) {
  const { state, stale } = saved, w = state.currentWeek, age = now - Date.parse(state.syncedAt);
  return stale || (state.platform === 'sleeper' && w >= 1 && w <= 18 && !state.lineups) || (age > GAME_DAY_SYNC_MS && playedSince(clock, w, state.syncedAt));
}

const WAIT_MS = 8000;   // hand-set: a full read takes 1 to 3 seconds; past 8 the page goes ahead with the saved league and says so
const RETRY_MS = 60 * 1000;   // after a failed read, the saved league is used for a minute before asking again
let reading = null, failedAt = 0;
/** The league to show: the saved one, read again first when it's old. Sleeper only (an ESPN league may need its cookies, which aren't kept). Never throws:
 *  {state, warnings, old: null | 'espn' | 'failed'}; old = why an old one is being shown. */
export async function currentLeague(index, clock) {
  const saved = load();
  if (!saved) return { state: null, warnings: [], old: null };
  if (!isOld(saved, clock)) return { state: saved.state, warnings: [], old: null };
  if (saved.state.platform !== 'sleeper') return { state: saved.state, warnings: [], old: 'espn' };
  if (!reading && Date.now() - failedAt < RETRY_MS) return { state: saved.state, warnings: [], old: 'failed' };
  reading ||= readLeague({ platform: 'sleeper', leagueId: saved.state.leagueId, index, auto: true }).finally(() => { reading = null; });
  try {
    const r = await Promise.race([reading, new Promise(ok => setTimeout(ok, WAIT_MS, null))]);
    if (r && r.check.errors.length === 0) return { state: r.state, warnings: r.warnings, old: null };
  } catch { failedAt = Date.now(); }
  return { state: load()?.state || saved.state, warnings: [], old: 'failed' };
}
