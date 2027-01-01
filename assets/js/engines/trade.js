// Redraft / keeper trade math (CLAUDE.md §3C).
//
// Player value = a blend of the trade market (FantasyCalc redraft value) and production (rest-of-season VORP under
// the league's own scoring and slots). VORP is put on FantasyCalc's scale first: it's multiplied so the players above
// replacement add up to the same total as the same number of FantasyCalc's top players.
// Next-year assets (keeper mode) are priced from next year's draft market, which is FantasyCalc's redraft values.
import { buildProjections, computeVorp, totalRosterSpots, fantasyWeeks } from './vorp.js?v=ceb150ad';
import { rosLineupPoints } from './lineup.js?v=2f55d2d9';
import { nextSeasonValues } from './nextSeason.js?v=3a0b2eab';
import { DEFAULT_RULES as KEEPER_LEAGUE_RULES, baseClock, pricesOf, keeperMinimum, legalRound, VALUE_BLEND, planSeason, planningOwnDraft, pickWorth, goesFor } from './keeper.js?v=7d983b54';

// Blend weight on the market value (the rest goes to scaled VORP). Chosen as an even split, then backtested Dec 21, 2026
// (2021-2025, FantasyPros' rest-of-season rank standing in for the market; docs/reports/accuracy.md): how well the blend
// ranks the points over replacement players went on to score is flat from 0.25 to 0.75 (0.476, 0.475, 0.470) and lower
// at either end (market alone 0.457, points alone 0.470), so 0.5 stays.
export const W_MARKET = 0.5;
// (owner, Dec 19) The points part covers only the weeks left, so it fades as the season ends: its weight is
// (1 - W_MARKET) x (fantasy weeks left / the league's last fantasy week), linear by judgement. Week 1: the full 0.5;
// Week 15 with Weeks 16-17 left in a Week-17 league: 0.5 x 2/17 = 0.06, so values lean on the market. (Before: a fixed
// 0.5, which stretched two games of points over replacement onto the 0-10,000 scale: Josh Allen ~7,500 against a
// market 4,863, Jaylen Waddle ~580 against 1,165.)
export const pointsWeight = (weeksLeft, lastWeek) => (1 - W_MARKET) * Math.max(0, Math.min(1, lastWeek > 0 ? weeksLeft / lastWeek : 1));

// Future uncertainty discount on next-year picks, auction dollars and keeper surplus: the spec's 15-25% range, with
// the middle (20%) as the default.
export const FUTURE_DISCOUNT = { min: 0.15, max: 0.25, default: 0.2 };
/** The discount to start from: none for the draft of a league that has just been renewed. That one is this season's, so there's no year to wait (Dec 23, Gemini). */
export const futureDiscount = state => (planningOwnDraft(state) ? 0 : FUTURE_DISCOUNT.default);

// Fairness meter bands on the gap between the two sides as a share of the bigger side. 5% = fair, the dynasty site's
// default "Fair" range; 15% (slight edge vs lopsided) is a display band chosen by judgement, not fitted.
export const FAIR_BANDS = { even: 0.05, slight: 0.15 };
// How often the side the calc called ahead really gained more lineup points through Week 14, by the size of the gap (Dec 24): 1,822 player-only trades of Weeks 5-12, 2025 and 2026, public leagues
// (scripts/backtests/season_replay/). 51%, 61% and 67% with the coming week's last projection, 52%, 58% and 66% with none; under 30% both seasons were a coin flip. Words for the page, not a weight.
export const GAP_RECORD = [{ to: 0.3, trades: 660, often: 'only about half the time' }, { to: 0.5, trades: 436, often: 'about 6 times in 10' }, { to: Infinity, trades: 726, often: 'about 2 times in 3' }];
/** The line under the verdict, or null for a fair trade. */
export const gapRecord = gap => (Math.abs(gap) <= FAIR_BANDS.even ? null : GAP_RECORD.find(r => Math.abs(gap) <= r.to));

