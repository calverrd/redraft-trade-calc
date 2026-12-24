// Keepers tab engine: ported from the owner's keeper prototype (legacy/keeper.html, its ENGINE: baseClock, costSeq,
// applyOverride's rules, pickCurve, surplus, selectKeepers, solve), adapted to LeagueState and this site's cached
// values. Snake keeper leagues use the prototype's round-cost clock; auction keeper leagues price keepers in dollars.
//
// Player value next year (vy1) and the year after (vy2), as in the prototype: blends of FantasyCalc redraft (vr) and
// dynasty (vd) values, vy1 = 0.6 vr + 0.4 vd, vy2 = 0.35 vr + 0.65 vd (the prototype's weights, set by judgement there;
// not fitted). Keeper surplus = his value minus what keeping him costs; keeper score = Yr+1 surplus + 1/2 Yr+2 surplus.

export const DEFAULT_RULES = {
  // the prototype's defaults: the owner's own keeper league
  K: null,              // keepers per team; null = the league's setting
  maxKeepYears: 2,      // a player can be kept this many times
  minRoundCost: 9,      // a keeper never costs a later round than this (round 10+ picks and waiver adds cost this round)
  waiverRound: 10,      // undrafted players count as drafted in this round
  firstRoundRule: 'B',  // A: no keeper can cost a 1st; B: only Round 1 draftees can't be kept (cost would be round 0)
  dropReset: true,      // a drafted player dropped and picked up again costs like a waiver add
  dollarIncrease: 5,    // auction leagues: a kept player costs his price plus this (the spec's example; owner's auction league, Dec 19)
  // auction leagues: what an undrafted (waiver) player costs to keep his first year, then + dollarIncrease a year.
  // The owner's auction keeper league (Dec 19): $15 at every position except RB, $20 for an RB
  waiverDollars: 15,
  waiverDollarsRB: 20
};
export const VALUE_BLEND = { y1: { r: 0.6, d: 0.4 }, y2: { r: 0.35, d: 0.65 } };
export const SCORE_Y2 = 0.5;   // keeper score = S1 + 0.5 S2 (the prototype's)

/** Is the draft being planned for this league's own, still to come? (Dec 23, audit) True from the day a league is renewed for the next season until it
 *  drafts, which is when keepers are picked; the plan used to be for the season after that one. Past Week 1 a draft that never ran on the platform
 *  (held somewhere else) is behind the league, so the next one is next season's. */
export const planningOwnDraft = state => !!state && state.draft?.status !== 'complete' && (state.currentWeek || 0) <= 1;
/** The season whose keepers and picks are being planned. */
export const planSeason = state => state.season + (planningOwnDraft(state) ? 0 : 1);

export const legalRound = (c, rules) => c >= 1 && !(c === 1 && rules.firstRoundRule === 'A');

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
  let c = Math.min(R - 1, rules.minRoundCost);
  for (let y = 0; y < yrs; y++) { if (!legalRound(c, rules)) break; seq.push(c); c -= 1; }
  return seq;
}

/** Auction: dollars [price + inc, price + 2 inc, ...]; an undrafted player starts from the minimum bid. */
export function dollarSeq(clock, kept, rules, minBid, pos = '') {
  const yrs = Math.max(0, rules.maxKeepYears - kept), seq = [];
  // a drafted player: his price + the increase; a waiver add (or a dropped and re-added player): the league's waiver
  // keeper price, RBs their own (rules without one, e.g. older saved rules: the minimum bid + the increase, as before)
  const wv = pos === 'RB' ? rules.waiverDollarsRB : rules.waiverDollars;
  let c = clock.amount != null && clock.source !== 'reset' ? clock.amount + rules.dollarIncrease : (Number.isFinite(wv) ? wv : minBid + rules.dollarIncrease);
  for (let y = 0; y < yrs; y++) { seq.push(c); c += rules.dollarIncrease; }
  return seq;
}

const MAX_ROUND = 30;   // the latest round the league's rules can name (cleanRules)
export const overallOf = (r, slot, N) => (r - 1) * N + (r % 2 === 1 ? slot : N + 1 - slot);

/** Value of every overall slot in next year's draft from the players left after keepers (each slot = the average of
 *  the 5 players around the one it would get, as the prototype); a keeper's slot is taken. */
