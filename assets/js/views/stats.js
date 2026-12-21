// Stats: the dynasty calculator's Stats tab (Players, Schedule Edge, Usage Chart, Projections), cut out of its hub page
// into stats.html and embedded here. This tab answers the page's "ready" with the synced league (scoring, starting
// slots, playoff start, teams, and every valued or rostered player with the Trade Chart's blended value and owner), sizes
// the frame from its height messages, and opens the Trade Chart searched for a tapped player (as the Weekly tab does).
import { h } from './dom.js?v=87b39916';
import { getModel, myTeam } from '../model.js?v=160900f6';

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
  return {
    type: 'rtc-stats-league', id: state.leagueId, name: 'your league', sc: state.settings.scoring,
    startSlots: state.settings.starterSlots.flatMap(s => Array(Math.max(0, s.count | 0)).fill(SLOT[s.slot] || s.slot)),
    playoffWeekStart: state.settings.playoffs?.startWeek || 15, playoffTeams: state.settings.playoffs?.teams || 6,
    teams: state.teams.map(t => ({ id: t.teamId, n: t.name, me: t.teamId === mine })), players
  };
}

let listener = null;
export function render(el) {
  const frame = h('iframe', { id: 'stats-frame', src: './stats.html?v=30cf6f8b', title: 'Stats', style: 'width:100%;min-height:900px;border:0' });
  if (listener) window.removeEventListener('message', listener);
  listener = async e => {
    if (e.origin !== location.origin || !e.data || e.source !== frame.contentWindow) return;
    if (e.data.type === 'dtc-ready') {
      let msg = null;
      try { const m = await getModel(); msg = leaguePack(m.state, m.table); } catch { msg = null; }   // no data: the page stays on standard PPR
      if (msg && frame.contentWindow) frame.contentWindow.postMessage(msg, location.origin);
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
  el.append(h('h2', { class: 'text-xl font-semibold mb-1' }, 'Stats'),
    h('p', { class: 'text-sm text-slate-600 dark:text-slate-300 mb-3' }, "This season's stats in your league's scoring, the Usage Chart, Schedule Edge and weekly projections. From the dynasty calculator. ",
      h('a', { href: './stats.html?v=30cf6f8b', class: 'underline', target: '_blank', rel: 'noopener' }, 'Open full page')),
    frame);
}
