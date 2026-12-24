// Scoring extras: first downs, 40-yard plays, long touchdowns, catches by length and yardage bonuses, worked out from a projected stat line's yards, catches, carries and touchdowns.
//
// Why: Sleeper projects some of these and gets them badly wrong, the same way every season (2018-2026: first downs 2.2-2.6 times what players get, catches of 40+ yards 4-5
// times, of 20-29 yards 2.3 times), others it doesn't project (yardage bonuses), and the rest-of-season line has none of them. About a third of the public leagues we've read score at
// least one. Tested on 2021-2025, each season by a fit on earlier ones, in the scoring of 333 such leagues: squared error 87.1 -> 84.4 a player-week, 5 of 5 seasons; in the 106 that count first downs
// 145.6 -> 137.2. 2026, looked at once: 138.8 -> 132.9. scripts/backtests/scoring_extras/. Which of two players at a position to start hardly changes; how much a quarterback is worth against a
// back does. A rate of a player's own was tried and didn't help.

// stat -> [the projected stats it comes from, {position: a rate for each of them}]. Fit on 2021-2025 (Sleeper's projections against what happened).
export const RATES = {
  pass_fd: [['pass_yd'], { QB: [0.04] }],
  rush_fd: [['rush_att', 'rush_yd'], { QB: [0.2672, 0.0089], RB: [0.082, 0.0251], WR: [0.0, 0.0401], TE: [0.0, 0.0921] }],
  rec_fd: [['rec_yd', 'rec'], { RB: [0.0119, 0.1974], WR: [0.0236, 0.2079], TE: [0.0382, 0.046] }],
  pass_cmp_40p: [['pass_yd'], { QB: [0.0019] }],
  rush_40p: [['rush_yd'], { QB: [0.0005], RB: [0.0011], WR: [0.0012], TE: [0.0027] }],
  rec_40p: [['rec_yd'], { RB: [0.0012], WR: [0.0024], TE: [0.0008] }],
  pass_td_40p: [['pass_td'], { QB: [0.106] }],
  pass_td_50p: [['pass_td'], { QB: [0.0639] }],
  rush_td_40p: [['rush_td'], { QB: [0.0239], RB: [0.0713], WR: [0.1192] }],
  rush_td_50p: [['rush_td'], { QB: [0.013], RB: [0.0469], WR: [0.0477] }],
  rec_td_40p: [['rec_td'], { RB: [0.0742], WR: [0.1411], TE: [0.0347] }],
  rec_td_50p: [['rec_td'], { RB: [0.0494], WR: [0.0851], TE: [0.0187] }],
  pass_int_td: [['pass_int'], { QB: [0.0813] }],
  rec_0_4: [['rec'], { RB: [0.3069], WR: [0.1382], TE: [0.1735] }],
  rec_5_9: [['rec'], { RB: [0.3495], WR: [0.3176], TE: [0.3812] }],
  rec_10_19: [['rec'], { RB: [0.2077], WR: [0.3177], TE: [0.3102] }],
  rec_20_29: [['rec'], { RB: [0.0407], WR: [0.1023], TE: [0.0888] }],
  rec_30_39: [['rec'], { RB: [0.0109], WR: [0.0369], TE: [0.0235] }]
};
// bonus -> [the projected number it hangs on, the least of it worth looking at, {position: [a, b]}]: chance = 1 / (1 + e^-(a + b ln x)). Sleeper pays the 100-yard bonus for 100-199 yards and
// the 200-yard one instead of it above that (300-399 and 400+ for passing), so these are the chances of landing in each range.
export const ODDS = {
  bonus_pass_yd_300: ['pass_yd', 100, { QB: [-23.778, 4.031] }],
  bonus_pass_yd_400: ['pass_yd', 100, { QB: [-33.099, 5.265] }],
  bonus_rush_yd_100: ['rush_yd', 15, { QB: [-18.882, 4.036], RB: [-12.912, 2.701] }],
  bonus_rush_yd_200: ['rush_yd', 15, { RB: [-31.772, 6.149] }],
  bonus_rec_yd_100: ['rec_yd', 15, { RB: [-11.477, 1.995], WR: [-13.521, 2.842], TE: [-16.1, 3.417] }],
  bonus_rec_yd_200: ['rec_yd', 15, { WR: [-27.889, 5.223] }],
  bonus_rush_rec_yd_100: ['rush_rec_yd', 20, { QB: [-18.005, 3.815], RB: [-13.862, 2.95], WR: [-13.422, 2.818], TE: [-15.998, 3.396] }],
  bonus_rush_rec_yd_200: ['rush_rec_yd', 20, { RB: [-31.108, 5.883], WR: [-30.268, 5.752] }],
  bonus_pass_cmp_25: ['pass_cmp', 10, { QB: [-13.806, 4.184] }],
  bonus_rush_att_20: ['rush_att', 5, { RB: [-12.472, 4.1] }]
};
// Passing numbers the rest-of-season line leaves out, from attempts; fumbles from fumbles lost (2021-2025). Sleeper's own weekly numbers for these are about right (0.9-1.1 times), so next
// week keeps them.
const FROM_ATT = { pass_cmp: 0.648, pass_inc: 0.352, pass_sack: 0.072 }, FUM = { QB: 2.46, RB: 1.76, WR: 1.92, TE: 2.11 };
const POSITIONS = ['QB', 'RB', 'WR', 'TE'], FD_BONUS = { QB: 'bonus_fd_qb', RB: 'bonus_fd_rb', WR: 'bonus_fd_wr', TE: 'bonus_fd_te' };
/** Scoring keys worked out here, whatever the source says. */
export const EXTRA_KEYS = new Set([...Object.keys(RATES), ...Object.keys(ODDS), ...Object.values(FD_BONUS)]);
/** ... and those only a rest-of-season line needs. */
export const LINE_KEYS = new Set([...EXTRA_KEYS, ...Object.keys(FROM_ATT), 'fum']);

