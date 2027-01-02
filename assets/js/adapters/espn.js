// ESPN -> LeagueState (CLAUDE.md section 2).
// Public leagues: fetched straight from lm-api-reads.fantasy.espn.com. Private leagues: the two cookies go to the
// Cloudflare Worker (worker/espn-proxy.js) for that one request. They are never put on the state, in localStorage
// or in a log (CLAUDE.md section 0). Field names are ESPN's v3 API as read by the open-source espn-api client
// (cwendt94/espn-api); ESPN publishes no docs for it.

import { SCHEMA_VERSION } from '../state/leagueState.js?v=08fe8704';
import { mapEspnScoring } from './scoringMap.js?v=a370b127';
import { espnDstToSleeper, ESPN_PRO_TEAMS } from './players.js?v=4a849f44';
import { playoffByes } from './sleeper.js?v=5d241e91';
import { playoffRounds } from '../engines/vorp.js?v=c2444648';
import { followFeed } from '../engines/draft.js?v=3b809aef';

const HOST = 'https://lm-api-reads.fantasy.espn.com';
export const VIEWS = ['mSettings', 'mTeam', 'mRoster', 'mMatchup', 'mDraftDetail'];
// One past week's lineups and points: the same request espn-api makes for a week's box scores (scoringPeriodId = the
// week; each matchup side then carries rosterForCurrentScoringPeriod with that week's starters and their points).
export const WEEK_VIEWS = ['mMatchupScore', 'mScoreboard'];
// past-week reads in flight at once: a judgement call (small enough to avoid a burst, 4 round trips late in the season)
export const WEEK_BATCH = 4;
export const espnUrl = (leagueId, season, views = VIEWS, scoringPeriodId = null) =>
  `${HOST}/apis/v3/games/ffl/seasons/${season}/segments/0/leagues/${leagueId}?` + views.map(v => `view=${v}`).join('&') +
  (scoringPeriodId ? `&scoringPeriodId=${scoringPeriodId}` : '');

// ESPN lineup slot ids -> LeagueState starter slots (espn-api's POSITION_MAP). 20 = bench, 21 = IR.
const SLOT_MAP = {
  0: { slot: 'QB', eligible: ['QB'] },
  2: { slot: 'RB', eligible: ['RB'] },
  3: { slot: 'RB_WR_FLEX', eligible: ['RB', 'WR'] },
  4: { slot: 'WR', eligible: ['WR'] },
  5: { slot: 'WR_TE_FLEX', eligible: ['WR', 'TE'] },
  6: { slot: 'TE', eligible: ['TE'] },
  7: { slot: 'SF', eligible: ['QB', 'RB', 'WR', 'TE'] },     // ESPN "OP" (offensive player)
  16: { slot: 'DST', eligible: ['DST'] },
  17: { slot: 'K', eligible: ['K'] },
  23: { slot: 'FLEX', eligible: ['RB', 'WR', 'TE'] }
};
// the order the League page lists the spots in; ESPN's ids would put D/ST and K above FLEX (Dec 23, audit)
const SLOT_ORDER = ['QB', 'RB', 'WR', 'TE', 'RB_WR_FLEX', 'WR_TE_FLEX', 'FLEX', 'SF', 'DST', 'K'];
const BENCH = 20, IR = 21;
const NOT_STARTING = new Set([BENCH, IR]);
// player.defaultPositionId -> position
const POS = { 1: 'QB', 2: 'RB', 3: 'WR', 4: 'TE', 5: 'K', 16: 'DST' };

const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);

