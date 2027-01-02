// The draft guide's weekly editions (data/preseason/editions/{season}.json, scripts/preseason/editions.py): who joined and
// left each list, when and why; who is close to a line; what has happened since the last one came out. Prices are this
// morning's; calls, odds and lists are the latest edition's. An edition is never worked out again: only the league it is
// read for (its size, one quarterback or two) can change what its lists say. So the lists stand still between editions
// (listsNow: only a man who is out or gone comes off), and a price that moves meanwhile is news beside them (sinceEdition),
// not a new list. withEdition is for the big table, which is sorted by today's prices; never cut lists from it.
import { rankBoard, draftLists, canList, QB_TE, TARGET_ROUNDS } from './preseason.js?v=99d3a025';

// Judgement, all six, set against the summers of 2020 to 2026 with each week's expert ranks and the prices of kickoff (no summer's
// weekly prices are kept anywhere free, so a real summer moves more than that)
export const PICKS = 1;           // a price that moved less than this is said to the decimal, with his place by price
export const LEAST = [1e-4, .1];  // a thing is named if it moved him by more than this (points a week, or the share the odds are in: under it is rounding), and after the first only if it did a tenth of what the first did
export const CLOSE = 0.10;        // points a week from a list's line: near enough to name
export const CLOSE_MAX = 3;       // names shown a side, a list. Of those shown, about 1 in 6 changed sides the next week
export const JUMP = 0.2;          // since the edition: a price that moved a fifth, up or down...
export const JUMP_PICKS = 3;      // ...and at least this many picks

const obj = (fields, row) => Object.fromEntries(fields.map((f, i) => [f, row[i]]));
/** The file as the page uses it: each edition's players as objects, reasons in words, undefined where there is no odds. */
export function readEditions(file) {
  if (!file?.editions) return [];
  return file.editions.map(e => ({ ...e, players: e.p.map(r => { const o = obj(file.fields, r); o.reasons = (o.reasons || []).map(i => file.words[i]); if (typeof o.beat !== 'number') { delete o.beat; delete o.beat2; } if (!o.inj) delete o.inj; return o; }) }));
}

/** The next edition's day ('YYYY-MM-DD'), or null after the last. One that was due today or in the LATE days before and isn't out yet is still the next: it is on its way. */
const LATE = 3;   // days; display only, no source
export const nextDay = (file, today) => { if (!file?.dates) return null; const t = new Date(`${today}T12:00Z`), from = new Date(t - LATE * 864e5).toISOString().slice(0, 10), last = file.editions.reduce((a, e) => (e.due > a ? e.due : a), ''); return file.dates.find(d => d > last && (d > today || d >= from)) || null; };

const roundsOf = (price, N) => { const r = Math.ceil(price / N); return r <= 5 ? 'early' : r <= TARGET_ROUNDS ? 'mid' : 'late'; };
/** What a list is cut by, and among whom: the call, within rounds 1-5 or 6-10; for the late list the odds of a weekly
 *  starter's points, within a position. */
const cutBy = (list, r) => (list === 'dart' ? r.start : r.call), groupOf = (list, r, N) => (list === 'dart' ? r.pos : roundsOf(r.price, N)), SIDE = { target: 1, avoid: -1, dart: 1 };
/** One edition for a league: its ranked board, its lists, and the line each list was cut at in each group ('target early',
 *  'dart WR'): on, the last one on it; off, the first one off it; cut, halfway. */
export function editionFor(ed, curves, settings) {
  const N = settings.numTeams, ranked = rankBoard(ed.players, curves, settings), lists = draftLists(ranked, N), by = new Map(ranked.map(r => [r.id, r])), lines = {};
  for (const r of ranked) {
    if (!canList(r)) continue; const late = roundsOf(r.price, N) === 'late';
    for (const list of late ? ['dart'] : ['target', 'avoid']) {
      const l = lines[`${list} ${groupOf(list, r, N)}`] ||= { on: null, off: null }, v = cutBy(list, r), s = SIDE[list];
      if (lists.get(r.id) === list) { if (l.on === null || v * s < l.on * s) l.on = v; } else if (l.off === null || v * s > l.off * s) l.off = v;
    }
  }
  for (const l of Object.values(lines)) l.cut = l.on === null || l.off === null ? l.on ?? l.off : (l.on + l.off) / 2;
  return { ed, ranked, lists, by, lines, N };
}

