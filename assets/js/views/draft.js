// Live Draft Board (Phase 4). The synced league's draft: the board (snake grid or auction log) with keepers marked,
// live polling while the draft is on (every pick not on the board yet is added), the draft assistant for your next pick
// (engines/assistant.js), the snake best-available list in ADP order (the Pre-Season tab's Target / Avoid badges and odds beside it), and
// auction pricing (Base / Inflated / Max Bid), opponents' buying power and budget-drain nominations.
// (Dec 24, owner) Snake drafts have three views: Picks (the grid), Players (every player as a tile in ADP order, greyed out once
// he's drafted) and Odds (the chance each player is still there at your picks: engines/availability.js).
// After the season's draft is done, "Next draft" plans the next one: the Keepers tab's keepers (its locks and picks)
// placed in the round or at the price they cost, in the projected draft order.
import { h, ACC, warnings, segGroup, segBtn, searchKey } from './dom.js?v=f1d33c6b';
import { getModel, fmt, myTeam, teamName } from '../model.js?v=6b0cd072';
import { save, load } from '../state/leagueState.js?v=08fe8704';
import { ALPHA, TILT, oneQb, marketDollars, draftValues, draftVorp, baseDollars, keeperInflation, liveInflation } from '../engines/auction.js?v=464f5b72';
import { boardGrid, rosterNeeds, bestAvailable, drainNominations } from '../engines/draft.js?v=3b809aef';
import { boardOdds, SLID } from '../engines/availability.js?v=ca69738f';
import { assist, auctionAssist, openStarts, withHand, withSold, saleProblem, byName, COSTLY } from '../engines/assistant.js?v=c0ffb403';
import { pollSleeperDraft, sleeperDraftNow, sleeperLeagueNow } from '../adapters/sleeper.js?v=5d241e91';
import { pollEspnDraft } from '../adapters/espn.js?v=da3dd8b3';
import { ESPN_WORKER_URL } from '../config.js?v=80027ecf';
import { nextDraft } from './nextDraft.js?v=8b00f303';
import { fitFor, priceAge, isSuperflex } from '../engines/preseason.js?v=99d3a025';
import { boardNow } from '../engines/editions.js?v=51256a8b';
import { LIST_BADGE } from './preseason.js?v=62e5e474';

// How often new picks are read while a draft is on (Jan 1 2027, the owner: "update basically constantly during a draft"): every 3 s from Sleeper (two small
// reads, 40 a minute; Sleeper asks for under 1,000) and every 5 s from ESPN (the draft's part of the league only). Before a draft starts, and after a read that
// failed, WAIT_MS: nothing is going on, or the site needs a rest. Judgement, not measured.
export const POLL_MS = { sleeper: 3000, espn: 5000 }, WAIT_MS = { sleeper: 10000, espn: 20000 };
// Who owns the draft's picks now, and whether the league has started a new draft: Sleeper, every 30 s (two more small reads). Judgement.
const LEAGUE_MS = 30000;
// Display only: 40 best-available rows, 60 auction prices, slider steps of 0.05 (judgement: enough to scroll a round or
// two ahead without a long page).

const CELL = { QB: 'bg-rose-50 dark:bg-rose-950', RB: 'bg-emerald-50 dark:bg-emerald-950', WR: 'bg-sky-50 dark:bg-sky-950', TE: 'bg-amber-50 dark:bg-amber-950', K: 'bg-violet-50 dark:bg-violet-950', DST: 'bg-slate-100 dark:bg-slate-800' };
// heat for a chance: 0 red, 50% yellow, 100% green; darker stops in dark mode, where the text is white
const PC = { QB: 'db-qb', RB: 'db-rb', WR: 'db-wr', TE: 'db-te', K: 'db-k', DST: 'db-dst' };   // whole class names, or the css build drops them
const HEAT = { l: [[230, 124, 115], [255, 214, 102], [87, 187, 138]], d: [[143, 42, 42], [140, 102, 20], [20, 112, 70]] };
const heat = p => { const x = Math.max(0, Math.min(1, p || 0)) * 2, i = Math.min(1, Math.floor(x)), f = x - i, c = H => H[i].map((v, k) => Math.round(v + (H[i + 1][k] - v) * f)).join(','); return `--hl:${c(HEAT.l)};--hd:${c(HEAT.d)}`; };
const pct = p => (p == null ? '—' : p >= 0.995 ? '>99%' : p < 0.005 ? '<1%' : `${Math.round(100 * p)}%`);
export const lessBy = x => { const t = Math.max(0, x).toFixed(1); return Number(t) ? `−${t}` : t; };   // (Dec 24, tab audit) nothing lost by waiting read "−0.0"
const VIEW_KEY = 'rtc_draft_view_v1', BOARDS = [['picks', 'Picks'], ['players', 'Players'], ['odds', 'Odds']];
// picks marked by hand (a slow or private league), by draft; the league's own picks replace them (engines/assistant.js withHand)
const HAND_KEY = 'rtc_draft_hand_v1';
const handSaved = id => { try { const v = JSON.parse(localStorage.getItem(HAND_KEY)); return v && v.draft === id && Array.isArray(v.picks) ? v.picks : []; } catch { return []; } };
const viewSaved = () => { try { const v = localStorage.getItem(VIEW_KEY); return BOARDS.some(([k]) => k === v) ? v : 'picks'; } catch { return 'picks'; } };
const ord = n => `${n}${['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : (n % 10 < 4 ? n % 10 : 0)] || 'th'}`;
const short = n => { const p = String(n || '').split(' '); return p.length > 1 ? `${p[0][0]}. ${p.slice(1).join(' ')}` : n; };

/** The Pre-Season tab's board for each season that has one, in its order: Map season -> {rows, lists}. Late dart throws are left out (Jan 1 2027, the owner: "Drop it for now"). Kickers and defenses
 *  join by ADP. Empty when the files can't be read: the page then lists players by market value, as it did before. */