// ESPN member ids are the same {GUID} as each member's SWID cookie, so they are hashed before they are stored
// (FNV-1a, 32-bit). The site only needs them to tell members apart, never to look one up.
export function hashMemberId(guid) {
  let h = 0x811c9dc5;
  for (const c of String(guid).toUpperCase()) { h ^= c.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return `espn-${h.toString(16).padStart(8, '0')}`;
}

// every read has an end (Jan 2 2027): one that never came back stopped the live draft for good. 25 s: judgement; a whole league is a big answer on a slow phone
const GIVE_UP_MS = 25000;

/** Fetch the raw league JSON. creds = { espn_s2, swid } for a private league, else omitted. */
export async function fetchEspnLeague(leagueId, season, { creds, workerUrl, fetchFn = globalThis.fetch, views = VIEWS, scoringPeriodId = null } = {}) {
  const id = String(leagueId).trim();
  if (!/^\d+$/.test(id)) throw new Error('An ESPN league ID is all digits.');
  const viaWorker = async body => {
    if (!workerUrl) throw new Error('This league needs the ESPN proxy, and none is set up yet.');
    let r;
    try { r = await fetchFn(workerUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout?.(GIVE_UP_MS) }); }
    catch { throw new Error("Couldn't reach the ESPN proxy. Check your connection and try again."); }
    if (!r.ok) throw new Error(`ESPN (via proxy): HTTP ${r.status}`);
    return r.json();
  };
  if (creds && (creds.espn_s2 || creds.swid)) {
    return viaWorker({ leagueId: id, season, views, scoringPeriodId, espn_s2: creds.espn_s2, swid: creds.swid });
  }
  let r;
  try { r = await fetchFn(espnUrl(id, season, views, scoringPeriodId), { cache: 'no-store', signal: AbortSignal.timeout?.(GIVE_UP_MS) }); }
  catch (e) { return viaWorker({ leagueId: id, season, views, scoringPeriodId }); }   // a browser block (CORS): same request through the proxy, no cookies
  if (r.status === 401 || r.status === 403) throw new Error('This ESPN league is private. Add its espn_s2 and SWID cookies to sync it.');
  if (!r.ok) throw new Error(`ESPN: HTTP ${r.status}`);
  return r.json();
}

// what the keeper prices need of an earlier season: its draft, and its last rosters for who was dropped and picked up again
export const PAST_VIEWS = ['mDraftDetail', 'mRoster'];
// a draft's list can hold the picks still to come, without a player or with -1 (Jan 1 2027: -1 was read as a defense, whose ids are below zero too)
const isMade = p => ![0, -1].includes(num(p.playerId));
const hasDrafted = r => !!(r?.draftDetail?.drafted || r?.draftDetail?.inProgress);
/** Keeper history (the Keepers tab and the Trade Calc) from ESPN's own records. reads: raw league reads, newest season first. The latest season that has drafted gives
 *  each drafted player's price (one nobody has now counts as dropped: whoever wants him has to pick him up) and whether he was a keeper; the season before it, whether he was one then too (kept twice, a league's limit); that season's rosters,
 *  whether somebody picked him up after the draft (acquisitionType ADD: he was dropped). A trade after such a pickup hides it (TRADE).
 *  Until Dec 31 only this season's draft was read: a player kept two years running counted as kept once, no drop was known, and a league renewed for next season had
 *  no prices at all until it drafted again. before: could the season before be read when it mattered? */
export function espnKeeperHistory(reads, { rostered, idOf, auction }) {
  const at = reads.findIndex(hasDrafted), d0 = at < 0 ? reads.find(r => r?.draftDetail?.picks?.length) : reads[at];
  if (!d0) return null;
  const d1 = reads[reads.indexOf(d0) + 1] || null, wasKept = new Set((d1?.draftDetail?.picks || []).filter(p => p.keeper).map(p => String(p.playerId)));
  const added = new Set((d0.teams || []).flatMap(t => t.roster?.entries || []).filter(e => e.acquisitionType === 'ADD').map(e => String(e.playerId)));
  const players = {}; let asked = false;
  for (const p of d0.draftDetail.picks || []) {
    const id = p.playerId == null ? null : idOf(String(p.playerId)), round = auction ? Math.max(1, num(p.roundId)) : num(p.roundId);   // an auction has no real rounds
    if (!id || round < 1) continue;
    if (p.keeper) asked = true;
    players[id] = { round, amount: Math.max(0, num(p.bidAmount)), kept: p.keeper ? (wasKept.has(String(p.playerId)) ? 2 : 1) : 0, reset: added.has(String(p.playerId)) || !rostered.has(id) };
  }
  return { draftSeason: num(d0.seasonId), players, before: !asked || !!d1 };
}

