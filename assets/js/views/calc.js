// Trade Calc: Redraft / Keeper evaluator. Redraft: players only. Keeper: adds keeper surplus, and next year's picks
// (snake) or auction dollars (auction), discounted for the year's wait. Verdict after the value adjustment; with a
// synced league, what the trade does to each team's projected starting lineup for the rest of the season.
import { h, ACC, warnings, searchKey } from './dom.js?v=f1d33c6b';
import { getModel, fmt, teamName, myTeam } from '../model.js?v=6b0cd072';
import { FINDER, bestSwap, inPlaceOf, mustDrop, openDollars, openPicks, pickDeals, bestDeals } from '../engines/finder.js?v=e94c3e74';
import { oneQb } from '../engines/auction.js?v=464f5b72';
import { countedWeeks } from '../engines/lineup.js?v=2f55d2d9';
import { cleanRules, buildKeeperCtx, solve, planSeason, planningOwnDraft, keeperChange, fullDraft, pickBuys, dollarBuys, overallOf, priceFaults } from '../engines/keeper.js?v=758be89b';
import { deadlinePassed, tradeWindow, tradeOdds, pctTxt } from '../engines/leagueMath.js?v=576c78b8';
import { savedKeeperRules, savedKeeperLocks, leagueNow, saveElsewhere } from './keepers.js?v=506f23a1';
import { marketFormat, evaluateTrade, nothingCounts, itemValue, keeperSurplus, keeperBadge, nextYearPicks, nextYearValues, valuePerDollar, lineupImpact, gapRecord, seasonLeft, FUTURE_DISCOUNT, futureDiscount, KEEPER_RULE_DEFAULT, ADJ, FAIR_BANDS } from '../engines/trade.js?v=2f98b863';

const ord = n => `${n}${['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : (n % 10 < 4 ? n % 10 : 0)] || 'th'}`;
const aOrd = n => `${[8, 11, 18].includes(n) ? 'an' : 'a'} ${ord(n)}`;   // "an 8th", "a 9th"

