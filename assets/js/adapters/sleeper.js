// Sleeper -> LeagueState (CLAUDE.md section 2). Client-side, no sign-in: Sleeper's league endpoints are public.
// Field meanings below are from Sleeper's API docs (docs.sleeper.com) unless a comment says otherwise.

import { SCHEMA_VERSION } from '../state/leagueState.js?v=08fe8704';
import { playoffRounds } from '../engines/vorp.js?v=c2444648';
import { followFeed } from '../engines/draft.js?v=21ce9f1d';

const API = 'https://api.sleeper.app/v1';

// Sleeper roster_positions -> LeagueState starter slots. IDP slots (DL, LB, DB, IDP_FLEX) aren't supported by this
// site; a league that starts them still syncs, and the slots are listed in warnings.
const SLOT_MAP = {
  QB: { slot: 'QB', eligible: ['QB'] },
  RB: { slot: 'RB', eligible: ['RB'] },
  WR: { slot: 'WR', eligible: ['WR'] },
  TE: { slot: 'TE', eligible: ['TE'] },
  K: { slot: 'K', eligible: ['K'] },
  DEF: { slot: 'DST', eligible: ['DST'] },
  FLEX: { slot: 'FLEX', eligible: ['RB', 'WR', 'TE'] },
  WRRB_FLEX: { slot: 'RB_WR_FLEX', eligible: ['RB', 'WR'] },
  REC_FLEX: { slot: 'WR_TE_FLEX', eligible: ['WR', 'TE'] },
  SUPER_FLEX: { slot: 'SF', eligible: ['QB', 'RB', 'WR', 'TE'] }
};
const POS = { QB: 'QB', RB: 'RB', WR: 'WR', TE: 'TE', K: 'K', DEF: 'DST' };
// league.settings.waiver_type: 0 rolling, 1 reverse standings, 2 FAAB. Sleeper's API docs don't list these codes;
// this is the mapping open-source Sleeper clients use. The live gate prints the raw code next to the mapped type so
// it can be checked against the league's settings screen.
const WAIVER = { 0: 'rolling', 1: 'reverse_standings', 2: 'faab' };

const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
const pts = (whole, dec) => num(whole) + num(dec) / 100;   // Sleeper splits points into fpts + fpts_decimal (hundredths)

// Playoff byes aren't in Sleeper's settings. Derived: a bracket fills to the next power of two, and the top seeds get
// the empty spots (6 teams -> 8-team bracket -> 2 byes; 4 or 8 -> 0). Hand-derived, not read from Sleeper; once the
// playoffs start, the league's own /winners_bracket gives the real field (playoffField below).
export function playoffByes(teams) {
  if (!(teams > 1)) return 0;
  const size = 2 ** Math.ceil(Math.log2(teams));
  return size - teams < teams ? size - teams : 0;
}

// The league's week once its season is over: past every week, so all of them count as played (Dec 22; it was 18, which left Week 18 out).
export const SEASON_OVER = 19;
/** The week of the league's season Sleeper is on. /state/nfl counts the NFL's preseason and playoff weeks from 1 again (season_type 'pre' / 'post'), and is
 *  at 0 in the off-season ('off'): before the league's season that's week 0 here, after it SEASON_OVER (also for an old league nobody closed). */
export function leagueWeek(league, nfl) {
  const same = String(nfl?.season) === String(league.season), type = nfl?.season_type || 'regular';
  if (same && type === 'regular') return Math.max(0, num(nfl.week));
  return league.status === 'complete' || (same && type === 'post') || Number(league.season) < Number(nfl?.season) ? SEASON_OVER : 0;
}

/** Weeks the playoffs take: settings.playoff_round_type 0 = one week a round, 1 = a two-week final, 2 = two weeks each round. */
export function playoffWeeks(st) {
  const rounds = playoffRounds(num(st.playoff_teams)), type = num(st.playoff_round_type);
  return type === 2 ? 2 * rounds : type === 1 && rounds ? rounds + 1 : rounds;
}

