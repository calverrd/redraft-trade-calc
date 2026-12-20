// Cheat Sheet (owner, Dec 19): every position side by side, ranked by this league's projections, rest of season or one
// week, with each player marked as yours (blue ✓), the compared team's or a free agent (green +), or another team's.
import { h, ACC } from './dom.js?v=3d269eee';
import { getModel, fmt, myTeam, setMyTeam, teamName } from '../model.js?v=1bf526c3';
import { cheatSheet, CHEAT_POS } from '../engines/cheatsheet.js?v=4cc0b5f1';

const S = { mode: 'ros', week: null, vs: 'free', hide: false, pos: 'All' };
const btn = (on, label, attrs = {}, pad = 'px-3') => h('button', { type: 'button', 'aria-pressed': String(on), class: `${pad} py-1 ${on ? ACC : 'bg-white dark:bg-slate-900'}`, ...attrs }, label);
const group = (label, ...kids) => h('div', { class: 'inline-flex rounded border border-slate-300 dark:border-slate-700 overflow-hidden text-sm', role: 'group', 'aria-label': label }, ...kids);
const INJ = t => /^Doubtful/i.test(t) ? 'D' : /^Out/i.test(t) ? 'O' : /^IR/i.test(t) ? 'IR' : /^Sus/i.test(t) ? 'SUS' : /^PUP/i.test(t) ? 'PUP' : /^NFI/i.test(t) ? 'NFI' : t;
const ROW = {
  mine: 'bg-sky-100 dark:bg-sky-900/40', vs: 'bg-emerald-100 dark:bg-emerald-900/40', free: 'bg-emerald-50 dark:bg-emerald-900/20', other: '', none: ''
};

