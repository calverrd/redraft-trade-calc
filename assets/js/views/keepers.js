// Keepers: the keeper board from the owner's keeper prototype (legacy/keeper.html), on the synced league.
//   Keeper crunch: teams with more good keepers than slots (they lose the extras for nothing: trade targets).
//   Rental sellers: bottom-half teams holding valued players they can't keep.
//   Keeper board: every team's players with next year's keeper cost, years left and keeper score; tick to lock a
//   keeper in, untick to lock him out, and every team's keepers and pick values recalculate.
//   Pick ownership: next season's picks by round (extra = green, traded away = red).
import { h, warnings } from './dom.js?v=f1d33c6b';
import { getModel, fmt, myTeam } from '../model.js?v=0e2d208b';
import { buildKeeperCtx, solve, boardLists, goesFor, priceFaults, planningOwnDraft, DEFAULT_RULES, SCORE_Y2 } from '../engines/keeper.js?v=a836e2fa';
import { readEspnSeason, saveEarlierSeason, forgetEarlierSeason, earlierSeason } from '../state/earlierSeason.js?v=02750b2c';
import { ESPN_WORKER_URL } from '../config.js?v=80027ecf';
import { marketFormat, draftedElsewhere } from '../engines/trade.js?v=a8493530';

const LS_RULES = 'rtc_keeper_rules', LS_LOCKS = 'rtc_keeper_locks';
const getLS = (k, league) => { try { return JSON.parse(localStorage.getItem(k) || '{}')[league] || {}; } catch { return {}; } };
/** This league's keeper rules as saved on the Keepers tab (the Trade Calc reads them too). */
export const savedKeeperRules = leagueId => getLS(LS_RULES, leagueId);
/** This league's keeper locks as set on the Keepers tab (the Draft board shows the resulting keepers). */
export const savedKeeperLocks = leagueId => getLS(LS_LOCKS, leagueId);
// leagues whose draft for a season was held somewhere else, as told on the Trade Calc: {league id: season}. Sleeper and ESPN go on calling such a draft still to come
const LS_ELSEWHERE = 'rtc_drafted_elsewhere';
const elsewhere = () => { try { return JSON.parse(localStorage.getItem(LS_ELSEWHERE)) || {}; } catch { return {}; } };
export const saveElsewhere = (state, yes) => { try { const all = elsewhere(); if (yes) all[state.leagueId] = state.season; else delete all[state.leagueId]; localStorage.setItem(LS_ELSEWHERE, JSON.stringify(all)); } catch { /* not remembered */ } };
/** The league as both keeper pages plan it: with its draft behind it when it was held somewhere else (an early reader, Dec 31: only the Trade Calc knew, so the two planned
 *  different seasons). */
export const leagueNow = state => (state?.mode === 'keeper' && planningOwnDraft(state) && elsewhere()[state.leagueId] === state.season ? draftedElsewhere(state) : state);
const setLS = (k, league, v) => { try { const all = JSON.parse(localStorage.getItem(k) || '{}'); all[league] = v; localStorage.setItem(k, JSON.stringify(all)); } catch { /* not remembered */ } };
const POS_CLS = { QB: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950 dark:text-rose-300 dark:border-rose-900', RB: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-900',
  WR: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950 dark:text-sky-300 dark:border-sky-900', TE: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-900' };
const badge = pos => h('span', { class: `inline-block w-9 text-center text-[11px] font-semibold rounded border px-1 ${POS_CLS[pos] || 'bg-slate-50 text-slate-600 border-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700'}` }, pos);