/**
 * The real playoff field, from Sleeper's winners bracket: {teams: [ids, best seed first], byes: [ids], seeded}. The bracket's first round says who
 * plays whom, not the seed numbers (and a re-seeded league's second round is blank until it's set). Seeds come from the table: by record (wins, then
 * points), or with the division winners first when the league has divisions, whichever gives the first round the bracket has. Neither fits
 * (seeds set by hand): seeded is false, and the page says "in" without a number. size: the league's playoff teams. Null when the bracket
 * isn't up yet or doesn't say who has a bye.
 */
export function playoffField(bracket, teams, size) {
  const r1 = (bracket || []).filter(g => g.r === 1 && g.t1 != null && g.t2 != null), pair = (a, b) => [String(a), String(b)].sort().join('|');
  if (!r1.length) return null;
  const inR1 = r1.flatMap(g => [String(g.t1), String(g.t2)]);
  const wait = [...new Set(bracket.filter(g => g.r === 2).flatMap(g => [[g.t1, g.t1_from], [g.t2, g.t2_from]]).filter(([t, from]) => t != null && !from).map(([t]) => String(t)))].filter(t => !inR1.includes(t));
  const n = Math.max(size || 0, inR1.length + wait.length), k = n - inR1.length, games = new Set(r1.map(g => pair(g.t1, g.t2)));
  const wins = t => t.record.wins + t.record.ties / 2, table = [...teams].sort((a, b) => wins(b) - wins(a) || b.pf - a.pf);
  const winners = table.filter((t, i) => t.division && table.findIndex(x => x.division === t.division) === i);
  for (const order of [table, [...winners, ...table.filter(t => !winners.includes(t))]]) {
    const ids = order.map(t => t.teamId).slice(0, n), want = [];
    for (let i = k, j = n - 1; i < j; i++, j--) want.push(pair(ids[i], ids[j]));   // after the byes: the best seed left against the worst
    if (wait.every(t => ids.slice(0, k).includes(t)) && want.length === games.size && want.every(p => games.has(p))) return { teams: ids, byes: ids.slice(0, k), seeded: true };
  }
  return wait.length === k ? { teams: table.map(t => t.teamId).filter(t => wait.includes(t) || inR1.includes(t)), byes: wait, seeded: false } : null;
}

// Sleeper's servers answer with a saved copy: rosters up to 5 minutes old, a week's scores 1, and twice that or more after a quiet spell (their
// cache-control, read Dec 22, 2026). fresh: for what a lineup is locked by, an address that changes every minute gets today's answer.
// every read has an end (Jan 2 2027): one that never came back stopped the live draft for good. 15 s: judgement, a phone on a slow line; a usual read takes well under one
const GIVE_UP_MS = 15000;
// fresh: true = not older than a minute; 'live' = not from any cache (a draft going on)
async function defaultFetchJson(path, fresh = false) {
  let r;
  try { r = await fetch(API + path + (fresh ? `?t=${Math.floor(Date.now() / (fresh === 'live' ? 1000 : 60000))}` : ''), { ...(fresh === 'live' ? { cache: 'no-store' } : {}), signal: AbortSignal.timeout?.(GIVE_UP_MS) }); }
  catch { throw new Error("Couldn't reach Sleeper. Check your connection and try again."); }   // the browser's own message is just "Failed to fetch"

  if (!r.ok) throw new Error(`Sleeper ${path}: HTTP ${r.status}`);
  return r.json();
}

/**
 * @param {string} leagueId
 * @param {{ fetchJson?: (path:string, fresh?:boolean)=>Promise<any>, index: ReturnType<import('./players.js?v=4a849f44').makeIndex>, now?: Date, prev?: object|null }} opts
 *   prev: the saved LeagueState, if any: a week Sleeper doesn't send this time keeps the rows it had
 * @returns {Promise<{ state: object, warnings: string[] }>}
 */