// Keeper cost defaults, from the spec's own examples ("previous round - 1", "previous price + 5"). The page lets the
// league change them.
export const KEEPER_RULE_DEFAULT = { roundOffset: -1, dollarIncrease: 5 };

/** FantasyCalc format key for a league: superflex if any slot past a QB slot can start a QB, or two QB slots;
 *  PPR 0 / 0.5 / 1, whichever is nearest the league's points per catch. FantasyCalc values are cached at 12 teams. */
export function marketFormat(settings) {
  const qbStarts = settings.starterSlots.filter(s => s.eligible.includes('QB')).reduce((a, s) => a + s.count, 0);
  const sf = qbStarts >= 2;
  const rec = Number(settings.scoring.rec || 0);
  const ppr = [0, 0.5, 1].reduce((b, x) => (Math.abs(x - rec) < Math.abs(b - rec) ? x : b), 1);
  return `${sf ? 'sf' : '1qb'}-ppr${ppr === 0.5 ? '05' : ppr}`;
}

/**
 * The single player value table. Inputs: ros (projections_ros.json), values (values_redraft.json), names
 * (id -> {name, pos, nflTeam}), settings, state (optional; gives K/DST from league starts and roster owners).
 * Every value is a finite number: a player with neither a market value nor a projection isn't in the table.
 */
