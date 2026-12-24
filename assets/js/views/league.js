// League tab: sync a league (Sleeper or ESPN) into LeagueState and show what came through; below it, the standings,
// playoff odds and the Weekly / ROS views (leagueDash.js).
import { h, ACC } from './dom.js?v=f1d33c6b';
import { load, clear } from '../state/leagueState.js?v=23d65e3d';
import { readLeague, isOld } from '../sync.js?v=42e88363';
import { playersIndex as loadPlayers, schedule } from '../model.js?v=1294c4b3';
import { timeText } from '../engines/freshness.js?v=3667a64f';
import { renderDash } from './leagueDash.js?v=60fd94b9';

// a failed load isn't kept, so the next Sync tries again
const playersIndex = () => loadPlayers().catch(e => { throw new Error(`Couldn't load the player list (${e.message}). Try again in a moment.`); });
// The NFL season a date belongs to: Jan-Feb still count as last year's season (the playoffs end in February).
const seasonNow = (d = new Date()) => (d.getMonth() < 2 ? d.getFullYear() - 1 : d.getFullYear());

/** The label beside the site's name: which kind of league is synced (app.js sets it on every tab). */
export function setPill(state) {
  const pill = document.getElementById('league-pill');
  if (pill) pill.textContent = state ? `${state.platform === 'espn' ? 'ESPN' : 'Sleeper'} · ${state.settings.numTeams} teams · ${state.mode}` : 'No league synced';
}

function summary(state, warnings, check) {
  const kept = state.teams.reduce((n, t) => n + t.roster.length + t.ir.length, 0);
  const rows = [
    ['Platform', state.platform === 'espn' ? 'ESPN' : 'Sleeper'],
    ['League ID', state.leagueId],
    ['Season / week', `${state.season} · ${state.currentWeek > 18 ? 'season over' : state.currentWeek < 1 ? 'not started' : `week ${state.currentWeek}`}`],
    ['Type', `${state.mode}, ${state.draftType} draft`],
    ['Teams', String(state.teams.length)],
    ['Rostered players', String(kept)],
    ['Players in the league', String(Object.keys(state.players).length)],
    ['Matchup rows', String(state.matchups.length)],
    ['Draft picks', `${state.draft.picks.length} (${state.draft.status.replace('_', '-')})`],
    ['Synced', new Date(state.syncedAt).toLocaleString()]
  ];
  const box = h('div', { class: 'mt-6 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4' },
    h('h3', { class: 'font-semibold mb-2' }, check.ok ? 'League synced' : 'League synced with problems'),
    h('dl', { class: 'grid grid-cols-2 gap-x-4 gap-y-1 text-sm' }, rows.flatMap(([k, v]) => [h('dt', { class: 'text-slate-500 dark:text-slate-400' }, k), h('dd', { style: 'overflow-wrap:anywhere' }, v)])));   // an 18-digit league ID ran past the box on a phone
  if (check.errors.length) box.append(h('p', { class: 'mt-3 text-sm text-red-600' }, `Schema check failed: ${check.errors.slice(0, 5).join('; ')}`));
  if (check.missing.length) box.append(h('p', { class: 'mt-3 text-sm text-red-600' }, `${check.missing.length} player id(s) not found, first: ${check.missing[0].id} (${check.missing[0].where})`));
  if (warnings && warnings.length) box.append(h('ul', { class: 'mt-3 text-xs text-amber-700 dark:text-amber-400 list-disc pl-5' }, warnings.map(w => h('li', {}, w))));
  box.append(h('div', { class: 'mt-3 space-x-2' },
    h('button', { type: 'button', class: 'text-sm underline', onclick: () => { clear(); setPill(null); const box = document.createElement('div'); document.getElementById('view').replaceChildren(box); render(box, { fresh: true }); } }, 'Forget this league')));
  return box;
}

