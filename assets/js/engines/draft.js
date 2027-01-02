// Phase 4: the Live Draft Board's logic (no DOM): the board grid, keepers on it, new picks from a live draft, the snake
// best-available list, and the auction helpers. Values come from engines/auction.js (draftVorp).
import { totalRosterSpots } from './vorp.js?v=c2444648';

/** The overall pick of slot s in round r of an N-team draft (Dec 23). Snake: every even round runs backwards. linear: every
 *  round runs forwards. reversalRound (Sleeper's "third round reversal", 0 = none): that round repeats the one before it,
 *  and the snake goes on from there. */
export function pickNoAt(r, s, N, { order = 'snake', reversalRound = 0 } = {}) {
  const back = order !== 'linear' && (r % 2 === 0) !== (reversalRound > 0 && r >= reversalRound);
  return (r - 1) * N + (back ? N + 1 - s : s);
}

/** Snake order: the team picking at overall pick `no` (1-based) in an N-team draft, from slotToTeam. */
export function snakeTeam(no, N, slotToTeam) {
  const r = Math.ceil(no / N), i = (no - 1) % N, slot = r % 2 === 1 ? i + 1 : N - i;
  return { round: r, slot, teamId: slotToTeam[String(slot)] || null };
}

/** Add a live draft's new picks to the state's draft: the ones whose number isn't on the board yet (spec; Dec 23, audit: it was only picks after
 *  lastPickSeen, which a placed keeper pushes past picks still to come), then move lastPickSeen on. Returns {draft, added} (a new draft object; the
 *  state's isn't changed in place). */
// (kept for callers that replace a draft rather than add to it; the adapters poll in place: pollSleeperDraft, pollEspnDraft)
export function applyNewPicks(draft, fresh, { status } = {}) {
  const held = new Map(draft.picks.map(p => [p.pickNo, p.playerId]));
  const added = (fresh || []).filter(p => p.playerId && held.get(p.pickNo) !== p.playerId).sort((a, b) => a.pickNo - b.pickNo), now = new Set(added.map(p => p.pickNo));
  const picks = [...draft.picks.filter(p => !now.has(p.pickNo)), ...added];
  return { draft: { ...draft, picks, status: status || draft.status, lastPickSeen: Math.max(draft.lastPickSeen || 0, ...added.map(p => p.pickNo)) }, added };
}

/** Make the draft's picks the ones its league shows now (Jan 2 2027: a pick undone, or the whole draft started over, used to stay on the board). In place.
 *  feed: the picks the league shows that the site can use; there: the numbers that still hold the pick we have (a pick the site can't name counts); last: the
 *  highest number made. A pick that's new or says something else (player, team, price, keeper) goes in at once. One that's gone comes off at the READS-th read in a row
 *  without it, or at once when its player now sits at another number. An answer that ends before the last pick we know is an old copy until READS of them came in a row: it
 *  changes nothing. Returns the picks that went in. */
const READS = 3;   // 6 s of Sleeper's reads, 10 s of ESPN's: longer than a copy is likely to be kept on the way. Judgement
const missing = new Map();   // draft id -> {short: answers in a row that ended early, at: what was missing -> for how many reads}
export function followFeed(draft, feed, there, last) {
  const was = missing.get(draft.draftId) || { short: 0, at: new Map() }, key = p => `${p.pickNo}|${p.playerId}`, here = new Map(feed.map(p => [p.playerId, p.pickNo])), nowAt = new Set(feed.map(p => p.pickNo));
  const gone = draft.picks.filter(p => !there.has(p.pickNo) && !nowAt.has(p.pickNo)), at = new Map(gone.map(p => [key(p), (was.at.get(key(p)) || 0) + 1])), short = (last || 0) < (draft.lastPickSeen || 0) ? was.short + 1 : 0;
  missing.set(draft.draftId, { short, at });
  if (short && short < READS) return [];
  const old = new Map(draft.picks.map(p => [p.pickNo, p])), same = (a, b) => !!a && a.playerId === b.playerId && a.teamId === b.teamId && (a.amount || 0) === (b.amount || 0) && !!a.isKeeper === !!b.isKeeper;
  const added = feed.filter(p => !same(old.get(p.pickNo), p)).sort((a, b) => a.pickNo - b.pickNo), nos = new Set(added.map(p => p.pickNo));
  const off = new Set(draft.picks.filter(p => !nowAt.has(p.pickNo) && (here.has(p.playerId) || at.get(key(p)) >= READS)).map(p => p.pickNo));
  if (added.length || off.size) draft.picks = [...draft.picks.filter(p => !nos.has(p.pickNo) && !off.has(p.pickNo)), ...added];
  draft.lastPickSeen = Math.max(0, last || 0, ...draft.picks.map(p => p.pickNo));
  return added;
}

