// Best legal starting lineup for one week. Slots with fewer eligible positions fill first (QB, then RB / WR / TE,
// then partial flexes, then FLEX, then SF), each taking the best player left who can play it. With nested slots
// (QB inside SF, RB inside FLEX) filling the narrowest first gives the best total. (Dec 23, audit) It doesn't when two flexes only overlap, as RB/WR and
// WR/TE do: the WR went to the first and a poor TE to the second while a good RB sat (9 of 44 real lineups, up to 10.9 points short). Those leagues go
// through exactStarts below.

/** Do these slots nest: is every pair one inside the other, or with no position in common? */
export const nestedSlots = slots => slots.every((a, i) => slots.slice(i + 1).every(b => {
  const both = a.eligible.filter(p => b.eligible.includes(p)).length; return !both || both === a.eligible.length || both === b.eligible.length;
}));

/** The best starters for any set of slots, nested or not: [{slot, p | null}], one entry a start, narrow slots first. list: {id, pos, pts}. A player's points don't
 *  depend on which spot he fills, so taking players best first, each one if everybody taken still fits, gives the best total. They fit when, for every
 *  group of positions, there are no more players than starts that can use one of them (Hall's theorem). */
export function exactStarts(list, slots) {
  const pos = [...new Set(slots.flatMap(s => s.eligible))], groups = Array.from({ length: 2 ** pos.length - 1 }, (_, b) => pos.filter((_, i) => ((b + 1) >> i) & 1));
  const open = slots.map(s => ({ ...s })), has = Object.fromEntries(pos.map(p => [p, 0]));
  const fits = () => groups.every(g => g.reduce((a, p) => a + has[p], 0) <= open.reduce((a, s) => a + (s.eligible.some(p => g.includes(p)) ? s.count : 0), 0));
  const full = new Set(), taken = [];
  for (const p of [...list].sort((a, b) => b.pts - a.pts || (String(a.id) < String(b.id) ? -1 : 1))) {
    if (!(p.pos in has) || full.has(p.pos)) continue;
    has[p.pos]++; if (fits()) taken.push(p); else { has[p.pos]--; full.add(p.pos); }   // no room for one more at his position now means none later
  }
  // who starts is settled; put them in spots: the best one who can play it and leaves everybody else a spot
  const out = [];
  for (const s of open.slice().sort((a, b) => a.eligible.length - b.eligible.length)) while (s.count > 0) {
    s.count--;
    const i = taken.findIndex(p => { if (!s.eligible.includes(p.pos)) return false; has[p.pos]--; const good = fits(); if (!good) has[p.pos]++; return good; });
    out.push({ slot: s.slot, p: i < 0 ? null : taken.splice(i, 1)[0] });
  }
  return out;
}

export function optimalLineup(ids, pts, starterSlots) {
  const slots = starterSlots.filter(s => s.count > 0);
  if (!nestedSlots(slots)) {
    const list = ids.map(id => ({ id, v: pts(id) })).filter(x => x.v).map(x => ({ id: x.id, pos: x.v.pos, pts: x.v.value }));
    const lineup = exactStarts(list, slots).map(x => ({ slot: x.slot, id: x.p?.id ?? null, pts: x.p?.pts ?? 0 })), on = new Set(lineup.map(x => x.id));
    return { lineup: slotOrder(lineup, starterSlots), total: lineup.reduce((a, x) => a + x.pts, 0), bench: ids.filter(id => !on.has(id)) };
  }
  const left = new Set(ids);
  const order = starterSlots.map((s, i) => ({ ...s, i })).filter(s => s.count > 0)
    .sort((a, b) => a.eligible.length - b.eligible.length || a.i - b.i);
  const lineup = [];
  for (const s of order) {
    for (let c = 0; c < s.count; c++) {
      let best = null, bestPts = -Infinity;
      for (const id of left) {
        const p = pts(id);
        if (!p || !s.eligible.includes(p.pos)) continue;
        if (p.value > bestPts || (p.value === bestPts && String(id) < String(best))) { best = id; bestPts = p.value; }
      }
      if (best == null) { lineup.push({ slot: s.slot, id: null, pts: 0 }); continue; }   // an empty slot scores 0
      left.delete(best);
      lineup.push({ slot: s.slot, id: best, pts: bestPts });
    }
  }
  return { lineup: slotOrder(lineup, starterSlots), total: lineup.reduce((a, x) => a + x.pts, 0), bench: [...left] };
}

// back in the league's slot order, for display
function slotOrder(lineup, starterSlots) {
  const rank = Object.fromEntries(starterSlots.map((s, i) => [s.slot, i]));
  return lineup.sort((a, b) => rank[a.slot] - rank[b.slot]);
}

/** The best lineup in a week whose games have begun (Dec 22, season-moments check). A starter whose game has kicked off can't be moved: he
 *  keeps his spot and counts the points he has. Anyone else whose game has kicked off can't be put in. The open spots go to the best
 *  players still to play.
 *  spots: this week's real lineup, [{slot, playerId | null, points | null}] (LeagueState lineups); started(id): his game has kicked off.
 *  Returns optimalLineup's shape, with held: true on the starters who are set, plus scored (their points), unread (how many of them have no points
 *  read yet: they count 0) and late (bench players who've played). */