export function pickCurve(ctx, keptSet, effRound, keeperTeam) {
  const { N, T } = ctx, total = N * T;
  const pool = ctx.universe.filter(p => !keptSet.has(p.pid)).sort((a, b) => b.vy1 - a.vy1);
  const occ = new Set(), used = {};
  for (const [pid, r] of effRound) {
    const tid = keeperTeam.get(pid);
    // with two picks in a round, the keeper uses the later one (the team keeps its best open pick)
    const origs = (((ctx.owned[tid] || {})[r]) || []).filter(o => ctx.teamSlot[o]).sort((a, b) => overallOf(r, ctx.teamSlot[b], N) - overallOf(r, ctx.teamSlot[a], N));
    used[tid + ':' + r] = used[tid + ':' + r] || 0;
    const orig = origs[used[tid + ':' + r]++];
    if (orig != null) occ.add(overallOf(r, ctx.teamSlot[orig], N));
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

/** Surplus over the cost of keeping him next year (S1) and the year after (S2), never below 0. */
export function surplus(p, seq, ctx, curve) {
  const cost = (c, vyear) => (ctx.auction ? c * ctx.vpd : curve.roundAvg[c] ?? 0);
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
  let sel = selectKeepers(ctx, null);
  let curve = pickCurve(ctx, sel.kept, sel.effRound, sel.keeperTeam);
  for (let pass = 1; pass <= 3; pass++) {
    sel = selectKeepers(ctx, curve);
    curve = pickCurve(ctx, sel.kept, sel.effRound, sel.keeperTeam);
  }
  const values = new Map();
  for (const team of ctx.teams) for (const pid of team.players) {
    const p = ctx.byId.get(pid); if (!p) continue;
    let seq = ctx.seqOf(pid);
    if (sel.effRound.has(pid)) { const r = sel.effRound.get(pid); seq = seq.length >= 2 && legalRound(r - 1, ctx.rules) ? [r, r - 1] : [r]; }
    const { S1, S2 } = surplus(p, seq, ctx, curve);
    values.set(pid, { S1, S2, score: S1 + SCORE_Y2 * S2, seq });
  }
  return { ...sel, curve, values };
}

/**
 * Build the context from LeagueState. values = values_redraft.json (formats + dynasty), format = the league's
 * FantasyCalc format key, names(id) -> {name, pos}, rules = DEFAULT_RULES overridden, locks = {pid: 'in' | 'out'}.
 */
/** League keeper rules: the defaults with a league's saved edits on top, every number in range (a bad value falls back
 *  to the default). Used by the Keepers tab and the Trade Calc, so both price a keeper the same way. */
export function cleanRules(ruleIn = {}) {
  const rules = { ...DEFAULT_RULES, ...(ruleIn || {}) };
  // every number within its range, whatever was typed (Gemini, Dec 19): a bad value falls back to the default
  const clamp = (k, lo, hi) => { const v = Math.round(Number(rules[k])); rules[k] = Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : DEFAULT_RULES[k]; };
  rules.maxKeepYears = Math.min(2, Math.max(1, Number(rules.maxKeepYears) || 2));   // values only reach two years out
  clamp('waiverRound', 1, MAX_ROUND); clamp('minRoundCost', 1, MAX_ROUND); clamp('dollarIncrease', 0, 50); clamp('waiverDollars', 1, 200); clamp('waiverDollarsRB', 1, 200);
  if (rules.K != null) { const k = Math.round(Number(rules.K)); rules.K = Number.isFinite(k) && k >= 1 ? Math.min(10, k) : null; }
  if (!['A', 'B'].includes(rules.firstRoundRule)) rules.firstRoundRule = DEFAULT_RULES.firstRoundRule;
  rules.dropReset = rules.dropReset !== false;
  return rules;
}

export function buildKeeperCtx({ state, values, format, names = () => null, rules: ruleIn = {}, locks = {} }) {
  const rules = cleanRules(ruleIn);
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
  for (const o of byId.values()) {
    if (!o.vd) o.vd = o.vr;   // no dynasty value: his redraft value stands in (the prototype's fallback)
    // no redraft value (dropped from FantasyCalc's redraft list late in the season, or out injured): his dynasty value
    // stands in for next season, the mirror of the line above, so he isn't cut to 0.4 x dynasty (Gemini, Dec 19; same
    // rule as trade.js). Only for the blend: o.vr stays 0, so an injured player isn't listed as a rental worth selling now
    const vr = o.vr || o.vd;
    o.vy1 = y1.r * vr + y1.d * o.vd;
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

  // auction: value per dollar = the draftable pool's next-year value over every team's budget
  const pool = N * (state.settings.starterSlots.reduce((a, s) => a + s.count, 0) + (state.settings.benchSlots || 0));
  const budget = state.teams.reduce((a, t) => a + (t.auctionBudget || 0), 0) || N * (state.settings.auction?.budget || 200);
  const vpd = auction && budget > 0 ? universe.map(p => p.vy1).sort((a, b) => b - a).slice(0, pool).reduce((a, x) => a + x, 0) / budget : 0;

  const hist = state.keeperHistory || null;
  const clocks = new Map(), seqCache = new Map();
  const seqOf = pid => {
    if (seqCache.has(pid)) return seqCache.get(pid);
    let c = clocks.get(pid);
    if (!c) { c = baseClock(pid, hist, rules); clocks.set(pid, c); }
    const s = auction ? dollarSeq(c, c.kept, rules, state.settings.auction?.minBid ?? 1, state.players[pid]?.pos || '') : costSeq(c.R, c.kept, rules);
    seqCache.set(pid, s); return s;
  };
  return { N, T, K, rules, auction, vpd, byId, universe, teams, teamSlot, standRank, owned, nextSeason, own, orderSet, clocks, seqOf, locks, hasHistory: !!hist };
}

/** Keeper crunch (teams with more positive-surplus keepers than slots) and rental sellers (bottom-half teams with
 *  valued players who can't be kept), as the prototype's board. */
export function boardLists(ctx, res) {
  const crunch = [], rentals = [];
  for (const t of ctx.teams) {
    const over = res.overflow.get(t.teamId) || [];
    if (over.length) crunch.push({ team: t, players: over });
    if (!ctx.own && ctx.standRank[t.teamId] > ctx.N / 2) {   // no rentals to sell before the draft: that season is over
      const r = t.players.filter(pid => ctx.seqOf(pid).length === 0 && (ctx.byId.get(pid)?.vr || 0) > 0)
        .sort((a, b) => ctx.byId.get(b).vr - ctx.byId.get(a).vr).slice(0, 3);
      if (r.length) rentals.push({ team: t, players: r });
    }
  }
  return { crunch, rentals };
}