/** The board: rows of rounds, one cell per draft slot, each cell {round, slot, teamId, pickNo, pick?, keeper?}.
 *  Keepers are the draft's keeper picks (isKeeper) and, for a draft not yet made, the planned keepers given
 *  ({teamId, playerId, round}: the Keepers tab's selection), placed in a pick of the round they cost that their team owns.
 *  (Dec 23) traded: that season's rows of state.tradedPicks. A cell's teamId is still its column (the draft slot); ownerId
 *  is who picks there: the team that made the pick, else the pick's new owner, else the column's team; moved: those two are
 *  different teams. order, reversalRound: see pickNoAt. */
export function boardGrid({ rounds, numTeams, slotToTeam, picks = [], planned = [], traded = [], order = 'snake', reversalRound = 0 }) {
  const newOwner = new Map(traded.map(t => [`${t.round}|${t.originalTeamId}`, t.ownerTeamId]));
  const byNo = new Map(picks.map(p => [p.pickNo, p]));
  const grid = [];
  for (let r = 1; r <= rounds; r++) {
    const row = [];
    for (let s = 1; s <= numTeams; s++) {
      const pickNo = pickNoAt(r, s, numTeams, { order, reversalRound });
      const pick = byNo.get(pickNo) || null;
      const teamId = slotToTeam[String(s)] || null;
      const ownerId = pick?.teamId || newOwner.get(`${r}|${teamId}`) || teamId;
      row.push({ round: r, slot: s, teamId, ownerId, moved: !!teamId && ownerId !== teamId, pickNo, pick, keeper: !!pick?.isKeeper, planned: null });
    }
    grid.push(row);
  }
  // a planned keeper goes in a free cell his team owns in the round he costs, the latest one when it owns two (the pick
  // engines/keeper.js pickCurve spends); with none free he's listed off the board (returned)
  const off = [];
  for (const k of planned) {
    const cell = (grid[k.round - 1] || []).filter(c => c.ownerId === k.teamId && !c.pick && !c.planned)
      .sort((a, b) => b.pickNo - a.pickNo)[0];
    if (cell) cell.planned = k; else off.push(k);
  }
  return { grid, off };
}

/** Each team's open starting needs: for every starter slot, how many of the team's players already fill it (greedy,
 *  best value first, narrow slots first, as vorp.js fills starts). Returns {pos: open starts this team could still use}. */
export function rosterNeeds(teamPlayers, starterSlots) {
  const slots = starterSlots.map((s, i) => ({ ...s, i })).filter(s => s.count > 0).sort((a, b) => a.eligible.length - b.eligible.length || a.i - b.i);
  const left = [...teamPlayers].sort((a, b) => (b.vorp ?? 0) - (a.vorp ?? 0));
  const need = {};
  for (const s of slots) for (let c = 0; c < s.count; c++) {
    const k = left.findIndex(p => s.eligible.includes(p.pos));
    if (k >= 0) left.splice(k, 1); else for (const pos of s.eligible) need[pos] = (need[pos] || 0) + 1 / s.eligible.length;
  }
  return need;
}

/** Snake best available: undrafted players by VORP, each with `drop` (his VORP minus the next undrafted player's at
 *  his position: how much is lost by waiting; positional scarcity) and `need` (true if his position fills an open
 *  starter slot for the team picking). Ordered by VORP, ties by drop (spec: "adjusting for positional scarcity and
 *  roster need": shown as columns and a Need filter rather than a re-weighted score, so no hand-set weights). */
export function bestAvailable(rows, takenIds, needs = {}, limit = 40) {
  const left = rows.filter(r => !takenIds.has(r.id));
  const byPos = {};
  for (const r of left) (byPos[r.pos] ||= []).push(r);
  for (const list of Object.values(byPos)) list.sort((a, b) => b.vorp - a.vorp);
  const out = left.map(r => {
    const list = byPos[r.pos], i = list.indexOf(r), next = list[i + 1];
    return { ...r, drop: next ? r.vorp - next.vorp : r.vorp, need: (needs[r.pos] || 0) > 0 };
  });
  out.sort((a, b) => b.vorp - a.vorp || b.drop - a.drop);
  return out.slice(0, limit);
}

/** Budget-drain nominations (auction): undrafted players the team doesn't need (its starters at that position are
 *  filled) with the highest live price, so opponents spend on them. */
// limit 8: a short list to nominate from (judgement)
export function drainNominations(live, rows, takenIds, needs, limit = 8) {
  return rows.filter(r => !takenIds.has(r.id) && !(needs[r.pos] > 0) && (live.get(r.id) || 0) > 1)
    .sort((a, b) => (live.get(b.id) || 0) - (live.get(a.id) || 0)).slice(0, limit);
}

export const rosterSpots = totalRosterSpots;
