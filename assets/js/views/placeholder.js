import { h } from './dom.js?v=87b39916';

export function placeholder(el, title, phase, what) {
  el.append(
    h('h2', { class: 'text-xl font-semibold mb-2' }, title),
    h('p', { class: 'text-slate-600 dark:text-slate-300' }, what),
    h('p', { class: 'mt-3 text-sm text-slate-500 dark:text-slate-400' }, `Coming in ${phase}.`)
  );
}