export async function syncSleeper(leagueId, { fetchJson = defaultFetchJson, index, now = new Date(), prev = null } = {}) {
  const warnings = [];
  const id = String(leagueId).trim();
  if (!/^\d+$/.test(id)) throw new Error('A Sleeper league ID is all digits.');
  // (Dec 24, tab audit) Sleeper answers a wrong ID with a 404, so the sentence below was never read: "Sleeper /league/123: HTTP 404"
  const league = await fetchJson(`/league/${id}`).catch(e => { if (/HTTP 404$/.test(e?.message)) return null; throw e; });
  if (!league || !league.league_id) throw new Error('Sleeper found no league with that ID.');
  const st = league.settings || {};
  if (st.type === 2) throw new Error('This is a dynasty league. This site is for redraft and keeper leagues; use the dynasty site instead.');
  // (Dec 23, audit) type 3: a guillotine league, about 3 in 100. No site feature knows about the cuts, so say what the numbers here are
  if (st.type === 3) warnings.push('This is a guillotine league: the lowest team is cut each week and its players go to waivers. It\'s read here as a plain redraft league, so records, power rankings and trades don\'t know about the cuts.');
  const [users, rosters, tradedRaw, nfl, drafts] = await Promise.all([
    fetchJson(`/league/${id}/users`), fetchJson(`/league/${id}/rosters`, true), fetchJson(`/league/${id}/traded_picks`),
    fetchJson('/state/nfl'), fetchJson(`/league/${id}/drafts`).catch(() => [])
  ]);
  const season = parseInt(league.season, 10);
  const currentWeek = leagueWeek(league, nfl);

  // starter slots, counted by kind and kept in roster order
  const slots = new Map(); let bench = 0;
  for (const rp of league.roster_positions || []) {
    if (rp === 'BN') { bench++; continue; }
    if (rp === 'IR' || rp === 'TAXI') continue;
    const m = SLOT_MAP[rp];
    if (!m) { warnings.push(`unsupported starter slot ${rp} (ignored)`); continue; }
    if (!slots.has(m.slot)) slots.set(m.slot, { slot: m.slot, count: 0, eligible: m.eligible.slice() });
    slots.get(m.slot).count++;
  }

  const userById = new Map((users || []).map(u => [u.user_id, u]));
  const draftMeta = (drafts || []).find(d => d.draft_id === league.draft_id) || (drafts || [])[0] || null;
  const draftId = draftMeta?.draft_id || league.draft_id || '';
  let draft = null, picks = [];
  if (draftId) {
    [draft, picks] = await Promise.all([fetchJson(`/draft/${draftId}`), fetchJson(`/draft/${draftId}/picks`).catch(() => [])]);
  }
  const ds = draft?.settings || {};
  const draftType = draft?.type === 'auction' ? 'auction' : 'snake';     // a 'linear' draft is a 'snake' one here (picks, not dollars); draft.order says which way its rounds run
  const auctionBudget = num(ds.budget) || 200;   // 200: Sleeper's default auction budget, used when the draft has none
  const faabBudget = num(st.waiver_budget);
  // settings.type: 0 redraft, 1 keeper, 2 dynasty. (Dec 23, audit) max_keepers says nothing: Sleeper sends 1 or more for redraft leagues too (all
  // 4,951 real ones checked; of the 352 whose drafts were read, none had a keeper), and reading it made every one of them a keeper league here.
  const mode = st.type === 1 ? 'keeper' : 'redraft';

  // divisions: settings.divisions is the count; names live in league.metadata.division_<n>
  const divisions = [];
  for (let d = 1; d <= num(st.divisions); d++) divisions.push({ id: String(d), name: league.metadata?.[`division_${d}`] || `Division ${d}` });

  const teams = (rosters || []).map(r => {
    const s = r.settings || {};
    const owner = userById.get(r.owner_id);
    const reserve = new Set((r.reserve || []).map(String));
    const all = (r.players || []).map(String);
    return {
      teamId: String(r.roster_id),
      name: owner?.metadata?.team_name?.trim() || owner?.display_name?.trim() || `Team ${r.roster_id}`,   // (Dec 24, tab audit) a name typed with a space at the end read "on Mr. Smith , not ..."
      ownerIds: [r.owner_id, ...(r.co_owners || [])].filter(Boolean).map(String),
      division: s.division ? String(s.division) : null,
      record: { wins: num(s.wins), losses: num(s.losses), ties: num(s.ties) },
      pf: pts(s.fpts, s.fpts_decimal),
      pa: pts(s.fpts_against, s.fpts_against_decimal),
      faabBudget,
      faabRemaining: faabBudget - num(s.waiver_budget_used),
      auctionBudget,
      roster: all.filter(p => !reserve.has(p)),
      ir: all.filter(p => reserve.has(p)),
      keepers: []
    };
  });
  const teamIds = new Set(teams.map(t => t.teamId));

  // matchups: weeks 1..current week (a finished season: through the last playoff week), plus the rest of the regular
  // season's schedule (rows with no points yet), which playoff odds and strength of schedule need. Sleeper lists the
  // regular season's pairings ahead of time; playoff pairings only appear once the bracket is set.
  // (Dec 23, audit) playoff_week_start 0 = no playoffs: the regular season runs through Week 18
  const noPlayoffs = st.playoff_week_start != null && num(st.playoff_week_start) === 0;
  const regEnd = noPlayoffs ? 18 : num(st.playoff_week_start) > 1 ? num(st.playoff_week_start) - 1 : 0;
  const lastWeek = Math.min(Math.max(currentWeek || 0, currentWeek > 0 ? regEnd : 0), 18);
  // a week that fails is asked for once more; then the last sync's rows stand in, and if there are none the week is listed as missing, so records and
  // odds are never quietly worked out without it (Dec 22)
  const readWeek = w => fetchJson(`/league/${id}/matchups/${w}`, w === currentWeek), weekRows = await Promise.all(Array.from({ length: lastWeek }, (_, i) => readWeek(i + 1).catch(() => readWeek(i + 1)).catch(() => null)));
  const old = prev && prev.leagueId === id && prev.season === season ? prev : null, kept = [], missingWeeks = [];
  const matchups = [];
  weekRows.forEach((rows, i) => {
    if (rows == null) { const was = (old?.matchups || []).filter(m => m.week === i + 1); if (was.length) { matchups.push(...was); kept.push(i + 1); } else missingWeeks.push(i + 1); return; }
    for (const m of rows) {
      if (m.matchup_id == null || !teamIds.has(String(m.roster_id))) continue;   // null matchup_id = no game that week
      const starters = [], sp = [];
      (m.starters || []).forEach((p, j) => { if (p && p !== '0') { starters.push(String(p)); sp.push(num((m.starters_points || [])[j])); } });   // '0' = empty slot
      matchups.push({ week: i + 1, matchupId: num(m.matchup_id), teamId: String(m.roster_id), points: num(m.custom_points != null ? m.custom_points : m.points), starters, starterPoints: sp });   // a commissioner's score override wins
    }
  });

  if (kept.length) warnings.push(`Sleeper didn't send week(s) ${kept.join(', ')} just now, so those are from the last sync.`);
  if (missingWeeks.length) warnings.push(`Sleeper didn't send week(s) ${missingWeeks.join(', ')}, so records against every team, luck and playoff odds leave them out. Sync again in a minute.`);

  // this week's lineups, spot by spot, for every team (a team with a bye or out of the playoffs has one too): once a player's game kicks off he keeps
  // his spot. Points come with the week's rows; without them, the lineup on the roster and no points
  const spots = (league.roster_positions || []).filter(rp => rp !== 'BN' && rp !== 'IR' && rp !== 'TAXI');
  const lineOf = (starters, points) => spots.map((rp, i) => SLOT_MAP[rp] && { slot: SLOT_MAP[rp].slot, playerId: starters[i] && starters[i] !== '0' ? String(starters[i]) : null, points: points ? num(points[i]) : null }).filter(Boolean);
  const lineups = currentWeek >= 1 && currentWeek <= 18 ? { week: currentWeek, teams: {} } : null, rowsNow = lineups && weekRows[currentWeek - 1];
  if (lineups) for (const r of rosters || []) {
    const m = (rowsNow || []).find(x => x.roster_id === r.roster_id);
    if (m?.starters) lineups.teams[String(r.roster_id)] = lineOf(m.starters, m.starters_points); else if (r.starters) lineups.teams[String(r.roster_id)] = lineOf(r.starters, null);
  }
  // the playoffs are on (or over): the real field
  const bracket = regEnd && currentWeek > regEnd ? playoffField(await fetchJson(`/league/${id}/winners_bracket`).catch(() => null), teams, num(st.playoff_teams)) : null;

  const tradedPicks = tradesOf(tradedRaw, teamIds);

  // draft picks; picked_by is a user id, roster_id the drafting team
  const pickMeta = new Map();
  const draftPicks = (picks || []).filter(p => p.player_id).map(p => {
    pickMeta.set(String(p.player_id), p.metadata || {});
    return { pickNo: num(p.pick_no), round: num(p.round), teamId: String(p.roster_id), playerId: String(p.player_id), isKeeper: !!p.is_keeper, amount: num(p.metadata?.amount) };
  }).filter(p => teamIds.has(p.teamId) && p.pickNo >= 1);
  const slotToTeam = slotsOf(draft), status = draftStatus(draft);

  // keepers: the draft's keeper picks carry the cost (its round, or its auction price)
  for (const p of draftPicks.filter(p => p.isKeeper)) {
    const t = teams.find(x => x.teamId === p.teamId);
    t.keepers.push({ playerId: p.playerId, forSeason: parseInt(draft?.season || league.season, 10), costType: draftType === 'auction' ? 'dollars' : 'round', cost: draftType === 'auction' ? p.amount : p.round, yearsKept: 0 });
  }
  if (mode === 'keeper' && draftPicks.filter(p => p.isKeeper).length === 0 && (rosters || []).some(r => (r.keepers || []).length))
    warnings.push('keepers are chosen on rosters but not yet placed in the draft, so their costs are unknown (not listed)');

  // players: every id the state uses, from the crosswalk; a draft pick's own metadata fills a gap
  const players = {};
  const ids = new Set();
  teams.forEach(t => { t.roster.forEach(x => ids.add(x)); t.ir.forEach(x => ids.add(x)); });
  matchups.forEach(m => m.starters.forEach(x => ids.add(x)));
  for (const line of Object.values(lineups?.teams || {})) for (const x of line) if (x.playerId) ids.add(x.playerId);
  draftPicks.forEach(p => ids.add(p.playerId));
  let fromPick = 0;
  for (const pid of ids) {
    const p = index.player(pid);
    if (p) { players[pid] = p; continue; }
    const fill = playerFromPick(pid, pickMeta.get(pid));
    if (fill) { players[pid] = fill; fromPick++; }
  }
  if (fromPick) warnings.push(`${fromPick} player(s) not in players.json, filled from Sleeper's draft data`);
  // non-fantasy positions (an IDP or punter on a roster) have no entry; drop them rather than fail the whole sync
  const dropped = [...ids].filter(pid => !players[pid]);
  if (dropped.length) {
    const keep = x => !!players[x];
    teams.forEach(t => { t.roster = t.roster.filter(keep); t.ir = t.ir.filter(keep); t.keepers = t.keepers.filter(k => keep(k.playerId)); });
    matchups.forEach(m => { const k = m.starters.map(keep); m.starters = m.starters.filter((_, j) => k[j]); m.starterPoints = m.starterPoints.filter((_, j) => k[j]); });
    for (const line of Object.values(lineups?.teams || {})) for (const x of line) if (x.playerId && !keep(x.playerId)) x.playerId = null;
    warnings.push(`${dropped.length} player id(s) left out: not a QB/RB/WR/TE/K/DST in players.json (${dropped.slice(0, 5).join(', ')}${dropped.length > 5 ? ', ...' : ''})`);
  }
  // each left-out id, with what's known about why: a draft pick naming a non-fantasy position, or unknown
  // (Sleeper rosters carry no positions, so the live gate looks the unknown ones up in Sleeper's player list)
  const leftOut = dropped.map(id => ({ id, reason: pickMeta.get(id)?.position && !POS[pickMeta.get(id).position] ? 'non_fantasy' : 'unknown' }));
  const keepPicks = draftPicks.filter(p => players[p.playerId]);

  const playoffTeams = noPlayoffs ? 0 : num(st.playoff_teams);
  const state = {
    schemaVersion: SCHEMA_VERSION,
    syncedAt: now.toISOString(),
    platform: 'sleeper',
    leagueId: id,
    season,
    currentWeek,
    mode,
    draftType,
    settings: {
      numTeams: num(league.total_rosters) || teams.length,
      scoring: Object.fromEntries(Object.entries(league.scoring_settings || {}).filter(([, v]) => Number.isFinite(Number(v))).map(([k, v]) => [k, Number(v)])),
      starterSlots: [...slots.values()],
      benchSlots: bench,
      irSlots: num(st.reserve_slots),
      playoffs: { teams: playoffTeams, startWeek: num(st.playoff_week_start), byes: playoffByes(playoffTeams), weeks: noPlayoffs ? 0 : playoffWeeks(st) },
      median: num(st.league_average_match) === 1,   // every team also plays the week's median: two results a week
      divisions,
      // the last week trades go through, its Monday included; 0, 99 or missing: no deadline, or the league didn't say
      trades: st.trade_deadline == null && st.disable_trades == null ? null : { off: num(st.disable_trades) === 1, lastWeek: num(st.trade_deadline) >= 1 && num(st.trade_deadline) <= 18 ? num(st.trade_deadline) : null },
      waivers: { type: WAIVER[st.waiver_type] || 'rolling', budget: faabBudget },
      keeper: { keepersPerTeam: num(st.max_keepers), costType: draftType === 'auction' ? 'dollars' : 'round', costRule: '', maxYearsKept: null },
      auction: { budget: auctionBudget, minBid: 1 }   // 1: Sleeper auctions' minimum bid (not a league setting)
    },
    players,
    teams,
    matchups,
    tradedPicks,
    draft: {
      draftId: String(draftId || ''),
      type: draftType,
      order: draft?.type === 'linear' ? 'linear' : 'snake',
      reversalRound: num(ds.reversal_round),   // Sleeper's "third round reversal": 0 or missing = none
      status,
      rounds: num(ds.rounds),
      slotToTeam,
      lastPickSeen: keepPicks.reduce((m, p) => Math.max(m, p.pickNo), 0),
      picks: keepPicks
    },
    ...(lineups ? { lineups } : {}), ...(bracket ? { bracket } : {}), ...(missingWeeks.length ? { missingWeeks } : {})
  };
  if (mode === 'keeper') {
    try {
      const rostered = new Set(teams.flatMap(t => [...t.roster, ...t.ir]));
      state.keeperHistory = await sleeperKeeperHistory({ league, draft, picks, fetchJson, rostered, currentWeek });
    } catch { warnings.push("keeper history couldn't be read (the Keepers tab uses this season's draft only)"); }
  }
  return { state, warnings, leftOut };
}

