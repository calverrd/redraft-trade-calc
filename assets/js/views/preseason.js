// Pre-Season tab (Phase 4): draft rankings for the synced league's format (default 12-team PPR without one), overall
// and by position, with tiers. Sleeper's preseason PPR ADP is the backbone; a small backtested nudge moves a player at
// most a round, with its reasons shown; descriptive profile flags; keepers marked (and hideable); a late-rounds
// filter; and a position-by-round guide for this lineup from past seasons. The 2026 board is a look-back: what the
// board would have said before the season (fit only on 2020-2025), next to how each player actually did.
import { h, ACC } from './dom.js?v=3d269eee';
import { getModel, fmt } from '../model.js?v=75f9eb0c';
import { marketFormat } from '../engines/trade.js?v=f122e380';
import { buildKeeperCtx, solve } from '../engines/keeper.js?v=0dded8ed';
import { rankBoard, tiers, positionByRound, nudgeReport, draftLists, weeklyChanges, QB_TE, TARGET_ROUNDS, AVOID_FROM_ROUND, DART_FROM_ROUND, DARTS_PER_TEAM } from '../engines/preseason.js?v=f1bd0d42';
import { savedKeeperRules, savedKeeperLocks } from './keepers.js?v=3b41dddf';

const MODEL_URL = './data/preseason_model.json';
const INDEX_URL = './data/preseason/index.json';
const boardUrl = s => `./data/preseason/${s}.json`;
const historyUrl = s => `./data/preseason/history/${s}.json`;
const LISTS = [['all', 'All'], ['target', 'Targets'], ['avoid', 'Avoids'], ['dart', 'Dart throws']];
const LIST_BADGE = { target: ['Target', 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200'], avoid: ['Avoid', 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200'], dart: ['Dart', 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200'] };
const VIEWS = ['Overall', 'QB', 'RB', 'WR', 'TE', 'K', 'DST'];
const OVERALL_ROWS = 250;
const POS_MAX_ADP = 250;     // display: position lists stop at ADP 250 (players past it are rarely drafted)     // display: the top 250 overall (about 20 rounds of a 12-team draft)
const TIER_DEPTH = { Overall: 150, QB: 30, RB: 40, WR: 50, TE: 25 };   // tiers past these depths are noise (judgement)
const POS_CLS = { QB: 'text-rose-700 dark:text-rose-300', RB: 'text-emerald-700 dark:text-emerald-300', WR: 'text-sky-700 dark:text-sky-300', TE: 'text-amber-700 dark:text-amber-300', K: 'text-violet-700 dark:text-violet-300', DST: 'text-slate-600 dark:text-slate-300' };
const FLAG_NOTE = 'Describes the player (ideas from preseason guides). None of these showed an edge over ADP when backtested, so they don\'t move the ranking.';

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
  const cache = new Map();
  const body = h('div', { class: 'space-y-4' });
  el.append(body);

  // keepers: the 2026 look-back marks this league's actual 2026 keepers; next season's board marks the Keepers tab's
  // picks (its rules and locks), for keeper leagues
  function keptFor(board) {
    if (!state || state.mode !== 'keeper') return new Map();
    const out = new Map();
    if (board.kind === 'lookback') {
      if (state.season === board.season) for (const p of state.draft.picks) if (p.isKeeper) out.set(p.playerId, p.teamId);
      return out;
    }
    try {
      const ctx = buildKeeperCtx({ state, values, format: marketFormat(state.settings), names: id => pidx.player(id), rules: savedKeeperRules(state.leagueId), locks: savedKeeperLocks(state.leagueId) });
      const res = solve(ctx);
      for (const pid of res.kept) out.set(pid, res.keeperTeam.get(pid));
    } catch { /* no keeper plan: nothing marked */ }
    return out;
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
    const curves = model.curves[String(board.season)] || model.curves[Object.keys(model.curves).sort().pop()];
    const fit = model.fit_seasons[String(board.season)] || [];
    const ranked = rankBoard(board.players, curves, settings);
    const lists = draftLists(ranked, settings.numTeams);
    const hist = !look && boards.find(b => b.season === board.season)?.history ? await loadHistory(board.season) : [];
    const kept = keptFor(board);
    const N = settings.numTeams, lateFrom = 10 * N;
    const kids = [];

    // season and view controls
    const seasonBtns = h('div', { class: 'inline-flex rounded border border-slate-300 dark:border-slate-700 overflow-hidden text-sm', role: 'group', 'aria-label': 'Season' },
      ...boards.map(b => h('button', { type: 'button', 'data-season': String(b.season), 'aria-pressed': String(S.season === b.season), class: `px-3 py-1 ${S.season === b.season ? ACC : 'bg-white dark:bg-slate-900'}`, onclick: () => { S.season = b.season; draw(); } },
        b.kind === 'lookback' ? `${b.season} look-back` : `${b.season}`)));
    const fmtLine = `${N}-team, ${settings.starterSlots.filter(s => s.count > 0).map(s => `${s.count > 1 ? s.count : ''}${s.slot}`).join(' ')}${state ? '' : ' (default; sync a league to use yours)'}`;
    kids.push(h('div', { class: 'flex flex-wrap items-center gap-3' }, seasonBtns,
      h('p', { class: 'text-sm text-slate-600 dark:text-slate-300' }, look
        ? `What this board said before the ${board.season} season (model fit on ${fit[0]}-${fit[1]} only), next to how each player did through Week ${board.weeks}.`
        : `Your ${board.season} draft board · ${fmtLine}`)));
    if (!look && board.fp_status !== 'split+move') kids.push(h('p', { class: 'text-sm text-amber-700 dark:text-amber-300', 'data-fp-note': '1' },
      board.fp_status === 'split' ? 'Avoids use expert disagreement now; the summer move in expert ranks joins in mid-July.'
        : 'Avoids use the main nudge (rounds 6-10) until FantasyPros\' draft rankings for the season are out (June); then the expert signals take over and cover rounds 1-10.'));
    for (const n of board.notes || []) kids.push(h('p', { class: 'text-sm text-amber-700 dark:text-amber-300', 'data-note': '1' }, n));

    const viewBtns = h('div', { class: 'flex flex-wrap gap-1', role: 'group', 'aria-label': 'Position' },
      ...VIEWS.map(v => h('button', { type: 'button', 'data-view': v, 'aria-pressed': String(S.view === v), class: `px-2.5 py-1 rounded text-sm ${S.view === v ? ACC : 'bg-slate-100 dark:bg-slate-800'}`, onclick: () => { S.view = v; draw(); } }, v)));
    const search = h('input', { type: 'search', placeholder: 'Find a player', value: S.q, 'aria-label': 'Find a player', class: 'px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm w-40',
      oninput: e => { S.q = e.target.value; drawTable(); } });
    const toggles = [];
    if (kept.size) toggles.push(h('label', { class: 'flex items-center gap-1 text-sm' }, h('input', { type: 'checkbox', 'data-hide-kept': '1', checked: S.hideKept, onchange: e => { S.hideKept = e.target.checked; drawTable(); } }), 'Hide kept players'));
    toggles.push(h('label', { class: 'flex items-center gap-1 text-sm', title: `ADP after pick ${lateFrom} (round 11 on)` }, h('input', { type: 'checkbox', 'data-late': '1', checked: S.late, onchange: e => { S.late = e.target.checked; drawTable(); } }), 'Late rounds only'));
    kids.push(h('div', { class: 'flex flex-wrap items-center gap-3' }, viewBtns, search, ...toggles));
    const counts = { all: null, target: 0, avoid: 0, dart: 0 };
    for (const v of lists.values()) counts[v]++;
    const listNote = h('p', { class: 'text-xs text-slate-500 dark:text-slate-400', 'data-list-note': '1' });
    const expert = ranked.some(r => typeof r.avoid === 'number');
    const setNote = () => { listNote.textContent = LIST_NOTE[S.list](N, look, expert); };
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
      kids.push(h('p', { class: 'text-sm', 'data-kept-summary': '1' }, `${kept.size} ${look ? 'kept' : 'planned keepers'} off the board before Round 1: `,
        ...order.map((p, i) => h('span', { class: POS_CLS[p] || '' }, `${i ? ', ' : ''}${byPos[p]} ${p === 'other' ? 'other' : p}${byPos[p] > 1 && p !== 'other' ? 's' : ''}`)), '.'));
    }

    const tableBox = h('div', {});
    if (!look && hist.length) kids.push(changesBox(board, hist));
    kids.push(h('section', { class: 'rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2', 'aria-label': 'Rankings' }, tableBox));

    function drawTable() {
      const v = S.view, q = S.q.trim().toLowerCase();
      if (v === 'K' || v === 'DST') {
        const list = (board.kdst || []).filter(p => p.pos === v && (!q || p.name.toLowerCase().includes(q)));
        tableBox.replaceChildren(
          h('p', { class: 'text-xs text-slate-500 dark:text-slate-400 mb-2' }, `By ADP. Not ranked by value: draft ${v === 'K' ? 'a kicker' : 'a defense'} in your last two rounds (or stream).`),
          h('table', { class: 'w-full text-sm', 'data-board': v }, h('thead', {}, h('tr', { class: 'text-left text-xs text-slate-500' }, h('th', {}, '#'), h('th', {}, 'Name'), h('th', {}, 'ADP'))),
            h('tbody', {}, ...list.map((p, i) => h('tr', { class: 'border-t border-slate-100 dark:border-slate-800' }, h('td', { class: 'py-1 pr-2' }, String(i + 1)), h('td', {}, p.name), h('td', { class: 'tabular-nums' }, fmt(p.adp, 1)))))));
        return;
      }
      // position lists stop where drafts do (ADP 250), keepers always shown
      let list = v === 'Overall' ? ranked.slice(0, OVERALL_ROWS) : ranked.filter(r => r.pos === v && (r.adp <= POS_MAX_ADP || kept.has(r.id)));
      const T = tiers(list, 'vorp', TIER_DEPTH[v]);
      list = list.filter(r => (!S.hideKept || !kept.has(r.id)) && (!S.late || r.adp > lateFrom) && (S.list === 'all' || lists.get(r.id) === S.list) && (!q || r.name.toLowerCase().includes(q)));
      const head = h('tr', { class: 'text-left text-xs text-slate-500 dark:text-slate-400' },
        h('th', { class: 'py-1 pr-2' }, '#'), h('th', { class: 'pr-2 hidden sm:table-cell', title: 'Tiers break where the value drops the most' }, 'Tier'), h('th', {}, 'Player'),
        h('th', { class: 'pr-2', title: 'Sleeper PPR ADP (and position rank by ADP)' }, 'ADP'),
        h('th', { class: 'pr-2', title: 'How far the backtested nudge moves him, in picks (capped at a round)' }, 'Nudge'),
        h('th', { class: 'pr-2 hidden sm:table-cell', title: `Value over a replacement starter in this lineup (expected points over ${17} weeks)` }, 'Value'),
        ...(look ? [h('th', { class: 'pr-2', title: `Points per week, Weeks 1-${board.weeks} (a missed week counts 0), and vs. what his ADP implied` }, 'Result')] : []));
      let lastTier = null;
      const rows = [];
      for (const r of list) {
        const t = T.get(r.id);
        if (t !== lastTier) { rows.push(h('tr', { 'data-tier-row': String(t) }, h('td', { colspan: look ? 7 : 6, class: 'pt-3 pb-1 text-xs font-semibold text-[#B85636] dark:text-[#E08A6A]' }, `Tier ${t}`))); lastTier = t; }
        const nudge = r.spots === 0 ? h('span', { class: 'text-slate-400' }, '—') : h('span', { class: r.spots > 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300' }, `${r.spots > 0 ? '▲' : '▼'}${Math.abs(r.spots)}`);
        const sub = [];
        // the two biggest reasons (they come biggest first); all of them on hover
        // an Avoid from the expert signals: say why, since his main nudge can be small or even up
        if (lists.get(r.id) === 'avoid' && r.avoid_reasons?.length) sub.push(h('div', { class: 'text-[11px] text-rose-700 dark:text-rose-300', 'data-avoid-reasons': '1' }, r.avoid_reasons.join(' · ')));
        if (r.reasons?.length) sub.push(h('div', { class: 'text-[11px] text-slate-500 dark:text-slate-400', 'data-reasons': '1', title: r.reasons.join(' · ') }, r.reasons.slice(0, 2).join(' · ') + (r.reasons.length > 2 ? ' …' : '')));
        if (r.flags?.length) sub.push(h('div', { class: 'flex flex-wrap gap-1 mt-0.5' }, ...r.flags.map(f => h('span', { class: 'text-[10px] px-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300', title: FLAG_NOTE, 'data-flag': f }, f))));
        rows.push(h('tr', { class: `border-t border-slate-100 dark:border-slate-800 align-top ${kept.has(r.id) ? 'opacity-60' : ''}`, 'data-player': r.id },
          h('td', { class: 'py-1 pr-2 tabular-nums' }, String(v === 'Overall' ? r.rank : r.posRank)),
          h('td', { class: 'pr-2 tabular-nums text-slate-500 hidden sm:table-cell', 'data-tier': String(t) }, String(t)),
          h('td', { class: 'pr-2' }, h('div', {}, h('span', { class: 'font-medium' }, r.name), ' ', h('span', { class: `text-xs ${POS_CLS[r.pos]}` }, `${r.pos}${v === 'Overall' ? r.posRank : ''}`), h('span', { class: 'text-xs text-slate-500' }, ` ${r.team || 'FA'}${r.age ? ` · ${r.age}` : ''}`),
            ...(lists.has(r.id) ? [h('span', { class: `ml-1 text-[10px] px-1.5 rounded ${LIST_BADGE[lists.get(r.id)][1]}`, 'data-list-badge': lists.get(r.id) }, LIST_BADGE[lists.get(r.id)][0])] : []),
            ...(kept.has(r.id) ? [h('span', { class: 'ml-1 text-[10px] px-1.5 rounded bg-[#D97757]/15 text-[#B85636] dark:text-[#E08A6A]', 'data-kept': '1' }, look ? 'kept' : 'keeper')] : [])), ...sub),
          h('td', { class: 'pr-2 tabular-nums whitespace-nowrap' }, fmt(r.adp, 1), h('span', { class: 'text-xs text-slate-500' }, ` ${r.pos}${r.posAdpRank}`)),
          h('td', { class: 'pr-2 tabular-nums', 'data-nudge': String(r.spots) }, nudge),
          h('td', { class: 'pr-2 tabular-nums hidden sm:table-cell' }, fmt(r.vorp, 0)),
          ...(look ? [h('td', { class: 'pr-2 tabular-nums whitespace-nowrap' }, fmt(r.ppw, 1), ' ', h('span', { class: `text-xs ${r.resid >= 3 ? 'text-emerald-700 dark:text-emerald-300' : r.resid <= -3 ? 'text-rose-700 dark:text-rose-300' : 'text-slate-500'}`, 'data-resid': String(r.resid) }, `${r.resid >= 0 ? '+' : ''}${fmt(r.resid, 1)}`))] : [])));
      }
      tableBox.replaceChildren(
        h('div', { class: 'overflow-x-auto' }, h('table', { class: 'w-full text-sm', 'data-board': v }, h('thead', {}, head), h('tbody', {}, ...rows))),
        ...(list.length ? [] : [h('p', { class: 'text-sm text-slate-500 p-2' }, 'No players match.')]));
    }

    // look-back: how the nudge did
    if (look) {
      const rep = nudgeReport(ranked.filter(r => r.adp <= model.max_adp), Math.ceil(N / 2));
      kids.push(h('section', { class: 'rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 text-sm', 'data-lookback': '1' },
        h('h3', { class: 'font-semibold mb-1' }, `How the nudge did in ${board.season}`),
        h('p', {}, `Players it moved up half a round or more (${rep.up.n}): ${rep.up.mean == null ? '—' : `${rep.up.mean >= 0 ? '+' : ''}${fmt(rep.up.mean, 2)}`} points a week vs. their ADP. Moved down half a round or more (${rep.down.n}): ${rep.down.mean == null ? '—' : `${rep.down.mean >= 0 ? '+' : ''}${fmt(rep.down.mean, 2)}`}.`),
        h('p', { 'data-lists-lookback': '1' }, listsLookback(ranked, lists, N)),
        h('p', { class: 'text-xs text-slate-500 dark:text-slate-400 mt-1' }, `In the ${fit[0]}-${fit[1]} backtest (each season predicted by a model that hadn't seen it), the nudge's correlation with results was ${fmt(model.loso_2020_2025, 2)}: a small, steady edge, not a reason to ignore ADP.`)));
    }

    // position by round, for this lineup
    const pbr = positionByRound(model.history, settings, { seasons: fit.length ? Array.from({ length: fit[1] - fit[0] + 1 }, (_, i) => fit[0] + i) : undefined });
    const cellOf = c => !c ? h('td', { class: 'px-2 text-slate-400' }, '') : h('td', { class: `px-2 tabular-nums ${c.of >= 3 && c.beat / c.of >= 2 / 3 ? 'font-semibold text-emerald-700 dark:text-emerald-300' : c.of >= 3 && c.beat / c.of <= 1 / 3 ? 'text-rose-700 dark:text-rose-300' : ''}`, title: `${c.n} players; beat this round's other positions in ${c.beat} of ${c.of} seasons` }, `${c.mean >= 0 ? '+' : ''}${fmt(c.mean, 1)}`, h('span', { class: 'text-[10px] text-slate-500' }, ` ${c.beat}/${c.of}`));
    kids.push(h('details', { class: 'rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 text-sm', 'data-pbr': '1' },
      h('summary', { class: 'font-semibold cursor-pointer' }, 'Position by round, for this lineup'),
      h('p', { class: 'text-xs text-slate-500 dark:text-slate-400 my-2' }, `Points a week over a replacement starter in ${fmtLine}, by round of ${N} picks, ${pbr.seasons[0]}-${pbr.seasons[pbr.seasons.length - 1]}. Small number: seasons the position beat the round's others. Green = most seasons, red = few. Set-and-forget value: a player who's benched or cut still counts all season, so late QBs (usually streamed) look worse than they play. Leanings, not rules: most cells are under 15 players.`),
      h('div', { class: 'overflow-x-auto' }, h('table', { class: 'text-sm' },
        h('thead', {}, h('tr', { class: 'text-left text-xs text-slate-500' }, h('th', { class: 'pr-2' }, 'Round'), ...QB_TE.map(p => h('th', { class: `px-2 ${POS_CLS[p]}` }, p)))),
        h('tbody', {}, ...pbr.table.map(r => h('tr', { class: 'border-t border-slate-100 dark:border-slate-800' }, h('td', { class: 'pr-2' }, String(r.round)), ...QB_TE.map(p => cellOf(r[p])))))))));

    kids.push(h('details', { class: 'rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 text-sm' },
      h('summary', { class: 'font-semibold cursor-pointer' }, 'How this board works'),
      h('ul', { class: 'list-disc ml-5 mt-2 space-y-1' },
        h('li', {}, 'ADP is the backbone: Sleeper PPR ADP, which is hard to beat. Each player is worth what his position at his ADP has scored in past seasons.'),
        h('li', {}, 'The nudge: a small model, backtested on 2020-2025 with each season held out, from five things that held up: teammates at his position drafted ahead, rookie, last season\'s scoring vs. his price, efficiency per route / carry, and a new team or vacated targets. It moves a player at most one round; the reasons say which way each pushed (▲ up, ▼ down).'),
        h('li', {}, 'Rankings are by value over a replacement starter in this lineup, so superflex, 3-WR or TE-premium-style lineups reorder the positions (scoring is PPR, as the ADP is).'),
        h('li', {}, 'Flags describe a player (rushing QB, TD-heavy year, crowded room, older workhorse RB, vacated targets, rookie). In the backtest none beat ADP, so they inform, they don\'t rank.'),
        h('li', {}, 'Late rounds: picks after round 10 have rarely busted (you drop them for free). The model didn\'t pick late players better than chance, so take upside there.'))));

    body.replaceChildren(...kids);
    drawTable();
  }
  await draw();
}

// what each list means, with its backtest (engines/preseason.js draftLists)
const LIST_NOTE = {
  all: () => '',
  target: N => `Targets: the biggest upward nudges in rounds 1-${TARGET_ROUNDS} (about a fifth of each pool). Backtest, 2020-2025: rounds 6-${TARGET_ROUNDS} targets beat their ADP by 0.8 points a week (2026: +1.2); rounds 1-5 by 0.4, but lost 1.1 in 2026, so lean on the middle-round ones. Rounds of ${N}.`,
  avoid: (N, look, expert) => expert
    ? `Avoids: the lowest scores in rounds 1-${TARGET_ROUNDS} from the nudge plus two FantasyPros signals: falling in the expert ranks since mid-July, and experts split on him for his rank. Backtest: rounds 1-5 0.7 points a week below their ADP (2026: 1.6 below), rounds 6-${TARGET_ROUNDS} 1.0 below (2026: 3.0 below). A player on both lists goes on neither. Rounds of ${N}.`
    : `Avoids: the biggest downward nudges in rounds ${AVOID_FROM_ROUND}-${TARGET_ROUNDS}. Backtest: 0.9 points a week below their ADP (2026: 1.6 below). Early-round players aren't marked until the expert signals are in (June). Rounds of ${N}.`,
  dart: N => `Dart throws: the board's best ${Math.round(N * DARTS_PER_TEAM)} players from round ${DART_FROM_ROUND} on. Backtest: 26% became weekly starters (QB12 / RB24 / WR30 / TE12) vs. 22% for the earliest ${Math.round(N * DARTS_PER_TEAM)} by ADP and 17% for any late pick (2026: 53% / 40% / 23%). Upside picks: most still miss.`,
};

function listsLookback(ranked, lists, N) {
  const part = (k, keep = () => true) => { const r = ranked.filter(x => lists.get(x.id) === k && x.resid != null && keep(x)); return r.length ? { n: r.length, mean: r.reduce((a, x) => a + x.resid, 0) / r.length } : null; };
  const sgn = v => `${v >= 0 ? '+' : ''}${fmt(v, 2)}`;
  // targets split like the list's note: rounds 1-5 and 6-10
  const early = x => Math.ceil(x.adp / N) <= 5;
  const t = part('target', early), tm = part('target', x => !early(x)), a = part('avoid'), d = part('dart');
  return `Targets, rounds 1-5 (${t?.n ?? 0}): ${t ? sgn(t.mean) : '—'} points a week vs. ADP; rounds 6-${TARGET_ROUNDS} (${tm?.n ?? 0}): ${tm ? sgn(tm.mean) : '—'}. Avoids (${a?.n ?? 0}): ${a ? sgn(a.mean) : '—'}. Dart throws (${d?.n ?? 0}): ${d ? sgn(d.mean) : '—'}.`;
}

// who joined, left, moved team or moved the most since last week (data/preseason/history/{season}.json, weekly)
function changesBox(board, hist) {
  const today = (board.built || new Date().toISOString()).slice(0, 10);
  const c = weeklyChanges(board.players, hist, today);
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
  const parts = [
    group('New on the board', 'added', c.added, p => `ADP ${fmt(p.adp, 1)}`),
    group('Off the board (no ADP now)', 'removed', c.removed, p => `was ADP ${fmt(p.adp, 1)}`),
    group('New team', 'teams', c.teams, p => `from ${p.fromTeam}`),
    group('Rising', 'risers', c.risers, p => `▲${fmt(p.picks, 0)} picks · ${fmt(p.from, 1)} → ${fmt(p.adp, 1)}`),
    group('Falling', 'fallers', c.fallers, p => `▼${fmt(-p.picks, 0)} picks · ${fmt(p.from, 1)} → ${fmt(p.adp, 1)}`),
  ].filter(Boolean);
  const tally = [[c.added, 'new'], [c.removed, 'off'], [c.teams, 'new team'], [c.risers, 'rising'], [c.fallers, 'falling']].filter(([a]) => a.length).map(([a, w]) => `${a.length} ${w}`).join(' · ');
  box.append(h('summary', { class: 'font-semibold cursor-pointer' }, `Changes since ${c.since}`, h('span', { class: 'font-normal text-xs text-slate-500 dark:text-slate-400' }, ` ${tally || 'none'}`)),
    ...(parts.length ? [h('div', { class: 'grid sm:grid-cols-2 gap-x-6' }, ...parts)] : [h('p', { class: 'text-xs text-slate-500 mt-1' }, 'No changes.')]),
    h('p', { class: 'text-xs text-slate-500 dark:text-slate-400 mt-2' }, 'Sleeper ADP, compared week to week. Rising / falling: the biggest moves among players drafted in the top 200.'));
  return box;
}