/** Pure: raw ESPN league JSON -> { state, warnings }. past: the season(s) before it, newest first, for a keeper league's prices. */
export function espnToState(raw, { index, now = new Date(), weeks = {}, past = [] }) {
  const warnings = [];
  const s = raw.settings || {};
  const season = num(raw.seasonId);
  const currentWeek = Math.max(0, Math.min(23, num(raw.scoringPeriodId)));
  const ds = s.draftSettings || {}, acq = s.acquisitionSettings || {}, sched = s.scheduleSettings || {}, rs = s.rosterSettings || {};
  const draftType = ds.type === 'AUCTION' ? 'auction' : 'snake';
  const auctionBudget = num(ds.auctionBudget) || 200;   // 200: ESPN's default auction budget, used when none is set

  // starter slots, bench, IR
  const slots = new Map(); let bench = 0, irSlots = 0, rounds = 0;
  for (const [sid, cnt] of Object.entries(rs.lineupSlotCounts || {})) {
    const n = num(cnt); if (!n) continue;
    const id = Number(sid);
    if (id === BENCH) { bench += n; rounds += n; continue; }
    if (id === IR) { irSlots += n; continue; }
    const m = SLOT_MAP[id];
    if (!m) { warnings.push(`unsupported starter slot id ${id} (ignored)`); continue; }
    rounds += n;
    if (!slots.has(m.slot)) slots.set(m.slot, { slot: m.slot, count: 0, eligible: m.eligible.slice() });
    slots.get(m.slot).count += n;
  }
  const { scoring, unmapped, byPosition } = mapEspnScoring(s.scoringSettings?.scoringItems || []);
  if (unmapped.length) warnings.push(`${unmapped.length} ESPN scoring rule(s) not mapped yet: stat ids ${unmapped.map(u => u.statId).join(', ')}`);
  if (byPosition.length) warnings.push(`${byPosition.length} ESPN scoring rule(s) pay a position differently and only the general value is used: stat ids ${byPosition.join(', ')}`);

  // players: every ESPN id -> a Sleeper id through players.json; team defenses by their team
  const espnInfo = new Map();
  const players = {};
  let dstMismatch = 0; const dropped = new Set(), unmatchedIds = [];
  const resolve = espnId => {
    const eid = String(espnId);
    const sid = index.sleeperFromEspn(eid);
    if (sid) {
      if (!players[sid]) players[sid] = index.player(sid);
      const info = espnInfo.get(eid);
      if (info && Number(eid) < 0 && info.proTeamId != null && ESPN_PRO_TEAMS[info.proTeamId] !== espnDstToSleeper(eid)) dstMismatch++;
      return sid;
    }
    // no Sleeper match: kept under an "espn:<id>" key so the state stays complete; counted in the warnings
    const key = `espn:${eid}`;
    if (!players[key]) {
      const info = espnInfo.get(eid) || {};
      const pos = Number(eid) < 0 ? 'DST' : POS[info.defaultPositionId];
      if (!pos) { dropped.add(eid); return null; }
      players[key] = { name: info.fullName || `ESPN player ${eid}`, pos, nflTeam: ESPN_PRO_TEAMS[info.proTeamId] || '', ids: { sleeper: null, espn: eid, fantasycalc: null, gsis: null } };
      unmatchedIds.push(eid);
    }
    return key;
  };
  for (const t of raw.teams || []) for (const e of t.roster?.entries || []) {
    const p = e.playerPoolEntry?.player || {};
    espnInfo.set(String(e.playerId), { fullName: p.fullName, defaultPositionId: p.defaultPositionId, proTeamId: p.proTeamId });
  }

  const divisions = (sched.divisions || []).map(d => ({ id: String(d.id), name: d.name || `Division ${d.id}` }));
  const faabBudget = acq.isUsingAcquisitionBudget ? num(acq.acquisitionBudget) : 0;
  const teams = (raw.teams || []).map(t => {
    const o = t.record?.overall || {};
    const entries = t.roster?.entries || [];
    const roster = [], ir = [];
    for (const e of entries) { const pid = resolve(e.playerId); if (!pid) continue; (e.lineupSlotId === IR ? ir : roster).push(pid); }
    return {
      teamId: String(t.id),
      name: t.name?.trim() || [t.location, t.nickname].map(x => x?.trim()).filter(Boolean).join(' ') || `Team ${t.id}`,
      ownerIds: (t.owners || []).map(hashMemberId),
      division: t.divisionId != null && divisions.length ? String(t.divisionId) : null,
      record: { wins: num(o.wins), losses: num(o.losses), ties: num(o.ties) },
      pf: num(o.pointsFor), pa: num(o.pointsAgainst),
      faabBudget,
      faabRemaining: faabBudget - num(t.transactionCounter?.acquisitionBudgetSpent),
      auctionBudget,
      roster, ir, keepers: []
    };
  });
  const teamIds = new Set(teams.map(t => t.teamId));

  // matchups: ESPN's schedule, one row per side; a side's starters come from its matchup roster when ESPN sends one.
  // ESPN counts "matchup periods": one week each, except playoff rounds a league plays over two weeks (matchupPeriods lists each one's weeks).
  // (Dec 22) a two-week round gives a row for each of its weeks, with that week's points; it was filed under the period's number.
  const weeksOf = p => { const w = (sched.matchupPeriods?.[p] || []).map(num).filter(x => x >= 1); return w.length ? w : [p]; };
  const regEnd = Math.max(...weeksOf(num(sched.matchupPeriodCount)));
  const lineup = ents => (ents || []).filter(e => !NOT_STARTING.has(e.lineupSlotId) && SLOT_MAP[e.lineupSlotId]);
  const lineups = currentWeek >= 1 && currentWeek <= 18 ? { week: currentWeek, teams: {} } : null;
  const matchups = [];
  for (const g of raw.schedule || []) for (const week of weeksOf(num(g.matchupPeriodId))) {
    const single = weeksOf(num(g.matchupPeriodId)).length === 1;
    // through the current week, plus the rest of the regular season's schedule (rows with no points yet); none before
    // Week 1 (as with Sleeper)
    if (currentWeek === 0 || !(week >= 1) || week > Math.max(currentWeek, regEnd)) continue;
    // a past week's own read (syncEspn) has the lineups the main read leaves out
    const wk = weeks[week]?.schedule?.find(x => x.id === g.id && num(x.matchupPeriodId) === num(g.matchupPeriodId));
    for (const side of [g.home, g.away]) {
      if (!side || !teamIds.has(String(side.teamId))) continue;
      const own = (single ? side.rosterForMatchupPeriod || side.rosterForCurrentScoringPeriod : week === currentWeek ? side.rosterForCurrentScoringPeriod : null)?.entries;
      const fromWeek = wk ? [wk.home, wk.away].find(x => x && String(x.teamId) === String(side.teamId)) : null;
      const ents = (own && own.length ? own : (fromWeek?.rosterForCurrentScoringPeriod || (single ? fromWeek?.rosterForMatchupPeriod : null))?.entries) || [];
      const starters = [], sp = [];
      for (const e of ents) {
        if (NOT_STARTING.has(e.lineupSlotId)) continue;
        const pl = e.playerPoolEntry?.player;
        if (pl && !espnInfo.has(String(e.playerId))) espnInfo.set(String(e.playerId), { fullName: pl.fullName, defaultPositionId: pl.defaultPositionId, proTeamId: pl.proTeamId });
        const pid = resolve(e.playerId); if (!pid) continue;
        starters.push(pid); sp.push(num(e.playerPoolEntry?.appliedStatTotal));
      }
      if (lineups && week === currentWeek && ents.length) lineups.teams[String(side.teamId)] = lineup(ents).map(e => ({ slot: SLOT_MAP[e.lineupSlotId].slot, playerId: resolve(e.playerId), points: num(e.playerPoolEntry?.appliedStatTotal) })).filter(x => x.playerId);
      const points = single ? num(side.totalPoints) : side.pointsByScoringPeriod ? num(side.pointsByScoringPeriod[week]) : week === Math.min(currentWeek, Math.max(...weeksOf(num(g.matchupPeriodId)))) ? num(side.totalPoints) : 0;
      matchups.push({ week, matchupId: num(g.id), teamId: String(side.teamId), points, starters, starterPoints: sp });
    }
  }
  // a team with no game this week (a bye, or out of the playoffs) still has a lineup: from its roster, without points
  if (lineups) for (const t of raw.teams || []) lineups.teams[String(t.id)] ||= lineup(t.roster?.entries).map(e => ({ slot: SLOT_MAP[e.lineupSlotId].slot, playerId: resolve(e.playerId), points: null })).filter(x => x.playerId);

  const dd = raw.draftDetail || {};
  const picks = (dd.picks || []).filter(p => p.playerId != null && isMade(p) && teamIds.has(String(p.teamId))).map(p => ({
    pickNo: num(p.overallPickNumber), round: num(p.roundId), teamId: String(p.teamId), playerId: resolve(p.playerId),
    isKeeper: !!p.keeper, amount: num(p.bidAmount)
  })).filter(p => p.playerId && p.pickNo >= 1);
  for (const p of picks.filter(p => p.isKeeper)) {
    teams.find(t => t.teamId === p.teamId).keepers.push({ playerId: p.playerId, forSeason: season, costType: draftType === 'auction' ? 'dollars' : 'round', cost: draftType === 'auction' ? p.amount : p.round, yearsKept: 0 });
  }
  const slotToTeam = {};
  (ds.pickOrder || []).forEach((tid, i) => { if (teamIds.has(String(tid))) slotToTeam[String(i + 1)] = String(tid); });

  const list = a => a.slice(0, 5).join(', ') + (a.length > 5 ? ', ...' : '');   // ESPN player ids are public, safe to show
  if (unmatchedIds.length) warnings.push(`${unmatchedIds.length} ESPN player(s) have no Sleeper match in players.json; kept under espn:<id> (${list(unmatchedIds)})`);
  // a left-out player is non-fantasy when ESPN gives his position (a rostered IDP); otherwise his position is unknown
  const leftOut = [...dropped].map(id => ({ id, reason: espnInfo.get(id)?.defaultPositionId != null ? 'non_fantasy' : 'unknown' }));
  const nf = leftOut.filter(x => x.reason === 'non_fantasy').map(x => x.id), unk = leftOut.filter(x => x.reason === 'unknown').map(x => x.id);
  if (nf.length) warnings.push(`${nf.length} ESPN player id(s) left out: a non-fantasy position (${list(nf)})`);
  if (unk.length) warnings.push(`${unk.length} ESPN player id(s) left out: not on a roster and not in players.json, so their position is unknown (${list(unk)})`);
  if (dstMismatch) warnings.push(`DST_MISMATCH: ${dstMismatch} team defense(s) whose ESPN id and team disagree (check ESPN_PRO_TEAMS)`);

  const playoffTeams = num(sched.playoffTeamCount), first = num(sched.matchupPeriodCount) + 1;
  // each round's weeks: from matchupPeriods, else playoffMatchupPeriodLength (1 or 2) weeks each
  const playoffWeeks = Array.from({ length: playoffRounds(playoffTeams) }, (_, i) => (sched.matchupPeriods?.[first + i] ? weeksOf(first + i).length : num(sched.playoffMatchupPeriodLength) || 1)).reduce((a, x) => a + x, 0);
  // the regular season is over: ESPN's own seeds
  const seeds = (raw.teams || []).filter(t => num(t.playoffSeed) >= 1 && num(t.playoffSeed) <= playoffTeams).sort((a, b) => a.playoffSeed - b.playoffSeed).map(t => String(t.id));
  const bracket = currentWeek > regEnd && playoffTeams && seeds.length === playoffTeams ? { teams: seeds, byes: seeds.slice(0, playoffByes(playoffTeams)), seeded: true } : null;
  const keepersPerTeam = num(ds.keeperCount);
  const state = {
    schemaVersion: SCHEMA_VERSION,
    syncedAt: now.toISOString(),
    platform: 'espn',
    leagueId: String(raw.id),
    season,
    currentWeek,
    mode: keepersPerTeam > 0 ? 'keeper' : 'redraft',
    draftType,
    settings: {
      numTeams: num(s.size) || teams.length,
      scoring,
      starterSlots: [...slots.values()].sort((a, b) => SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot)),
      benchSlots: bench,
      irSlots,
      // playoffs start the week after the regular season's last matchup period
      playoffs: { teams: playoffTeams, startWeek: regEnd + 1, byes: playoffByes(playoffTeams), weeks: playoffWeeks },
      divisions,
      trades: s.tradeSettings ? { off: false, until: num(s.tradeSettings.deadlineDate) || null } : null,   // until: a time in ms
      // not FAAB: ESPN's waiver order follows standings unless the league picks another rule (not sent in mSettings)
      waivers: { type: acq.isUsingAcquisitionBudget ? 'faab' : 'reverse_standings', budget: faabBudget },
      keeper: { keepersPerTeam, costType: draftType === 'auction' ? 'dollars' : 'round', costRule: '', maxYearsKept: null },
      auction: { budget: auctionBudget, minBid: 1 }   // 1: ESPN auctions' minimum bid
    },
    players,
    teams,
    matchups,
    tradedPicks: [],   // ESPN doesn't trade draft picks
    draft: {
      draftId: `${raw.id}-${season}`,
      type: draftType,
      status: dd.drafted ? 'complete' : dd.inProgress ? 'drafting' : 'pre_draft',
      rounds,
      slotToTeam,
      lastPickSeen: picks.reduce((m, p) => Math.max(m, p.pickNo), 0),
      picks
    },
    ...(lineups ? { lineups } : {}), ...(bracket ? { bracket } : {})
  };
  // Keepers tab and Trade Calc: what each rostered player cost, how often he's been kept, whether he was dropped since
  if (state.mode === 'keeper') {
    const rostered = new Set(state.teams.flatMap(t => [...t.roster, ...t.ir]));
    const kh = espnKeeperHistory([raw, ...past], { rostered, idOf: eid => index.sleeperFromEspn(eid) || `espn:${eid}`, auction: draftType === 'auction' });
    if (kh) state.keeperHistory = kh;
  }
  return { state, warnings, leftOut };
}