/**
 * Keeper history for the Keepers tab (ported from the old keeper page's baseClock inputs): for each player
 * in the latest completed draft (one nobody has now counts as dropped), his round, price, times kept (1 if kept in that draft, 2 if kept in the one before
 * too) and whether he was dropped and picked up again after it (a waiver / free-agent add after the draft resets his
 * cost; a later trade keeps the reset). Drafts: this league's, then up to two earlier seasons through
 * previous_league_id. Any request that fails leaves that part out and says so: draftSeason null = no draft's prices, before false = that draft had keepers
 * and the one before it isn't here (unreadable, or on another site: who was kept twice?), moves false = some weeks' pickups couldn't.
 */
export async function sleeperKeeperHistory({ league, draft, picks, fetchJson, rostered, currentWeek }) {
  const drafts = [{ league, draft, picks }];
  let prevId = league.previous_league_id, moves = true;
  for (let i = 0; i < 2 && prevId && prevId !== '0'; i++) {
    try {
      const l = await fetchJson(`/league/${prevId}`);
      if (!l) throw new Error('no such league');
      if (!l.draft_id) break;
      const [d, p] = await Promise.all([fetchJson(`/draft/${l.draft_id}`), fetchJson(`/draft/${l.draft_id}/picks`)]);
      drafts.push({ league: l, draft: d, picks: p || [] });
      prevId = l.previous_league_id;
    } catch { break; }
  }
  const done = drafts.filter(x => x.draft && x.draft.status === 'complete');
  const d0 = done[0], d1 = done[1];
  if (!d0?.picks?.length) return { draftSeason: null, players: {}, before: false, moves };
  const byPid = list => new Map((list || []).filter(p => p.player_id).map(p => [String(p.player_id), p]));
  const m0 = byPid(d0.picks), m1 = byPid(d1?.picks);
  // resets: waiver / free-agent adds after the latest completed draft, from that draft's own league (after the league
  // renews for next season, that's last season's league: all 18 weeks; Gemini, Dec 19)
  const reset = new Set();
  {
    const start = num(d0.draft.start_time) || num(d0.draft.last_picked) || 0;
    const same = d0.league.league_id === league.league_id;
    const weeks = same ? Math.min(18, Math.max(1, currentWeek || 1)) : 18;
    const tx = await Promise.all(Array.from({ length: weeks }, (_, i) => fetchJson(`/league/${d0.league.league_id}/transactions/${i + 1}`).catch(() => { moves = false; return []; })));
    for (const list of tx) for (const t of list || []) {
      if (t.status !== 'complete' || !t.adds) continue;
      if ((t.status_updated || t.created || 0) <= start) continue;
      if (t.type === 'waiver' || t.type === 'free_agent') for (const pid of Object.keys(t.adds)) reset.add(String(pid));
    }
  }
  const players = {}; let asked = false;
  for (const [pid, p0] of m0) {
    if (!(num(p0.round) >= 1)) continue;
    if (p0.is_keeper) asked = true;
    const kept = p0.is_keeper ? (m1.get(pid)?.is_keeper ? 2 : 1) : 0;
    players[pid] = { round: num(p0.round), amount: Math.max(0, num(p0.metadata?.amount)), kept, reset: reset.has(pid) || !rostered.has(pid) };
  }
  return { draftSeason: parseInt(d0.league.season, 10) || null, players, before: !asked || !!d1, moves };
}