export async function render(el) {
  el.append(h('h2', { class: 'text-xl font-semibold mb-1' }, 'Trade Calc'));
  const status = h('p', { class: 'text-sm text-slate-500 dark:text-slate-400', role: 'status' }, 'Loading values…');
  el.append(status);
  let m;
  try { m = await getModel(); } catch (e) { status.textContent = `Couldn't load the player data (${e.message}). Try again in a moment.`; status.className = 'text-sm text-red-600'; return; }
  status.remove();
  const { state: synced, settings, table } = m;
  // renewed and not drafted yet: only keepers are a team's own, so a player counts for what keeping him saves (trade.js itemValue, unkept)
  const undrafted = synced?.mode === 'keeper' && planningOwnDraft(synced), state = leagueNow(synced), held = state !== synced;
  const auction = state?.draftType === 'auction';
  const teams = state?.teams || [];
  const mine = myTeam(state);
  // the league's keeper rules as set on the Keepers tab (Gemini, Dec 19: both tabs price a keeper the same way); the
  // calc's own step setting starts from them
  const rules = cleanRules(state ? savedKeeperRules(state.leagueId) : {}, state?.draftType === 'auction');
  const S = {
    mode: state?.mode === 'keeper' ? 'keeper' : 'redraft', surplus: true,
    strength: ADJ.defaultStrength, discount: futureDiscount(state), rule: { ...KEEPER_RULE_DEFAULT, dollarIncrease: rules.dollarIncrease },
    sides: [{ teamId: mine, items: [], msg: '' }, { teamId: teams.find(t => t.teamId !== mine)?.teamId || null, items: [], msg: '' }]
  };
  const vals = nextYearValues(table), vpd = valuePerDollar({ vals, settings, state });
  const picks = state ? nextYearPicks(state, state.draft?.rounds || 15) : [];
  // a synced league: next year's picks or dollars and what a keeper costs are priced as on the Keepers tab, with its rules and locks (Dec 23, audit; auctions
  // too since Gemini's pass)
  let planned;
  const plan = () => {
    if (planned === undefined) {
      const k = state ? buildKeeperCtx({ state, values: m.values, format: marketFormat(settings), names: id => m.index.player(id), rules: { ...rules, ...S.rule }, locks: savedKeeperLocks(state.leagueId) }) : null;
      if (k) { const r = solve(k); planned = { ctx: { ...k, vpd: r.vpd, factor: r.factor }, curve: r.curve, kept: r.kept, effRound: r.effRound, keeperTeam: r.keeperTeam, place: fullDraft(k) }; } else planned = null;
    }
    return planned;
  };
  // renewed: the league has been renewed and hasn't drafted, so its picks (or dollars) are for this season's draft and aren't discounted (Dec 23, Gemini)
  const nextSeason = state ? planSeason(state) : null, renewed = planningOwnDraft(state);
  const onlyKept = () => S.mode === 'keeper' && undrafted && !held;
  const share = !state && !table.proj.weeks.length ? 1 : seasonLeft(table, settings);   // a keeper league weighs this season against the next one, so what's left of it counts (no league and no weeks left: the values are the next season's)
  const ctx = () => ({ table, settings, state, season: S.mode === 'keeper' ? share : 1, discount: S.discount, keeper: S.mode === 'keeper' && (S.surplus || onlyKept()), unkept: onlyKept(), vals, vpd, rule: S.rule, rules, strength: S.strength, plan: S.mode === 'keeper' ? plan() : null });

  // player search: "Name (POS, TEAM)" -> id
  const label = r => `${r.name} (${r.pos}${r.nflTeam ? `, ${r.nflTeam}` : ''})`;
  const byLabel = new Map(table.rows.map(r => [label(r), r.id]));
  /** The player a typed name means: {id}, or {msg} when it's nobody or more than one. The list's own label always works; so does his whole name, or any
   *  part that only one player has, whatever the punctuation. */
  const find = text => {
    if (byLabel.has(text)) return { id: byLabel.get(text) };
    const k = searchKey(text); if (!k) return {};
    const same = table.rows.filter(r => searchKey(r.name) === k), hits = same.length ? same : table.rows.filter(r => searchKey(r.name).includes(k));
    return hits.length === 1 ? { id: hits[0].id } : { msg: hits.length ? `More than one player matches "${text.trim()}". Pick one from the list.` : `No player matches "${text.trim()}".` };
  };
  const datalist = h('datalist', { id: 'calc-players' }, table.rows.slice(0, 800).map(r => h('option', { value: label(r) })));

  const modeBox = h('div', { class: 'mt-3 inline-flex rounded border border-slate-300 dark:border-slate-700 overflow-hidden text-sm', role: 'group', 'aria-label': 'Mode' });
  const draftBox = h('div');
  const sidesBox = h('div', { class: 'mt-4 grid gap-4 md:grid-cols-2' });
  const result = h('div', { class: 'mt-4' });
  const opts = h('details', { class: 'mt-4 text-sm' });

  function itemLabel(it) {
    if (it.kind === 'pick') {
      const k = S.mode === 'keeper' ? plan()?.ctx : null, slot = k?.own && k.orderSet ? k.teamSlot[it.originalTeamId] : null, no = slot ? overallOf(it.round, slot, k.N, k.way) - (it.round - 1) * k.N : null;
      return `${nextSeason ?? 'Next year'} ${no ? `${it.round}.${String(no).padStart(2, '0')}` : ord(it.round)}${state ? ` (${teamName(state, it.originalTeamId)})` : ''}`;
    }
    if (it.kind === 'dollars') return `$${it.amount} of ${renewed ? `the ${nextSeason}` : "next year's"} auction budget`;
    const r = table.byId.get(it.id);
    return r ? label(r) : it.id;
  }

  function sideCard(i) {
    const side = S.sides[i];
    const card = h('section', { class: 'rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3', 'aria-label': `Side ${i ? 'B' : 'A'}` });
    const head = h('div', { class: 'flex items-center justify-between gap-2' }, h('h3', { class: 'font-semibold' }, i ? 'Side B gets' : 'Side A gets'));
    // The team on each side is the team *receiving* that side's assets: choose who they come from
    if (teams.length) {
      const sel = h('select', { class: 'border rounded px-2 py-1 text-sm bg-white dark:bg-slate-900 max-w-[60%]', 'aria-label': `Side ${i ? 'B' : 'A'} team` },
        teams.map(t => h('option', { value: t.teamId, selected: t.teamId === side.teamId }, `${t.name}${t.teamId === mine ? ' (you)' : ''}`)));
      // this side's items come from the OTHER team (unchanged); the other side's items came from this side's old team
      sel.addEventListener('change', () => { side.teamId = sel.value; S.sides[1 - i].items = []; S.sides.forEach(s => { s.msg = ''; }); draw(); });
      head.append(sel);
    }
    card.append(head);
    // what this side receives comes from the OTHER side's team
    const fromTeam = teams.find(t => t.teamId === S.sides[1 - i].teamId);
    const input = h('input', { list: 'calc-players', placeholder: 'Add a player', class: 'border rounded px-2 py-1 w-full text-sm bg-white dark:bg-slate-900', 'aria-label': `Add a player to side ${i ? 'B' : 'A'}` });
    const add = it => {
      side.msg = '';
      // (Dec 23, audit) getting a player you already have used to win the trade by his whole value
      const own = it.kind === 'player' && side.teamId && table.byId.get(it.id)?.owner === side.teamId;
      if (own) side.msg = `${table.byId.get(it.id).name} is already on ${teamName(state, side.teamId)}.`;
      else if (!side.items.some(x => JSON.stringify(x) === JSON.stringify(it))) side.items.push(it);
      draw();
    };
    input.addEventListener('change', () => { const x = find(input.value); if (x.id) add({ kind: 'player', id: x.id }); else if (x.msg) { side.msg = x.msg; draw(); } });
    card.append(h('div', { class: 'mt-2' }, input), side.msg ? h('p', { class: 'mt-1 text-xs text-amber-700 dark:text-amber-300', role: 'status', 'data-side-msg': '1' }, side.msg) : '');
    if (fromTeam) {
      const k = S.mode === 'keeper' ? ctx() : null, val = r => (k ? itemValue({ kind: 'player', id: r.id }, k) : r.value);
      const roster = [...fromTeam.roster, ...fromTeam.ir].map(id => table.byId.get(id)).filter(Boolean).map(r => ({ r, v: val(r) })).sort((a, b) => b.v - a.v || b.r.value - a.r.value);
      const q = h('select', { class: 'mt-2 border rounded px-2 py-1 w-full text-sm bg-white dark:bg-slate-900', 'aria-label': `From ${fromTeam.name}'s roster` },
        h('option', { value: '' }, `From ${fromTeam.name}'s roster…`), roster.map(({ r, v }) => h('option', { value: r.id }, `${r.name} · ${r.pos} · ${fmt(v)}`)));
      q.addEventListener('change', () => { if (q.value) add({ kind: 'player', id: q.value }); });
      card.append(q);
    }
    if (S.mode === 'keeper') {
      if (auction) {
        const amt = h('input', { type: 'number', min: 1, max: 100, value: 10, class: 'border rounded px-2 py-1 w-20 text-sm bg-white dark:bg-slate-900', 'aria-label': 'Auction dollars' });
        card.append(h('div', { class: 'mt-2 flex items-center gap-2 text-sm' }, renewed ? `${nextSeason} draft: $` : "Next year's $", amt,
          h('button', { type: 'button', class: 'underline', onclick: () => { const a = Math.max(1, Math.min(100, Math.round(Number(amt.value) || 0))); add({ kind: 'dollars', amount: a }); } }, 'Add')));
      } else {
        const owned = fromTeam ? picks.filter(p => p.ownerTeamId === fromTeam.teamId) : Array.from({ length: 15 }, (_, k) => ({ round: k + 1, originalTeamId: null }));
        const ps = h('select', { class: 'mt-2 border rounded px-2 py-1 w-full text-sm bg-white dark:bg-slate-900', 'aria-label': "Next year's picks" },
          h('option', { value: '' }, `${nextSeason ?? 'Next year'} picks${fromTeam ? ` ${fromTeam.name} owns` : ''}…`),
          owned.map((p, k) => h('option', { value: k }, `${ord(p.round)}${state && p.originalTeamId !== fromTeam?.teamId ? ` (from ${teamName(state, p.originalTeamId)})` : ''}`)));
        ps.addEventListener('change', () => { if (ps.value !== '') { const p = owned[Number(ps.value)]; add({ kind: 'pick', round: p.round, originalTeamId: p.originalTeamId }); } });
        card.append(ps);
      }
    }
    const c = ctx();
    card.append(h('ul', { class: 'mt-3 space-y-1 text-sm' }, side.items.map((it, k) => {
      const v = itemValue(it, c);
      let badge = null;
      if (it.kind === 'player' && c.keeper) {
        const ks = keeperSurplus({ id: it.id, table, state, settings, vals, vpd, rule: S.rule, rules, discount: S.discount, plan: c.plan });
        badge = h('span', { class: `ml-1 text-xs rounded px-1 ${ks.value > 0 ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`, title: `Keeper surplus: ${ks.goes != null ? "what he'd go for at auction" : renewed ? 'his market value' : "next year's market value"} minus his keeper cost${renewed ? '' : ', discounted'}` },
          keeperBadge(ks, aOrd, c.plan ? (n => (n && Math.ceil(n / c.plan.ctx.N) <= c.plan.ctx.T ? Math.ceil(n / c.plan.ctx.N) : 0))(c.plan.place.get(it.id)) : null, c.plan?.effRound.get(it.id)));
      }
      // whose he is, when it isn't the team this side is getting things from
      const owner = it.kind === 'player' && fromTeam ? table.byId.get(it.id)?.owner || null : undefined;
      const whose = owner === undefined || owner === fromTeam.teamId ? null : h('span', { class: 'block text-xs text-amber-700 dark:text-amber-300', 'data-not-theirs': '1' }, owner ? `on ${teamName(state, owner)}, not ${fromTeam.name}` : `a free agent, not on ${fromTeam.name}`);
      return h('li', { class: 'flex items-start justify-between gap-2' },
        h('span', {}, itemLabel(it), badge, whose),
        h('span', { class: 'flex items-center gap-2 shrink-0' }, h('span', { class: 'tabular-nums' }, fmt(v)),
          h('button', { type: 'button', class: 'text-slate-500 dark:text-slate-400 hover:text-red-600', 'aria-label': `Remove ${itemLabel(it)}`, onclick: () => { side.items.splice(k, 1); draw(); } }, '×')));
    })));
    return card;
  }

  let oddsNow = null;   // the league's playoff chances without a trade, simulated once
  function drawResult() {
    result.replaceChildren();
    const [A, B] = S.sides;
    if (!A.items.length && !B.items.length) { result.append(h('p', { class: 'text-sm text-slate-500 dark:text-slate-400' }, 'Add players to both sides to see the verdict.')); return; }
    const c = ctx(), e = evaluateTrade(A.items, B.items, c);
    const nameOf = i => (teams.length ? teamName(state, S.sides[i].teamId) : `Side ${i ? 'B' : 'A'}`);
    const pct = Math.round(Math.abs(e.gap) * 100);
    const none = nothingCounts(e, c.unkept), verdict = none ?? (e.band === 'even' ? `Fair: within ${FAIR_BANDS.even * 100}%.`
      : `${nameOf(e.favors === 'A' ? 0 : 1)} ${e.band === 'slight' ? 'gets a slight edge' : 'wins this trade'} (${pct}%). To even it, ${nameOf(e.favors === 'A' ? 1 : 0)} would get about ${fmt(e.toEven)} more value.`);
    const pos = 50 + Math.max(-50, Math.min(50, e.gap * 100));   // A's edge pushes the marker left
    const meter = h('div', { class: 'relative h-3 rounded bg-gradient-to-r from-sky-200 via-emerald-200 to-amber-200 dark:from-sky-900 dark:via-emerald-900 dark:to-amber-900', role: 'meter', 'aria-valuemin': -50, 'aria-valuemax': 50, 'aria-valuenow': Math.round(e.gap * 100), 'aria-label': 'Fairness' },
      h('div', { class: 'absolute top-[-3px] h-[18px] w-1 rounded bg-slate-900 dark:bg-white', style: `left: calc(${100 - pos}% - 2px)` }));
    const row = (i, raw, adj, tot) => h('div', { class: 'flex justify-between gap-2 text-sm' }, h('span', {}, `${nameOf(i)} gets`),
      h('span', { class: 'tabular-nums whitespace-nowrap' }, adj > 0 ? [fmt(raw), h('span', { class: 'text-xs text-slate-500', title: 'Value adjustment: credit for getting the best single player' }, ` + ${fmt(Math.round(tot) - Math.round(raw))}`), ' = '] : null, h('b', {}, fmt(tot))));
    // how such calls have turned out: this season's points only, so not in keeper mode, before Week 4 (proj.early) or with a pick in the deal
    const seen = S.mode === 'redraft' && table.proj.inSeason && !table.proj.early && A.items.length && B.items.length && [...A.items, ...B.items].every(x => x.kind === 'player') ? gapRecord(e.gap) : null;
    const record = seen ? h('p', { class: 'text-xs text-slate-500 dark:text-slate-400', 'data-record': String(seen.trades) }, `Its record: in ${seen.trades} real trades with a gap like this, over two seasons, the side it called ahead gained more lineup points ${seen.often}.${seen.to === 0.3 ? ' Go by what your team needs.' : ''}`) : null;
    const box = h('div', { class: 'rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2' },
      h('h3', { class: 'font-semibold' }, 'Verdict'), h('p', { class: 'text-sm', 'data-verdict': none ? 'none' : e.band }, verdict), record, none ? null : meter,
      none ? null : h('div', { class: 'flex justify-between text-xs text-slate-500 dark:text-slate-400' }, h('span', { class: 'flex-1 min-w-0' }, `${nameOf(0)} wins`), h('span', { class: 'shrink-0 px-2' }, 'even'), h('span', { class: 'flex-1 min-w-0 text-right' }, `${nameOf(1)} wins`)),
      row(0, e.rawA, e.adjA, e.totalA), row(1, e.rawB, e.adjB, e.totalB));
    // before the draft there's no lineup yet: what the trade does to each team's keepers
    if (c.unkept && c.plan && A.teamId && B.teamId && A.teamId !== B.teamId) {
      const K = c.plan.ctx.K, to = s => s.items.filter(x => x.kind !== 'dollars').map(x => ({ ...x, to: s.teamId })), kc = keeperChange(c.plan.ctx, c.plan.curve, [...to(A), ...to(B)]);
      box.append(h('div', { class: 'pt-2 border-t border-slate-100 dark:border-slate-800 text-sm', 'data-keepers': '1' },
        h('div', { class: 'font-semibold mb-1' }, `${nextSeason} keepers, up to ${K} a team`),
        [A, B].map((s, i) => { const x = kc.get(s.teamId), d = x.after - x.before, names = x.kept.map(id => table.byId.get(id)?.name || c.plan.ctx.byId.get(id)?.name || id);
          return h('div', { class: 'mb-1' }, h('div', { class: 'flex justify-between gap-2' }, h('span', {}, nameOf(i)), h('span', { class: `tabular-nums whitespace-nowrap ${d > 0.5 ? 'text-emerald-700 dark:text-emerald-400' : d < -0.5 ? 'text-red-600 dark:text-red-400' : ''}` }, `${fmt(x.before)} → ${fmt(x.after)} (${d >= 0 ? '+' : ''}${fmt(d)})`)),
            h('div', { class: 'text-xs text-slate-500 dark:text-slate-400' }, names.length ? `Keeps ${names.join(', ')}` : 'Nobody worth keeping')); }),
        h('p', { class: 'mt-1 text-xs text-slate-500 dark:text-slate-400' }, `What each team's keepers are worth over what they cost, before and after the trade, by the Keepers tab's rules. A team keeps ${K} at most, so one more good keeper may add nothing. ${auction ? 'Dollars' : 'Picks'} that change hands count in the verdict, not here.`)));
    }
    // a price has all that keeping him saves; a team that wouldn't keep him doesn't get it
    if (!c.unkept && c.keeper && c.plan && A.teamId && B.teamId && A.teamId !== B.teamId) {
      const to = s => s.items.filter(x => x.kind !== 'dollars').map(x => ({ ...x, to: s.teamId })), kc = keeperChange(c.plan.ctx, c.plan.curve, [...to(A), ...to(B)]);
      for (const s of S.sides) {
        const no = s.items.filter(x => x.kind === 'player' && !kc.get(s.teamId)?.kept.includes(x.id)).map(x => [x.id, keeperSurplus({ id: x.id, table, state, settings, vals, vpd, rule: S.rule, rules, discount: S.discount, plan: c.plan }).value]).filter(x => Math.round(x[1]) > 0);
        if (no.length) box.append(h('p', { class: 'text-xs text-amber-700 dark:text-amber-300', 'data-notkept': s.teamId }, `${teamName(state, s.teamId)} probably wouldn't keep ${no.map(x => table.byId.get(x[0])?.name || x[0]).join(' or ')} for ${nextSeason}: it can keep ${c.plan.ctx.K}, and has better ones${auction ? '' : ' or not the pick'}. The ${fmt(no.reduce((a, x) => a + x[1], 0))} counted for keeping isn't worth that to it.`));
      }
      // ... and one that would, in place of a keeper it has, gets only the difference
      const say = l => l.map(id => table.byId.get(id)?.name || c.plan.ctx.byId.get(id)?.name || id).join(' and ');
      for (const x of inPlaceOf(S.sides, c)) box.append(h('p', { class: 'text-xs text-amber-700 dark:text-amber-300', 'data-inplace': x.team },
        `${teamName(state, x.team)} would keep ${say(x.in)}${x.out.length ? ` in place of ${say(x.out)}` : ''} for ${nextSeason}. ${Math.round(x.real) > 0 ? `That's worth about ${fmt(x.real)} to it` : 'That saves it nothing more'}, not the ${fmt(x.counted)} counted for keeping.`));
    }
    // lineup impact: side A's team gives side B's items and gets side A's items, and the other way round
    if (!c.unkept && state && A.teamId && B.teamId && A.teamId !== B.teamId && table.proj.inSeason && table.proj.weeks.length) {   // (Dec 22) not before Week 1 is over: no projections, so no totals
      const pl = it => (it.kind === 'player' ? [it.id] : []);
      const getA = A.items.flatMap(pl), getB = B.items.flatMap(pl), live = m.progress(table.proj.weeks[0]);   // live: this week's games have begun
      // a lineup that hasn't been read leaves the week out for both teams, so the two totals cover the same weeks
      const lines = S.sides.map(s => live?.of(s.teamId) || null), blind = lines.some(n => n && !n.spots), now = lines.map(n => (blind ? { ...n, spots: null } : n)), weeks = countedWeeks(table.proj, now[0]);
      const imp = [0, 1].map(i => lineupImpact({ team: teams.find(t => t.teamId === S.sides[i].teamId), give: i ? getA : getB, get: i ? getB : getA, table, settings, now: now[i] }));
      const po = weeks.length && imp.some(x => Math.abs(x.change) > 0.05) ? tradeOdds(state, table.proj, new Map([...getA.map(id => [id, A.teamId]), ...getB.map(id => [id, B.teamId])]), { clock: m.clock, before: oddsNow }) : null; if (po) oddsNow = po.before;
      if (weeks.length) box.append(h('div', { class: 'pt-2 border-t border-slate-100 dark:border-slate-800 text-sm' },
        h('div', { class: 'font-semibold mb-1' }, `Projected starting lineup, week${weeks.length > 1 ? `s ${weeks[0]}–${weeks.at(-1)}` : ` ${weeks[0]}`}`),
        imp.map((x, i) => h('div', { class: 'flex justify-between gap-2' }, h('span', {}, nameOf(i)),
          h('span', { class: `tabular-nums whitespace-nowrap ${x.change > 0.05 ? 'text-emerald-700 dark:text-emerald-400' : x.change < -0.05 ? 'text-red-600 dark:text-red-400' : ''}` }, `${fmt(x.before, 1)} → ${fmt(x.after, 1)} pts (${x.change >= 0 ? '+' : ''}${fmt(x.change, 1)})`))),
        h('p', { class: 'mt-1 text-xs text-slate-500 dark:text-slate-400' }, `Each team's best lineup each week from its roster after the trade.${blind ? ` Week ${live.week} isn't counted: its lineups haven't been read.` : live ? ` Week ${live.week}'s games are on: starters who have played count the points they have, and nobody else who has played counts until next week.` : ''}${imp.some(x => x.unread) ? " Some starters' points haven't been read yet, so the totals leave them out; the change is right." : ''}${table.proj.kdst ? '' : ' Kickers and defenses count from their scoring so far.'}`),   // with the Schedule Edge file they have projections
        po ? h('div', { 'data-odds': '1' }, h('div', { class: 'font-semibold mt-2' }, 'Chance of the playoffs'), h('p', { class: 'mb-1 text-xs text-slate-500 dark:text-slate-400' }, "From simulated seasons. What the trade adds to a lineup counts in full here. The League tab will move less until the new players have scored."), S.sides.map((s, i) => { const [x, y] = [po.before, po.after].map(o => o.odds[s.teamId]), d = y.playoff - x.playoff;
          return h('div', { class: 'flex justify-between gap-2' }, h('span', {}, nameOf(i)), h('span', { class: `tabular-nums whitespace-nowrap ${d >= 0.005 ? 'text-emerald-700 dark:text-emerald-400' : d <= -0.005 ? 'text-red-600 dark:text-red-400' : ''}` }, `${pctTxt(x.playoff, x.settled)} → ${pctTxt(y.playoff, y.settled)}`)); })) : null));
    }
    result.append(box);
  }

  function drawOpts() {
    const slider = (labelText, min, max, step, value, onInput, show) => {
      const out = h('span', { class: 'tabular-nums w-12 text-right' }, show(value));
      const r = h('input', { type: 'range', min, max, step, value, class: 'flex-1 min-w-0', 'aria-label': labelText });   // min-w-0 (Dec 24, tab audit): a slider's own least width pushed the page sideways on phones under 385 px
      r.addEventListener('input', () => { out.textContent = show(Number(r.value)); onInput(Number(r.value)); clearFound(); drawSides(); drawResult(); });
      return h('label', { class: 'flex items-center gap-2' }, h('span', { class: 'w-44 shrink-0' }, labelText), r, out);
    };
    const kids = [h('summary', { class: 'cursor-pointer font-semibold' }, 'Settings'),
      slider('Value adjustment (0 = off)', 0, 1, 0.05, S.strength, v => { S.strength = v; }, v => `×${v.toFixed(2)}`)];
    if (S.mode === 'keeper') {
      if (!renewed) kids.push(slider('Future discount', FUTURE_DISCOUNT.min, FUTURE_DISCOUNT.max, 0.01, S.discount, v => { S.discount = v; }, v => `${Math.round(v * 100)}%`));
      const surplus = h('input', { type: 'checkbox', checked: S.surplus });
      surplus.addEventListener('change', () => { S.surplus = surplus.checked; clearFound(); draw(); });
      if (!onlyKept()) kids.push(h('label', { class: 'flex items-center gap-2' }, surplus, 'Add keeper surplus to player values'));
      const rule = auction
        ? h('input', { type: 'number', min: 0, max: 50, value: S.rule.dollarIncrease, class: 'border rounded px-2 py-1 w-16 bg-white dark:bg-slate-900', 'aria-label': 'Keeper price increase' })
        : h('select', { class: 'border rounded px-2 py-1 bg-white dark:bg-slate-900', 'aria-label': 'Keeper round rule' }, [0, -1, -2, -3].map(o => h('option', { value: o, selected: o === S.rule.roundOffset }, o === 0 ? 'the round he was drafted' : `${-o} round${o < -1 ? 's' : ''} earlier than drafted`)));
      rule.addEventListener('change', () => { if (auction) S.rule.dollarIncrease = Math.min(50, Math.max(0, Math.round(Number(rule.value) || 0))); else S.rule.roundOffset = Number(rule.value); planned = undefined; clearFound(); draw(); });
      kids.push(h('label', { class: 'flex flex-wrap items-center gap-2' }, auction ? 'A kept player costs his price plus $' : 'A kept player costs', rule,
        h('span', { class: 'text-xs text-slate-500 dark:text-slate-400' }, auction ? `(at least $${rules.waiverDollars}, an RB $${rules.waiverDollarsRB}; up to ${rules.maxKeepYears} years; rules on the Keepers tab)` : `(never later than ${aOrd(rules.minRoundCost)}; undrafted: ${aOrd(Math.max(1, Math.min(rules.minRoundCost, rules.waiverRound + S.rule.roundOffset)))}; up to ${rules.maxKeepYears} years; rules on the Keepers tab)`)));
    }
    kids.push(h('p', { class: 'text-xs text-slate-500 dark:text-slate-400' },
      `The value adjustment credits the side getting the best single player, so two good players don't automatically beat one great one. ×${ADJ.defaultStrength} is the default for FantasyCalc-based values (from the dynasty calculator's backtest).`
      + (S.mode === 'keeper' ? ` ${renewed ? `The ${nextSeason} draft's` : "Next year's"} ${auction ? 'dollars are priced by the value they buy above the last player drafted' : state ? `picks are priced as on the Keepers tab: by the players left after the keepers it expects, ${plan()?.ctx.own && plan().ctx.orderSet ? 'each at its own spot in the draft order' : 'on average over the round'}` : 'picks are priced mid-round by overall rank'}${renewed ? ". No future discount: it's this season's draft" : ', minus the future discount'}.` : '')));
    opts.replaceChildren(...kids);
  }

  function drawMode() {
    modeBox.replaceChildren(...['redraft', 'keeper'].map(md => h('button', {
      type: 'button', 'aria-pressed': String(S.mode === md),
      class: `px-3 py-1 ${S.mode === md ? ACC : 'bg-white dark:bg-slate-900'}`,
      onclick: () => { S.mode = md; if (md === 'redraft') S.sides.forEach(s => { s.items = s.items.filter(it => it.kind === 'player'); }); draw(); }
    }, md === 'redraft' ? 'Redraft' : 'Keeper')));
  }
  // ---------- trade finder: the best fair swap with each other team that helps both lineups (engines/finder.js) ----------
  const finder = h('section', { class: 'mt-6', 'aria-label': 'Find a trade' }), found = h('div', { class: 'mt-2 space-y-2', 'aria-live': 'polite' });
  let clearFound = () => {};   // takes the found trades down: a setting has changed, so they aren't what the calc would find now
  let finderMode = () => {};   // shows the kinds of trade a keeper league has, once the finder is there
  /** The finder's deals with next season's picks or dollars in them: what goes each way, what it does to both lineups, and to next season. */
  function dealRows(me, buy, list, rank) {
    const said = (l, from) => l.map(p => (p.kind === 'player' ? table.byId.get(p.id)?.name || p.id : p.kind === 'dollars' ? `$${p.amount} of ${nextSeason}` : p.originalTeamId === from.teamId ? itemLabel(p).split(' (')[0] : itemLabel(p))).join(' + ');
    const wk = x => `${x >= 0 ? '+' : ''}${fmt(x, 1)} a week`, full = (t, out, into) => mustDrop(t, state.settings, out, into), you = me.teamId === mine ? 'you' : me.name;
    return bestDeals(list, buy ? 'buy' : 'sell').map(x => {
      const them = teams.find(t => t.teamId === x.teamId), men = l => l.map(id => ({ kind: 'player', id })), paid = [...men(x.give), ...x.pay], give = buy ? paid : men(x.get), get = buy ? men(x.get) : paid;
      const now = buy ? me : them, later = buy ? them : me, drop = full(now, x.give.length, 1) ? now : full(later, 1, x.give.length) ? later : null;
      return h('div', { class: 'rounded border border-slate-200 dark:border-slate-800 p-2 text-sm', 'data-deal': x.teamId },
        h('div', { class: 'flex items-start justify-between gap-2' }, h('div', {}, h('div', {}, h('b', {}, 'Give '), said(give, me)), h('div', {}, h('b', {}, 'Get '), `${said(get, them)} from ${them.name} (${ord(rank[x.teamId])})`)),
          h('button', { type: 'button', class: 'underline shrink-0', onclick: () => { S.sides[0] = { teamId: me.teamId, items: get }; S.sides[1] = { teamId: x.teamId, items: give }; draw(); sidesBox.scrollIntoView({ block: 'start' }); } }, 'Open in the calc')),
        h('div', { class: 'mt-1 text-xs text-slate-500 dark:text-slate-400' }, `Projected lineup: ${you} ${wk(buy ? x.now : x.later)}, they ${wk(buy ? x.later : x.now)}.${buy ? '' : ` Next season: ${you} +${fmt(x.next)} in value.`}${drop ? ` ${drop === me ? (you === 'you' ? 'You' : you) : 'They'} would have to drop a player.` : ''}`));
    });
  }
  function drawFinder() {
    if (!state || teams.length < 2 || !table.proj.inSeason || table.proj.early || !table.proj.weeks.length) return;   // early: tested on trades of Weeks 5 to 12, with values that count the projections
    const win = tradeWindow(state), day = t => new Date(t).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
    if (win && !win.open) return;   // the page says so at the top (deadlinePassed)
    const pick = h('select', { class: 'border rounded px-2 py-1 text-sm bg-white dark:bg-slate-900', 'aria-label': 'Find trades for' }, teams.map(t => h('option', { value: t.teamId, selected: t.teamId === mine }, `${t.name}${t.teamId === mine ? ' (you)' : ''}`)));
    const go = h('button', { type: 'button', class: `rounded px-3 py-1 text-sm ${ACC}`, 'data-find': '1' }, 'Find trades');
    const money = auction ? 'dollars' : 'picks', how = h('select', { class: 'border rounded px-2 py-1 text-sm bg-white dark:bg-slate-900 max-w-full', 'aria-label': 'Kind of trade', hidden: true },
      [['swap', 'Players for players'], ['buy', `Win now: ${nextSeason} ${money} for a player`], ['sell', `Next season: a player for ${nextSeason} ${money}`]].map(([v, t]) => h('option', { value: v }, t)));
    const about = () => `${S.mode === 'keeper' ? 'Players for players: the' : 'The'} best swap with each other team (1 for 1, 2 for 1 or 1 for 2) within ${100 * FINDER.gap}% of even that lifts both projected lineups, up to ${FINDER.show}. Tested on 696 other leagues over two seasons: teams really gained half to two thirds of the points shown, and any one swap helped them 55 to 58% of the time.${S.mode === 'keeper' ? " That test went by this season's values alone; here what keeping a player saves counts too, and that hasn't been tested." : ''} Whether the other manager says yes is another matter${win ? '.' : ', and your league may have a trade deadline.'}${win?.lastWeek ? ` Trades close after Week ${win.lastWeek}'s games.` : win?.until ? ` Trades close ${day(win.until)}.` : ''}`;
    let run = 0; const clear = () => { run++; found.replaceChildren(); go.disabled = false; }; pick.addEventListener('change', clear); how.addEventListener('change', clear);
    clearFound = clear; const words = h('p', { class: 'text-xs text-slate-500 dark:text-slate-400' });
    finderMode = () => { words.textContent = about(); const off = S.mode !== 'keeper'; if (how.hidden !== off) { how.hidden = off; how.value = 'swap'; clear(); } };
    const nm = l => l.map(id => table.byId.get(id)?.name || id).join(' + '), wk = x => `${x >= 0 ? '+' : ''}${fmt(x, 1)}`;
    go.addEventListener('click', async () => {
      const id = ++run, me = teams.find(t => t.teamId === pick.value), live = m.progress(table.proj.weeks[0]), now = t => live?.of(t) || null, list = []; go.disabled = true;
      const kind = how.value, c = ctx(), rank = plan()?.ctx.standRank || {}, top = t => rank[t.teamId] <= teams.length / 2;
      const others = teams.filter(t => t !== me && (kind === 'swap' || top(t) === (kind === 'sell')));   // players come from the bottom half of the standings, next season's picks from the top half
      const pay = t => ({ open: auction ? [] : openPicks(t.teamId, picks, plan()), most: auction ? openDollars(t.teamId, state, plan()) : 0 });
      for (const [i, t] of others.entries()) {
        found.replaceChildren(h('p', { class: 'text-sm text-slate-500 dark:text-slate-400' }, `Looking through ${t.name}'s roster (${i + 1} of ${others.length})…`));
        await new Promise(r => setTimeout(r)); if (id !== run) return;   // lets the page draw between teams; another search or tab ends this one
        const x = kind === 'swap' ? bestSwap(me, t, c, now) : kind === 'buy' ? pickDeals(me, t, c, pay(me), 'buy', now) : pickDeals(t, me, c, pay(t), 'sell', now); if (x) list.push(...[x].flat().map(d => ({ teamId: t.teamId, ...d })));
      }
      go.disabled = false;
      const unread = live && !now(me.teamId)?.spots ? "This week's games are on and its lineups haven't been read. Sync again to search." : null, line = t => h('p', { class: 'text-sm text-slate-500 dark:text-slate-400' }, t);
      if (kind !== 'swap') {
        const buy = kind === 'buy';
        found.replaceChildren(...(list.length ? dealRows(me, buy, list, rank) : [line(unread || (buy ? `No player of a bottom-half team lifts this lineup at a price its ${nextSeason} ${money} meet.` : `No top-half team can use one of these players at a price its ${nextSeason} ${money} meet.`))]),
          h('p', { class: 'text-xs text-slate-500 dark:text-slate-400' }, `${buy ? 'Players of teams in the bottom half of the standings' : 'Teams in the top half of the standings'}, at a price this page calls fair${auction ? '' : ', and never a pick a likely keeper uses'}. The lineup points are figured like the swaps'. Deals with ${money} in them haven't been tested.`));
        return;
      }
      list.sort((x, y) => y.mine - x.mine);
      found.replaceChildren(...(list.length ? list.slice(0, FINDER.show).map(x => h('div', { class: 'rounded border border-slate-200 dark:border-slate-800 p-2 text-sm', 'data-swap': x.teamId },
        h('div', { class: 'flex items-start justify-between gap-2' }, h('div', {}, h('div', {}, h('b', {}, 'Give '), nm(x.give)), h('div', {}, h('b', {}, 'Get '), `${nm(x.get)} from ${teamName(state, x.teamId)}`)),
          h('button', { type: 'button', class: 'underline shrink-0', onclick: () => { S.sides[0] = { teamId: me.teamId, items: x.get.map(p => ({ kind: 'player', id: p })) }; S.sides[1] = { teamId: x.teamId, items: x.give.map(p => ({ kind: 'player', id: p })) }; draw(); sidesBox.scrollIntoView({ block: 'start' }); } }, 'Open in the calc')),
        h('div', { class: 'mt-1 text-xs text-slate-500 dark:text-slate-400' }, `Projected lineup: ${me.name} ${wk(x.mine)} a week, ${teamName(state, x.teamId)} ${wk(x.theirs)}${
          mustDrop(me, state.settings, x.give.length, x.get.length) ? `. ${me.name} would have to drop a player` : mustDrop(teams.find(t => t.teamId === x.teamId), state.settings, x.get.length, x.give.length) ? `. ${teamName(state, x.teamId)} would have to drop a player` : ''}`)))
        : [line(unread || 'No fair swap found that helps both lineups.')]));
    });
    finder.append(h('h3', { class: 'font-semibold' }, 'Find a trade'),
      words,
      h('div', { class: 'mt-2 flex flex-wrap items-center gap-2' }, pick, how, go), found);
  }

  // the draft that is still to come, or was held somewhere else: said, and changed, here
  function drawDraft() {
    draftBox.replaceChildren(); if (S.mode !== 'keeper') return;
    const miss = synced?.mode === 'keeper' ? priceFaults(state, rules) : '';   // what couldn't be read of the league's drafts: only the Keepers tab said it (an early reader, Dec 31)
    if (miss) draftBox.append(h('p', { class: 'mt-3 text-sm text-amber-700 dark:text-amber-300', 'data-price-faults': '1' }, miss));
    if (share < 1 && !onlyKept()) draftBox.append(h('p', { class: 'mt-3 text-sm text-slate-600 dark:text-slate-300', 'data-share': String(share) }, share
      ? `${table.proj.weeks.length} of ${Math.round(table.proj.weeks.length / share)} weeks are left, so a player's season counts ${Math.round(100 * share)}%. Next season's ${auction ? 'dollars' : 'picks'} bring a whole one.`
      : 'This season is over, so a player counts only for what keeping him saves.'));
    if (!undrafted) return;
    const tell = yes => { saveElsewhere(synced, yes); el.replaceChildren(); render(el); };
    draftBox.append(h('p', { class: 'mt-3 text-sm text-slate-600 dark:text-slate-300', 'data-undrafted': held ? 'held' : 'ahead' }, held
      ? `You said the ${synced.season} draft was held somewhere else, so a player counts with his whole season. `
      : `The ${synced.season} draft is still to come, so a player counts only for what keeping him saves: his value less the ${auction ? 'dollars he costs' : 'pick he costs'}. One who can't be kept counts 0. `,
    h('button', { type: 'button', class: 'underline', onclick: () => tell(!held) }, held ? 'It is still to come' : 'We have drafted somewhere else')));
  }
  // what this league's picks (or dollars) buy once its keepers are gone, against a draft where nobody is kept
  const buysBox = h('div');
  function drawBuys() {
    const p = S.mode === 'keeper' ? plan() : null, was = buysBox.querySelector('details')?.open ?? false; buysBox.replaceChildren(); if (!p) return;
    const n = p.kept.size, small = 'text-xs text-slate-500 dark:text-slate-400', box = (t, ...kids) => buysBox.append(h('details', { class: 'mt-4 text-sm', 'data-buys': '1', open: was }, h('summary', { class: 'cursor-pointer font-semibold' }, t), ...kids));
    if (auction) {
      if (!p.ctx.room) return;
      const up = Math.round(100 * (p.ctx.factor - 1)), each = (state.settings.auction?.budget || 200) / 200, rows = dollarBuys(p.ctx, p.kept, [60, 50, 40, 30, 20, 15, 10, 5].map(d => Math.max(1, Math.round(d * each))));
      box(`What ${nextSeason} dollars buy`, h('p', { class: `mt-2 ${small}` }, `${n} players are likely to be kept${up > 0 ? `, most for less than they'd go for, so the money left chases fewer good players and prices run ${up}% higher` : up < 0 ? `, and prices run ${-up}% lower` : ''}. How far down the list, dearest first, each amount reaches:`),
        h('table', { class: 'mt-2 w-full max-w-md text-sm tabular-nums' }, h('thead', {}, h('tr', { class: small }, h('th', { class: 'text-left py-1' }, 'Money'), h('th', { class: 'text-right' }, 'Nobody kept'), h('th', { class: 'text-right' }, 'Your league'))),
          h('tbody', {}, rows.map(x => h('tr', { class: 'border-t border-slate-100 dark:border-slate-800' }, h('td', { class: 'py-1' }, `$${x.dollars}`), ...[x.full, x.now].map(k => h('td', { class: 'text-right' }, k ? `${ord(k)} player` : 'nobody')))))),
        h('p', { class: `mt-1 ${small}` }, `Prices are the Draft tab's. ${oneQb(settings) ? "In a real 12-team keeper league's eight auctions they missed by $4.47 a player on average; counting value evenly by the dollar, as this page used to, missed by $5.59." : "With more than one quarterback starting they come from each player's value and haven't been checked against real auctions: take them as rough."}`));
      return;
    }
    const rows = pickBuys(p.ctx, p.curve);
    box(`What a ${nextSeason} pick buys`, h('p', { class: `mt-2 ${small}` }, `${n} players are likely to be kept. Each round's picks then take the best players left, on average this far down a full draft.`),
      h('table', { class: 'mt-2 w-full max-w-md text-sm tabular-nums' }, h('thead', {}, h('tr', { class: small }, h('th', { class: 'text-left py-1' }, 'Round'), h('th', { class: 'text-right' }, 'Nobody kept'), h('th', { class: 'text-right' }, 'Your league'), h('th', { class: 'text-right' }, 'Worth'))),
        h('tbody', {}, rows.map(x => h('tr', { class: 'border-t border-slate-100 dark:border-slate-800' }, h('td', { class: 'py-1' }, ord(x.round)), h('td', { class: 'text-right' }, ord(Math.round(x.full))), h('td', { class: 'text-right' }, x.now ? ord(Math.round(x.now)) : 'all kept'), h('td', { class: 'text-right' }, fmt(x.worth)))))),
      h('p', { class: `mt-1 ${small}` }, 'In 83 real keeper drafts a 1st bought the 10th player and this way of counting said the 9th. Over 14 summers (one-QB leagues) the rounds returned close to these prices, 2nds and 3rds a little more.'));
  }
  const drawSides = () => sidesBox.replaceChildren(sideCard(0), sideCard(1));
  function draw() { finderMode(); drawMode(); drawDraft(); drawSides(); drawResult(); drawBuys(); drawOpts(); }

  const warn = warnings([deadlinePassed(state), ...m.notes(['league', 'ros', 'values', 'kdst', ...(state ? ['sleeper', 'week', 'depth', 'clock', 'lineups'] : [])])].filter(Boolean));
  if (warn) el.append(warn);
  el.append(
    h('p', { class: 'text-sm text-slate-600 dark:text-slate-300' }, state
      ? 'Pick the two teams, then add what each side gets. Values use your league\'s scoring and lineup.'
      : 'Add what each side gets. No league synced: values for a 12-team, 1-QB PPR league (sync one on the League tab for its own scoring, rosters and picks).'),
    modeBox, draftBox, datalist, sidesBox, result, buysBox, finder, opts);
  drawFinder(); draw();
}
