// J122, PLAN.md. node prices.mjs OUT.json: what the Trade Calc says today: the redraft value of the nth man at a position, and each round's price next year by league size and keepers a team.
// The league: this summer's draft by ADP as a snake, nobody dropped since, a player costs one round less than he was drafted in (the site's rules), in season (the picks are next year's).
import fs from 'node:fs'; import path from 'node:path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..') + '/', J = f => JSON.parse(fs.readFileSync(ROOT + f, 'utf8'));
const K = await import(ROOT + 'assets/js/engines/keeper.js'), { makeIndex } = await import(ROOT + 'assets/js/adapters/players.js');
const values = { ...J('data/values_redraft.json'), next: J('data/preseason/next_season.json') }, index = makeIndex(J('data/players.json')), names = id => index.player(String(id));
const adp = J('data/preseason/2026.json').players.filter(p => p.adp).sort((a, b) => a.adp - b.adp).map(p => ({ id: String(p.id), pos: p.pos })), out = { curve: {}, price: {}, where: {} };
for (const rec of ['0', '05', '1']) {
  const fmt = `1qb-ppr${rec}`, c = out.curve[rec] = { QB: [], RB: [], WR: [], TE: [] }; for (const [id, v] of values.formats[fmt]) if (v > 0) c[names(id)?.pos]?.push(v); for (const p in c) c[p].sort((a, b) => b - a);
  for (let N = 8; N <= 14; N++) for (let k = 1; k <= 5; k++) {
    const R = Math.min(15, Math.floor(adp.length / N)), roster = Array.from({ length: N }, () => []), players = {}, hist = {};
    adp.slice(0, N * R).forEach(({ id, pos }, i) => { const r = Math.floor(i / N) + 1, s = i % N, t = r % 2 ? s : N - 1 - s; roster[t].push(id); players[id] = { name: id, pos, nflTeam: '' }; hist[id] = { round: r, amount: null, kept: 0, reset: false }; });
    const state = { season: 2026, currentWeek: 8, draftType: 'snake', mode: 'keeper', platform: 'sleeper', settings: { numTeams: N, starterSlots: [], benchSlots: 6, keeper: { keepersPerTeam: k } }, players, tradedPicks: [], draft: { status: 'complete', rounds: 15, picks: [] },
      keeperHistory: { draftSeason: 2026, players: hist }, teams: roster.map((r, i) => ({ teamId: String(i + 1), name: '', roster: r, ir: [], record: { wins: 0, losses: 0, ties: 0 }, pf: 0 })) };
    const ctx = K.buildKeeperCtx({ state, values, format: fmt, names }), res = K.solve(ctx); if (res.kept.size < N * k * 0.6) throw new Error(`${N} teams, ${k}: only ${res.kept.size} kept`);
    (out.price[rec] ||= {})[`${N}-${k}`] = res.curve.roundAvg.slice(1, 16).map(v => Math.round(v)); (out.where[rec] ||= {})[`${N}-${k}`] = K.pickBuys(ctx, res.curve).map(b => b.now && Math.round(b.now));
  }
}
fs.writeFileSync(process.argv[2], JSON.stringify(out)); console.log('12 teams, 3 keepers, PPR: rounds', out.price['1']['12-3'].join(' '), '| the men they buy', out.where['1']['12-3'].join(' '), '| best back', out.curve['1'].RB[0], 'tenth', out.curve['1'].RB[9]);