/** Live-draft polling: every pick whose number isn't on the board yet is added, and a number that now has another player is corrected (CLAUDE.md schema
 *  rules). Returns the new picks. (Dec 23, audit) It used to add only picks after the last one seen; keepers are placed at the round they cost, so once
 *  they're on the board that skipped every pick made before the last of them. */
export async function pollSleeperDraft(state, { fetchJson = defaultFetchJson, index } = {}) {
  if (!state.draft.draftId) return [];
  const raw = await fetchJson(`/draft/${state.draft.draftId}/picks`, 'live'); if (!Array.isArray(raw)) return [];
  const teamIds = new Set(state.teams.map(t => t.teamId));
  const held = new Map(state.draft.picks.map(p => [p.pickNo, p.playerId])), made = raw.filter(p => p.player_id && num(p.pick_no) >= 1), feed = [];
  for (const p of made.filter(p => teamIds.has(String(p.roster_id)))) {
    const pid = String(p.player_id);
    // the same as a sync: the crosswalk, else the pick's own metadata (a player newer than players.json)
    const info = state.players[pid] || index.player(pid) || playerFromPick(pid, p.metadata);
    if (!info) continue;   // a non-fantasy pick (IDP, punter): left out, as in a sync
    state.players[pid] = info;
    feed.push({ pickNo: num(p.pick_no), round: num(p.round), teamId: String(p.roster_id), playerId: pid, isKeeper: !!p.is_keeper, amount: num(p.metadata?.amount) });
  }
  return followFeed(state.draft, feed, new Set(made.filter(p => held.get(num(p.pick_no)) === String(p.player_id)).map(p => num(p.pick_no))), Math.max(0, ...made.filter(p => teamIds.has(String(p.roster_id))).map(p => num(p.pick_no))));
}

