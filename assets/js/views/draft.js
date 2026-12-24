// Live Draft Board (Phase 4). The synced league's draft: the board (snake grid or auction log) with keepers marked,
// live polling while the draft is on (every pick not on the board yet is added), the snake best-available list in the
// Pre-Season tab's order (ADP moved by the tested calls, with its Target / Avoid / Dart badges and odds), and
// auction pricing (Base / Inflated / Max Bid), opponents' buying power and budget-drain nominations.
// After the season's draft is done, "Next draft" plans the next one: the Keepers tab's keepers (its locks and picks)
// placed in the round or at the price they cost, in the projected draft order.
import { h, ACC, warnings } from './dom.js?v=3fb192dc';
import { getModel, fmt, myTeam, teamName } from '../model.js?v=63872ed5';
import { save, load } from '../state/leagueState.js?v=23d65e3d';
import { marketFormat } from '../engines/trade.js?v=68a62628';
import { buildKeeperCtx, solve } from '../engines/keeper.js?v=aff17af0';
import { ALPHA, TILT, oneQb, marketDollars, draftValues, draftVorp, baseDollars, keeperInflation, liveInflation } from '../engines/auction.js?v=5e00516c';
import { boardGrid, rosterNeeds, bestAvailable, drainNominations } from '../engines/draft.js?v=3b7b0d23';
import { pollSleeperDraft, sleeperDraftNow } from '../adapters/sleeper.js?v=799e8781';
import { pollEspnDraft } from '../adapters/espn.js?v=29ecf762';
import { savedKeeperRules, savedKeeperLocks } from './keepers.js?v=9eaecf1d';
import { rankBoard, draftLists, fitFor, priceAge, isSuperflex } from '../engines/preseason.js?v=bdb68c3c';
import { LIST_BADGE } from './preseason.js?v=0ed7266f';

// Polling interval while a draft is on: 10 s for Sleeper (a pick clock is usually 30 s or more, so a new pick shows
// within a third of one); 20 s for ESPN (each poll re-reads the whole league). Judgement, not measured.
export const POLL_MS = { sleeper: 10000, espn: 20000 };
// Display only: 40 best-available rows, 60 auction prices, slider steps of 0.05 (judgement: enough to scroll a round or
// two ahead without a long page).

const CELL = { QB: 'bg-rose-50 dark:bg-rose-950', RB: 'bg-emerald-50 dark:bg-emerald-950', WR: 'bg-sky-50 dark:bg-sky-950', TE: 'bg-amber-50 dark:bg-amber-950', K: 'bg-violet-50 dark:bg-violet-950', DST: 'bg-slate-100 dark:bg-slate-800' };
const ord = n => `${n}${['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : (n % 10 < 4 ? n % 10 : 0)] || 'th'}`;
const short = n => { const p = String(n || '').split(' '); return p.length > 1 ? `${p[0][0]}. ${p.slice(1).join(' ')}` : n; };

/** The Pre-Season tab's board for each season that has one, in its order: Map season -> {rows, lists}. Kickers and defenses
 *  join by ADP. Empty when the files can't be read: the page then lists players by market value, as it did before. */
async function tabOrders(seasons, settings) {
  const out = new Map(), get = async u => { const r = await fetch(u, { cache: 'no-cache' }); if (!r.ok) throw new Error(u); return r.json(); };
  try {
    const [index, model] = await Promise.all([get('./data/preseason/index.json'), get('./data/preseason_model.json')]);
    for (const s of seasons) {
      if (!(index.boards || []).some(b => b.season === s && b.status === 'ready' && b.players > 0)) continue;
      const b = await get(`./data/preseason/${s}.json`), curves = fitFor(model.curves, s);
      const ranked = rankBoard(b.players, curves, settings), kd = (b.kdst || []).map(p => ({ ...p, price: p.adp, adjAdp: p.adp, spots: 0 }));
      out.set(s, { rows: [...ranked, ...kd].sort((x, y) => x.adjAdp - y.adjAdp), lists: draftLists(ranked, settings.numTeams), age: b.kind === 'upcoming' ? priceAge(b.built, s) : null });
    }
  } catch { /* no order from the tab: the market-value list still works */ }
  return out;
}