export function weekLineup(ids, pts, starterSlots, spots, started) {
  const held = (spots || []).filter(s => s.playerId && started(s.playerId)), set = new Set(held.map(s => s.playerId));
  const open = starterSlots.map(s => ({ ...s, count: Math.max(0, s.count - held.filter(x => x.slot === s.slot).length) }));
  const L = optimalLineup(ids.filter(id => !started(id) && !set.has(id)), pts, open), scored = held.reduce((a, x) => a + (x.points || 0), 0);
  return {
    lineup: slotOrder([...held.map(x => ({ slot: x.slot, id: x.playerId, pts: x.points ?? null, held: true })), ...L.lineup], starterSlots),
    total: scored + L.total, scored, unread: held.filter(x => x.points == null).length, bench: L.bench, late: ids.filter(id => started(id) && !set.has(id))
  };
}

/** What a team can still get from one week: weekLineup when that week's games have begun, else its best lineup. week = {week, spots, started}:
 *  see weekInProgress in engines/gameClock.js. */
export const teamWeek = (ids, pts, starterSlots, week) => (week ? weekLineup(ids, pts, starterSlots, week.spots, week.started) : optimalLineup(ids, pts, starterSlots));

/** The same starters, the latest game in the FLEX (Dec 24): a spot more positions can fill stays open longer, so a late scratch leaves more bench players to choose from. Swaps two spots whenever both players
 *  may play in both, the wider spot holds the earlier game, and neither has kicked off. Free by design: the same players, the same points. day(id): his game's date, '' = not known (left where he is).
 *  Returns {lineup, moved: [[a player who goes to the narrower spot, his new spot, the one who takes the wider spot, that spot]]}. */
export function lateFlex(lineup, starterSlots, posOf, day) {
  const el = Object.fromEntries(starterSlots.map(s => [s.slot, s.eligible])), wide = x => el[x.slot]?.length || 0, out = lineup.map(x => ({ ...x })), can = (x, slot) => el[slot]?.includes(posOf(x.id)), moved = [], open = x => x.id && !x.held && day(x.id);
  for (const a of [...out].sort((x, y) => wide(y) - wide(x))) {   // the widest spot first, and the latest game that may go there
    if (!open(a)) continue;
    const b = out.filter(x => open(x) && wide(x) < wide(a) && day(a.id) < day(x.id) && can(a, x.slot) && can(x, a.slot)).sort((x, y) => (day(x.id) < day(y.id) ? 1 : day(x.id) > day(y.id) ? -1 : y.pts - x.pts))[0]; if (!b) continue;
    moved.push([a.id, b.slot, b.id, a.slot]); [a.id, b.id] = [b.id, a.id]; [a.pts, b.pts] = [b.pts, a.pts];
  }
  return { lineup: out, moved };
}

// Under this many projected points a lineup change is a coin flip: over two seasons, 28,400 lineups that promised less gained 0.2 [-0.2, 0.5] and scored more 51% of the time, while those that promised 1 or more got
// about nine tenths of it (scripts/backtests/season_replay/). A test's result, not a setting to tune.
export const MOVE_MIN = 1;

/** What separates the lineup set in the league's app from the best one: {start, sit (player ids, the biggest first), empty (spots with nobody in them), gain (points)}, or null when nobody is set (not read, or best ball).
 *  best: teamWeek's result; set: this week's spots, [{slot, playerId | null}] (LeagueState lineups). Starters who've kicked off are in both and don't count. */
export function lineupMoves(best, set, pts) {
  if (!set?.some(x => x.playerId)) return null;
  const v = id => pts(id)?.value || 0, held = new Set(best.lineup.filter(x => x.held).map(x => x.id)), by = l => l.sort((a, b) => v(b) - v(a) || String(a).localeCompare(String(b)));
  const want = best.lineup.filter(x => x.id && !x.held).map(x => x.id), have = set.map(x => x.playerId).filter(id => id && !held.has(id)), sum = l => l.reduce((a, id) => a + v(id), 0);
  return { start: by(want.filter(id => !have.includes(id))), sit: by(have.filter(id => !want.includes(id))), empty: set.filter(x => !x.playerId).length, gain: sum(want) - sum(have) };
}

/** The weeks a team's total can count: the ones left, minus a week in progress whose lineups haven't been read (now.spots null). There it isn't known
 *  which spots are used up, and with every spot counted as open anyone still to play looks like a starter (Gemini, Dec 22). */
export const countedWeeks = (proj, now = null) => proj.weeks.filter(w => !(now?.week === w && !now.spots));

/** A roster's best-lineup points in each remaining fantasy week that can be counted, and their sum. now: the week in progress, as in teamWeek (then
 *  its points are what the starters who've played have, plus the best of who's left). unread: starters who've played whose points haven't been read;
 *  the total leaves them out. */
export function rosLineupPoints(ids, proj, starterSlots, now = null) {
  const byWeek = {}; let unread = 0;
  for (const w of countedWeeks(proj, now)) {
    const L = teamWeek(ids, id => {
      const p = proj.players[id];
      return p ? { pos: p.pos, value: p.weekly[w] || 0 } : null;
    }, starterSlots, now?.week === w ? now : null);
    byWeek[w] = L.total; unread += L.unread || 0;
  }
  return { byWeek, total: Object.values(byWeek).reduce((a, x) => a + x, 0), unread };
}
