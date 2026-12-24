// Tab router. Each tab is a module in views/; a tab that isn't built yet shows which phase builds it.
import * as league from './views/league.js?v=926024d6';
import * as calc from './views/calc.js?v=bfc3c5de';
import * as chart from './views/chart.js?v=cb8cca10';
import * as keepers from './views/keepers.js?v=e223d8ea';
import * as weekly from './views/weekly.js?v=ba45b250';
import * as stats from './views/stats.js?v=0475cc91';
import * as draft from './views/draft.js?v=dd79056f';
import * as preseason from './views/preseason.js?v=cfd70c55';
import { ACC } from './views/dom.js?v=f1d33c6b';
import * as buysell from './views/buysell.js?v=ed4e64cc';
import * as waivers from './views/waivers.js?v=d7914b17';
import * as cheatsheet from './views/cheatsheet.js?v=106a4564';
import { load } from './state/leagueState.js?v=23d65e3d';

const TABS = {
  league: el => league.render(el),
  calc: el => calc.render(el),
  chart: el => chart.render(el),
  weekly: el => weekly.render(el),
  stats: el => stats.render(el),
  weather: el => stats.renderWeather(el),
  keepers: el => keepers.render(el),
  buysell: el => buysell.render(el),
  waivers: el => waivers.render(el),
  cheatsheet: el => cheatsheet.render(el),
  draft: el => draft.render(el),
  preseason: el => preseason.render(el)
};

// Bottom-bar groups (owner, Dec 19): the header lists only the open group's tabs. Each group's bar link goes to the
// tab last opened in it this visit (sessionStorage), else its first.
export const GROUPS = [
  { id: 'league', tabs: ['league'] },
  { id: 'trade', tabs: ['calc', 'chart', 'keepers', 'buysell'] },
  { id: 'weekly', tabs: ['weekly', 'stats', 'weather', 'waivers', 'cheatsheet'] },
  { id: 'more', tabs: ['draft', 'preseason'] }
];
const LAST = 'rtc_group_tab';

function route() {
  const tab = (location.hash || '#league').slice(1);
  const name = TABS[tab] ? tab : 'league';
  const group = GROUPS.find(g => g.tabs.includes(name)) || GROUPS[0];
  let last = {};
  try { last = JSON.parse(sessionStorage.getItem(LAST) || '{}') || {}; last[group.id] = name; sessionStorage.setItem(LAST, JSON.stringify(last)); } catch { /* storage off */ }
  document.querySelectorAll('#bar [data-group]').forEach(a => {
    const g = GROUPS.find(x => x.id === a.dataset.group), on = g === group;
    a.setAttribute('href', '#' + (g.tabs.includes(last[g.id]) ? last[g.id] : g.tabs[0]));
    a.classList.toggle('on', on);
    if (on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
  });
  // the header row: this group's tabs only (none for a one-tab group)
  document.querySelectorAll('#tabs .tab').forEach(a => { a.parentElement.hidden = !group.tabs.includes(a.dataset.tab) || group.tabs.length < 2; });
  document.querySelectorAll('#tabs .tab').forEach(a => {
    const on = a.dataset.tab === name;
    a.setAttribute('aria-current', on ? 'page' : 'false');
    a.className = 'tab block px-3 py-1.5 rounded-full ' + (on
      ? `${ACC} font-semibold`
      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800');
  });
  // the Weekly group's five tabs are wider than a phone (Dec 23, Weather): the open one is brought into view
  const open = document.querySelector('#tabs [aria-current="page"]'), row = open?.closest('nav');
  if (row) { const a = open.getBoundingClientRect(), b = row.getBoundingClientRect(); row.scrollLeft += a.left - b.left - (b.width - a.width) / 2; }
  // a fresh container per visit: a tab still loading when you switch away draws into a box that's no longer shown
  const el = document.createElement('div');
  document.getElementById('view').replaceChildren(el);
  drawnAt = Date.now(); drawn = name;
  league.setPill(load()?.state || null);   // (Dec 24, tab audit) only the League tab set it, so a page opened or reloaded on any other tab said "No league synced"
  TABS[name](el);
}

// A page left open (a phone comes back to the browser the next day) shows what it was drawn with: the advice tabs draw again when you come back
// to them after a while (Dec 22). Not the tabs where you've built something, like a trade.
const REDRAW_MS = 10 * 60 * 1000, REDRAWS = ['league', 'weather', 'waivers', 'cheatsheet'];   // 10 minutes: as long as model.js keeps a file
let drawnAt = 0, drawn = '';
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && REDRAWS.includes(drawn) && Date.now() - drawnAt > REDRAW_MS) route(); });

window.addEventListener('hashchange', route);
route();
