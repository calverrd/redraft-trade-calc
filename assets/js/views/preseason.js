// Pre-Season tab: draft rankings for the synced league's format (default 12-team PPR without one), overall by round and
// by position in tiers. The order is Sleeper's ADP with each player moved by his backtested call, at most a round; every
// player shows the odds that he beats his price or flops, and why. Target / Avoid / Dart throw lists, a weekly changes
// tracker, draft plans that were tested, and the track record: every number about how the calls did comes from
// data/preseason_model.json, written by scripts/preseason/fit_model.py. The 2026 board is a look-back: what the board
// would have said before the season (model fit on 2012-2025), next to how each player did.
import { h, ACC, POS_TEXT } from './dom.js?v=87b39916';
import { getModel, fmt } from '../model.js?v=dca0dd0a';
import { marketFormat } from '../engines/trade.js?v=ae660fd7';
import { buildKeeperCtx, solve } from '../engines/keeper.js?v=0dded8ed';
import { rankBoard, tiers, draftLists, weeklyChanges, recordTotals, closestShape, fitFor, priceAge, orderVerdict, SLEEPER_FROM, isSuperflex, QB_TE, TARGET_ROUNDS, DART_FROM_ROUND } from '../engines/preseason.js?v=2c58473d';
import { savedKeeperRules, savedKeeperLocks } from './keepers.js?v=dba4d14f';

