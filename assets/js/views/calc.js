// Trade Calc: Redraft / Keeper evaluator. Redraft: players only. Keeper: adds keeper surplus, and next year's picks
// (snake) or auction dollars (auction), discounted for the year's wait. Verdict after the value adjustment; with a
// synced league, what the trade does to each team's projected starting lineup for the rest of the season.
import { h, ACC, warnings, searchKey } from './dom.js?v=f1d33c6b';
import { getModel, fmt, teamName, myTeam } from '../model.js?v=9b91dee7';
import { FINDER, bestSwap, mustDrop } from '../engines/finder.js?v=0b3401dd';
import { countedWeeks } from '../engines/lineup.js?v=2f55d2d9';
import { cleanRules, buildKeeperCtx, solve, planSeason, planningOwnDraft } from '../engines/keeper.js?v=aff17af0';
import { deadlinePassed, tradeWindow } from '../engines/leagueMath.js?v=c5117138';
import { savedKeeperRules, savedKeeperLocks } from './keepers.js?v=a34068da';
import { marketFormat, evaluateTrade, itemValue, keeperSurplus, keeperBadge, nextYearPicks, nextYearValues, valuePerDollar, lineupImpact, gapRecord, FUTURE_DISCOUNT, futureDiscount, KEEPER_RULE_DEFAULT, ADJ, FAIR_BANDS } from '../engines/trade.js?v=39877cf8';

const ord = n => `${n}${['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : (n % 10 < 4 ? n % 10 : 0)] || 'th'}`;
const aOrd = n => `${[8, 11, 18].includes(n) ? 'an' : 'a'} ${ord(n)}`;   // "an 8th", "a 9th"

