// The draft guide, on the Pre-Season tab beside the full board: targets, avoids, each position by itself, who should be
// there at each of your picks, what changed since the last weekly edition, and one page to print. (owner, Dec 30 2026: "i want targets,
// busts, and late round dart throws"; "an evolving draft guide over the summer"). The late dart throws are switched off since Jan 1 2027 (engines/preseason.js lateList).
// Nothing is worked out here. Calls, odds and lists: engines/preseason.js and editions.js. My picks and the sheet: engines/plan.js. How the calls
// have done: data/preseason_model.json. What each part of the draft has bought: data/preseason/positions.json, copied out of two filed lab runs.
import { h } from './dom.js?v=f1d33c6b';
import { tiers, QB_TE, TARGET_ROUNDS, fitFor, expectedPpw, PICKED_AGAIN as PA, lateList } from '../engines/preseason.js?v=99d3a025';
import { myPicks, sheet, SHEET } from '../engines/plan.js?v=3240b184';
import { boardGrid } from '../engines/draft.js?v=3b809aef';
import { editionFor, editionLog, closeCalls, words, nextDay } from '../engines/editions.js?v=51256a8b';

const TABS = [['target', 'Targets'], ['avoid', 'Avoids'], ['dart', 'Late round'], ['pos', 'Positions'], ['picks', 'My picks'], ['news', 'What changed'], ['sheet', 'Print']];
const NAME = { QB: ['Quarterbacks', 'quarterback'], RB: ['Running backs', 'running back'], WR: ['Receivers', 'receiver'], TE: ['Tight ends', 'tight end'] };
const ON = { target: ['● ', 'Target', 'up'], avoid: ['▼ ', 'Avoid', 'dn'], dart: ['', 'Late round', ''] };
/** The model's eleven signals in a reader's words (scripts/preseason/fit_model.py names them). */
export const SIGNAL = { expert: 'Experts rank him above his ADP', targets: 'Big share of his team’s targets', hands: 'High catch rate', moved: 'On a new team', finish: 'Finished last season hot', prime: 'In years 3 to 5', td_rate: 'High touchdown rate last year', missed: 'Missed games last year', rushing: 'Lots of rushing points', chains: 'Many first downs per route', receiving: 'Lots of receiving work' };
const TIERED = { QB: 18, RB: 40, WR: 40, TE: 18 };   // display: names in a position's tier list (hand-set, no source: docs/reports/preseason-model.md, "The guide page"). Tiers are cut among as many as the sheet prints (plan.js SHEET)
const SPOT_KEY = 'rtc_guide_spot';
const G = { tab: 'target', pos: 'QB', spot: null, open: new Set(), shut: new Set() };  // what's open, kept while the page is

const pc = x => `${Math.round(100 * x)}%`, odds = x => (x >= 0.995 ? '99%+' : x < 0.005 ? '<1%' : pc(x));
const sg = (v, d = 1) => { const a = Math.abs(v).toFixed(d); return Number(a) === 0 ? a : `${v > 0 ? '+' : '−'}${a}`; };
const day = (d, long) => new Date(`${d}T12:00`).toLocaleDateString('en-US', { weekday: long ? 'long' : undefined, month: 'long', day: 'numeric' });
const cap = s => s[0].toUpperCase() + s.slice(1);
const B = t => h('strong', {}, t);
const mark = (pos, small) => h('span', { class: `gd-mk${small ? ' s' : ''}`, style: `--c:var(--gd-${pos})`, 'aria-hidden': small ? null : 'true' }, pos);
const inj = r => (r.inj || r.out ? [' ', h('span', { class: 'gd-pl dn', 'data-inj': '1' }, r.inj || 'out Week 1')] : []);
const card = (title, ...kids) => h('section', { class: 'gd-card' }, title ? h('h3', {}, title) : null, ...kids);
const say = (title, ...p) => h('section', { class: 'gd-card gd-say' }, h('h3', {}, title), h('p', {}, ...p));
const strip = (label, items, on, pick, attr) => h('div', { class: 'gd-strip', role: 'group', 'aria-label': label }, ...items.map(([k, t]) => h('button', { type: 'button', 'aria-pressed': String(k === on), [attr]: k, onclick: () => pick(k) }, t)));
/** What a set plan did against taking the best man left, in words. diff: points a week (data/preseason_model.json, plans). Under 0.15 reads "made no difference": hand-set, no source (the eleven plans' own errors run from 0.3 to 0.7, so none of them is clear of nothing). */
const did = diff => (Math.abs(diff) < 0.15 ? 'made no difference' : `${diff > 0 ? 'gained' : 'cost'} ${Math.abs(diff).toFixed(1)} points a week`);

/** x: {season, look, N, sf, ranked, lists, kept (Map id -> team), board, model, facts, totals, fmtLine, state, mine, next: () => the next draft of a keeper league,
 *  now: editions.js boardNow's answer (ranked, lists, eds and what has happened since), file: the editions file, first: the day they start, curves, settings, today, changes: () => the board's own weekly changes, toBoard} */
