// Next season's value, for the Keepers tab and the Trade Calc's Keeper side in one-quarterback leagues (Dec 31, 2026, J121: scripts/backtests/next_values/).
// Until then it was 0.6 x FantasyCalc's redraft value + 0.4 x its dynasty value, and a man's place in that blend stood for his place in next summer's drafts.
// Now each position is put in order by 0.2 / 0.8, and the nth man there goes where the nth man there usually goes in August (data/preseason/next_season.json,
// places: the average of five summers, rookies left out). From February the daily build averages that order with the experts' new draft list and saves our order of
// the two (own; scripts/preseason/next_season.py), never the list itself: the repo is public. The page uses it once it's in the file.
// Seven winters against the August after, miss on a player's price in a $200 room: 6.01 -> 5.50 in December (J121), 5.45 -> 4.56 with the experts heard from late
// January (J156; the list alone: 4.54). Superflex and two-quarterback leagues keep the blend: there are no draft places of theirs to test on. So does the year
// after next: nothing did better there.
export const NEXT_ORDER = { r: 0.2, d: 0.8 };   // tested against 0.6 / 0.4 only; picked by the January list's earlier test

/** What next season's values stand on: {by: 'list', date} our order with the experts' draft list of `date` heard, {by: 'places'}, or null (the blend). dynasty: are there dynasty values at all. */
export function nextBasis(next, { format, season = null, dynasty = true }) {
  if (!/^1qb/.test(format || '') || !dynasty || !next?.places) return null;
  return season != null && next.own?.season === season && next.own.ids?.length ? { by: 'list', date: next.own.date } : { by: 'places' };
}
/**
 * {id: value} for one season ahead, or null where the blend stays. men: [{id, pos, vr, vd}], vr and vd FantasyCalc's values (0: he has none, and the other stands in).
 * The nth man of the new order gets the nth best redraft value there is today, so a keeper and the pick he costs are on one scale.
 */
export function nextSeasonValues(men, next, about) {
  const basis = nextBasis(next, about), red = men.map(m => m.vr).filter(v => v > 0).sort((a, b) => b - a); if (!basis || !red.length) return null;
  const list = basis.by === 'list' ? new Map(next.own.ids.map((id, i) => [String(id), i + 1])) : new Map(), n = {};
  const at = men.filter(m => next.places[m.pos] && (m.vr > 0 || m.vd > 0)).map(m => ({ id: m.id, pos: m.pos, s: NEXT_ORDER.r * (m.vr || m.vd) + NEXT_ORDER.d * (m.vd || m.vr) }))
    .sort((a, b) => b.s - a.s || String(a.id).localeCompare(String(b.id))).map(m => {
      const i = n[m.pos] = (n[m.pos] || 0) + 1, u = next.places[m.pos], usual = u[i - 1] ?? (u.at(-1) || 0) + 10 * (i - u.length);   // deeper than the table: on down, in order
      return { ...m, at: list.get(String(m.id)) ?? list.size + usual };
    }).sort((a, b) => a.at - b.at || b.s - a.s);
  return new Map(at.map((m, i) => [m.id, red[i] ?? red.at(-1) * red.length / (i + 1)]));
}