async function tabOrders(seasons, settings) {
  const out = new Map(), get = async u => { const r = await fetch(u, { cache: 'no-cache' }); if (!r.ok) throw new Error(u); return r.json(); };
  try {
    const [index, model] = await Promise.all([get('./data/preseason/index.json'), get('./data/preseason_model.json')]);
    for (const s of seasons) {
      const has = (index.boards || []).find(b => b.season === s && b.status === 'ready' && b.players > 0); if (!has) continue;
      const b = await get(`./data/preseason/${s}.json`), file = has.editions ? await get(`./data/preseason/editions/${s}.json`) : null;
      const { ranked, lists } = boardNow(b, file, fitFor(model.curves, s), settings), kd = (b.kdst || []).map(p => ({ ...p, price: p.adp, adjAdp: p.adp, spots: 0 }));
      out.set(s, { rows: [...ranked, ...kd].sort((x, y) => x.adjAdp - y.adjAdp), lists: new Map([...lists].filter(([, k]) => k !== 'dart')), age: b.kind === 'upcoming' ? priceAge(b.built, s) : null });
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
  const nameOf = id => rowById.get(id)?.name || state.players[id]?.name || index.player(id)?.name || id;
  const posOf = id => rowById.get(id)?.pos || state.players[id]?.pos || index.player(id)?.pos || '';
  // an ESPN player the site has no ESPN id for comes as "espn:<id>": on this page he's the board's man of that name (engines/assistant.js byName)
  const named = byName([...rows, ...[...orders.values()].flatMap(o => o.rows)]), sameMan = id => (String(id).startsWith('espn:') && named(state.players[id])) || id;
  const lastNo = () => state.draft.picks.reduce((m, p) => Math.max(m, p.isKeeper ? 0 : p.pickNo || 0), 0);   // a keeper sits at his pick from the start
  const joined = auction ? withSold : withHand;   // how the league's own picks replace the ones marked by hand
  // opens on the next-draft plan once a keeper league's draft is done; a redraft league has no plan, so it stays on the board
  const S = { view: state.draft.status === 'complete' && state.mode === 'keeper' ? 'plan' : 'live', pos: 'All', needOnly: false, alpha: ALPHA.default, tilt: TILT.default, spread: 'top', look: '',
    board: viewSaved(), open: null, hand: handSaved(state.draft.draftId), sale: null, every: false, moreP: false, moreO: false };

  // the next draft's keepers, from the Keepers tab (its rules and locks); keeper leagues only
  const plan = () => nextDraft(state, values, index);

  const body = h('div', { class: 'space-y-4' }), warn = warnings(m.notes(['league', 'values']));
  if (warn) el.append(warn);
  el.append(body);
  let timer = null, pollFailed = false, newDraft = false;

  function draw() {
    const P = S.view === 'plan' ? plan() : null;
    const live = S.view === 'live';
    const feed = live ? state.draft.picks.map(p => ({ ...p, playerId: sameMan(p.playerId) })) : [], top = lastNo();
    // a mark made when the league was more than twice as far along is from before the draft was started over (ESPN keeps one id for both)
    if (live && S.hand.length) { const left = state.draft.status === 'complete' ? [] : joined(feed, S.hand.filter(p => !(p.after > 2 * top))).hand; if (left.length !== S.hand.length) setHand(left); }
    const picks = live ? joined(feed, S.hand).picks : [];
    const keepers = live ? picks.filter(p => p.isKeeper).map(p => ({ playerId: p.playerId, teamId: p.teamId, round: p.round, cost: auction ? p.amount : p.round, placed: true }))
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
    if (live && pollFailed && !newDraft) kids.push(h('p', { class: 'text-sm text-amber-700 dark:text-amber-300', 'data-poll-error': '1' }, state.platform === 'espn'
      ? "Couldn't read new picks. A private ESPN league can't be followed live (your cookies aren't kept): mark players as they go with Gone, or sync it again on My League."
      : "Couldn't read new picks just now; trying again."));
    if (live && newDraft) kids.push(h('p', { class: 'text-sm text-amber-700 dark:text-amber-300', 'data-new-draft': '1' }, 'Your league has started a new draft on Sleeper. Sync it again on My League to follow that one.'));
    if (!live && !P) kids.push(h('p', { class: 'text-sm' }, 'Not a keeper league: the next draft starts empty.'));
    if (live && !state.draft.draftId && !state.draft.picks.length) kids.push(h('p', { class: 'text-sm' }, "This league has no draft set up yet. Once it does, sync the league again and the board shows it."));

    if (!auction) {
      const season = live ? state.season : P?.season ?? state.season + 1, B = gridOf(live ? state.draft.slotToTeam : P?.slotToTeam || {}, picks, live ? [] : (P?.kept || []), season), list = pool(orders.get(season));
      const O = boardOdds(list.rows, B.grid, { kept: new Set(keepers.map(k => k.playerId)), me: mine });
      kids.push(assistant(list, O, live ? picks : keepers.map(k => ({ playerId: k.playerId, teamId: k.teamId })), B.grid));
      kids.push(segGroup('Draft board view', ...BOARDS.map(([k, t]) => segBtn(S.board === k, t, { 'data-board': k, onclick: () => { S.board = k; try { localStorage.setItem(VIEW_KEY, k); } catch { /* not remembered */ } draw(); } }, 'px-4 py-2'))));
      kids.push(S.board === 'players' ? playersBoard(list, B, O) : S.board === 'odds' ? oddsBoard(list, B, O) : snakeBoard(B));
    } else kids.push(auctionPanel(picks, keepers, live, orders.get(live ? state.season : P?.season ?? state.season + 1)));
    // your needs count your picks so far, or in the plan your planned keepers
    if (!auction) kids.push(bestPanel(taken, live ? picks : keepers.map(k => ({ playerId: k.playerId, teamId: k.teamId })), orders.get(live ? state.season : P?.season ?? state.season + 1)));
    // a new pick redraws the page: what was scrolled sideways stays where it was
    const wide = () => [...body.querySelectorAll('.overflow-x-auto')], was = wide().map(e => e.scrollLeft), typing = ['sale', 'look'].map(k => [k, document.activeElement?.dataset?.[k]]).find(x => x[1]);
    body.replaceChildren(...kids.filter(Boolean)); if (was.some(Boolean)) wide().forEach((e, i) => { if (was[i]) e.scrollLeft = was[i]; });
    if (typing) body.querySelector(`[data-${typing[0]}="${typing[1]}"]`)?.focus({ preventScroll: true });   // a pick that lands while something is being typed doesn't take the keyboard away
  }

  // marking a player as gone puts him at the pick that's up; the league's own pick takes its place when it comes
  function setHand(list) { S.hand = list; try { if (list.length) localStorage.setItem(HAND_KEY, JSON.stringify({ draft: state.draft.draftId, picks: list })); else localStorage.removeItem(HAND_KEY); } catch { /* this visit only */ } }
  const canMark = () => S.view === 'live' && state.draft.status !== 'complete' && !!state.draft.draftId;
  function goneBtn(r, O, grid, cls = '') {
    const c = canMark() && O.now ? grid.flat().find(x => x.pickNo === O.now) : null; if (!c) return null;
    return h('button', { type: 'button', 'data-gone': r.id, 'aria-label': `${r.name} is gone: mark him drafted at ${cellLabel(c)}`, class: `shrink-0 w-12 rounded py-1 text-xs bg-slate-100 dark:bg-slate-800 ${cls}`,
      onclick: () => { setHand([...S.hand, { pickNo: c.pickNo, round: c.round, teamId: c.ownerId, playerId: r.id, isKeeper: false, after: lastNo() }]); S.open = null; draw(); } }, 'Gone');
  }

  const gridOf = (slotToTeam, picks, planned, season) => {
    const rounds = state.draft.rounds || 15;
    return boardGrid({ rounds, numTeams: N, slotToTeam, picks, planned: planned.map(k => ({ ...k, round: k.round })), traded: (state.tradedPicks || []).filter(t => t.season === season), order: state.draft.order, reversalRound: state.draft.reversalRound });
  };
  // the players the odds and the Players view use, in ADP order: the Pre-Season tab's board when there is one, else market value's order
  function pool(order) {
    const rowsIn = order ? order.rows.filter(r => r.price < 400).map(r => ({ ...r, ppw: r.ppw })) : bestAvailable(rows, new Set(), {}, 400).map((r, i) => ({ ...r, price: i + 1, ppw: undefined }));
    rowsIn.sort((a, b) => a.price - b.price); const n = {};
    rowsIn.forEach((r, i) => { r.spot = i + 1; r.posNo = n[r.pos] = (n[r.pos] || 0) + 1; });
    return { rows: rowsIn, adp: !!order, lists: order?.lists || new Map() };
  }
  const cellLabel = c => `${c.round}.${String(c.pickNo - (c.round - 1) * N).padStart(2, '0')}`;
  const myCells = O => O.open.filter(c => c.ownerId === mine);
  const hm = (p, ...kids) => h('span', { class: 'hm rounded-md px-1.5 py-0.5 text-xs font-bold tabular-nums', style: heat(p) }, ...kids);
  const NOTE = 'text-xs text-slate-500 dark:text-slate-400', PANEL = 'rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3';

  /** The draft assistant: your next pick, what your team still needs, and at each position the best left by ADP, his chance to last to the pick after,
   *  and what waiting costs. Our calls are tags; nothing here is a call on who to take. */
  function assistant(list, O, picks, grid) {
    const me = myCells(O), made = S.view === 'live' ? picks.filter(p => !p.isKeeper).sort((a, b) => a.pickNo - b.pickNo).pop() : null;
    const last = made ? h('p', { class: NOTE, 'data-last': String(made.pickNo) }, `Last pick: ${cellLabel(made)} ${nameOf(made.playerId)} to ${teamName(state, made.teamId)}${made.hand ? ' (marked by you)' : ''}`, S.hand.length ? [' ', h('button', { type: 'button', 'data-undo': '1', class: 'rounded px-2 py-1 bg-slate-100 dark:bg-slate-800', onclick: () => { setHand(S.hand.slice(0, -1)); draw(); } }, `Undo ${short(nameOf(S.hand[S.hand.length - 1].playerId))}`)] : null) : null;
    // your picks are all in: a player marked by mistake can still be taken back
    if (O.done || !me.length) return last && canMark() && S.hand.length ? h('section', { class: PANEL, style: 'border-left:4px solid #D97757', 'aria-label': 'Draft assistant', 'data-next': 'none' }, h('p', {}, h('b', {}, 'You have no picks left')), last) : null;
    const c = me[0], away = O.open.filter(x => x.pickNo < c.pickNo).length, up = c.pickNo === O.now, open = openStarts(picks.filter(p => p.teamId === mine).map(p => posOf(p.playerId) || list.rows.find(r => r.id === p.playerId)?.pos), state.settings.starterSlots);
    const A = assist({ rows: list.rows, odds: O, mine: me.map(x => x.pickNo), open }), then = me[1] ? cellLabel(me[1]) : '', worst = A.tiles.filter(x => x.lost != null).reduce((a, b) => (!a || b.lost > a.lost ? b : a), null);
    const box = p => h('span', { class: 'hm rounded-md py-0.5 text-xs font-bold tabular-nums text-center shrink-0 w-11', style: heat(p) }, pct(p)), cols = [away ? cellLabel(c) : '', then].filter(Boolean);
    const man = ({ row: r, here, back }) => h('li', { class: 'flex items-center gap-1.5 py-1', 'data-man': r.id }, h('div', { class: 'min-w-0 flex-1' }, h('div', { class: 'truncate font-semibold' }, r.name),
      h('div', { class: NOTE }, `${list.adp ? 'ADP' : 'Rank'} ${fmt(r.price, 1)}`, r.inj ? ` · ${r.inj}` : '', badge(list.lists.get(r.id)))), away ? box(here) : null, back == null ? null : box(back), goneBtn(r, O, grid));
    return h('section', { class: PANEL, style: 'border-left:4px solid #D97757', 'aria-label': 'Draft assistant', 'data-next': '1' },
      h('p', {}, h('b', {}, up && state.draft.status === 'drafting' && S.view === 'live' ? `You're on the clock at ${cellLabel(c)}` : `Your next pick: ${cellLabel(c)}`), h('span', { class: 'text-sm text-slate-500' }, away ? ` · ${away} pick${away === 1 ? '' : 's'} away` : up ? ' · up now' : '')),
      last,
      h('p', { class: `mt-1 text-sm ${A.late && open.length ? 'text-rose-700 dark:text-rose-300 font-semibold' : ''}`, 'data-needs': '1' }, open.length ? `Still to start: ${open.map(spotName).join(', ')}. ${me.length} pick${me.length === 1 ? '' : 's'} left${A.late ? ', so each one has to fill a spot' : ''}.` : `Your starting lineup is full. ${me.length} pick${me.length === 1 ? '' : 's'} left for the bench.`),
      A.best ? h('p', { class: 'text-sm', 'data-first': A.best.id }, `${away ? 'Likely best left' : 'Best left'} by ${list.adp ? 'ADP' : 'market value'}: `, h('b', {}, A.best.name), ` (${A.best.pos})${away ? `, ${pct(A.sure)} to be there` : ''}`) : null,
      h('div', { class: 'mt-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5', 'data-wait': '1' }, ...A.tiles.map(x => posTile(x,
        h('div', { class: 'flex items-center gap-1.5' }, ...posHead(x),...(x.men.length ? cols.map(k => h('span', { class: `${NOTE} w-11 text-center shrink-0` }, k)) : []), canMark() && x.men.length ? h('span', { class: 'w-12 shrink-0', 'aria-hidden': 'true' }) : null),
        x.men.length ? h('ul', {}, ...x.men.map(man)) : h('p', { class: `${NOTE} py-1` }, 'Nobody likely to be there.'),
        x.lost != null ? h('p', { class: `text-xs ${x === worst && x.lost >= COSTLY ? 'font-semibold text-rose-700 dark:text-rose-300' : 'text-slate-500 dark:text-slate-400'}`, 'data-lost': x.lost.toFixed(2) }, `Waiting to ${then}: ${lessBy(x.lost)} a week`) : null))),
      h('p', { class: `${NOTE} mt-2` }, `${cols.length ? `The colored numbers are his chance to still be there at ${cols.join(' and ')}${then && away ? ', the second one if you pass on him at the first' : then ? ' if you pass on him now' : ''}. ` : ''}${then ? `Waiting is the points a week you'd expect to lose at that position by passing now. ` : ''}${list.lists.size ? `Target and Avoid are our calls. Drafted straight off our list${oneQb(state.settings) ? '' : ' in one-QB leagues'}, 2012–2026, we about tied plain ADP, so use them to break a tie.${oneQb(state.settings) ? '' : ' Superflex drafts are untested.'}` : ''}${canMark() ? ' Gone marks a player drafted if a pick is slow to show.' : ''}`));
  }

  const spotName = s => `${s.count} ${({ FLEX: 'flex', SF: 'superflex', RB_WR_FLEX: 'RB/WR flex', WR_TE_FLEX: 'WR/TE flex', DST: 'defense', K: 'kicker' })[s.slot] || s.slot}`;
  const posHead = x => [h('b', {}, x.pos), h('span', { class: `flex-1 text-xs ${x.state === 'set' ? 'text-slate-500 dark:text-slate-400' : 'text-emerald-700 dark:text-emerald-300 font-semibold'}` }, x.state === 'need' ? `need ${x.count}` : x.state === 'flex' ? 'flex open' : 'starters set')];
  const posTile = (x, ...kids) => h('div', { class: `${PC[x.pos]} rounded-lg px-2 py-1.5 text-sm border-l-4 bg-slate-50 dark:bg-slate-800/60 min-w-0`, style: 'border-left-color:var(--pc)', 'data-pos': x.pos, 'data-state': x.state }, ...kids);

  /** A sale marked by hand in an auction: who got him and for how much (and who, when he isn't one of the card's own names). What's typed lives in S.sale, so a
   *  redraw keeps it. teams: the buying-power table's, so a sale nobody could make is turned down. */
  function saleForm(teams, taken, others) {
    const s = S.sale, label = r => `${r.name} (${r.pos}${r.nflTeam || r.team ? `, ${r.nflTeam || r.team}` : ''})`, close = () => { S.sale = null; draw(); }, box = 'border rounded px-2 py-1 text-base bg-white dark:bg-slate-900';   // 16px: an iPhone zooms in on a smaller box
    const field = (k, tag, attrs, ...kids) => { const e = h(tag, { 'data-sale': k, class: box, ...attrs }, ...kids); e.value = s[k]; e.addEventListener(tag === 'select' ? 'change' : 'input', () => { s[k] = e.value; if (s.msg) { s.msg = ''; e.form?.querySelector('[role=alert]')?.remove(); } }); return e; };
    const save = () => {
      const key = searchKey(s.q), hits = s.id || !key ? [] : others.filter(r => searchKey(label(r)) === key || searchKey(r.name) === key), id = s.id || (hits.length === 1 ? hits[0].id : null);
      s.msg = hits.length > 1 ? 'Two players have that name: pick one from the list.' : saleProblem({ playerId: id, teamId: s.team, amount: s.amount, teams, taken, minBid });
      if (s.msg) { draw(); return; }
      S.sale = null; setHand([...S.hand, { pickNo: null, round: null, teamId: s.team, playerId: id, isKeeper: false, amount: Number(s.amount), after: lastNo() }]); draw();
    };
    return h('form', { class: 'mt-1 flex flex-wrap items-center gap-1.5', 'data-sale-form': s.id || 'other', 'aria-label': s.id ? `${nameOf(s.id)}: who got him, and for how much` : 'Mark a sale', onsubmit: e => { e.preventDefault(); save(); } },
      s.id ? null : [field('q', 'input', { type: 'text', list: 'sale-names', placeholder: 'Player', 'aria-label': 'Player', autocomplete: 'off', class: `${box} w-full` }), h('datalist', { id: 'sale-names' }, ...others.map(r => h('option', { value: label(r) })))],
      field('team', 'select', { class: `${box} w-full`, 'aria-label': 'Who got him' }, h('option', { value: '' }, 'Who got him?'), ...teams.filter(t => t.openSpots > 0).sort((a, b) => (b.teamId === mine) - (a.teamId === mine)).map(t => h('option', { value: t.teamId }, t.teamId === mine ? `${t.name} (you)` : t.name))),
      h('span', { class: 'flex items-center gap-1' }, '$', field('amount', 'input', { type: 'number', inputmode: 'numeric', min: String(minBid), step: '1', placeholder: 'Price', 'aria-label': 'Price', class: `${box} w-16` })),
      h('button', { type: 'submit', 'data-sale-save': '1', class: `rounded px-3 py-1 text-sm ${ACC}` }, 'Save'), h('button', { type: 'button', 'data-sale-cancel': '1', class: 'rounded px-2 py-1 text-sm bg-slate-100 dark:bg-slate-800', onclick: close }, 'Cancel'),
      s.msg ? h('p', { class: 'w-full text-xs text-rose-700 dark:text-rose-300', role: 'alert' }, s.msg) : null);
  }
  /** What one man would go for, for when he's nominated: the card's tiles show only three at each position. Typing changes the answers in place, not the page. */
  function priceLookup({ left, price, max, full, mark, order }) {
    const list = h('ul', { class: 'text-sm', 'data-look-list': '1' }), box = h('input', { type: 'search', 'data-look': '1', placeholder: 'Look up a price', 'aria-label': 'Look up what a player would go for', autocomplete: 'off', class: 'border rounded px-2 py-1 text-base bg-white dark:bg-slate-900 w-full' });
    const row = ({ r, p }) => h('li', { class: 'flex items-center gap-1.5 py-1', 'data-look-man': r.id },
      h('div', { class: 'min-w-0 flex-1' }, h('div', { class: 'truncate font-semibold' }, r.name), h('div', { class: NOTE }, `${r.pos}${r.nflTeam || r.team ? ` · ${r.nflTeam || r.team}` : ''}${!full && Math.round(p) > max ? ' · more than you can bid' : ''}`, badge(order?.lists.get(r.id)))),
      h('span', { class: 'tabular-nums font-bold shrink-0' }, `$${fmt(Math.max(minBid, Math.round(p)))}`),
      mark ? h('button', { type: 'button', 'data-look-gone': r.id, 'aria-label': `${r.name} is sold: say who got him and for how much`, class: 'shrink-0 w-12 rounded py-1 text-xs bg-slate-100 dark:bg-slate-800', onclick: () => { S.look = ''; openSale(r.id); } }, 'Gone') : null);
    const show = () => {
      const key = searchKey(S.look), hits = key.length < 2 ? [] : left.filter(r => searchKey(r.name).includes(key)).map(r => ({ r, p: price(r.id) || 0 })).sort((a, b) => b.p - a.p).slice(0, 5);
      list.replaceChildren(...(key.length < 2 ? [] : hits.length ? hits.map(row) : [h('li', { class: `${NOTE} py-1` }, 'Nobody left by that name.')]));
    };
    box.value = S.look; box.addEventListener('input', () => { S.look = box.value; show(); }); show();
    return h('div', { class: 'mt-2' }, box, list);
  }
  const openSale = id => { S.sale = { id, q: '', team: '', amount: '', msg: '' }; draw(); body.querySelector(id ? '[data-sale="team"]' : '[data-sale="q"]')?.focus({ preventScroll: true }); };
  const unmark = id => { setHand(S.hand.filter(p => p.playerId !== id)); draw(); };

  /** The same card for an auction: your money, what your team still needs, and the three who'd go for the most at each position with what each goes for now. */
  function auctionAssistant({ left, price, me, teams, taken, picks, had, order }) {
    // your own team is full: nothing left to weigh, but sales can still be marked while the others finish
    const full = !(me.openSpots > 0); if (full && !canMark()) return null;
    const rivals = teams.filter(t => t.teamId !== mine).map(t => t.maxBid), mark = canMark(), others = mark ? [...left, ...(order?.rows || []).filter(r => !rowById.has(r.id) && !taken.has(r.id))] : [];
    if (S.sale && (!mark || taken.has(S.sale.id))) S.sale = null;   // the league sold him meanwhile
    const open = openStarts(had.map(posOf), state.settings.starterSlots), A = auctionAssist({ rows: left, price, open, max: full ? Infinity : me.maxBid, rivals }), usd = v => `$${fmt(Math.max(0, Math.round(v)))}`, need = open.reduce((a, s) => a + s.count, 0);
    const shown = new Set(A.tiles.flatMap(x => x.men.map(m => m.row.id))), form = id => S.sale && S.sale.id === id ? saleForm(teams, taken, others) : null, lastSale = picks.filter(p => !p.isKeeper).sort((a, b) => (a.pickNo ?? a.after + 0.5) - (b.pickNo ?? b.after + 0.5)).pop(), lastMark = S.hand[S.hand.length - 1];
    const small = 'rounded px-2 py-1 text-xs bg-slate-100 dark:bg-slate-800';
    return h('section', { class: PANEL, style: 'border-left:4px solid #D97757', 'aria-label': 'Draft assistant', 'data-money': '1' },
      full ? h('p', {}, h('b', {}, 'Your team is full')) : h('p', {}, h('b', {}, `You have ${usd(me.remainingCash)} for ${me.openSpots} spot${me.openSpots === 1 ? '' : 's'}`), h('span', { class: 'text-sm text-slate-500' }, ` · most you can bid: ${usd(me.maxBid)}`)),
      full ? null : h('p', { class: NOTE, 'data-over': String(A.over) }, A.over ? `${A.over} team${A.over === 1 ? '' : 's'} can bid more than you.` : 'Nobody can bid more than you.'),
      lastSale ? h('p', { class: NOTE, 'data-last-sale': lastSale.playerId }, `Last sale: ${nameOf(lastSale.playerId)} to ${teamName(state, lastSale.teamId)} for ${usd(lastSale.amount)}${lastSale.hand ? ' (marked by you)' : ''}`, mark && lastMark ? [' ', h('button', { type: 'button', 'data-undo': '1', class: small, onclick: () => unmark(lastMark.playerId) }, `Undo ${short(nameOf(lastMark.playerId))}`)] : null) : null,
      full ? null : h('p', { class: 'mt-1 text-sm', 'data-needs': '1' }, open.length ? `Still to start: ${open.map(spotName).join(', ')}.${need >= me.openSpots ? ' Every spot you have left has to fill one.' : ''}` : 'Your starting lineup is full. The rest is your bench.'),
      priceLookup({ left, price, max: me.maxBid, full, mark, order }),
      h('div', { class: 'mt-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5' }, ...A.tiles.map(x => posTile(x, h('div', { class: 'flex items-center gap-1.5' }, ...posHead(x), x.men.length ? h('span', { class: NOTE }, 'goes for') : null, mark && x.men.length ? h('span', { class: 'w-12 shrink-0', 'aria-hidden': 'true' }) : null),
        x.men.length ? h('ul', {}, ...x.men.map(m => h('li', { class: 'py-1', 'data-man': m.row.id }, h('div', { class: 'flex items-center gap-1.5' }, h('div', { class: 'min-w-0 flex-1' }, h('div', { class: 'truncate font-semibold' }, m.row.name), h('div', { class: NOTE }, m.out ? 'more than you can bid' : m.row.nflTeam || m.row.team || 'FA', badge(order?.lists.get(m.row.id)))),
          h('span', { class: `tabular-nums font-bold shrink-0 ${m.out ? 'text-slate-500 dark:text-slate-400' : ''}`, 'data-price': String(m.price) }, usd(m.price)),
          mark ? h('button', { type: 'button', 'data-gone': m.row.id, 'aria-label': `${m.row.name} is sold: say who got him and for how much`, class: 'shrink-0 w-12 rounded py-1 text-xs bg-slate-100 dark:bg-slate-800', onclick: () => openSale(m.row.id) }, 'Gone') : null), form(m.row.id)))) : h('p', { class: `${NOTE} py-1` }, 'Nobody left with a price.'),
        x.more ? h('p', { class: NOTE, 'data-more': '1' }, `${x.more} more left, the next about ${usd(x.next)}`) : null))),
      !mark ? null : S.sale && !shown.has(S.sale.id) ? h('div', { class: 'mt-2' }, S.sale.id ? h('p', { class: 'text-sm font-semibold' }, nameOf(S.sale.id)) : null, saleForm(teams, taken, others))
        : h('p', { class: 'mt-2' }, h('button', { type: 'button', 'data-other-sale': '1', class: small, onclick: () => openSale(null) }, 'Mark another sale')),
      h('p', { class: `${NOTE} mt-2` }, `The price is about what he'd go for now, with the money and spots left in your league. Treat it as the most to pay.${oneQb(state.settings) ? '' : " With two quarterbacks in play these prices haven't been tested against real auctions."}${order?.lists.size ? ' Target and Avoid are our calls, good for breaking a tie. They were tested in snake drafts, not auctions.' : ''}${mark ? ' Gone marks a player sold if a sale is slow to show; the league\'s own price replaces yours when it comes.' : ''}`));
  }

  /** Every player as a tile in ADP order; greyed out once he's drafted, so what's still lit is what's left. */
  function playersBoard(list, B, O) {
    const at = new Map(); for (const c of B.grid.flat()) { const id = c.pick?.playerId || c.planned?.playerId; if (id) at.set(id, c); }
    const s0 = O.now && O.made ? O.start(O.now) : null, size = S.moreP ? list.rows.length : (state.draft.rounds + 1) * N, me = myCells(O).filter(c => O.done || c.pickNo !== O.now).slice(0, 6), out = [];
    const shown = list.rows.slice(0, size);
    // his spot among the players in the draft: keepers aren't picked, so they don't push anyone back
    const kept = new Set([...at].filter(([, c]) => c.keeper || c.planned).map(([id]) => id)); let k = 0; for (const r of list.rows) r.inDraft = kept.has(r.id) ? null : ++k;
    const openBefore = no => B.grid.flat().filter(c => c.pickNo < no && !c.keeper && !c.planned).length + 1;
    const card = r => h('div', { class: 'db-card', 'data-card': r.id }, h('b', {}, r.name), h('span', { class: 'text-slate-500' }, ` ${r.pos}${r.team || r.nflTeam ? ' · ' + (r.team || r.nflTeam) : ''} · ADP ${fmt(r.price, 1)}`), badge(list.lists.get(r.id)),
      typeof r.beat === 'number' ? h('span', { class: 'text-slate-500' }, ` · beats his ADP by 2+ points ${Math.round(100 * r.beat2)}%, busts ${Math.round(100 * r.flop)}%`) : null,
      !at.has(r.id) && me.length ? h('div', { class: 'mt-2 flex flex-wrap items-center gap-1.5' }, h('span', { class: NOTE }, 'Still there at your picks, if you pass on him until then:'), ...me.map(c => hm(O.at(c.pickNo).get(r.id), `${cellLabel(c)} ${pct(O.at(c.pickNo).get(r.id))}`))) : null,
      at.has(r.id) ? null : goneBtn(r, O, B.grid, 'mt-2'));
    for (let i = 0; i < shown.length; i += N) {
      const row = shown.slice(i, i + N), left = row.filter(r => !at.has(r.id)).length;
      out.push(h('div', { class: 'db-rd' }, i / N < state.draft.rounds ? `Round ${i / N + 1}` : 'After the last pick', h('span', { class: `${NOTE} font-normal` }, left === row.length ? '' : left ? `${left} of ${row.length} left` : 'all gone')));
      for (const r of row) {
        const c = at.get(r.id), k2 = c && (c.keeper || c.planned), went = c && !k2 ? openBefore(c.pickNo) : 0, d = went ? went - r.inDraft : 0, clock = O.now ? openBefore(O.now) : 0;
        const slid = !c && s0 && r.inDraft < clock && (s0.get(r.id) ?? 1) <= SLID ? clock - r.inDraft : 0, [first, ...rest] = r.name.split(' '), last = r.pos === 'DST' ? r.name.split(' ').pop() : rest.join(' ') || first, kind = list.lists.get(r.id);
        out.push(h('button', { type: 'button', 'data-tile': r.id, 'aria-expanded': String(S.open === r.id), onclick: () => { S.open = S.open === r.id ? null : r.id; draw(); }, title: c ? `${r.name}: ${k2 ? 'kept by' : `went ${cellLabel(c)} to`} ${teamName(state, c.ownerId)}` : r.name,
          class: `db-tile ${PC[r.pos] || ''}${c ? ' gone' : ''}${c && c.ownerId === mine ? ' mine' : ''}${slid ? ' slid' : ''}${S.pos !== 'All' && r.pos !== S.pos ? ' dim' : ''}` },
          h('span', { class: 'db-sm' }, h('span', {}, String(r.spot)), h('span', {}, `${r.pos}${r.posNo}`)), h('span', { class: 'mt-1 text-[10.5px] truncate' }, r.pos === 'DST' ? '' : first), h('span', { class: 'db-ln', style: last.length > 9 ? 'font-size:11px' : null }, last),
          h('span', { class: 'db-sm mt-auto pt-1' }, ...(c ? [h('span', {}, k2 ? 'keeper' : cellLabel(c)), k2 ? null : h('span', { class: d >= 6 ? 'text-emerald-700 dark:text-emerald-400' : d <= -6 ? 'text-rose-700 dark:text-rose-400' : '' }, d > 0 ? `+${d}` : d < 0 ? `−${-d}` : 'even')]
            : [h('span', {}, kind ? LIST_BADGE[kind][0] : r.inj ? r.inj : ''), slid ? h('span', { class: 'rounded px-1 bg-yellow-400 text-stone-900' }, `+${slid}`) : null]))));
        if (S.open === r.id) out.push(card(r));
      }
    }
    return h('section', { class: PANEL, 'aria-label': 'Player board', 'data-players': '1' }, posChips(),
      h('p', { class: `${NOTE} my-2` }, `In ${list.adp ? 'ADP' : 'market value'} order. Grey = drafted, with where he went and how many picks before (−) or after (+) his spot.${O.made && !O.done ? " Yellow = he's slid: he had a 25% chance or less to last this long." : ''} Tap a player for his odds.`),
      h('div', { class: 'db-tiles', style: `--cols:${Math.min(14, N)}` }, ...out), size < list.rows.length ? h('button', { type: 'button', class: 'mt-2 w-full rounded py-2 text-sm bg-slate-100 dark:bg-slate-800', onclick: () => { S.moreP = true; draw(); } }, `Show all ${list.rows.length}`) : null);
  }

  /** The heat map: players still there by your picks (or every pick for the next few rounds). */
  function oddsBoard(list, B, O) {
    const went = new Map(B.grid.flat().filter(c => c.pick && !c.keeper).map(c => [c.pick.playerId, c])), mineOnly = !S.every && myCells(O).length > 0;
    const cols0 = mineOnly ? myCells(O) : O.open.slice(0, 3 * N), up = !O.done && cols0.length > 1 && cols0[0].pickNo === O.now, cols = up ? cols0.slice(1) : cols0;   // the pick that's up has everyone at 100%; every pick: three rounds ahead
    if (!cols.length) return h('p', { class: 'text-sm' }, 'No open picks left in this draft.');
    const P = cols.map(c => O.at(c.pickNo)), last = cols[cols.length - 1].pickNo;
    // whoever is under 3% at every pick shown is named in one line instead of a red row (Show all brings the rows back)
    let L = list.rows.filter(r => P[0].has(r.id) && (S.pos === 'All' || r.pos === S.pos) && r.price <= last + 2 * N); const all = L.length, low = O.done || S.moreO ? [] : L.filter(r => P.every(p => (p.get(r.id) ?? 0) < 0.03));
    if (!S.moreO) L = L.filter(r => !low.includes(r)).slice(0, 48);
    const head = () => cols.map(c => h('th', { scope: 'col', class: `text-[11px] font-bold text-center px-1 ${c.ownerId === mine ? 'text-[#B85636] dark:text-[#E08A6A]' : 'text-slate-500'}`, title: teamName(state, c.ownerId) }, cellLabel(c)));
    const body = L.flatMap((r, i) => { const g = O.done ? went.get(r.id) : null; return [i && i % 12 === 0 ? h('tr', { 'aria-hidden': 'true' }, h('td', { class: 'who' }), ...head()) : null,
      h('tr', { 'data-odds': r.id }, h('th', { scope: 'row', class: `who ${PC[r.pos] || ''}` }, h('div', { class: 'border-l-4 pl-1.5 py-0.5', style: 'border-color:var(--pc)' }, h('div', { class: 'font-semibold truncate' }, r.name), h('div', { class: 'text-[10.5px] font-normal text-slate-500 dark:text-slate-400 truncate' }, `${r.pos} · ADP ${fmt(r.price, 1)}${g ? ` · went ${cellLabel(g)}` : ''}`))),
        ...cols.map((c, j) => h('td', { class: `hm${g && g.pickNo === c.pickNo ? ' went' : ''}`, style: heat(P[j].get(r.id)) }, pct(P[j].get(r.id)))))]; });
    return h('section', { class: PANEL, 'aria-label': 'Odds he is still there', 'data-heat': '1' },
      h('div', { class: 'flex flex-wrap items-center gap-2' }, posChips(), segGroup('Which picks', segBtn(mineOnly, 'My picks', { onclick: () => { S.every = false; draw(); } }), segBtn(!mineOnly, 'Every pick', { onclick: () => { S.every = true; draw(); } }))),
      h('p', { class: `${NOTE} my-2` }, O.done ? 'This draft is over: these are the odds as they stood before the first pick. An outlined cell is where he went.' : `The chance each player is still there, from his ADP and who's gone so far${myCells(O).length ? ', if you pass on him at your own picks before it' : ''}.${up ? ` ${cellLabel(cols0[0])} is up now, so it isn't shown.` : ''}`),
      low.length ? h('p', { class: `${NOTE} mb-2`, 'data-sunk': String(low.length) }, h('b', {}, `Under 3% to reach ${cellLabel(cols[0])}: `), low.slice(0, 8).map(r => r.name).join(', ') + (low.length > 8 ? ` and ${low.length - 8} more` : '') + '.') : null,
      h('div', { class: 'overflow-x-auto' }, h('table', { class: 'hm-t' }, h('thead', {}, h('tr', {}, h('th', { class: 'who' }), ...head())), h('tbody', {}, ...body))),
      all > L.length ? h('button', { type: 'button', class: 'mt-2 w-full rounded py-2 text-sm bg-slate-100 dark:bg-slate-800', onclick: () => { S.moreO = true; draw(); } }, `Show all ${all}`) : null);
  }

  function snakeBoard({ grid, off }) {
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

  const posChips = () => h('div', { class: 'flex flex-wrap gap-1 text-sm' }, ...['All', 'QB', 'RB', 'WR', 'TE', 'K', 'DST'].map(p => h('button', { type: 'button', 'aria-pressed': String(S.pos === p), class: `px-2 py-1 rounded ${S.pos === p ? ACC : 'bg-slate-100 dark:bg-slate-800'}`, onclick: () => { S.pos = p; draw(); } }, p)));

  function bestPanel(taken, picks, order) {
    const needs = myNeeds(picks), odd = v => (typeof v === 'number' ? `${Math.round(100 * v)}%` : '—');
    // ADP order when the Pre-Season tab has a board for this draft; else market value over replacement
    let list = order ? order.rows.filter(r => !taken.has(r.id)).sort((a, b) => a.price - b.price).map(r => ({ ...r, need: (needs[r.pos] || 0) > 0 })) : bestAvailable(rows, taken, needs, 400);
    if (S.pos !== 'All') list = list.filter(r => r.pos === S.pos);
    if (S.needOnly) list = list.filter(r => r.need);
    list = list.slice(0, 40);
    const chips = posChips();
    const need = h('input', { type: 'checkbox', checked: S.needOnly, 'aria-label': 'Only positions I still need' });
    need.addEventListener('change', () => { S.needOnly = need.checked; draw(); });
    const td = (cls, ...c) => h('td', { class: `py-1 pr-1 sm:pr-2 ${cls}` }, ...c), num = 'tabular-nums';
    const cells = order
      ? r => [td(num, fmt(r.price, 1)), td(num, odd(r.beat2)), td(num, odd(r.flop))]
      : r => [td(num, fmt(r.value)), td(num, fmt(r.vorp)), td(num, fmt(r.drop))];
    return h('section', { class: 'rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3', 'aria-label': 'Best available' },
      h('h3', { class: 'font-semibold' }, 'Best available'),
      h('p', { class: 'text-xs text-slate-500 dark:text-slate-400', 'data-best-note': order ? 'tab' : 'market' }, order
        ? `In ADP order. Target and Avoid are our calls: ${isSuperflex(state.settings) ? "superflex has only six seasons of ADP to test on, and they showed no clear gain over ADP there." : 'drafted straight off our list, 2012–2026, we about tied plain ADP, so use them to break a tie.'} Beats by 2+: his chance of 2 or more points a week over what his ADP usually gets. Busts: 2 or more under. Need = a starting spot you haven't filled.${order.age ? ` ADP from ${order.age.date}.` : ''}`
        : "By market value over replacement: the Pre-Season tab has no board for this draft yet. Drop = how much is lost if you wait for the next one at his position. Need = a starting spot you haven't filled."),
      ...(order?.age?.stale ? [h('p', { class: 'mt-1 text-sm text-rose-700 dark:text-rose-300', role: 'alert', 'data-stale': '1' }, `This ADP is from ${order.age.date}. It updates every morning, so something is wrong with the daily update. Check Sleeper's ADP before you pick.`)] : []),
      h('div', { class: 'mt-2 flex flex-wrap items-center gap-3' }, chips, h('label', { class: 'flex items-center gap-1 text-sm' }, need, 'Need only')),
      h('div', { class: 'overflow-x-auto' }, h('table', { class: 'mt-2 w-full text-sm', 'data-best': '1' },
        h('thead', {}, h('tr', { class: 'text-left text-xs text-slate-500 dark:text-slate-400' }, ...(order ? ['#', 'Player', 'ADP', 'Beats by 2+', 'Busts', ''] : ['#', 'Player', 'Value', 'Over repl.', 'Drop', '']).map(t => h('th', { class: 'py-1 pr-1 sm:pr-2' }, t)))),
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
      h('li', { class: 'flex justify-between gap-2', ...(p.isKeeper ? { 'data-keeper': p.planned ? 'planned' : 'placed' } : {}) }, h('span', {}, `${nameOf(p.playerId)} `, h('span', { class: 'text-xs text-slate-500 dark:text-slate-400' }, `${posOf(p.playerId)} · ${teamName(state, p.teamId)}${p.isKeeper ? (p.planned ? ' · planned keeper' : ' · keeper') : ''}`)), h('span', { class: 'tabular-nums shrink-0' }, p.hand ? [h('button', { type: 'button', 'data-unmark': p.playerId, 'aria-label': `Undo ${nameOf(p.playerId)}`, class: 'rounded px-2 py-1 mr-2 text-xs bg-slate-100 dark:bg-slate-800', onclick: () => unmark(p.playerId) }, 'Undo')] : null, `$${fmt(p.amount)}`)));
    const meNow = power.find(t => t.teamId === mine);
    const helper = done || !meNow ? null : auctionAssistant({ left: rows.filter(r => !taken.has(r.id)), price, me: meNow, teams: power, taken, picks, had: [...(L2 ? picks : keepers)].filter(p => p.teamId === mine).map(p => p.playerId), order });
    const card = (t, ...c) => h('section', { class: 'rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3', 'aria-label': t }, h('h3', { class: 'font-semibold' }, t), ...c);
    return h('div', { class: 'space-y-4' }, helper, h('div', { class: 'grid gap-4 lg:grid-cols-2' },
      card('Prices', h('p', { class: 'text-xs text-slate-500 dark:text-slate-400' }, `Base: ${real ? `what players drafted about there went for in 176 real 2026 auctions, scaled to this league's $${fmt(B.totalBudget)}. On 398 other auctions it missed by about $4 a player of a $200 budget.` : `value over replacement turned into dollars (the top ${B.N} players; the rest of a $${fmt(B.totalBudget)} league budget after $${minBid} a roster spot, by value^${S.alpha.toFixed(2)}).`} Inflated: after keepers or picks so far. Max bid: the inflated price, capped at what you can legally bid. `, note),
        // the badges were tested in snake drafts only: say they aren't about these dollars
        ...(order ? [h('p', { class: 'mt-1 text-xs text-slate-500 dark:text-slate-400', 'data-badge-note': '1' }, `Target and Avoid badges come from the Pre-Season tab: its calls against ADP, tested in snake drafts. They aren't part of these prices${real ? '' : ", which haven't been tested against real auctions"}.`)] : []),
        h('div', { class: 'mt-2 flex flex-wrap items-center gap-3 text-sm' }, h('label', { class: 'flex items-center gap-2' }, 'Studs and duds', alpha, h('span', { class: 'tabular-nums' }, S[key].toFixed(2))), L2 ? null : spread),
        h('div', { class: 'overflow-x-auto' }, priceT)),
      h('div', { class: 'space-y-4' },
        card("Opponents' buying power", powerT),
        card('Nominate to drain budgets', h('p', { class: 'text-xs text-slate-500 dark:text-slate-400' }, "Pricey players at positions you've filled: nominate them so others spend."),
          h('ul', { class: 'mt-2 text-sm space-y-1', 'data-drain': '1' }, ...drain.map(r => h('li', { class: 'flex justify-between' }, h('span', {}, `${r.name} `, h('span', { class: 'text-xs text-slate-500 dark:text-slate-400' }, r.pos)), h('span', { class: 'tabular-nums' }, `$${Math.round((L2 ? L2.live : L1 ? L1.inflated : B.base).get(r.id))}`))))),
        card(live ? 'Keepers and picks' : 'Planned keepers', h('ul', { class: 'mt-2 text-sm space-y-1', 'data-log': '1' }, ...log)))));
  }

  // live polling while the draft is on (and while waiting for it to start), only while this tab is open
  let polling = false, seen = null, told = false, leagueAt = 0, readAt = 0, rest = false;   // one poll at a time: a slow read (ESPN re-reads the whole league) never overlaps the next
  const stop = () => { clearInterval(timer); document.removeEventListener('visibilitychange', back); };
  // a phone stops a page that isn't in front: coming back to it reads the picks at once
  const back = () => { if (document.visibilityState === 'visible') poll(true); };
  async function poll(now = false) {
    if (!el.isConnected) { stop(); return; }
    if (S.view !== 'live' || polling) return;
    if (!now && (state.draft.status !== 'drafting' || rest) && Date.now() - readAt < (WAIT_MS[state.platform] || WAIT_MS.espn)) return;
    polling = true; readAt = Date.now();
    try {
      const look = () => JSON.stringify([state.draft.status, state.draft.slotToTeam, state.draft.picks, state.tradedPicks, newDraft]), before = seen = seen ?? look();   // what the page last showed, so a read that fails halfway isn't lost; (Dec 23, audit) "drafting now", and an order drawn since the sync, show with the next poll; so does a pick undone or traded
      if (state.platform === 'sleeper') {
        // first, by itself: once a league starts over, its old draft may not answer at all
        if (Date.now() - leagueAt >= LEAGUE_MS) { const l = await sleeperLeagueNow(state); leagueAt = Date.now(); if (l.draftId) newDraft = l.draftId !== state.draft.draftId; }
        await pollSleeperDraft(state, { index });
        const d = await sleeperDraftNow(state.draft.draftId);
        state.draft.status = d.status; if (Object.keys(d.slotToTeam).length) state.draft.slotToTeam = d.slotToTeam;
      } else if (state.platform === 'espn') {
        await pollEspnDraft(state, { index, workerUrl: ESPN_WORKER_URL });
      }
      // the tab was left, or the league re-synced, while this read was out: its copy is stale, so don't save or draw
      if (!el.isConnected) { stop(); return; }
      const stored = load()?.state;
      if (stored && (stored.leagueId !== state.leagueId || stored.syncedAt !== state.syncedAt)) { stop(); return; }
      const was = pollFailed, moved = (seen = look()) !== before; pollFailed = rest = false;
      if (moved || state.draft.status === 'complete') { try { save(state); } catch { /* not remembered */ } }
      if (moved || state.draft.status === 'complete' || was) draw();
      if (state.draft.status === 'complete') stop();
    } catch {
      rest = true;
      // a missed poll: say so (a private ESPN league always misses), and the next one tries again
      if (!pollFailed || newDraft !== told) { pollFailed = true; told = newDraft; draw(); }
    } finally { polling = false; }
  }
  draw();
  if (state.draft.draftId && state.draft.status !== 'complete') { timer = setInterval(() => poll(), POLL_MS[state.platform] || POLL_MS.espn); document.addEventListener('visibilitychange', back); }
}