export function buildValueTable({ ros, values, names = () => null, settings, state = null, kdst = null, news = null, clock = null }) {
  const proj = buildProjections({ ros, settings, state, nflTeamOf: id => names(id)?.nflTeam || '', posOf: id => names(id)?.pos || '', noTeam: id => names(id)?.nflTeam === '', kdst, news, clock });
  const v = computeVorp(proj, settings);
  const fmt = marketFormat(settings);
  const market = new Map();
  for (const r of values?.formats?.[fmt] || []) if (Number.isFinite(r[1]) && r[1] > 0) market.set(String(r[0]), { value: r[1], trend: Number.isFinite(r[2]) ? r[2] : 0 });

  // scale VORP onto the market's scale
  const pos = Object.values(v.vorp).filter(x => x > 0).sort((a, b) => b - a);
  const top = [...market.values()].map(m => m.value).sort((a, b) => b - a).slice(0, pos.length);
  const vorpSum = pos.reduce((a, x) => a + x, 0), mktSum = top.reduce((a, x) => a + x, 0);
  // no market data: put the best player at 10,000, FantasyCalc's usual top value
  const k = vorpSum > 0 ? (mktSum > 0 ? mktSum / vorpSum : 10000 / pos[0]) : 0;

  const owner = new Map();
  for (const t of state?.teams || []) for (const id of [...t.roster, ...t.ir]) owner.set(id, t.teamId);

  // (Dec 31) after Weeks 1 to 3 the values stay the market's alone, as when there were no projections yet: how much the early ones should count in a trade hasn't been tested
  const wP = proj.early ? 0 : pointsWeight(proj.weeks?.length ?? 0, fantasyWeeks(settings).end);
  // next season (keeper leagues): the Keepers tab's next-year value: engines/nextSeason.js in one-QB leagues, else VALUE_BLEND.y1 of FantasyCalc redraft
  // and dynasty (a missing dynasty value: the redraft one stands in, as there); used for keeper surplus and next year's picks
  const nextYear = new Map();
  const dyn = new Map((values?.dynasty?.[fmt] || []).filter(r => r[1] > 0).map(r => [String(r[0]), r[1]]));
  for (const [id, m] of market) nextYear.set(id, VALUE_BLEND.y1.r * m.value + VALUE_BLEND.y1.d * (dyn.get(id) ?? m.value));
  for (const [id, d] of dyn) if (!nextYear.has(id)) nextYear.set(id, d);   // dynasty only (e.g. injured now): his dynasty value
  const ahead = nextSeasonValues([...nextYear.keys()].map(id => ({ id, pos: (state?.players?.[id] || names(id))?.pos, vr: market.get(id)?.value || 0, vd: dyn.get(id) || 0 })), values?.next,
    { format: fmt, season: state && !planningOwnDraft(state) ? planSeason(state) : null, dynasty: dyn.size > 0 });
  if (ahead) for (const [id, v] of ahead) nextYear.set(id, v);

  // dynasty-only players (no redraft value now, e.g. injured) are in the table too, so the Trade Calc can trade them
  const ids = new Set([...Object.keys(proj.players), ...market.keys(), ...dyn.keys()]);
  const rows = [];
  for (const id of ids) {
    const p0 = proj.players[id], p = p0?.weekOnly ? null : p0, m = market.get(id);   // weekOnly (vorp.js): he's in the table, valued as he was without a projection
    const info = state?.players?.[id] || names(id), today = names(id) || info;
    const posn = p0?.pos || info?.pos;
    if (!posn) continue;
    const scaled = p ? Math.max(0, v.vorp[id]) * k : null;
    // This season's value (Gemini, Dec 19): market + the faded points part. A QB-TE with no redraft value but a dynasty
    // value uses that as his market stand-in (so two games of points aren't his whole value late in the season); with
    // no projection either (out for now) he has no value this season, and his next season shows as keeper surplus.
    // No market value at all (K / D/ST, which FantasyCalc doesn't price, and any player off both FantasyCalc lists):
    // the market part counts as 0, as the trade market prices them (owner, Dec 19: kickers and defenses sit on waivers),
    // so the value is the points part alone at its own weight: wP x scaled. Still VORP-only (the spec's fallback), with
    // no new constant: half the scaled points in Week 1, fading to about 6% with two weeks left.
    const d = dyn.get(id), skill = ['QB', 'RB', 'WR', 'TE'].includes(p?.pos || info?.pos);
    const mv = m ? m.value : (skill && d && !proj.early ? d : null);
    // (with no market file at all, e.g. FantasyCalc down, there's nothing to weigh against: points alone, full scale. Not before Week 4: the early points count for
    // nothing in a trade value, so there are no values then, as the page says; Fable, Dec 31)
    const value = market.size === 0 ? (proj.early ? 0 : scaled ?? 0) : mv != null && p ? (1 - wP) * mv + wP * scaled : mv != null ? (m ? m.value : 0) : wP * scaled;
    rows.push({
      id, name: info?.name || id, pos: posn,
      nflTeam: today ? today.nflTeam || '' : p?.nflTeam || '',   // (Dec 24, tab audit) the team he's on today, '' = none: it was the last one he played for, so 50 players had the wrong team beside their name
      value: round1(value), market: m?.value ?? null, trend: m?.trend ?? null,
      vorp: p ? v.vorp[id] : null, scaledVorp: scaled, ros: p?.ros ?? null, ppg: p?.ppg ?? null, source: p?.source || 'market',
      range: p?.range || null, owner: owner.get(id) || null,
      faded: market.size > 0 && mv == null,   // no market value: his points part alone, which already fades with the weeks left (a keeper league's seasonLeft isn't counted on top)
      nowTeam: info?.nflTeam || p?.nflTeam || ''   // his team on Sleeper's player list today (the projection's can be the last one he played for): which game locks him
    });
  }
  rows.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
  const posRank = {};
  rows.forEach((r, i) => { r.rank = i + 1; r.posRank = (posRank[r.pos] = (posRank[r.pos] || 0) + 1); });
  return { rows, byId: new Map(rows.map(r => [r.id, r])), proj, vorp: v, format: fmt, scale: k, market, nextYear, pointsWeight: wP };
}

/** Tiers: a new tier starts where the drop from the player above is bigger than the mean drop plus one standard
 *  deviation among the top `n` (a plain statistical cut, no hand-set size). */
export function tiers(rows, n = 200) {
  const top = rows.slice(0, n), gaps = top.slice(1).map((r, i) => top[i].value - r.value);
  const mean = gaps.reduce((a, x) => a + x, 0) / (gaps.length || 1);
  const sd = Math.sqrt(gaps.reduce((a, x) => a + (x - mean) ** 2, 0) / (gaps.length || 1));
  let t = 1;
  return rows.map((r, i) => { if (i > 0 && i < n && rows[i - 1].value - r.value > mean + sd) t++; return i >= n ? null : t; });
}

