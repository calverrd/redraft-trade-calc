// Keepers tab engine: ported from the owner's keeper prototype (legacy/keeper.html, its ENGINE: baseClock, costSeq,
// applyOverride's rules, pickCurve, surplus, selectKeepers, solve), adapted to LeagueState and this site's cached
// values. Snake keeper leagues use the prototype's round-cost clock; auction keeper leagues price keepers in dollars.
//
// Player value next year (vy1) and the year after (vy2), as in the prototype: blends of FantasyCalc redraft (vr) and
// dynasty (vd) values, vy1 = 0.6 vr + 0.4 vd, vy2 = 0.35 vr + 0.65 vd (the prototype's weights, set by judgement there;
// not fitted). In one-QB leagues vy1 comes from engines/nextSeason.js instead (J121: 7 winters of 7 better); vy2 stays (nothing tested did better).
// Keeper surplus = his value minus what keeping him costs; keeper score = Yr+1 surplus + 1/2 Yr+2 surplus.

import { pickNoAt } from './draft.js?v=3b809aef';
import { fantasyWeeks } from './vorp.js?v=c2444648';
import { nextSeasonValues, nextBasis } from './nextSeason.js?v=3a0b2eab';
import { draftVorp, marketDollars, baseDollars, keeperInflation, oneQb } from './auction.js?v=464f5b72';

export const DEFAULT_RULES = {
  // the prototype's defaults: the owner's own keeper league
  K: null,              // keepers per team; null = the league's setting
  maxKeepYears: 2,      // a player can be kept this many times
  minRoundCost: 9,      // a keeper never costs a later round than this (round 10+ picks and waiver adds cost this round)
  waiverRound: 10,      // undrafted players count as drafted in this round
  firstRoundRule: 'B',  // A: no keeper can cost a 1st; B: only Round 1 draftees can't be kept (cost would be round 0)
  dropReset: true,      // a drafted player dropped and picked up again costs like a waiver add
  dropResetAuction: false,   // in an auction league he keeps his price: drafted for $54, dropped, picked up, he costs $59 (owner, Dec 31: he "would cost $59 I think"). Before that day the $20 of a waiver add
  dollarIncrease: 5,    // auction leagues: a kept player costs his price plus this (the spec's example; owner's auction league, Dec 19)
  // auction leagues: the least anybody can cost to keep, then + dollarIncrease a year. A waiver add costs this, and so does a man drafted so cheaply that his
  // price + dollarIncrease comes to less (owner, Dec 31: "Minimum $15 for wr, qb, and te. $20 for rb."). Before Dec 31 only waiver adds paid it: a $3
  // receiver counted as an $8 keeper
  waiverDollars: 15,
  waiverDollarsRB: 20
};
// Next season's value (y1) and the season after's (y2) from FantasyCalc's redraft (r) and dynasty (d) values: judgement, the prototype's, never tested. One-QB leagues use engines/nextSeason.js for y1 (tested, J121);
// this is what's left for superflex leagues and for y2.
export const VALUE_BLEND = { y1: { r: 0.6, d: 0.4 }, y2: { r: 0.35, d: 0.65 } };
export const SCORE_Y2 = 0.5;   // keeper score = S1 + 0.5 S2 (the prototype's)

/** Is the draft being planned for this league's own, still to come? (Dec 23, audit) True from the day a league is renewed for the next season until it
 *  drafts, which is when keepers are picked; the plan used to be for the season after that one. Past Week 1 a draft that never ran on the platform
 *  (held somewhere else) is behind the league, so the next one is next season's. */
export const planningOwnDraft = state => !!state && state.draft?.status !== 'complete' && (state.currentWeek || 0) <= 1;
/** The season whose keepers and picks are being planned. */
export const planSeason = state => state.season + (planningOwnDraft(state) ? 0 : 1);

export const legalRound = (c, rules) => c >= 1 && !(c === 1 && rules.firstRoundRule === 'A');

/** The last draft's prices as far as they're known: the league's keeper history, else this season's own finished draft (a history that couldn't be made), else null.
 *  Both keeper pages read them here, so one can't have a price the other hasn't (an early reader, Dec 31). */
