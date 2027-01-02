// Waiver Wire: the synced league's free agents as Role Forecaster stashes, weekly streamers (QB / TE / K / DST) and
// who helps your team most, first to last: with what other leagues paid (FAAB), or as a claim order (rolling / reverse-standings leagues).
import { h, teamSelect, warnings, injuryMark } from './dom.js?v=f1d33c6b';
import { getModel, getUsage, fmt, myTeam, setMyTeam } from '../model.js?v=6b0cd072';
import { waiverBoards } from '../engines/waivers.js?v=3e15c2e6';
import { BID_COUNT } from '../engines/bidPrices.js?v=5afd26b0';
import { timeText } from '../engines/freshness.js?v=bf483296';
import { kdstScoringText } from '../engines/kdst.js?v=8740fb5e';
import { ROLE_MOVE, usageFor } from '../engines/mispricing.js?v=5434690d';

const tbl = (head, rows) => h('div', { class: 'overflow-x-auto', style: 'overflow-x:auto;max-width:100%' }, h('table', { class: 'w-full text-sm' },
  h('thead', {}, h('tr', { class: 'text-left text-xs text-slate-500 dark:text-slate-400' }, head.map(([t, c]) => h('th', { class: `py-1 pr-2 font-semibold ${c || ''}` }, t)))),
  h('tbody', {}, rows)));
const td = (t, c = '') => h('td', { class: `py-1 pr-2 ${c}` }, t);
const who = (r, mark) => h('span', {}, h('span', { class: 'font-medium' }, r.name), ` `, ...(mark ? [mark, ' '] : []), h('span', { class: 'text-xs text-slate-500 dark:text-slate-400' }, `${r.pos} · ${r.nflTeam || 'FA'}`));