/** What can change around a live draft, read less often: who owns its picks now, and which draft is the league's (a commissioner who starts over can get a new one).
 *  Moves state.tradedPicks on; returns {moved, draftId}. A read that fails changes nothing. */
export async function sleeperLeagueNow(state, { fetchJson = defaultFetchJson } = {}) {
  const [league, raw] = await Promise.all([fetchJson(`/league/${state.leagueId}`, 'live').catch(() => null), fetchJson(`/league/${state.leagueId}/traded_picks`, 'live').catch(() => null)]);
  const next = Array.isArray(raw) ? tradesOf(raw, new Set(state.teams.map(t => t.teamId))) : state.tradedPicks, moved = JSON.stringify(next) !== JSON.stringify(state.tradedPicks || []);
  if (moved) state.tradedPicks = next;
  return { moved, draftId: league?.draft_id ? String(league.draft_id) : null };
}

/** A player from a draft pick's own metadata (Sleeper puts name, position and team there), or null if not a fantasy position. */
function playerFromPick(pid, md) {
  if (!md || !POS[md.position]) return null;
  return { name: `${md.first_name || ''} ${md.last_name || ''}`.trim() || pid, pos: POS[md.position], nflTeam: md.team || '', ids: { sleeper: pid, espn: null, fantasycalc: null, gsis: null } };
}

