// Buy & Sell: Buy Low / Sell High boards from the Redraft Mispricing Score (engines/mispricing.js), each card with an
// expandable Role Forecast and expected-points breakdown.
import { h, warnings, injuryMark } from './dom.js?v=f1d33c6b';
import { getModel, getUsage, fmt, teamName, myTeam } from '../model.js?v=c94adf4a';
import { mispricing, usageFor, BOARD_CUT, ROLE_MOVE, MOSTLY_OUT, MIN_GAMES } from '../engines/mispricing.js?v=5434690d';
import { deadlinePassed } from '../engines/leagueMath.js?v=576c78b8';
import { timeText } from '../engines/freshness.js?v=bf483296';

export async function render(el) {
  el.append(h('h2', { class: 'text-xl font-semibold mb-1' }, 'Buy & Sell'));
  const status = h('p', { class: 'text-sm text-slate-500 dark:text-slate-400', role: 'status' }, 'Loading…');
  el.append(status);
  let m, usage;
  try { [m, usage] = await Promise.all([getModel(), getUsage()]); } catch (e) { status.textContent = `Couldn't load the player data (${e.message}). Try again in a moment.`; status.className = 'text-sm text-red-600'; return; }
  status.remove();
  const { state, settings, table } = m, over = !!state && (state.currentWeek > 18 || (table.proj.inSeason && !table.proj.weeks.length));
  if (over) { el.append(h('p', { class: 'text-sm', 'data-season-over': '1' }, "Your league's season is over, so there's nobody left to buy or sell for it.")); return; }   // (Dec 23, audit) as Waivers says
  if (table.proj.early) { el.append(h('p', { class: 'text-sm', 'data-early': '1' }, `Buy Low and Sell High start after Week ${MIN_GAMES}: a player needs ${MIN_GAMES} games first.`)); return; }
  const warn = warnings([deadlinePassed(state), ...m.notes(['league', 'ros', 'values', 'depth', ...(usage ? ['usage'] : [])], { usage })].filter(Boolean));
  if (warn) el.append(warn);
  usage = usageFor(usage, state?.season ?? m.ros?.season);
  if (!usage) { el.append(h('p', { class: 'text-sm' }, "This season's usage data isn't available yet, so the boards can't be built.")); return; }
  const res = mispricing({ table, usage, scoring: settings.scoring });
  const mine = myTeam(state);
  let filter = 'all';

  el.append(h('p', { class: 'text-sm text-slate-600 dark:text-slate-300' },
    `Players whose trade market (FantasyCalc redraft) disagrees with their production: rest-of-season points and the Role Forecast, ranked against their position${state ? ', in your league\'s scoring' : ''}. Usage through week ${usage.throughWeek}.`));
  const sel = state ? h('select', { class: 'mt-3 border rounded px-2 py-1 text-sm bg-white dark:bg-slate-900', 'aria-label': 'Whose players' },
    h('option', { value: 'all' }, 'All players'), h('option', { value: 'mine' }, 'My team'), h('option', { value: 'others' }, 'Other teams'), h('option', { value: 'fa' }, 'Free agents')) : null;
  const boards = h('div', { class: 'mt-4 grid gap-4 md:grid-cols-2' });

  const keep = x => filter === 'all' || (filter === 'mine' && x.row.owner === mine) || (filter === 'others' && x.row.owner && x.row.owner !== mine) || (filter === 'fa' && !x.row.owner);
  function card(x, kind) {
    const r = x.row;
    // (Dec 23, audit) every flag, not only the ones that agree with the board he's on; his injury status; and, when he's expected to miss much of what's
    // left, that this is what holds his points down (MOSTLY_OUT)
    const mark = injuryMark(m.statusOf(r.id)), avail = table.proj.players[r.id]?.avail, out = kind === 'sell' && avail != null && avail < MOSTLY_OUT;
    const flags = [...(out ? [{ text: `expected to play about ${Math.round(100 * avail)}% of the games left, which is part of why his points are low` }] : []), ...x.flags];
    return h('li', { class: 'rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2' },
      h('details', {},
        h('summary', { class: 'cursor-pointer list-none' },
          h('div', { class: 'flex items-baseline justify-between gap-2' },
            h('span', { class: 'font-medium' }, `${r.name} `, ...(mark ? [mark, ' '] : []), h('span', { class: 'text-xs text-slate-500 dark:text-slate-400' }, `${r.pos}${r.posRank} · ${r.nflTeam || 'FA'}${state ? ` · ${r.owner ? teamName(state, r.owner) : 'free agent'}` : ''}`)),
            h('span', { class: `tabular-nums text-sm font-semibold ${kind === 'buy' ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`, title: 'Production percentile minus market percentile, at his position' }, `${x.score > 0 ? '+' : ''}${fmt(x.score)}`)),
          flags.length ? h('ul', { class: 'mt-1 text-xs text-slate-600 dark:text-slate-300 list-disc pl-4' }, flags.map(f => h('li', {}, f.text))) : null),
        h('dl', { class: 'mt-2 grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs' },
          [['Market value', `${fmt(x.market)} (${fmt(x.pMarket)} pct)`],
            ['Production pct', fmt(x.pProd)],
            ['Produces like', `a ${fmt(x.implied)} player (${x.valueGap >= 0 ? '+' : ''}${fmt(x.valueGap)})`],
            ['ROS PPG', fmt(x.ros, 1)],
            ['Role Forecast', `${fmt(x.rf.pred, 1)} PPR PPG (${fmt(x.rf.score)}/100)`],
            ['Role, last 4 vs season', `${x.rf.move >= 0 ? '+' : ''}${fmt(x.rf.move)} pts`],
            ['Expected PPG', `${fmt(x.ex.xppg, 1)} vs ${fmt(x.ex.par, 1)} actual`],
            ['TDs', `${x.ex.td} on ${fmt(x.ex.tdx, 1)} expected`],
            ['Games', String(x.u.s.g)]].flatMap(([k, v]) => [h('dt', { class: 'text-slate-500 dark:text-slate-400' }, k), h('dd', { class: 'tabular-nums' }, v)]))));
  }
  function draw() {
    // nobody can sell a free agent: with a league synced he's on Sell High only when that's who you asked for (Dec 23, audit)
    const buy = res.buy.filter(keep), sell = res.sell.filter(x => keep(x) && (!state || x.row.owner || filter === 'fa'));
    const board = (title, list, kind, empty) => h('section', { 'aria-label': title },
      h('h3', { class: 'font-semibold mb-2' }, title),
      list.length ? h('ol', { class: 'space-y-2' }, list.map(x => card(x, kind))) : h('p', { class: 'text-sm text-slate-500 dark:text-slate-400' }, empty));
    boards.replaceChildren(
      board('Buy Low', buy, 'buy', 'No buy-low players here.'),
      board('Sell High', sell, 'sell', 'No sell-high players here.'));
  }
  sel?.addEventListener('change', () => { filter = sel.value; draw(); });
  const ex = res.excluded;
  el.append(sel || h('span'), boards,
    h('ul', { class: 'mt-4 text-xs text-slate-500 dark:text-slate-400 list-disc pl-5 space-y-0.5' },
      h('li', {}, `Score = his production percentile (the average of rest-of-season PPG and the Role Forecast) minus his market percentile, among ${res.scored.length} RBs, WRs and TEs. Boards show gaps of ${BOARD_CUT}+ points, ordered by value: the market value of a player at his production percentile minus his own. Backtest, 2021-2025, with FantasyPros' rest-of-season ranks standing in for the market: the strongest buys beat what their market rank usually scores by 0.9 points a game (58% beat it); the strongest sells fell short by 0.5 (42% beat it). A small edge, so treat it as a tiebreaker.`),
      h('li', {}, `Role Forecast: PPR points a game expected over his next 4 games, the same number as on the Stats page: snap, rush, target and air-yard shares and PPG this season, plus last season, draft pick and NFL year (tested on 2020-2025, each season by a fit that never saw it: misses of RB 3.2, WR 2.9, TE 2.0 PPG). "Role up / down" = last 4 games ${ROLE_MOVE}+ points off his season on its 0-100 scale.`),
      h('li', {}, 'Expected PPG: ffopportunity expected points, moved to your catch, TE-premium, pass-TD and interception values; compared with actual points on the same scoring. TD flags: 2+ touchdowns off expected. Context only: in the same backtest neither one predicted who beat the market, so they\'re listed as facts about him, for or against.'),
      [...res.buy, ...res.sell].some(x => { const s = m.statusOf(x.row.id); return s?.injury || s?.lastWeekTag; }) ? h('li', {}, `Beside a name: IR, PUP, O (out) or D (doubtful) = his injury status as of ${timeText(m.depth?.updatedAt)}; DNP = missed his last game. Rest-of-season points count the games he's expected to miss; the Role Forecast doesn't.`) : null,
      ex.count ? h('li', {}, `Left off (${ex.count}): ${Object.entries(ex.why).map(([k, n]) => `${k} ${n}`).join(', ')}. QBs have no Role Forecast.`) : null));
  draw();
}
