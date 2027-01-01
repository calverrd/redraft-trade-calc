// Phase 4: draft values, VORP-to-dollars, and the two inflation layers (CLAUDE.md §3B).
//
// Draft values come from the market, not from season projections: a draft is for a season that hasn't been played, and
// this site's projections are rest-of-season ones. The owner is supplying preseason draft guides for a later Pre-Season
// tab; until then a player's draft value is his market value (draftValues below), and "VORP" is that value above the
// replacement-level value at his position, with replacement set exactly as vorp.js does for points (starter demand,
// FLEX / SF split by `eligible`). Kickers and defenses have no market value: the league's starting K / DST slots are
// filled with the best ones (this season's points per start in the league, else none) at VORP 0, so they go for the
// minimum bid and take their roster spots.
import { replacementBaselines, totalRosterSpots, kdstRates } from './vorp.js?v=c2444648';

// "Studs-and-Duds" exponent on VORP: 1.0 = dollars proportional to VORP, higher = more of the money on the top players.
// Default 1.20 and the 1.0-1.35 range are the spec's (CLAUDE.md §3B), a common auction-value setting; not fitted here.
export const ALPHA = { min: 1.0, max: 1.35, default: 1.2 };

/** The draftable pool size: N = numTeams x (starters + bench), IR excluded (spec). */
export const poolSize = settings => settings.numTeams * totalRosterSpots(settings);

/** Draft value per player: [{id, pos, value}] from the value table. Preseason (no week played) the FantasyCalc redraft
 *  value is for the season being drafted; after that, a draft is next season's, so it's the next-year blend
 *  (table.nextYear: the Keepers tab's, engines/nextSeason.js). */
export function draftValues(table, state) {
  const preseason = !state || (state.currentWeek || 0) <= 1;
  const src = preseason || !table.nextYear?.size ? new Map([...table.market].map(([id, m]) => [id, m.value])) : table.nextYear;
  const out = [];
  for (const [id, value] of src) {
    const r = table.byId.get(id), pos = r?.pos || state?.players?.[id]?.pos;
    if (pos && value > 0) out.push({ id, pos, value, name: r?.name || state?.players?.[id]?.name || id, nflTeam: r?.nflTeam || state?.players?.[id]?.nflTeam || '' });
  }
  return out;
}

/** VORP for draft values: value above the replacement value at his position (vorp.js's replacement rule), plus the
 *  league's K / DST starts at VORP 0. Returns [{id, pos, value, vorp, name, nflTeam}], best VORP first. */
export function draftVorp(vals, settings, state = null, names = () => null) {
  const base = replacementBaselines(vals.map(v => ({ id: v.id, pos: v.pos, pts: v.value })), settings.starterSlots, settings.numTeams);
  const rows = vals.map(v => ({ ...v, vorp: v.value - (base.baseline[v.pos] ?? 0) }));
  const have = new Set(rows.map(r => r.id));
  for (const pos of ['K', 'DST']) {
    const starts = settings.starterSlots.filter(s => s.count > 0 && s.eligible.length === 1 && s.eligible[0] === pos).reduce((a, s) => a + s.count, 0) * settings.numTeams;
    if (!starts) continue;
    const rates = kdstRates(state);
    const cands = Object.keys(state?.players || {}).filter(id => state.players[id].pos === pos && !have.has(id))
      .sort((a, b) => (rates[b]?.perGame ?? -1) - (rates[a]?.perGame ?? -1) || a.localeCompare(b)).slice(0, starts);
    for (const id of cands) { const p = state.players[id] || names(id) || {}; rows.push({ id, pos, value: 0, vorp: 0, name: p.name || id, nflTeam: p.nflTeam || '' }); }
  }
  return rows.sort((a, b) => b.vorp - a.vorp || b.value - a.value || String(a.id).localeCompare(String(b.id)));
}

// (Dec 24, 2026) One-quarterback leagues: what a player really goes for, by his place in the draft market. Share of the money above the minimum bids =
// weight x exp(-(rate x round) ^ shape), round = his overall place / teams. Fit on 176 real 2026 Sleeper auctions (redraft, one QB, no keepers) and
// graded on others: average miss over the top 120, in $ of a 200 budget, 3.77 on 149 more 2026 auctions and 3.66 on 249 from 2025, against 6.47 and 6.60
// for value over replacement to the power 1.20 (below), which put 39% of the money on the 12 dearest players; real rooms spend 28-29%.
// scripts/backtests/auction_prices/. "Studs and duds" raises the shares to a power: 1 = as real rooms pay.
export const PRICE = { rate: { QB: 0.391, RB: 0.316, WR: 0.311, TE: 0.381 }, weight: { QB: 0.828, RB: 0.918, WR: 0.903, TE: 1 }, shape: 1.054 };
export const TILT = { min: 0.85, max: 1.15, default: 1 };   // how far the slider goes either way: judgement, untested
const SKILL = ['QB', 'RB', 'WR', 'TE'];
/** One starting quarterback a team: the curve was fit there. Superflex and two-QB leagues keep the older rule. */
export const oneQb = settings => settings.starterSlots.filter(s => s.eligible.includes('QB')).reduce((a, s) => a + s.count, 0) <= 1;