/** Fetch + convert. creds are used for this sync's requests and not kept. Past weeks (1 .. current - 1) are read one
 *  at a time for their lineups (the main read only has the current week's); a week that fails is listed in the
 *  warnings and the sync goes on without it. */
export async function syncEspn(leagueId, season, { index, creds, workerUrl, fetchFn, now } = {}) {
  const raw = await fetchEspnLeague(leagueId, season, { creds, workerUrl, fetchFn });
  const cw = Math.max(0, Math.min(23, num(raw.scoringPeriodId)));
  const list = Array.from({ length: Math.max(0, cw - 1) }, (_, i) => i + 1);
  // 4 at a time rather than all at once (Gemini, Dec 19: a burst of 17 reads could draw rate limits)
  const got = [];
  for (let i = 0; i < list.length; i += WEEK_BATCH) {
    got.push(...await Promise.all(list.slice(i, i + WEEK_BATCH).map(w => fetchEspnLeague(leagueId, season, { creds, workerUrl, fetchFn, views: WEEK_VIEWS, scoringPeriodId: w }).catch(() => null))));
  }
  const weeks = {}, missed = [];
  list.forEach((w, i) => { if (got[i]) weeks[w] = got[i]; else missed.push(w); });
  const out = espnToState(raw, { index, now, weeks, past: await pastDrafts(raw, leagueId, season, { creds, workerUrl, fetchFn }) });
  if (missed.length) out.warnings.push(`Week(s) ${missed.join(', ')} couldn't be read, so their lineups are missing (kicker and defense values use the other weeks)`);
  return out;
}

