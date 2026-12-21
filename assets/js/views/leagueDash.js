// League page, Phase 2: standings with all-play, playoff odds and remaining strength of schedule, and a Weekly / ROS
// toggle. Weekly = the best lineup for next week (start / sit). ROS = power rankings from each roster's projected
// best lineup, with the playoff weeks matrix.
import { h, ACC, teamSelect } from './dom.js?v=87b39916';
import { getModel, fmt, myTeam, setMyTeam } from '../model.js?v=160900f6';
import { standings, allPlay, playoffOdds, remainingSos, powerRankings } from '../engines/leagueMath.js?v=1b5a50b9';
import { optimalLineup } from '../engines/lineup.js?v=ccfdee7c';
import { fantasyWeeks, weekSource } from '../engines/vorp.js?v=48de5940';
import { notes } from './chart.js?v=666e1706';

const VIEW = 'rtc_league_view';
const pctTxt = x => (x == null ? '—' : x >= 0.995 && x < 1 ? '>99%' : x > 0 && x < 0.005 ? '<1%' : `${Math.round(x * 100)}%`);
const cell = (t, c = '') => h('td', { class: `py-1 pr-2 ${c}` }, t);
const head = (t, c = '', title) => h('th', { class: `py-1 pr-2 font-semibold ${c}`, title }, t);
const tableBox = (headRow, rows) => h('div', { class: 'overflow-x-auto', style: 'overflow-x:auto;max-width:100%' }, h('table', { class: 'w-full text-sm' },
  h('thead', {}, h('tr', { class: 'text-left text-xs text-slate-500 dark:text-slate-400' }, headRow)), h('tbody', {}, rows)));