/** Base dollars from real auctions (one-QB leagues). rows: draftVorp's; adp: Map id -> average draft position, where there is one (the Pre-Season tab's
 *  board); players without one come after, by draft value. The best N - (K and D/ST starts) players are priced, kickers and defenses at the
 *  minimum. Same shape as baseDollars, and the same total. */
export function marketDollars(rows, { settings, teams, minBid = 1, tilt = TILT.default, adp = null }) {
  const N = poolSize(settings), T = settings.numTeams;
  const totalBudget = (teams || []).reduce((a, t) => a + (Number(t.auctionBudget) || 0), 0) || T * (settings.auction?.budget || 200);
  const at = r => { const x = adp?.get(r.id); return Number.isFinite(x) ? x : Infinity; };
  const skill = rows.filter(r => SKILL.includes(r.pos)).sort((a, b) => at(a) - at(b) || b.value - a.value || String(a.id).localeCompare(String(b.id))), kd = rows.filter(r => !SKILL.includes(r.pos));
  const inPool = skill.slice(0, Math.max(0, N - kd.length)), disc = Math.max(0, totalBudget - N * minBid);
  const share = new Map(inPool.map((r, i) => [r.id, (PRICE.weight[r.pos] * Math.exp(-((PRICE.rate[r.pos] * (i + 1) / T) ** PRICE.shape))) ** tilt])), all = [...share.values()].reduce((a, x) => a + x, 0);
  const base = new Map(rows.map(r => [r.id, 0]));
  for (const r of kd.slice(0, N)) base.set(r.id, minBid);
  for (const r of inPool) base.set(r.id, minBid + (all > 0 ? share.get(r.id) / all : 0) * disc);
  const order = [...rows].sort((a, b) => base.get(b.id) - base.get(a.id)).map(r => r.id);
  return { base, pool: new Set([...inPool, ...kd.slice(0, N)].map(r => r.id)), N, totalBudget, minBid, order };
}

/** Base auction dollars (spec): only the top N by VORP are priced; DiscretionaryPool = sum of every team's budget -
 *  N x minBid; BaseValue = minBid + VORP^alpha / sum(positive VORP^alpha) x DiscretionaryPool for VORP > 0, minBid for
 *  pool players at VORP <= 0, $0 outside the pool. Returns {base: Map id -> $, pool: Set, N, totalBudget, minBid}. */
export function baseDollars(rows, { settings, teams, minBid = 1, alpha = ALPHA.default }) {
  const N = poolSize(settings);
  const totalBudget = (teams || []).reduce((a, t) => a + (Number(t.auctionBudget) || 0), 0) || settings.numTeams * (settings.auction?.budget || 200);
  const inPool = rows.slice(0, N), pool = new Set(inPool.map(r => r.id));
  const disc = Math.max(0, totalBudget - N * minBid);
  const pw = inPool.filter(r => r.vorp > 0).reduce((a, r) => a + r.vorp ** alpha, 0);
  const base = new Map();
  for (const r of rows) base.set(r.id, !pool.has(r.id) ? 0 : r.vorp > 0 && pw > 0 ? minBid + (r.vorp ** alpha / pw) * disc : minBid);
  return { base, pool, N, totalBudget, minBid, order: rows.map(r => r.id) };
}

// The players still to be bought: the best (N - players already taken) by VORP among those not taken, so a pick or
// keeper from outside the original pool doesn't leave the remaining money spread over too many players. Outside the
// original pool a player's BaseValue is $0, counted as minBid here (every roster spot costs at least that).
const remainingPool = (B, taken) => B.order.filter(id => !taken.has(id)).slice(0, Math.max(0, B.N - taken.size));
const disc = (B, id) => Math.max(B.base.get(id) || 0, B.minBid) - B.minBid;