/** The earlier seasons a keeper league's prices need, newest first: one read when this season has drafted with keepers (who was one last year too?); before this season's
 *  draft, last season's (the prices), and the one before it if last season had keepers. A read that fails ends the list: the sync goes on with what it has. */
async function pastDrafts(raw, leagueId, season, how) {
  if (!(num(raw.settings?.draftSettings?.keeperCount) > 0)) return [];
  const out = [], keepers = r => (r?.draftDetail?.picks || []).some(p => p.keeper);
  const read = async back => { try { out.push(await fetchEspnLeague(leagueId, Number(season) - back, { ...how, views: PAST_VIEWS })); return true; } catch { return false; } };
  if (hasDrafted(raw)) { if (keepers(raw)) await read(1); return out; }
  if (await read(1) && keepers(out[0])) await read(2);
  return out;
}

// what a live draft needs of a league: no rosters or matchups, which are most of its size
const unnamed = new Map();   // by draft: how many picks there were, and which had no name, when the whole league was last read for one
export const DRAFT_VIEWS = ['mSettings', 'mTeam', 'mDraftDetail'];
/** Live-draft polling (ESPN): read the draft's part of the league (one request; the whole league only when a pick's player isn't in our list and only its rosters name him) and add every pick whose number isn't on the board yet
 *  (CLAUDE.md schema rules; pollSleeperDraft says why); the draft's status and order move on too. Public leagues only: a private league's
 *  cookies are never kept (§0), so it can't be polled; the caller says so. Returns the new picks. */
