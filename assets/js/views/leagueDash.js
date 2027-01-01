// League page, Phase 2: standings with all-play, playoff odds and remaining strength of schedule, and a Weekly / ROS
// toggle. Weekly = the best lineup for next week (start / sit). ROS = power rankings from each roster's projected
// best lineup, with the playoff weeks matrix.
import { h, ACC, teamSelect, warnings, injuryMark, injuryCode } from './dom.js?v=f1d33c6b';
import { getModel, fmt, myTeam, setMyTeam } from '../model.js?v=aacbb8dc';
import { standings, allPlay, playoffOdds, projectedStrength, remainingSos, powerRankings, splitLeague, weekGames, chanceWithout, titleOdds, pctTxt } from '../engines/leagueMath.js?v=501696a8';
import { teamWeek, lineupMoves, lateFlex, MOVE_MIN } from '../engines/lineup.js?v=2f55d2d9';
import { timeText } from '../engines/freshness.js?v=bf483296';
import { kdstScoringText } from '../engines/kdst.js?v=8740fb5e';
import { fantasyWeeks, weekSource, weatherText } from '../engines/vorp.js?v=ceb150ad';
import { notes } from './chart.js?v=50af3883';

const VIEW = 'rtc_league_view';
const WEEK_FILES = ['league', 'ros', 'sleeper', 'week', 'kdst', 'depth', 'clock'];   // what this week's points come from (model.js notes); both views have them
const cell = (t, c = '') => h('td', { class: `py-1 pr-2 ${c}` }, t);
const head = (t, c = '', title) => h('th', { class: `py-1 pr-2 font-semibold ${c}`, title }, t);
const tableBox = (headRow, rows) => h('div', { class: 'overflow-x-auto', style: 'overflow-x:auto;max-width:100%' }, h('table', { class: 'w-full text-sm' },
  h('thead', {}, h('tr', { class: 'text-left text-xs text-slate-500 dark:text-slate-400' }, headRow)), h('tbody', {}, rows)));