export async function render(el) {
  el.append(h('h2', { class: 'text-xl font-semibold mb-1' }, 'Waivers'));
  const status = h('p', { class: 'text-sm text-slate-500 dark:text-slate-400', role: 'status' }, 'Loading…');
  el.append(status);
  let m, usage;
  try { [m, usage] = await Promise.all([getModel(), getUsage()]); } catch (e) { status.textContent = `Couldn't load the player data (${e.message}). Try again in a moment.`; status.className = 'text-sm text-red-600'; return; }
  status.remove();
  const { state, table } = m;
  if (!state) { el.append(h('p', { class: 'text-sm' }, 'Sync a league on the League tab to see its free agents.')); return; }
  const proj = table.proj;
  if (state.currentWeek > 18 || (proj.inSeason && !proj.weeks.length)) { el.append(h('p', { class: 'text-sm', 'data-season-over': '1' }, "Your league's season is over, so there's nobody left to bid on or stream.")); return; }
  let team = myTeam(state);
  const body = h('div'), name = r => who(r, injuryMark(m.statusOf(r.id)));   // a free agent on IR is still in every list here, so it says so beside his name (Dec 23)
  const rowName = new Map(table.rows.map(r => [r.id, r.name])), nameOf = id => rowName.get(id) || state.players[id]?.name || id;
  const sel = teamSelect(state.teams, team);
  sel.addEventListener('change', () => { team = sel.value; setMyTeam(state, team); draw(); });

  // (Dec 23, audit) under a stash's name: how thin his season is (under 4 games), and the week he was last seen when that's more than a bye ago.
  // (Dec 24) Counted in finished weeks: from Friday the stats file has the week being played too, which made one missed game, or a bye, look like two.
  const done = usage ? Math.min(usage.throughWeek, proj.nextWeek == null ? 18 : proj.nextWeek - 1) : 0;
  const seen = x => [x.games < 4 ? `${x.games} game${x.games === 1 ? '' : 's'}` : null, usage && x.last != null && done - x.last >= 2 ? `last played week ${x.last}` : null].filter(Boolean).join(' · ');
  function draw() {
    const b = waiverBoards({ state, table, usage, teamId: team, progress: m.progress });
    const kids = [h('p', { class: 'text-xs text-slate-500 dark:text-slate-400', 'data-fa-count': b.fa.length }, `${b.fa.length} free agents with a value or projection (not on any roster or IR).`)];

    // bids
    const noProj = !proj.inSeason;   // Week 1, before the season, or the file didn't load
    if (noProj) kids.push(h('p', { class: 'mt-3 text-sm text-slate-500 dark:text-slate-400' }, state.currentWeek < 1 ? "The season hasn't started, so there are no bids or streamers yet." : 'No bids or streamers until there are projections.'));
    else kids.push(h('h3', { class: 'mt-4 font-semibold' }, b.faab ? 'Who to bid on' : 'Claim order for your team'));
    if (noProj) { /* said above */ }
    else if (!b.bids.length) kids.push(h('p', { class: 'text-sm text-slate-500 dark:text-slate-400' }, b.locked ? `No bids: your roster is full, everyone on it has started week ${b.nextWeek}, and it's the last one, so nobody can be dropped.` : b.weeks.length ? 'No free agent would make your best lineup for the weeks left.' : `No bids: week ${b.nextWeek} is the last one, and your lineup for it hasn't been read.`));
    else {
      const now = !b.live ? '' : b.weeks.includes(b.nextWeek) ? ` Week ${b.nextWeek}'s games are on: a player whose game has started counts from next week.` : ` Week ${b.nextWeek} isn't counted: your lineup for it hasn't been read.`;
      const drops = b.bids.some(x => x.drop) ? `, after dropping the player named (your roster is full; he's the one your best lineup misses least${state.mode === 'keeper' ? ', so check him against your keepers first' : ''}, and claims further down may need a different one${b.bids.some(x => x.later) ? `; "after week ${b.nextWeek}" = a claim that runs once this week's games are over, so only the weeks after it count` : ''})` : '';
      kids.push(tbl([['#', 'text-right'], ['Player'], ['Lineup gain', 'text-right']],
        b.bids.map(x => h('tr', { class: 'border-t border-slate-100 dark:border-slate-800' }, td(x.priority, 'text-right tabular-nums text-slate-500'), td(name(x.r)),
          td([`+${fmt(x.gain, 1)} pts (${fmt(x.perWeek, 1)}/wk)`, x.drop ? h('div', { class: 'text-xs text-slate-500 dark:text-slate-400', 'data-drop': x.drop, 'data-later': x.later ? '1' : null }, `drop ${nameOf(x.drop)}${x.later ? ` after week ${b.nextWeek}` : ''}`) : null], 'text-right tabular-nums')))));
      kids.push(h('p', { class: 'mt-1 text-xs text-slate-500 dark:text-slate-400' }, b.faab
        ? `Lineup gain = what he adds to your best lineup over week${b.weeks.length > 1 ? 's' : ''} ${b.weeks.join(', ')}${drops}.${now}`
        : `Rolling or reverse-standings waivers: put in claims in this order. Lineup gain = what he adds to your best lineup for the weeks left${drops}.${now}`));
      if (b.paid) {      // counts of real winning bids, not a price for one man (J126: engines/waivers.js, leaguesPaid)
        const usd = x => `$${fmt(b.budget * x / 100)}`;
        kids.push(h('h4', { class: 'mt-4 text-sm font-semibold' }, `What it took in other leagues, Week ${b.paid.week}`), h('div', { 'data-paid': b.paid.week }, tbl([['Position'], ['Half cost up to', 'text-right'], ['1 in 4 cost over', 'text-right'], ['1 in 10 cost over', 'text-right']],
          b.paid.rows.map(x => h('tr', { class: 'border-t border-slate-100 dark:border-slate-800' }, td(x.pos, 'font-medium'), ...[x.mid, x.four, x.ten].map(v => td(usd(v), 'text-right tabular-nums')))))));
        kids.push(h('p', { class: 'mt-1 text-xs text-slate-500 dark:text-slate-400', 'data-money': b.remaining }, `You have $${fmt(b.remaining)} of $${fmt(b.budget)} left. The table is winning bids from ${fmt(BID_COUNT.leagues)} other leagues, ${BID_COUNT.seasons}, turned into your budget. There's no bid beside each player: we tested one, and what managers pay hardly follows what a player adds. ${
          b.lastWeek && !b.remaining ? 'You have no money left, so only $0 claims are open to you, if your league allows them.' : b.lastWeek ? `Week ${b.lastWeek} is your league's last, so money you don't spend now is worth nothing: put as much as it takes on the first name.` : 'Late in the season money left over is worth nothing, so bid up.'}`));
      }
    }

    // streamers
    const kd = b.streamers.K || b.streamers.DST;
    if (!noProj) kids.push(h('h3', { class: 'mt-6 font-semibold' }, b.nextWeek ? `Week ${b.nextWeek} streamers` : 'Streamers'));
    if (!noProj && b.live) kids.push(h('p', { class: 'text-xs text-slate-500 dark:text-slate-400' }, 'Only players whose game hasn\'t started.'));
    if (!noProj) kids.push(h('div', { class: 'grid gap-4 sm:grid-cols-2' }, Object.keys(b.streamers).map(pos => h('section', { 'aria-label': `${pos} streamers` },
      h('h4', { class: 'text-sm font-semibold' }, pos),
      b.streamers[pos].length ? h('ul', { class: 'text-sm' }, b.streamers[pos].map(x => h('li', { class: 'flex justify-between border-t border-slate-100 dark:border-slate-800 py-0.5' }, name(x.r), h('span', { class: 'tabular-nums' }, fmt(x.next, 1)))))
        : h('p', { class: 'text-xs text-slate-500 dark:text-slate-400' }, pos === 'K' || pos === 'DST' ? (table.proj.kdst ? 'None free.' : 'None with starts in this league to project from.') : 'None projected.')))));

    // stashes
    if (table.proj.kdst && kd && !noProj) kids.push(h('p', { class: 'mt-1 text-xs text-slate-500 dark:text-slate-400' }, `${Object.keys(b.streamers).filter(p => p === 'K' || p === 'DST').join(' and ')}: the Schedule Edge projection (team scoring, opponent, betting line, domes) in ${kdstScoringText(table.proj, Object.keys(b.streamers).filter(p => p === 'K' || p === 'DST'))}, from the dynasty calculator.${
      // Weeks 5-14 of 2025 and 2026, public leagues, the page's best against the one the manager started: D/ST +0.86 [-0.06, 1.77] a week, K -0.42 [-1.77, 0.93] (scripts/backtests/season_replay/)
      b.streamers.DST ? " Over two seasons in other leagues, the best defense by this number outscored the one managers started by about a point a week: likely real, not certain." : ''}${b.streamers.K ? " For kickers there was no gain, so don't spend anything on one." : ''}`));
    kids.push(h('h3', { class: 'mt-6 font-semibold' }, 'Role Forecaster stashes'));
    kids.push(b.stashes.length ? tbl([['Player'], ['Role Forecast', 'text-right'], ['Last 4 vs season', 'text-right'], ['ROS PPG', 'text-right hidden sm:table-cell']],
      b.stashes.map(x => h('tr', { class: 'border-t border-slate-100 dark:border-slate-800' }, td([name(x.r), seen(x) ? h('div', { class: 'text-xs text-slate-500 dark:text-slate-400', 'data-seen': '1' }, seen(x)) : null]),
        td(`${fmt(x.rf.pred, 1)} (${fmt(x.rf.score)}/100)`, 'text-right tabular-nums'),
        td(`${x.rf.move >= 0 ? '+' : ''}${fmt(x.rf.move)}${x.rf.move >= ROLE_MOVE ? ' ↑' : ''}`, `text-right tabular-nums ${x.rf.move >= ROLE_MOVE ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : ''}`),
        td(x.r.ppg == null ? '—' : fmt(x.r.ppg, 1), 'text-right tabular-nums hidden sm:table-cell'))))
      : h('p', { class: 'text-sm text-slate-500 dark:text-slate-400' }, usageFor(usage, state.season) ? 'No free-agent RB, WR or TE has played this season.' : "This season's usage data isn't available yet."));
    if (b.away.length) kids.push(h('p', { class: 'mt-1 text-sm', 'data-away': '1' }, 'Expected to miss more than half of the weeks left, so not listed: ', ...b.away.flatMap((x, i) => [i ? ', ' : '', name(x.r), ` (${fmt(x.rf.pred, 1)})`]), '.'));
    kids.push(h('p', { class: 'mt-1 text-xs text-slate-500 dark:text-slate-400' }, `Role Forecast = next 4 games' PPR points per game from his role (the dynasty calculator's tested model). Best forecast first. It's for games he plays, so check that he's playing: a player with few games, or who hasn't been seen for a while, says so. ↑ = his role over his last 4 games is ${ROLE_MOVE}+ points above his season's, which the forecast already counts.`));
    if ([...b.bids, ...Object.values(b.streamers).flat(), ...b.stashes, ...b.away].some(x => injuryMark(m.statusOf(x.r.id)))) kids.push(h('p', { class: 'mt-1 text-xs text-slate-500 dark:text-slate-400', 'data-marks': '1' }, `Beside a name: IR, PUP, O (out) or D (doubtful) = his injury status as of ${timeText(m.depth.updatedAt)}; DNP = missed his last game. The Role Forecast doesn't count injuries. A player on IR counts this week only if Sleeper projects him to play, so check that he's active.`));
    body.replaceChildren(...kids);
  }

  el.append(...[warnings(m.notes(['league', 'ros', 'sleeper', 'week', 'kdst', 'depth', 'usage', 'clock', 'lineups'], { usage }))].filter(Boolean), h('p', { class: 'text-sm text-slate-600 dark:text-slate-300' }, 'Free agents in your league: who to bid on, who to stream, and who to stash for his role.'),
    h('label', { class: 'mt-3 flex items-center gap-2 text-sm' }, 'Your team', sel), body);
  draw();
}