export async function renderDash(el) {
  const box = h('div', { class: 'mt-8', id: 'league-dash' });
  el.append(box);
  let m;
  try { m = await getModel(); } catch (e) { box.append(h('p', { class: 'text-sm text-red-600' }, `Couldn't load the player data (${e.message}).`)); return; }
  const { state, table } = m;
  if (!state) return;
  const proj = table.proj, fw = fantasyWeeks(state.settings);
  let view = 'weekly';
  try { view = localStorage.getItem(VIEW) === 'ros' ? 'ros' : 'weekly'; } catch { /* default */ }
  let team = myTeam(state);

  // ---------- standings ----------
  const st = standings(state), ap = allPlay(state), od = playoffOdds(state), sos = remainingSos(state);
  const sosVals = Object.values(sos).map(s => s.oppAvg).filter(x => x != null).sort((a, b) => b - a);
  const divName = id => state.settings.divisions.find(d => d.id === id)?.name || '';
  const hasDiv = state.settings.divisions.length > 0;
  const stTable = tableBox([head('#', 'text-right'), head('Team'), hasDiv ? head('Div', 'hidden md:table-cell') : null, head('W-L', 'text-right'),
    head('PF', 'text-right hidden sm:table-cell'), head('PA', 'text-right hidden md:table-cell'),
    head('All-play', 'text-right hidden sm:table-cell', 'Record if every team played every other team every week'),
    head('Luck', 'text-right hidden md:table-cell', 'Actual wins minus the wins the all-play record would give'),
    head(od.final ? 'Playoffs' : 'Playoff %', 'text-right', od.final ? 'Regular season over' : `${od.sims.toLocaleString()} simulated seasons of the ${od.weeksLeft} week(s) left`),
    head('Bye %', 'text-right hidden sm:table-cell'),
    head('SOS left', 'text-right hidden md:table-cell', "Average weekly points of the remaining regular-season opponents (1 = hardest)")],
  st.map(({ rank, team: t }) => {
    const a = ap[t.teamId], o = od.odds[t.teamId], s = sos[t.teamId];
    const rec = `${t.record.wins}-${t.record.losses}${t.record.ties ? `-${t.record.ties}` : ''}`;
    return h('tr', { class: `border-t border-slate-100 dark:border-slate-800 ${t.teamId === team ? 'bg-sky-50 dark:bg-sky-950' : ''}` },
      cell(rank, 'text-right tabular-nums text-slate-500'), cell(t.name, 'font-medium'), hasDiv ? cell(divName(t.division), 'hidden md:table-cell') : null,
      cell(rec, 'text-right tabular-nums'), cell(fmt(t.pf, 1), 'text-right tabular-nums hidden sm:table-cell'), cell(fmt(t.pa, 1), 'text-right tabular-nums hidden md:table-cell'),
      cell(`${a.w}-${a.l}${a.t ? `-${a.t}` : ''}`, 'text-right tabular-nums hidden sm:table-cell'),
      cell(`${a.luck >= 0 ? '+' : ''}${fmt(a.luck, 1)}`, `text-right tabular-nums hidden md:table-cell ${a.luck > 0.5 ? 'text-amber-600' : a.luck < -0.5 ? 'text-sky-600' : ''}`),
      cell(od.final ? (o.playoff ? `#${Math.round(o.avgSeed)} seed` : 'out') : pctTxt(o.playoff), 'text-right tabular-nums'),
      cell(pctTxt(o.bye), 'text-right tabular-nums hidden sm:table-cell'),
      cell(s.oppAvg == null ? '—' : `${sosVals.indexOf(s.oppAvg) + 1}`, 'text-right tabular-nums hidden md:table-cell'));
  }));

  const teamSel = teamSelect(state.teams, team);
  teamSel.addEventListener('change', () => { team = teamSel.value; setMyTeam(state, team); box.replaceChildren(); box.remove(); renderDash(el); });

  const toggle = h('div', { class: 'inline-flex rounded border border-slate-300 dark:border-slate-700 overflow-hidden text-sm', role: 'group', 'aria-label': 'Weekly or rest of season' });
  const body = h('div', { class: 'mt-3' });
  function drawToggle() {
    toggle.replaceChildren(...[['weekly', 'Weekly'], ['ros', 'Rest of season']].map(([k, l]) => h('button', {
      type: 'button', 'aria-pressed': String(view === k), 'data-view': k,
      class: `px-3 py-1 ${view === k ? ACC : 'bg-white dark:bg-slate-900'}`,
      onclick: () => { view = k; try { localStorage.setItem(VIEW, k); } catch { /* not remembered */ } drawToggle(); drawBody(); }
    }, l)));
  }
  function drawBody() { body.replaceChildren(view === 'weekly' ? weekly() : rosView()); }

  // ---------- Weekly: best lineup next week ----------
  function weekly() {
    const w = proj.nextWeek;
    const t = state.teams.find(x => x.teamId === team);
    if (!w || w > fw.end) return h('p', { class: 'text-sm text-slate-500 dark:text-slate-400' }, 'No fantasy weeks left this season.');
    const pts = id => { const p = proj.players[id]; return p ? { pos: p.pos, value: p.weekly[w] || 0 } : null; };
    const L = optimalLineup([...t.roster], pts, state.settings.starterSlots);
    const nm = id => table.byId.get(id)?.name || state.players[id]?.name || id;
    const posOf = id => state.players[id]?.pos || table.byId.get(id)?.pos || '';
    const why = id => { const p = proj.players[id]; if (!p) return 'no projection'; if (!p.weekly[w]) return p.next === 'out' ? p.injury || 'out' : p.next === 'sleeper-out' ? 'not expected to play' : 'bye'; if (p.next === 'blend' || p.next === 'sleeper' || p.next === 'week-model') return p.lastWeekTag ? 'missed his last game' : `week ${w} matchup`; return p.source === 'starts' ? `${p.starts} start${p.starts === 1 ? '' : 's'} so far` : p.source === 'schedule-edge' ? 'Schedule Edge' : `${Math.round(p.avail * 100)}% to play`; };
    const bench = L.bench.map(id => ({ id, v: pts(id)?.value ?? null })).sort((a, b) => (b.v ?? -1) - (a.v ?? -1));
    return h('div', {},
      h('h3', { class: 'font-semibold' }, `Best lineup for week ${w}`),
      tableBox([head('Slot'), head('Player'), head('Proj', 'text-right'), head('', 'hidden sm:table-cell')],
        L.lineup.map(x => h('tr', { class: 'border-t border-slate-100 dark:border-slate-800' }, cell(x.slot, 'text-xs text-slate-500'),
          cell(x.id ? `${nm(x.id)} (${posOf(x.id)})` : 'empty: no projected player', x.id ? 'font-medium' : 'text-red-600'),
          cell(fmt(x.pts, 1), 'text-right tabular-nums'), cell(x.id ? why(x.id) : '', 'text-xs text-slate-500 hidden sm:table-cell')))),
      h('p', { class: 'mt-1 text-sm' }, `Projected: ${fmt(L.total, 1)} points.`),
      h('h4', { class: 'mt-3 font-semibold text-sm' }, 'Bench'),
      h('ul', { class: 'text-sm' }, bench.map(b => h('li', { class: 'flex justify-between border-t border-slate-100 dark:border-slate-800 py-0.5' },
        h('span', {}, `${nm(b.id)} (${posOf(b.id)})`), h('span', { class: 'tabular-nums text-slate-500' }, b.v == null ? 'no projection' : `${fmt(b.v, 1)}${proj.players[b.id] && !proj.players[b.id].weekly[w] ? ` · ${why(b.id)}` : ''}`)))),
      h('p', { class: 'mt-2 text-xs text-slate-500 dark:text-slate-400' }, `${weekSource(proj)} IR players are left out.`));
  }

  // ---------- ROS: power rankings + playoff weeks ----------
  function rosView() {
    const pr = powerRankings(state, proj);
    return h('div', {},
      h('h3', { class: 'font-semibold' }, 'Power rankings'),
      h('p', { class: 'text-xs text-slate-500 dark:text-slate-400' }, `Each roster's best lineup, projected for every remaining fantasy week (${proj.weeks.join(', ') || 'none'}). Playoff weeks show actual points once played.`),
      tableBox([head('#', 'text-right'), head('Team'), head('W-L', 'text-right hidden sm:table-cell'), head('Proj / wk', 'text-right'),
        ...pr.playoffWeeks.map(w => head(`Wk ${w}`, 'text-right'))],
      pr.rows.map(r => h('tr', { class: `border-t border-slate-100 dark:border-slate-800 ${r.team.teamId === team ? 'bg-sky-50 dark:bg-sky-950' : ''}` },
        cell(r.rank, 'text-right tabular-nums text-slate-500'), cell(r.team.name, 'font-medium'),
        cell(`${r.team.record.wins}-${r.team.record.losses}`, 'text-right tabular-nums hidden sm:table-cell'),
        cell(fmt(r.perWeek, 1), 'text-right tabular-nums font-semibold'),
        ...r.matrix.map(c => cell(c.pts == null ? '—' : fmt(c.pts, 1), `text-right tabular-nums ${c.actual ? '' : 'text-slate-500'}`))))));
  }

  drawToggle(); drawBody();
  box.append(
    h('h2', { class: 'text-lg font-semibold' }, 'Standings'),
    h('p', { class: 'text-xs text-slate-500 dark:text-slate-400 mb-2' }, od.status === 'final'
      ? 'Regular season over: the playoff field is set.'
      : od.status === 'preseason' ? "The season hasn't started: playoff odds appear after Week 1."
      : od.status === 'no_schedule' ? "The rest of the schedule isn't available, so playoff odds can't be simulated. Sync again to refresh it."
      : `Playoff odds from ${od.sims.toLocaleString()} simulated seasons of the ${od.weeksLeft} week(s) left (each team's average score this season, pulled a little toward the league's, and the league's week-to-week spread); seeds by wins, then points for. Division winners aren't given automatic spots.`),
    stTable,
    h('div', { class: 'mt-6 flex flex-wrap items-center gap-3' }, toggle, h('label', { class: 'flex items-center gap-2 text-sm' }, 'Your team', teamSel)),
    body, notes(m));
}
