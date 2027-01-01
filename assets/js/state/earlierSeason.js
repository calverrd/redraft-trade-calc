// A keeper league that has moved here from ESPN (Dec 31, 2026; the owner's auction league will): its last season there, read once and kept on this device.
// Sleeper starts such a league with nothing behind it, so nobody would have a price and somebody kept twice already would look keepable again.
import { fetchEspnLeague, espnKeeperHistory, PAST_VIEWS } from '../adapters/espn.js?v=c5f8658f';

const KEY = 'rtc_keeper_before';
const all = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const put = v => { try { localStorage.setItem(KEY, JSON.stringify(v)); return true; } catch { return false; } };
/** What was read for this league: {season, auction, name, players, before}, or null. */
export const earlierSeason = leagueId => (leagueId ? all()[leagueId] || null : null);
export const saveEarlierSeason = (leagueId, e) => put({ ...all(), [leagueId]: e });
export const forgetEarlierSeason = leagueId => { const x = all(); delete x[leagueId]; return put(x); };

/** One finished season of an ESPN league as keeper prices, by this site's player ids: what each drafted player cost, how often he'd been kept, whether he was dropped since. */
export async function readEspnSeason(leagueId, season, { index, fetchFn, workerUrl } = {}) {
  const read = (y, views) => fetchEspnLeague(leagueId, y, { fetchFn, workerUrl, views }), first = await read(season, [...PAST_VIEWS, 'mSettings']), picks = first?.draftDetail?.picks || [];
  if (!first?.draftDetail?.drafted || !picks.length) throw new Error(`ESPN has no ${season} draft for that league.`);
  const reads = [first]; if (picks.some(p => p.keeper)) { try { reads.push(await read(season - 1, PAST_VIEWS)); } catch { /* said by the pages: before false */ } }
  const idOf = eid => index.sleeperFromEspn(eid), auction = first.settings?.draftSettings?.type === 'AUCTION';
  const h = espnKeeperHistory(reads, { rostered: new Set((first.teams || []).flatMap(t => t.roster?.entries || []).map(e => idOf(String(e.playerId))).filter(Boolean)), idOf, auction });
  return { season, auction, name: first.settings?.name || '', players: h.players, before: h.before };   // the name: a mistyped number is another league, and nothing in the prices says so
}

/** The league with that season behind it. No draft here yet (or only an older one): that season's prices as they are. Drafted here since: a player kept in that draft and
 *  in the ESPN season before it has been kept twice. Anything else: the league as it is. */
export function withEarlierSeason(state, e) {
  if (!e?.players || state?.mode !== 'keeper' || e.auction !== (state.draftType === 'auction')) return state;
  const h = state.keeperHistory, has = h?.draftSeason ?? null;
  if (has == null || has < e.season) return e.season < state.season ? { ...state, keeperHistory: { draftSeason: e.season, players: e.players, before: e.before } } : state;
  if (has !== e.season + 1) return state;
  return { ...state, keeperHistory: { ...h, before: true, players: Object.fromEntries(Object.entries(h.players).map(([id, p]) => [id, p.kept === 1 && e.players[id]?.kept ? { ...p, kept: 2 } : p])) } };
}