export function pricesOf(state) {
  const h = state?.keeperHistory, picks = state?.draft?.picks || [];
  if (h) return h.draftSeason != null || Object.keys(h.players || {}).length ? h : null;
  return state?.draft?.status === 'complete' && picks.length ? { draftSeason: state.season, before: !picks.some(p => p.isKeeper), players: Object.fromEntries(picks.map(p => [p.playerId, { round: p.round, amount: p.amount ?? null, kept: p.isKeeper ? 1 : 0, reset: false }])) } : null;
}
/** What the keeper prices miss, in a page's words; '' when all of it was read. Both keeper pages say it. */
export function priceFaults(state, rules) {
  const h = pricesOf(state), last = planSeason(state) - 1;
  const moved = state.platform === 'sleeper' && (!h || h.before === false) ? ' If it was on ESPN before, the Keepers tab can bring the prices from there (League keeper rules).' : '';
  if (!h) return `This league's draft isn't available, so every player counts as a waiver add.${moved}`;
  return [h.draftSeason != null && h.draftSeason < last && `The ${last} draft isn't here, so what a player costs goes by the ${h.draftSeason} draft.`,
    h.before === false && 'Only the latest draft is here, so a player kept two years running counts as kept once.',
    h.moves === false && rules.dropReset && "Some weeks' pickups couldn't be read, so somebody dropped and picked up again may show the round he was drafted in."].filter(Boolean).join(' ') + moved;
}

/** Where his keeper clock starts: {R (the round he counts as drafted in), kept (times already kept), source}. */
export function baseClock(pid, hist, rules) {
  const h = hist?.players?.[pid];
  if (!h) return { R: rules.waiverRound, kept: 0, source: 'waiver', amount: null };
  if (rules.dropReset && h.reset) return { R: rules.waiverRound, kept: 0, source: 'reset', amount: null, draftRound: h.round };
  return { R: h.round, kept: h.kept, source: h.kept ? `kept${h.kept}` : 'drafted', amount: h.amount };
}

/** Future keeper costs [next year, the year after, ...]; length = years he can still be kept. Snake: rounds. */
export function costSeq(R, kept, rules) {
  const yrs = Math.max(0, rules.maxKeepYears - kept), seq = [];
  const step = rules.roundOffset ?? -1;   // the Trade Calc's own setting (0: the round he was drafted in); the Keepers tab has one round earlier
  let c = Math.min(R + step, rules.minRoundCost);
  for (let y = 0; y < yrs; y++) { if (!legalRound(c, rules)) break; seq.push(c); c += step; }
  return seq;
}

/** Auction: the least a keeper can cost at his position; null when the rules name none. */
export const keeperMinimum = (rules, pos) => { const v = pos === 'RB' ? rules.waiverDollarsRB : rules.waiverDollars; return Number.isFinite(v) ? v : null; };
/** Auction: dollars [price + inc, that + inc, ...], from the league's minimum up; an undrafted player starts at the minimum. */
export function dollarSeq(clock, kept, rules, minBid, pos = '') {
  const yrs = Math.max(0, rules.maxKeepYears - kept), seq = [];
  // a drafted player: his price + the increase, or the minimum if that's more; a waiver add (or a dropped and re-added player): the minimum (rules
  // without one: the minimum bid + the increase)
  const least = keeperMinimum(rules, pos);
  let c = clock.amount != null && clock.source !== 'reset' ? Math.max(clock.amount + rules.dollarIncrease, least ?? 0) : (least ?? minBid + rules.dollarIncrease);
  for (let y = 0; y < yrs; y++) { seq.push(c); c += rules.dollarIncrease; }
  return seq;
}

const MAX_ROUND = 30;   // the latest round the league's rules can name (cleanRules)
export const overallOf = (r, slot, N, way) => pickNoAt(r, slot, N, way);   // way: {order, reversalRound}; none = a plain snake

/** Value of every overall slot in next year's draft from the players left after keepers (each slot = the average of
 *  the 5 players around the one it would get, as the prototype); a keeper's slot is taken. */