export async function render(el) {
  el.append(h('h2', { class: 'text-xl font-semibold mb-1' }, 'Keepers'));
  const status = h('p', { class: 'text-sm text-slate-500 dark:text-slate-400', role: 'status' }, 'Loading…');
  el.append(status);
  let m;
  try { m = await getModel(); } catch (e) { status.textContent = `Couldn't load the player data (${e.message}). Try again in a moment.`; status.className = 'text-sm text-red-600'; return; }
  status.remove();
  const { values, index } = m, state = leagueNow(m.state), held = state !== m.state;
  if (!state) { el.append(h('p', { class: 'text-sm' }, 'Sync a keeper league on the League tab to see its keeper board.')); return; }
  if (state.mode !== 'keeper') { el.append(h('p', { class: 'text-sm' }, 'This is a redraft league: there are no keepers to plan.')); return; }
  const L = state.leagueId, mine = myTeam(state);
  let rules = getLS(LS_RULES, L), locks = getLS(LS_LOCKS, L);
  const body = h('div'), warn = warnings(m.notes(['league', 'values']));
  if (warn) el.append(warn);

  // a Sleeper league that was on ESPN last season: Sleeper has nothing of it, so its prices and years kept are read from there, once (state/earlierSeason.js)
  function espnBox() {
    const e = earlierSeason(L), own = m.saved?.keeperHistory;
    if (state.platform !== 'sleeper' || !(e || !own || own.draftSeason == null || own.before === false)) return null;
    const last = own?.draftSeason != null ? own.draftSeason - 1 : m.saved.season - 1, small = 'text-xs text-slate-500 dark:text-slate-400', again = () => { el.replaceChildren(); render(el); };
    if (e) return h('div', { class: small, 'data-espn': 'read' }, `From ${e.name ? `“${e.name}” on ESPN` : 'ESPN'}: ${Object.keys(e.players).length} players' ${e.season} prices, ${Object.values(e.players).filter(p => p.kept).length} of them keepers that year. `,
      h('button', { type: 'button', class: 'underline', onclick: () => { forgetEarlierSeason(L); again(); } }, e.name ? 'Not your league? Forget them' : 'Forget them'));
    const no = h('input', { inputmode: 'numeric', class: 'border rounded px-2 py-1 w-32 bg-white dark:bg-slate-900', 'aria-label': 'ESPN league number' }), said = h('p', { class: `${small} w-full`, role: 'status' });
    const go = h('button', { type: 'button', class: 'underline', onclick: async () => {
      go.disabled = true; said.textContent = `Reading ${last} from ESPN…`;
      try {
        const x = await readEspnSeason(no.value.trim(), last, { index, workerUrl: ESPN_WORKER_URL });
        if (x.auction !== (state.draftType === 'auction')) throw new Error(`That league drafted by ${x.auction ? 'auction' : 'rounds'} and this one doesn't, so its prices don't carry over.`);
        if (!saveEarlierSeason(L, x)) throw new Error("This browser won't keep them.");
        again();
      } catch (err) { said.textContent = /private/i.test(err.message) ? "That ESPN league is private. If its commissioner makes it viewable to the public for a minute, it can be read: once is enough." : err.message; go.disabled = false; }
    } }, 'Bring its prices');
    return h('div', { class: 'flex flex-wrap items-center gap-2 border-t border-slate-200 dark:border-slate-800 pt-2', 'data-espn': 'ask' }, h('span', {}, `On ESPN in ${last}? League number`), no, go, said);
  }

  function draw() {
    const ctx = buildKeeperCtx({ state, values, format: marketFormat(state.settings), names: id => index.player(id), rules, locks });
    const res = solve(ctx), { crunch, rentals } = boardLists(ctx, res);
    const name = pid => ctx.byId.get(pid)?.name || pid;
    const costLabel = (pid, v) => {
      if (!v.seq.length) return 'rental';
      const c = ctx.auction ? `$${v.seq[0]} → $${Math.round(goesFor(pid, { ...ctx, factor: res.factor }))}` : `Rd ${res.effRound.get(pid) || v.seq[0]}`;
      return `${c} · ${v.seq.length}y`;
    };
    const kids = [];
    kids.push(h('p', { class: 'text-sm text-slate-600 dark:text-slate-300' },
      `${ctx.nextSeason} keepers: ${ctx.K} per team. `,
      ctx.auction ? `A kept player costs his price plus $${ctx.rules.dollarIncrease} a year, and at least $${ctx.rules.waiverDollars} (an RB $${ctx.rules.waiverDollarsRB}). A waiver add costs that minimum. ` : `A kept player costs one round earlier than he was drafted (never later than Rd ${ctx.rules.minRoundCost}; waiver adds count as Rd ${ctx.rules.waiverRound}). `,
      `Up to ${ctx.rules.maxKeepYears} year${ctx.rules.maxKeepYears > 1 ? 's' : ''}.`,
      held ? ` You said on the Trade Calc that the ${state.season} draft was held somewhere else, so this is the season after.` : '',
      (t => (t ? h('span', { 'data-price-faults': '1' }, ` ${t}`) : ''))(priceFaults(state, ctx.rules)),
      ctx.hasHistory && state.platform === 'espn' && ctx.rules.dropReset ? " Somebody dropped and picked up again counts as a waiver add, unless he was traded after that: ESPN doesn't say." : '',
      ctx.hasHistory && ctx.auction && !ctx.rules.dropReset ? ' Somebody dropped and picked up again still costs his price.' : ''));

    const card = (title, sub, items, empty, tone) => h('section', { class: `rounded border ${tone} bg-white dark:bg-slate-900 p-3`, 'aria-label': title },
      h('h3', { class: 'font-semibold' }, title), h('p', { class: 'text-xs text-slate-500 dark:text-slate-400 mb-2' }, sub),
      items.length ? h('ul', { class: 'text-sm space-y-0.5' }, items) : h('p', { class: 'text-sm text-slate-500 dark:text-slate-400' }, empty));
    kids.push(h('div', { class: 'mt-4 grid gap-4 md:grid-cols-2' },
      card('Keeper crunch', `Teams with more than ${ctx.K} positive-surplus keepers. The extras get thrown back for nothing: prime trade targets.`,
        crunch.map(c => h('li', {}, h('b', {}, c.team.name), `: ${c.players.slice(0, 5).map(name).join(', ')}${c.players.length > 5 ? ` +${c.players.length - 5} more` : ''}`)), 'No team is over the limit right now.', 'border-amber-300 dark:border-amber-800'),
      card('Rental sellers', "Bottom-half teams holding valued players they can't keep (0 years left).",
        rentals.map(c => h('li', {}, h('b', {}, c.team.name), ` (#${ctx.standRank[c.team.teamId]}): ${c.players.map(name).join(', ')}`)), 'None found.', 'border-rose-300 dark:border-rose-800')));

    kids.push(h('div', { class: 'mt-6 flex flex-wrap items-baseline justify-between gap-2' },
      h('h3', { class: 'font-semibold' }, 'Keeper board'),
      Object.keys(locks).length ? h('button', { type: 'button', class: 'text-sm underline', onclick: () => { locks = {}; setLS(LS_LOCKS, L, locks); draw(); } }, `Clear ${Object.keys(locks).length} lock${Object.keys(locks).length > 1 ? 's' : ''}`) : null));
    kids.push(h('p', { class: 'text-xs text-slate-500 dark:text-slate-400 mb-2' }, `Tick or untick to lock a keeper decision: every team's keepers and pick values recalculate. Number = keeper score (next year's surplus + ${SCORE_Y2 === 0.5 ? '½' : SCORE_Y2} the year after's), in value points.${ctx.auction ? " $15 → $24: he costs $15, and he'd go for about $24 with the likely keepers gone." : ''}`));
    const teams = ctx.teams.slice().sort((a, b) => ctx.standRank[a.teamId] - ctx.standRank[b.teamId]);
    kids.push(h('div', { class: 'grid gap-4 md:grid-cols-2 xl:grid-cols-3' }, teams.map(t => {
      const list = t.players.slice().sort((a, b) => {
        const va = res.values.get(a), vb = res.values.get(b);
        return ((vb?.score || 0) - (va?.score || 0)) || ((ctx.byId.get(b)?.vr || 0) - (ctx.byId.get(a)?.vr || 0));
      });
      const keptN = list.filter(pid => res.kept.has(pid)).length;
      return h('section', { class: `min-w-0 rounded border bg-white dark:bg-slate-900 p-3 ${t.teamId === mine ? 'border-sky-400 dark:border-sky-700' : 'border-slate-200 dark:border-slate-800'}`, 'aria-label': `${t.name} keepers`, 'data-team': t.teamId },
        h('div', { class: 'flex flex-wrap items-baseline gap-x-2 mb-2' }, h('span', { class: 'font-semibold' }, t.name),
          h('span', { class: 'text-xs text-slate-500 dark:text-slate-400' }, ctx.own ? (ctx.orderSet ? `pick ${ctx.teamSlot[t.teamId]}` : 'draft order not set yet') : `${t.wins}-${t.losses} · #${ctx.standRank[t.teamId]} · proj. pick ${ctx.teamSlot[t.teamId]}`),
          h('span', { class: `ml-auto text-xs ${keptN >= ctx.K ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}`, 'data-kept': keptN }, `${keptN}/${ctx.K} kept`)),
        h('div', { class: 'space-y-0.5 text-sm' }, list.map(pid => {
          const p = ctx.byId.get(pid), v = res.values.get(pid) || { score: 0, seq: [] };
          const eligible = ctx.seqOf(pid).length > 0, lock = locks[pid], note = res.notes.get(pid);
          const box = h('input', { type: 'checkbox', checked: res.kept.has(pid), disabled: !eligible, 'aria-label': `Keep ${p?.name || pid}` });
          box.addEventListener('change', () => { locks[pid] = box.checked ? 'in' : 'out'; setLS(LS_LOCKS, L, locks); draw(); });
          return h('label', { class: `flex items-center gap-2 py-0.5 ${eligible ? '' : 'opacity-75'}`, title: note || '' },
            box, badge(p?.pos), h('span', { class: 'truncate' }, p?.name || pid),
            lock ? h('span', { title: lock === 'in' ? 'You locked him in' : 'You locked him out', 'aria-label': 'locked' }, '🔒') : null,
            note ? h('span', { class: 'text-amber-700 dark:text-amber-400', title: note }, '!') : null,
            h('span', { class: 'ml-auto text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap' }, costLabel(pid, v)),
            h('span', { class: `w-14 text-right tabular-nums text-xs ${v.score > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}` }, fmt(v.score)));
        })));
    })));

    // pick ownership grid, next season (snake drafts only: an auction has no rounds to trade)
    const rounds = Array.from({ length: ctx.T }, (_, i) => i + 1);
    if (!ctx.auction) kids.push(h('section', { class: 'mt-6 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3', 'aria-label': 'Pick ownership' },
      h('h3', { class: 'font-semibold' }, `Pick ownership · ${ctx.nextSeason} rounds 1–${ctx.T}`),
      h('p', { class: 'text-xs text-slate-500 dark:text-slate-400 mb-2' }, 'Green = holding extra picks in that round, red = traded it away.'),
      h('div', { style: 'overflow-x:auto;max-width:100%', class: 'overflow-x-auto', tabindex: '0', role: 'region', 'aria-label': 'Who owns each pick, scrolls sideways' }, h('table', { class: 'text-sm' },
        h('thead', {}, h('tr', { class: 'text-xs text-slate-500 dark:text-slate-400' }, h('th', { class: 'text-left pr-3 py-1' }, 'Team'), rounds.map(r => h('th', { class: 'px-2' }, String(r))))),
        h('tbody', {}, ctx.teams.map(t => h('tr', { class: `border-t border-slate-100 dark:border-slate-800 ${t.teamId === mine ? 'bg-sky-50 dark:bg-sky-950' : ''}` },
          h('td', { class: 'py-1 pr-3 whitespace-nowrap' }, t.name),
          rounds.map(r => { const n = (ctx.owned[t.teamId][r] || []).length; return h('td', { class: `px-2 text-center tabular-nums ${n > 1 ? 'bg-emerald-100 dark:bg-emerald-900 font-bold' : n === 0 ? 'bg-rose-100 text-rose-600 dark:bg-rose-950' : ''}`, 'data-picks': n }, String(n)); }))))))));

    // league rules (saved on this device, per league)
    const num = (k, label, min, max) => {
      const i = h('input', { type: 'number', min, max, value: k === 'K' ? ctx.K : (ctx.rules[k] ?? ''), class: 'border rounded px-2 py-1 w-20 bg-white dark:bg-slate-900', 'aria-label': label });
      i.addEventListener('change', () => {
        const v = Number(i.value);
        if (i.value === '' || !Number.isFinite(v)) delete rules[k]; else rules[k] = Math.min(max, Math.max(min, Math.round(v)));
        setLS(LS_RULES, L, rules); draw();
      });
      return h('label', { class: 'flex items-center justify-between gap-3' }, label, i);
    };
    const fr = h('select', { class: 'border rounded px-2 py-1 bg-white dark:bg-slate-900', 'aria-label': 'First-round rule' },
      h('option', { value: 'B', selected: ctx.rules.firstRoundRule === 'B' }, 'Round 1 picks can\'t be kept'), h('option', { value: 'A', selected: ctx.rules.firstRoundRule === 'A' }, 'No keeper can cost a 1st'));
    fr.addEventListener('change', () => { rules.firstRoundRule = fr.value; setLS(LS_RULES, L, rules); draw(); });
    const dr = h('input', { type: 'checkbox', checked: ctx.rules.dropReset, 'aria-label': 'Drop reset' });
    dr.addEventListener('change', () => { rules.dropReset = dr.checked; setLS(LS_RULES, L, rules); draw(); });
    // each change redraws the tab, and the box stays as it is on the page: its toggle event comes a moment after the click (Dec 24)
    kids.push(h('details', { class: 'mt-6 text-sm', 'data-rules': '', open: body.querySelector('[data-rules]')?.open ?? false }, h('summary', { class: 'cursor-pointer font-semibold' }, 'League keeper rules'),
      h('div', { class: 'mt-2 grid gap-2 max-w-md' },
        num('K', 'Keepers per team', 1, 10), num('maxKeepYears', 'Years a player can be kept (1-2)', 1, 2),
        ctx.auction ? num('dollarIncrease', 'Price increase per year kept ($)', 0, 50) : null,
        ctx.auction ? num('waiverDollars', 'Least a keeper can cost ($)', 1, 200) : null,
        ctx.auction ? num('waiverDollarsRB', 'Least an RB can cost ($)', 1, 200) : null,
        ctx.auction ? null : num('waiverRound', 'Waiver adds count as drafted in round', 1, 30),
        ctx.auction ? null : num('minRoundCost', 'Latest round a keeper can cost', 1, 30),
        ctx.auction ? null : h('label', { class: 'flex items-center justify-between gap-3' }, 'First round', fr),
        h('label', { class: 'flex items-center justify-between gap-3' }, ctx.auction ? 'Dropped and re-added costs the minimum' : 'Dropped and re-added = waiver cost', dr),
        espnBox(),
        h('p', { class: 'text-xs text-slate-500 dark:text-slate-400' }, `Defaults: ${DEFAULT_RULES.maxKeepYears} years, ${ctx.auction ? `$${DEFAULT_RULES.dollarIncrease} more each year, at least $${DEFAULT_RULES.waiverDollars} ($${DEFAULT_RULES.waiverDollarsRB} for an RB)` : `Rd ${DEFAULT_RULES.minRoundCost} at the latest, a waiver add counts as Rd ${DEFAULT_RULES.waiverRound}`}. Saved on this device for this league. Values are FantasyCalc's. Next year: ${ctx.basis?.by === 'list' ? `our own order of next summer's drafts, with the experts' list of ${new Date(`${ctx.basis.date}T12:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })} in it` : ctx.basis ? 'his place at his position (0.2 redraft, 0.8 dynasty), and where that place usually goes in August drafts' : ctx.own ? 'the redraft value' : '0.6 redraft + 0.4 dynasty'}. The year after: ${ctx.own ? '0.6 / 0.4' : '0.35 / 0.65'}.`),
        Object.keys(rules).length ? h('button', { type: 'button', class: 'justify-self-start underline', onclick: () => { rules = {}; setLS(LS_RULES, L, rules); draw(); } }, 'Back to defaults') : null)));
    body.replaceChildren(...kids);
  }
  el.append(body);
  draw();
}