const tradesOf = (raw, teamIds) => (raw || []).filter(p => teamIds.has(String(p.roster_id)) && teamIds.has(String(p.owner_id)))
  .map(p => ({ season: parseInt(p.season, 10), round: num(p.round), originalTeamId: String(p.roster_id), ownerTeamId: String(p.owner_id) }));
const draftStatus = d => (d?.status === 'complete' ? 'complete' : (d?.status === 'drafting' || d?.status === 'paused') ? 'drafting' : 'pre_draft');
// (Dec 23, audit) before the league sets its order (draft_order is null) Sleeper still sends slot 1 = roster 1, slot 2 = roster 2 and so on: 519 of 519 real
// drafts in that state. That's no order, so there is none here until it's set or the draft starts.
const slotsOf = d => (d?.status === 'pre_draft' && !Object.keys(d.draft_order || {}).length ? {} : Object.fromEntries(Object.entries(d?.slot_to_roster_id || {}).filter(([, rid]) => rid != null).map(([slot, rid]) => [slot, String(rid)])));

/** A Sleeper draft as it stands now, for live polling: {status, slotToTeam}. (Dec 23, audit) The order too: a league that draws it after the last sync
 *  kept "Slot 1", "Slot 2" over its columns all draft. */
export async function sleeperDraftNow(draftId, { fetchJson = defaultFetchJson } = {}) {
  const d = await fetchJson(`/draft/${draftId}`, 'live');
  return { status: draftStatus(d), slotToTeam: slotsOf(d) };
}
