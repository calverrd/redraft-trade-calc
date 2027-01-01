// A made-up league at any moment of a season (for check_moments.mjs; adapted from dynasty-trade-calc's tests/site/moments.mjs).
// The site is loaded with its clock set to a moment, and Sleeper, ESPN, the NFL schedule and every data file answer as they
// would then: real NFL schedule and kickoff times (fixtures/sched-2026.json), made-up league ("Team 1" to "Team N"), made-up
// points. No network. Two things differ from the dynasty builder because this site works differently:
// - the data files are the ones its daily job (build-data.yml) and week-refresh.yml would have left at their last run before
//   the moment: a game that finished last night is out of `games`, one that finished an hour ago is still in it
// - the league is redraft or keeper, with the slots, scoring, playoff shape and draft the moment asks for
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawnSync } from 'node:child_process';

export const LEAGUE_ID = '900000000000000002', ESPN_ID = '9000002', DRAFT_ID = '900000000000000003';
const H = 36e5, DAY = 864e5, MIN = 6e4;
const GAME = 3.2 * H;                       // kickoff to final, about 3 hours 10 minutes
// a run's files are up this long after its cron time (the first runs, Dec 19-22 2026: 28 to 49 minutes daily, 26 the refresh)
const DAILY_LATE = 35 * MIN, REFRESH_LATE = 26 * MIN;
const NFLV = { LAR: 'LA' }, SITE = { LA: 'LAR' };   // nflverse's team code and Sleeper's: only the Rams differ
export const hash = s => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13; return (h >>> 0) / 2 ** 32; };
const r2 = x => Math.round(100 * x) / 100, iso = t => new Date(t).toISOString();
const readJson = f => JSON.parse(fs.readFileSync(f, 'utf8'));

// ---------- the weather (Dec 23) ----------
// The forecast service (api.open-meteo.com) as it answers the Weather tab: one place by itself, several as a list. A place and an hour always get the same
// made-up weather: colder the farther from the equator, now and then wind, rain or snow. sky(lat, lon, ms) changes any part of an hour:
// { t °F, w mph, g gust, p chance %, mm, sn cm of snow, c sky code }. From dynasty-trade-calc's moments.mjs.
const FC = { temperature_2m: 't', wind_speed_10m: 'w', wind_gusts_10m: 'g', precipitation_probability: 'p', precipitation: 'mm', snowfall: 'sn', weather_code: 'c' }, r1 = x => Math.round(x * 10) / 10;
const skyAt = (a, o, t) => { const d = `${a}|${o}|${Math.floor(t / DAY)}`, T = r1(100 - 1.6 * Math.abs(a) + 24 * (hash(d + 't') - 0.5)), w = r1(3 + 22 * hash(d + 'w') ** 2), wet = hash(d + 'r') > 0.6, mm = wet ? r1(3 * hash(`${d}${t}`)) : 0; return { t: T, w, g: r1(w * 1.7), p: wet ? 60 : 5, mm, sn: T <= 34 ? r1(mm * 0.9) : 0, c: wet ? (T <= 34 ? 73 : 63) : 2 }; };
export function forecast(url, sky = () => ({})) {
  const q = new URL(url).searchParams, la = q.get('latitude').split(',').map(Number), lo = q.get('longitude').split(',').map(Number), time = []; for (let t = Date.parse(`${q.get('start_date')}T00:00Z`); t <= Date.parse(`${q.get('end_date')}T23:00Z`); t += H) time.push(t);
  const L = la.map((a, i) => { const v = time.map(t => ({ ...skyAt(a, lo[i], t), ...sky(a, lo[i], t) })); return { latitude: a, longitude: lo[i], hourly: { time: time.map(t => iso(t).slice(0, 16)), ...Object.fromEntries(q.get('hourly').split(',').map(k => [k, v.map(z => z[FC[k]])])) } }; }); return L.length === 1 ? L[0] : L;
}
/** The kinds of weather in a game's four hours, worked out again from the rule (scripts/proj/wx.py classes, wxRead in stats.html). */
export const kindsOf = r => { const sum = k => r.reduce((a, x) => a + x[k], 0), avg = k => sum(k) / r.length, p = Math.max(...r.map(x => x.p)), mm = sum('mm'), sn = sum('sn'), t = avg('t'), w = avg('w'), L = [], some = mm >= 0.2 || p >= 30, real = mm >= 1 || p >= 50;
  const snow = t <= 34 ? some || real : sn / 0.7 > mm / 2, deep = snow ? (sn > 0 ? sn : mm) / 2.54 : 0;
  if (snow) { if (deep >= 0.5) L.push('deep'); else if (real || sn >= 0.1) L.push('snow'); } else if (mm >= 6) L.push('heavy'); else if (real) L.push('rain'); else if (some) L.push('little');
  if (w >= 20) L.push('w20'); else if (w >= 10) L.push('w10'); if (t <= 20) L.push('bitter'); else if (t <= 32) L.push('cold'); else if (t > 85) L.push('hot'); return L; };
// what goes into Proj: a share of each kind's change, by how far off kickoff the forecast is (wx.py SHARE: 12 hours or less, then up to 36)
const FAMILY = { little: 0, rain: 0, heavy: 0, snow: 0, deep: 0, w10: 1, w20: 1, cold: 2, bitter: 2, hot: 2 }, SKILL_SHARE = [[0.839 * 0.807, 0.927, 0.555 * 0.967], [0.839 * 0.678, 0.728, 0.555 * 0.958]], K_SHARE = [[0.381 * 0.918, 0.903, 0.624 * 0.918], [0.381 * 0.797, 0.720, 0.624 * 0.851]];
export const percentsOf = (kinds, lead, FX) => Object.fromEntries(['QB', 'RB', 'WR', 'TE', 'K'].map(p => [p, Math.round(10 * kinds.reduce((a, k) => a + FX.parts[k].v[FX.cols.indexOf(p)][0] * (p === 'K' ? K_SHARE : SKILL_SHARE)[lead <= 12 ? 0 : 1][FAMILY[k]], 0)) / 10]));

// ---------- the clock ----------
const sunday = (y, m, nth) => { const d = new Date(Date.UTC(y, m, 1)); return Date.UTC(y, m, 1 + ((7 - d.getUTCDay()) % 7) + 7 * (nth - 1)); };
const etOffset = t => { const y = new Date(t).getUTCFullYear(); return t >= sunday(y, 2, 2) + 7 * H && t < sunday(y, 10, 1) + 6 * H ? 4 : 5; };   // hours behind UTC
export const eastern = (date, hm) => { const [h, m] = hm.split(':').map(Number), t = Date.parse(`${date}T00:00Z`) + h * H + m * MIN; return t + etOffset(t + 5 * H) * H; };
export const etDate = t => iso(t - etOffset(t) * H).slice(0, 10);
/** Every time a 5-field cron line (UTC) fires between two moments. */
export function cronTimes(expr, from, to) {
  const F = expr.trim().split(/\s+/).map((f, i) => { if (f === '*') return null; const s = new Set(); for (const p of f.split(',')) { const [a, b] = p.split('-').map(Number); for (let x = a; x <= (b ?? a); x++) s.add(i === 4 ? x % 7 : x); } return s; });
  const [mi, ho, dom, mon, dow] = F, out = [];
  for (let d = Math.floor(from / DAY) * DAY; d <= to; d += DAY) {
    const D = new Date(d); if ((dom && !dom.has(D.getUTCDate())) || (mon && !mon.has(D.getUTCMonth() + 1)) || (dow && !dow.has(D.getUTCDay()))) continue;
    for (let h = 0; h < 24; h++) if (!ho || ho.has(h)) for (const m of mi || [0]) { const t = d + h * H + m * MIN; if (t >= from && t <= to) out.push(t); }
  }
  return out.sort((a, b) => a - b);
}
export const cronLines = (root, wf) => [...fs.readFileSync(path.join(root, '.github/workflows', wf), 'utf8').matchAll(/^\s*- cron:\s*['"]([^'"]+)['"]/gm)].map(m => m[1]);