export function pickCurve(ctx, keptSet, effRound, keeperTeam) {
  const { N, T } = ctx, total = N * T;
  const pool = ctx.universe.filter(p => !keptSet.has(p.pid)).sort((a, b) => b.vy1 - a.vy1);
  const occ = new Set(), used = {};
  for (const [pid, r] of effRound) {
    const tid = keeperTeam.get(pid);
    // with two picks in a round, the keeper uses the later one (the team keeps its best open pick)
    const origs = (((ctx.owned[tid] || {})[r]) || []).filter(o => ctx.teamSlot[o]).sort((a, b) => overallOf(r, ctx.teamSlot[b], N, ctx.way) - overallOf(r, ctx.teamSlot[a], N, ctx.way));
    used[tid + ':' + r] = used[tid + ':' + r] || 0;
    const orig = origs[used[tid + ':' + r]++];
    if (orig != null) occ.add(overallOf(r, ctx.teamSlot[orig], N, ctx.way));
  }
  const val = new Array(total + 1).fill(0);
  let k = 0;
  for (let i = 1; i <= total; i++) {
    const rk = k + 1;
    let s = 0, n = 0;
    for (let j = Math.max(1, rk - 2); j <= rk + 2; j++) { s += pool[j - 1] ? pool[j - 1].vy1 : 0; n++; }
    val[i] = s / n;
    if (!occ.has(i)) k++;
  }
  const roundAvg = [0];
  for (let r = 1; r <= T; r++) { let s = 0; for (let i = (r - 1) * N + 1; i <= r * N; i++) s += val[i]; roundAvg[r] = s / N; }
  // (Dec 23, Gemini) a round the draft doesn't have (a waiver add costs a 9th, in a draft of 8): he takes the team's last pick (selectKeepers), so that's the
  // price. It was 0. A round whose picks are all keepers' has its own price above: what the best player left is worth there.
  for (let r = T + 1; r <= MAX_ROUND; r++) roundAvg[r] = roundAvg[T];
  return { pool, val, roundAvg, occ };
}

/** What a pick is worth: its own spot's price once the league's draft order is set (a 1.01 isn't a 1.10), else the average of its round. */
export const pickWorth = (ctx, curve, round, originalTeamId) => {
  const slot = ctx.own && ctx.orderSet ? ctx.teamSlot[originalTeamId] : null;
  return (slot && round <= ctx.T ? curve.val[overallOf(round, slot, ctx.N, ctx.way)] : curve.roundAvg[round]) ?? 0;
};
/** Everybody's place in a full draft, with nobody kept: Map pid -> 1, 2, ... (by next year's value). */
export const fullDraft = ctx => new Map(ctx.universe.filter(p => p.vy1 > 0).sort((a, b) => b.vy1 - a.vy1).map((p, i) => [p.pid, i + 1]));
/** What each round's open picks buy with the expected keepers gone: [{round, full, now, worth, open}]. full: the average place in a full draft of the players that
 *  round takes when nobody is kept; now: of the players it is likely to take here (null when keepers use every pick of it). */
export function pickBuys(ctx, curve) {
  const { N, T } = ctx, place = fullDraft(ctx), out = [];
  let k = 0;
  for (let r = 1; r <= T; r++) {
    const got = [];
    for (let i = (r - 1) * N + 1; i <= r * N; i++) if (!curve.occ.has(i)) { const p = curve.pool[k++]; if (p && place.has(p.pid)) got.push(place.get(p.pid)); }
    out.push({ round: r, full: (r - 0.5) * N + 0.5, now: got.length ? got.reduce((a, x) => a + x, 0) / got.length : null, worth: curve.roundAvg[r], open: got.length });
  }
  return out;
}
/** Auction: what a room pays for everybody on one season's values: the Draft tab's prices (engines/auction.js; in a one-QB league its curve from 176 real auctions).
 *  (Dec 31, J120) Until then a dollar was the pool's whole value over all the money, a straight line. It put 18% of the money on the 12 dearest players of a real
 *  12-team keeper league that puts 27 to 31% there, so a star looked too dear to keep and a middling player worth keeping. */
const roomPrices = (universe, key, state) => {
  const men = universe.filter(p => p[key] > 0 && ['QB', 'RB', 'WR', 'TE'].includes(p.pos)).map(p => ({ id: p.pid, pos: p.pos, value: p[key], name: p.name }));
  const how = { settings: state.settings, teams: state.teams, minBid: state.settings.auction?.minBid ?? 1 }, rows = draftVorp(men, state.settings, state);
  return oneQb(state.settings) ? marketDollars(rows, how) : baseDollars(rows, how);
};
/** Auction: the room once these keepers and what they cost are gone. factor: how much further prices run (the Draft tab's keeper inflation). vpd: what a dollar is worth
 *  in value points: the value above the last player drafted, over the money above the minimum bids. Keepers that cost more than all the money: as if nobody were kept. */
