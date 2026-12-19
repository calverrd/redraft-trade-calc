// Made-up Phase 2 data matching tests/state/fixtures.mjs (player ids 1001-1400, positions QB/RB/RB/WR/WR/WR/TE/K in
// turn): a projections_ros.json and a values_redraft.json in the builders' formats. Nothing real; deterministic.
import { TEAMS } from '../state/fixtures.mjs';

const POSITIONS = ['QB', 'RB', 'RB', 'WR', 'WR', 'WR', 'TE', 'K'];
export const ROS_STATS = ['pass_att', 'pass_yd', 'pass_td', 'pass_int', 'carries', 'rush_yd', 'rush_td', 'targets', 'rec', 'rec_yd', 'rec_td', 'fum_lost', 'two_pt'];

/** ROS model output as of `asof`; every team plays weeks asof+1..18 except the BYE_TEAM, off in week 16. */
export const BYE_TEAM = 'ATL';
export function rosJson({ asof = 14, season = 2026 } = {}) {
  const players = {};
  for (let i = 0; i < 400; i++) {
    const pos = POSITIONS[i % 8]; if (pos === 'K') continue;
    const q = (1 - i / 400) * (i % 11 === 4 ? 1.8 : 1);   // earlier ids project better; every 11th is a breakout (as in usageJson)
    const line = { pass_att: 0, pass_yd: 0, pass_td: 0, pass_int: 0, carries: 0, rush_yd: 0, rush_td: 0, targets: 0, rec: 0, rec_yd: 0, rec_td: 0, fum_lost: 0.1, two_pt: 0.05 };
    if (pos === 'QB') Object.assign(line, { pass_att: 34, pass_yd: 180 + 100 * q, pass_td: 1 + q, pass_int: 0.7, carries: 3, rush_yd: 15 });
    if (pos === 'RB') Object.assign(line, { carries: 8 + 10 * q, rush_yd: 30 + 60 * q, rush_td: 0.2 + 0.5 * q, targets: 3, rec: 2 + 2 * q, rec_yd: 15 + 15 * q });
    if (pos === 'WR') Object.assign(line, { targets: 5 + 4 * q, rec: 3 + 3 * q, rec_yd: 35 + 50 * q, rec_td: 0.2 + 0.4 * q });
    if (pos === 'TE') Object.assign(line, { targets: 4 + 3 * q, rec: 3 + 2.5 * q, rec_yd: 25 + 35 * q, rec_td: 0.15 + 0.3 * q });
    const team = TEAMS[i % 32];
    const games = []; for (let w = asof + 1; w <= 18; w++) if (!(team === BYE_TEAM && w === 16)) games.push(w);
    players[String(1001 + i)] = { pos, team, avail: i % 13 === 5 ? 0.3 : 0.92, pg: ROS_STATS.map(s => +line[s].toFixed(3)), games, range: [0.4, 1.6] };
  }
  return { updated: '2026-12-18T12:00:00Z', season, asofWeek: asof, throughWeek: 18, stats: ROS_STATS, provisional: ['TE'], model: 'test', count: Object.keys(players).length, players };
}

/** FantasyCalc-style values for the QB/RB/WR/TE players (no K or DST, like FantasyCalc), all six formats. */
export function valuesJson() {
  const rows = [];
  for (let i = 0; i < 400; i++) {
    const pos = POSITIONS[i % 8]; if (pos === 'K') continue;
    rows.push([String(1001 + i), Math.round(10000 * Math.exp(-i / 90)), (i % 9) - 4, null]);
  }
  rows.length = 190;
  const formats = {};
  for (const k of ['1qb-ppr0', '1qb-ppr05', '1qb-ppr1', 'sf-ppr0', 'sf-ppr05', 'sf-ppr1']) formats[k] = rows.map(r => (k.startsWith('sf') && Number(r[0]) % 8 === 1 ? [r[0], r[1] * 1.6, r[2], r[3]] : r));
  // dynasty values: younger-looking players (every 3rd) worth more next year, the rest less
  const dynasty = {};
  for (const k of Object.keys(formats)) dynasty[k] = formats[k].map(r => [r[0], Math.round(r[1] * (Number(r[0]) % 3 === 0 ? 1.5 : 0.7))]);
  return { updated: '2026-12-18T12:00:00Z', source: 'test', params: {}, fields: ['sleeperId', 'value', 'trend30', 'adp'], formats, dynasty };
}

