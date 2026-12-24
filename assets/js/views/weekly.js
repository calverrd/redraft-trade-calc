// Weekly: the dynasty calculator's Weekly Report (report.html, copied), embedded. It's all usage: expected-points
// leaders, running hot / cold, role risers and fallers, carries inside the 10, end-zone targets, team trends. The page
// sends its height and "ready"; this tab answers with the synced league's owners (the report's "dtc-league" message),
// so it can show YOU / FA / team names and filter to your roster or free agents.
import { h } from './dom.js?v=3fb192dc';
import { keepForFullPage } from './stats.js?v=79906e0b';
import { currentState, myTeam } from '../model.js?v=63872ed5';

const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\b(jr|sr|ii|iii|iv|v)\b\.?/g, '').replace(/[^a-z]/g, '');

export function leagueMessage(state) {
  if (!state) return null;
  const mine = myTeam(state), teams = {}, players = {}, playersPos = {};
  for (const t of state.teams) {
    teams[t.teamId] = { n: t.name, me: t.teamId === mine };
    for (const id of [...t.roster, ...t.ir]) {
      const p = state.players[id]; if (!p || p.pos === 'DST') continue;
      const k = norm(p.name), o = t.teamId === mine ? 'me' : t.teamId;
      players[k] = o; playersPos[`${p.pos}|${k}`] = o;
    }
  }
  return { type: 'dtc-league', league: '', teams, players, playersPos, aliases: {} };
}

let listener = null;
export function render(el) {
  const frame = h('iframe', { id: 'report-frame', src: './report.html?v=6c6ad7d0', title: 'Weekly Report', class: 'w-full border-0', style: 'width:100%;min-height:800px;border:0' });
  if (listener) window.removeEventListener('message', listener);
  listener = async e => {
    if (e.origin !== location.origin || !e.data || e.source !== frame.contentWindow) return;
    if (e.data.type === 'dtc-ready') {
      const state = await currentState().catch(() => null), msg = leagueMessage(state);   // today's owners: an old league is read again first
      if (msg && frame.contentWindow) frame.contentWindow.postMessage(msg, location.origin);
      keepForFullPage('rtc_report_page', msg, state?.syncedAt);   // "Open full page" (stats.js)
      const dark = document.documentElement.classList.contains('dark');
      frame.contentWindow?.postMessage({ type: 'dtc-theme', theme: dark ? 'dark' : 'light' }, location.origin);
    }
    if (e.data.type === 'dtc-open-player' && typeof e.data.name === 'string') {
      try { sessionStorage.setItem('rtc_chart_q', e.data.name.slice(0, 60)); } catch (err) { /* */ }
      location.hash = '#chart';
    }
    if (e.data.type === 'dtc-height' && e.data.height > 0) frame.style.height = `${Math.ceil(e.data.height) + 4}px`;
  };
  window.addEventListener('message', listener);
  el.append(h('h2', { class: 'text-xl font-semibold mb-1' }, 'Weekly Report'),
    h('p', { class: 'text-sm text-slate-600 dark:text-slate-300 mb-3' }, 'Usage this week: role risers and fallers, expected points, who ran hot or cold, goal-line work and team trends. From the dynasty calculator, on this season\'s stats. ', h('a', { href: './report.html?v=6c6ad7d0', class: 'underline', target: '_blank', rel: 'noopener' }, 'Open full page')),
    frame);
}