export async function renderDash(el) {
  const box = h('div', { class: 'mt-8', id: 'league-dash' });
  el.append(box);
  let m;
  try { m = await getModel({ sync: false }); } catch (e) { box.append(h('p', { class: 'text-sm text-red-600' }, `Couldn't load the player data (${e.message}).`)); return; }
  const { state, table, clock } = m;
  if (!state) return;
  const proj = table.proj, fw = fantasyWeeks(state.settings), over = state.currentWeek > 18 || (proj.inSeason && !proj.weeks.length);   // over: no fantasy weeks left
  let view = 'weekly';
  try { view = localStorage.getItem(VIEW) === 'ros' ? 'ros' : 'weekly'; } catch { /* default */ }
  let team = myTeam(state);

  // ---------- standings ----------
  const st = standings(state), ap = allPlay(state), od = playoffOdds(state, { clock, strength: projectedStrength(state, proj) }), sos = remainingSos(state);
  const title = od.final ? titleOdds(state, proj, m.progress) : null;   // once the playoffs are on; before that such odds were too sure of the best teams
  const sosVals = Object.values(sos).map(s => s.oppAvg).filter(x => x != null).sort((a, b) => b - a);
  const divName = id => state.settings.divisions.find(d => d.id === id)?.name || '';
  const hasDiv = splitLeague(state.settings), hasPo = od.status !== 'no_playoffs';   // (Dec 23, audit) ESPN lists one division for a league that has none
  const stTable = tableBox([head('#', 'text-right'), head('Team'), hasDiv ? head('Div', 'hidden md:table-cell') : null, head('W-L', 'text-right'),
    head('PF', 'text-right hidden sm:table-cell'), head('PA', 'text-right hidden md:table-cell'),
    head('All-play', 'text-right hidden sm:table-cell', 'Record if every team played every other team every week'),
    head('Luck', 'text-right hidden md:table-cell', 'Actual wins minus the wins the all-play record would give'),
    !hasPo ? null : head(od.final ? 'Playoffs' : 'Playoff %', 'text-right', od.weeksLeft ? `${od.sims.toLocaleString()} simulated seasons of the ${od.weeksLeft} week(s) left` : od.final || od.status === 'simulated' ? 'Regular season over' : undefined),
    !hasPo ? null : head('Bye %', 'text-right hidden sm:table-cell'),
    title ? head('Title %', 'text-right', "This round's game as it stands, then each team's projected lineup") : null,
    head('SOS left', 'text-right hidden md:table-cell', "Average weekly points of the remaining regular-season opponents (1 = hardest)")],
  st.map(({ rank, team: t }) => {
    const a = ap[t.teamId], o = od.odds[t.teamId], s = sos[t.teamId];
    const rec = `${t.record.wins}-${t.record.losses}${t.record.ties ? `-${t.record.ties}` : ''}`;
    return h('tr', { class: `border-t border-slate-100 dark:border-slate-800 ${t.teamId === team ? 'bg-sky-50 dark:bg-sky-950' : ''}` },
      cell(rank, 'text-right tabular-nums text-slate-500'), cell(t.name, 'font-medium'), hasDiv ? cell(divName(t.division), 'hidden md:table-cell') : null,
      cell(rec, 'text-right tabular-nums whitespace-nowrap'), cell(fmt(t.pf, 1), 'text-right tabular-nums hidden sm:table-cell'), cell(fmt(t.pa, 1), 'text-right tabular-nums hidden md:table-cell'),
      cell(`${a.w}-${a.l}${a.t ? `-${a.t}` : ''}`, 'text-right tabular-nums whitespace-nowrap hidden sm:table-cell'),
      cell(`${a.luck >= 0 ? '+' : ''}${fmt(a.luck, 1)}`, `text-right tabular-nums hidden md:table-cell ${a.luck > 0.5 ? 'text-amber-700 dark:text-amber-400' : a.luck < -0.5 ? 'text-sky-700 dark:text-sky-400' : ''}`),
      !hasPo ? null : cell(od.final && !od.waiting ? (!o.playoff ? 'out' : o.avgSeed ? `#${Math.round(o.avgSeed)} seed` : 'in') : pctTxt(o.playoff, o.settled), 'text-right tabular-nums'),
      !hasPo ? null : cell(pctTxt(o.bye, o.settledBye), 'text-right tabular-nums hidden sm:table-cell'),
      title ? cell(title[t.teamId] === 1 ? 'won' : title[t.teamId] === 0 ? 'out' : pctTxt(title[t.teamId]), 'text-right tabular-nums font-semibold') : null,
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

  // ---------- Weekly: the week's games, and the chance to win each ----------
  function gamesCard(w, live) {
    const G = weekGames(state, proj, w, live).sort((x, y) => [y, x].map(g => +(g.a.teamId === team || g.b.teamId === team)).reduce((a, b) => a - b)); if (!G.length) return null;
    const name = id => state.teams.find(t => t.teamId === id)?.name || id, pct = x => (x == null ? '' : x >= 0.995 ? (x === 1 ? 'won' : '>99%') : x < 0.005 ? (x === 0 ? 'lost' : '<1%') : `${Math.round(x * 100)}%`);
    const line = (x, y) => h('div', { class: `flex justify-between gap-2 ${x.teamId === team ? 'font-semibold' : ''}` }, h('span', { class: 'truncate' }, name(x.teamId)),
      h('span', { class: 'tabular-nums whitespace-nowrap' }, fmt(x.total, 1), h('span', { class: `inline-block w-14 text-right ${x.chance != null && x.chance > (y.chance ?? 0) ? '' : 'text-slate-500 dark:text-slate-400'}` }, pct(x.chance))));
    return h('section', { class: 'mt-4', 'data-week-games': String(G.length), 'aria-label': `Week ${w} games` }, h('h3', { class: 'font-semibold' }, `Week ${w} games`),
      h('p', { class: 'text-xs text-slate-500 dark:text-slate-400' }, `${live ? "Points so far plus each team's best lineup from who's left (a player in a game now: his points so far and half his projection)" : "Each team's best lineup by projection"}${G.some(g => g.a.chance != null) ? ", and its chance to win. Checked on 68,900 games in 1,395 other leagues over two seasons: teams given 60%, 70% or 80% won about that often." : '.'}${G.some(g => g.a.chance == null) ? " No chance where a lineup or some points haven't been read, or in a two-week playoff round." : ''}`),
      h('div', { class: 'mt-1 grid gap-2 sm:grid-cols-2 text-sm' }, G.map(g => h('div', { class: `rounded border p-2 ${g.a.teamId === team || g.b.teamId === team ? 'border-sky-300 dark:border-sky-800' : 'border-slate-200 dark:border-slate-800'}` }, line(g.a, g.b), line(g.b, g.a)))));
  }

  // ---------- Weekly: the lineup set in the app against the best one ----------
  function movesCard(w, live, L, pts, nm, slotPos, day) {
    const mv = state.lineups?.week === w ? lineupMoves(L, state.lineups.teams[team], pts) : null; if (!mv) return null;
    const app = state.platform === 'espn' ? 'ESPN' : 'Sleeper', v = id => pts(id)?.value || 0, who = l => l.map(id => `${nm(id)} (${v(id) > 0 ? fmt(v(id), 1) : 'not playing'})`).join(', '), pct = x => (x > 0.995 ? '>99%' : x < 0.005 ? '<1%' : `${Math.round(x * 100)}%`);
    const read = `The lineup set in ${app} as of ${timeText(state.syncedAt)}`, box = (tone, ...kids) => h('div', { class: `mt-1 mb-2 rounded border p-2 text-sm ${tone}`, 'data-moves': fmt(mv.gain, 1) }, ...kids);
    // who's in the FLEX, in the lineup as set (a spot named nowhere in the settings is left alone)
    const set = state.lineups.teams[team].map(x => ({ slot: x.slot, id: x.playerId, pts: 0, held: !!live?.started(x.playerId) })), flex = lateFlex(set, state.settings.starterSlots, slotPos, day).moved[0], wd = id => new Date(`${day(id)}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
    const tip = flex ? h('div', { class: 'mt-1', 'data-flex': flex[0] }, `${nm(flex[0])} plays ${wd(flex[0])} and ${nm(flex[2])} ${wd(flex[2])}. Swap their spots, ${nm(flex[2])} at ${flex[3]}: if someone is ruled out late, more of your bench can fill in.`) : null;
    if (!mv.start.length && !mv.sit.length) return box('border-emerald-300 dark:border-emerald-800', `${read} has the right players. ${flex ? 'One thing to change:' : 'Nothing to change.'}`, tip);
    const swap = h('div', {}, mv.start.length ? [h('b', {}, 'Start '), who(mv.start), '. '] : null, mv.sit.length ? [h('b', {}, 'Sit '), who(mv.sit), '.'] : null, mv.empty ? ` ${mv.empty === 1 ? 'One spot is' : `${mv.empty} spots are`} empty.` : null);
    if (mv.gain < MOVE_MIN) return box('border-slate-200 dark:border-slate-800', `${read} is about as good: ${fmt(Math.max(0, mv.gain), 1)} points behind. Changes this small were a coin flip in other leagues, so go with the players you like.`, h('div', { class: 'mt-1 text-slate-500 dark:text-slate-400' }, swap), tip);
    const g = weekGames(state, proj, w, live).find(x => [x.a.teamId, x.b.teamId].includes(team)), me = g && (g.a.teamId === team ? g.a : g.b), opp = g && (g.a.teamId === team ? g.b : g.a);
    const now = chanceWithout(me, opp, mv.gain);
    return box('border-amber-300 dark:border-amber-800', h('div', { class: 'font-semibold' }, `${fmt(mv.gain, 1)} more points than the lineup you have set${now == null ? '' : `: chance to win ${pct(now)} → ${pct(me.chance)}`}`), swap,
      h('div', { class: 'mt-1 text-xs text-slate-500 dark:text-slate-400' }, `${read}; changed it since? Sync again. In 1,395 other leagues over two seasons, changes of a point or more got about nine tenths of the points they promised.${now == null ? '' : ' The chance assumes the other team starts its best lineup.'}`));
  }

  // ---------- Weekly: best lineup next week ----------
  const plain = t => h('p', { class: 'text-sm text-slate-500 dark:text-slate-400' }, t);
  function weekly() {
    const w = proj.nextWeek;
    const t = state.teams.find(x => x.teamId === team);
    if (over || (proj.inSeason && (!w || w > fw.end))) return plain(state.currentWeek > 18 ? 'The season is over. No fantasy weeks left.' : 'No fantasy weeks left this season.');
    if (state.currentWeek < 1) return plain("The season hasn't started, so there are no lineups yet.");
    if (!proj.inSeason) return h('div', {}, warnings(m.notes(['ros', 'league'])), plain('No lineups until there are projections.'));   // Week 1, or the file didn't load
    // once a game has kicked off: starters who've started keep their spot and real points, nobody else who has can go in (engines/lineup.js)
    const live = m.progress(w), pts = id => { const p = proj.players[id]; return p ? { pos: p.pos, value: p.weekly[w] || 0 } : null; };
    const mine = live?.of(team), blind = !!live && !mine.spots;   // blind: games are on, and this team's lineup hasn't been read
    const L = teamWeek([...t.roster], pts, state.settings.starterSlots, mine), slotPos = id => pts(id)?.pos || state.players[id]?.pos || '', day = id => m.dayOf(w, id);
    const spots = lateFlex(L.lineup, state.settings.starterSlots, slotPos, day), late = spots.moved[0]; L.lineup = spots.lineup;   // the latest game in the FLEX
    const nm = id => table.byId.get(id)?.name || state.players[id]?.name || id;
    const posOf = id => state.players[id]?.pos || table.byId.get(id)?.pos || '';
    const gone = id => { const s = live?.stateOf(id); return s === 'live' ? 'playing now' : s === 'done' ? 'played' : ''; };
    const byeOf = p => (proj.byes?.[p.nflTeam] || []).includes(w);
    const why = id => {   // in a column of its own; on a phone, which has no room for one, beside a starter who projects 0 (Dec 23, audit)
      const p = proj.players[id]; if (!p) return 'no projection';
      if (!p.weekly[w]) return p.next === 'out' ? p.injury || 'out' : p.next === 'sleeper-out' ? 'not expected to play' : byeOf(p) || !proj.byes ? 'bye' : 'no game left this week';
      if (['mix', 'blend', 'sleeper', 'week-model'].includes(p.next)) return p.lastWeekTag ? 'missed his last game' : `week ${w} matchup`;
      return p.source === 'starts' ? `${p.starts} start${p.starts === 1 ? '' : 's'} so far` : p.source === 'schedule-edge' ? `Schedule Edge${proj.kdstInLeague?.[p.pos] ? '' : ' (standard scoring)'}` : `${Math.round(p.avail * 100)}% to play`;
    };
    // on IR (PUP, NFI, suspended), though Sleeper projects a return: he counts in full (engines/vorp.js), so say it's on you to check (Dec 23). With
    // the time: tags come once a day, so an activation can be a few hours ahead of them
    const mark = id => { const x = injuryMark(m.statusOf(id)), wx = weatherText(proj.players[id]); return [...(x ? [' ', x] : []), ...(wx ? [small(wx)] : [])]; }, back = L.lineup.filter(x => x.id && !x.held && proj.players[x.id]?.injury && proj.players[x.id].weekly[w] > 0), many = back.length > 1;
    const small = s => h('span', { class: 'text-xs font-normal text-slate-500 dark:text-slate-400' }, ` · ${s}`);
    const bench = L.bench.map(id => ({ id, v: pts(id)?.value ?? null })).sort((a, b) => (b.v ?? -1) - (a.v ?? -1)), shown = [...L.lineup.filter(x => x.id && !x.held).map(x => x.id), ...bench.filter(b => b.v > 0).map(b => b.id)], dnp = shown.some(id => proj.players[id]?.lastWeekTag);
    const kd = proj.kdst ? ['K', 'DST'].filter(p => state.settings.starterSlots.some(s => s.count > 0 && s.eligible.includes(p))) : [];
    return h('div', {},
      warnings([...m.notes(WEEK_FILES), ...(blind ? [`Week ${w}'s lineups haven't been read, so spots already used by players who have played aren't known here.`] : [])]),
      h('h3', { class: 'font-semibold' }, `Best lineup for week ${w}`), blind || !proj.sleeperWeek ? null : movesCard(w, live, L, pts, nm, slotPos, day),
      tableBox([head('Slot'), head('Player'), head(L.scored != null ? 'Points' : 'Proj', 'text-right'), head('', 'hidden sm:table-cell')],
        L.lineup.map(x => h('tr', { class: `border-t border-slate-100 dark:border-slate-800 ${x.held ? 'text-slate-500 dark:text-slate-400' : ''}`, ...(x.held ? { 'data-held': x.id } : {}) }, cell(x.slot, 'text-xs text-slate-500'),
          cell(x.id ? [`${nm(x.id)} (${posOf(x.id)})`, ...(x.held ? [small(gone(x.id))] : mark(x.id)), ...(!x.held && !(x.pts > 0) ? [h('span', { class: 'sm:hidden text-xs font-normal text-slate-500 dark:text-slate-400', 'data-why': '1' }, ` · ${why(x.id)}`)] : [])] : 'empty: no projected player', x.id ? 'font-medium' : 'text-red-600'),
          cell(fmt(x.pts, 1), 'text-right tabular-nums'), cell(x.id ? (x.held ? (x.pts == null ? 'points not read yet' : gone(x.id) === 'played' ? 'final' : 'so far') : why(x.id)) : '', 'text-xs text-slate-500 hidden sm:table-cell')))),
      h('p', { class: 'mt-1 text-sm' }, blind ? `Players still to play: ${fmt(L.total, 1)} points. What your lineup has scored so far hasn't been read.` : `Projected: ${fmt(L.total, 1)} points${L.lineup.some(x => x.held) ? `: ${fmt(L.scored, 1)} so far and ${fmt(L.total - L.scored, 1)} from players yet to start` : ''}.${L.lineup.some(x => x.held && gone(x.id) === 'playing now') ? ' Players in a game now count only what they have so far.' : ''}${L.unread ? ` ${L.unread} player${L.unread > 1 ? 's have' : ' has'} started but ${L.unread > 1 ? 'their' : 'his'} points aren't read yet, so they aren't in it.` : ''}`),
      late ? h('p', { class: 'mt-1 text-xs text-slate-500 dark:text-slate-400' }, `${nm(late[2])} is at ${late[3]} because he plays later than ${nm(late[0])}: if someone is ruled out late, more of your bench can fill in.`) : null,
      back.length ? h('p', { class: 'mt-1 text-sm text-amber-700 dark:text-amber-300', 'data-not-cleared': '1' }, `Not cleared as of ${timeText(m.depth.updatedAt)}: ${back.map(x => `${nm(x.id)} (${injuryCode(proj.players[x.id].injury)})`).join(', ')}. Sleeper projects ${many ? 'them' : 'him'} to play in week ${w}, so ${many ? 'they count' : 'he counts'} in full here. Check that ${many ? "they're" : "he's"} active before you start ${many ? 'them' : 'him'}.`) : null,
      gamesCard(w, live),
      h('h4', { class: 'mt-3 font-semibold text-sm' }, 'Bench'),
      h('ul', { class: 'text-sm' }, [...bench, ...(L.late || []).map(id => ({ id, late: gone(id) }))].map(b => h('li', { class: 'flex justify-between border-t border-slate-100 dark:border-slate-800 py-0.5' },
        h('span', {}, `${nm(b.id)} (${posOf(b.id)})`, ...(b.late || !(b.v > 0) ? [] : mark(b.id))), h('span', { class: 'tabular-nums text-slate-500' }, b.late ? b.late : b.v == null ? 'no projection' : `${fmt(b.v, 1)}${proj.players[b.id] && !proj.players[b.id].weekly[w] ? ` · ${why(b.id)}` : ''}`)))),
      h('p', { class: 'mt-2 text-xs text-slate-500 dark:text-slate-400' }, `${weekSource(proj)}${proj.sleeperWeek ? ` Sleeper's numbers are from ${timeText(m.sleeper.built)}.` : ''}${kd.length ? ` ${kd.map(p => (p === 'DST' ? 'D/ST' : p)).join(' and ')}: the Schedule Edge projection, in ${kdstScoringText(proj, kd)}.` : ''}${live && !blind ? ` A player whose game has started can't be moved, so he keeps his spot and his points (your lineup as of ${timeText(state.syncedAt)}).` : ''}${dnp ? ' DNP = missed his last game, no word yet on this one.' : ''} Players in your IR spots are left out.`));
  }

  // ---------- ROS: power rankings + playoff weeks ----------
  function rosView() {
    if (state.currentWeek < 1) return plain("The season hasn't started, so there's nothing to project yet.");
    if (!proj.inSeason && !over) return h('div', {}, warnings(m.notes(['ros', 'league'])), plain('No power rankings until there are projections.'));
    const pr = powerRankings(state, proj, { clock, progress: m.progress }), on = pr.playoffWeeks.filter((w, i) => pr.rows.some(r => r.matrix[i].partial));
    return h('div', {},
      warnings([...m.notes(over || state.currentWeek < 1 ? ['league'] : WEEK_FILES), ...(pr.unread ? [`Week ${pr.unread} isn't counted here: ${m.progress(pr.unread).known ? "some starters' points" : 'its lineups'} haven't been read.`] : [])]),
      h('h3', { class: 'font-semibold' }, 'Power rankings'),
      h('p', { class: 'text-xs text-slate-500 dark:text-slate-400' }, `${pr.ranked ? `Ranked by what each team should score a week the rest of the way: about half its points so far, half the best lineup it can field now.${pr.playoffWeeks.length ? ' The playoff weeks are that lineup, projected.' : ''}` : `Each roster's best lineup, projected for every remaining fantasy week (${pr.weeks.join(', ') || 'none'}). Playoff weeks show actual points once played.`}${on.length ? ` Week ${on.join(' and ')} isn't over: points so far, plus the best lineup from players still to play.` : ''}`),
      tableBox([head('#', 'text-right'), head('Team'), head('W-L', 'text-right hidden sm:table-cell'), ...(pr.ranked ? [head('Exp / wk', 'text-right')] : []), head('Proj / wk', `text-right ${pr.ranked ? 'hidden sm:table-cell' : ''}`),
        ...pr.playoffWeeks.map(w => head(`Wk ${w}`, 'text-right'))],
      pr.rows.map(r => h('tr', { class: `border-t border-slate-100 dark:border-slate-800 ${r.team.teamId === team ? 'bg-sky-50 dark:bg-sky-950' : ''}` },
        cell(r.rank, 'text-right tabular-nums text-slate-500'), cell(r.team.name, 'font-medium'),
        cell(`${r.team.record.wins}-${r.team.record.losses}`, 'text-right tabular-nums hidden sm:table-cell'),
        ...(pr.ranked ? [cell(fmt(r.expected, 1), 'text-right tabular-nums font-semibold')] : []), cell(pr.weeks.length ? fmt(r.perWeek, 1) : '—', `text-right tabular-nums ${pr.ranked ? 'hidden sm:table-cell' : 'font-semibold'}`),
        ...r.matrix.map(c => cell(c.pts == null ? '—' : fmt(c.pts, 1), `text-right tabular-nums ${c.actual ? '' : 'text-slate-500'}`))))));
  }

  drawToggle(); drawBody();
  box.append(
    h('h2', { class: 'text-lg font-semibold' }, 'Standings'),
    h('p', { class: 'text-xs text-slate-500 dark:text-slate-400 mb-2' }, od.waiting
      ? `${od.final ? 'Regular season over.' : "The regular season's last games are over. The records and points here count them once your league moves to the next week."} This league has divisions, and they can decide who gets in, so the playoff column fills in once the bracket is ${od.final ? 'read: sync again in a while' : 'set'}.`
      : !hasPo ? 'This league has no playoffs: its regular season runs through week 18.'
      : od.status === 'final' ? `Regular season over: ${!state.bracket?.teams?.length ? "the bracket hasn't been read, so who's in is by wins, then points for." : `the playoff field is set.${state.bracket.seeded ? '' : " Seeds were set by hand in this league, so it only says who's in."}`}`
      : od.status === 'preseason' ? "The season hasn't started: playoff odds appear after Week 1."
      : od.status === 'no_schedule' ? "The rest of the schedule isn't available, so playoff odds can't be simulated. Sync again to refresh it."
      : !od.weeksLeft ? "The regular season's last games are over. The playoff column counts them; the records and points here do once your league moves to the next week. Seeds by wins, then points for."
      : `Playoff odds from ${od.sims.toLocaleString()} simulated seasons of the ${od.weeksLeft} week(s) left${od.started?.length ? `, counting week ${od.started[0]} as still to play until its last game is over` : ''} (${od.roster ? "each team's projected lineup from here on and its average score this season" : "each team's average score this season, pulled a little toward the league's"}, and the league's week-to-week spread); seeds by wins, then points for${state.settings.median ? ', with the weekly median result' : ''}.${splitLeague(state.settings) ? " Each division's winner is in and seeded first, as Sleeper and ESPN do it. A league can have rules of its own, so nobody shows 100% or 0% until the bracket is set." : ''}`),
    stTable,
    h('div', { class: 'mt-6 flex flex-wrap items-center gap-3' }, toggle, h('label', { class: 'flex items-center gap-2 text-sm' }, 'Your team', teamSel)),
    body, notes(m));
}
