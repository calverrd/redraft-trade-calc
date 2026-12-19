// A made-up 12-team Sleeper league for the automated site checks. Players come from the repo's own ktc.json (public
// player ids); owners are "Team 1" to "Team 12". No real league, team or manager is used.
import fs from 'fs';

export const LEAGUE_ID = '900000000000000001';

// a small deterministic random number generator, so every run builds the same league
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }

// opts (Dec 14, check_calc_picks.mjs): n teams (even), sf (a superflex slot), rounds (draft rounds); the defaults are the
// league every other check uses, unchanged
export function buildLeague(root, { n: nTeams = 12, sf = true, rounds = 4 } = {}) {
  const ktc = JSON.parse(fs.readFileSync(`${root}/ktc.json`, 'utf8')).players
    .filter(p => p.sleeperId && ['QB', 'RB', 'WR', 'TE'].includes(p.position))
    .sort((a, b) => (b.superflexValues?.value || 0) - (a.superflexValues?.value || 0));
  const n = nTeams, L = LEAGUE_ID, R = rng(115);
  const rosterPositions = ['QB', 'RB', 'RB', 'WR', 'WR', 'TE', 'FLEX', 'FLEX', ...(sf ? ['SUPER_FLEX'] : ['FLEX']), ...Array(15).fill('BN'), 'IR', 'IR'];
  // snake draft of the top 24 x 12 players by value
  const teams = Array.from({ length: n }, () => []);
  ktc.slice(0, 24 * n).forEach((p, i) => { const rd = Math.floor(i / n), k = i % n; teams[rd % 2 ? n - 1 - k : k].push(String(p.sleeperId)); });
  const users = teams.map((_, i) => ({ user_id: `u${i + 1}`, display_name: `Team${i + 1}`, metadata: { team_name: `Team ${i + 1}` } }));
  const rec = teams.map(() => ({ w: 0, l: 0, pf: 0, pa: 0 }));
  const body = {};
  const weeks = 13;
  for (let w = 1; w <= weeks; w++) {
    const order = Array.from({ length: n }, (_, i) => i).sort(() => R() - 0.5);
    const rows = [];
    for (let m = 0; m < n / 2; m++) {
      const a = order[2 * m], b = order[2 * m + 1];
      [a, b].forEach(t => {
        const pl = teams[t], st = pl.slice(0, 9), pts = Math.round((90 + 50 * R()) * 100) / 100;
        const each = Math.floor((pts / st.length) * 100) / 100, sp = st.map(() => each);
        sp[0] = Math.round((pts - each * (st.length - 1)) * 100) / 100;
        const pp = {}; pl.forEach(id => { pp[id] = 1.1; }); st.forEach((id, j) => { pp[id] = sp[j]; });
        rows.push({ roster_id: t + 1, matchup_id: m + 1, points: pts, starters: st, starters_points: sp, players: pl, players_points: pp });
      });
      const ra = rows[rows.length - 2], rb = rows[rows.length - 1];
      rec[a].pf += ra.points; rec[a].pa += rb.points; rec[b].pf += rb.points; rec[b].pa += ra.points;
      if (ra.points >= rb.points) { rec[a].w++; rec[b].l++; } else { rec[b].w++; rec[a].l++; }
    }
    body[`/league/${L}/matchups/${w}`] = rows;
  }
  const rosters = teams.map((pl, i) => ({
    roster_id: i + 1, owner_id: `u${i + 1}`, players: pl, reserve: [], taxi: [], starters: pl.slice(0, 9),
    settings: { wins: rec[i].w, losses: rec[i].l, ties: 0, fpts: Math.floor(rec[i].pf), fpts_decimal: 0, ppts: Math.floor(rec[i].pf * 1.1), ppts_decimal: 0, fpts_against: Math.floor(rec[i].pa), fpts_against_decimal: 0 }
  }));
  const league = {
    league_id: L, name: 'Test League', season: '2026', status: 'in_season', total_rosters: n, roster_positions: rosterPositions,
    scoring_settings: { pass_yd: 0.04, pass_td: 4, pass_int: -1, pass_2pt: 2, rush_yd: 0.1, rush_td: 6, rush_2pt: 2, rec: 1, rec_yd: 0.1, rec_td: 6, rec_2pt: 2, fum_lost: -2 },
    settings: { playoff_teams: 6, playoff_week_start: 15, num_teams: n, type: 2, reserve_slots: 2, taxi_slots: 0, draft_rounds: rounds, leg: 14 }
  };
  // a few trades for the trade history and the Auto fit (one-for-one and uneven)
  const now = Date.now(), day = 864e5, tx = []; let id = 1;
  const trade = (ra, rb, aGets, bGets, age) => {
    const adds = {}, drops = {};
    aGets.forEach(s => { adds[s] = ra; drops[s] = rb; }); bGets.forEach(s => { adds[s] = rb; drops[s] = ra; });
    tx.push({ type: 'trade', status: 'complete', transaction_id: `t${id++}`, roster_ids: [ra, rb], adds, drops, draft_picks: [], waiver_budget: [], created: now - age * day, status_updated: now - age * day });
  };
  const pl = i => teams[i] || [];   // (Dec 14) smaller leagues skip the trades between teams they don't have
  const trade0 = trade; const tradeIf = (ra, rb, ...x) => (ra <= n && rb <= n ? trade0(ra, rb, ...x) : null);
  tradeIf(1, 2, [pl(1)[3]], [pl(0)[3]], 3);
  tradeIf(3, 4, [pl(3)[5], pl(3)[6]], [pl(2)[4]], 10);
  tradeIf(5, 6, [pl(5)[7]], [pl(4)[7]], 20);
  tradeIf(7, 8, [pl(7)[8]], [pl(6)[8], pl(6)[9]], 35);
  tradeIf(9, 10, [pl(9)[10]], [pl(8)[10]], 50);
  tradeIf(11, 12, [pl(11)[11], pl(11)[12]], [pl(10)[11]], 60);
  body[`/league/${L}`] = league;
  body[`/league/${L}/users`] = users;
  body[`/league/${L}/rosters`] = rosters;
  body[`/league/${L}/traded_picks`] = [];
  body[`/league/${L}/transactions/1`] = tx;
  body['/state/nfl'] = { season: '2026', season_type: 'regular', week: 14, display_week: 14, leg: 14, league_season: '2026' };
  return { L, body };
}