// ---------- next-year assets (keeper mode) ----------

/** Next year's draft market: next-year values (the Keepers tab's blend), best first; FantasyCalc redraft alone when
 *  the table has none. */
export const nextYearValues = table => [...(table.nextYear?.size ? table.nextYear.values() : [...table.market.values()].map(m => m.value))].sort((a, b) => b - a);

const at = (vals, rank) => {
  // value of the player at a (possibly fractional) overall rank, 1-based; past the list it's 0
  const lo = Math.floor(rank), hi = Math.ceil(rank), a = vals[lo - 1] ?? 0, b = vals[hi - 1] ?? 0;
  return a + (b - a) * (rank - lo);
};

// (Dec 23, audit) With a league synced, picks are priced by the Keepers tab's own curve (keeper.js pickCurve: the players left once the keepers it expects
// are gone), not by the shift below. The shift takes the best numTeams x keepersPerTeam players off the board, as if they were the ones kept; in real leagues
// most of them go back in (Round 1 picks that can't be kept, players out of years, cheap late-round keepers), so a 1st was priced at under half of what the
// Keepers tab says. In 83 real 2026 Sleeper keeper drafts a first-round pick bought the 10th player by ADP (median); the shift says the 30th.
/** Overall rank a next-year pick lands on with no league to go by: keepers come off the board first, so every pick shifts down by
 *  numTeams x keepersPerTeam. slot = the pick's place in its round (1..numTeams); unknown next year, so the page
 *  uses the middle of the round unless told otherwise. */
export const pickRank = (round, slot, numTeams, keepersPerTeam) => (round - 1) * numTeams + slot + numTeams * keepersPerTeam;

export function pickValue({ round, slot, numTeams, keepersPerTeam, vals, discount = FUTURE_DISCOUNT.default }) {
  return at(vals, pickRank(round, slot, numTeams, keepersPerTeam)) * (1 - discount);
}

/** Market value of one auction dollar: the draftable pool's market value spread over every team's budget. */
export function valuePerDollar({ vals, settings, state }) {
  const n = settings.numTeams * totalRosterSpots(settings);
  const budget = state?.teams?.length ? state.teams.reduce((a, t) => a + (t.auctionBudget || 0), 0) : settings.numTeams * (settings.auction?.budget || 200);
  return budget > 0 ? vals.slice(0, n).reduce((a, x) => a + x, 0) / budget : 0;
}

export const dollarValue = ({ dollars, vpd, discount = FUTURE_DISCOUNT.default }) => dollars * vpd * (1 - discount);

/** Who owns each pick of the next draft (keeper.js planSeason): every team owns its own unless traded (state.tradedPicks). */
export function nextYearPicks(state, rounds) {
  const season = planSeason(state), out = [];
  for (const t of state.teams) for (let r = 1; r <= rounds; r++) {
    const tr = state.tradedPicks.find(p => p.season === season && p.round === r && p.originalTeamId === t.teamId);
    out.push({ season, round: r, originalTeamId: t.teamId, ownerTeamId: tr ? tr.ownerTeamId : t.teamId });
  }
  return out;
}

/** A player's keeper cost for next season. The Trade Calc's own setting decides the step (rule.roundOffset, default one
 *  round earlier; rule.dollarIncrease, default +$5); the rest is the Keepers tab's league rules (engines/keeper.js
 *  DEFAULT_RULES: the owner's two keeper leagues, Dec 19): a snake keeper never costs later than round minRoundCost (9),
 *  an undrafted (waiver) player counts as drafted in waiverRound (10), so he costs a 9th; Round 1 draftees can't be kept;
 *  in an auction nobody costs less than waiverDollars ($15; an RB waiverDollarsRB, $20), and a waiver add costs that; a player already kept maxKeepYears
 *  times can't be kept again (keeper history, where the league has it). keepable false = no keeper value. pos: his position, for one on nobody's roster (the
 *  league's own player list may not have him; a back was charged $15). */