export function openRoom(ctx, kept) {
  const B = ctx.room.y1, { factor, keeperCost, reserves } = keeperInflation(B, [...kept].map(id => ({ id, cost: ctx.seqOf(id)[0] }))), money = B.totalBudget - keeperCost - reserves;
  const left = B.order.filter(id => !kept.has(id)).slice(0, Math.max(0, B.N - kept.size)).map(id => ctx.byId.get(id)?.vy1 || 0).filter(v => v > 0);
  const last = left.length ? Math.min(...left) : 0, over = left.reduce((a, v) => a + v - last, 0);
  return money > 0 && over > 0 && factor > 0 ? { factor, vpd: over / money } : { factor: 1, vpd: ctx.vpd || 0 };
}
/** Auction: what he'd go for with the expected keepers gone (year 'y2': the season after). */
export const goesFor = (pid, ctx, year = 'y1') => { const B = ctx.room[year]; return B.minBid + Math.max(0, (B.base.get(pid) || 0) - B.minBid) * (ctx.factor ?? 1); };
/** Auction: how far down the list, dearest first, each amount of money reaches: [{dollars, full, now}], with nobody kept and with these keepers gone (0: nobody goes for that much). */
export function dollarBuys(ctx, kept, amounts) {
  const men = ctx.room.y1.order.filter(id => ctx.byId.get(id)?.vy1 > 0), at = { ...ctx, factor: 1 }, open = { ...ctx, ...openRoom(ctx, kept) };
  const far = (x, d, ok) => men.reduce((a, id, i) => (ok(id) && goesFor(id, x) >= d ? i + 1 : a), 0);
  return amounts.map(d => ({ dollars: d, full: far(at, d, () => true), now: far(open, d, id => !kept.has(id)) }));
}

/** Surplus over the cost of keeping him next year (S1) and the year after (S2), never below 0. */
export function surplus(p, seq, ctx, curve) {
  if (ctx.auction) {   // what he'd go for less what he costs, at what a dollar is worth: thrown back, he could be bought again for that
    const S = (i, year) => (seq.length > i && ctx.room ? Math.max(0, goesFor(p.pid, ctx, year) - seq[i]) * ctx.vpd : 0);
    return { S1: S(0, 'y1'), S2: S(1, 'y2') };
  }
  const cost = c => curve.roundAvg[c] ?? 0;
  const S1 = seq.length >= 1 ? Math.max(0, p.vy1 - cost(seq[0])) : 0;
  const S2 = seq.length >= 2 ? Math.max(0, p.vy2 - cost(seq[1])) : 0;
  return { S1, S2 };
}

/** Each team's keepers: best keeper score first (locked-in players first, locked-out never), up to K; a snake
 *  keeper whose cost round the team no longer owns moves up to its next earlier owned round (a collision), and isn't
 *  kept if that makes him cost more than he's worth. Overflow = positive-surplus players past K (Keeper crunch). */
export function selectKeepers(ctx, curve) {
  const { K, rules } = ctx;
  const kept = new Set(), effRound = new Map(), keeperTeam = new Map(), notes = new Map(), overflow = new Map();
  for (const team of ctx.teams) {
    const cands = [];
    for (const pid of team.players) {
      const seq = ctx.seqOf(pid), lock = ctx.locks[pid];
      if (!seq.length || lock === 'out') continue;
      const p = ctx.byId.get(pid); if (!p) continue;
      const { S1, S2 } = curve || ctx.auction ? surplus(p, seq, ctx, curve) : { S1: p.vy1, S2: 0 };
      cands.push({ pid, seq, score: S1 + SCORE_Y2 * S2, S1, forced: lock === 'in' });
    }
    cands.sort((a, b) => (b.forced - a.forced) || (b.score - a.score));
    const positives = cands.filter(c => c.forced || c.S1 > 0);
    const avail = {};
    for (const [r, list] of Object.entries(ctx.owned[team.teamId] || {})) avail[r] = list.length;
    let nKept = 0;
    const left = [];
    for (const c of positives) {
      if (nKept >= K) { left.push(c.pid); continue; }
      if (ctx.auction) { nKept++; kept.add(c.pid); keeperTeam.set(c.pid, team.teamId); continue; }
      let r = c.seq[0], bumped = false;
      while (r >= 1 && !(avail[r] > 0)) { r--; bumped = true; }
      if (!legalRound(r, rules)) { notes.set(c.pid, 'No legal pick left to keep him with'); continue; }
      const p = ctx.byId.get(c.pid);
      if (bumped && !c.forced && curve && p.vy1 - curve.roundAvg[r] <= 0) {
        notes.set(c.pid, `Collision: a Rd ${r} cost (bumped from Rd ${c.seq[0]}) is worth more than he is, so not kept`); continue;
      }
      avail[r]--; nKept++;
      kept.add(c.pid); effRound.set(c.pid, r); keeperTeam.set(c.pid, team.teamId);
      if (bumped) notes.set(c.pid, `Collision: bumped from Rd ${c.seq[0]} to Rd ${r}`);
    }
    overflow.set(team.teamId, left);
  }
  return { kept, effRound, keeperTeam, notes, overflow };
}