/** The season's games with kickoffs in UTC. 2027 is 2026's schedule 364 days later. */
export function kickoffs(FIX, season = 2026) {
  return readJson(path.join(FIX, 'tests/site/fixtures/sched-2026.json')).g.map(([week, date, away, home, hm], i) => {
    const d = iso(Date.parse(`${date}T00:00Z`) + (season - 2026) * 364 * DAY).slice(0, 10);
    return { id: String(202600000 + i), week, date: d, away, home, ko: eastern(d, hm) };
  });
}

const SKILL = ['QB', 'RB', 'WR', 'TE'];
const SLOT_OK = { QB: ['QB'], RB: ['RB'], WR: ['WR'], TE: ['TE'], K: ['K'], DEF: ['DST'], FLEX: ['RB', 'WR', 'TE'], WRRB_FLEX: ['RB', 'WR'], REC_FLEX: ['WR', 'TE'], SUPER_FLEX: SKILL };
export const HALF = { pass_yd: 0.04, pass_td: 4, pass_int: -1, pass_2pt: 2, rush_yd: 0.1, rush_td: 6, rush_2pt: 2, rec: 0.5, rec_yd: 0.1, rec_td: 6, rec_2pt: 2, fum: -1 };
export const PPR = { pass_yd: 0.04, pass_td: 4, pass_int: -2, pass_2pt: 2, rush_yd: 0.1, rush_td: 6, rush_2pt: 2, rec: 1, rec_yd: 0.1, rec_td: 6, rec_2pt: 2, fum_lost: -2 };
// Sleeper's default kicker and D/ST scoring, and one that isn't (points for long kicks and yards allowed count more)
export const KD_STD = { fgm_0_19: 3, fgm_20_29: 3, fgm_30_39: 3, fgm_40_49: 4, fgm_50p: 5, xpm: 1, fgmiss: -1, xpmiss: -1, sack: 1, int: 2, fum_rec: 2, def_td: 6, st_td: 6, def_st_td: 6, safe: 2, ff: 1, def_st_ff: 1, def_st_fum_rec: 1, blk_kick: 2, pts_allow_0: 10, pts_allow_1_6: 7, pts_allow_7_13: 4, pts_allow_14_20: 1, pts_allow_28_34: -1, pts_allow_35p: -4 };
export const KD_ODD = { ...KD_STD, fgm_30_39: 4, fgm_40_49: 6, fgm_50p: 8, xpm: 2, sack: 2, int: 4, fum_rec: 4, pts_allow_0: 20, pts_allow_1_6: 14, pts_allow_7_13: 8, pts_allow_14_20: 4, def_4_and_stop: 2 };   // the last: fourth-down stops, which the stats file has a column for from Dec 24, 2026
const STD9 = ['QB', 'RB', 'RB', 'WR', 'WR', 'TE', 'FLEX', 'FLEX', 'FLEX'];

/**
 * M (one moment):
 *   now (ISO, UTC); week, type: what Sleeper's /state/nfl says ('regular' | 'post' | 'off' | 'pre'; default: by the date, the
 *     week turning over on Tuesday at 20:00 UTC); season (2026)
 *   league: { teams 10, slots, bench 6, scoring HALF, kd (KD_STD: a kicker and a D/ST start), field 6 (playoff teams; 0: no playoffs, the regular season
 *     runs through Week 18), pws 15 (first playoff week), roundType (Sleeper's playoff_round_type: 0 one week a round, 1 a two-week final, 2 two weeks each), reseed, div (2 divisions),
 *     median (two results a week), keeper, auction, seed (where your team finished: 3) }
 *   fresh ('pre_draft' | 'in_season': a new league year with no games yet)
 *   out: { mine: 'RB' }: that starter of yours is ruled out with the inactives, 90 minutes before kickoff; hurt: true: a starter of yours leaves a
 *     game being played, tagged Out;  tie / custom: your playoff game ends level / was changed by the commissioner afterwards
 *   ir: your best starter and best bench player still to play, and half the free agents, are on IR while Sleeper projects them to return; your next
 *     best starter and some free agents are listed Out, and Sleeper's lines for them are still up;  listed: only that, your best starter first
 *   moves: other teams have picked up free agents since an earlier look at the league; stale: {file: days old}
 */
