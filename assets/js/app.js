// Tab router. Each tab is a module in views/; a tab that isn't built yet shows which phase builds it.
import * as league from './views/league.js';
import * as calc from './views/calc.js';
import * as chart from './views/chart.js';
import { placeholder } from './views/placeholder.js';

const TABS = {
  league: el => league.render(el),
  calc: el => calc.render(el),
  chart: el => chart.render(el),
  buysell: el => placeholder(el, 'Buy & Sell', 'Phase 3', 'Buy Low / Sell High boards from role, expected points and touchdown regression.'),
  waivers: el => placeholder(el, 'Waivers', 'Phase 3', 'League free agents: stashes, weekly streamers and FAAB suggestions.'),
  draft: el => placeholder(el, 'Live Draft', 'Phase 4', 'Snake best-available board and auction pricing with live inflation.'),
  preseason: el => placeholder(el, 'Pre-Season', 'Phase 4', 'League-custom draft rankings, sleepers, breakouts and busts.')
};

function route() {
  const tab = (location.hash || '#league').slice(1);
  const name = TABS[tab] ? tab : 'league';
  document.querySelectorAll('#tabs .tab').forEach(a => {
    const on = a.dataset.tab === name;
    a.setAttribute('aria-current', on ? 'page' : 'false');
    a.className = 'tab block px-3 py-2 rounded-t ' + (on
      ? 'bg-slate-100 dark:bg-slate-800 font-semibold text-slate-900 dark:text-white'
      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800');
  });
  // a fresh container per visit: a tab still loading when you switch away draws into a box that's no longer shown
  const el = document.createElement('div');
  document.getElementById('view').replaceChildren(el);
  TABS[name](el);
}

window.addEventListener('hashchange', route);
route();