/** Layer 1, pre-draft keeper inflation (spec): KeeperInflation = (TotalBudget - TotalKeeperCost - RemainingMinReserves) /
 *  (TotalDiscretionaryBase - KeeperDiscretionaryBase), RemainingMinReserves = (N - keepers) x minBid,
 *  KeeperDiscretionaryBase = sum over keepers of (BaseValue - minBid). keepers: [{id, cost}].
 *  mode 'top' (Top-Heavy, the spec's formula): InflatedValue = minBid + (BaseValue - minBid) x KeeperInflation, so the
 *  extra money follows price. mode 'flat': the same extra dollars split evenly over the pool players left with a
 *  BaseValue above minBid (each gets the same amount on top). Both put exactly the same total into the pool. */
export function keeperInflation(B, keepers, mode = 'top') {
  const { base, N, totalBudget, minBid } = B;
  const kept = new Set(keepers.map(k => k.id));
  const keeperCost = keepers.reduce((a, k) => a + (Number(k.cost) || 0), 0);
  const reserves = Math.max(0, N - kept.size) * minBid;
  // TotalDiscretionaryBase - KeeperDiscretionaryBase = the discretionary base of the players still to be bought
  const left = remainingPool(B, kept), room = left.reduce((a, id) => a + disc(B, id), 0);
  // never below 0: keepers costing more than the money left can't push prices under the minimum bid
  const factor = room > 0 ? Math.max(0, (totalBudget - keeperCost - reserves) / room) : 1;
  const extra = (factor - 1) * room, above = left.filter(id => disc(B, id) > 0), inLeft = new Set(left);
  const flat = flatShares(above.map(id => [id, disc(B, id)]), extra);
  const inflated = new Map();
  for (const [id] of base) {
    const d = disc(B, id);
    inflated.set(id, kept.has(id) || !inLeft.has(id) ? 0 : mode === 'flat' ? minBid + d + (flat.get(id) || 0) : minBid + d * factor);
  }
  return { factor, inflated, keeperCost, reserves, extra };
}

/** Flat mode's share of the extra dollars per player. Inflation (extra > 0): the same amount each. Deflation (extra < 0):
 *  the same amount off each, but never more than a player has above the minimum bid; what a cheap player can't give
 *  is spread over the rest, so the total still comes off and nobody drops under the minimum. */
export function flatShares(items, extra) {
  const out = new Map();
  if (!items.length || !extra) return out;
  if (extra > 0) { for (const [id] of items) out.set(id, extra / items.length); return out; }
  let need = -extra, active = [...items].sort((a, b) => a[1] - b[1]);
  while (active.length) {
    const each = need / active.length;
    if (active[0][1] >= each) { for (const [id] of active) out.set(id, -each); return out; }
    const [id, d] = active.shift(); out.set(id, -d); need -= d;   // he goes to the minimum bid
  }
  return out;
}

/** Layer 2, live in-draft inflation (spec), recomputed after every new pick: LiveInflation = (RemainingLeagueCash -
 *  RemainingMinReserves) / RemainingUndraftedDiscretionaryBase. Each team: RemainingCash = its own auctionBudget minus
 *  its picks' amounts, OpenSpots = roster spots minus picks, MaxLegalBid = RemainingCash - (OpenSpots - 1) x minBid.
 *  Keepers placed in the draft are picks (their price is their amount). Returns {factor, live: Map id -> $, teams}. */
export function liveInflation(B, { picks, teams, settings }) {
  const { base, N, minBid } = B;
  const spots = totalRosterSpots(settings), taken = new Set(picks.map(p => p.playerId));
  const T = (teams || []).map(t => {
    const mine = picks.filter(p => p.teamId === t.teamId), spent = mine.reduce((a, p) => a + (Number(p.amount) || 0), 0);
    const remainingCash = (Number(t.auctionBudget) || 0) - spent, openSpots = Math.max(0, spots - mine.length);
    return { teamId: t.teamId, name: t.name, spent, remainingCash, openSpots, maxBid: openSpots > 0 ? Math.max(0, remainingCash - (openSpots - 1) * minBid) : 0 };
  });
  const cash = T.reduce((a, t) => a + t.remainingCash, 0);
  const reserves = Math.max(0, N - taken.size) * minBid;
  const left = remainingPool(B, taken), inLeft = new Set(left), room = left.reduce((a, id) => a + disc(B, id), 0);
  // never below 0: picks over budget (a commissioner's fix, say) can't push prices under the minimum bid
  const factor = room > 0 ? Math.max(0, (cash - reserves) / room) : 1;
  const live = new Map();
  for (const [id] of base) live.set(id, !inLeft.has(id) ? 0 : minBid + disc(B, id) * factor);
  return { factor, live, teams: T, cash, reserves };
}