export async function render(el) {
  el.append(h('h2', { class: 'text-xl font-semibold mb-1' }, 'Draft'));
  const status = h('p', { class: 'text-sm text-slate-500 dark:text-slate-400', role: 'status' }, 'Loading…');
  el.append(status);
  let m;
  try { m = await getModel(); } catch (e) { status.textContent = `Couldn't load the player data (${e.message}). Try again in a moment.`; status.className = 'text-sm text-red-600'; return; }
  const { state, table, values, index } = m;
  if (!state) { status.textContent = 'Sync a league on the League tab to see its draft board.'; return; }
  const orders = await tabOrders([state.season, state.season + 1], state.settings);
  status.remove();
  const auction = state.draftType === 'auction', mine = myTeam(state), N = state.settings.numTeams;
  const minBid = state.settings.auction?.minBid ?? 1;
  const rows = draftVorp(draftValues(table, state), state.settings, state, id => index.player(id));
  const rowById = new Map(rows.map(r => [r.id, r]));
  const nameOf = id => rowById.get(id)?.name || state.players[id]?.name || id;
  const posOf = id => rowById.get(id)?.pos || state.players[id]?.pos || '';
  // opens on the next-draft plan once a keeper league's draft is done; a redraft league has no plan, so it stays on the board
  const S = { view: state.draft.status === 'complete' && state.mode === 'keeper' ? 'plan' : 'live', pos: 'All', needOnly: false, alpha: ALPHA.default, tilt: TILT.default, spread: 'top', q: '' };

  // the next draft's keepers, from the Keepers tab (its rules and locks); keeper leagues only
  function plan() {
    if (state.mode !== 'keeper') return null;
    const ctx = buildKeeperCtx({ state, values, format: marketFormat(state.settings), names: id => index.player(id), rules: savedKeeperRules(state.leagueId), locks: savedKeeperLocks(state.leagueId) });
    const res = solve(ctx);
    const kept = [...res.kept].map(pid => ({ playerId: pid, teamId: res.keeperTeam.get(pid), round: res.effRound.get(pid) ?? ctx.seqOf(pid)[0], cost: ctx.seqOf(pid)[0] }));
    const slotToTeam = Object.fromEntries(Object.entries(ctx.teamSlot).map(([t, s]) => [String(s), t]));
    return { kept, slotToTeam, season: ctx.nextSeason, own: ctx.own, orderSet: ctx.orderSet };
  }

  const body = h('div', { class: 'space-y-4' }), warn = warnings(m.notes(['league', 'values']));
  if (warn) el.append(warn);
  el.append(body);
  let timer = null, pollFailed = false;

  function draw() {
    const P = S.view === 'plan' ? plan() : null;
    const live = S.view === 'live';
    const picks = live ? state.draft.picks : [];
    const keepers = live ? state.draft.picks.filter(p => p.isKeeper).map(p => ({ playerId: p.playerId, teamId: p.teamId, round: p.round, cost: auction ? p.amount : p.round, placed: true }))
      : (P?.kept || []);
    const taken = new Set([...picks.map(p => p.playerId), ...keepers.map(k => k.playerId)]);
    const kids = [];

    // header: whose draft, its state, the view switch
    const label = live
      ? `${state.season} draft · ${state.platform === 'espn' ? 'ESPN' : 'Sleeper'} · ${auction ? 'auction' : `${state.draft.order === 'linear' ? 'linear' : `snake${state.draft.reversalRound > 0 ? ` with a round ${state.draft.reversalRound} reversal` : ''}`}, ${state.draft.rounds} rounds`} · ${state.draft.status === 'drafting' ? 'live: new picks every few seconds' : state.draft.status === 'complete' ? `done (${picks.length} picks)` : 'not started yet: the board fills in as picks are made'}`
      : `${P ? P.season : state.season + 1} draft plan · keepers from the Keepers tab, in ${P?.orderSet ? "the league's draft order" : P?.own ? 'no set order yet' : 'the projected order (worst record first)'}`;
    const tabs = h('div', { class: 'inline-flex rounded border border-slate-300 dark:border-slate-700 overflow-hidden text-sm', role: 'group', 'aria-label': 'Draft' },
      ...[['live', `${state.season} draft`], ...(state.mode === 'keeper' ? [['plan', 'Next draft']] : [])].map(([k, t]) => h('button', { type: 'button', 'data-dview': k, 'aria-pressed': String(S.view === k), class: `px-3 py-1 ${S.view === k ? ACC : 'bg-white dark:bg-slate-900'}`, onclick: () => { S.view = k; draw(); } }, t)));
    kids.push(h('div', { class: 'flex flex-wrap items-center gap-3' }, tabs, h('p', { class: 'text-sm text-slate-600 dark:text-slate-300', 'data-draft-status': state.draft.status }, label)));
    if (live && pollFailed) kids.push(h('p', { class: 'text-sm text-amber-700 dark:text-amber-300', 'data-poll-error': '1' }, state.platform === 'espn'
      ? "Couldn't read new picks. A private ESPN league can't be followed live (your cookies aren't kept), so sync it again on My League to update the board."
      : "Couldn't read new picks just now; trying again."));
    if (!live && !P) kids.push(h('p', { class: 'text-sm' }, 'Not a keeper league: the next draft starts empty.'));
    if (live && !state.draft.draftId && !state.draft.picks.length) kids.push(h('p', { class: 'text-sm' }, "This league has no draft set up yet. Once it does, sync the league again and the board shows it."));

    if (!auction) kids.push(snakeBoard(live ? state.draft.slotToTeam : P?.slotToTeam || {}, picks, live ? [] : (P?.kept || []), live ? state.season : P?.season ?? state.season + 1));
    else kids.push(auctionPanel(picks, keepers, live, orders.get(live ? state.season : P?.season ?? state.season + 1)));
    // your needs count your picks so far, or in the plan your planned keepers
    if (!auction) kids.push(bestPanel(taken, live ? picks : keepers.map(k => ({ playerId: k.playerId, teamId: k.teamId })), orders.get(live ? state.season : P?.season ?? state.season + 1)));
    body.replaceChildren(...kids);
  }

  function snakeBoard(slotToTeam, picks, planned, season) {
    const rounds = state.draft.rounds || 15;
    const { grid, off } = boardGrid({ rounds, numTeams: N, slotToTeam, picks, planned: planned.map(k => ({ ...k, round: k.round })), traded: (state.tradedPicks || []).filter(t => t.season === season), order: state.draft.order, reversalRound: state.draft.reversalRound });
    const anyTraded = grid.some(row => row.some(c => c.moved));
    const head = h('tr', {}, h('th', { class: 'sticky left-0 bg-white dark:bg-slate-900 px-1 text-xs' }, 'Rd'),
      ...grid[0].map(c => h('th', { class: `px-1 py-1 text-xs font-semibold min-w-[6.5rem] ${c.teamId === mine ? 'text-[#B85636]' : ''}` }, c.teamId ? teamName(state, c.teamId) : `Slot ${c.slot}`)));
    const body = grid.map(row => h('tr', {}, h('td', { class: 'sticky left-0 bg-white dark:bg-slate-900 px-1 text-xs text-slate-500 dark:text-slate-400' }, String(row[0].round)),
      ...row.map(c => {
        const id = c.pick?.playerId || c.planned?.playerId, pos = id ? posOf(id) : '';
        const kept = c.keeper || !!c.planned;
        return h('td', { class: `align-top px-1 py-1 text-xs border border-slate-200 dark:border-slate-800 ${id ? CELL[pos] || '' : ''} ${c.ownerId === mine ? 'ring-1 ring-inset ring-[#D97757]' : ''} ${c.planned ? 'outline-dashed outline-1 outline-[#D97757]' : ''}`, 'data-pick': String(c.pickNo), ...(kept ? { 'data-keeper': c.planned ? 'planned' : 'placed' } : {}), ...(c.moved ? { 'data-traded': c.ownerId, title: `${teamName(state, c.ownerId)} has this pick (from ${teamName(state, c.teamId)})` } : {}) },
          id ? [h('div', { class: 'font-semibold truncate', 'data-player': id }, short(nameOf(id))), h('div', { class: 'text-[10px] text-slate-500 dark:text-slate-400' }, `${pos}${kept ? ' · keeper' : ''}`)]
            : h('div', { class: 'text-[10px] text-slate-500 dark:text-slate-400' }, `${c.round}.${String(c.pickNo - (c.round - 1) * N).padStart(2, '0')}`),
          c.moved ? h('div', { class: 'text-[10px] font-semibold truncate' }, `→ ${teamName(state, c.ownerId)}`) : null);
      })));
    const wrap = h('section', { class: 'rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2', 'aria-label': 'Draft board' },
      h('div', { class: 'overflow-x-auto', tabindex: '0', role: 'region', 'aria-label': 'Draft board, scrolls sideways' }, h('table', { class: 'border-collapse text-left' }, h('thead', {}, head), h('tbody', {}, body))),
      h('p', { class: 'mt-2 text-xs text-slate-500 dark:text-slate-400' }, `Your picks have an orange edge.${anyTraded ? ' A traded pick stays in its first team\'s column, with an arrow to the team that has it now.' : ''} Keepers say "keeper"; planned ones (Keepers tab) have a dashed orange outline in the round they cost.`));
    if (off.length) wrap.append(h('p', { class: 'mt-1 text-xs text-amber-700 dark:text-amber-300' }, `Not placed (their team has no pick there): ${off.map(k => `${nameOf(k.playerId)} (${teamName(state, k.teamId)}, ${ord(k.round)})`).join(', ')}.`));
    return wrap;
  }

  function myNeeds(picks) {
    const ids = picks.filter(p => p.teamId === mine).map(p => p.playerId);
    return rosterNeeds(ids.map(id => ({ id, pos: posOf(id), vorp: rowById.get(id)?.vorp ?? 0 })), state.settings.starterSlots);
  }

  const badge = kind => kind ? [' ', h('span', { class: `text-[10px] px-1.5 rounded ${LIST_BADGE[kind][1]}`, 'data-list-badge': kind }, LIST_BADGE[kind][0])] : null;   // the space lets a phone's narrow column wrap

  function bestPanel(taken, picks, order) {
    const needs = myNeeds(picks), odd = v => (typeof v === 'number' ? `${Math.round(100 * v)}%` : '—');
    // the Pre-Season tab's order when it has a board for this draft; else market value over replacement
    let list = order ? order.rows.filter(r => !taken.has(r.id)).map(r => ({ ...r, need: (needs[r.pos] || 0) > 0 })) : bestAvailable(rows, taken, needs, 400);
    if (S.pos !== 'All') list = list.filter(r => r.pos === S.pos);
    if (S.needOnly) list = list.filter(r => r.need);
    list = list.slice(0, 40);
    const chips = h('div', { class: 'flex flex-wrap gap-1 text-sm' }, ...['All', 'QB', 'RB', 'WR', 'TE', 'K', 'DST'].map(p => h('button', { type: 'button', 'aria-pressed': String(S.pos === p), class: `px-2 py-1 rounded ${S.pos === p ? ACC : 'bg-slate-100 dark:bg-slate-800'}`, onclick: () => { S.pos = p; draw(); } }, p)));
    const need = h('input', { type: 'checkbox', checked: S.needOnly, 'aria-label': 'Only positions I still need' });
    need.addEventListener('change', () => { S.needOnly = need.checked; draw(); });
    const td = (cls, ...c) => h('td', { class: `py-1 pr-1 sm:pr-2 ${cls}` }, ...c), num = 'tabular-nums';
    const cells = order
      ? r => [td(num, fmt(r.price, 1)), td(`${num} ${r.spots > 0 ? 'text-emerald-700 dark:text-emerald-300' : r.spots < 0 ? 'text-rose-700 dark:text-rose-300' : 'text-slate-500 dark:text-slate-400'}`, r.spots ? `${r.spots > 0 ? '▲' : '▼'}${Math.abs(r.spots)}` : '—'), td(num, odd(r.beat)), td(num, odd(r.flop))]
      : r => [td(num, fmt(r.value)), td(num, fmt(r.vorp)), td(num, fmt(r.drop))];
    return h('section', { class: 'rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3', 'aria-label': 'Best available' },
      h('h3', { class: 'font-semibold' }, 'Best available'),
      h('p', { class: 'text-xs text-slate-500 dark:text-slate-400', 'data-best-note': order ? 'tab' : 'market' }, order
        ? `In the Pre-Season tab's order: ADP, with each player moved by his tested call (Move). ${isSuperflex(state.settings) ? "Superflex has only six seasons of prices to test on, and the calls showed no clear gain over ADP there." : "In tests on past seasons it did about as well as plain ADP, maybe a little better, and no fixed plan (zero RB, early QB) did clearly better. In that test nobody took a second quarterback or tight end before round 10, which this list won't stop you from doing."} Beats price / Flops: his odds. Need = a starting spot you haven't filled.${order.age ? ` Prices from ${order.age.date}.` : ''}`
        : "By market value over replacement: the Pre-Season tab has no board for this draft yet. Drop = how much is lost if you wait for the next one at his position. Need = a starting spot you haven't filled."),
      ...(order?.age?.stale ? [h('p', { class: 'mt-1 text-sm text-rose-700 dark:text-rose-300', role: 'alert', 'data-stale': '1' }, `These prices are from ${order.age.date}. They update every morning, so something is wrong with the daily update. Check Sleeper's ADP before you pick.`)] : []),
      h('div', { class: 'mt-2 flex flex-wrap items-center gap-3' }, chips, h('label', { class: 'flex items-center gap-1 text-sm' }, need, 'Need only')),
      h('div', { class: 'overflow-x-auto' }, h('table', { class: 'mt-2 w-full text-sm', 'data-best': '1' },
        h('thead', {}, h('tr', { class: 'text-left text-xs text-slate-500 dark:text-slate-400' }, ...(order ? ['#', 'Player', 'ADP', 'Move', 'Beats price', 'Flops', ''] : ['#', 'Player', 'Value', 'Over repl.', 'Drop', '']).map(t => h('th', { class: 'py-1 pr-1 sm:pr-2' }, t)))),
        h('tbody', {}, ...list.map((r, i) => h('tr', { class: 'border-t border-slate-100 dark:border-slate-800', 'data-best-player': r.id },
          td('text-slate-500 dark:text-slate-400', String(i + 1)),
          td('', r.name, badge(order?.lists.get(r.id)), r.inj ? [' ', h('span', { class: `text-[10px] px-1.5 rounded ${LIST_BADGE.avoid[1]}` }, r.inj)] : null, ' ',
            h('span', { class: 'block sm:inline text-xs text-slate-500 dark:text-slate-400' }, `${r.pos}${r.nflTeam || r.team ? ' · ' + (r.nflTeam || r.team) : ''}`)),
          ...cells(r),
          h('td', { class: 'py-1 text-xs text-emerald-700 dark:text-emerald-300' }, r.need ? 'need' : '')))))));
  }

  function auctionPanel(picks, keepers, live, order) {
    const teams = state.teams;
    const real = oneQb(state.settings), adp = new Map((order?.rows || []).map(r => [r.id, r.adp])), K = real ? TILT : ALPHA, key = real ? 'tilt' : 'alpha';
    const B = real ? marketDollars(rows, { settings: state.settings, teams, minBid, tilt: S.tilt, adp }) : baseDollars(rows, { settings: state.settings, teams, minBid, alpha: S.alpha });
    // before any pick: Layer 1 (keepers known but not bought yet); once picks are in (keepers placed in the draft are
    // picks with their price): Layer 2
    // (Dec 23, audit) a finished auction has no live prices: what's left over used to push the players nobody bought to several times their price
    const done = live && state.draft.status === 'complete', L2 = picks.length ? liveInflation(B, { picks, teams, settings: state.settings }) : null;
    const L1 = !L2 && keepers.length ? keeperInflation(B, keepers.map(k => ({ id: k.playerId, cost: k.cost })), S.spread) : null;
    const price = id => done ? B.base.get(id) : L2 ? L2.live.get(id) : L1 ? L1.inflated.get(id) : B.base.get(id);
    const meT = L2?.teams.find(t => t.teamId === mine);
    const spots = B.N / N, myKeep = keepers.filter(k => k.teamId === mine);
    const myBudget = teams.find(t => t.teamId === mine)?.auctionBudget || state.settings.auction?.budget || 200;
    const myMax = meT ? meT.maxBid : Math.max(0, myBudget - myKeep.reduce((a, k) => a + (Number(k.cost) || 0), 0) - (spots - myKeep.length - 1) * minBid);
    const taken = new Set([...picks.map(p => p.playerId), ...keepers.map(k => k.playerId)]);
    const needs = myNeeds(live ? picks : keepers.map(k => ({ playerId: k.playerId, teamId: k.teamId })));
    const avail = rows.filter(r => !taken.has(r.id) && (B.base.get(r.id) || 0) > 0).sort((a, b) => B.base.get(b.id) - B.base.get(a.id)).slice(0, 60);

    const alpha = h('input', { type: 'range', min: K.min, max: K.max, step: 0.05, value: S[key], 'aria-label': 'Studs and duds' });
    alpha.addEventListener('change', () => { S[key] = Number(alpha.value); draw(); });
    const spread = h('div', { class: 'inline-flex rounded border border-slate-300 dark:border-slate-700 overflow-hidden text-sm', role: 'group', 'aria-label': 'Keeper inflation spread' },
      ...[['top', 'Top-heavy'], ['flat', 'Flat']].map(([k, t]) => h('button', { type: 'button', 'aria-pressed': String(S.spread === k), class: `px-3 py-1 ${S.spread === k ? ACC : 'bg-white dark:bg-slate-900'}`, onclick: () => { S.spread = k; draw(); } }, t)));
    const factor = L2 ? L2.factor : L1 ? L1.factor : 1;
    const note = done ? "This auction is over: base prices, for the players nobody bought." : L2 ? `Live inflation ×${factor.toFixed(2)}: $${fmt(L2.cash)} left across the league for ${fmt(B.N - taken.size)} roster spots.`
      : L1 ? `Keeper inflation ×${factor.toFixed(2)}: keepers cost $${fmt(L1.keeperCost)} and take ${keepers.length} spots, so the rest of the money chases fewer players.` : 'No keepers or picks yet: inflated = base.';
    const priceT = h('table', { class: 'mt-2 w-full text-sm', 'data-prices': '1' },
      h('thead', {}, h('tr', { class: 'text-left text-xs text-slate-500 dark:text-slate-400' }, ...['Player', 'Base', 'Inflated', 'Max bid', ''].map(t => h('th', { class: 'py-1 pr-2' }, t)))),
      h('tbody', {}, ...avail.map(r => {
        const inf = price(r.id) || 0;
        return h('tr', { class: 'border-t border-slate-100 dark:border-slate-800' },
          h('td', { class: 'py-1 pr-2' }, `${r.name} `, h('span', { class: 'text-xs text-slate-500 dark:text-slate-400' }, r.pos), badge(order?.lists.get(r.id))),
          h('td', { class: 'py-1 pr-2 tabular-nums' }, `$${Math.round(B.base.get(r.id))}`), h('td', { class: 'py-1 pr-2 tabular-nums font-semibold' }, `$${Math.round(inf)}`),
          h('td', { class: 'py-1 pr-2 tabular-nums' }, `$${Math.max(0, Math.round(Math.min(inf, myMax)))}`),
          h('td', { class: 'py-1 text-xs text-emerald-700 dark:text-emerald-300' }, (needs[r.pos] || 0) > 0 ? 'need' : ''));
      })));
    // before the draft: each team's budget less its planned keepers' prices, its spots less its keepers
    const power = (L2 ? L2.teams : teams.map(t => {
      const ks = keepers.filter(k => k.teamId === t.teamId), cash = t.auctionBudget - ks.reduce((a, k) => a + (Number(k.cost) || 0), 0), open = spots - ks.length;
      return { teamId: t.teamId, name: t.name, remainingCash: cash, openSpots: open, maxBid: open > 0 ? Math.max(0, cash - (open - 1) * minBid) : 0 };
    })).sort((a, b) => b.maxBid - a.maxBid);
    const powerT = h('table', { class: 'mt-2 w-full text-sm', 'data-power': '1' },
      h('thead', {}, h('tr', { class: 'text-left text-xs text-slate-500 dark:text-slate-400' }, ...['Team', 'Cash left', 'Open spots', 'Max legal bid'].map(t => h('th', { class: 'py-1 pr-2' }, t)))),
      h('tbody', {}, ...power.map(t => h('tr', { class: `border-t border-slate-100 dark:border-slate-800 ${t.teamId === mine ? 'font-semibold text-[#B85636]' : ''}` },
        h('td', { class: 'py-1 pr-2' }, t.name || teamName(state, t.teamId)), h('td', { class: 'py-1 pr-2 tabular-nums' }, `$${fmt(t.remainingCash)}`), h('td', { class: 'py-1 pr-2 tabular-nums' }, fmt(t.openSpots)), h('td', { class: 'py-1 pr-2 tabular-nums' }, `$${fmt(t.maxBid)}`)))));
    const drain = done ? [] : drainNominations(L2 ? L2.live : L1 ? L1.inflated : B.base, rows, taken, needs);
    const log = [...keepers.filter(k => !k.placed).map(k => ({ ...k, amount: k.cost, isKeeper: true, planned: true })), ...picks].map(p =>
      h('li', { class: 'flex justify-between gap-2', ...(p.isKeeper ? { 'data-keeper': p.planned ? 'planned' : 'placed' } : {}) }, h('span', {}, `${nameOf(p.playerId)} `, h('span', { class: 'text-xs text-slate-500 dark:text-slate-400' }, `${posOf(p.playerId)} · ${teamName(state, p.teamId)}${p.isKeeper ? (p.planned ? ' · planned keeper' : ' · keeper') : ''}`)), h('span', { class: 'tabular-nums' }, `$${fmt(p.amount)}`)));
    const card = (t, ...c) => h('section', { class: 'rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3', 'aria-label': t }, h('h3', { class: 'font-semibold' }, t), ...c);
    return h('div', { class: 'grid gap-4 lg:grid-cols-2' },
      card('Prices', h('p', { class: 'text-xs text-slate-500 dark:text-slate-400' }, `Base: ${real ? `what players drafted about there went for in 176 real 2026 auctions, scaled to this league's $${fmt(B.totalBudget)}. On 398 other auctions it missed by about $4 a player of a $200 budget.` : `value over replacement turned into dollars (the top ${B.N} players; the rest of a $${fmt(B.totalBudget)} league budget after $${minBid} a roster spot, by value^${S.alpha.toFixed(2)}).`} Inflated: after keepers or picks so far. Max bid: the inflated price, capped at what you can legally bid. `, note),
        // the badges were tested in snake drafts only: say they aren't about these dollars
        ...(order ? [h('p', { class: 'mt-1 text-xs text-slate-500 dark:text-slate-400', 'data-badge-note': '1' }, `Target, Avoid and Dart badges come from the Pre-Season tab: its calls against ADP, tested in snake drafts. They aren't part of these prices${real ? '' : ", which haven't been tested against real auctions"}.`)] : []),
        h('div', { class: 'mt-2 flex flex-wrap items-center gap-3 text-sm' }, h('label', { class: 'flex items-center gap-2' }, 'Studs and duds', alpha, h('span', { class: 'tabular-nums' }, S[key].toFixed(2))), L2 ? null : spread),
        h('div', { class: 'overflow-x-auto' }, priceT)),
      h('div', { class: 'space-y-4' },
        card("Opponents' buying power", powerT),
        card('Nominate to drain budgets', h('p', { class: 'text-xs text-slate-500 dark:text-slate-400' }, "Pricey players at positions you've filled: nominate them so others spend."),
          h('ul', { class: 'mt-2 text-sm space-y-1', 'data-drain': '1' }, ...drain.map(r => h('li', { class: 'flex justify-between' }, h('span', {}, `${r.name} `, h('span', { class: 'text-xs text-slate-500 dark:text-slate-400' }, r.pos)), h('span', { class: 'tabular-nums' }, `$${Math.round((L2 ? L2.live : L1 ? L1.inflated : B.base).get(r.id))}`))))),
        card(live ? 'Keepers and picks' : 'Planned keepers', h('ul', { class: 'mt-2 text-sm space-y-1', 'data-log': '1' }, ...log))));
  }

  // live polling while the draft is on (and while waiting for it to start), only while this tab is open
  let polling = false;   // one poll at a time: a slow read (ESPN re-reads the whole league) never overlaps the next
  async function poll() {
    if (!el.isConnected) { clearInterval(timer); return; }
    if (S.view !== 'live' || polling) return;
    polling = true;
    try {
      let added = [];
      const look = () => `${state.draft.status}|${JSON.stringify(state.draft.slotToTeam)}`, before = look();   // (Dec 23, audit) "drafting now", and an order drawn since the sync, show with the next poll
      if (state.platform === 'sleeper') {
        added = await pollSleeperDraft(state, { index });
        const now = await sleeperDraftNow(state.draft.draftId);
        state.draft.status = now.status; if (Object.keys(now.slotToTeam).length) state.draft.slotToTeam = now.slotToTeam;
      } else if (state.platform === 'espn') {
        added = await pollEspnDraft(state, { index });
      }
      // the tab was left, or the league re-synced, while this read was out: its copy is stale, so don't save or draw
      if (!el.isConnected) { clearInterval(timer); return; }
      const stored = load()?.state;
      if (stored && (stored.leagueId !== state.leagueId || stored.syncedAt !== state.syncedAt)) { clearInterval(timer); return; }
      const was = pollFailed, moved = added.length || look() !== before; pollFailed = false;
      if (moved || state.draft.status === 'complete') { try { save(state); } catch { /* not remembered */ } }
      if (moved || state.draft.status === 'complete' || was) draw();
      if (state.draft.status === 'complete') clearInterval(timer);
    } catch {
      // a missed poll: say so (a private ESPN league always misses), and the next one tries again
      if (!pollFailed) { pollFailed = true; draw(); }
    } finally { polling = false; }
  }
  draw();
  if (state.draft.draftId && state.draft.status !== 'complete') timer = setInterval(poll, POLL_MS[state.platform] || POLL_MS.espn);
}