export function guide(x) {
  const root = h('div', { class: 'gd', 'data-guide': String(x.season) }), out = h('div', { class: 'gd-out' });
  const tabs = TABS.filter(([k]) => (k !== 'news' || !x.look) && (k !== 'pos' || x.facts) && (k !== 'dart' || lateList())); if (!tabs.some(([k]) => k === G.tab)) G.tab = 'target';
  const { N, ranked, lists, kept, facts, totals: T } = x, round = p => Math.ceil(p / N), at = p => { const n = Math.max(1, Math.round(p)), r = round(n); return `${r}.${String(n - (r - 1) * N).padStart(2, '0')}`; };
  const tier = new Map(); for (const p of QB_TE) for (const [id, t] of tiers(ranked.filter(r => r.pos === p), Math.round(SHEET[p] * N / 12))) tier.set(id, t);
  const on = k => ranked.filter(r => lists.get(r.id) === k && !kept.has(r.id)), keptOn = k => ranked.filter(r => lists.get(r.id) === k && kept.has(r.id)).length;

  // ---------- one man, on Targets, Avoids or Late round ----------
  const MAIN = { target: 'beat2', avoid: 'flop', dart: 'start' };   // what each list is sorted on
  // his three chances, a coloured square each (owner, Jan 1 2027: "turn those into 3 squares (one red, one yellow, and one green and put the percentage for each in the square)"). Whole numbers that add up to 100.
  // The line is the same both ways (owner, later that evening: "does he beat his adp by 2ppg or does a player bust their adp by 2ppg"): preseason.py FLOP, 2 points a week under what his ADP usually gets is a bust (the code says flop), 2 or more over beats it, and the middle one is everything between
  // Each colour deepens with its number (owner, the same evening: "gradients of red, yellow, and green. So targets stick out", the first of two drawings). [from, to]: pale at the one, full at the
  // other, about the 5th or 10th and the 95th of 100 men on the 2027 board's first ten rounds (hand-set, display only; close runs wider, so it stays the quiet one). LIGHT: under this depth the words on it are light in dark mode, whichever reads better
  const SHADE = { flop: [15, 37], near: [30, 80], beat2: [15, 36] }, LIGHT = { flop: 0.85, near: 0.5, beat2: 0.75 }, deep = (key, v) => Math.max(0, Math.min(1, (v - SHADE[key][0]) / (SHADE[key][1] - SHADE[key][0])));
  const SQ = [['flop', 'lo', 'Busts'], ['near', 'mid', 'Close'], ['beat2', 'hi', 'Beats']], chances = r => { const f = Math.round(100 * r.flop), b = Math.round(100 * r.beat2); return { flop: f, beat2: b, near: Math.max(0, 100 - f - b) }; };
  const END = r => (r.vs_price >= 2 ? 'beat2' : r.vs_price <= -2 ? 'flop' : 'near');     // a look-back: which of the three it was
  // what players at his position and ADP usually get a week, off the curve the call was made against: full PPR, a missed week counted as a waiver player. By his one-quarterback ADP, the only one the curves know
  const usually = r => expectedPpw(x.curves[r.pos], r.adp), pts = v => v.toFixed(1);
  function man(r, k) {
    const c = chances(r), u = usually(r), line = `usts (${pts(u - 2)} a week or less) ${c.flop}%, close to it ${c.near}%, beats it (${pts(u + 2)} or more) ${c.beat2}%`, w = Math.max(1, Math.round(r.adjAdp)), far = Math.abs(r.price - r.adjAdp) >= N - 0.01;
    const signs = (r.reasons || []).map(t => ({ t: t.replace(/\s*[▲▼]/, ''), up: t.includes('▲'), dn: t.includes('▼') })).filter(s => s.up || s.dn).slice(0, 4);
    const flip = k === 'target' ? (w === 1 ? ['Worth the ', B('first pick'), ' of the draft.'] : far ? ['Worth taking up to a round early, from about ', B(`pick ${w}`), '. We never go further than that.'] : ['Worth taking from about ', B(`pick ${w}`), '. If he climbs past that, leave him.'])
      : k === 'avoid' ? (far ? ['Wait a full round, until about ', B(`pick ${w}`), '. We never move anyone further than that.'] : ['Wait until about ', B(`pick ${w}`), '. Before that, we like others at his price a little more.']) : null;
    const did2 = x.look && Number.isFinite(r.vs_price), end = did2 && k !== 'dart' ? END(r) : null, went = did2 && k === 'dart' ? !!r.starter : null, id = `${k}:${r.id}`;
    return h('details', { class: 'gd-man', 'data-man': r.id, 'data-list': k, open: G.open.has(id) || null, ontoggle: e => { G.open[e.currentTarget.open ? 'add' : 'delete'](id); } },
      h('summary', {}, mark(r.pos, 1), h('div', { class: 'gd-nm' }, h('b', {}, r.name, ...inj(r)), h('span', { class: 'gd-q' }, k === 'dart' ? `${r.team || 'FA'}, ADP ${Math.max(1, Math.round(r.price))}` : `${r.team || 'FA'}, ADP ${Math.max(1, Math.round(r.price))}, worth ${w}`), k === 'dart' ? null : h('span', { class: 'gd-q', 'data-usual': '1' }, `ADP average ${pts(u)} a week`)),
        h('div', { class: 'gd-sq', role: 'img', 'aria-label': k === 'dart' ? `becomes a starter ${pc(r.start)}` : `b${line}` }, ...(k === 'dart' ? [h('i', { class: 'st', 'data-main': '1' }, pc(r.start))] : SQ.map(([key, cls]) => h('i', { class: `${cls}${deep(key, c[key]) < LIGHT[key] ? ' pale' : ''}`, style: `--t:${Math.round(100 * deep(key, c[key]))}%`, 'data-main': key === MAIN[k] ? '1' : null, 'data-end': key === end ? '1' : null }, `${c[key]}%`)))),
        end ? h('span', { class: `gd-went n ${end === 'beat2' ? 'gd-up' : end === 'flop' ? 'gd-dn' : ''}`, 'data-result': end }, sg(r.vs_price), h('span', { class: 'sr-only' }, ' points a week against his ADP')) : went === null ? null : h('span', { class: `gd-went ${went ? 'gd-up' : 'gd-dn'}` }, went ? '✓' : '✗', h('span', { class: 'sr-only' }, went ? ' right' : ' wrong'))),
      h('div', { class: 'gd-more' },
        h('p', { class: 'gd-q' }, `${NAME[r.pos][1][0].toUpperCase()}${NAME[r.pos][1].slice(1)}, ${[r.team || 'FA', r.rookie ? 'rookie' : r.age].filter(Boolean).join(', ')}. ADP ${at(r.price)}${k === 'dart' ? '' : `, worth ${at(w)}`}. Players at his position and ADP average ${pts(u)} points a week. B${line}.`),
        h('div', { class: 'gd-pills' }, ...(signs.length ? signs.map(s => h('span', { class: `gd-pl ${s.up ? 'up' : 'dn'}` }, `${s.up ? '▲' : '▼'} ${s.t}`)) : [h('span', { class: 'gd-q' }, 'No strong sign either way: his odds come from his ADP.')])),
        flip ? h('p', { class: 'gd-flip' }, ...flip) : null,
        !did2 ? null : h('p', { class: 'gd-flip', 'data-went': end || (went ? '1' : '0') }, end ? h('span', { class: end === 'beat2' ? 'gd-up' : end === 'flop' ? 'gd-dn' : '' }, end === 'beat2' ? 'Beat it. ' : end === 'flop' ? 'Busted. ' : 'Close. ') : h('span', { class: went ? 'gd-up' : 'gd-dn' }, went ? '✓ He became a weekly starter. ' : '✗ He didn’t become a weekly starter. '), r.gp ? `${sg(r.vs_price)} points a week against his ADP, ${r.gp} game${r.gp === 1 ? '' : 's'}.` : 'He didn’t play.')));
  }
  const men = (title, rows, k) => h('section', { class: `gd-card gd-list${x.look ? ' back' : ''}${k === 'dart' ? ' one' : ''}` }, h('div', { class: 'gd-lh' }, h('h3', {}, title), rows.length ? h('div', { class: 'gd-sqh', 'data-key': '1', 'aria-hidden': 'true' }, ...(k === 'dart' ? [h('span', {}, 'Becomes a starter')] : SQ.map(([key, , t]) => h('span', { class: key === MAIN[k] ? 'on' : null }, t)))) : null), ...(rows.length ? rows.map(r => man(r, k)) : [h('p', { class: 'gd-q' }, 'Nobody.')]));
  const H = (t, ...more) => h('h3', { class: 'gd-sec' }, t, ...more);
  const byRounds = k => { const rows = on(k).sort((a, b) => (k === 'target' ? b.beat2 - a.beat2 : b.flop - a.flop)), early = r => round(r.price) <= 5, n = keptOn(k);
    return [h('div', { class: 'gd-lists' }, men('Rounds 1 to 5', rows.filter(early), k), men(`Rounds 6 to ${TARGET_ROUNDS}`, rows.filter(r => !early(r)), k)), n ? h('p', { class: 'gd-q', 'data-kept-note': '1' }, `${n} more ${n === 1 ? 'is' : 'are'} kept in your league.`) : null]; };
  const PAs = `${PA.from} to ${PA.to}`, again = (l, k) => pc(PA[l][k] / PA[l].n);

  // ---------- your picks: the synced league's own when it has them, else a spot in a snake draft ----------
  const kd = x.settings.starterSlots.filter(s => ['K', 'DST'].includes(s.slot)).reduce((a, s) => a + s.count, 0);
  function league() {
    const s = x.state; if (!s || s.draftType === 'auction' || !x.mine) return null;
    const cur = s.season === x.season, plan = cur ? null : x.next(); if (!cur && plan?.season !== x.season) return null;
    const { grid } = boardGrid({ rounds: s.draft.rounds || 15, numTeams: N, slotToTeam: cur ? s.draft.slotToTeam : plan.slotToTeam, picks: cur ? s.draft.picks.filter(p => p.isKeeper) : [], planned: cur ? [] : plan.kept,
      traded: (s.tradedPicks || []).filter(t => t.season === x.season), order: s.draft.order, reversalRound: s.draft.reversalRound });
    const all = grid.flat(), used = new Set(all.filter(c => c.keeper || c.planned).map(c => c.pickNo)), cells = all.filter(c => c.ownerId === x.mine && !used.has(c.pickNo)).map(c => ({ round: c.round, no: c.pickNo }));
    return cells.length ? { cells, used, set: cur || plan.orderSet } : null;
  }
  const own = league(), rounds = Math.max(1, (x.state?.draft?.rounds || 15) - kd);
  const saved = () => { try { const n = Number(localStorage.getItem(SPOT_KEY)); return Number.isInteger(n) && n >= 1 && n <= N ? n : null; } catch { return null; } };
  const spot = () => (G.spot === 'own' && own ? 'own' : Number.isInteger(G.spot) && G.spot <= N ? G.spot : own ? 'own' : saved() || Math.min(N, 5));
  const free = ranked.filter(r => !kept.has(r.id));
  const picksFor = s => (s === 'own' ? myPicks(free, lists, { numTeams: N, cells: own.cells.filter(c => c.round <= rounds), used: own.used }) : myPicks(free, lists, { spot: s, numTeams: N, rounds, order: x.state?.draft?.order === 'linear' ? 'linear' : 'snake', reversalRound: x.state?.draft?.reversalRound || 0 }));
  const spots = then => h('div', { class: 'gd-spots', role: 'group', 'aria-label': 'Your spot' }, own ? h('button', { type: 'button', class: 'own', 'data-spot': 'own', 'aria-pressed': String(spot() === 'own'), onclick: () => { G.spot = 'own'; then(); } }, 'My league') : null,
    ...Array.from({ length: N }, (_, i) => h('button', { type: 'button', 'data-spot': String(i + 1), 'aria-pressed': String(spot() === i + 1), onclick: () => { G.spot = i + 1; try { localStorage.setItem(SPOT_KEY, String(i + 1)); } catch { /* not remembered */ } then(); } }, String(i + 1))));

  function pick(p) {
    const nm = q => h('span', {}, h('b', {}, q.r.name), ` (${q.r.pos})`, ...inj(q.r)), list = (a, f) => a.flatMap((q, i) => [i ? ', ' : '', f(q)]), top = p.cost.length ? Math.max(...p.cost.map(c => c.lost)) : 0;
    const line = (key, ...kids) => h('p', { class: 'gd-sub', 'data-line': key }, ...kids);
    const id = `r${p.round}${p.nth ? `.${p.nth}` : ''}`, tg = p.there.filter(q => lists.get(q.r.id) === 'target'), rest = p.there.filter(q => !tg.includes(q) && lists.get(q.r.id) !== 'avoid'), best = [...new Set([p.there[0], ...tg, ...rest].filter(Boolean))].slice(0, 3), few = p.there.filter(q => best.includes(q));
    const inside = [[p.slip, p.over.slip, 'who may slip to you'], [p.leave, p.over.leave, 'to leave']].map(([a, m, t]) => [a.length + m, t]).filter(a => a[0]).map(([n, t]) => `${n} ${t}`);
    const and = m => (m ? ` and ${m} more` : '');
    return h('details', { class: 'gd-card gd-rd', 'data-round': String(p.round), 'data-no': String(p.no), open: (G.open.has(id) || (p.round <= 3 && !G.shut.has(id))) || null, ontoggle: e => { const o = e.currentTarget.open; G.open[o ? 'add' : 'delete'](id); G.shut[o ? 'delete' : 'add'](id); } },
      h('summary', {}, h('div', { class: 'gd-pkh' }, h('h3', {}, `Round ${p.round}, pick ${p.no}`), h('span', { class: 'gd-q' }, p.next ? `you pick again at ${p.next}` : 'your last pick')),
        h('p', { class: 'gd-few', 'data-few': '1' }, ...few.flatMap((q, i) => [i ? ', ' : '', h('span', { class: lists.get(q.r.id) === 'target' ? 'gd-tg' : '' }, `${lists.get(q.r.id) === 'target' ? '● ' : ''}${q.r.name}`), ` ${odds(q.now)}`, ...inj(q.r)]), p.there.length > few.length ? ` and ${p.there.length - few.length} more` : '', inside.length ? h('span', { class: 'gd-in', 'data-inside': '1' }, `Also: ${inside.join(', ')}`) : null)),
      h('div', { class: 'gd-pr hd' }, h('span', {}), h('span', {}, 'Should be there'), h('span', { class: 'c' }, 'Our call'), h('span', {}, 'This pick'), h('span', { class: 'r' }, p.next ? 'Next' : '')),
      ...p.there.map(q => { const l = lists.get(q.r.id); return h('div', { class: 'gd-pr', 'data-there': q.r.id }, mark(q.r.pos, 1), h('div', { class: 'n' }, q.r.name, ...inj(q.r), h('small', {}, `about pick ${Math.max(1, Math.round(q.r.price))}`)),
        h('span', { class: `gd-tag ${l ? ON[l][2] : 'none'}` }, l ? ON[l][1] : 'Fair'), h('div', { class: 'gd-od' }, h('b', {}, odds(q.now)), h('i', { 'aria-hidden': 'true' }, h('u', { style: `width:${q.now * 100}%` }))), h('span', { class: 'r' }, q.then === null ? '' : odds(q.then))); }),
      p.slip.length ? line('slip', 'Take him if he slips to you: ', ...list(p.slip, q => h('span', {}, nm(q), ` ${pc(q.now)}`)), and(p.over.slip)) : null,
      p.wait.length ? line('wait', 'Targets worth this pick who can wait a round: ', ...list(p.wait, nm)) : null,
      p.more ? line('more', `And ${p.more} more ${p.more === 1 ? 'target' : 'targets'} should be there.`) : null,
      p.leave.length ? line('leave', 'Let someone else take: ', ...list(p.leave, nm), and(p.over.leave)) : null,
      p.hurt.length ? line('hurt', 'Out for Week 1, so not in the list: ', ...list(p.hurt, q => h('span', {}, h('b', {}, q.r.name), ` (${q.r.pos})`)), and(p.over.hurt)) : null,
      p.cost.length ? h('div', { class: 'gd-sub' }, `Points a week you give up by waiting until pick ${p.next}`, h('div', { class: 'gd-wc' }, ...p.cost.map(w => h('span', { class: w.lost === top ? 'hot' : '' }, w.pos, h('b', {}, Math.max(0, w.lost).toFixed(1)))))) : null);
  }

  // ---------- the tabs ----------
  const V = {
    target: () => [say('Players we like more than their ADP', 'Players drafted at each spot average so many points a week. Green is his chance of beating that by 2 or more, yellow of landing within 2, and red of a bust, 2 or more under. Our targets beat it by 2 or more ', B(again('target', 'by2')), ` of the time in ${PAs} (${PA.target.n} players) and busted ${again('target', 'bust')}, in a test that picked each season’s signals without seeing it. For everyone in rounds 1 to ${TARGET_ROUNDS} it was ${again('all', 'by2')} and ${again('all', 'bust')}. Use them to choose between players close in ADP, not to jump around the board: in simulated drafts of ${PA.order.seasons} past seasons a team that followed our order all the way did about as well as one that followed ADP. Points are full PPR.`), ...byRounds('target')],
    avoid: () => [say('Players we like less than their ADP', 'Red is his chance of a bust, 2 or more points a week under the average for his ADP; green of beating it by 2 or more. These busted ', B(again('avoid', 'bust')), ` of the time in ${PAs} (${PA.avoid.n} players) and beat it by 2 or more ${again('avoid', 'by2')}, in a test that picked each season’s signals without seeing it. For everyone in rounds 1 to ${TARGET_ROUNDS} it was ${again('all', 'bust')} and ${again('all', 'by2')}, so the gap is small and could be luck.`,
      ' We tried to build a separate bust list from age, injuries, workload and touchdowns, and it did no better than this one.'), ...byRounds('avoid')],
    dart: () => [say('Dart throws for the last rounds', B('No proven edge here.'), ` ${pc(T.rate.dart)} of our late picks became starters, against ${pc(T.dart.byAdp / (T.dart.n || 1))} for simply taking the next player in draft order. We’ve tried four ways to beat that and none did. Use this as a list of names, not a ranking, and drop these players first when a better free agent shows up.`),
      h('div', { class: 'gd-lists' }, ...QB_TE.map(p => men(NAME[p][0], on('dart').filter(r => r.pos === p).sort((a, b) => b.start - a.start), 'dart')))],
    pos: () => position(G.pos),
    picks: () => { const s = spot(), P = picksFor(s), first = P.findIndex(p => p.late), seen = {}; P.forEach(p => { p.nth = seen[p.round] || 0; seen[p.round] = p.nth + 1; });
      return [say('Who should be there at each of your picks', '“This pick” is the chance, before the draft starts, that he lasts to it. “Next” is the same for your pick after it. Once you’re drafting, the Draft tab has the live ones. A round names five players at most, and two at a position unless more are targets. ', B('This isn’t a script.'), ' We tested set plans, such as backs first or waiting on a quarterback, and none was clearly better than taking the best player left.'),
        x.state?.draftType === 'auction' ? h('p', { class: 'gd-q', 'data-auction': '1' }, 'Your league drafts by auction. This is for a snake draft: the Draft tab has your prices.') : null,
        card('Your spot', spots(() => go('picks')), s === 'own' ? h('p', { class: 'gd-q', 'data-own': '1' }, `Your own picks${own.used.size ? `, with ${own.used.size} keepers off the board` : ''}${own.set ? '' : '. No draft order is set yet, so this goes by last season’s record'}.`) : null),
        s !== 'own' && kept.size ? h('p', { class: 'gd-q', 'data-kept-note': '1' }, `The ${kept.size} players your league keeps are left out, but the picks they use up aren’t. My league counts both.`) : null,
        h('div', { class: 'gd-pks' }, ...P.flatMap((p, i) => [i === first ? h('p', { class: 'gd-q gd-late', 'data-late': '1' }, B('From here on ADP is as good a guide as any'), ', ours included (tested on picks 121 to 200 of 12-team drafts). Take the next name you like, and drop him first when a better free agent shows up.') : null, pick(p)].filter(Boolean))), kd ? h('p', { class: 'gd-q' }, `Your last ${kd === 1 ? 'pick is' : `${kd} picks are`} left for a kicker or a defense.`) : null]; },
    news: () => (x.now.eds.length ? news() : [say(x.first && x.today >= x.first ? 'The first weekly update is on its way' : x.first ? `The first weekly update comes ${day(x.first, 1)}` : 'Weekly updates start in the middle of July', 'From the middle of July the lists change once a week, every Saturday, and one last time the day before the season. Every change stays here with its date and reason. Until then the lists move every morning with ADP.'), x.changes(), summer()]),
    sheet: () => { const S = sheet(ranked.filter(r => !kept.has(r.id)), lists, tier, N), cut = (p, a, b) => { const rows = S[p].slice(a, b); return rows.length ? [h('h4', {}, `${NAME[p][0]}${a ? ', continued' : ''}`), ...rows.map((r, i) => h('div', { class: `gd-sr ${r.list}${r.line && i ? ' nt' : ''}`, 'data-sheet': r.r.id }, h('span', {}, String(r.n)), h('span', {}, `${r.list && r.list !== 'dart' ? ON[r.list][0] : ''}${r.r.name}${r.r.inj || r.r.out ? ` (${r.r.inj || 'out'})` : ''}`), h('span', {}, String(Math.max(1, Math.round(r.r.price))))))] : []; };
      const col = Math.ceil(Math.max(S.RB.length, S.WR.length) * 2 / 3);
      return [h('div', { class: 'gd-nopr' }, say('One page for draft day', 'Cross names off as they go. A line starts a new tier. Your picks come from My picks.'), h('button', { type: 'button', class: 'gd-go', 'data-print': '1', onclick: () => window.print() }, 'Print this page')),
        h('div', { class: 'gd-sheet', 'data-sheet-page': '1' }, h('h2', {}, `Draft sheet ${x.season}`), h('p', { class: 'sq' }, `${x.fmtLine}. In our order, with the pick he usually goes at. ● is a target, ▼ is an avoid, and a line starts a new tier. ADP from ${x.priced}.`),
          h('div', { class: 'gd-cols' }, h('div', {}, ...cut('QB', 0, 99), ...cut('TE', 0, 99)), h('div', {}, ...cut('RB', 0, col)), h('div', {}, ...cut('WR', 0, col)), h('div', {}, ...cut('WR', col, 199), ...cut('RB', col, 199))),
          h('div', { class: 'gd-mine' }, ...picksFor(spot()).map(p => h('div', {}, h('b', {}, `Rd ${p.round}`), ` pick ${p.no}`))))]; },
  };

  // ---------- one position by itself ----------
  function position(p) {
    const F = facts.pos[p], b = F.parts, plan = k => Object.values(x.model.plans).map(P => P.find(q => q.key === k)?.diff ?? 0), W = v => v.toFixed(1), shapes = ['a 12-team league', 'a 10-team one with half a point a catch and three flex spots'];
    const tested = k => { const [a, c] = plan(k), [u, v] = [did(a), did(c)]; return u === v ? `${u} in ${shapes[0]} or ${shapes[1]}` : `${u} in ${shapes[0]} and ${v} in ${shapes[1]}`; };
    const words1 = { QB: [B('The first few stand apart, then it flattens.'), ` Rounds 1 and 2 bought ${W(b[0].ppw)} points a week over a waiver quarterback. Rounds 3 and 4 bought ${W(b[1].ppw)} and rounds 5 to 7 bought ${W(b[2].ppw)}. In our draft tests, waiting for round 6 ${tested('qb6')}.`],
      RB: [B('The most points early, and the most busts.'), ` Backs from rounds 1 and 2 gave ${W(b[0].ppw)} points a week over a waiver back, but ${b[0].flop}% of them were busts, the most of any position. Late ones rarely pay: ${b[4].starter}% became weekly starters. In our draft tests, one back in round 1 and no more until round 6 ${tested('hero_rb')}. Both are too small to be sure of.`],
      WR: [B('The steadiest early pick.'), ` ${b[0].starter}% of receivers from rounds 1 and 2 were weekly starters, against ${facts.pos.RB.parts[0].starter}% of backs. ${b[2].starter}% of those from rounds 5 to 7 still were. But in our draft tests, taking one in each of rounds 1 to 3 ${tested('wr3')}.`],
      TE: [B('The middle buys little extra.'), ` Rounds 5 to 7 bought ${W(b[2].ppw)} points a week over a waiver tight end, and rounds 8 to 10 bought ${W(b[3].ppw)}. In our draft tests, planning on one in round 6 ${tested('te6')}. Waiting until round 10 ${tested('te10')}.`] }[p];
    const mx = Math.max(...QB_TE.flatMap(q => facts.pos[q].parts.map(r => r.ppw))), C = F.calls, share = (a, n) => Math.round(100 * a / n), row = (t, v, cls = '') => h('div', { class: 'gd-ln' }, h('span', { class: cls }, t), h('span', {}, v));
    const weight = Object.entries(fitFor(x.model.models, x.season).w[p]).map(([k, u]) => { const v = u.slice(0, lateList() ? 3 : 2), i = v.reduce((m, y, j) => (Math.abs(y) > Math.abs(v[m]) ? j : m), 0); return [k, v[i], i]; }).sort((a, c) => Math.abs(c[1]) - Math.abs(a[1])).slice(0, 5);
    const short = (title, k, head, f) => { const rows = on(k).filter(r => r.pos === p).sort((a, c) => a.price - c.price); return card(title, h('div', { class: 'gd-l3 hd' }, h('span', {}), h('span', {}, 'ADP'), h('span', {}, head)), ...(rows.length ? rows.map(r => h('div', { class: 'gd-l3', 'data-short': r.id }, h('span', {}, r.name, ...inj(r)), h('span', {}, String(Math.max(1, Math.round(r.price)))), h('span', {}, pc(f(r))))) : [h('p', {}, 'None this year.')])); };
    let t = 0; const list = [];
    for (const r of ranked.filter(q => q.pos === p && !kept.has(q.id)).slice(0, TIERED[p])) { const l = lists.get(r.id); if (tier.get(r.id) !== t) { t = tier.get(r.id); list.push(h('div', { class: 'gd-tn' }, `Tier ${t}`)); }
      list.push(h('div', { class: 'gd-tp' }, h('span', { class: l === 'target' ? 'gd-tg' : l === 'avoid' ? 'gd-dn' : '' }, `${l && l !== 'dart' ? ON[l][0] : ''}${r.name}`, ...inj(r)), h('span', {}, String(Math.max(1, Math.round(r.price)))))); }
    return [strip('Position', QB_TE.map(q => [q, q]), p, q => { G.pos = q; go('pos'); }, 'data-gpos'), say(NAME[p][0], ...words1),
      card('What each part of the draft has bought', h('p', {}, `Points a week over a waiver ${NAME[p][1]}, ${facts.from} to ${facts.to}. 12 teams, PPR, one quarterback.`),
        h('div', { class: 'gd-bars' }, ...b.flatMap(q => [h('span', { class: 'lb' }, cap(q.part)), h('span', { class: 'bk' }, h('i', { 'aria-hidden': 'true', style: `width:${Math.max(0, q.ppw) / mx * 82}%` }), h('b', {}, sg(q.ppw)))])),
        h('table', { class: 'gd-tb part' }, h('thead', {}, h('tr', {}, h('th', {}, h('span', { class: 'sr-only' }, 'Part of the draft')), ...['Weekly starter', `Top ${p === 'QB' || p === 'TE' ? 5 : 12}`, 'Busts', 'Missed 4+ games'].map(c => h('th', {}, c)))), h('tbody', {}, ...b.map(q => h('tr', {}, h('th', { scope: 'row' }, cap(q.part)), ...[q.starter, q.top, q.flop, q.missed].map(v => h('td', {}, `${v}%`))))))),
      h('div', { class: 'gd-two' }, card('What waiting two rounds costs', ...F.wait.map(w => row(`From pick ${w[0]}`, `${W(w[1])} points a week`))),
        card('Why early ones bust', h('p', {}, B(`${F.flops.pct}%`), ` of those from rounds 1 to 5 were busts (${F.flops.n} of ${F.flops.of}). ${F.flops.missed}% of the busts missed 4 or more games. The other ${100 - F.flops.missed}% played and scored too little.`)),
        card('How our calls have done', h('p', {}, 'Targets beat their ADP by 2 or more points a week ', B(`${C.target2} of ${C.targets}`), ` times (${share(C.target2, C.targets)}%; everyone in rounds 1 to 10, ${share(C.typical2, C.everyone)}%). Avoids busted `, B(`${C.avoidBust} of ${C.avoids}`), ` (${share(C.avoidBust, C.avoids)}%; everyone, ${share(C.typicalBust, C.everyone)}%). ${p === 'TE' ? 'That is too few to tell if our tight end calls work. ' : ''}No position’s calls are clearly better or worse than the others’. Most of these seasons helped pick our signals. Tested more strictly, with all positions together, targets beat it by 2 or more ${again('target', 'by2')} of the time and avoids busted ${again('avoid', 'bust')}.`)),
        card('What moves our calls most', ...weight.map(k => row(`${k[1] > 0 ? '▲' : '▼'} ${SIGNAL[k[0]] || k[0]}`, ['rounds 1-5', 'rounds 6-10', 'round 11 on'][k[2]])))),
      h('div', { class: 'gd-two' }, short('Targets', 'target', 'Beats', r => r.beat2), short('Avoids', 'avoid', 'Busts', r => r.flop), ...(lateList() ? [short('Late round', 'dart', 'Starts', r => r.start)] : [])),
      card('Tiers', h('p', {}, 'A new tier starts where the points drop. In our draft tests, picking by tiers did no better than taking the next player in order. ', h('span', { class: 'gd-tg' }, '● Target'), '  ', h('span', { class: 'gd-dn' }, '▼ Avoid')), h('div', { class: `gd-tiers ${p === 'QB' || p === 'TE' ? 'two' : ''}` }, ...list))];
  }

  // ---------- the weekly editions ----------
  function news() {
    const all = x.now.eds.map(e => editionFor(e, x.curves, x.settings)), log = editionLog(x.now.eds, x.curves, x.settings), nx = nextDay(x.file, x.today), coming = nx && nx <= x.today, cc = closeCalls(all[all.length - 1]), S = x.now.since;
    const cls = c => (c.list === 'dart' ? '' : (c.list === 'target') === c.joined ? 'up' : 'dn'), line = (r, badge, k, why) => h('div', { class: 'gd-row' }, mark(r.pos, 1), h('div', { class: 'gd-nm' }, h('div', { class: 'gd-hd' }, h('b', {}, r.name), badge ? h('span', { class: `gd-pl ${k}` }, badge) : null), h('span', { class: 'gd-q' }, why)));
    const edition = l => [H(day(l.due), h('span', { class: 'gd-q' }, ` update ${l.no}${l.first ? ', the first of the summer' : ''}`)), h('div', { 'data-edition': String(l.no) }, ...(l.first ? [h('p', { class: 'gd-q' }, `${lateList() ? `${l.sizes[0]} targets, ${l.sizes[1]} avoids and ${l.sizes[2]} late-round names` : `${l.sizes[0]} targets and ${l.sizes[1]} avoids`} to start from.`)] : l.changes.length ? l.changes.map(c => { const w = words(c); return line(c, w.head, cls(c), w.why); }) : [h('p', { class: 'gd-q' }, 'Nobody joined or left a list.')]))];
    const li = rows => (rows.length ? rows.map(r => h('div', { class: 'gd-ln' }, h('span', {}, r.name), h('span', {}, `${r.pos}, pick ${Math.max(1, Math.round(r.price))}`))) : [h('p', {}, 'Nobody.')]), TEAM = t => t || 'no team';
    const since = [...S.out.map(r => line(r, r.inj, 'dn', r.list ? 'Off his list at once.' : 'Hurt or suspended since the update.')), ...S.gone.map(r => line(r, 'Gone', 'dn', 'Nobody drafts him any more.')), ...S.team.map(r => line(r, 'New team', '', `From ${TEAM(r.fromTeam)} to ${TEAM(r.team)}.`)), ...S.moved.map(r => line(r, r.price < r.from ? 'Going earlier' : 'Going later', r.price < r.from ? 'up' : 'dn', `From pick ${Math.round(r.from)} to ${Math.round(r.price)}.`)), ...S.fresh.map(r => line(r, 'New', '', `Now drafted, about pick ${Math.round(r.price)}. We have no call on him until the next update.`))];
    return [say(`Updated ${day(log[0].due, 1)}.${coming ? ' The next update is on its way.' : nx ? ` Next update ${day(nx, 1)}.` : ' That was the last one.'}`, nx ? 'From the middle of July the lists change once a week, every Saturday, and one last time the day before the season. ADP, injuries and team changes update every morning. Every change stays here with its date and reason. ' : 'The season is here, so the lists stay as they are. Every change of the summer is here with its date and reason.', nx ? B('Lists this early are untested.') : null, nx ? ' Our record is of the lists on the day before the season.' : null),
      since.length ? H('Since the update') : null, since.length ? h('div', { 'data-since': '1' }, ...since) : null, ...edition(log[0]),
      H('Close calls'), h('div', { class: 'gd-two', 'data-close': '1' }, card('Barely a target', ...li(cc.target.on)), card('Almost a target', ...li(cc.target.off)), card('Barely an avoid', ...li(cc.avoid.on)), card('Almost an avoid', ...li(cc.avoid.off))),
      h('p', { class: 'gd-q' }, 'About 1 in 6 of the names in these boxes switched sides the next week, over seven summers of expert ranks.'), ...log.slice(1).flatMap(edition), summer()];
  }
  function summer() {
    const s = facts?.summer; if (!s) return null;
    return card('Summer moves mean something', h('p', {}, `In each of the seven summers from ${s.from} to ${s.to}, the more the experts raised a player between June and kickoff, the better he tended to do against his ADP.`),
      h('table', { class: 'gd-tb' }, h('thead', {}, h('tr', {}, ...['His place at his position', 'Players', 'Beat his ADP', 'Busts'].map(t => h('th', {}, t)))), h('tbody', {}, ...[['up', '▲ Up a third or more'], ['mid', 'In between'], ['down', '▼ Down a quarter or more']].map(([k, t]) => h('tr', {}, h('th', { scope: 'row' }, t), h('td', {}, s[k].n.toLocaleString('en-US')), h('td', {}, `${Math.round(s[k].beat)}%`), h('td', {}, `${Math.round(s[k].flop)}%`))))),
      h('p', { class: 'gd-q' }, 'Here beating his ADP means by any amount. That is the whole summer’s move, read at kickoff. We haven’t tested a move partway through, so in July treat it as a hint.'));
  }

  let bar;
  function go(k) {
    G.tab = k; const b = strip('Draft guide', tabs, k, go, 'data-gtab'); if (bar) bar.replaceWith(b); bar = b; out.replaceChildren(...V[k]().flat().filter(Boolean));
    const o = b.querySelector('[aria-pressed="true"]'); if (o) b.scrollLeft = o.offsetLeft - b.offsetLeft - 40;
  }
  root.append(h('div', { class: 'gd-top' }, h('div', {}, h('h2', {}, `Draft guide ${x.season}${x.look ? ', looking back' : ''}`), h('p', { class: 'gd-q' }, `${x.fmtLine}. ADP from ${x.priced}.`))));
  bar = h('div', {}); root.append(bar, out, h('p', { class: 'gd-q gd-nopr gd-foot' }, 'How the calls did season by season, and every player: ', h('button', { type: 'button', class: 'gd-link', onclick: x.toBoard }, 'Full board'), '.'));
  go(G.tab); requestAnimationFrame(() => { const o = bar.querySelector('[aria-pressed="true"]'); if (o) bar.scrollLeft = o.offsetLeft - bar.offsetLeft - 40; });
  return root;
}