export function keeperCost({ id, state, rule = KEEPER_RULE_DEFAULT, auction, rules = KEEPER_LEAGUE_RULES, pos = null }) {
  const clock = baseClock(id, pricesOf(state), rules);
  const drafted = clock.source !== 'waiver' && clock.source !== 'reset';   // a dropped and re-added player counts as a waiver add
  const yearsLeft = clock.kept < rules.maxKeepYears;
  if (auction) {
    const least = keeperMinimum(rules, pos || state?.players?.[id]?.pos || '') ?? 0;
    const cost = drafted && clock.amount != null ? Math.max(clock.amount + rule.dollarIncrease, least) : least;
    return { costType: 'dollars', cost, drafted, keepable: yearsLeft };
  }
  const cost = Math.max(1, Math.min(clock.R + rule.roundOffset, rules.minRoundCost));
  return { costType: 'round', cost, drafted, keepable: yearsLeft && legalRound(clock.R + rule.roundOffset, rules) };
}

/** Keeper surplus: next year's market value minus what keeping him costs, discounted for the year's wait; never below
 *  zero (a player who costs more than he's worth just isn't kept). plan: the Keepers tab's {ctx, curve} for this league (see pickRank), if there is one:
 *  then his value and the price of his round are that tab's; in an auction it's what he'd go for (goes) less what he costs, at that tab's worth of a dollar. */
export function keeperSurplus({ id, table, state, settings, vals, vpd, rule, rules, discount = FUTURE_DISCOUNT.default, slot, plan = null }) {
  const m = plan?.ctx.byId.get(id)?.vy1 ?? table.nextYear?.get(id) ?? table.market.get(id)?.value ?? 0;   // next season's value (the Keepers tab's blend)
  const auction = (state?.draftType || 'snake') === 'auction';
  const c = keeperCost({ id, state, rule, auction, pos: table.byId?.get(id)?.pos, ...(rules ? { rules } : {}) });
  if (auction && plan?.ctx.room) { const goes = goesFor(id, plan.ctx), v = plan.ctx.vpd; return { ...c, goes, value: c.keepable === false ? 0 : Math.max(0, goes - c.cost) * v * (1 - discount), costValue: c.cost * v }; }
  const n = settings.numTeams, k = settings.keeper?.keepersPerTeam || 0;
  const costValue = auction ? c.cost * vpd : plan ? plan.curve.roundAvg[c.cost] ?? 0 : at(vals, pickRank(c.cost, slot ?? (n + 1) / 2, n, k));
  return { ...c, value: c.keepable === false ? 0 : Math.max(0, m - costValue) * (1 - discount), costValue };
}

/** The Trade Calc's keeper badge text for a keeperSurplus result. goes: the round he'd go in in a full draft, nobody kept (0: past its last round; null: not said). now: the round he'd cost the
 *  team that has him today, when its own pick of his round is gone or another keeper uses it (the Keepers tab's `effRound`); the value beside it is at his own round, what he'd cost a team with that pick. */
export function keeperBadge(ks, aOrd = n => `Rd ${n}`, goes = null, now = null) {   // aOrd: "a 9th" / "an 8th"
  if (ks.keepable === false) return "keeper: can't be kept";
  const where = ks.costType === 'dollars' ? (ks.goes == null ? '' : `, goes for about $${Math.round(ks.goes)}`) : goes == null ? '' : goes ? `, goes in ${aOrd(goes).replace(/^an? /, 'the ')} of a full draft` : ', undrafted in a full draft';
  return `keeper ${ks.value > 0 ? `+${Math.round(ks.value).toLocaleString()}` : '+0'} · costs ${ks.costType === 'dollars' ? `$${ks.cost}` : aOrd(ks.cost)}${now && ks.costType !== 'dollars' && now !== ks.cost ? ` (${aOrd(now)} where he is now)` : ''}${where}`;
}

