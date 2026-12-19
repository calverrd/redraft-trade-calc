// Sleeper -> LeagueState (CLAUDE.md section 2). Client-side, no sign-in: Sleeper's league endpoints are public.
// Field meanings below are from Sleeper's API docs (docs.sleeper.com) unless a comment says otherwise.

import { SCHEMA_VERSION } from '../state/leagueState.js?v=8a835a73';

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
// the empty spots (6 teams -> 8-team bracket -> 2 byes; 4 or 8 -> 0). Hand-derived, not read from Sleeper; the
// League tab (Phase 2) should read the league's own /winners_bracket when it needs the exact bracket.
export function playoffByes(teams) {
  if (!(teams > 1)) return 0;
  const size = 2 ** Math.ceil(Math.log2(teams));
  return size - teams < teams ? size - teams : 0;
}

async function defaultFetchJson(path) {
  let r;
  try { r = await fetch(API + path); }
  catch { throw new Error("Couldn't reach Sleeper. Check your connection and try again."); }   // the browser's own message is just "Failed to fetch"

  if (!r.ok) throw new Error(`Sleeper ${path}: HTTP ${r.status}`);
  return r.json();
}

/**
 * @param {string} leagueId
 * @param {{ fetchJson?: (path:string)=>Promise<any>, index: ReturnType<import('./players.js?v=4a849f44').makeIndex>, now?: Date }} opts
 * @returns {Promise<{ state: object, warnings: string[] }>}
 */
