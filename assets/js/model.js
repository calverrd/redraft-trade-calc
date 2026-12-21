// Shared data for the Phase 2 tabs: the player list, rest-of-season projections and market values, loaded once per
// page and retried after a failure; and the value table for the synced league (or default settings), cached until the
// league or the data changes. Views read league data only from the saved LeagueState.
import { loadIndex } from './adapters/players.js?v=4a849f44';
import { load } from './state/leagueState.js?v=8a835a73';
import { buildValueTable } from './engines/trade.js?v=ae660fd7';
import { DEFAULT_SETTINGS } from './engines/vorp.js?v=d3f648d4';
import { PLAYERS_URL, ROS_URL, VALUES_URL, USAGE_URL, KDST_URL, WEEK_PROJ_URL, SLEEPER_WEEK_URL, DEPTH_URL } from './config.js?v=f614a494';

const cache = {};
function once(key, f) { return (cache[key] ||= f().catch(e => { delete cache[key]; throw e; })); }
const json = url => fetch(url).then(r => { if (!r.ok) throw new Error(`${url.split('/').pop()}: HTTP ${r.status}`); return r.json(); });

export const playersIndex = () => once('players', () => loadIndex(PLAYERS_URL));
// projections and values are optional: a tab still works (market only, or VORP only) when one is missing
const optional = (key, url) => once(key, () => json(url).catch(() => null));

let tableKey = '', tableVal = null;
/** Season usage (Buy & Sell, Waivers); null when it isn't there. */
export const getUsage = () => optional('usage', USAGE_URL);

/** {state|null, settings, table, ros, values, index}. */
export async function getModel() {
  const [index, ros, values, kdst, week, sleeper, depth] = await Promise.all([playersIndex(), optional('ros', ROS_URL), optional('values', VALUES_URL), optional('kdst', KDST_URL),
    optional('week', WEEK_PROJ_URL), optional('sleeperWeek', SLEEPER_WEEK_URL), optional('depth', DEPTH_URL)]);
  const state = load()?.state || null;
  const settings = state?.settings || DEFAULT_SETTINGS;
  const key = `${state?.leagueId || '-'}|${state?.syncedAt || '-'}|${ros?.updated || '-'}|${values?.updated || '-'}|${kdst?.updated || '-'}|${week?.built || '-'}|${sleeper?.built || '-'}|${depth?.updatedAt || '-'}`;
  if (key !== tableKey) {
    tableVal = buildValueTable({ ros, values, names: id => index.player(id), settings, state, kdst, news: { week, sleeper, depth } });
    tableKey = key;
  }
  return { state, settings, table: tableVal, ros, values, index, kdst, depth };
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

export const fmt = (x, d = 0) => (x == null || !Number.isFinite(x) ? '—' : x.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d }));
export const teamName = (state, id) => state?.teams.find(t => t.teamId === id)?.name || '';