/** Where each thing's own doing is in a man's `moves` (editions.py, moves()): these three to his call, then the same three
 *  to his odds of starting. */
const DID = ['experts', 'team', 'price'];
/** Why he joined or left `list` between two editions, one after the other (a, b: editionFor; w, n: him in each, or
 *  undefined). The first is the reason; the rest are what else moved him the same way. Each: {k, ...}. He is the reason
 *  himself when his own number (his call; on the late list his odds of starting) moved the right way by at least as much as
 *  the line did; otherwise the players around him are (others). What moved him is worked out by the model when the edition
 *  is made, each thing on its own, and only what moved him the right way is given, the most first.
 *  gone, new: past the MAX_ADP an edition keeps (300), now or before; past, into: the top 200, where calls stop; out, back:
 *  a tag; basis: everyone's call was worked out anew; rounds: he is compared with other players; experts, team; price, or
 *  place (his price hardly moved, but his place by price did); own: his number moved and none of those says why.
 *  num: his number before and after, said with a place, and where the thing worked the other way from what a reader would
 *  expect (the model weighs some signals by the round, so a price that climbs can make a call better). */
export function why(a, b, w, n, list, joined) {
  if (!n) return [{ k: 'gone' }];
  if (n.inj && !w?.inj) return [{ k: 'out', tag: n.inj }];
  if (!w) return [{ k: 'new' }];
  const called = r => typeof r.beat === 'number', oneQb = w.price !== w.adp || n.price !== n.adp;     // calls go by the one-quarterback price in every league
  if (called(w) !== called(n)) return [{ k: called(n) ? 'into' : 'past', from: w.adp, to: n.adp, oneQb }];
  const out = [], from = roundsOf(w.price, a.N), to = roundsOf(n.price, b.N), dart = list === 'dart';
  if (w.inj && !n.inj) out.push({ k: 'back', tag: w.inj });
  const basis = a.ed.basis && b.ed.basis ? Object.keys(b.ed.basis).filter(k => a.ed.basis[k] !== b.ed.basis[k]) : [];
  if (basis.length) out.push({ k: 'basis', parts: basis });
  if (from !== to) out.push({ k: 'rounds', from, to, was: w.price, now: n.price });
  const d = SIDE[list] * (joined ? 1 : -1), own = (cutBy(list, n) - cutBy(list, w)) * d, g = `${list} ${groupOf(list, n, b.N)}`, line = from === to && a.lines[g] && b.lines[g] ? (a.lines[g].cut - b.lines[g].cut) * d : 0;
  if (own > 0 && own >= line) {
    const num = dart ? { odds: true, from: w.start, to: n.start } : { from: w.call, to: n.call }, odd = (x, y) => ((y - x) * d < 0 ? { num } : {});     // y above x is what helps
    const did = b.ed.no === a.ed.no + 1 && n.moves ? DID.map((k, i) => [k, n.moves[i + (dart ? DID.length : 0)] * d]).filter(([k, v]) => v > LEAST[0] && !(k === 'price' && from !== to)).sort((x, y) => y[1] - x[1]).filter((x, i, all) => x[1] >= all[0][1] * LEAST[1]).map(x => x[0]) : [], placed = w.price_place && n.price_place && w.price_place !== n.price_place;
    const say = { experts: () => ({ k: 'experts', way: n.experts, ...(Math.abs(n.experts) === 1 ? odd(0, n.experts) : {}) }), team: () => ({ k: 'team', from: w.team || 'FA', to: n.team || 'FA' }),
      price: () => (Math.abs(n.adp - w.adp) < PICKS && placed ? { k: 'place', from: w.price_place, to: n.price_place, was: w.adp, now: n.adp, oneQb, num } : { k: 'price', from: w.adp, to: n.adp, oneQb, ...(dart ? odd(n.adp, w.adp) : odd(w.adp, n.adp)) }) };
    out.push(...did.map(k => say[k]())); if (!out.length) out.push({ k: 'own', num });
  }
  return out.length ? out : [{ k: 'others' }];
}

