// Stats: the dynasty calculator's Stats tab (Players, Schedule Edge, Usage Chart, Projections), cut out of its hub page
// into stats.html and embedded here. This tab answers the page's "ready" with the synced league (scoring, starting
// slots, playoff start, teams, and every valued or rostered player with the Trade Chart's blended value and owner), sizes
// the frame from its height messages, and opens the Trade Chart searched for a tapped player (as the Weekly tab does).
import { h, warnings } from './dom.js?v=3fb192dc';
import { playoffRounds } from '../engines/vorp.js?v=fc28972f';
import { uncounted } from '../engines/kdst.js?v=8740fb5e';
import { getModel, myTeam } from '../model.js?v=63872ed5';

// Sleeper's roster_positions names, which the copied page reads (Gemini, Dec 19: one entry per starter, as Sleeper lists them)
const SLOT = { DST: 'DEF', SF: 'SUPER_FLEX', RB_WR_FLEX: 'WRRB_FLEX', WR_TE_FLEX: 'REC_FLEX' };

export function leaguePack(state, table) {
  if (!state) return null;
  const mine = myTeam(state), owner = new Map(), seen = new Set(), players = [];
  for (const t of state.teams) for (const id of [...t.roster, ...t.ir]) owner.set(id, t.teamId);
  const add = (id, name, pos, team, value) => {
    if (seen.has(id) || String(id).startsWith('espn:')) return;   // the stats files are keyed by Sleeper id
    seen.add(id); players.push({ sl: id, name, pos, team, value: Number.isFinite(value) ? value : 0, owner: owner.get(id) || null });
  };
  for (const r of table?.rows || []) add(r.id, r.name, r.pos, r.nflTeam, r.value);
  for (const id of owner.keys()) { const p = state.players[id]; if (p) add(id, p.name, p.pos, p.nflTeam || '', 0); }
  const not = table?.proj?.kdstUncounted || uncounted(state.settings), P = state.settings.playoffs || {}, rounds = playoffRounds(P.teams), extra = (P.weeks || rounds) - rounds;   // weeks past one a round (Dec 22)
  return {
    type: 'rtc-stats-league', id: state.leagueId, name: 'your league', sc: state.settings.scoring, not: { K: not.K.join(', '), DST: not.DST.join(', ') },   // not: K and D/ST scoring its numbers leave out
    startSlots: state.settings.starterSlots.flatMap(s => Array(Math.max(0, s.count | 0)).fill(SLOT[s.slot] || s.slot)),
    playoffWeekStart: state.settings.playoffs?.startWeek || 15, playoffTeams: state.settings.playoffs?.teams || 6, noPlayoffs: P.startWeek === 0 && P.teams === 0,
    playoffType: extra <= 0 ? 0 : extra >= rounds ? 2 : 1,   // Sleeper's numbers, which the page counts weeks by: 1 = a two-week final, 2 = two-week rounds
    teams: state.teams.map(t => ({ id: t.teamId, n: t.name, me: t.teamId === mine, ir: t.ir })), players
  };
}

/** (Dec 23, audit) "Open full page" opened a page with no league: the league only ever came from this tab. What was last sent stays in the browser, next to
 *  the synced league itself, for that page to read, with the time it's from (nothing there reads the league again, so the page says it); with no league
 *  synced it's cleared. */
export function keepForFullPage(key, msg, at) { try { if (msg) localStorage.setItem(key, JSON.stringify({ ...msg, at })); else localStorage.removeItem(key); } catch { /* the full page opens without the league */ } }

let listener = null;
const PAGE = './stats.html?v=e7a231ea';
export const render = el => show(el, { id: 'stats-frame', src: PAGE, title: 'Stats', text: "This season's stats in your league's scoring, the Usage Chart, Schedule Edge and weekly projections. From the dynasty calculator. " });
/** The Weather tab: the same page showing only its weather part (Dec 23, owner: "Can that be largely directly copied over to the redraft website?"). */
export const renderWeather = el => show(el, { id: 'weather-frame', src: PAGE + '&view=weather', title: 'Weather', text: "This week's live forecasts, what that weather has done to fantasy points, and which of your players are in it. From the dynasty calculator. " });
function show(el, { id, src, title, text }) {
  const frame = h('iframe', { id, src, title, style: 'width:100%;min-height:900px;border:0' });
  if (listener) window.removeEventListener('message', listener);
  listener = async e => {
    if (e.origin !== location.origin || !e.data || e.source !== frame.contentWindow) return;
    if (e.data.type === 'dtc-ready') {
      let msg = null, at = null;
      try { const m = await getModel(), warn = warnings(m.notes(['league'])); msg = leaguePack(m.state, m.table); at = m.state?.syncedAt; el.querySelector('[data-warnings]')?.remove(); if (warn) frame.before(warn); } catch { msg = null; }   // no data: the page stays on standard PPR
      if (msg && frame.contentWindow) frame.contentWindow.postMessage(msg, location.origin);
      keepForFullPage('rtc_stats_page', msg, at);
      const dark = document.documentElement.classList.contains('dark');   // as the Weekly tab does (Gemini, Dec 19)
      if (frame.contentWindow) frame.contentWindow.postMessage({ type: 'dtc-theme', theme: dark ? 'dark' : 'light' }, location.origin);
    }
    if (e.data.type === 'dtc-open-player' && typeof e.data.name === 'string') {
      try { sessionStorage.setItem('rtc_chart_q', e.data.name.slice(0, 60)); } catch { /* */ }
      location.hash = '#chart';
    }
    if (e.data.type === 'dtc-height' && e.data.height > 0) frame.style.height = `${Math.ceil(e.data.height) + 4}px`;
  };
  window.addEventListener('message', listener);
  el.append(h('h2', { class: 'text-xl font-semibold mb-1' }, title),
    h('p', { class: 'text-sm text-slate-600 dark:text-slate-300 mb-3' }, text,
      h('a', { href: src, class: 'underline', target: '_blank', rel: 'noopener' }, 'Open full page')),
    frame);
}