export async function render(el) {
  el.append(h('h2', { class: 'text-xl font-semibold mb-1' }, 'Cheat Sheet'));
  const status = h('p', { class: 'text-sm text-slate-500 dark:text-slate-400', role: 'status' }, 'Loading…');
  el.append(status);
  let m;
  try { m = await getModel(); } catch (e) { status.textContent = `Couldn't load the player data (${e.message}). Try again in a moment.`; status.className = 'text-sm text-red-600'; return; }
  status.remove();
  const { state, table } = m;
  if (!table.proj.weeks?.length) { el.append(h('p', { class: 'text-sm', 'data-cheat-empty': '1' }, 'No fantasy weeks left to project this season. The Pre-Season tab has next season\'s rankings.')); return; }
  let mine = myTeam(state);
  if (S.vs !== 'free' && !state?.teams.some(t => t.teamId === S.vs)) S.vs = 'free';
  const body = h('div');

  const controls = shownWeek => {
    const modeG = group('Rankings', btn(S.mode === 'ros', 'Rest of season', { 'data-mode': 'ros', onclick: () => { S.mode = 'ros'; draw(); } }),
      btn(S.mode === 'week', 'Weekly', { 'data-mode': 'week', onclick: () => { S.mode = 'week'; draw(); } }));
    const kids = [modeG];
    if (S.mode === 'week') {
      const wk = h('select', { class: 'border rounded px-2 py-1 text-sm bg-white dark:bg-slate-900', 'aria-label': 'Week', 'data-week': '1' },
        table.proj.weeks.map(w => h('option', { value: w, selected: w === shownWeek }, `Week ${w}`)));
      wk.addEventListener('change', () => { S.week = Number(wk.value); draw(); });
      kids.push(wk);
    }
    if (state) {
      const me = h('select', { class: 'border rounded px-2 py-1 text-sm bg-white dark:bg-slate-900 max-w-full', 'aria-label': 'Your team', 'data-mine': '1' },
        state.teams.map(t => h('option', { value: t.teamId, selected: t.teamId === mine }, `✓ ${t.name}`)));
      me.addEventListener('change', () => { mine = me.value; setMyTeam(state, mine); if (S.vs === mine) S.vs = 'free'; draw(); });
      const vs = h('select', { class: 'border rounded px-2 py-1 text-sm bg-white dark:bg-slate-900 max-w-full', 'aria-label': 'Compare with', 'data-vs': '1' },
        h('option', { value: 'free', selected: S.vs === 'free' }, '+ All available'),
        ...state.teams.filter(t => t.teamId !== mine).map(t => h('option', { value: t.teamId, selected: t.teamId === S.vs }, `+ ${t.name}`)));
      vs.addEventListener('change', () => { S.vs = vs.value; draw(); });
      const hide = h('label', { class: 'inline-flex items-center gap-1 text-sm' }, h('input', { type: 'checkbox', checked: S.hide, 'data-hide': '1', onchange: e => { S.hide = e.target.checked; draw(); } }), 'Hide others');
      kids.push(me, h('span', { class: 'text-sm text-slate-500' }, 'vs.'), vs, hide);
    }
    const posG = group('Position', ...['All', ...CHEAT_POS].map(p => btn(S.pos === p, p, { 'data-pos': p, onclick: () => { S.pos = p; draw(); } }, 'px-2 sm:px-3')));
    return h('div', { class: 'flex flex-wrap items-center gap-3 mb-3' }, ...kids, posG);
  };

  function draw() {
    const sheet = cheatSheet(table, { mode: S.mode, week: S.week ?? table.proj.nextWeek, mine: state ? mine : null, vs: S.vs, hideOthers: state ? S.hide : false, synced: !!state });
    const show = S.pos === 'All' ? CHEAT_POS : [S.pos];
    const col = pos => {
      const rows = sheet.byPos[pos];
      return h('section', { class: 'min-w-0', 'aria-label': pos, 'data-col': pos },
        h('h3', { class: 'font-semibold text-lg mb-1' }, pos),
        rows.length ? h('ol', { class: 'text-sm' }, ...rows.map(x => h('li', {
          class: `flex items-center gap-2 px-1.5 py-1 rounded ${ROW[x.status]}`, 'data-player': x.id, 'data-status': x.status,
          title: x.status === 'free' ? 'Free agent' : x.status !== 'none' && x.owner ? teamName(state, x.owner) : ''
        },
          h('span', { class: 'w-7 text-right tabular-nums text-slate-500' }, `${x.rank}.`),
          h('span', { class: 'flex-1 min-w-0 truncate' }, h('span', { class: 'font-medium' }, x.name), ' ',
            ...(x.injury ? [h('span', { class: 'text-[10px] font-semibold text-red-600 dark:text-red-400', 'data-injury': x.injury, title: x.injury }, INJ(x.injury)), ' '] : []),
            h('span', { class: 'text-xs text-slate-500 dark:text-slate-400' }, `${x.nflTeam || 'FA'}${S.mode === 'ros' && x.bye ? ` · bye ${x.bye}` : ''}`)),
          h('span', { class: 'tabular-nums text-xs text-slate-500 dark:text-slate-400' }, fmt(x.pts, 1)),
          h('span', { class: 'w-5 text-center', 'aria-label': { mine: 'your team', vs: 'compared team', free: 'free agent', other: 'on another team', none: '' }[x.status] },
            x.status === 'mine' ? h('span', { class: 'text-sky-700 dark:text-sky-300' }, '✓') : (x.status === 'vs' || (x.status === 'free' && S.vs === 'free')) ? h('span', { class: 'text-emerald-700 dark:text-emerald-300' }, '+') : x.status === 'free' ? h('span', { class: 'text-[10px] text-emerald-700 dark:text-emerald-300' }, 'FA') : ''))))
          : h('p', { class: 'text-xs text-slate-500 dark:text-slate-400' }, S.hide ? 'None to show.' : 'No projections.'));
    };
    const note = S.mode === 'ros'
      ? `Rest of season: projected points in this league's scoring for ${sheet.weeks.length === 1 ? `week ${sheet.weeks[0]}` : `weeks ${sheet.weeks[0]}-${sheet.weeks[sheet.weeks.length - 1]}`} (the fantasy weeks left), so a bye or an injury counts against a player.`
      : `Week ${sheet.week}: projected points in this league's scoring${sheet.week === table.proj.nextWeek && table.proj.weekModel ? ', from the weekly matchup model (usage, Vegas line, opponent, teammates out)' : ' (rest-of-season rate; the matchup model covers next week only)'}.${sheet.week === table.proj.nextWeek ? ' Out / IR players score 0, Doubtful a quarter.' : ''} Players without a game that week aren't listed.`;
    body.replaceChildren(controls(sheet.week),
      ...(state ? [] : [h('p', { class: 'text-sm text-amber-700 dark:text-amber-300 mb-2', 'data-cheat-nosync': '1' }, 'Default scoring. Sync a league on the League tab to see who\'s yours and who\'s available.')]),
      h('div', { class: `grid gap-4 ${show.length > 1 ? 'sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6' : ''}` }, ...show.map(col)),
      h('p', { class: 'mt-3 text-xs text-slate-500 dark:text-slate-400' }, note,
        state ? ' ✓ your team; + free agent (or the team you compare with, when free agents show as FA). K and DST in season: the Schedule Edge projection when available, else their points per start in this league.' : ''));
  }
  el.append(body);
  draw();
}