/** Selection and pick values settle together: keep by value, price the picks from the pool that's left, re-pick
 *  keepers against those prices, three times (the prototype's loop). */
export function solve(ctx) {
  const priced = sel => (ctx.room ? { ...ctx, ...openRoom(ctx, sel.kept) } : ctx);   // an auction: its prices move as its keepers settle, like the picks
  let sel = selectKeepers(ctx, null), at = priced(sel);
  let curve = pickCurve(ctx, sel.kept, sel.effRound, sel.keeperTeam);
  for (let pass = 1; pass <= 3; pass++) {
    sel = selectKeepers(at, curve); at = priced(sel);
    curve = pickCurve(ctx, sel.kept, sel.effRound, sel.keeperTeam);
  }
  const values = new Map();
  for (const team of ctx.teams) for (const pid of team.players) {
    const p = ctx.byId.get(pid); if (!p) continue;
    let seq = ctx.seqOf(pid);
    if (sel.effRound.has(pid)) { const r = sel.effRound.get(pid), next = r + (ctx.rules.roundOffset ?? -1); seq = seq.length >= 2 && legalRound(next, ctx.rules) ? [r, next] : [r]; }
    const { S1, S2 } = surplus(p, seq, at, curve);
    values.set(pid, { S1, S2, score: S1 + SCORE_Y2 * S2, seq });
  }
  return { ...sel, curve, values, vpd: at.vpd, factor: at.factor };
}

/** What each team's keepers are worth over what they cost, now and after a trade (the Trade Calc, for a league renewed and not drafted yet: only keepers are
 *  a team's own then). moves: [{kind: 'player', id, to} | {kind: 'pick', round, originalTeamId, to}]. Kept by the board's own rules: up to K, one pick a round.
 *  The picks' prices stay as they were before the trade. Returns Map teamId -> {before, after, kept: [pid]}, kept = after the trade, best first. */
export function keeperChange(ctx, curve, moves) {
  const c = curve || solve(ctx).curve;
  const worth = x => {
    const sel = selectKeepers(x, c), of = new Map(x.teams.map(t => [t.teamId, { v: 0, kept: [] }]));
    for (const [pid, tid] of sel.keeperTeam) {
      const v = x.auction ? (x.room ? (goesFor(pid, x) - x.seqOf(pid)[0]) * x.vpd : 0) : (x.byId.get(pid)?.vy1 || 0) - (c.roundAvg[sel.effRound.get(pid)] ?? 0), t = of.get(tid);
      t.v += v; t.kept.push([v, pid]);
    }
    return of;
  };
  const men = new Map(moves.filter(m => m.kind === 'player').map(m => [m.id, m.to])), owned = structuredClone(ctx.owned);
  for (const m of moves) if (m.kind === 'pick' && owned[m.to]) {
    for (const t of Object.keys(owned)) { const l = owned[t][m.round] || [], i = l.indexOf(m.originalTeamId); if (i >= 0) l.splice(i, 1); }
    (owned[m.to][m.round] ||= []).push(m.originalTeamId);
  }
  const teams = ctx.teams.map(t => ({ ...t, players: [...t.players.filter(id => !men.has(id)), ...[...men].filter(([, to]) => to === t.teamId).map(([id]) => id)] }));
  // a lock is about the team he's on: somebody unticked there can still be kept by the team that gets him (Jan 2)
  const a = worth(ctx), b = worth({ ...ctx, teams, owned, locks: Object.fromEntries(Object.entries(ctx.locks || {}).filter(([id]) => !men.has(id))) });
  return new Map(ctx.teams.map(t => [t.teamId, { before: a.get(t.teamId).v, after: b.get(t.teamId).v, kept: b.get(t.teamId).kept.sort((x, y) => y[0] - x[0]).map(x => x[1]) }]));
}

