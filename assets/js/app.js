// Tab router. Each tab is a module in views/; a tab that isn't built yet shows which phase builds it.
import * as league from './views/league.js';
import * as calc from './views/calc.js';
import * as chart from './views/chart.js';
import * as keepers from './views/keepers.js';
import * as weekly from './views/weekly.js';
import * as stats from './views/stats.js';
import { ACC } from './views/dom.js';
import * as buysell from './views/buysell.js';
import * as waivers from './views/waivers.js';
import { placeholder } from './views/placeholder.js';

const TABS = {
  league: el => league.render(el),
  calc: el => calc.render(el),
  chart: el => chart.render(el),
  weekly: el => weekly.render(el),
  stats: el => stats.render(el),
  keepers: el => keepers.render(el),
  buysell: el => buysell.render(el),
  waivers: el => waivers.render(el),
  draft: el => placeholder(el, 'Live Draft', 'Phase 4', 'Snake best-available board and auction pricing with live inflation.'),
  preseason: el => placeholder(el, 'Pre-Season', 'Phase 4', 'League-custom draft rankings, sleepers, breakouts and busts.')
};

function route() {
  const tab = (location.hash || '#league').slice(1);
  const name = TABS[tab] ? tab : 'league';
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
