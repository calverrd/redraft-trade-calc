// Tiny element builder. Text always goes in as text (never as HTML), because team and player names come from
// league data that anyone in the league can set.
export function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return e;
}

/** What a typed name is matched on: letters and digits only, no accents. (Dec 23, audit) "Ja’Marr" with a phone's curly apostrophe, "CJ Stroud" and "Amon Ra"
 *  found nobody. */
export const searchKey = s => String(s || '').normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '');

/** A name tapped in the Weekly Report, as the Trade Chart can find it. (Dec 24, tab audit) The report has the league's own spelling ("Oronde Gadsden II", "Josh Palmer") and the chart
 *  Sleeper's ("Oronde Gadsden", "Joshua Palmer"), so seven players opened an empty chart. Nobody by the full name: without its Jr. or II, then the last name alone. */
export function nearestName(name, names) {
  const keys = names.map(searchKey), bare = String(name || '').trim().replace(/[\s,]+(jr|sr|ii|iii|iv|v)\.?$/i, '');
  return [name, bare, bare.split(/\s+/).at(-1)].find(s => searchKey(s) && keys.some(k => k.includes(searchKey(s)))) || name;
}

// Selected / main-action style: Claude orange (glass.css .acc: #B85636, white text 4.75:1). The Tailwind classes are the
// same colour, so the look holds if glass.css is off (?glass=0).
export const ACC = 'acc bg-[#B85636] text-white hover:bg-[#A04628]';

// Shared controls (Dec 19, owner + Gemini: small helpers, so a phone fix lands everywhere at once). Tables stay per tab.
/** A segmented button group; each item is a button from segBtn. */
export const segGroup = (label, ...kids) => h('div', { class: 'inline-flex rounded border border-slate-300 dark:border-slate-700 overflow-hidden text-sm', role: 'group', 'aria-label': label }, ...kids);
/** One button of a segmented group: orange when on. pad: e.g. 'px-2 sm:px-3' where seven buttons share a phone row. */
export const segBtn = (on, label, attrs = {}, pad = 'px-3') => h('button', { type: 'button', 'aria-pressed': String(on), class: `${pad} py-1 ${on ? ACC : 'bg-white dark:bg-slate-900'}`, ...attrs }, label);
/** A team picker, never wider than the screen (long custom team names). teams: [{teamId, name}]; prefix: e.g. '✓ '. */
export function teamSelect(teams, selected, { label = 'Your team', prefix = '', extra = [], attrs = {} } = {}) {
  return h('select', { class: 'border rounded px-2 py-1 text-sm bg-white dark:bg-slate-900 max-w-full', 'aria-label': label, ...attrs },
    ...extra, ...teams.map(t => h('option', { value: t.teamId, selected: t.teamId === selected }, `${prefix}${t.name}`)));
}
/** Lines about data that's old or missing (model.js notes), above what they're about; nothing when there are none. */
export const warnings = lines => (lines.length ? h('div', { class: 'my-2 rounded border border-amber-500/50 bg-amber-500/5 p-2 text-sm text-amber-800 dark:text-amber-200 space-y-1', role: 'note', 'data-warnings': '1' }, lines.map(t => h('p', {}, t))) : null);
/** His injury status, beside his name wherever a page says whom to start or add (Dec 23: only the Cheat Sheet did). s: model.js statusOf: this week's
 *  tag, or DNP for one left over from his last game. null when he has neither. */
export const injuryCode = t => /^Doubtful/i.test(t) ? 'D' : /^Out/i.test(t) ? 'O' : /^IR/i.test(t) ? 'IR' : /^Sus/i.test(t) ? 'SUS' : /^PUP/i.test(t) ? 'PUP' : /^NFI/i.test(t) ? 'NFI' : t;
export const injuryMark = s => (s?.injury ? h('span', { class: 'text-[10px] font-semibold text-red-600 dark:text-red-400', 'data-injury': s.injury, title: s.injury }, injuryCode(s.injury))
  : s?.lastWeekTag ? h('span', { class: 'text-[10px] font-semibold text-amber-700 dark:text-amber-300', 'data-missed': s.lastWeekTag, title: `Missed his last game (${s.lastWeekTag})` }, 'DNP') : null);
/** Position colours for text (rankings, lists). */
export const POS_TEXT = { QB: 'text-rose-700 dark:text-rose-300', RB: 'text-emerald-700 dark:text-emerald-300', WR: 'text-sky-700 dark:text-sky-300', TE: 'text-amber-700 dark:text-amber-300', K: 'text-violet-700 dark:text-violet-300', DST: 'text-slate-600 dark:text-slate-300' };