export async function pollEspnDraft(state, { index, fetchFn, workerUrl } = {}) {
  const read = async views => { const raw = await fetchEspnLeague(state.leagueId, state.season, { fetchFn, workerUrl, views }); return [raw, espnToState(raw, { index }).state]; };
  let [raw, fresh] = await read(DRAFT_VIEWS);
  const made = () => (raw.draftDetail?.picks || []).filter(isMade), known = new Set(fresh.draft.picks.map(p => p.pickNo));
  const blank = [fresh.draft.status, ...made().filter(p => !known.has(num(p.overallPickNumber))).map(p => `${p.overallPickNumber}:${p.playerId}:${p.teamId}:${p.bidAmount}`)].join();   // the picks it can't name, and once more when the draft ends
  if (made().length > fresh.draft.picks.length && blank !== unnamed.get(state.draft.draftId)) { [raw, fresh] = await read(VIEWS); unnamed.set(state.draft.draftId, blank); }   // once for each new pick it can't name
  for (const p of fresh.draft.picks) if (!state.players[p.playerId] && fresh.players[p.playerId]) state.players[p.playerId] = fresh.players[p.playerId];
  // a pick it can't name this time still holds the man we have, unless ESPN's own id says it's somebody else
  const held = new Map(state.draft.picks.map(p => [p.pickNo, p.playerId])), espnId = id => state.players[id]?.ids?.espn ?? (String(id).startsWith('espn:') ? String(id).slice(5) : null), still = made().filter(p => { const id = espnId(held.get(num(p.overallPickNumber))); return id == null || String(id) === String(p.playerId); });
  const added = Array.isArray(raw.draftDetail?.picks) ? followFeed(state.draft, fresh.draft.picks, new Set(still.map(p => num(p.overallPickNumber))), Math.max(0, ...made().map(p => num(p.overallPickNumber)))) : [];
  state.draft.status = fresh.draft.status;
  if (Object.keys(fresh.draft.slotToTeam).length) state.draft.slotToTeam = fresh.draft.slotToTeam;
  return added;
}
