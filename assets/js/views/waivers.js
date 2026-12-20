// Waiver Wire: the synced league's free agents as Role Forecaster stashes, weekly streamers (QB / TE / K / DST) and
// bids for your team (FAAB % of your remaining budget, or a claim order in rolling / reverse-standings leagues).
import { h } from './dom.js?v=3d269eee';
import { getModel, getUsage, fmt, myTeam, setMyTeam } from '../model.js?v=75f9eb0c';
import { waiverBoards, FAAB_PCT_PER_POINT } from '../engines/waivers.js?v=0460ee04';
import { ROLE_MOVE, usageFor } from '../engines/mispricing.js?v=8148a536';

const tbl = (head, rows) => h('div', { class: 'overflow-x-auto', style: 'overflow-x:auto;max-width:100%' }, h('table', { class: 'w-full text-sm' },
  h('thead', {}, h('tr', { class: 'text-left text-xs text-slate-500 dark:text-slate-400' }, head.map(([t, c]) => h('th', { class: `py-1 pr-2 font-semibold ${c || ''}` }, t)))),
  h('tbody', {}, rows)));
const td = (t, c = '') => h('td', { class: `py-1 pr-2 ${c}` }, t);
const who = r => h('span', {}, h('span', { class: 'font-medium' }, r.name), ` `, h('span', { class: 'text-xs text-slate-500 dark:text-slate-400' }, `${r.pos} · ${r.nflTeam || 'FA'}`));

export async function render(el) {
  el.append(h('h2', { class: 'text-xl font-semibold mb-1' }, 'Waivers'));
  const status = h('p', { class: 'text-sm text-slate-500 dark:text-slate-400', role: 'status' }, 'Loading…');
  el.append(status);
  let m, usage;
  try { [m, usage] = await Promise.all([getModel(), getUsage()]); } catch (e) { status.textContent = `Couldn't load the player data (${e.message}). Try again in a moment.`; status.className = 'text-sm text-red-600'; return; }
  status.remove();
  const { state, table } = m;
  if (!state) { el.append(h('p', { class: 'text-sm' }, 'Sync a league on the League tab to see its free agents.')); return; }
  let team = myTeam(state);
  const body = h('div');
  const sel = h('select', { class: 'border rounded px-2 py-1 text-sm bg-white dark:bg-slate-900', 'aria-label': 'Your team' }, state.teams.map(t => h('option', { value: t.teamId, selected: t.teamId === team }, t.name)));
  sel.addEventListener('change', () => { team = sel.value; setMyTeam(state, team); draw(); });

  function draw() {
    const b = waiverBoards({ state, table, usage, teamId: team });
    const kids = [h('p', { class: 'text-xs text-slate-500 dark:text-slate-400', 'data-fa-count': b.fa.length }, `${b.fa.length} free agents with a value or projection (not on any roster or IR).`)];

    // bids
    kids.push(h('h3', { class: 'mt-4 font-semibold' }, b.faab ? 'Bids for your team' : 'Claim order for your team'));
    if (!b.bids.length) kids.push(h('p', { class: 'text-sm text-slate-500 dark:text-slate-400' }, 'No free agent would make your best lineup for the weeks left.'));
    else {
      kids.push(tbl([['#', 'text-right'], ['Player'], ['Lineup gain', 'text-right'], [b.faab ? 'Bid' : 'Claim', 'text-right']],
        b.bids.map(x => h('tr', { class: 'border-t border-slate-100 dark:border-slate-800' }, td(x.priority, 'text-right tabular-nums text-slate-500'), td(who(x.r)),
          td(`+${fmt(x.gain, 1)} pts (${fmt(x.perWeek, 1)}/wk)`, 'text-right tabular-nums'),
          td(b.faab ? `${x.pct}% · $${fmt(x.dollars)}` : `#${x.priority}`, 'text-right tabular-nums font-semibold')))));
      kids.push(h('p', { class: 'mt-1 text-xs text-slate-500 dark:text-slate-400' }, b.faab
        ? `Lineup gain = what he adds to your best lineup over weeks ${table.proj.weeks.join(', ')}. Bid = ${FAAB_PCT_PER_POINT}% of your remaining $${fmt(b.remaining)} (of $${fmt(b.budget)}) per point a week, capped at 100%: a starting rule, not fitted. Late in the season unspent FAAB is worth nothing, so bid up.`
        : 'Rolling or reverse-standings waivers: put in claims in this order. Lineup gain = what he adds to your best lineup for the weeks left.'));
    }

    // streamers
    kids.push(h('h3', { class: 'mt-6 font-semibold' }, b.nextWeek ? `Week ${b.nextWeek} streamers` : 'Streamers'));
    kids.push(h('div', { class: 'grid gap-4 sm:grid-cols-2' }, ['QB', 'TE', 'K', 'DST'].map(pos => h('section', { 'aria-label': `${pos} streamers` },
      h('h4', { class: 'text-sm font-semibold' }, pos),
      b.streamers[pos].length ? h('ul', { class: 'text-sm' }, b.streamers[pos].map(x => h('li', { class: 'flex justify-between border-t border-slate-100 dark:border-slate-800 py-0.5' }, who(x.r), h('span', { class: 'tabular-nums' }, fmt(x.next, 1)))))
        : h('p', { class: 'text-xs text-slate-500 dark:text-slate-400' }, pos === 'K' || pos === 'DST' ? (table.proj.kdst ? 'None free.' : 'None with starts in this league to project from.') : 'None projected.')))));

    // stashes
    if (table.proj.kdst) kids.push(h('p', { class: 'mt-1 text-xs text-slate-500 dark:text-slate-400' }, 'K and DST: the Schedule Edge projection (team scoring, opponent, betting line, domes; standard scoring), from the dynasty calculator.'));
    kids.push(h('h3', { class: 'mt-6 font-semibold' }, 'Role Forecaster stashes'));
    kids.push(b.stashes.length ? tbl([['Player'], ['Role Forecast', 'text-right'], ['Last 4 vs season', 'text-right'], ['ROS PPG', 'text-right hidden sm:table-cell']],
      b.stashes.map(x => h('tr', { class: 'border-t border-slate-100 dark:border-slate-800' }, td(who(x.r)),
        td(`${fmt(x.rf.pred, 1)} (${fmt(x.rf.score)}/100)`, 'text-right tabular-nums'),
        td(`${x.rf.move >= 0 ? '+' : ''}${fmt(x.rf.move)}${x.rf.move >= ROLE_MOVE ? ' ↑' : ''}`, `text-right tabular-nums ${x.rf.move >= ROLE_MOVE ? 'text-emerald-600 font-semibold' : ''}`),
        td(x.r.ppg == null ? '—' : fmt(x.r.ppg, 1), 'text-right tabular-nums hidden sm:table-cell'))))
      : h('p', { class: 'text-sm text-slate-500 dark:text-slate-400' }, usageFor(usage, state.season) ? 'No free-agent RB, WR or TE with 4+ games.' : "This season's usage data isn't available yet."));
    kids.push(h('p', { class: 'mt-1 text-xs text-slate-500 dark:text-slate-400' }, `Role Forecast = next 4 games' PPR points per game from his role (the dynasty calculator's tested model). Rising roles (last 4 games ${ROLE_MOVE}+ points above his season, ↑) first.`));
    body.replaceChildren(...kids);
  }

  el.append(h('p', { class: 'text-sm text-slate-600 dark:text-slate-300' }, 'Free agents in your league: who to bid on, who to stream next week, and who to stash for a growing role.'),
    h('label', { class: 'mt-3 flex items-center gap-2 text-sm' }, 'Your team', sel), body);
  draw();
}
