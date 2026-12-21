// Tab router. Each tab is a module in views/; a tab that isn't built yet shows which phase builds it.
import * as league from './views/league.js?v=5435ab49';
import * as calc from './views/calc.js?v=6de0c8f8';
import * as chart from './views/chart.js?v=666e1706';
import * as keepers from './views/keepers.js?v=43937664';
import * as weekly from './views/weekly.js?v=cbc2af4a';
import * as stats from './views/stats.js?v=763816dc';
import * as draft from './views/draft.js?v=5839d1ce';
import * as preseason from './views/preseason.js?v=facf47a0';
import { ACC } from './views/dom.js?v=87b39916';
import * as buysell from './views/buysell.js?v=ac6de477';
import * as waivers from './views/waivers.js?v=0b4be909';
import * as cheatsheet from './views/cheatsheet.js?v=daf9914c';

const TABS = {
  league: el => league.render(el),
  calc: el => calc.render(el),
  chart: el => chart.render(el),
  weekly: el => weekly.render(el),
  stats: el => stats.render(el),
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
  { id: 'weekly', tabs: ['weekly', 'stats', 'waivers', 'cheatsheet'] },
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
  // a fresh container per visit: a tab still loading when you switch away draws into a box that's no longer shown
  const el = document.createElement('div');
  document.getElementById('view').replaceChildren(el);
  TABS[name](el);
}

window.addEventListener('hashchange', route);
route();