/** Every change of list between two editions of the same league, by price: [{id, name, pos, team, list, joined, other (the
 *  list he came from or went to), price, was, why}]. A man who goes from one list to another is one change, on the new one. */
export function changes(a, b) {
  const out = [];
  for (const id of new Set([...a.lists.keys(), ...b.lists.keys()])) {
    const was = a.lists.get(id) || null, now = b.lists.get(id) || null; if (was === now) continue;
    const w = a.by.get(id), n = b.by.get(id), p = n || w, list = now || was, joined = !!now;
    out.push({ id, name: p.name, pos: p.pos, team: p.team, list, joined, other: now ? was : null, price: p.price, was: w?.price ?? null, call: n?.call ?? null, callWas: w?.call ?? null, why: why(a, b, w, n, list, joined) });
  }
  // where the players around him are the reason: who went the other way on the same list, in the same group
  const N = b.N, group = c => { const r = b.by.get(c.id) || a.by.get(c.id); return groupOf(c.list, r, N); };
  for (const c of out) if (c.why[0].k === 'others') c.why[0].by = out.filter(o => o !== c && o.list === c.list && o.joined !== c.joined && group(o) === group(c)).map(o => o.name);
  return out.sort((x, y) => x.price - y.price);
}

/** The guide's log for a league, newest edition first: [{no, due, last, first, changes}]. The first edition has nothing to
 *  be compared with. */
export function editionLog(eds, curves, settings) {
  const all = eds.map(e => editionFor(e, curves, settings));
  return all.map((e, i) => ({ no: e.ed.no, due: e.ed.due, last: e.ed.last, first: i === 0, changes: i ? changes(all[i - 1], e) : [], sizes: ['target', 'avoid', 'dart'].map(k => [...e.lists.values()].filter(v => v === k).length) })).reverse();
}

/** How long he has been on the list he is on now: {list, since (the edition's day), weeks, all (since the first), times (how
 *  often he joined it)}, or null. all: editionFor() of every edition, oldest first. */
export function onList(all, id) {
  const on = all.map(e => e.lists.get(id) || null), now = on[on.length - 1]; if (!now) return null;
  let i = on.length - 1; while (i > 0 && on[i - 1] === now) i--;
  return { list: now, since: all[i].ed.due, weeks: on.length - i, all: i === 0, times: on.filter((v, j) => v === now && (j === 0 || on[j - 1] !== now)).length };
}

/** Who is close to a line in the latest edition: for Targets and Avoids, `off` the nearest men not on it, `on` the men
 *  on it with the least to spare, nearest first, within CLOSE points a week of the line. */
export function closeCalls(e, max = CLOSE_MAX, near = CLOSE) {
  const out = {};
  for (const list of ['target', 'avoid']) {
    const row = { on: [], off: [] };
    for (const r of e.ranked) {
      const l = canList(r) && e.lines[`${list} ${roundsOf(r.price, e.N)}`]; if (!l || l.on === null || l.off === null) continue;
      const on = e.lists.get(r.id) === list, short = Math.abs(r.call - l.cut); if (short <= near) row[on ? 'on' : 'off'].push({ ...r, short });
    }
    out[list] = { on: row.on.sort((a, b) => a.short - b.short).slice(0, max), off: row.off.sort((a, b) => a.short - b.short).slice(0, max) };
  }
  return out;
}

/** The lists as they stand this morning: the edition's own, less the men who have been tagged out since or whom nobody drafts
 *  any more. A price that moved, however far, changes no list before the next edition. {lists: Map id -> list, off: [{id,
 *  name, pos, list, why: 'out' or 'gone', tag}]}. e: editionFor(); players: this morning's board. */