const MODEL_URL = './data/preseason_model.json';
const INDEX_URL = './data/preseason/index.json';
const boardUrl = s => `./data/preseason/${s}.json`;
const historyUrl = s => `./data/preseason/history/${s}.json`;
const LISTS = [['all', 'All'], ['target', 'Targets'], ['avoid', 'Avoids'], ['dart', 'Dart throws']];
export const LIST_BADGE = { target: ['Target', 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200'], avoid: ['Avoid', 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200'], dart: ['Dart', 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200'] };
const VIEWS = ['Overall', 'QB', 'RB', 'WR', 'TE', 'K', 'DST'];
const OVERALL_ROWS = 250;    // display: the top 250 overall (about 20 rounds of a 12-team draft)
const POS_MAX_ADP = 250;     // display: position lists stop at ADP 250 (players past it are rarely drafted)
const TIER_DEPTH = { QB: 30, RB: 40, WR: 50, TE: 25 };   // tiers past these depths are noise (judgement)
const POS_CLS = POS_TEXT;
const BOX = 'rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 text-sm';
const MUTED = 'text-xs text-slate-500 dark:text-slate-400';
const GOOD = 'text-emerald-700 dark:text-emerald-300', BAD = 'text-rose-700 dark:text-rose-300';
const FEW_GAMES = 10;        // display: the look-back shows a flagged player's games when he missed about a third or more of the 14
// colouring the odds (display only): about the best and worst fifth of players for each
const BEAT_GOOD = 0.52, BEAT_BAD = 0.40, FLOP_GOOD = 0.19, FLOP_BAD = 0.31;
const pct = v => `${Math.round(100 * v)}%`;
const sgn = (v, d = 1) => { const a = fmt(Math.abs(v), d); return Number(a) === 0 ? a : `${v > 0 ? '+' : '−'}${a}`; };

const getJson = async url => { const r = await fetch(url, { cache: 'no-cache' }); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.json(); };

export async function render(el) {
  el.append(h('h2', { class: 'text-xl font-semibold mb-1' }, 'Pre-Season'));
  const status = h('p', { class: 'text-sm text-slate-500 dark:text-slate-400', role: 'status' }, 'Loading…');
  el.append(status);
  let m, model, index;
  try { [m, model, index] = await Promise.all([getModel(), getJson(MODEL_URL), getJson(INDEX_URL)]); }
  catch (e) { status.textContent = `Couldn't load the pre-season data (${e.message}). Try again in a moment.`; status.className = 'text-sm text-red-600'; return; }
  const { state, settings, values, index: pidx } = m;
  const boards = (index.boards || []).filter(b => b.status === 'ready' && b.players > 0);
  if (!boards.length) { status.textContent = 'No pre-season board yet.'; return; }
  status.remove();

  const S = { season: boards[0].season, view: 'Overall', hideKept: false, late: false, q: '', list: 'all' };
  const shape = closestShape(Object.keys(model.plans), settings), totals = recordTotals(model.record, shape), recent = recordTotals(model.record.filter(r => r.season >= SLEEPER_FROM), shape), sf = isSuperflex(settings);
  const cache = new Map();
  const body = h('div', { class: 'space-y-4' });
  el.append(body);

  // keepers, for keeper leagues: the ones placed in the league's own draft for this board's season (the 2026 look-back,
  // and next season's board once the league has moved on to it), else the Keepers tab's picks (its rules and locks)
  function keptFor(board) {
    const out = new Map();
    if (!state || state.mode !== 'keeper') return { kept: out, planned: false };
    if (state.season === board.season) for (const p of state.draft.picks) if (p.isKeeper) out.set(p.playerId, p.teamId);
    if (out.size || board.kind === 'lookback') return { kept: out, planned: false };
    try {
      const ctx = buildKeeperCtx({ state, values, format: marketFormat(state.settings), names: id => pidx.player(id), rules: savedKeeperRules(state.leagueId), locks: savedKeeperLocks(state.leagueId) });
      const res = solve(ctx);
      for (const pid of res.kept) out.set(pid, res.keeperTeam.get(pid));
    } catch { /* no keeper plan: nothing marked */ }
    return { kept: out, planned: true };
  }

  async function loadHistory(season) {
    const k = `h${season}`;
    if (!cache.has(k)) { try { cache.set(k, await getJson(historyUrl(season))); } catch { cache.set(k, []); } }
    return cache.get(k);
  }

  async function load(season) {
    if (!cache.has(season)) cache.set(season, await getJson(boardUrl(season)));
    return cache.get(season);
  }

  async function draw() {
    let board;
    try { board = await load(S.season); } catch (e) { body.replaceChildren(h('p', { class: 'text-sm text-red-600' }, `Couldn't load the ${S.season} board (${e.message}).`)); return; }
    const look = board.kind === 'lookback';
    const curves = fitFor(model.curves, board.season), fit = fitFor(model.fit_seasons, board.season);
    const N = settings.numTeams, lateFrom = 10 * N;
    const ranked = rankBoard(board.players, curves, settings);
    const lists = draftLists(ranked, N);
    const hist = !look && boards.find(b => b.season === board.season)?.history ? await loadHistory(board.season) : [];
    const { kept, planned } = keptFor(board), age = priceAge(board.built, board.season);
    const posTier = new Map();   // each player's tier at his position
    for (const p of QB_TE) for (const [id, t] of tiers(ranked.filter(r => r.pos === p && (r.price <= POS_MAX_ADP || kept.has(r.id))), TIER_DEPTH[p])) posTier.set(id, t);
    const kids = [];

    // season and view controls
    const seasonBtns = h('div', { class: 'inline-flex rounded border border-slate-300 dark:border-slate-700 overflow-hidden text-sm', role: 'group', 'aria-label': 'Season' },
      ...boards.map(b => h('button', { type: 'button', 'data-season': String(b.season), 'aria-pressed': String(S.season === b.season), class: `px-3 py-1 ${S.season === b.season ? ACC : 'bg-white dark:bg-slate-900'}`, onclick: () => { S.season = b.season; draw(); } },
        b.kind === 'lookback' ? `${b.season} look-back` : `${b.season}`)));
    const fmtLine = `${N}-team, ${settings.starterSlots.filter(s => s.count > 0).map(s => `${s.count > 1 ? s.count : ''}${s.slot}`).join(' ')}${state ? '' : ' (default; sync a league to use yours)'}`;
    kids.push(h('div', { class: 'flex flex-wrap items-center gap-3' }, seasonBtns,
      h('p', { class: 'text-sm text-slate-600 dark:text-slate-300' }, look
        ? `What this board would have said before the ${board.season} season, next to how each player did through Week ${board.weeks}.`
        : `Your ${board.season} draft board · ${fmtLine} · prices from ${age.date}`)));
    if (!look && age.stale) kids.push(h('p', { class: 'text-sm text-rose-700 dark:text-rose-300', role: 'alert', 'data-stale': '1' }, `These prices are from ${age.date}. They update every morning, so something is wrong with the daily update. Check Sleeper's ADP before you draft.`));
    if (board.notes?.length) kids.push(h('p', { class: 'text-xs text-amber-700 dark:text-amber-300', 'data-note': '1' }, board.notes.join(' ')));
    if (sf) kids.push(h('p', { class: 'text-sm text-amber-700 dark:text-amber-300', 'data-sf-note': '1' }, 'Your league can start two quarterbacks, so this board goes by superflex ADP. Only six seasons of those prices exist, and the calls showed no clear gain over them, so lean on ADP more than usual.'));

    kids.push(look ? lookBox(ranked, lists, board, fit, kept) : recordBox());

    const viewBtns = h('div', { class: 'flex flex-wrap gap-1', role: 'group', 'aria-label': 'Position' },
      ...VIEWS.map(v => h('button', { type: 'button', 'data-view': v, 'aria-pressed': String(S.view === v), class: `px-2.5 py-1 rounded text-sm ${S.view === v ? ACC : 'bg-slate-100 dark:bg-slate-800'}`, onclick: () => { S.view = v; draw(); } }, v)));
    const search = h('input', { type: 'search', placeholder: 'Find a player', value: S.q, 'aria-label': 'Find a player', class: 'px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm w-40',
      oninput: e => { S.q = e.target.value; drawTable(); } });
    const toggles = [];
    if (kept.size) toggles.push(h('label', { class: 'flex items-center gap-1 text-sm' }, h('input', { type: 'checkbox', 'data-hide-kept': '1', checked: S.hideKept, onchange: e => { S.hideKept = e.target.checked; drawTable(); } }), 'Hide kept players'));
    toggles.push(h('label', { class: 'flex items-center gap-1 text-sm', title: `ADP after pick ${lateFrom} (round ${DART_FROM_ROUND} on)` }, h('input', { type: 'checkbox', 'data-late': '1', checked: S.late, onchange: e => { S.late = e.target.checked; drawTable(); } }), 'Late rounds only'));
    kids.push(h('div', { class: 'flex flex-wrap items-center gap-3' }, viewBtns, search, ...toggles));
    const counts = { all: null, target: 0, avoid: 0, dart: 0 };
    for (const v of lists.values()) counts[v]++;
    const listNote = h('p', { class: MUTED, 'data-list-note': '1' });
    const setNote = () => { listNote.textContent = S.list === 'all' ? '' : LIST_NOTE[S.list](totals, recent, N); };
    const listBtns = h('div', { class: 'inline-flex rounded border border-slate-300 dark:border-slate-700 overflow-hidden text-sm', role: 'group', 'aria-label': 'Draft list' },
      ...LISTS.map(([k, label]) => h('button', { type: 'button', 'data-list': k, 'aria-pressed': String(S.list === k), class: `px-3 py-1 ${S.list === k ? ACC : 'bg-white dark:bg-slate-900'}`,
        onclick: () => { S.list = k; listBtns.querySelectorAll('button').forEach(b => { const on = b.dataset.list === k; b.setAttribute('aria-pressed', String(on)); b.className = `px-3 py-1 ${on ? ACC : 'bg-white dark:bg-slate-900'}`; }); setNote(); drawTable(); } },
        counts[k] == null ? label : `${label} (${counts[k]})`)));
    setNote();
    // K / DST views are plain ADP lists: the draft lists don't apply there
    const listBox = h('div', { class: 'space-y-1', 'data-list-box': '1' }, listBtns, listNote);
    listBox.hidden = S.view === 'K' || S.view === 'DST';
    kids.push(listBox);

    if (kept.size) {
      // by position: the board's player, else the league's (a kept K / DST, or a player Sleeper gave no ADP), so the
      // breakdown always adds up to the total
      const byPos = {};
      for (const id of kept.keys()) {
        const pos = board.players.find(x => x.id === id)?.pos || (board.kdst || []).find(x => x.id === id)?.pos || state?.players?.[id]?.pos || 'other';
        byPos[pos] = (byPos[pos] || 0) + 1;
      }
      const order = [...QB_TE, 'K', 'DST', 'other'].filter(p => byPos[p]);
      kids.push(h('p', { class: 'text-sm', 'data-kept-summary': '1' }, `${kept.size} ${look ? 'kept' : planned ? 'planned keepers' : 'keepers'} off the board before Round 1: `,
        ...order.map((p, i) => h('span', { class: POS_CLS[p] || '' }, `${i ? ', ' : ''}${byPos[p]} ${p === 'other' ? 'other' : p}${byPos[p] > 1 && p !== 'other' ? 's' : ''}`)), '.'));
    }

    const tableBox = h('div', {});
    if (!look && hist.length) kids.push(changesBox(board, hist, curves, settings));
    kids.push(h('section', { class: 'rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2', 'aria-label': 'Rankings' }, tableBox));

    function drawTable() {
      const v = S.view, q = S.q.trim().toLowerCase();
      if (v === 'K' || v === 'DST') {
        const list = (board.kdst || []).filter(p => p.pos === v && (!q || p.name.toLowerCase().includes(q)));
        tableBox.replaceChildren(
          h('p', { class: `${MUTED} mb-2` }, `By ADP. Not ranked by value: draft ${v === 'K' ? 'a kicker' : 'a defense'} in your last two rounds (or stream).`),
          h('table', { class: 'w-full text-sm', 'data-board': v }, h('thead', {}, h('tr', { class: 'text-left text-xs text-slate-500' }, h('th', {}, '#'), h('th', {}, 'Name'), h('th', {}, 'ADP'))),
            h('tbody', {}, ...list.map((p, i) => h('tr', { class: 'border-t border-slate-100 dark:border-slate-800' }, h('td', { class: 'py-1 pr-2' }, String(i + 1)), h('td', {}, p.name), h('td', { class: 'tabular-nums' }, fmt(p.adp, 1)))))));
        return;
      }
      // position lists stop where drafts do (ADP 250), keepers always shown
      let list = v === 'Overall' ? ranked.slice(0, OVERALL_ROWS) : ranked.filter(r => r.pos === v && (r.price <= POS_MAX_ADP || kept.has(r.id)));
      list = list.filter(r => (!S.hideKept || !kept.has(r.id)) && (!S.late || r.price > lateFrom) && (S.list === 'all' || lists.get(r.id) === S.list) && (!q || r.name.toLowerCase().includes(q)));
      const cols = look ? 7 : 6;
      const head = h('tr', { class: 'text-left text-xs text-slate-500 dark:text-slate-400 align-bottom' },
        h('th', { class: 'py-1 pr-1 sm:pr-2' }, '#'), h('th', {}, 'Player'),
        h('th', { class: 'pr-1 sm:pr-2', title: `${sf ? 'Sleeper superflex ADP' : 'Sleeper PPR ADP'} (and position rank by ADP)` }, 'ADP'),
        h('th', { class: 'pr-1 sm:pr-2', title: 'How many picks earlier (▲) or later (▼) than his ADP this board takes him, at most a round' }, 'Move'),
        h('th', { class: 'pr-1 sm:pr-2', title: 'Chance he gives you more than his draft price usually does' }, 'Beats price'),
        h('th', { class: 'pr-1 sm:pr-2', title: 'Chance he falls 2 or more points a week short of his price' }, 'Flops'),
        ...(look ? [h('th', { class: 'pr-1 sm:pr-2', title: `Points a week against his price (weeks he missed count as a waiver player), then PPR points per game and games played, Weeks 1-${board.weeks}` }, 'Result')] : []));
      let last = null;
      const rows = [];
      for (const r of list) {
        // overall: the round this order puts him in; a position: his tier
        const mark = v === 'Overall' ? `Round ${Math.ceil(r.rank / N)}` : `Tier ${posTier.get(r.id)}`;
        if (mark !== last) { rows.push(h('tr', { 'data-group-row': mark }, h('td', { colspan: cols, class: 'pt-3 pb-1 text-xs font-semibold text-[#B85636] dark:text-[#E08A6A]' }, mark))); last = mark; }
        const move = r.spots === 0 ? h('span', { class: 'text-slate-400' }, '—') : h('span', { class: r.spots > 0 ? GOOD : BAD }, `${r.spots > 0 ? '▲' : '▼'}${Math.abs(r.spots)}`);
        const sub = [], kind = lists.get(r.id);
        if (kind === 'dart') sub.push(h('span', { class: 'text-sky-800 dark:text-sky-200', 'data-start-odds': '1' }, `${pct(r.start)} chance of a weekly starter's points`));
        // the two biggest reasons (they come biggest first); all of them on hover
        if (r.reasons?.length) sub.push(h('span', { 'data-reasons': '1', title: r.reasons.join(' · ') }, `${sub.length ? ' · ' : ''}${r.reasons.slice(0, 2).join(' · ')}${r.reasons.length > 2 ? ' …' : ''}`));
        const has = typeof r.beat === 'number' && !r.out;
        rows.push(h('tr', { class: `border-t border-slate-100 dark:border-slate-800 align-top ${kept.has(r.id) ? 'opacity-60' : ''}`, 'data-player': r.id },
          h('td', { class: 'py-1 pr-1 sm:pr-2 tabular-nums' }, String(v === 'Overall' ? r.rank : r.posRank)),
          h('td', { class: 'pr-1 sm:pr-2' }, h('span', { class: 'font-medium' }, r.name),
            ...(kind ? [' ', h('span', { class: `text-[10px] px-1.5 rounded ${LIST_BADGE[kind][1]}`, 'data-list-badge': kind }, LIST_BADGE[kind][0])] : []),
            ...(r.inj || r.out ? [' ', h('span', { class: `text-[10px] px-1.5 rounded ${LIST_BADGE.avoid[1]}`, 'data-out': '1', title: `On IR, PUP, suspended or off the roster${look ? ' at kickoff' : ''}, so on no list: the tests left such players out` }, r.inj || 'out Week 1')] : []),
            ...(kept.has(r.id) ? [' ', h('span', { class: 'text-[10px] px-1.5 rounded bg-[#D97757]/15 text-[#B85636] dark:text-[#E08A6A]', 'data-kept': '1' }, look ? 'kept' : 'keeper')] : []), ' ',
            // on a phone the details go under the name (the spaces before the badges let a narrow column wrap)
            h('span', { class: 'block sm:inline text-xs text-slate-500' }, h('span', { class: POS_CLS[r.pos], 'data-pos': '1' }, `${r.pos}${v === 'Overall' ? r.posRank : ''}`),
              `${v === 'Overall' && r.posRank <= TIER_DEPTH[r.pos] ? ` tier ${posTier.get(r.id)}` : ''} · ${r.team || 'FA'}${r.rookie ? ' · rookie' : r.age ? ` · ${r.age}` : ''}`)),
          h('td', { class: 'pr-1 sm:pr-2 tabular-nums whitespace-nowrap', 'data-adp': String(r.price) }, fmt(r.price, 1), h('span', { class: 'block sm:inline sm:ml-1 text-xs text-slate-500' }, `${r.pos}${r.posAdpRank}`)),
          h('td', { class: 'pr-1 sm:pr-2 tabular-nums', 'data-move': String(r.spots) }, move),
          h('td', { class: `pr-1 sm:pr-2 tabular-nums ${has ? r.beat >= BEAT_GOOD ? GOOD : r.beat <= BEAT_BAD ? BAD : '' : 'text-slate-400'}`, 'data-beat': has ? String(r.beat) : '' }, has ? pct(r.beat) : '—'),
          h('td', { class: `pr-1 sm:pr-2 tabular-nums ${has ? r.flop <= FLOP_GOOD ? GOOD : r.flop >= FLOP_BAD ? BAD : '' : 'text-slate-400'}`, 'data-flop': has ? String(r.flop) : '' }, has ? pct(r.flop) : '—'),
          ...(look ? [h('td', { class: 'pr-1 sm:pr-2 tabular-nums whitespace-nowrap' }, h('span', { class: r.vs_price >= 2 ? GOOD : r.vs_price <= -2 ? BAD : '', 'data-vs-price': String(r.vs_price) }, sgn(r.vs_price)), h('span', { class: 'block sm:inline sm:ml-1 text-xs text-slate-500' }, r.gp ? `${fmt(r.ppg, 1)} · ${r.gp}g` : 'no games'))] : [])));
        if (sub.length) rows.push(h('tr', { class: kept.has(r.id) ? 'opacity-60' : '', 'data-sub': r.id }, h('td', {}), h('td', { colspan: cols - 1, class: 'pb-1 pr-1 sm:pr-2 text-[11px] leading-snug text-slate-500 dark:text-slate-400' }, ...sub)));
      }
      tableBox.replaceChildren(
        h('div', { class: 'overflow-x-auto' }, h('table', { class: 'w-full text-sm', 'data-board': v }, h('thead', {}, head), h('tbody', {}, ...rows))),
        ...(list.length ? [] : [h('p', { class: 'text-sm text-slate-500 p-2' }, 'No players match.')]));
    }

    if (look) kids.push(recordBox());
    kids.push(plansBox(), howBox(fit));
    body.replaceChildren(...kids);
    drawTable();
  }

  // ---------- the track record: how good the calls have been ----------
  function recordBox() {
    const T = totals, luck = model.check.luck, moves = model.check.random_moves[shape], share = (...a) => a.reduce((x, y) => x + y.beat, 0) / a.reduce((x, y) => x + y.n, 0);
    const tile = (key, title, big, line) => h('div', { class: 'rounded bg-slate-50 dark:bg-slate-800/60 px-2 py-1.5', 'data-tile': key }, h('div', {}, `${title}: `, h('span', { class: 'font-semibold' }, big)), h('div', { class: MUTED }, line));
    const last = model.record[model.record.length - 1], lastDrafts = last.drafts?.[shape], picked = fitFor(model.fit_seasons, last.season), ck = model.check;
    const cell = (x, sign) => h('td', { class: `px-1 sm:px-2 tabular-nums ${x == null ? '' : x * sign > 0 ? GOOD : BAD}` }, x == null ? '—' : sgn(x));
    return h('section', { class: BOX, 'aria-label': 'Track record', 'data-record': '1' },
      h('h3', { class: 'font-semibold' }, 'How good are these calls?'),
      h('p', { class: `${MUTED} mt-1 mb-2` }, `Tested on the last ${T.seasons} drafts (${T.from}-${T.to}), each one called using only the seasons before it, back to ${picked[0]}.`),
      h('div', { class: 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-1.5 sm:gap-2' },
        tile('order', 'This order', orderVerdict(T.order, recent.order), `${sgn(T.order.diff)} points a week, give or take ${fmt(T.order.se, 1)}; ahead in ${T.order.better} of ${T.order.seasons} seasons`),
        tile('target', 'Targets', `${pct(share(T.target_early, T.target_mid))} beat their price`, `a typical player: ${pct(share(T.typical))}`),
        tile('avoid', 'Avoids', `${pct(share(T.avoid_early, T.avoid_mid))} beat theirs`, `a typical player: ${pct(share(T.typical))}`),
        tile('dart', 'Dart throws', `${pct(T.dart.starters / T.dart.n)} hit`, `no edge: next players by ADP, ${pct(T.dart.byAdp / T.dart.n)}`)),
      // the seasons whose prices are the board's own: the calls have been weaker in them, the order close to even
      h('p', { class: `${MUTED} mt-2`, 'data-since': '1' }, `Since ${SLEEPER_FROM}, when the prices are Sleeper's own like this board's: Targets ${pct(share(recent.target_early, recent.target_mid))}, Avoids ${pct(share(recent.avoid_early, recent.avoid_mid))}, a typical player ${pct(share(recent.typical))}. This order: ${sgn(recent.order.diff)} points a week, give or take ${fmt(recent.order.se, 1)}.`),
      h('p', { class: `${MUTED} mt-1`, 'data-luck': '1' }, `Is it just luck? We shuffled the past results at random ${luck.runs} times and graded the calls the same way. ${luck.as_good ? `${luck.as_good} of the ${luck.runs}` : 'None'} did as well.`),
      // the honest discount, in sight: the signals were chosen knowing how these seasons went; only the last one was held back
      h('p', { class: `${MUTED} mt-1`, 'data-caveat': '1' }, `Expect less in a new season: the signals were picked with ${picked[0]}-${picked[1]} in view. ${last.season} was held back and run once, at the end: the calls ${ck.test.ppr <= 0 ? 'missed' : `came in at about ${Math.round(100 * ck.test.ppr / ck.earlier.ppr.mean)}% of their usual strength`}${lastDrafts ? `, and the order ${lastDrafts.board[0] > lastDrafts.adp[0] ? 'beat' : 'lost to'} ADP` : ''}.`),
      h('details', { class: 'mt-2', 'data-seasons': '1' }, h('summary', { class: 'cursor-pointer font-medium' }, 'Season by season'),
        h('div', { class: 'overflow-x-auto mt-2' }, h('table', { class: 'text-sm' },
          h('thead', { class: 'text-left text-xs text-slate-500' },
            h('tr', {}, h('th', { class: 'pr-2' }, 'Season'), h('th', { class: 'px-1 sm:px-2', colspan: 2 }, 'Targets, rounds'), h('th', { class: 'px-1 sm:px-2', colspan: 2 }, 'Avoids, rounds'), h('th', { class: 'px-1 sm:px-2' }, 'Order')),
            h('tr', {}, h('th', {}), ...['1-5', '6-10', '1-5', '6-10', 'vs. ADP'].map(t => h('th', { class: 'px-1 sm:px-2 font-normal whitespace-nowrap' }, t)))),
          h('tbody', {}, ...model.record.map(r => { const d = r.drafts?.[shape]; return h('tr', { class: 'border-t border-slate-100 dark:border-slate-800', 'data-season-row': String(r.season) }, h('td', { class: 'pr-2 tabular-nums' }, String(r.season)),
            cell(r.target_early[0], 1), cell(r.target_mid[0], 1), cell(r.avoid_early[0], -1), cell(r.avoid_mid[0], -1), cell(d ? d.board[0] - d.adp[0] : null, 1)); })))),
        h('p', { class: `${MUTED} mt-2` }, `Points a week, full PPR for the lists. Lists: against their draft price, so Avoids are right when they're below zero. Green = right that season. On average: Targets ${sgn(T.target_early.avg)} and ${sgn(T.target_mid.avg)}, Avoids ${sgn(T.avoid_early.avg)} and ${sgn(T.avoid_mid.avg)}. Order: points a week in about 2,000 simulated drafts and seasons a year, in a ${shape} league without keepers, played with what players really scored. Moving random players by the same amounts averaged ${sgn(moves.average)}.`),
        h('p', { class: `${MUTED} mt-1` }, `One draft is still mostly luck: this order finished first in ${fmt(T.order.first, 0)}% of those leagues, against ${fmt(T.order.firstAdp, 0)}% for straight ADP.`),
        h('p', { class: `${MUTED} mt-2`, 'data-odds-check': '1' }, `The odds hold up in seasons left out of the fit: players given about a ${model.odds_check.flop[4][0]}% chance to flop did ${model.odds_check.flop[4][1]}% of the time, and those given about ${model.odds_check.flop[0][0]}% did ${model.odds_check.flop[0][1]}%. For beating their price, about ${model.odds_check.beat[4][0]}% came out as ${model.odds_check.beat[4][1]}%, and about ${model.odds_check.beat[0][0]}% as ${model.odds_check.beat[0][1]}%.`)));
  }

  // the look-back season: everyone this league's lists would have flagged before it started, and how each one turned out
  function lookBox(ranked, lists, board, fit, kept) {
    const T = settings.numTeams, early = r => Math.ceil(r.price / T) <= 5, on = k => ranked.filter(r => lists.get(r.id) === k).sort((a, b) => a.price - b.price);
    const rec = model.record.find(r => r.season === board.season)?.drafts?.[shape], wide = window.matchMedia('(min-width: 1024px)').matches;
    const RIGHT = { target: r => r.vs_price > 0, avoid: r => r.vs_price < 0, dart: r => !!r.starter };
    const row = k => r => { const right = RIGHT[k](r); return h('li', { class: 'flex items-baseline gap-2 py-0.5 border-t border-slate-100 dark:border-slate-800', 'data-flagged': r.id, 'data-right': right ? '1' : '0' },
      h('span', { class: `font-semibold ${right ? GOOD : BAD}`, role: 'img', 'aria-label': right ? 'right' : 'wrong' }, right ? '✓' : '✗'),
      h('span', { class: 'flex-1 min-w-0' }, h('span', { class: 'font-medium' }, r.name), ' ', h('span', { class: `text-xs ${POS_CLS[r.pos]}` }, r.pos),
        h('span', { class: MUTED }, ` ADP ${fmt(r.price, 1)}${r.gp <= FEW_GAMES ? ` · ${r.gp ? `${r.gp} game${r.gp === 1 ? '' : 's'}` : 'no games'}` : ''}${kept.has(r.id) ? ' · kept' : ''}`)),
      h('span', { class: 'tabular-nums' }, sgn(r.vs_price))); };
    const rounds = (k, name, rs) => rs.length ? [h('p', { class: `${MUTED} mt-2`, 'data-look-rounds': `${k}-${early(rs[0]) ? 'early' : 'mid'}` }, `${name}: ${sgn(rs.reduce((a, r) => a + r.vs_price, 0) / rs.length)} points a week against price`), h('ul', {}, ...rs.map(row(k)))] : [];
    const card = (k, title, what, score, ...parts) => h('details', { class: 'rounded bg-slate-50 dark:bg-slate-800/60 px-2 py-1.5', open: wide || k === 'target', 'data-look-list': k },
      h('summary', { class: 'cursor-pointer' }, h('span', { class: 'font-semibold' }, title), ` ${what}`, h('span', { class: 'block text-sm', 'data-look-score': '1' }, score), h('span', { class: 'block text-sm', 'data-look-usual': '1' }, `Last ${totals.seasons} seasons: ${pct(usual[k])}`)), ...parts);
    const t = on('target'), a = on('avoid'), d = on('dart'), hits = (k, rs) => `${rs.filter(RIGHT[k]).length} of ${rs.length}`;
    // one percentage per list, its own over the whole record: this season's is a plain count (owner, Dec 22: more was confusing)
    const beat = (...x) => x.reduce((a, y) => a + y.beat, 0) / x.reduce((a, y) => a + y.n, 0);
    const usual = { target: beat(totals.target_early, totals.target_mid), avoid: 1 - beat(totals.avoid_early, totals.avoid_mid), dart: totals.dart.starters / totals.dart.n };
    return h('section', { class: BOX, 'data-lookback': '1' }, h('h3', { class: 'font-semibold' }, `Who it would have flagged before the ${board.season} season`),
      h('p', { class: `${MUTED} mt-1 mb-2` }, `Called with what was known at kickoff: that week's ADP and expert ranks, and a model that learned only from ${fit[0]}-${fit[1]}. ${board.season === 2026 ? 'The model was built in December 2026, so nobody saw these at the time. ' : ''}✓ = the call came out right by Week ${board.weeks}. The number is points a week against his draft price (PPR; a missed week counts as a waiver player).`),
      h('div', { class: 'grid gap-2 lg:grid-cols-3 items-start' },
        card('target', 'Targets', '(breakouts)', `${hits('target', t)} beat their price in ${board.season}`, ...rounds('target', 'Rounds 1-5', t.filter(early)), ...rounds('target', `Rounds 6-${TARGET_ROUNDS}`, t.filter(r => !early(r)))),
        card('avoid', 'Avoids', '(busts)', `${hits('avoid', a)} fell short of their price in ${board.season}`, ...rounds('avoid', 'Rounds 1-5', a.filter(early)), ...rounds('avoid', `Rounds 6-${TARGET_ROUNDS}`, a.filter(r => !early(r)))),
        card('dart', 'Dart throws', '(late rounds)', `${hits('dart', d)} gave a weekly starter's points in ${board.season}`, h('p', { class: `${MUTED} mt-2` }, '✓ = a top-12 QB or TE, top-24 RB or top-30 WR among drafted players'), h('ul', {}, ...d.map(row('dart'))))),
      h('p', { class: `${MUTED} mt-2` }, ...(rec ? [`Drafting in this order: ${sgn(rec.board[0] - rec.adp[0])} points a week against straight ADP. ${rec.board[0] < rec.adp[0] ? 'A losing year for the order. ' : ''}`] : []), `The ${totals.seasons}-season numbers are from 12-team drafts. For the reasons and odds, tap Targets, Avoids or Dart throws below.`));
  }

  // ---------- draft plans that were tested ----------
  function plansBox() {
    const P = model.plans[shape], base = P[0];
    return h('details', { class: BOX, 'data-plans': '1' }, h('summary', { class: 'font-semibold cursor-pointer' }, 'Zero RB, early QB…? Draft plans, tested'),
      h('p', { class: 'my-2' }, 'No plan did clearly better than taking the best player in this order, whatever his position. Several did worse.'),
      h('div', { class: 'overflow-x-auto' }, h('table', { class: 'text-sm' },
        h('thead', {}, h('tr', { class: 'text-left text-xs text-slate-500' }, h('th', { class: 'pr-3' }, 'Plan'), h('th', { class: 'pr-3' }, 'Points a week vs. best player'), h('th', {}, 'Better in'))),
        h('tbody', {}, ...P.filter(p => p !== base).map(p => h('tr', { class: 'border-t border-slate-100 dark:border-slate-800', 'data-plan': p.key }, h('td', { class: 'pr-3 py-0.5' }, p.name),
          h('td', { class: 'pr-3 tabular-nums' }, h('span', { class: p.diff <= -1 ? BAD : '' }, sgn(p.diff)), h('span', { class: MUTED }, ` ± ${fmt(p.se, 1)}`)), h('td', { class: 'tabular-nums' }, `${p.better} of ${p.seasons} seasons`)))))),
      h('p', { class: `${MUTED} mt-2` }, `Simulated drafts and seasons, 2012-2026, in a ${shape} league (the closest of two shapes tested to yours). ± is the margin of error: a plan inside about twice that is a tie. To have ${base.seasons} seasons to compare on, each one here was called from all the others, later ones too.`));
  }

  function howBox(fit) {
    const late = p => pct(model.late[p][0] / model.late[p][1]);
    return h('details', { class: BOX, 'data-how': '1' },
      h('summary', { class: 'font-semibold cursor-pointer' }, 'How this board works'),
      h('ul', { class: 'list-disc ml-5 mt-2 space-y-1' },
        h('li', {}, `The price is Sleeper's ADP${sf ? ' for superflex drafts' : ''}. It's hard to beat, so it sets the order and the calls only adjust it, by a round at most.`),
        h('li', {}, `The call comes from eleven things known before the draft: experts ranking him above or below his price, share of his team's targets, catch rate, a new team, how he finished last season, a receiver's prime years, a quarterback's touchdown rate and rushing, games missed, first downs per route, and a running back's receiving work. Each counts against what's normal for his position and price, and some count more in certain rounds. It learned from ${fit[0]}-${fit[1]}, PPR and half-PPR results together. Its points are full PPR: in half PPR the calls point the same way, worth about ${Math.round(100 * (1 - model.check.slope_half / model.check.slope))}% less.`),
        h('li', {}, 'Beats price: the chance he gives you more than players at his position and ADP usually do. Flops: the chance he falls 2 or more points a week short. A missed week counts as a waiver-wire player, the way your lineup would fill it.'),
        h('li', {}, `The board used to rank by value over a replacement starter. In simulated drafts that lost to plain ADP in ${totals.old.lost} of ${totals.old.seasons} seasons, by ${fmt(Math.abs(totals.old.diff), 1)} points a week on average, because it takes quarterbacks and tight ends too early.`),
        h('li', {}, 'Tested and left out, because they didn\'t help: age, second-year breakouts, rookies, team offense, targets left behind by departed players, teammates drafted ahead, touchdown luck, and last season\'s points against his price.'),
        h('li', {}, `Late rounds are mostly luck. From pick 121 on, ${late('TE')} of tight ends and ${late('QB')} of quarterbacks became weekly starters, against ${late('WR')} of receivers and ${late('RB')} of running backs.`)));
  }

  await draw();
}

// what each list means, with its record (data/preseason_model.json): T the whole record, m the seasons since SLEEPER_FROM
const LIST_NOTE = {
  target: (T, m, N) => `The strongest calls in rounds 1-5 and in rounds 6-${TARGET_ROUNDS}, a fifth of each. ${T.from}-${T.to}: ${sgn(T.target_early.avg)} points a week against price in rounds 1-5 (right in ${T.target_early.right} of ${T.target_early.seasons} seasons) and ${sgn(T.target_mid.avg)} in rounds 6-${TARGET_ROUNDS} (${T.target_mid.right} of ${T.target_mid.seasons}). Since ${m.from}: ${sgn(m.target_early.avg)} and ${sgn(m.target_mid.avg)}. Rounds of ${N}.`,
  avoid: (T, m, N) => `The weakest calls in rounds 1-5 and in rounds 6-${TARGET_ROUNDS}, a fifth of each. ${T.from}-${T.to}: ${sgn(T.avoid_early.avg)} points a week against price in rounds 1-5 (right in ${T.avoid_early.right} of ${T.avoid_early.seasons} seasons) and ${sgn(T.avoid_mid.avg)} in rounds 6-${TARGET_ROUNDS} (${T.avoid_mid.right} of ${T.avoid_mid.seasons}). Since ${m.from}: ${sgn(m.avoid_early.avg)} and ${sgn(m.avoid_mid.avg)}. Too early at his price, not a player to skip at any price. Rounds of ${N}.`,
  dart: (T, m, N) => `From round ${DART_FROM_ROUND} on, the likeliest at each position to give you a weekly starter's points (top 12 QB or TE, 24 RB, 30 WR). The weakest list: ${pct(T.dart.starters / T.dart.n)} did it, about the same as taking the next players by ADP (${pct(T.dart.byAdp / T.dart.n)}). Rounds of ${N}.`,
};

// who joined or left a list, the board or a team, and who moved the most since last week (data/preseason/history/{season}.json, weekly)
function changesBox(board, hist, curves, settings) {
  const today = (board.built || new Date().toISOString()).slice(0, 10);
  const c = weeklyChanges(board.players, hist, today, { curves, settings, basis: board.basis });
  const box = h('details', { class: 'rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 text-sm', 'data-changes': '1' });
  if (!c) {
    box.append(h('summary', { class: 'font-semibold cursor-pointer' }, 'Changes this week'),
      h('p', { class: 'text-xs text-slate-500 dark:text-slate-400 mt-1', 'data-changes-empty': '1' }, `Tracking started ${hist[0].date}. Who joined, left or moved shows here once there's a week to compare.`));
    return box;
  }
  const who = p => h('span', {}, h('span', { class: 'font-medium' }, p.name), ' ', h('span', { class: `text-xs ${POS_CLS[p.pos] || ''}` }, p.pos), h('span', { class: 'text-xs text-slate-500' }, ` ${p.team || 'FA'}`));
  const group = (title, key, items, line) => items.length ? h('div', { 'data-changes-group': key },
    h('h4', { class: 'text-xs font-semibold text-slate-500 dark:text-slate-400 mt-2' }, `${title} (${items.length})`),
    h('ul', { class: 'mt-1 space-y-0.5' }, ...items.slice(0, 12).map(p => h('li', {}, who(p), ' ', h('span', { class: 'text-xs text-slate-500 tabular-nums' }, line(p))))),
    ...(items.length > 12 ? [h('p', { class: 'text-xs text-slate-500' }, `and ${items.length - 12} more`)] : [])) : null;
  // why a player changed lists, from what moved: his price, his call, a tag. With none of those, players around him moved
  const ONE = { target: 'a Target', avoid: 'an Avoid', dart: 'a Dart throw' };
  const why = p => {
    const out = [], other = p.list === p.now ? p.was : p.now;
    if (p.from == null) out.push('new on the board');
    else if (p.gone) out.push(`was ADP ${fmt(p.from, 1)}, off the board`);
    else {
      out.push(Math.abs(p.from - p.price) >= 0.5 ? `ADP ${fmt(p.from, 1)} → ${fmt(p.price, 1)}` : `ADP ${fmt(p.price, 1)}`);
      if (Math.abs(p.call - p.callWas) >= 0.05 && sgn(p.call) !== sgn(p.callWas)) out.push(`call ${sgn(p.callWas)} → ${sgn(p.call)}`);
    }
    if (p.inj) out.push(`on ${p.inj}`);
    if (other) out.push(`${p.list === p.now ? 'was' : 'now'} ${ONE[other]}`);
    return out.join(' · ');
  };
  const tagged = (key, items, verb) => ['target', 'avoid', 'dart'].map(k => group(`${verb} ${LISTS.find(l => l[0] === k)[1]}`, `${key}-${k}`, (items || []).filter(p => p.list === k), why));
  // what the calls rest on changed since then (build_preseason.basis_of): every call shifts at once, so say it isn't player news
  const SHIFT = { model: 'the model was refit', experts: board.basis?.experts ? 'expert ranks joined the calls' : 'expert ranks dropped out of the calls', routes: board.basis?.routes ? 'first downs per route joined the calls' : 'first downs per route dropped out of the calls' };
  const shift = c.shifted.map(k => SHIFT[k]).filter(Boolean), listed = (c.joined?.length || 0) + (c.left?.length || 0) > 0;
  const parts = [
    shift.length && listed ? h('p', { class: 'text-xs text-amber-700 dark:text-amber-300 mt-1 sm:col-span-2', 'data-changes-shift': '1' }, `Since then ${shift.join(' and ')}. That moves every call at once, so some of these list changes aren't news about the player.`) : null,
    ...tagged('joined', c.joined, 'Joined'), ...tagged('left', c.left, 'Left'),
    group('New on the board', 'added', c.added, p => `ADP ${fmt(p.adp, 1)}`),
    group('Off the board (no ADP now)', 'removed', c.removed, p => `was ADP ${fmt(p.adp, 1)}`),
    group('New team', 'teams', c.teams, p => `from ${p.fromTeam}`),
    group('Rising', 'risers', c.risers, p => `▲${fmt(p.picks, 0)} picks · ${fmt(p.from, 1)} → ${fmt(p.adp, 1)}`),
    group('Falling', 'fallers', c.fallers, p => `▼${fmt(-p.picks, 0)} picks · ${fmt(p.from, 1)} → ${fmt(p.adp, 1)}`),
  ].filter(Boolean);
  const tally = [[c.joined || [], 'joined a list'], [c.left || [], 'left a list'], [c.added, 'new'], [c.removed, 'off'], [c.teams, 'new team'], [c.risers, 'rising'], [c.fallers, 'falling']].filter(([a]) => a.length).map(([a, w]) => `${a.length} ${w}`).join(' · ');
  box.append(h('summary', { class: 'font-semibold cursor-pointer' }, `Changes since ${c.since}`, h('span', { class: 'font-normal text-xs text-slate-500 dark:text-slate-400' }, ` ${tally || 'none'}`)),
    ...(parts.length ? [h('div', { class: 'grid sm:grid-cols-2 gap-x-6' }, ...parts)] : [h('p', { class: 'text-xs text-slate-500 mt-1' }, 'No changes.')]),
    h('p', { class: 'text-xs text-slate-500 dark:text-slate-400 mt-2' }, 'Compared week to week. Rising / falling: the biggest ADP moves among players drafted in the top 200. Lists change as prices, teams and expert ranks do; with no move shown, the players around him moved.'));
  return box;
}