export async function render(el) {
  el.append(h('h2', { class: 'text-xl font-semibold mb-1' }, 'Trade Calc'));
  const status = h('p', { class: 'text-sm text-slate-500 dark:text-slate-400', role: 'status' }, 'Loading values…');
  el.append(status);
  let m;
  try { m = await getModel(); } catch (e) { status.textContent = `Couldn't load the player data (${e.message}). Try again in a moment.`; status.className = 'text-sm text-red-600'; return; }
  status.remove();
  const { state, settings, table } = m;
  const auction = state?.draftType === 'auction';
  const teams = state?.teams || [];
  const mine = myTeam(state);
  // the league's keeper rules as set on the Keepers tab (Gemini, Dec 19: both tabs price a keeper the same way); the
  // calc's own step setting starts from them
  const rules = cleanRules(state ? savedKeeperRules(state.leagueId) : {});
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
      const k = state ? buildKeeperCtx({ state, values: m.values, format: marketFormat(settings), names: id => m.index.player(id), rules, locks: savedKeeperLocks(state.leagueId) }) : null;
      planned = k ? { ctx: k, curve: solve(k).curve } : null;
    }
    return planned;
  };
  // renewed: the league has been renewed and hasn't drafted, so its picks (or dollars) are for this season's draft and aren't discounted (Dec 23, Gemini)
  const nextSeason = state ? planSeason(state) : null, renewed = planningOwnDraft(state);
  const ctx = () => ({ table, settings, state, discount: S.discount, keeper: S.mode === 'keeper' && S.surplus, vals, vpd, rule: S.rule, rules, strength: S.strength, plan: S.mode === 'keeper' ? plan() : null });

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
  const sidesBox = h('div', { class: 'mt-4 grid gap-4 md:grid-cols-2' });
  const result = h('div', { class: 'mt-4' });
  const opts = h('details', { class: 'mt-4 text-sm' });

  function itemLabel(it) {
    if (it.kind === 'pick') return `${nextSeason ?? 'Next year'} ${ord(it.round)}${state ? ` (${teamName(state, it.originalTeamId)})` : ''}`;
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
      const roster = [...fromTeam.roster, ...fromTeam.ir].map(id => table.byId.get(id)).filter(Boolean).sort((a, b) => b.value - a.value);
      const q = h('select', { class: 'mt-2 border rounded px-2 py-1 w-full text-sm bg-white dark:bg-slate-900', 'aria-label': `From ${fromTeam.name}'s roster` },
        h('option', { value: '' }, `From ${fromTeam.name}'s roster…`), roster.map(r => h('option', { value: r.id }, `${r.name} · ${r.pos} · ${fmt(r.value)}`)));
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
      if (it.kind === 'player' && S.mode === 'keeper' && S.surplus) {
        const ks = keeperSurplus({ id: it.id, table, state, settings, vals, vpd, rule: S.rule, rules, discount: S.discount, plan: c.plan });
        badge = h('span', { class: `ml-1 text-xs rounded px-1 ${ks.value > 0 ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`, title: `Keeper surplus: ${renewed ? 'his' : "next year's"} market value minus his keeper cost${renewed ? '' : ', discounted'}` },
          keeperBadge(ks, aOrd));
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

  function drawResult() {
    result.replaceChildren();
    const [A, B] = S.sides;
    if (!A.items.length && !B.items.length) { result.append(h('p', { class: 'text-sm text-slate-500 dark:text-slate-400' }, 'Add players to both sides to see the verdict.')); return; }
    const e = evaluateTrade(A.items, B.items, ctx());
    const nameOf = i => (teams.length ? teamName(state, S.sides[i].teamId) : `Side ${i ? 'B' : 'A'}`);
    const pct = Math.round(Math.abs(e.gap) * 100);
    const verdict = e.band === 'even' ? `Fair: within ${FAIR_BANDS.even * 100}%.`
      : `${nameOf(e.favors === 'A' ? 0 : 1)} ${e.band === 'slight' ? 'gets a slight edge' : 'wins this trade'} (${pct}%). To even it, ${nameOf(e.favors === 'A' ? 1 : 0)} would get about ${fmt(e.toEven)} more value.`;
    const pos = 50 + Math.max(-50, Math.min(50, e.gap * 100));   // A's edge pushes the marker left
    const meter = h('div', { class: 'relative h-3 rounded bg-gradient-to-r from-sky-200 via-emerald-200 to-amber-200 dark:from-sky-900 dark:via-emerald-900 dark:to-amber-900', role: 'meter', 'aria-valuemin': -50, 'aria-valuemax': 50, 'aria-valuenow': Math.round(e.gap * 100), 'aria-label': 'Fairness' },
      h('div', { class: 'absolute top-[-3px] h-[18px] w-1 rounded bg-slate-900 dark:bg-white', style: `left: calc(${100 - pos}% - 2px)` }));
    const row = (i, raw, adj, tot) => h('div', { class: 'flex justify-between text-sm' }, h('span', {}, `${nameOf(i)} gets`),
      h('span', { class: 'tabular-nums' }, fmt(raw), adj > 0 ? h('span', { class: 'text-xs text-slate-500', title: 'Value adjustment: credit for getting the best single player' }, ` + ${fmt(adj)}`) : null, ' = ', h('b', {}, fmt(tot))));
    // how such calls have turned out: this season's points only, so not in keeper mode, before Week 4 or with a pick in the deal
    const seen = S.mode === 'redraft' && table.proj.inSeason && A.items.length && B.items.length && [...A.items, ...B.items].every(x => x.kind === 'player') ? gapRecord(e.gap) : null;
    const record = seen ? h('p', { class: 'text-xs text-slate-500 dark:text-slate-400', 'data-record': String(seen.trades) }, `Its record: in ${seen.trades} real trades with a gap like this, over two seasons, the side it called ahead gained more lineup points ${seen.often}.${seen.to === 0.3 ? ' Go by what your team needs.' : ''}`) : null;
    const box = h('div', { class: 'rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2' },
      h('h3', { class: 'font-semibold' }, 'Verdict'), h('p', { class: 'text-sm', 'data-verdict': e.band }, verdict), record, meter,
      h('div', { class: 'flex justify-between text-xs text-slate-500 dark:text-slate-400' }, h('span', {}, `${nameOf(0)} wins`), h('span', {}, 'even'), h('span', {}, `${nameOf(1)} wins`)),
      row(0, e.rawA, e.adjA, e.totalA), row(1, e.rawB, e.adjB, e.totalB));
    // lineup impact: side A's team gives side B's items and gets side A's items, and the other way round
    if (state && A.teamId && B.teamId && A.teamId !== B.teamId && table.proj.inSeason && table.proj.weeks.length) {   // (Dec 22) not in Weeks 1-3: no projections, so no totals
      const pl = it => (it.kind === 'player' ? [it.id] : []);
      const getA = A.items.flatMap(pl), getB = B.items.flatMap(pl), live = m.progress(table.proj.weeks[0]);   // live: this week's games have begun
      // a lineup that hasn't been read leaves the week out for both teams, so the two totals cover the same weeks
      const lines = S.sides.map(s => live?.of(s.teamId) || null), blind = lines.some(n => n && !n.spots), now = lines.map(n => (blind ? { ...n, spots: null } : n)), weeks = countedWeeks(table.proj, now[0]);
      const imp = [0, 1].map(i => lineupImpact({ team: teams.find(t => t.teamId === S.sides[i].teamId), give: i ? getA : getB, get: i ? getB : getA, table, settings, now: now[i] }));
      if (weeks.length) box.append(h('div', { class: 'pt-2 border-t border-slate-100 dark:border-slate-800 text-sm' },
        h('div', { class: 'font-semibold mb-1' }, `Projected starting lineup, week${weeks.length > 1 ? `s ${weeks[0]}–${weeks.at(-1)}` : ` ${weeks[0]}`}`),
        imp.map((x, i) => h('div', { class: 'flex justify-between' }, h('span', {}, nameOf(i)),
          h('span', { class: `tabular-nums ${x.change > 0.05 ? 'text-emerald-700 dark:text-emerald-400' : x.change < -0.05 ? 'text-red-600 dark:text-red-400' : ''}` }, `${fmt(x.before, 1)} → ${fmt(x.after, 1)} pts (${x.change >= 0 ? '+' : ''}${fmt(x.change, 1)})`))),
        h('p', { class: 'mt-1 text-xs text-slate-500 dark:text-slate-400' }, `Each team's best lineup each week from its roster after the trade.${blind ? ` Week ${live.week} isn't counted: its lineups haven't been read.` : live ? ` Week ${live.week}'s games are on: starters who have played count the points they have, and nobody else who has played counts until next week.` : ''}${imp.some(x => x.unread) ? " Some starters' points haven't been read yet, so the totals leave them out; the change is right." : ''}${table.proj.kdst ? '' : ' Kickers and defenses count from their scoring so far.'}`)));   // with the Schedule Edge file they have projections
    }
    result.append(box);
  }

  function drawOpts() {
    const slider = (labelText, min, max, step, value, onInput, show) => {
      const out = h('span', { class: 'tabular-nums w-12 text-right' }, show(value));
      const r = h('input', { type: 'range', min, max, step, value, class: 'flex-1 min-w-0', 'aria-label': labelText });   // min-w-0 (Dec 24, tab audit): a slider's own least width pushed the page sideways on phones under 385 px
      r.addEventListener('input', () => { out.textContent = show(Number(r.value)); onInput(Number(r.value)); drawSides(); drawResult(); });
      return h('label', { class: 'flex items-center gap-2' }, h('span', { class: 'w-44 shrink-0' }, labelText), r, out);
    };
    const kids = [h('summary', { class: 'cursor-pointer font-semibold' }, 'Settings'),
      slider('Value adjustment (0 = off)', 0, 1, 0.05, S.strength, v => { S.strength = v; }, v => `×${v.toFixed(2)}`)];
    if (S.mode === 'keeper') {
      if (!renewed) kids.push(slider('Future discount', FUTURE_DISCOUNT.min, FUTURE_DISCOUNT.max, 0.01, S.discount, v => { S.discount = v; }, v => `${Math.round(v * 100)}%`));
      const surplus = h('input', { type: 'checkbox', checked: S.surplus });
      surplus.addEventListener('change', () => { S.surplus = surplus.checked; draw(); });
      kids.push(h('label', { class: 'flex items-center gap-2' }, surplus, 'Add keeper surplus to player values'));
      const rule = auction
        ? h('input', { type: 'number', min: 0, max: 50, value: S.rule.dollarIncrease, class: 'border rounded px-2 py-1 w-16 bg-white dark:bg-slate-900', 'aria-label': 'Keeper price increase' })
        : h('select', { class: 'border rounded px-2 py-1 bg-white dark:bg-slate-900', 'aria-label': 'Keeper round rule' }, [0, -1, -2, -3].map(o => h('option', { value: o, selected: o === S.rule.roundOffset }, o === 0 ? 'the round he was drafted' : `${-o} round${o < -1 ? 's' : ''} earlier than drafted`)));
      rule.addEventListener('change', () => { if (auction) S.rule.dollarIncrease = Math.max(0, Number(rule.value) || 0); else S.rule.roundOffset = Number(rule.value); draw(); });
      kids.push(h('label', { class: 'flex flex-wrap items-center gap-2' }, auction ? 'A kept player costs his price plus $' : 'A kept player costs', rule,
        h('span', { class: 'text-xs text-slate-500 dark:text-slate-400' }, auction ? `(undrafted: $${rules.waiverDollars}, an RB $${rules.waiverDollarsRB}; up to ${rules.maxKeepYears} years; rules on the Keepers tab)` : `(never later than ${aOrd(rules.minRoundCost)}; undrafted: ${aOrd(Math.max(1, Math.min(rules.minRoundCost, rules.waiverRound + S.rule.roundOffset)))}; up to ${rules.maxKeepYears} years; rules on the Keepers tab)`)));
    }
    kids.push(h('p', { class: 'text-xs text-slate-500 dark:text-slate-400' },
      `The value adjustment credits the side getting the best single player, so two good players don't automatically beat one great one. ×${ADJ.defaultStrength} is the default for FantasyCalc-based values (from the dynasty calculator's backtest).`
      + (S.mode === 'keeper' ? ` ${renewed ? `The ${nextSeason} draft's` : "Next year's"} ${auction ? 'dollars are priced from the draft pool\'s market value per budget dollar' : state ? 'picks are priced as on the Keepers tab: by the players left after the keepers it expects, on average over the round' : 'picks are priced mid-round by overall rank'}${renewed ? ". No future discount: it's this season's draft" : ', minus the future discount'}.` : '')));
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
  function drawFinder() {
    if (!state || teams.length < 2 || !table.proj.inSeason || !table.proj.weeks.length) return;
    const win = tradeWindow(state), day = t => new Date(t).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
    if (win && !win.open) return;   // the page says so at the top (deadlinePassed)
    const pick = h('select', { class: 'border rounded px-2 py-1 text-sm bg-white dark:bg-slate-900', 'aria-label': 'Find trades for' }, teams.map(t => h('option', { value: t.teamId, selected: t.teamId === mine }, `${t.name}${t.teamId === mine ? ' (you)' : ''}`)));
    const go = h('button', { type: 'button', class: `rounded px-3 py-1 text-sm ${ACC}`, 'data-find': '1' }, 'Find trades');
    let run = 0; pick.addEventListener('change', () => { run++; found.replaceChildren(); go.disabled = false; });
    const nm = l => l.map(id => table.byId.get(id)?.name || id).join(' + '), wk = x => `${x >= 0 ? '+' : ''}${fmt(x, 1)}`;
    go.addEventListener('click', async () => {
      const id = ++run, me = teams.find(t => t.teamId === pick.value), live = m.progress(table.proj.weeks[0]), now = t => live?.of(t) || null, list = []; go.disabled = true;
      const others = teams.filter(t => t !== me);
      for (const [i, t] of others.entries()) {
        found.replaceChildren(h('p', { class: 'text-sm text-slate-500 dark:text-slate-400' }, `Looking through ${t.name}'s roster (${i + 1} of ${others.length})…`));
        await new Promise(r => setTimeout(r)); if (id !== run) return;   // lets the page draw between teams; another search or tab ends this one
        const x = bestSwap(me, t, { ...ctx(), keeper: false }, now); if (x) list.push(x);
      }
      go.disabled = false; list.sort((x, y) => y.mine - x.mine);
      found.replaceChildren(...(list.length ? list.slice(0, FINDER.show).map(x => h('div', { class: 'rounded border border-slate-200 dark:border-slate-800 p-2 text-sm', 'data-swap': x.teamId },
        h('div', { class: 'flex items-start justify-between gap-2' }, h('div', {}, h('div', {}, h('b', {}, 'Give '), nm(x.give)), h('div', {}, h('b', {}, 'Get '), `${nm(x.get)} from ${teamName(state, x.teamId)}`)),
          h('button', { type: 'button', class: 'underline shrink-0', onclick: () => { S.sides[0] = { teamId: me.teamId, items: x.get.map(p => ({ kind: 'player', id: p })) }; S.sides[1] = { teamId: x.teamId, items: x.give.map(p => ({ kind: 'player', id: p })) }; draw(); sidesBox.scrollIntoView({ block: 'start' }); } }, 'Open in the calc')),
        h('div', { class: 'mt-1 text-xs text-slate-500 dark:text-slate-400' }, `Projected lineup: ${me.name} ${wk(x.mine)} a week, ${teamName(state, x.teamId)} ${wk(x.theirs)}${
          mustDrop(me, state.settings, x.give.length, x.get.length) ? `. ${me.name} would have to drop a player` : mustDrop(teams.find(t => t.teamId === x.teamId), state.settings, x.get.length, x.give.length) ? `. ${teamName(state, x.teamId)} would have to drop a player` : ''}`)))
        : [h('p', { class: 'text-sm text-slate-500 dark:text-slate-400' }, live && !now(me.teamId)?.spots ? "This week's games are on and its lineups haven't been read. Sync again to search." : 'No fair swap found that helps both lineups.')]));
    });
    finder.append(h('h3', { class: 'font-semibold' }, 'Find a trade'),
      h('p', { class: 'text-xs text-slate-500 dark:text-slate-400' }, `The best fair swap with each other team (1 for 1, 2 for 1 or 1 for 2) that lifts both projected lineups, up to ${FINDER.show}. Tested on 696 other leagues over two seasons: teams really gained half to two thirds of the points shown, and any one swap helped them 55 to 58% of the time. Whether the other manager says yes is another matter${win ? '.' : ', and your league may have a trade deadline.'}${win?.lastWeek ? ` Trades close after Week ${win.lastWeek}'s games.` : win?.until ? ` Trades close ${day(win.until)}.` : ''}${S.mode === 'keeper' ? ' This season only: keeper value isn\'t counted.' : ''}`),
      h('div', { class: 'mt-2 flex flex-wrap items-center gap-2' }, pick, go), found);
  }

  const drawSides = () => sidesBox.replaceChildren(sideCard(0), sideCard(1));
  function draw() { drawMode(); drawSides(); drawResult(); drawOpts(); }

  const warn = warnings([deadlinePassed(state), ...m.notes(['league', 'ros', 'values', 'kdst', ...(state ? ['sleeper', 'week', 'depth', 'clock', 'lineups'] : [])])].filter(Boolean));
  if (warn) el.append(warn);
  el.append(
    h('p', { class: 'text-sm text-slate-600 dark:text-slate-300' }, state
      ? 'Pick the two teams, then add what each side gets. Values use your league\'s scoring and lineup.'
      : 'Add what each side gets. No league synced: values for a 12-team, 1-QB PPR league (sync one on the League tab for its own scoring, rosters and picks).'),
    modeBox, datalist, sidesBox, result, finder, opts);
  drawFinder(); draw();
}