export function listsNow(e, players) {
  const now = new Map(players.map(p => [p.id, p])), lists = new Map(), off = [];
  for (const [id, list] of e.lists) { const n = now.get(id), r = e.by.get(id); if (n && !n.inj) lists.set(id, list); else off.push({ id, name: r.name, pos: r.pos, list, why: n ? 'out' : 'gone', tag: n?.inj || null }); }
  return { lists, off };
}

/** This morning's board with the latest edition's calls, for the big table: prices, teams and tags are today's, everything the
 *  model says is the edition's. A man who wasn't in it has no call yet (fresh). The lists are listsNow's, never cut from this. */
export function withEdition(players, ed) {
  const by = new Map(ed.players.map(p => [p.id, p]));
  return players.map(p => { const e = by.get(p.id); if (!e) return { id: p.id, name: p.name, pos: p.pos, team: p.team, adp: p.adp, adp_sf: p.adp_sf, age: p.age, rookie: p.rookie, inj: p.inj, call: 0, reasons: [], fresh: true };
    const o = { ...p, call: e.call, beat: e.beat, beat2: e.beat2, flop: e.flop, start: e.start, reasons: e.reasons }; if (typeof o.beat !== 'number') { delete o.beat; delete o.beat2; delete o.flop; delete o.start; } return o; });
}

/** What has happened since the latest edition, for the men on its lists and anyone else in the top `top`: out (tagged since:
 *  off his list at once), moved (his price jumped), team, gone, fresh. e: editionFor(); players: this morning's board. */
export function sinceEdition(players, e, settings, top = 200) {
  const curves0 = Object.fromEntries(QB_TE.map(p => [p, null])), now = new Map(rankBoard(players, curves0, settings).map(r => [r.id, r])), out = { out: [], moved: [], team: [], gone: [], fresh: [] };
  for (const w of e.ranked) {
    const n = now.get(w.id), list = e.lists.get(w.id) || null; if (!list && w.price > top) continue;
    if (!n) { out.gone.push({ ...w, list }); continue; }
    const row = { ...n, list, from: w.price };
    if (n.inj && !w.inj) out.out.push(row);
    if ((n.team || '') !== (w.team || '')) out.team.push({ ...row, fromTeam: w.team || 'FA' });
    if (Math.abs(n.price - w.price) >= JUMP_PICKS && (n.price <= w.price * (1 - JUMP) || n.price >= w.price / (1 - JUMP))) out.moved.push(row);
  }
  for (const r of now.values()) if (r.price <= top && !e.by.has(r.id)) out.fresh.push({ ...r, list: null });
  for (const k in out) out[k].sort((a, b) => (a.price ?? a.adp) - (b.price ?? b.adp));
  return out;
}

/** What a page shows this morning, the same on the Pre-Season and Draft tabs: {ranked, lists, off, since, e (editionFor of the latest), eds}. Before the first edition, and on a
 *  look-back, the morning's own board and lists. From then on this morning's prices with the latest edition's calls, and its lists less the men who are out or gone. */
export function boardNow(board, file, curves, settings) {
  const eds = board.kind === 'lookback' ? [] : readEditions(file), last = eds[eds.length - 1];
  if (!last) { const ranked = rankBoard(board.players, curves, settings); return { ranked, lists: draftLists(ranked, settings.numTeams), off: [], since: null, e: null, eds }; }
  const e = editionFor(last, curves, settings), { lists, off } = listsNow(e, board.players);
  return { ranked: rankBoard(withEdition(board.players, last), curves, settings), lists, off, since: sinceEdition(board.players, e, settings), e, eds };
}