/**
 * Build the context from LeagueState. values = values_redraft.json (formats + dynasty), format = the league's
 * FantasyCalc format key, names(id) -> {name, pos}, rules = DEFAULT_RULES overridden, locks = {pid: 'in' | 'out'}.
 */
/** League keeper rules: the defaults with a league's saved edits on top, every number in range (a bad value falls back
 *  to the default). Used by the Keepers tab and the Trade Calc, so both price a keeper the same way. */
export function cleanRules(ruleIn = {}, auction = false) {
  const rules = { ...DEFAULT_RULES, ...(ruleIn || {}) };
  // every number within its range, whatever was typed (Gemini, Dec 19): a bad value falls back to the default
  const clamp = (k, lo, hi) => { const v = Math.round(Number(rules[k])); rules[k] = Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : DEFAULT_RULES[k]; };
  rules.maxKeepYears = Math.min(2, Math.max(1, Number(rules.maxKeepYears) || 2));   // values only reach two years out
  clamp('waiverRound', 1, MAX_ROUND); clamp('minRoundCost', 1, MAX_ROUND); clamp('dollarIncrease', 0, 50); clamp('waiverDollars', 1, 200); clamp('waiverDollarsRB', 1, 200);
  if (rules.K != null) { const k = Math.round(Number(rules.K)); rules.K = Number.isFinite(k) && k >= 1 ? Math.min(10, k) : null; }
  if (!['A', 'B'].includes(rules.firstRoundRule)) rules.firstRoundRule = DEFAULT_RULES.firstRoundRule;
  rules.dropReset = typeof ruleIn?.dropReset === 'boolean' ? ruleIn.dropReset : auction ? DEFAULT_RULES.dropResetAuction : DEFAULT_RULES.dropReset;   // the league's own word, else its kind's default
  return rules;
}

