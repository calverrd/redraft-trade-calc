// Made-up test data for the Phase 1 checks. No real league, team, manager or player: every id and name here is
// invented (player ids 1001+, ESPN ids 900001+, league ids 9000...). Deterministic, so every run builds the same data.

export const TEAMS = ['ARI', 'ATL', 'BAL', 'BUF', 'CAR', 'CHI', 'CIN', 'CLE', 'DAL', 'DEN', 'DET', 'GB', 'HOU', 'IND', 'JAX', 'KC',
  'LAC', 'LAR', 'LV', 'MIA', 'MIN', 'NE', 'NO', 'NYG', 'NYJ', 'PHI', 'PIT', 'SEA', 'SF', 'TB', 'TEN', 'WAS'];
const POSITIONS = ['QB', 'RB', 'RB', 'WR', 'WR', 'WR', 'TE', 'K'];

/** A players.json in the builder's format: 400 made-up players + the 32 team defenses. */
export function playersJson() {
  const p = {};
  for (let i = 0; i < 400; i++) {
    const sid = String(1001 + i), pos = POSITIONS[i % POSITIONS.length];
    p[sid] = [`Test ${pos} ${sid}`, pos, TEAMS[i % 32], String(900001 + i), 50000 + i, `00-90${String(i).padStart(5, '0')}`];
  }
  for (const t of TEAMS) p[t] = [`${t} Defense`, 'DST', t, null, null, null];
  return { updated: '2026-12-18T00:00:00Z', fields: ['name', 'pos', 'team', 'espn', 'fc', 'gsis'], count: Object.keys(p).length, p };
}

export const SLEEPER_LEAGUE = '900000000000000002';
export const SLEEPER_DRAFT = '900000000000000003';

/** Sleeper API responses for a 10-team keeper league (snake draft, 1 keeper each), keyed by path. */
export function sleeperBodies({ type = 1, week = 14 } = {}) {
  const n = 10, L = SLEEPER_LEAGUE;
  const rosterPositions = ['QB', 'RB', 'RB', 'WR', 'WR', 'TE', 'FLEX', 'SUPER_FLEX', 'K', 'DEF', 'DL', ...Array(6).fill('BN'), 'IR'];
  const ids = Array.from({ length: 400 }, (_, i) => String(1001 + i));
  const rosters = Array.from({ length: n }, (_, t) => {
    const pl = ids.slice(t * 16, t * 16 + 15);
    pl.push(TEAMS[t]);                       // a team defense
    if (t === 0) pl.push('7777');            // an IDP player (not a fantasy position): left out with a warning
    return {
      roster_id: t + 1, owner_id: `u${t + 1}`, co_owners: t === 1 ? ['u99'] : null, players: pl, reserve: [pl[14]], taxi: null,
      settings: { wins: t % 8, losses: 13 - (t % 8), ties: 0, fpts: 1200 + t, fpts_decimal: 55, fpts_against: 1150 + t, fpts_against_decimal: 5, waiver_budget_used: t * 3, division: (t % 2) + 1 }
    };
  });
  const users = rosters.map(r => ({ user_id: r.owner_id, display_name: `Manager${r.roster_id}`, metadata: r.roster_id % 3 ? { team_name: `Team ${r.roster_id}` } : {} }));
  const body = {
    [`/league/${L}`]: {
      league_id: L, name: 'Test League', season: '2026', status: 'in_season', total_rosters: n, draft_id: SLEEPER_DRAFT,
      roster_positions: rosterPositions,
      scoring_settings: { pass_yd: 0.04, pass_td: 4, pass_int: -2, rush_yd: 0.1, rush_td: 6, rec: 1, rec_yd: 0.1, rec_td: 6, bonus_rec_te: 0.5, fum_lost: -2 },
      settings: { type, playoff_teams: 6, playoff_week_start: 15, trade_deadline: 13, reserve_slots: 1, waiver_type: 2, waiver_budget: 100, max_keepers: 1, divisions: 2 },
      metadata: { division_1: 'North', division_2: 'South' }
    },
    [`/league/${L}/users`]: users,
    [`/league/${L}/rosters`]: rosters,
    [`/league/${L}/traded_picks`]: [{ season: '2027', round: 2, roster_id: 3, owner_id: 5, previous_owner_id: 3 }],
    [`/league/${L}/drafts`]: [{ draft_id: SLEEPER_DRAFT, type: 'snake', status: 'complete' }],
    '/state/nfl': { season: '2026', season_type: 'regular', week },
    [`/draft/${SLEEPER_DRAFT}`]: { draft_id: SLEEPER_DRAFT, type: 'snake', status: 'complete', season: '2026', settings: { rounds: 16, teams: n }, slot_to_roster_id: Object.fromEntries(rosters.map((r, i) => [String(i + 1), r.roster_id])) },
    [`/draft/${SLEEPER_DRAFT}/picks`]: [
      ...rosters.map((r, i) => ({ pick_no: i + 1, round: 1, roster_id: r.roster_id, player_id: r.players[0], is_keeper: i === 0 ? true : null, metadata: { amount: '' } })),
      // a drafted player who isn't in players.json: filled from the pick's own metadata
      { pick_no: 11, round: 2, roster_id: 10, player_id: '8888', is_keeper: null, metadata: { first_name: 'Late', last_name: 'Addition', position: 'WR', team: 'DET' } }
    ]
  };
  for (let w = 1; w <= Math.min(week, 18); w++) {
    body[`/league/${L}/matchups/${w}`] = rosters.map((r, i) => ({
      roster_id: r.roster_id, matchup_id: w >= 15 && i >= 6 ? null : Math.floor(i / 2) + 1, points: 100 + i + w / 10,
      starters: [...r.players.slice(0, 8), '0', r.players[15]], starters_points: [...Array(8).fill(10), 0, 7]   // '0' = an empty slot
    }));
  }
  return body;
}