/** A usage.json (scripts/build_usage.py's format) for the made-up QB/RB/WR/TE players: 13 games each except a few. */
export const USAGE_BOX = ['cmp', 'att', 'py', 'ptd', 'int', 'p2', 'pfd', 'car', 'ry', 'rtd', 'r2', 'rfd', 'tgt', 'rec', 'cy', 'ctd', 'c2', 'cfd', 'fum', 'fl', 'sttd'];
export function usageJson({ through = 13 } = {}) {
  const players = {};
  for (let i = 0; i < 400; i++) {
    const pos = POSITIONS[i % 8]; if (pos === 'K') continue;
    if (i % 50 === 7) continue;                     // a few players with no usage at all
    // usage that disagrees with the market for some players (every 11th: far better; every 11th + 5: far worse)
    const q = (1 - i / 400) * (i % 11 === 4 ? 1.8 : i % 11 === 9 ? 0.45 : 1), g = i % 37 === 3 ? 2 : 13;   // a few with too few games
    const tdx = 2 + 6 * q, td = Math.round(tdx + ((i % 5) - 2) * 1.5);
    const per = { QB: { att: 33, py: 240, ptd: 1.6, int: 0.7, car: 3, ry: 15 }, RB: { car: 14, ry: 60, rtd: 0.4, tgt: 3, rec: 2.5, cy: 20 },
      WR: { tgt: 7, rec: 4.5, cy: 55, ctd: 0.35 }, TE: { tgt: 5, rec: 3.5, cy: 38, ctd: 0.25 } }[pos];
    const box = s => USAGE_BOX.map(k => +(((per[k] || 0) * q * s) * 10 | 0) / 10);
    const m = l => [60 + 30 * q * l, pos === 'RB' ? 0.5 * q * l : 0.02, pos === 'RB' ? 0.1 : 0.2 * q * l, pos === 'RB' ? 0 : 0.25 * q * l, 8 + 10 * q * l];
    const mk = (gm, l) => ({ g: gm, box: box(gm), m: m(l), xg: gm, x: [+(gm * (9 + 9 * q)).toFixed(1), +(gm * 3 * q).toFixed(2), pos === 'QB' ? +(gm * 1.5).toFixed(2) : 0, pos === 'QB' ? +(gm * 0.7).toFixed(2) : 0, +(tdx * gm / 13).toFixed(2)], td: Math.round(td * gm / 13) });
    players[String(1001 + i)] = { pos, tm: TEAMS[i % 32], lastW: through, s: mk(g, 1), l4: mk(Math.min(4, g), i % 3 === 0 ? 1.15 : i % 3 === 1 ? 0.85 : 1) };
  }
  return { updated: '2026-12-18T12:00Z', season: 2026, throughWeek: through, source: 'test', box: USAGE_BOX, m: ['snpp', 'rsh', 'tsh', 'aysh', 'ppr'], x: ['xfp', 'rec_x', 'ptd_x', 'int_x', 'td_x'], players };
}

/** A kdst.json (scripts/build_kdst.py's format) for the made-up league: every team's defense and one kicker (the first
 *  made-up K on that team), weeks asof+1..18 except the BYE_TEAM's week 16. */
export function kdstJson({ asof = 14, season = 2026, lafix = false } = {}) {
  const teams = {};
  TEAMS.forEach((tm0, j) => {
    const tm = tm0 === 'LAR' && lafix ? 'LA' : tm0;   // lafix: write the Rams the way nflverse does
    const kid = (() => { for (let i = 7; i < 400; i += 8) if (TEAMS[i % 32] === tm0) return String(1001 + i); return null; })();
    const t = { kicker: kid, kName: `K ${tm}`, k: {}, dst: {}, src: {} };
    for (let w = asof + 1; w <= 18; w++) {
      if (tm === BYE_TEAM && w === 16) continue;
      t.k[w] = +(6 + (j % 7) * 0.5).toFixed(2); t.dst[w] = +(4 + (j % 9) * 0.7).toFixed(2); t.src[w] = w <= asof + 2 ? 'line' : 'est';
    }
    teams[tm] = t;
  });
  return { updated: '2026-12-18T12:00Z', season, weeks: Array.from({ length: 18 - asof }, (_, i) => asof + 1 + i), scoring: 'standard', source: 'test', teams };
}