// ---------- evaluating a trade ----------

/** The league as it is once its draft has been held somewhere else than on Sleeper or ESPN, which goes on calling it still to come: the plan is for next
 *  season's keepers, and a player counts with his season again. */
export const draftedElsewhere = state => ({ ...state, draft: { ...state.draft, status: 'complete' } });

/** How much of the fantasy season is still to be played, this week counted: 1 before it starts, 0 once it's over. In a keeper league a player's season counts by it (ctx.season), because
 *  next season's picks bring a whole one. (Dec 31, 2026, J123: over 78 weeks of 2020-2025 the 100 best players brought, from the week on, 1.05 times that share of what picks of the same price
 *  bring over a season: 0.93 in Week 1, 1.04 in Week 10, 1.15 in Week 14; scripts/backtests/pick_season/. Until then he counted whole all year. The picks' discount for the year's wait comes on top of
 *  this and isn't part of that test.) */
export const seasonLeft = (table, settings) => { const end = fantasyWeeks(settings).end; return end > 0 ? Math.max(0, Math.min(1, (table.proj?.weeks?.length ?? 0) / end)) : 1; };

/** items: [{kind: 'player', id} | {kind: 'pick', round, slot?, originalTeamId} | {kind: 'dollars', amount}] */
export function itemValue(item, ctx) {
  const { table, settings, discount, keeper, vals, vpd, rule, state, plan = null } = ctx;
  const n = settings.numTeams, k = settings.keeper?.keepersPerTeam || 0;
  if (item.kind === 'pick' && plan) return pickWorth(plan.ctx, plan.curve, item.round, item.originalTeamId) * (1 - (discount ?? FUTURE_DISCOUNT.default));   // its own spot once the order is set; before, its round's average
  if (item.kind === 'pick') return pickValue({ round: item.round, slot: item.slot ?? (n + 1) / 2, numTeams: n, keepersPerTeam: k, vals, discount });
  if (item.kind === 'dollars') return dollarValue({ dollars: item.amount, vpd: plan?.ctx.vpd ?? vpd, discount });
  const r = table.byId.get(item.id);
  // the league is renewed and hasn't drafted (ctx.unkept): he's a team's own only if he's kept, so his season isn't theirs to trade and only what keeping him
  // saves counts (January list item 1; before Dec 31 a man nobody can keep showed his whole season, 10,374 for the best back)
  const base = r && !(keeper && ctx.unkept) ? r.value * (r.faded ? 1 : ctx.season ?? 1) : 0;
  return keeper ? base + keeperSurplus({ id: item.id, table, state, settings, vals, vpd, rule, rules: ctx.rules, discount, plan }).value : base;
}

