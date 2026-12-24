// Trade Chart: every player's blended redraft value for the synced league (or default 12-team PPR settings), tiered,
// with overall and position rank, 30-day market trend and rest-of-season points per game.
import { h, ACC, warnings, searchKey } from './dom.js?v=3fb192dc';
import { getModel, fmt, teamName, myTeam } from '../model.js?v=36c61cbe';
import { kdstScoringText, kdstStarted } from '../engines/kdst.js?v=8740fb5e';
import { tiers } from '../engines/trade.js?v=8ee427e4';

const POS = ['All', 'QB', 'RB', 'WR', 'TE', 'K', 'DST'];
const PAGE = 150;
// scoring worked out from the rest-of-season model's yards (vorp.js EXTRA), in words
const EXTRA_NAME = { pass_fd: 'passing first downs', rush_fd: 'rushing first downs', rec_fd: 'receiving first downs', pass_cmp: 'completions', pass_inc: 'incompletions', fum: 'fumbles' };

export async function render(el) {
  el.append(h('h2', { class: 'text-xl font-semibold mb-1' }, 'Trade Chart'));
  const status = h('p', { class: 'text-sm text-slate-500 dark:text-slate-400', role: 'status' }, 'Loading values…');
  el.append(status);
  let m;
  try { m = await getModel(); } catch (e) { status.textContent = `Couldn't load the player data (${e.message}). Try again in a moment.`; status.className = 'text-sm text-red-600'; return; }
  status.remove();
  const { state, table } = m;
  const tier = tiers(table.rows);
  const mine = myTeam(state);

  const warn = warnings(m.notes(['league', 'ros', 'values', 'kdst']));
  if (warn) el.append(warn);
  el.append(h('p', { class: 'text-sm text-slate-600 dark:text-slate-300' },
    state ? `Values for your league's scoring and lineup (${state.settings.numTeams} teams). ` : 'No league synced: values for a 12-team, 1-QB PPR league. Sync a league on the League tab for its own scoring. ',
    'Value blends the trade market (FantasyCalc redraft) with rest-of-season points above replacement.'));

  let pos = 'All', q = '', owner = 'all', shown = PAGE;
  // a name tapped in the Weekly Report (views/weekly.js) opens the chart searched for him, once
  try { q = sessionStorage.getItem('rtc_chart_q') || ''; sessionStorage.removeItem('rtc_chart_q'); } catch (e) { q = ''; }
  const search = h('input', { type: 'search', placeholder: 'Search players', class: 'border rounded px-2 py-1 w-full sm:w-56 bg-white dark:bg-slate-900', 'aria-label': 'Search players' });
  const posBtns = h('div', { class: 'flex flex-wrap gap-1', role: 'group', 'aria-label': 'Position' });
  const ownSel = state ? h('select', { class: 'border rounded px-2 py-1 bg-white dark:bg-slate-900', 'aria-label': 'Whose players' },
    h('option', { value: 'all' }, 'All players'), h('option', { value: 'fa' }, 'Free agents'), h('option', { value: 'mine' }, 'My team'),
    ...state.teams.map(t => h('option', { value: `t:${t.teamId}` }, t.name))) : null;
  const tbody = h('tbody');
  const more = h('button', { type: 'button', class: 'mt-3 text-sm underline hidden', onclick: () => { shown += PAGE; draw(); } }, 'Show more');
  const count = h('p', { class: 'mt-2 text-xs text-slate-500 dark:text-slate-400' });

  function draw() {
    posBtns.replaceChildren(...POS.map(p => h('button', {
      type: 'button', 'aria-pressed': String(p === pos),
      class: `px-2 py-1 rounded text-sm ${p === pos ? ACC : 'bg-slate-100 dark:bg-slate-800'}`,
      onclick: () => { pos = p; shown = PAGE; draw(); }
    }, p)));
    const ql = searchKey(q);
    const list = table.rows.map((r, i) => ({ r, t: tier[i] })).filter(({ r }) =>
      (pos === 'All' || r.pos === pos) && (!ql || searchKey(r.name).includes(ql)) &&
      (owner === 'all' || (owner === 'fa' && !r.owner) || (owner === 'mine' && r.owner === mine) || (owner.startsWith('t:') && r.owner === owner.slice(2))));
    let lastTier = null;
    tbody.replaceChildren(...list.slice(0, shown).flatMap(({ r, t }) => {
      const out = [];
      if (pos === 'All' && !ql && owner === 'all' && t !== lastTier && t != null) {
        out.push(h('tr', {}, h('td', { colspan: 9, class: 'pt-3 pb-1 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400' }, `Tier ${t}`)));
        lastTier = t;
      }
      const tr = r.trend == null ? '—' : r.trend > 0 ? `+${fmt(r.trend)}` : fmt(r.trend);
      out.push(h('tr', { class: 'border-t border-slate-100 dark:border-slate-800' },
        h('td', { class: 'py-1 pr-2 text-right tabular-nums text-slate-500' }, r.rank),
        h('td', { class: 'py-1 pr-2' }, h('div', { class: 'font-medium' }, r.name), h('div', { class: 'text-xs text-slate-500 dark:text-slate-400 sm:hidden' }, `${r.pos}${r.posRank} · ${r.nflTeam || 'FA'}${state ? ` · ${r.owner ? teamName(state, r.owner) : 'free agent'}` : ''}`)),
        h('td', { class: 'py-1 pr-2 hidden sm:table-cell' }, `${r.pos}${r.posRank}`),
        h('td', { class: 'py-1 pr-2 hidden sm:table-cell' }, r.nflTeam || 'FA'),
        h('td', { class: 'py-1 pr-2 text-right tabular-nums font-semibold' }, fmt(r.value)),
        h('td', { class: `py-1 pr-2 text-right tabular-nums hidden sm:table-cell ${r.trend > 0 ? 'text-emerald-600' : r.trend < 0 ? 'text-red-600' : ''}` }, tr),
        h('td', { class: 'py-1 pr-2 text-right tabular-nums' }, r.ppg == null ? '—' : fmt(r.ppg, 1)),
        state ? h('td', { class: 'py-1 hidden md:table-cell text-slate-600 dark:text-slate-300' }, r.owner ? teamName(state, r.owner) : 'FA') : null));
      return out;
    }));
    count.textContent = `${Math.min(shown, list.length)} of ${list.length} players`;
    more.classList.toggle('hidden', list.length <= shown);
  }
  search.value = q;
  search.addEventListener('input', () => { q = search.value.trim(); shown = PAGE; draw(); });
  ownSel?.addEventListener('change', () => { owner = ownSel.value; shown = PAGE; draw(); });

  const th = (t, c = '', title) => h('th', { class: `py-1 pr-2 font-semibold ${c}`, title }, t);
  el.append(
    h('div', { class: 'mt-4 flex flex-wrap items-center gap-2' }, search, ownSel, posBtns),
    h('div', { class: 'mt-3 overflow-x-auto', style: 'overflow-x:auto;max-width:100%' }, h('table', { class: 'w-full text-sm' },
      h('thead', {}, h('tr', { class: 'text-left text-xs text-slate-500 dark:text-slate-400' },
        th('#', 'text-right'), th('Player'), th('Pos', 'hidden sm:table-cell'), th('Team', 'hidden sm:table-cell'), th('Value', 'text-right'),
        th('30-day', 'text-right hidden sm:table-cell', 'Change in FantasyCalc value over 30 days'),
        th('ROS PPG', 'text-right', 'Projected points per remaining NFL game, in your scoring, counting the chance he plays'),
        state ? th('Owner', 'hidden md:table-cell') : null)),
      tbody)),
    count, more, notes(m));
  draw();
}