export async function syncSleeper(leagueId, { fetchJson = defaultFetchJson, index, now = new Date() } = {}) {
  const warnings = [];
  const id = String(leagueId).trim();
  if (!/^\d+$/.test(id)) throw new Error('A Sleeper league ID is all digits.');
  const league = await fetchJson(`/league/${id}`);
  if (!league || !league.league_id) throw new Error('Sleeper found no league with that ID.');
  const st = league.settings || {};
  if (st.type === 2) throw new Error('This is a dynasty league. This site is for redraft and keeper leagues; use the dynasty site instead.');
  const [users, rosters, tradedRaw, nfl, drafts] = await Promise.all([
    fetchJson(`/league/${id}/users`), fetchJson(`/league/${id}/rosters`), fetchJson(`/league/${id}/traded_picks`),
    fetchJson('/state/nfl'), fetchJson(`/league/${id}/drafts`).catch(() => [])
  ]);
  const season = parseInt(league.season, 10);
  const currentWeek = String(nfl?.season) === String(league.season) ? Math.max(0, num(nfl.week)) : (league.status === 'complete' ? 18 : 0);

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
  const draftType = draft?.type === 'auction' ? 'auction' : 'snake';     // 'linear' drafts are treated as snake
  const auctionBudget = num(ds.budget) || 200;   // 200: Sleeper's default auction budget, used when the draft has none
  const faabBudget = num(st.waiver_budget);
  const mode = st.type === 1 || num(st.max_keepers) > 0 ? 'keeper' : 'redraft';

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
      name: owner?.metadata?.team_name || owner?.display_name || `Team ${r.roster_id}`,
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
  const regEnd = num(league.settings?.playoff_week_start) > 1 ? num(league.settings.playoff_week_start) - 1 : 0;
  const lastWeek = Math.min(Math.max(currentWeek || 0, currentWeek > 0 ? regEnd : 0), 18);
  const weekRows = await Promise.all(Array.from({ length: lastWeek }, (_, i) => fetchJson(`/league/${id}/matchups/${i + 1}`).catch(() => [])));
  const matchups = [];
  weekRows.forEach((rows, i) => {
    for (const m of rows || []) {
      if (m.matchup_id == null || !teamIds.has(String(m.roster_id))) continue;   // null matchup_id = no game that week
      const starters = [], sp = [];
      (m.starters || []).forEach((p, j) => { if (p && p !== '0') { starters.push(String(p)); sp.push(num((m.starters_points || [])[j])); } });   // '0' = empty slot
      matchups.push({ week: i + 1, matchupId: num(m.matchup_id), teamId: String(m.roster_id), points: num(m.custom_points != null ? m.custom_points : m.points), starters, starterPoints: sp });   // a commissioner's score override wins
    }
  });

  const tradedPicks = (tradedRaw || []).filter(p => teamIds.has(String(p.roster_id)) && teamIds.has(String(p.owner_id)))
    .map(p => ({ season: parseInt(p.season, 10), round: num(p.round), originalTeamId: String(p.roster_id), ownerTeamId: String(p.owner_id) }));

  // draft picks; picked_by is a user id, roster_id the drafting team
  const pickMeta = new Map();
  const draftPicks = (picks || []).filter(p => p.player_id).map(p => {
    pickMeta.set(String(p.player_id), p.metadata || {});
    return { pickNo: num(p.pick_no), round: num(p.round), teamId: String(p.roster_id), playerId: String(p.player_id), isKeeper: !!p.is_keeper, amount: num(p.metadata?.amount) };
  }).filter(p => teamIds.has(p.teamId) && p.pickNo >= 1);
  const slotToTeam = {};
  for (const [slot, rid] of Object.entries(draft?.slot_to_roster_id || {})) if (rid != null) slotToTeam[slot] = String(rid);
  const status = draft?.status === 'complete' ? 'complete' : (draft?.status === 'drafting' || draft?.status === 'paused') ? 'drafting' : 'pre_draft';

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
    warnings.push(`${dropped.length} player id(s) left out: not a QB/RB/WR/TE/K/DST in players.json (${dropped.slice(0, 5).join(', ')}${dropped.length > 5 ? ', ...' : ''})`);
  }
  // each left-out id, with what's known about why: a draft pick naming a non-fantasy position, or unknown
  // (Sleeper rosters carry no positions, so the live gate looks the unknown ones up in Sleeper's player list)
  const leftOut = dropped.map(id => ({ id, reason: pickMeta.get(id)?.position && !POS[pickMeta.get(id).position] ? 'non_fantasy' : 'unknown' }));
  const keepPicks = draftPicks.filter(p => players[p.playerId]);

  const playoffTeams = num(st.playoff_teams);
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
      playoffs: { teams: playoffTeams, startWeek: num(st.playoff_week_start), byes: playoffByes(playoffTeams) },
      divisions,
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
      status,
      rounds: num(ds.rounds),
      slotToTeam,
      lastPickSeen: keepPicks.reduce((m, p) => Math.max(m, p.pickNo), 0),
      picks: keepPicks
    }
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
 * Keeper history for the Keepers tab (ported from the old keeper page's baseClock inputs): for each rostered player
 * in the latest completed draft, his round, price, times kept (1 if kept in that draft, 2 if kept in the one before
 * too) and whether he was dropped and picked up again after it (a waiver / free-agent add after the draft resets his
 * cost; a later trade keeps the reset). Drafts: this league's, then up to two earlier seasons through
 * previous_league_id. Any request that fails just leaves that part out.
 */
export async function sleeperKeeperHistory({ league, draft, picks, fetchJson, rostered, currentWeek }) {
  const drafts = [{ league, draft, picks }];
  let prevId = league.previous_league_id;
  for (let i = 0; i < 2 && prevId && prevId !== '0'; i++) {
    try {
      const l = await fetchJson(`/league/${prevId}`);
      if (!l || !l.draft_id) break;
      const [d, p] = await Promise.all([fetchJson(`/draft/${l.draft_id}`), fetchJson(`/draft/${l.draft_id}/picks`).catch(() => [])]);
      drafts.push({ league: l, draft: d, picks: p || [] });
      prevId = l.previous_league_id;
    } catch { break; }
  }
  const done = drafts.filter(x => x.draft && x.draft.status === 'complete');
  const d0 = done[0], d1 = done[1];
  if (!d0) return { draftSeason: null, players: {} };
  const byPid = list => new Map((list || []).filter(p => p.player_id).map(p => [String(p.player_id), p]));
  const m0 = byPid(d0.picks), m1 = byPid(d1?.picks);
  // resets: waiver / free-agent adds after the latest completed draft, from that draft's own league (after the league
  // renews for next season, that's last season's league: all 18 weeks; Gemini, Dec 19)
  const reset = new Set();
  {
    const start = num(d0.draft.start_time) || num(d0.draft.last_picked) || 0;
    const same = d0.league.league_id === league.league_id;
    const weeks = same ? Math.min(18, Math.max(1, currentWeek || 1)) : 18;
    const tx = await Promise.all(Array.from({ length: weeks }, (_, i) => fetchJson(`/league/${d0.league.league_id}/transactions/${i + 1}`).catch(() => [])));
    for (const list of tx) for (const t of list || []) {
      if (t.status !== 'complete' || !t.adds) continue;
      if ((t.status_updated || t.created || 0) <= start) continue;
      if (t.type === 'waiver' || t.type === 'free_agent') for (const pid of Object.keys(t.adds)) reset.add(String(pid));
    }
  }
  const players = {};
  for (const pid of rostered) {
    const p0 = m0.get(pid); if (!p0 || !(num(p0.round) >= 1)) continue;
    const kept = p0.is_keeper ? (m1.get(pid)?.is_keeper ? 2 : 1) : 0;
    players[pid] = { round: num(p0.round), amount: Math.max(0, num(p0.metadata?.amount)), kept, reset: reset.has(pid) };
  }
  return { draftSeason: parseInt(d0.league.season, 10) || null, players };
}

/** Live-draft polling: only picks after draft.lastPickSeen are added (CLAUDE.md schema rules). Returns the new picks. */
export async function pollSleeperDraft(state, { fetchJson = defaultFetchJson, index } = {}) {
  if (!state.draft.draftId) return [];
  const raw = await fetchJson(`/draft/${state.draft.draftId}/picks`);
  const teamIds = new Set(state.teams.map(t => t.teamId));
  const seen = (raw || []).filter(p => p.player_id && num(p.pick_no) > state.draft.lastPickSeen && teamIds.has(String(p.roster_id)));
  const fresh = [];
  for (const p of seen) {
    const pid = String(p.player_id);
    // the same as a sync: the crosswalk, else the pick's own metadata (a player newer than players.json)
    const info = state.players[pid] || index.player(pid) || playerFromPick(pid, p.metadata);
    if (!info) continue;   // a non-fantasy pick (IDP, punter): left out, as in a sync
    state.players[pid] = info;
    const pick = { pickNo: num(p.pick_no), round: num(p.round), teamId: String(p.roster_id), playerId: pid, isKeeper: !!p.is_keeper, amount: num(p.metadata?.amount) };
    state.draft.picks.push(pick); fresh.push(pick);
  }
  // past every pick read, left-out ones too, so none is read twice
  if (seen.length) state.draft.lastPickSeen = Math.max(state.draft.lastPickSeen, ...seen.map(p => num(p.pick_no)));
  return fresh;
}

/** A player from a draft pick's own metadata (Sleeper puts name, position and team there), or null if not a fantasy position. */
function playerFromPick(pid, md) {
  if (!md || !POS[md.position]) return null;
  return { name: `${md.first_name || ''} ${md.last_name || ''}`.trim() || pid, pos: POS[md.position], nflTeam: md.team || '', ids: { sleeper: pid, espn: null, fantasycalc: null, gsis: null } };
}

/** A Sleeper draft's status now, as LeagueState names it (for live polling). */
export async function sleeperDraftStatus(draftId, { fetchJson = defaultFetchJson } = {}) {
  const d = await fetchJson(`/draft/${draftId}`);
  return d?.status === 'complete' ? 'complete' : (d?.status === 'drafting' || d?.status === 'paused') ? 'drafting' : 'pre_draft';
}