const NAMES = { target: 'Targets', avoid: 'Avoids', dart: 'late-round list' }, PART = { early: 'rounds 1 to 5', mid: 'rounds 6 to 10', late: 'the late rounds' };
const TAG = { IR: ['He is on injured reserve.', 'He is off injured reserve.'], PUP: ['He is on the PUP list: hurt, and not practicing yet.', 'He is off the PUP list.'], Sus: ['He is suspended.', 'He is no longer suspended.'], NA: ['Sleeper lists him as not active.', 'Sleeper lists him as active again.'], DNR: ["He hasn't reported to his team.", 'He has reported to his team.'] };
const names = a => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`), rose = (from, to) => (to < from ? 'rose' : 'fell');
/** Two numbers with as many decimals as it takes to tell them apart (3 at most). */
const pair = (x, y, f, least) => { for (let d = least; d < 4; d++) { const s = [f(x, d), f(y, d)]; if (s[0] !== s[1]) return s; } return null; };
const his = c => (c.oneQb ? 'His ADP in one-quarterback drafts' : 'His ADP');
const picks = (x, y) => pair(x, y, (v, d) => v.toFixed(d), 0) || [String(Math.round(x)), String(Math.round(y))], call = (v, d) => (Number(v.toFixed(d)) < 0 ? '\u2212' : '+') + Math.abs(v).toFixed(d), odds = (v, d) => `${(v * 100).toFixed(d)}%`;
const went = n => { const s = n.odds ? pair(n.from, n.to, odds, 0) : pair(n.from, n.to, call, 1), what = n.odds ? 'his odds of starting' : 'our call on him'; return s ? `${what} went from ${s[0]} to ${s[1]}` : `${what} moved a hair`; }, and = c => (c.num ? `, and ${went(c.num)}` : '');
/** One reason of a change (c of ch.why) as a sentence. */
export function sentence(c, ch) {
  const pos = ch.pos, p = (x, y) => { const [a, b] = picks(x, y); return `from pick ${a} to ${b}`; };
  const he = { gone: () => 'He is no longer in the first 300 picks.', new: () => "He wasn't in the first 300 picks last time.", out: () => TAG[c.tag]?.[0] || `He is out (${c.tag}).`, back: () => TAG[c.tag]?.[1] || `He is no longer out (${c.tag}).`,
    past: () => `${his(c)} fell ${p(c.from, c.to)}. Our calls cover the top 200.`, into: () => `${his(c)} rose ${p(c.from, c.to)}. Our calls cover the top 200.`,
    others: () => (c.by?.length ? `${names(c.by)} ${ch.joined ? 'made room' : c.by.length === 1 ? 'took his place' : 'came in'}.` : 'The players around him moved more than he did.'),
    rounds: () => `His ADP ${rose(c.was, c.now)} ${p(c.was, c.now)}, into ${PART[c.to]}, where he is compared with other players.`, price: () => `${his(c)} ${rose(c.from, c.to)} ${p(c.from, c.to)}${and(c)}.`, place: () => (c.was === c.now ? `By ADP${c.oneQb ? ' in one-quarterback drafts' : ''} he went from ${pos}${c.from} to ${pos}${c.to}${and(c)}.` : `${his(c)} ${rose(c.was, c.now)} ${p(c.was, c.now)} (${pos}${c.from} to ${pos}${c.to})${and(c)}.`),
    experts: () => (c.way === 2 ? 'The experts rank him now.' : c.way === -2 ? 'The experts no longer rank him.' : `The experts moved him ${c.way > 0 ? 'up' : 'down'}${and(c)}.`), team: () => (c.from === 'FA' ? `He signed with ${c.to}.` : c.to === 'FA' ? `${c.from} let him go.` : `He went from ${c.from} to ${c.to}.`),
    own: () => { const t = went(c.num); return `${t[0].toUpperCase()}${t.slice(1)}.`; },
    basis: () => c.parts.includes('model') ? 'The model was fit again, which moved every call.' : c.parts.includes('routes') ? 'First downs per route joined the calls, which moved many of them.' : 'The expert ranks came or went for everyone, which moved every call.' };
  return he[c.k]();
}
/** A change as the log shows it: {head: 'Joined Targets', why: 'sentence. sentence.'} */
export const words = ch => ({ head: ch.joined ? (ch.other ? `Went from ${NAMES[ch.other]} to ${NAMES[ch.list]}` : `Joined ${NAMES[ch.list]}`) : `Left ${NAMES[ch.list]}`, why: ch.why.slice(0, 2).map(c => sentence(c, ch)).join(' ') });