export function notes({ table, ros, values, state }) {
  const lines = [];
  if (ros && table.proj.inSeason) lines.push(`Projections through ${table.proj.overWeek ? `week ${table.proj.overWeek}'s finished games` : `week ${ros.asofWeek}`} (${new Date(ros.updated).toLocaleDateString()}); the fantasy season's remaining weeks: ${table.proj.weeks.join(', ') || 'none'}.`);
  else lines.push(`No rest-of-season projections ${ros ? 'for this season yet' : 'here'}: values are the market alone.`);
  if (ros?.consensus?.used && table.proj.inSeason) lines.push(`Rest-of-season projections: our model blended with FantasyPros' expert consensus rank (${ros.consensus.date}, via DynastyProcess) and injury status.`);
  if (ros?.provisional?.length) lines.push(`${ros.provisional.join(', ')} projections are provisional (they missed the holdout test on points).`);
  if (table.proj.extras.length) lines.push(`Points for ${table.proj.extras.map(k => EXTRA_NAME[k] || k).join(', ')}${table.proj.sleeperWeek ? ` after week ${table.proj.nextWeek}` : ''}: his projected yards (attempts for completions, lost fumbles for fumbles) times what players at his position have averaged on them this season.`);
  // Sleeper's line for the coming week has every kind of scoring; the rest-of-season model's hasn't
  if (table.proj.unprojected.length) lines.push(`${table.proj.sleeperWeek ? `Counted in week ${table.proj.nextWeek} only, not in the weeks after it` : 'Not in the projections'}: your scoring's ${table.proj.unprojected.join(', ')} points.`);
  const on = kdstStarted(state), kd = on.length === 2 ? 'Kickers and defenses' : on[0] === 'K' ? 'Kickers' : on.length ? 'Defenses' : '';   // the ones the league starts (Dec 23, audit)
  if (kd && table.proj.kdst) lines.push(`${kd}: the Schedule Edge projection (each team's scoring, the opponent, the betting line, domes) in ${kdstScoringText(table.proj, on)}, from the dynasty calculator. No market value.`);
  else if (kd && state) lines.push(kd + ' are valued from the points they have scored in your league\'s lineups (no market value).');
  if (values) lines.push(`Market values: FantasyCalc ${table.format}, 12 teams (${new Date(values.updated).toLocaleDateString()}).`);
  return h('ul', { class: 'mt-4 text-xs text-slate-500 dark:text-slate-400 list-disc pl-5 space-y-0.5' }, lines.map(l => h('li', {}, l)));
}