// ---------- the value adjustment (ported from dynasty-trade-calc, read-only source, commit e9be521) ----------
// Two good players shouldn't automatically beat one great one: the side giving up the best single piece gets a
// credit. Same curve as the dynasty site (KeepTradeCut's structure, constants fitted there to KTC's live calculator,
// its NUMBERS.md N78):  raw(p) = p (d + a (p/t)^1.3 + c (p/(v+2000))^1.28), t = best asset in the trade, v = best
// asset overall. The other side would need an extra asset X whose raw adjustment closes the gap; the credit is sized
// to X and scaled by the strength.
// Strength default 0.15: the dynasty site's setting for FantasyCalc values, which already price studs; its Lab 62
// backtest on real uneven trades put FantasyCalc's best fit at x0.15 (95% interval 0.15-0.25, 120-day values). This
// site's values are half FantasyCalc and half VORP, and VORP already gives depth near replacement little credit, so
// the FantasyCalc setting is the starting point; the page has a slider (0 = off).
export const ADJ = { d: 0.09356, a: 0.27519, c: 0.07029, defaultStrength: 0.15 };
function rawAdj(p, t, v) {
  if (!(p > 0)) return 0;
  return p * (ADJ.d + ADJ.a * Math.pow(p / t, 1.3) + ADJ.c * Math.pow(p / (v + 2000), 1.28));
}
export function valueAdjustment(aVals, bVals, strength, vmax) {
  const va = aVals.filter(v => v > 0), vb = bVals.filter(v => v > 0);
  const rawA = va.reduce((s, v) => s + v, 0), rawB = vb.reduce((s, v) => s + v, 0);
  const k = Math.max(0, strength ?? ADJ.defaultStrength);
  let adjA = 0, adjB = 0;
  if (va.length && vb.length && k > 0) {
    const t = Math.max(...va, ...vb), v = Math.max(vmax || t, t);
    const rA = va.reduce((s, p) => s + rawAdj(p, t, v), 0), rB = vb.reduce((s, p) => s + rawAdj(p, t, v), 0);
    const diff = Math.abs(rA - rB);
    let needX = 0;
    if (diff > 0.5) {   // the value X whose raw adjustment equals the gap (bisection)
      let lo = 0, hi = 2 * v;
      for (let j = 0; j < 20 && rawAdj(hi, Math.max(t, hi), Math.max(v, hi)) < diff; j++) hi *= 2;
      for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (rawAdj(m, Math.max(t, m), Math.max(v, m)) < diff) lo = m; else hi = m; }
      needX = lo;
    }
    const studA = Math.max(...va) >= Math.max(...vb);
    const rS = studA ? rA : rB, rO = studA ? rB : rA, rawS = studA ? rawA : rawB, rawO = studA ? rawB : rawA;
    const signed = rawO - rawS + (rS >= rO ? needX : -needX);
    const toStud = Math.max(0, signed) * k, toOther = Math.max(0, -signed) * k;
    if (studA) { adjA = toStud; adjB = toOther; } else { adjB = toStud; adjA = toOther; }
  }
  return { rawA, rawB, adjA, adjB };
}

/** What to say when neither side adds up to anything, or null: "Fair" would call any trade level when no value is known (Fable, Dec 31: no market file before Week 4). */
export const nothingCounts = (e, unkept) => e.totalA || e.totalB ? null : unkept ? 'Neither side gets anything that counts: nobody here would be kept.' : 'No verdict: nobody in this trade has a value here.';

export function evaluateTrade(sideA, sideB, ctx) {
  const a = sideA.map(i => itemValue(i, ctx)), b = sideB.map(i => itemValue(i, ctx));
  const adj = valueAdjustment(a, b, ctx.strength, (ctx.table?.rows?.[0]?.value ?? 0) * (ctx.season ?? 1));
  const rawA = a.reduce((x, y) => x + y, 0), rawB = b.reduce((x, y) => x + y, 0);
  const A = rawA + adj.adjA, B = rawB + adj.adjB;
  const gap = Math.max(A, B) > 0 ? (A - B) / Math.max(A, B) : 0;
  const band = Math.abs(gap) <= FAIR_BANDS.even ? 'even' : Math.abs(gap) <= FAIR_BANDS.slight ? 'slight' : 'lopsided';
  return { a, b, rawA, rawB, adjA: adj.adjA, adjB: adj.adjB, totalA: A, totalB: B, gap, band, favors: band === 'even' ? null : (A > B ? 'A' : 'B'), toEven: Math.abs(A - B) };
}

/** What a trade does to a team's projected starting lineup for the rest of the fantasy season (points). */
export function lineupImpact({ team, give, get, table, settings, now = null }) {   // now: the week in progress for this team (lineup.js teamWeek)
  const ids = [...team.roster, ...team.ir];
  const { total: before, unread } = rosLineupPoints(ids, table.proj, settings.starterSlots, now);   // unread: starters who have played, points not read (left out of both)
  const after = rosLineupPoints([...ids.filter(x => !give.includes(x)), ...get], table.proj, settings.starterSlots, now).total;
  return { before, after, change: after - before, unread };
}

const round1 = x => Math.round(x * 10) / 10;