export function buildSeason(ROOT, FIX, M) {
  const now = Date.parse(M.now), season = M.season || 2026, KO = kickoffs(FIX, season), LG = { teams: 10, slots: STD9, bench: 6, scoring: HALF, field: 6, pws: 15, roundType: 0, seed: 3, ...(M.league || {}) };
  if (LG.kd) { LG.slots = [...LG.slots, 'K', 'DEF']; LG.scoring = { ...LG.scoring, ...LG.kd }; }
  const D = f => readJson(path.join(FIX, 'data', f)), once = {}, base = f => (once[f] ||= D(f));
  const VEN = readJson(path.join(FIX, 'tests/site/fixtures/venues-2026.json')), FXW = base('weather-effect.json'), ros0 = base('projections_ros.json'), names = base('sleeper-names.json').p, xwalk = base('players.json').p, kd0 = base('kdst.json'), sw0 = base('sleeper_week.json'), pj0 = base('proj.json');
  const statFile = fs.readdirSync(path.join(FIX, 'data/stats')).filter(f => /^\d{4}\.json$/.test(f)).sort().reverse().find(f => base(`stats/${f}`).weeks >= 10);
  const statsAll = base(`stats/${statFile}`);

  // ---------- games ----------
  const games = w => KO.filter(g => g.week === w), byTeam = new Map(); KO.forEach(g => { byTeam.set(`${g.week}|${g.home}`, g); byTeam.set(`${g.week}|${g.away}`, g); });
  const gameOf = (w, tm) => byTeam.get(`${w}|${SITE[tm] || tm}`) || null, TEAMS = [...new Set(KO.flatMap(g => [g.home, g.away]))].sort();
  const st = (g, t = now) => (t >= g.ko + GAME ? 'complete' : t >= g.ko ? 'in_game' : 'pre_game');
  const done = (g, t) => t >= g.ko + GAME, weekDone = (w, t) => games(w).every(g => done(g, t));
  const posOf = id => (kd0.teams[id] ? 'DST' : names[id]?.[1] || xwalk[id]?.[1] || ''), tmOf = id => (kd0.teams[id] ? id : xwalk[id]?.[2] || SITE[ros0.players[id]?.team] || ros0.players[id]?.team || names[id]?.[2] || '');   // today's team first, as on the site: the projections keep a man's old one until he plays for the new
  const nameOf = id => (kd0.teams[id] ? xwalk[id]?.[0] || id : xwalk[id]?.[0] || names[id]?.[0] || id);
  const startedAt = (id, w, t = now) => { const g = gameOf(w, tmOf(id)); return !!g && st(g, t) !== 'pre_game'; };
  // Sleeper's own week: turns over on Tuesday. Seen Dec 22 2026: Week 16 by 22:00 UTC that Tuesday, records and bracket not yet moved on
  const rollOf = w => { const last = Math.max(...games(w).map(g => g.ko)); return Date.parse(etDate(last) + 'T00:00Z') + DAY + 20 * H; };
  const weekAt = t => { for (let w = 1; w <= 18; w++) if (t < rollOf(w)) return { week: w, type: 'regular' }; return { week: 1, type: 'post' }; };
  const nfl = M.week != null ? { week: M.week, type: M.type || 'regular' } : weekAt(now);
  const roundLen = r => (LG.roundType === 2 ? 2 : LG.roundType === 1 && r === ROUNDS ? 2 : 1), ROUNDS = LG.field ? Math.ceil(Math.log2(LG.field)) : 0;
  const roundWeeks = []; for (let r = 1, w = LG.pws; r <= ROUNDS; r++) { roundWeeks.push(Array.from({ length: roundLen(r) }, (_, i) => w + i)); w += roundLen(r); }
  const lastWeek = LG.field ? Math.min(18, roundWeeks.at(-1).at(-1)) : 18, regEnd = LG.field ? LG.pws - 1 : 18;

  // ---------- players and rosters ----------
  const pprOf = p => { const x = Object.fromEntries(ros0.stats.map((s, i) => [s, p.pg[i] || 0])); return 0.04 * x.pass_yd + 4 * x.pass_td - 2 * x.pass_int + 0.1 * x.rush_yd + 6 * x.rush_td + x.rec + 0.1 * x.rec_yd + 6 * x.rec_td; };
  const inj0 = base('depth.json').inj || {}, back = new Set(), listed = new Set();   // back: on IR, listed: Out, though Sleeper projects them (M.ir)
  const avg = o => { const v = Object.values(o || {}); return v.length ? v.reduce((a, x) => a + x, 0) / v.length : 0; };
  const kOwner = Object.fromEntries(TEAMS.map(t => [String(kd0.teams[t]?.kicker), t]));
  // a player's usual points (our weekly number, else his rest-of-season line): lineups and made-up scores are drawn around it
  const usual = id => (kd0.teams[id] ? avg(kd0.teams[id].dst) : kOwner[id] ? avg(kd0.teams[kOwner[id]].k) : pj0.p[id]?.[0] ?? (ros0.players[id] ? pprOf(ros0.players[id]) : 0));
  const market = Object.values(base('values_redraft.json').formats)[2].map(r => String(r[0])), tagOf = id => inj0[id]?.[0] || '', healthy = id => !/^(IR|PUP|NFI|Sus|Out|Doubt)/i.test(tagOf(id));
  const pool = [...market, ...Object.keys(ros0.players).sort((a, b) => pprOf(ros0.players[b]) * ros0.players[b].avail - pprOf(ros0.players[a]) * ros0.players[a].avail || a.localeCompare(b))]
    .filter((id, i, a) => a.indexOf(id) === i && ros0.players[id] && names[id] && SKILL.includes(names[id][1]) && names[id][1] === ros0.players[id].pos && gameOf(1, tmOf(id)) && usual(id) >= 2);
  const sf = LG.slots.includes('SUPER_FLEX'), CAP = { QB: sf ? 3 : 2, RB: 5, WR: 6, TE: 2 }, n = LG.teams, skillSpots = LG.slots.filter(s => s !== 'K' && s !== 'DEF').length + LG.bench;
  const drafted = Array.from({ length: n }, () => []), picks = [], left = pool.filter(id => !/^(IR|PUP|NFI|Sus)/i.test(tagOf(id)));   // Out this week can still be on a roster
  if (!M.fresh || M.fresh === 'in_season') for (let i = 0; i < skillSpots * n; i++) {
    const rd = Math.floor(i / n), k = i % n, t = rd % 2 ? n - 1 - k : k, mine = drafted[t], cnt = p => mine.filter(x => posOf(x) === p).length;
    // the last rounds fill what's still short, so every team can field a legal lineup
    const short = skillSpots - mine.length <= 4 ? ['QB', 'TE', 'RB', 'WR'].find(p => cnt(p) < (p === 'QB' ? (sf ? 2 : 1) : p === 'TE' ? 1 : 3)) : null;
    const j = left.findIndex(id => (short ? posOf(id) === short : cnt(posOf(id)) < CAP[posOf(id)])); if (j < 0) continue;
    const [id] = left.splice(j, 1); mine.push(id); picks.push({ pick_no: picks.length + 1, round: rd + 1, roster_id: t + 1, player_id: id });
  }
  if (LG.kd && drafted[0].length) drafted.forEach((L, i) => { const k = TEAMS.filter(t => names[kd0.teams[t]?.kicker])[(i * 3) % 30], d = TEAMS[(i * 3 + 7) % 32]; [kd0.teams[k].kicker, d].forEach((id, j) => { L.push(String(id)); picks.push({ pick_no: picks.length + 1, round: skillSpots + 1 + j, roster_id: i + 1, player_id: String(id) }); }); });

  // ---------- points and lineups ----------
  const absent = new Set();   // ruled out before kickoff: no points
  let hurt = null;
  const full = (id, w) => (absent.has(`${id}|${w}`) || !gameOf(w, tmOf(id)) ? 0 : r2(Math.max(0, usual(id) * (0.3 + 1.4 * hash(`${id}|${w}`)))));
  const pts = (id, w, t = now) => { const g = gameOf(w, tmOf(id)); if (!g) return 0; const s = st(g, t); if (s === 'pre_game') return 0; const part = s === 'complete' ? 1 : (t - g.ko) / GAME; return r2(full(id, w) * (hurt && hurt.id === id && w === hurt.w ? Math.min(part, hurt.part) : part)); };
  const lineupFor = (ids, w) => { const used = new Set(), L = ids.filter(id => gameOf(w, tmOf(id)) && healthy(id)).sort((a, b) => usual(b) - usual(a) || a.localeCompare(b)), out = Array(LG.slots.length).fill('0');
    LG.slots.map((s, i) => [s, i]).sort((a, b) => SLOT_OK[a[0]].length - SLOT_OK[b[0]].length || a[1] - b[1]).forEach(([s, i]) => { const id = L.find(x => !used.has(x) && SLOT_OK[s].includes(posOf(x))); if (id) { used.add(id); out[i] = id; } }); return out; };
  // finished weeks first (the rosters as drafted), so records and seeds don't depend on this week's lineups
  const PAIRS = w => { const L = Array.from({ length: n }, (_, i) => i + 1), s = (w - 1) % (n - 1), a = [L[0], ...L.slice(1).map((_, i, x) => x[(i + s) % x.length])]; return Array.from({ length: n / 2 }, (_, i) => [a[i], a[n - 1 - i]]); };   // round robin
  const past = {}; const rowOf = (rid, w, starters, players, t) => { const sp = starters.map(id => (id === '0' ? 0 : pts(id, w, t))), pp = Object.fromEntries(players.map(id => [id, pts(id, w, t)])); return { roster_id: rid, matchup_id: null, starters, starters_points: sp, players, players_points: pp, points: r2(sp.reduce((a, b) => a + b, 0)), custom_points: null }; };
  const recordsThru = (last, t) => { const rec = Array.from({ length: n + 1 }, () => ({ w: 0, l: 0, pf: 0, pa: 0 }));
    for (let w = 1; w <= Math.min(regEnd, last); w++) { const rows = weekRows(w, t), by = {}; rows.forEach(x => { if (x.matchup_id != null) (by[x.matchup_id] ||= []).push(x); });
      Object.values(by).forEach(([a, b]) => { rec[a.roster_id].pf += a.points; rec[b.roster_id].pf += b.points; rec[a.roster_id].pa += b.points; rec[b.roster_id].pa += a.points; const [x, y] = a.points >= b.points ? [a, b] : [b, a]; rec[x.roster_id].w++; rec[y.roster_id].l++; });
      if (LG.median) { const o = rows.map(x => x).sort((a, b) => b.points - a.points); o.forEach((x, i) => { if (i < n / 2) rec[x.roster_id].w++; else rec[x.roster_id].l++; }); } }
    return rec; };
  // seeds: by record, then points; with divisions the two winners first, and the strong teams all in one division, so the other's winner has a
  // worse record than teams seeded below him (the bracket Sleeper sends decides, whatever its rule)
  const divOf = {}, orderOf = rec => { const o = Array.from({ length: n }, (_, i) => i + 1).sort((a, b) => rec[b].w - rec[a].w || rec[b].pf - rec[a].pf || a - b); if (!LG.div) return o; o.forEach((r, i) => { divOf[r] = i < n / 2 ? 1 : 2; }); const top = [o[0], o[n / 2]]; return [...top, ...o.filter(r => !top.includes(r))]; };
  const nowWeek = nfl.type === 'regular' ? nfl.week : 0;   // the league's week in progress (0: none)
  let lineups = {};   // this week's: {roster id: starters}
  const rosters = drafted.map(L => L.slice());
  function weekRows(w, t) {   // a regular-season week's rows, best lineups
    const key = `${w}|${t >= Math.max(...games(w).map(g => g.ko)) + GAME ? 'f' : t}|${w === nowWeek ? 'now' : ''}`; if (past[key]) return past[key];
    const cur = w === nowWeek || (w > nowWeek && nowWeek), rows = PAIRS(w).flatMap(([a, b], m) => [a, b].map(rid => ({ ...rowOf(rid, w, cur ? lineups[rid] || lineupFor(rosters[rid - 1], w) : lineupFor(drafted[rid - 1], w), cur ? rosters[rid - 1] : drafted[rid - 1], t), matchup_id: m + 1 })));
    return (past[key] = rows);
  }
  const lastReg = M.fresh ? 0 : nfl.type === 'regular' ? Math.min(regEnd, nfl.week - 1) : regEnd;
  const order = M.fresh ? Array.from({ length: n }, (_, i) => i + 1) : orderOf(recordsThru(lastReg, now)), seed = i => order[i - 1], me = seed(LG.seed);

  // your team: give it players on both sides of "has his game started?", then start a weak one of each kind, so the lineup
  // advice has something to get wrong. Other teams get what you give up.
  const W = nfl.type === 'regular' ? Math.min(nfl.week, lastWeek) : 0, story = { me, week: W };
  if (W && drafted[0].length && !M.fresh) {
    const isOn = id => startedAt(id, W), want = [['RB', true], ['WR', true], ['RB', false], ['WR', false], ['RB', true], ['WR', true], ['RB', false], ['WR', false]], keep = new Set();
    for (const [pos, on] of want) {
      const M0 = rosters[me - 1], have = M0.find(id => posOf(id) === pos && isOn(id) === on && !keep.has(id) && gameOf(W, tmOf(id))); if (have) { keep.add(have); continue; }
      const give = [...M0].reverse().find(id => posOf(id) === pos && !keep.has(id)); let took = null;
      if (give) for (let o = 1; o <= n && !took; o++) if (o !== me) { const id = rosters[o - 1].find(x => posOf(x) === pos && isOn(x) === on && gameOf(W, tmOf(x)) && usual(x) >= 4); if (id) { rosters[o - 1].splice(rosters[o - 1].indexOf(id), 1, give); M0.splice(M0.indexOf(give), 1, id); took = id; } }
      if (took) keep.add(took);
    }
    // one player on IR (Sleeper lists him in players and in reserve)
    const irId = pool.find(id => /^IR/i.test(inj0[id]?.[0] || '') && !rosters.flat().includes(id)); if (irId) story.ir = irId;
    lineups = Object.fromEntries(rosters.map((L, i) => [i + 1, lineupFor(L, W)]));
    const mineL = lineups[me], ok = (id, i) => SLOT_OK[LG.slots[i]].includes(posOf(id));
    for (const on of [true, false]) {   // swap your best started (then best open) RB or WR starter for the worst one on your bench
      let bestGap = 0, swap = null;
      mineL.forEach((s, i) => { if (s === '0' || !['RB', 'WR'].includes(posOf(s)) || isOn(s) !== on) return; rosters[me - 1].forEach(b => { if (mineL.includes(b) || !ok(b, i) || isOn(b) !== on || !gameOf(W, tmOf(b)) || !healthy(b) || !healthy(s)) return; const gap = usual(s) - usual(b); if (gap > bestGap) { bestGap = gap; swap = [i, s, b]; } }); });
      if (swap) { mineL[swap[0]] = swap[2]; story[on ? 'lockedWeak' : 'openWeak'] = swap[2]; story[on ? 'lockedBench' : 'openBench'] = swap[1]; }
    }
    if (M.hurt) { const id = mineL.find(x => x !== '0' && gameOf(W, tmOf(x)) && st(gameOf(W, tmOf(x))) === 'in_game' && usual(x) >= 6); if (id) { hurt = { id, w: W, part: 0.5 * (now - gameOf(W, tmOf(id)).ko) / GAME }; story.hurt = id; } }
    if (M.out) { const id = mineL.find(x => x !== '0' && posOf(x) === M.out.mine && gameOf(W, tmOf(x)) && !isOn(x) && x !== story.openWeak && gameOf(W, tmOf(x)).ko - now < 90 * MIN); if (id) { story.out = id; absent.add(`${id}|${W}`); } }
    if (M.ir || M.listed) {
      const lined = id => Object.values(sw0.weeks).every(b => b.p[id] && b.cols.reduce((a, c, j) => a + (PPR[c] || 0) * b.p[id][j], 0) >= 3), can = id => gameOf(W, tmOf(id)) && !isOn(id) && healthy(id) && lined(id), top = L => L.filter(can).sort((a, b) => usual(b) - usual(a))[0];
      if (M.ir) { story.back = top(mineL.filter(id => id !== '0')); story.backBench = top(rosters[me - 1].filter(id => !mineL.includes(id))); [story.back, story.backBench, ...left.filter(id => can(id) && hash(`${id}|ir`) < 0.5)].filter(Boolean).forEach(id => back.add(id)); }
      story.listed = top(mineL.filter(id => id !== '0' && id !== story.back));
      [story.listed, ...left.filter(id => can(id) && hash(`${id}|ir`) >= 0.5 && hash(`${id}|ir`) < 0.7)].filter(Boolean).forEach(id => listed.add(id));
    }
    Object.keys(past).forEach(k => delete past[k]);
  }
  // moves: since an earlier look at this league, four other teams have each picked up one of the best free agents
  if (M.moves) for (let k = 0, o = 1; k < 4 && o <= n; o++) { if (o === me) continue; const R0 = rosters[o - 1], i = left.findIndex(id => healthy(id) && R0.some(x => posOf(x) === posOf(id) && !(lineups[o] || []).includes(x))); if (i < 0) break; const [id] = left.splice(i, 1), out = [...R0].reverse().find(x => posOf(x) === posOf(id) && !(lineups[o] || []).includes(x)); R0.splice(R0.indexOf(out), 1, id); (story.taken ||= []).push(id); k++; }
  const outFrom = id => (id === story.out ? gameOf(W, tmOf(id)).ko - 90 * MIN : Infinity);

  // ---------- Sleeper at time t ----------
  const wb = [], lb = [], e = (r, m, t1, t2, x = {}) => ({ r, m, t1, t2, w: null, l: null, ...x });
  const bracketRows = {};
  if (!M.fresh && LG.field) {
    const six = (B, a) => B.push(e(1, 1, a(4), a(5)), e(1, 2, a(6), a(3)), e(2, 3, a(1), null, { t2_from: { w: 1 } }), e(2, 4, a(2), null, { t2_from: { w: 2 } }), e(2, 5, null, null, { p: 5, t1_from: { l: 1 }, t2_from: { l: 2 } }), e(3, 6, null, null, { p: 1, t1_from: { w: 3 }, t2_from: { w: 4 } }), e(3, 7, null, null, { p: 3, t1_from: { l: 3 }, t2_from: { l: 4 } }));
    const four = (B, a) => B.push(e(1, 1, a(1), a(4)), e(1, 2, a(2), a(3)), e(2, 3, null, null, { p: 1, t1_from: { w: 1 }, t2_from: { w: 2 } }), e(2, 4, null, null, { p: 3, t1_from: { l: 1 }, t2_from: { l: 2 } }));
    const eight = (B, a) => B.push(e(1, 1, a(1), a(8)), e(1, 2, a(4), a(5)), e(1, 3, a(2), a(7)), e(1, 4, a(3), a(6)), e(2, 5, null, null, { t1_from: { w: 1 }, t2_from: { w: 2 } }), e(2, 6, null, null, { t1_from: { w: 3 }, t2_from: { w: 4 } }), e(2, 7, null, null, { t1_from: { l: 1 }, t2_from: { l: 2 } }), e(2, 8, null, null, { t1_from: { l: 3 }, t2_from: { l: 4 } }), e(3, 9, null, null, { p: 1, t1_from: { w: 5 }, t2_from: { w: 6 } }), e(3, 10, null, null, { p: 3, t1_from: { l: 5 }, t2_from: { l: 6 } }), e(3, 11, null, null, { p: 5, t1_from: { w: 7 }, t2_from: { w: 8 } }), e(3, 12, null, null, { p: 7, t1_from: { l: 7 }, t2_from: { l: 8 } }));
    ({ 4: four, 6: six, 8: eight })[LG.field](wb, seed); const rest = n - LG.field; if (rest === 4 || rest === 6) ({ 4: four, 6: six })[rest](lb, i => seed(i + LG.field));
    if (LG.reseed) [wb, lb].forEach(B => B.filter(g => g.r === 2).forEach(g => { delete g.t1_from; delete g.t2_from; }));   // Sleeper leaves a re-seeded league's round 2 blank until it's set
    const settledWeek = M.unsettled ? nfl.week - 2 : nfl.type === 'regular' ? nfl.week - 1 : 18;   // the last week Sleeper has worked through
    const lineup = (rid, w) => (w === W && lineups[rid] ? lineups[rid] : lineupFor(rosters[rid - 1], w));
    roundWeeks.forEach((wks, ri) => { const r = ri + 1;
      wks.forEach((w, k) => { if (w > 18 || (nfl.type === 'regular' && w > nfl.week)) return; const rows = [], seen = new Set(); let mid = 0;
        const known = wks[0] - 1 <= settledWeek;   // the round before is settled, so this round's games are on
        if (known) [wb, lb].forEach(B => B.filter(g => g.r === r).forEach(g => {
          const res = (f, key) => { if (!f || g[key] != null) return; const x = B.find(y => y.m === (f.w || f.l)); if (x && x.w != null) g[key] = f.w ? x.w : x.l; }; res(g.t1_from, 't1'); res(g.t2_from, 't2');
          if (LG.reseed && r === 2 && g.t1 == null) { const alive = [seed(1), seed(2), ...B.filter(y => y.r === 1).map(y => y.w)].sort((a, b) => order.indexOf(a) - order.indexOf(b)); if (B === wb) { const i = g.m - 3; if (i < 2) [g.t1, g.t2] = [alive[i], alive[3 - i]]; else [g.t1, g.t2] = B.filter(y => y.r === 1).map(y => y.l); } }
          if (g.t1 == null || g.t2 == null) return; mid++;
          for (const rid of [g.t1, g.t2]) { rows.push({ ...rowOf(rid, w, lineup(rid, w), rosters[rid - 1], now), matchup_id: mid }); seen.add(rid); }
          const [a, b] = rows.slice(-2), mineIn = [g.t1, g.t2].includes(me) && w === W;
          if (mineIn && M.tie) { a.custom_points = 111.1; b.custom_points = 111.1; }
          if (mineIn && M.custom) { const x = a.roster_id === me ? a : b; x.custom_points = r2(x.points + 25.5); }
          g._pts = g._pts || {}; for (const x of [a, b]) g._pts[x.roster_id] = (g._pts[x.roster_id] || 0) + (x.custom_points ?? x.points);
          if (k === wks.length - 1 && w <= settledWeek) { const win = g._pts[g.t1] >= g._pts[g.t2]; g.w = win ? g.t1 : g.t2; g.l = win ? g.t2 : g.t1; }
        }));
        for (let rid = 1; rid <= n; rid++) if (!seen.has(rid)) rows.push(rowOf(rid, w, lineup(rid, w), rosters[rid - 1], now));   // no game: matchup_id null, but real points
        bracketRows[w] = rows; }); });
    [wb, lb].forEach(B => B.forEach(g => delete g._pts));
  }
  function sleeper(t = now) {
    const L = LEAGUE_ID, rec = recordsThru(lastReg, t), type = LG.keeper === false ? 0 : 1, rounds = skillSpots + (LG.kd ? 2 : 0), body = {};
    const over = !M.fresh && (nfl.type !== 'regular' || nfl.week > lastWeek);
    const league = { league_id: L, name: 'Moments League', season: String(season), status: M.fresh || (over ? 'complete' : nfl.week > regEnd ? 'post_season' : 'in_season'), total_rosters: n, draft_id: DRAFT_ID, previous_league_id: null,
      roster_positions: [...LG.slots, ...Array(LG.bench).fill('BN'), 'IR'], scoring_settings: LG.scoring, metadata: LG.div ? { division_1: 'North', division_2: 'South' } : {},
      settings: { type, max_keepers: type ? 3 : 1, playoff_teams: LG.field || 6, playoff_week_start: LG.field ? LG.pws : 0, playoff_round_type: LG.roundType, playoff_seed_type: LG.reseed ? 1 : 0, playoff_type: 0, divisions: LG.div ? 2 : 0, league_average_match: LG.median ? 1 : 0, waiver_type: 2, waiver_budget: 100, reserve_slots: 1, num_teams: n, leg: nfl.week, last_scored_leg: lastReg } };
    body[`/league/${L}`] = league;
    body[`/league/${L}/users`] = rosters.map((_, i) => ({ user_id: `u${i + 1}`, display_name: `manager${i + 1}`, metadata: { team_name: `Team ${i + 1}` } }));
    body[`/league/${L}/rosters`] = rosters.map((pl, i) => { const rid = i + 1, r = rec[rid], ir = rid === me && story.ir ? [story.ir] : []; return { roster_id: rid, owner_id: `u${rid}`, players: M.fresh === 'pre_draft' ? [] : [...pl, ...ir], reserve: ir, taxi: null, keepers: null, starters: M.fresh === 'pre_draft' ? [] : lineups[rid] || lineupFor(pl, W || 1),
      settings: { wins: r.w, losses: r.l, ties: 0, fpts: Math.floor(r.pf), fpts_decimal: Math.round((r.pf % 1) * 100), fpts_against: Math.floor(r.pa), fpts_against_decimal: Math.round((r.pa % 1) * 100), waiver_budget_used: (rid * 7) % 60, ...(LG.div ? { division: divOf[rid] || 1 } : {}) } }; });
    body[`/league/${L}/traded_picks`] = [];
    const draft = { draft_id: DRAFT_ID, league_id: L, season: String(season), type: LG.auction ? 'auction' : 'snake', status: M.fresh === 'pre_draft' ? 'pre_draft' : 'complete', start_time: Date.UTC(season, 7, 30), draft_order: M.fresh === 'pre_draft' ? null : Object.fromEntries(rosters.map((_, i) => [`u${i + 1}`, i + 1])), settings: { rounds, teams: n, budget: 200 }, slot_to_roster_id: Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, i + 1])) };
    body[`/league/${L}/drafts`] = [draft]; body[`/draft/${DRAFT_ID}`] = draft;
    body[`/draft/${DRAFT_ID}/picks`] = M.fresh === 'pre_draft' ? [] : picks.map(p => ({ ...p, picked_by: `u${p.roster_id}`, is_keeper: type === 1 && p.round <= 2 && p.roster_id % 3 === 0 ? true : null, metadata: { first_name: nameOf(p.player_id).split(' ')[0], last_name: nameOf(p.player_id).split(' ').slice(1).join(' '), position: posOf(p.player_id) === 'DST' ? 'DEF' : posOf(p.player_id), team: tmOf(p.player_id), amount: String(Math.max(1, 60 - p.round * 4)) } }));
    for (let w = 1; w <= 18; w++) {
      body[`/league/${L}/transactions/${w}`] = [];
      body[`/league/${L}/matchups/${w}`] = M.fresh === 'pre_draft' ? [] : w <= regEnd ? weekRows(w, t) : bracketRows[w] || [];
    }
    body[`/league/${L}/winners_bracket`] = wb; body[`/league/${L}/losers_bracket`] = lb;
    const stSeason = nfl.type === 'off' && M.stateSeason ? M.stateSeason : season;
    body['/state/nfl'] = { season: String(stSeason), league_season: String(stSeason), season_type: nfl.type, week: nfl.week, leg: nfl.week, display_week: nfl.week, previous_season: String(season - 1), season_start_date: KO[0].date };
    return body;
  }

  // ---------- ESPN at time t: the same league ----------
  const ESPN_SLOT = { QB: 0, RB: 2, WR: 4, TE: 6, FLEX: 23, SUPER_FLEX: 7, K: 17, DEF: 16 }, ESPN_POS = { QB: 1, RB: 2, WR: 3, TE: 4, K: 5, DST: 16 };
  const ESPN_TEAM = { 1: 'ATL', 2: 'BUF', 3: 'CHI', 4: 'CIN', 5: 'CLE', 6: 'DAL', 7: 'DEN', 8: 'DET', 9: 'GB', 10: 'TEN', 11: 'IND', 12: 'KC', 13: 'LV', 14: 'LAR', 15: 'MIA', 16: 'MIN', 17: 'NE', 18: 'NO', 19: 'NYG', 20: 'NYJ', 21: 'PHI', 22: 'ARI', 23: 'PIT', 24: 'LAC', 25: 'SF', 26: 'SEA', 27: 'TB', 28: 'WAS', 29: 'CAR', 30: 'JAX', 33: 'BAL', 34: 'HOU' };
  const proId = Object.fromEntries(Object.entries(ESPN_TEAM).map(([k, v]) => [v, +k])), espnId = id => (posOf(id) === 'DST' ? -16000 - proId[id] : Number(xwalk[id]?.[3]) || null);
  /** ?scoringPeriodId=w: that week's lineups; without it, the league now. ESPN's matchup periods: one per week, a playoff round per period. */
  function espn(t = now, period = null) {   // a team on a bye is a game with no away side, as espn-api reads it; byeRows: false leaves it out (it then comes without points)
    const cur = nfl.type === 'regular' ? nfl.week : 19, periods = {}; for (let w = 1; w <= regEnd; w++) periods[w] = [w]; roundWeeks.forEach((wks, i) => { periods[regEnd + 1 + i] = wks.filter(w => w <= 18); });
    const entry = (id, slotId, w) => ({ playerId: espnId(id), lineupSlotId: slotId, playerPoolEntry: { appliedStatTotal: pts(id, w, t), player: { id: espnId(id), fullName: nameOf(id), defaultPositionId: ESPN_POS[posOf(id)], proTeamId: proId[tmOf(id)] ?? 0 } } });
    const roster = (rid, w, starters) => { const S = starters || lineupFor(rosters[rid - 1], w); return { entries: [...S.map((id, i) => (id === '0' || !espnId(id) ? null : entry(id, ESPN_SLOT[LG.slots[i]], w))), ...rosters[rid - 1].filter(id => !S.includes(id) && espnId(id)).map(id => entry(id, 20, w)), rid === me && story.ir && espnId(story.ir) ? entry(story.ir, 21, w) : null].filter(Boolean) }; };   // 20 = bench, 21 = IR
    const show = period || Math.min(cur, 18), rec = recordsThru(lastReg, t), schedule = []; let gid = 1;
    for (const [p, wks] of Object.entries(periods)) { const P0 = +p, by = {};
      for (const w of wks) { const rows = w <= regEnd ? weekRows(w, t) : bracketRows[w] || []; rows.forEach(x => { const k = x.matchup_id ?? (LG.byeRows === false ? null : `bye${x.roster_id}`); if (k != null) (by[k] ||= {})[x.roster_id] = [...((by[k] || {})[x.roster_id] || []), [w, x]]; }); }
      for (const m of Object.values(by)) { const side = rid => { const L = m[rid], x = L.find(([w]) => w === show); return { teamId: +rid, totalPoints: r2(L.reduce((a, [, r]) => a + (r.custom_points ?? r.points), 0)), pointsByScoringPeriod: Object.fromEntries(L.map(([w, r]) => [w, r.points])), ...(x ? { rosterForCurrentScoringPeriod: roster(rid, show, x[1].starters) } : {}) }; }; const [a, b] = Object.keys(m); schedule.push({ id: gid++, matchupPeriodId: P0, home: side(a), ...(b ? { away: side(b) } : {}), playoffTierType: P0 > regEnd ? 'WINNERS_BRACKET' : 'NONE', winner: 'UNDECIDED' }); } }
    const curPeriod = +(Object.entries(periods).find(([, w]) => w.includes(Math.min(cur, 18))) || [Object.keys(periods).length])[0];
    return { id: +ESPN_ID, seasonId: season, scoringPeriodId: period || cur, status: { currentMatchupPeriod: curPeriod, latestScoringPeriod: cur, finalScoringPeriod: lastWeek, isActive: true },
      settings: { name: 'Moments ESPN', size: n, draftSettings: { type: LG.auction ? 'AUCTION' : 'SNAKE', auctionBudget: 200, keeperCount: 0, pickOrder: rosters.map((_, i) => i + 1) }, acquisitionSettings: { isUsingAcquisitionBudget: true, acquisitionBudget: 100 },
        scheduleSettings: { matchupPeriodCount: regEnd, matchupPeriods: periods, playoffTeamCount: LG.field, playoffMatchupPeriodLength: LG.roundType === 2 ? 2 : 1, divisions: [{ id: 0, name: 'East' }] },
        rosterSettings: { lineupSlotCounts: { ...Object.fromEntries(Object.entries(LG.slots.reduce((a, s) => ({ ...a, [s]: (a[s] || 0) + 1 }), {})).map(([s, c]) => [ESPN_SLOT[s], c])), 20: LG.bench, 21: 1 } },
        scoringSettings: { scoringItems: [[3, 0.04], [4, 4], [19, 2], [20, LG.scoring.pass_int], [24, 0.1], [25, 6], [26, 2], [42, 0.1], [43, 6], [44, 2], [53, LG.scoring.rec], [72, -2]].map(([statId, points]) => ({ statId, points })) } },
      teams: rosters.map((_, i) => { const r = rec[i + 1]; return { id: i + 1, name: `Team ${i + 1}`, owners: [], divisionId: 0, record: { overall: { wins: r.w, losses: r.l, ties: 0, pointsFor: r2(r.pf), pointsAgainst: r2(r.pa) } }, transactionCounter: { acquisitionBudgetSpent: 10 }, roster: roster(i + 1, show, lineups[i + 1]) }; }),
      schedule, draftDetail: { drafted: true, inProgress: false, picks: picks.filter(p => espnId(p.player_id)).map(p => ({ overallPickNumber: p.pick_no, roundId: p.round, teamId: p.roster_id, playerId: espnId(p.player_id), keeper: false, bidAmount: 5 })) } };
  }

  // ---------- the data files as the jobs left them at time t ----------
  const daily = t => cronTimes(cronLines(ROOT, 'build-data.yml')[0], t - 3 * DAY, t).filter(x => x + DAILY_LATE <= t).at(-1) + DAILY_LATE;
  const refreshes = (from, t) => cronLines(ROOT, 'week-refresh.yml').flatMap(c => cronTimes(c, from, t)).filter(x => x + REFRESH_LATE <= t).sort((a, b) => a - b).at(-1);
  const clock = B => { let k = 0, asof = 0; for (let w = 1; w <= 18; w++) { if (games(w).some(g => done(g, B))) k = w; if (weekDone(w, B) && asof === w - 1) asof = w; } return { k, asof }; };
  // build_ros.py writes from the morning after Week 1 is over (marked early until a game of the fourth) until Week 18's first final; after that the last file stays
  const rosBuild = B => { for (let x = B, i = 0; i < 400 && x > KO[0].ko - DAY; i++, x -= DAY) { const c = clock(x); if (c.k < 18) return c.k >= 4 || c.asof >= 1 ? x : null; } return null; };
  const nf = t => NFLV[t] || t;
  function rosAt(B) {
    const x = rosBuild(B); if (!x) return { ...ros0, season: season - 1, asofWeek: 17, statsThroughWeek: 17, updated: iso(Date.UTC(season, 0, 8, 9, 50)), byes: Object.fromEntries(TEAMS.map(t => [nf(t), []])), players: Object.fromEntries(Object.entries(ros0.players).map(([i, p]) => [i, { ...p, games: [18] }])) };
    const { k, asof } = clock(x), left = {}, byes = {}, last = {};
    TEAMS.forEach(t => { left[nf(t)] = []; byes[nf(t)] = []; for (let w = asof + 1; w <= 18; w++) { const g = gameOf(w, t); if (!g) byes[nf(t)].push(w); else if (!done(g, x)) left[nf(t)].push(w); } for (let w = 1; w <= 18; w++) { const g = gameOf(w, t); if (g && done(g, x)) last[nf(t)] = g.date; } });
    return { ...ros0, ...(k < 4 ? { early: true } : {}), season, updated: iso(x), asofWeek: asof, statsThroughWeek: k, byes, lastGame: last, consensus: { ...ros0.consensus, date: iso(x - 3 * DAY).slice(0, 10) }, players: Object.fromEntries(Object.entries(ros0.players).map(([i, p]) => [i, { ...p, games: left[p.team] || [] }])) };
  }
  const swWeeks = Object.keys(sw0.weeks).sort((a, b) => a - b);
  function lineTable(w, i, t) { const b = sw0.weeks[swWeeks[Math.min(i, swWeeks.length - 1)]]; return { cols: b.cols, p: Object.fromEntries(Object.entries(b.p).filter(([id]) => gameOf(w, tmOf(id)) && !(w === W && t >= outFrom(id)))) }; }
  function sleeperWeekAt(t) {
    const B = daily(t), r = rosAt(B), at = Math.max(r.season === season ? Date.parse(r.updated) : 0, B, (refreshes(B, t) ?? -REFRESH_LATE) + REFRESH_LATE), wks = [r.asofWeek + 1, r.asofWeek + 2].filter(w => w <= 18);
    if (r.season !== season) return { ...sw0, season: season - 1, built: r.updated, weeks: { 18: sw0.weeks[swWeeks[0]] } };
    return { ...sw0, season, built: iso(at), weeks: Object.fromEntries(wks.map((w, i) => [w, lineTable(w, i, at)])) };
  }
  // the forecast in proj.json ("wx"): each game of the week has the one its last run before kickoff took, from 36 hours before it (build_proj.py in the morning, refresh_wx.py before kickoffs)
  const ROOF = new Map(VEN.g.map(g => [`${g[0]}|${SITE[g[1]] || g[1]}`, VEN.st[g[4]]])), wxOnce = {};
  function wxAt(w, t) {
    if (wxOnce[`${w}|${t}`]) return wxOnce[`${w}|${t}`]; const runs = [...cronTimes(cronLines(ROOT, 'build-data.yml')[0], t - 10 * DAY, t).map(x => x + DAILY_LATE), ...cronLines(ROOT, 'week-refresh.yml').flatMap(c => cronTimes(c, t - 10 * DAY, t)).map(x => x + REFRESH_LATE)].filter(x => x <= t).sort((a, b) => a - b), out = { built: iso(runs.at(-1)).slice(0, 16) + 'Z', games: {}, adj: {} };
    for (const g of games(w)) { const run = runs.filter(x => x < g.ko).at(-1), lead = (g.ko - run) / H, [, , la, lo, roof] = ROOF.get(`${w}|${g.home}`) || [], key = `${nf(g.away)}@${nf(g.home)}`; if (!(lead <= 36)) continue; const d = { ...(run === runs.at(-1) ? {} : { at: iso(run).slice(0, 16) + 'Z' }), lead: r1(lead), roof };
      if (roof === 'open') { const k0 = Math.floor(g.ko / H) * H, rows = [0, 1, 2, 3].map(i => { const a = skyAt(la, lo, k0 + i * H), b = skyAt(la, lo, k0 + (i + 1) * H); return { t: a.t, w: a.w, p: b.p, mm: b.mm, sn: b.sn }; }), kinds = kindsOf(rows), pct = percentsOf(kinds, lead, FXW), avg = k => rows.reduce((a, r) => a + r[k], 0) / 4;
        Object.assign(d, { parts: kinds, temp: Math.round(avg('t')), wind: Math.round(avg('w')), pop: Math.max(...rows.map(r => r.p)), mm: r1(4 * avg('mm')), snow: r1(4 * avg('sn')) }); if (Object.values(pct).some(x => x)) out.adj[nf(g.away)] = out.adj[nf(g.home)] = pct; }
      out.games[key] = d; }
    return (wxOnce[`${w}|${t}`] = out);
  }
  function projAt(B, t = B) {
    // February to August the job writes nothing: last season's Week 18 stays up; after Week 18's last game, the last morning's file does
    const { wx, ...pj0 } = base('proj.json');   // the real week's weather out, this moment's in
    if (B < KO[0].ko - 8 * DAY) return { ...pj0, season: season - 1, week: 18, built: `${season}-01-10T09:52Z`, late_out: [] };
    const x = weekDone(18, B) ? Math.max(...KO.map(g => g.ko)) - 8 * H : B;
    let w = 1; while (w < 18 && weekDone(w, x)) w++; const L = games(w), on = new Set(L.flatMap(g => [g.home, g.away])), f = o => Object.fromEntries(Object.entries(o).filter(([id]) => on.has(tmOf(id))));
    return { ...pj0, season, week: w, built: iso(x).slice(0, 16) + 'Z', teams: L.filter(g => !done(g, x)).flatMap(g => [nf(g.home), nf(g.away)]).sort(), p: f(pj0.p), m: f(pj0.m || {}), r: f(pj0.r || {}), wx: wxAt(w, t), late_out: [] };
  }
  function kdstAt(B) {
    if (!clock(B).k) return { ...kd0, season: season - 1, weeks: [18], updated: `${season}-01-10T09:52Z` };   // no games yet this season: last season's stays
    const wks = []; for (let w = 1; w <= 18; w++) if (games(w).some(g => !done(g, B))) wks.push(w);
    if (!wks.length) return { ...kd0, season, weeks: [18], updated: iso(B).slice(0, 16) + 'Z' };
    const teams = Object.fromEntries(TEAMS.map(t => { const b = kd0.teams[t], v = (o, w, s) => (o[w] != null ? o[w] : r2(avg(o) * (0.6 + 0.8 * hash(`${t}|${w}|${s}`)))), ws = wks.filter(w => gameOf(w, t)); return [t, { ...b, k: Object.fromEntries(ws.map(w => [w, v(b.k, w, 'k')])), dst: Object.fromEntries(ws.map(w => [w, v(b.dst, w, 'd')])), src: Object.fromEntries(ws.map(w => [w, 'line'])) }]; }));
    return { ...kd0, season, weeks: wks, updated: iso(B).slice(0, 16) + 'Z', teams };
  }
  function statsAt(B) {
    const has = (w, tm) => { const g = gameOf(w, tm); return !!g && done(g, B); }, C = statsAll.cols, iw = C.indexOf('w'), it = C.indexOf('tm'), io = C.indexOf('opp'), last = statsAll.weeks, players = {};
    for (const [g, p] of Object.entries(statsAll.players)) { const rows = p.rows.filter(r => has(r[iw], r[it])), z = p.rows.at(-1);
      if (z && z[iw] >= last - 1) for (let w = last + 1; w <= 18; w++) if (has(w, z[it])) { const r = z.slice(), G = gameOf(w, z[it]); r[iw] = w; r[io] = nf(G.home === (SITE[z[it]] || z[it]) ? G.away : G.home); rows.push(r); }   // weeks not played yet when the file was saved: his last game again
      if (rows.length) players[g] = { ...p, rows }; }
    const side = (rows, cols) => { const w = cols.indexOf('w'), t = cols.indexOf('tm') < 0 ? cols.indexOf('team') : cols.indexOf('tm'); return rows.filter(r => has(r[w], r[t])); };
    return { ...statsAll, season, final: false, built: iso(B).slice(0, 10), weeks: clock(B).k, players, k: Array.isArray(statsAll.k) ? side(statsAll.k, statsAll.k_cols) : statsAll.k, def: statsAll.def?.rows ? { ...statsAll.def, rows: side(statsAll.def.rows, statsAll.def.cols) } : statsAll.def };
  }
  const linesAt = B => { const b = base('lines.json'); return { ...b, season, built: iso(B), g: b.g.map(r => { const g = gameOf(r[0], r[1]), x = r.slice(); if (!g || !done(g, B)) { x[6] = x[7] = null; } else if (x[6] == null) { x[6] = 10 + Math.floor(25 * hash(`${g.id}h`)); x[7] = 10 + Math.floor(25 * hash(`${g.id}a`)); } return x; }) }; };
  // usage.json and the Weekly Report edition: the site's own scripts, run on that morning's stats
  const tmpDirs = []; const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'moments-')); tmpDirs.push(d); return d; };
  const built = {};
  function scripted(B) {
    const key = iso(B); if (built[key]) return built[key];
    const d = tmp(), s = statsAt(B), raw = path.join(d, 'raw'), out = { usage: null, reports: {} }; ['raw', 'data/stats', 'data/reports'].forEach(x => fs.mkdirSync(path.join(d, x), { recursive: true }));
    if (s.weeks >= 1) { fs.writeFileSync(path.join(d, `data/stats/${season}.json`), JSON.stringify(s)); fs.writeFileSync(path.join(d, 'depth.json'), JSON.stringify(depthAt(B)));
      fs.writeFileSync(path.join(raw, 'games.csv'), ['season,game_type,week,gameday,gametime,away_team,home_team,away_score,home_score', ...KO.map(g => [season, 'REG', g.week, g.date, '', nf(g.away), nf(g.home), ...(done(g, B) ? [20, 17] : ['', ''])].join(','))].join('\n'));
      const run = a => spawnSync('python3', a, { cwd: d, encoding: 'utf8' });
      if (run([path.join(ROOT, 'scripts/build_usage.py'), `data/stats/${season}.json`, 'usage.json']).status === 0) out.usage = { ...readJson(path.join(d, 'usage.json')), updated: iso(B).slice(0, 16) + 'Z' };
      const r = run([path.join(ROOT, 'scripts/report/build_report.py'), raw, d, '--stale-ok']); if (r.status) out.err = r.stderr;
      for (const f of fs.readdirSync(path.join(d, 'data/reports'))) { out.reports[f] = readJson(path.join(d, 'data/reports', f)); if (out.reports[f].built) out.reports[f].built = iso(B).slice(0, 16) + 'Z'; } }
    // before this season's first edition, last season's stay up
    if (!Object.keys(out.reports).length) { const b = Object.keys(base('reports/index.json').editions[0] || {}).length ? base(`reports/${base('reports/index.json').editions[0].file}`) : null; if (b) { const f = `${season - 1}-w18.json`; out.reports[f] = { ...b, season: season - 1, week: 18, recap: 17, built: `${season}-01-06T10:00Z` }; out.reports['index.json'] = { editions: [{ file: f, season: season - 1, week: 18, article: false }] }; } }
    if (!out.usage) out.usage = { ...base('usage.json'), season: season - 1, throughWeek: 18, updated: `${season}-01-12T10:00Z` };
    return (built[key] = out);
  }
  function depthAt(B) { const b = base('depth.json'), put = (S, v) => Object.fromEntries([...S].map(id => [id, v])); return { ...b, updatedAt: iso(B), inj: { ...b.inj, ...put(back, ['IR', 'Knee', '']), ...put(listed, ['Out', 'Ankle', '']) }, out: { ...b.out, ...put(back, 'IR') } }; }
  const stampAt = B => iso(B);
  /** One data file as it was at time t: an object, or undefined when the site's own copy will do. */
  function file(name, t = now) {
    if (M.stale && M.stale[name] != null) t -= M.stale[name] * DAY; else if (M.staleAll) t -= M.staleAll * DAY;
    const B = daily(t), f = name.replace(/^data\//, '');
    if (f === 'projections_ros.json') return rosAt(B);
    if (f === 'sleeper_week.json') return sleeperWeekAt(t);
    if (f === 'proj.json') return projAt(B, t);
    if (f === 'venues.json') { const shift = (season - 2026) * 364 * DAY, at = new Map(KO.map(g => [`${g.week}|${nf(g.home)}`, g.ko])); return B < KO[0].ko - 60 * DAY && season > 2026 ? VEN : { ...VEN, season, built: iso(B).slice(0, 16) + 'Z', g: VEN.g.map(r => [r[0], r[1], r[2], iso(at.get(`${r[0]}|${r[1]}`) ?? Date.parse(r[3]) + shift).slice(0, 16) + 'Z', r[4]]) }; }
    if (f === 'kdst.json') return kdstAt(B);
    if (f === 'depth.json') return depthAt(B);
    if (f === 'depth-chart.json') return { ...base(f), updatedAt: stampAt(B) };
    if (f === 'values_redraft.json' || f === 'players.json' || f === 'sleeper-names.json') return { ...base(f), updated: stampAt(B) };
    if (f === 'lines.json') return linesAt(B);
    if (f === 'usage.json') return scripted(B).usage;
    if (f === `stats/${season}.json`) return clock(B).k ? statsAt(B) : undefined;
    if (f === `stats/kdst-${season}.json`) { const s = clock(B).k ? statsAt(B) : null; return s ? Object.fromEntries(['season', 'final', 'built', 'weeks', 'k_cols', 'k', 'def'].filter(k => k in s).map(k => [k, s[k]])) : undefined; }   // scripts/slim_stats.py
    if (f === 'stats/index.json') return clock(B).k ? { ...base(f), current: season, seasons: [{ season, final: false, built: iso(B).slice(0, 10), weeks: clock(B).k }] } : { ...base(f), current: season - 1, seasons: [{ season: season - 1, final: true, built: `${season}-02-10`, weeks: 18 }] };
    if (f.startsWith('reports/')) return scripted(B).reports[f.slice(8)] ?? null;
    if (/^preseason\/(index|\d{4})\.json$/.test(f) && fs.existsSync(path.join(FIX, 'data', f))) { const b = base(f); return b.kind === 'lookback' ? b : { ...b, built: stampAt(B) }; }
    return undefined;
  }

  // Sleeper's live feeds: the schedule and the projections every tab reads. (Dec 23, audit) The feed is what sleeper_week.json was copied from, moved since:
  // one player in five is up a quarter, as when somebody becomes the starter after the morning's build. A page still on the file shows the old number.
  function linesNow(w, t = now) {
    const r = rosAt(daily(t)), T = lineTable(w, Math.max(0, r.season === season ? w - r.asofWeek - 1 : 0), t);
    return { cols: T.cols, p: Object.fromEntries(Object.entries(T.p).map(([id, v]) => [id, hash(`${id}|moved`) < 0.2 ? v.map(x => r2(x * 1.25)) : v])) };
  }
  const schedule = (y, t = now) => (y === season ? KO : y === season + 1 || y === season - 1 ? [] : []).map(g => ({ status: st(g, t), date: g.date, home: g.home, away: g.away, week: g.week, game_id: g.id }));
  function projections(url, t = now) {
    const u = new URL(url), pos = u.searchParams.getAll('position[]'), w = +u.pathname.split('/').pop(), row = (id, stats) => { const g = gameOf(w, tmOf(id)), tm = SITE[tmOf(id)] || tmOf(id), p = posOf(id), nm = nameOf(id); return { status: null, date: g.date, week: w, season: String(season), season_type: 'regular', player_id: id, team: tm, opponent: g.home === tm ? g.away : g.home, game_id: g.id, stats, player: { position: p === 'DST' ? 'DEF' : p, first_name: nm.split(' ')[0], last_name: nm.split(' ').slice(1).join(' '), team: tm, injury_status: (story.hurt === id && w === W) || t >= outFrom(id) ? 'Out' : back.has(id) ? 'IR' : listed.has(id) ? 'Out' : inj0[id]?.[0] || null } }; };
    if (pos.includes('K')) return TEAMS.filter(tm => gameOf(w, tm) && names[kd0.teams[tm]?.kicker]).map(tm => row(String(kd0.teams[tm].kicker), { fgm: 1.7, fgm_30_39: 0.9, fgm_40_49: 0.6, fgm_50p: 0.2, fgmiss_40_49: 0.2, xpm: 2.2, pts_ppr: 8, gp: 1 }));
    const T = linesNow(w, t), pjs = Object.entries(T.p).filter(([id]) => pos.includes(posOf(id))).map(([id, v]) => { const s = Object.fromEntries(T.cols.map((c, i) => [c, v[i]]).filter(([, x]) => x)); return row(id, { ...s, gp: 1, pts_ppr: r2((s.pass_yd || 0) * 0.04 + (s.pass_td || 0) * 4 - (s.pass_int || 0) + ((s.rush_yd || 0) + (s.rec_yd || 0)) * 0.1 + ((s.rush_td || 0) + (s.rec_td || 0)) * 6 + (s.rec || 0) - 2 * (s.fum_lost || 0) + 2 * ((s.pass_2pt || 0) + (s.rush_2pt || 0) + (s.rec_2pt || 0))) }); });
    return pjs;
  }
  const clean = () => tmpDirs.forEach(d => fs.rmSync(d, { recursive: true, force: true }));
  return { now, season, LG, KO, nfl, W, me: String(me), order, story, lastWeek, regEnd, roundWeeks, rosters, lineups, sleeper, espn, file, schedule, projections, linesNow, games, gameOf, st, startedAt, tmOf, posOf, nameOf, pts, full, healthy, usual, daily, clock, games_done: done, wb, weekRows, recordsThru, clean };
}
