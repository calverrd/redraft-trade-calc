// The next draft of a keeper league: its planned keepers (the Keepers tab's rules and locks), the round or price each costs, and who picks where.
// The Draft tab's plan and the draft guide's My picks read it from here, so the two can't differ. null for a league that keeps nobody.
import { marketFormat } from '../engines/trade.js?v=0e4b964c';
import { buildKeeperCtx, solve } from '../engines/keeper.js?v=5987267d';
import { savedKeeperRules, savedKeeperLocks } from './keepers.js?v=331c4983';

export function nextDraft(state, values, index) {
  if (state?.mode !== 'keeper') return null;
  const ctx = buildKeeperCtx({ state, values, format: marketFormat(state.settings), names: id => index.player(id), rules: savedKeeperRules(state.leagueId), locks: savedKeeperLocks(state.leagueId) });
  const res = solve(ctx);
  const kept = [...res.kept].map(pid => ({ playerId: pid, teamId: res.keeperTeam.get(pid), round: res.effRound.get(pid) ?? ctx.seqOf(pid)[0], cost: ctx.seqOf(pid)[0] }));
  const slotToTeam = Object.fromEntries(Object.entries(ctx.teamSlot).map(([t, s]) => [String(s), t]));
  return { kept, slotToTeam, season: ctx.nextSeason, own: ctx.own, orderSet: ctx.orderSet };
}