export const stubFetchJson = body => async path => {
  if (!(path in body)) throw new Error(`no fixture for ${path}`);
  return JSON.parse(JSON.stringify(body[path]));
};

export const ESPN_LEAGUE = 9000001;
// GUIDs in ESPN's format; the first one doubles as the "user's" SWID in the private-sync check
export const GUIDS = Array.from({ length: 8 }, (_, i) => `{AAAAAAAA-BBBB-4CCC-8DDD-${String(100000000000 + i)}}`);

/** A raw ESPN v3 league response: 8 teams, auction draft with keepers, 1.5 TEP, a unmatched player, team defenses. */
export function espnRaw({ season = 2026 } = {}) {
  const n = 8;
  const entry = (espnId, slot, pos, pro) => ({ playerId: espnId, lineupSlotId: slot, playerPoolEntry: { appliedStatTotal: 9.5, player: { id: espnId, fullName: `ESPN Player ${espnId}`, defaultPositionId: pos, proTeamId: pro } } });
  const posId = { QB: 1, RB: 2, WR: 3, TE: 4, K: 5 };
  const teams = Array.from({ length: n }, (_, t) => {
    const entries = [];
    for (let k = 0; k < 14; k++) {
      const i = t * 14 + k, pos = POSITIONS[i % POSITIONS.length];
      entries.push(entry(900001 + i, k < 9 ? [0, 2, 2, 4, 4, 6, 23, 17, 20][k] : (k === 13 ? 21 : 20), posId[pos], (i % 32) + 1));
    }
    entries.push(entry(-16000 - [12, 1, 2, 3, 4, 5, 6, 7][t], 16, 16, [12, 1, 2, 3, 4, 5, 6, 7][t]));   // team defenses; -16012 = KC
    if (t === 0) entries.push(entry(990001, 20, 3, 9));                     // a real-looking ESPN id with no Sleeper match
    return {
      id: t + 1, name: t === 3 ? '' : `ESPN Team ${t + 1}`, location: 'Loc', nickname: `Nick${t + 1}`, owners: [GUIDS[t]], divisionId: t % 2,
      record: { overall: { wins: t, losses: 13 - t, ties: 0, pointsFor: 1400.5 + t, pointsAgainst: 1390.25 + t } },
      transactionCounter: { acquisitionBudgetSpent: t * 5 },
      roster: { entries }
    };
  });
  const schedule = [];
  for (let w = 1; w <= 14; w++) for (let m = 0; m < n / 2; m++) {
    const a = teams[m * 2], b = teams[m * 2 + 1];
    const side = t => ({ teamId: t.id, totalPoints: 110 + w, rosterForMatchupPeriod: { entries: t.roster.entries.slice(0, 10) } });
    schedule.push({ id: (w - 1) * 4 + m + 1, matchupPeriodId: w, home: side(a), away: side(b) });
  }
  schedule.push({ id: 999, matchupPeriodId: 15, home: { teamId: 1, totalPoints: 0 } });   // a future week: left out
  return {
    id: ESPN_LEAGUE, seasonId: season, scoringPeriodId: 14,
    settings: {
      name: 'ESPN Test', size: n,
      draftSettings: { type: 'AUCTION', auctionBudget: 200, keeperCount: 2, pickOrder: teams.map(t => t.id) },
      acquisitionSettings: { isUsingAcquisitionBudget: true, acquisitionBudget: 100 }, tradeSettings: { deadlineDate: Date.UTC(2026, 11, 2, 17) },
      scheduleSettings: { matchupPeriodCount: 14, playoffTeamCount: 4, divisions: [{ id: 0, name: 'East' }, { id: 1, name: 'West' }] },
      rosterSettings: { lineupSlotCounts: { 0: 1, 2: 2, 4: 2, 6: 1, 23: 1, 16: 1, 17: 1, 20: 5, 21: 1, 24: 0 } },
      scoringSettings: { scoringItems: [
        { statId: 3, points: 0.04 }, { statId: 4, points: 4 }, { statId: 20, points: -2 }, { statId: 24, points: 0.1 },
        { statId: 25, points: 6 }, { statId: 42, points: 0.1 }, { statId: 43, points: 6 }, { statId: 72, points: -2 },
        { statId: 53, points: 1, pointsOverrides: { 6: 1.5 } },   // 1 per catch, 1.5 for TEs
        { statId: 80, points: 3 }                                // a kicker rule: not mapped yet, reported
      ] }
    },
    members: GUIDS.map((g, i) => ({ id: g, displayName: `member${i}` })),
    teams,
    schedule,
    draftDetail: {
      drafted: true, inProgress: false,
      picks: [
        ...teams.map((t, i) => ({ overallPickNumber: i + 1, roundId: 1, teamId: t.id, playerId: t.roster.entries[0].playerId, keeper: i < 2, bidAmount: 40 - i })),
        { overallPickNumber: 9, roundId: 2, teamId: 1, playerId: 990002, keeper: false, bidAmount: 1 }   // unknown player, not rostered: dropped with a warning
      ]
    }
  };
}

/** A fake localStorage. */
export function memoryStorage() {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), dump: () => [...m.values()].join('\n') };
}