export function render(el, { fresh = false } = {}) {
  const stored = fresh ? null : load();
  setPill(stored?.state || null);

  const status = h('p', { class: 'mt-3 text-sm', role: 'status' });
  const out = h('div');
  const platform = h('select', { id: 'f-platform', class: 'border rounded px-2 py-1 bg-white dark:bg-slate-900' },
    h('option', { value: 'sleeper' }, 'Sleeper'), h('option', { value: 'espn' }, 'ESPN'));
  const leagueId = h('input', { id: 'f-league', class: 'border rounded px-2 py-1 w-56 bg-white dark:bg-slate-900', inputmode: 'numeric', placeholder: 'League ID', autocomplete: 'off' });
  const season = h('input', { id: 'f-season', class: 'border rounded px-2 py-1 w-24 bg-white dark:bg-slate-900', inputmode: 'numeric', value: String(seasonNow()) });
  const priv = h('input', { id: 'f-private', type: 'checkbox' });
  // cookie fields: password-type so they aren't shown or saved by the browser's form memory, cleared after each sync
  const s2 = h('input', { id: 'f-s2', type: 'password', class: 'border rounded px-2 py-1 w-full bg-white dark:bg-slate-900', autocomplete: 'off', placeholder: 'espn_s2' });
  const swid = h('input', { id: 'f-swid', type: 'password', class: 'border rounded px-2 py-1 w-full bg-white dark:bg-slate-900', autocomplete: 'off', placeholder: 'SWID {...}' });
  const espnBox = h('div', { class: 'hidden mt-3 space-y-2 text-sm' },
    h('label', { class: 'flex items-center gap-2' }, priv, 'Private league (needs your ESPN cookies)'),
    h('div', { id: 'cookie-box', class: 'hidden space-y-2' }, s2, swid,
      h('p', { class: 'text-xs text-slate-500 dark:text-slate-400' }, 'Used for this one sync and then cleared. They are never saved on this device or sent anywhere but ESPN, through the site\'s proxy.')));
  platform.addEventListener('change', () => { espnBox.classList.toggle('hidden', platform.value !== 'espn'); season.closest('label').classList.toggle('hidden', platform.value !== 'espn'); });
  priv.addEventListener('change', () => espnBox.querySelector('#cookie-box').classList.toggle('hidden', !priv.checked));

  async function doSync() {
    status.textContent = 'Syncing…'; status.className = 'mt-3 text-sm';
    const creds = platform.value === 'espn' && priv.checked ? { espn_s2: s2.value.trim(), swid: swid.value.trim() } : null;
    s2.value = ''; swid.value = '';   // gone from the page as soon as they're read
    try {
      const index = await playersIndex();
      const { state, warnings, check } = await readLeague({ platform: platform.value, leagueId: leagueId.value, season: parseInt(season.value, 10), creds, index });
      setPill(state);
      status.textContent = check.ok ? '' : 'Synced, but some checks failed (below).';
      out.replaceChildren(summary(state, warnings, check));
      el.querySelector('#league-dash')?.remove();
      if (check.errors.length === 0) renderDash(el);
    } catch (e) {
      const was = load()?.state;   // nothing is saved from a failed sync, so the league already here stays on the page: say how old it is
      status.textContent = `${e.message || String(e)}${was ? ` Showing the league saved ${timeText(was.syncedAt)}.` : ''}`; status.className = 'mt-3 text-sm text-red-600';
    }
  }

  el.append(
    h('h2', { class: 'text-xl font-semibold mb-1' }, 'League'),
    h('p', { class: 'text-sm text-slate-600 dark:text-slate-300' }, 'Sync a redraft or keeper league to see its standings, playoff odds and lineups.'),
    h('form', { class: 'mt-4 flex flex-wrap items-end gap-3 text-sm', onsubmit: e => { e.preventDefault(); doSync(); } },
      h('label', { class: 'flex flex-col gap-1' }, 'Platform', platform),
      h('label', { class: 'flex flex-col gap-1' }, 'League ID', leagueId),
      h('label', { class: 'flex flex-col gap-1 hidden' }, 'Season', season),
      h('button', { type: 'submit', class: `rounded ${ACC} px-3 py-1.5` }, 'Sync')),
    espnBox, status, out);

  if (stored) {
    out.append(summary(stored.state, stored.state.warnings || [], { errors: [], missing: [], ok: true }));
    platform.value = stored.state.platform === 'espn' ? 'espn' : 'sleeper';
    platform.dispatchEvent(new Event('change'));
    leagueId.value = stored.state.leagueId;
    season.value = String(stored.state.season);
    renderDash(el);
    // an old Sleeper league (over 6 hours, or a game has kicked off since) re-syncs by itself; ESPN may need cookies, so it asks
    schedule(stored.state.season).then(clock => {
      if (!el.isConnected || !isOld(stored, clock) || leagueId.value !== stored.state.leagueId) return;   // or you've started typing another league
      if (stored.state.platform === 'sleeper') doSync();
      else status.textContent = `This league was last synced ${timeText(stored.state.syncedAt)}. Sync again to refresh it.`;
    });
  }
}