export function buildKeeperCtx({ state, values, format, names = () => null, rules: ruleIn = {}, locks = {} }) {
  const rules = cleanRules(ruleIn, state.draftType === 'auction');
  // (Dec 23, audit) a renewed league keeps for the season FantasyCalc's redraft values are about, so Year 1 is that value as it stands (what the Draft
  // tab prices the same draft with) and Year 2 is the next-season blend
  const own = planningOwnDraft(state), y1 = own ? { r: 1, d: 0 } : VALUE_BLEND.y1, y2 = own ? VALUE_BLEND.y1 : VALUE_BLEND.y2;
  const N = state.settings.numTeams || state.teams.length;
  const T = state.draft?.rounds || 15;
  const auction = state.draftType === 'auction';
  const K = rules.K || state.settings.keeper?.keepersPerTeam || 3;   // 3: the prototype's fallback

  const byId = new Map();
  const add = id => { if (!byId.has(id)) { const n = state.players[id] || names(id) || {}; byId.set(id, { pid: id, name: n.name || id, pos: n.pos || '?', nflTeam: n.nflTeam || '', vr: 0, vd: 0 }); } return byId.get(id); };
  for (const r of values?.formats?.[format] || []) if (r[1] > 0) add(String(r[0])).vr = r[1];
  for (const r of values?.dynasty?.[format] || []) if (r[1] > 0) add(String(r[0])).vd = r[1];
  // next season, one-QB leagues (nextSeason.js). A renewed league's own draft is priced on FantasyCalc's redraft values, as above
  const about = { format, season: planSeason(state), dynasty: !!values?.dynasty?.[format]?.length }, ahead = own ? null : nextSeasonValues([...byId.values()].map(o => ({ id: o.pid, pos: o.pos, vr: o.vr, vd: o.vd })), values?.next, about);
  for (const o of byId.values()) {
    if (!o.vd) o.vd = o.vr;   // no dynasty value: his redraft value stands in (the prototype's fallback)
    // no redraft value (dropped from FantasyCalc's redraft list late in the season, or out injured): his dynasty value
    // stands in for next season, the mirror of the line above, so he isn't cut to 0.4 x dynasty (Gemini, Dec 19; same
    // rule as trade.js). Only for the blend: o.vr stays 0, so an injured player isn't listed as a rental worth selling now
    const vr = o.vr || o.vd;
    o.vy1 = ahead?.get(o.pid) ?? y1.r * vr + y1.d * o.vd;
    o.vy2 = y2.r * vr + y2.d * o.vd;
  }
  const universe = [...byId.values()];
  const teams = state.teams.map(t => {
    const players = [...t.roster, ...t.ir];
    for (const pid of players) add(pid);   // rostered players with no value: listed at 0
    return { teamId: t.teamId, name: t.name, players, wins: t.record.wins, losses: t.record.losses, ties: t.record.ties, pf: t.pf };
  });
  for (const o of byId.values()) { o.vy1 ||= 0; o.vy2 ||= 0; }

  // projected next-draft slot: worst record picks first, ties by fewer points for (the prototype's); this league's own draft: the order it has set
  const order = teams.slice().sort((a, b) => (a.wins - b.wins) || (b.losses - a.losses) || (a.pf - b.pf));
  const teamSlot = {}; order.forEach((t, i) => { teamSlot[t.teamId] = i + 1; });
  const set = own ? Object.entries(state.draft?.slotToTeam || {}) : [], orderSet = set.length === teams.length && new Set(set.map(([, t]) => t)).size === teams.length;
  if (orderSet) for (const [slot, t] of set) teamSlot[t] = Number(slot);
  const standRank = {}; order.slice().reverse().forEach((t, i) => { standRank[t.teamId] = i + 1; });

  // that season's picks: owned[team][round] = [original team ids]
  const nextSeason = planSeason(state), owned = {};
  for (const t of teams) { owned[t.teamId] = {}; for (let r = 1; r <= T; r++) owned[t.teamId][r] = [t.teamId]; }
  for (const tp of state.tradedPicks || []) {
    if (tp.season !== nextSeason || tp.round > T) continue;
    for (const t of teams) { const a = owned[t.teamId][tp.round], ix = a.indexOf(tp.originalTeamId); if (ix >= 0) a.splice(ix, 1); }
    if (owned[tp.ownerTeamId]) owned[tp.ownerTeamId][tp.round].push(tp.originalTeamId);
  }

  // auction: what everybody would go for that season and the one after, with nobody kept
  const room = auction && universe.some(p => p.vy1 > 0) ? { y1: roomPrices(universe, 'vy1', state), y2: roomPrices(universe, 'vy2', state) } : null;

  const hist = pricesOf(state);
  const clocks = new Map(), seqCache = new Map();
  const seqOf = pid => {
    if (seqCache.has(pid)) return seqCache.get(pid);
    let c = clocks.get(pid);
    if (!c) { c = baseClock(pid, hist, rules); clocks.set(pid, c); }
    const s = auction ? dollarSeq(c, c.kept, rules, state.settings.auction?.minBid ?? 1, state.players[pid]?.pos || byId.get(pid)?.pos || '') : costSeq(c.R, c.kept, rules);
    seqCache.set(pid, s); return s;
  };
  const way = { order: state.draft?.order || 'snake', reversalRound: state.draft?.reversalRound || 0 };   // next season's draft is taken to run the way this one does
  const selling = !own && state.currentWeek >= 1 && state.currentWeek <= fantasyWeeks(state.settings).end && teams.some(t => t.wins + t.losses + (t.ties || 0) > 0);   // the season is on and has a result: before that there's no bottom half, after it a rental is worth nothing
  const ctx = { selling, N, T, K, rules, auction, vpd: 0, factor: 1, room, way, byId, universe, teams, teamSlot, standRank, owned, nextSeason, own, basis: ahead && nextBasis(values.next, about), orderSet, clocks, seqOf, locks, hasHistory: !!hist };
  if (room) ctx.vpd = openRoom(ctx, new Set()).vpd;   // a dollar's worth with nobody kept
  return ctx;
}

/** Keeper crunch (teams with more positive-surplus keepers than slots) and rental sellers (bottom-half teams with
 *  valued players who can't be kept), as the prototype's board. */
export function boardLists(ctx, res) {
  const crunch = [], rentals = [];
  for (const t of ctx.teams) {
    const over = res.overflow.get(t.teamId) || [];
    if (over.length) crunch.push({ team: t, players: over });
    if (!ctx.own && ctx.selling !== false && ctx.standRank[t.teamId] > ctx.N / 2) {   // no rentals to sell before the draft: that season is over
      const r = t.players.filter(pid => ctx.seqOf(pid).length === 0 && (ctx.byId.get(pid)?.vr || 0) > 0)
        .sort((a, b) => ctx.byId.get(b).vr - ctx.byId.get(a).vr).slice(0, 3);
      if (r.length) rentals.push({ team: t, players: r });
    }
  }
  return { crunch, rentals };
}