/** {key: expected number a game} for one player: line = {Sleeper stat key: projected number a game}. */
export function extras(line, pos) {
  const x = k => (k === 'rush_rec_yd' ? (line.rush_yd || 0) + (line.rec_yd || 0) : line[k] || 0), out = {};
  if (!POSITIONS.includes(pos)) return out;
  for (const [k, [from, by]] of Object.entries(RATES)) out[k] = by[pos] ? Math.max(0, from.reduce((a, f, i) => a + by[pos][i] * x(f), 0)) : 0;
  for (const [k, [from, least, by]] of Object.entries(ODDS)) { const v = x(from); out[k] = by[pos] && v >= least ? 1 / (1 + Math.exp(-(by[pos][0] + by[pos][1] * Math.log(v)))) : 0; }
  out[FD_BONUS[pos]] = out.rush_fd + out.rec_fd + out.pass_fd;   // Sleeper's bonus per first down at a position counts a quarterback's passing ones too
  return out;
}

/** Points a game from the extras a league scores. */
export function extraPoints(line, pos, scoring, keys = EXTRA_KEYS) {
  if (!Object.keys(scoring || {}).some(k => scoring[k] && keys.has(k))) return 0;
  let l = line; const add = {};
  if (keys === LINE_KEYS) { for (const [k, r] of Object.entries(FROM_ATT)) add[k] = r * (line.pass_att || 0); add.fum = (FUM[pos] || 0) * (line.fum_lost || 0); l = { ...line, ...add }; }
  return Object.entries({ ...add, ...extras(l, pos) }).reduce((a, [k, v]) => a + (scoring[k] || 0) * v, 0);
}

// Sleeper's scoring keys in words, for the pages that say what a number counts or leaves out (Dec 24, tab audit: a league with yardage bonuses read "bonus_rec_yd_100, rush_td_50p").
const YDS = { pass: 'passing', rush: 'rushing', rec: 'receiving', rush_rec: 'rushing and receiving' }, FD_POS = { qb: 'quarterbacks', rb: 'backs', wr: 'receivers', te: 'tight ends' };
const WORDS = { pass_cmp: 'completions', pass_inc: 'incompletions', pass_sack: 'sacks taken', pass_int_td: 'interceptions returned for a touchdown', fum: 'fumbles', bonus_pass_cmp_25: '25-completion games', bonus_rush_att_20: '20-carry games' };
export function scoringName(k) {
  if (WORDS[k]) return WORDS[k];
  let m;
  if ((m = /^(pass|rush|rec)_fd$/.exec(k))) return `${YDS[m[1]]} first downs`;
  if ((m = /^bonus_fd_(qb|rb|wr|te)$/.exec(k))) return `first downs by ${FD_POS[m[1]]}`;
  if ((m = /^bonus_(pass|rush|rec|rush_rec)_yd_(\d+)$/.exec(k))) return `${m[2]}-yard ${YDS[m[1]]} games`;
  if ((m = /^(pass|rush|rec)_td_(\d+)p$/.exec(k))) return `${m[2]}+ yard ${YDS[m[1]]} touchdowns`;
  if ((m = /^(pass_cmp|rush|rec)_(\d+)p$/.exec(k))) return `${m[2]}+ yard ${{ pass_cmp: 'completions', rush: 'rushes', rec: 'catches' }[m[1]]}`;
  if ((m = /^rec_(\d+)_(\d+)$/.exec(k))) return `catches of ${m[1]} to ${m[2]} yards`;
  return k.replace(/_/g, ' ');
}
