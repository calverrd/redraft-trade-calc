/* Drafts under a plan, then a season played out to a champion (J171, PLAN.md; built and run by lab.py). Grown from scripts/preseason/draft_sim.c: the
 * same drafters, lineups and waiver fill-ins. New: plans that count ("one RB by the end of round 2"), league sizes up to 24, a head-to-head season with
 * playoffs, and each draft slot printed by itself.
 *
 * usage: strategy_sim file teams QB RB WR TE flex rounds draws noise prior_games last_regular_week playoff_teams schedules [drafts to trace]
 * file:  players orders plans   waiver points per game (QB RB WR TE)
 *        per plan: order, first slot it holds for (1 = all; else the plan `other` for earlier slots), other,
 *                  then for each round 1-16: least QB RB WR TE by its end, most QB RB WR TE through it, most QB + TE through it
 *        per player: position adp expected_points_per_game  points in weeks 1-17 (-999 = didn't play)  one value per order
 * out:   per plan and slot: plan slot points_over_the_league first_in_points made_playoffs champion  players at QB RB WR TE */
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#define MAXP 1000
#define MAXO 8
#define MAXL 64
#define MAXT 24
#define DNP -900.0
static int np, no, nl, pos[MAXP], T, Q[4], FLEX, ROUNDS, ord[MAXL], from[MAXL], other[MAXL], lo[MAXL][17][4], hi[MAXL][17][4], joint[MAXL][17];
static double adp[MAXP], prior[MAXP], pts[MAXP][18], val[MAXO][MAXP], waiver[4], ex[18][MAXP];
static unsigned long long rs;
static double uniform(void) { rs ^= rs << 13; rs ^= rs >> 7; rs ^= rs << 17; return (rs >> 11) * (1.0 / 9007199254740992.0); }
static double normal(void) { double a = uniform(), b = uniform(); if (a < 1e-300) a = 1e-300; return sqrt(-2 * log(a)) * cos(6.283185307179586 * b); }
/* usual drafting sense, as in draft_sim.c: one QB and one TE through round 9, two at most, at most 7 RBs and 8 WRs, every starting spot filled by the end */
static int allowed(const int *c, int p, int round) {
    int left = ROUNDS - round + 1, need = 0;
    if ((p == 0 || p == 3) && (c[p] >= 2 || (c[p] >= 1 && round <= 9))) return 0;
    if ((p == 1 && c[1] >= 7) || (p == 2 && c[2] >= 8)) return 0;
    for (int k = 0; k < 4; k++) { int x = Q[k] - c[k] - (k == p); if (x > 0) need += x; }
    return need <= left - 1;
}
/* may a team on plan l take position p in this round? Its most, and no later least put out of reach by this pick */
static int planned(int l, const int *c, int p, int round) {
    if (c[p] + 1 > hi[l][round][p]) return 0;
    if ((p == 0 || p == 3) && c[0] + c[3] + 1 > joint[l][round]) return 0;
    for (int r = round; r <= ROUNDS && r <= 16; r++) { int need = 0; for (int k = 0; k < 4; k++) { int x = lo[l][r][k] - c[k] - (k == p); if (x > 0) need += x; } if (need > r - round) return 0; }
    return 1;
}
static double lineup(const int *team, int n, int w) {
    double e[4][32], a[4][32], s = 0; int m[4] = {0, 0, 0, 0}, u[4] = {0, 0, 0, 0};
    for (int i = 0; i < n; i++) {
        int j = team[i], p = pos[j], k; if (pts[j][w] < DNP) continue;
        for (k = m[p]++; k > 0 && e[p][k - 1] < ex[w][j]; k--) { e[p][k] = e[p][k - 1]; a[p][k] = a[p][k - 1]; }
        e[p][k] = ex[w][j]; a[p][k] = pts[j][w];
    }
    for (int p = 0; p < 4; p++) for (int k = 0; k < Q[p]; k++) { if (u[p] < m[p] && e[p][u[p]] >= waiver[p]) s += a[p][u[p]++]; else s += waiver[p]; }
    for (int k = 0; k < FLEX; k++) {
        int best = -1; double w0 = waiver[1] > waiver[2] ? waiver[1] : waiver[2], be = w0;
        for (int p = 1; p < 4; p++) if (u[p] < m[p] && e[p][u[p]] > be) { be = e[p][u[p]]; best = p; }
        s += best < 0 ? w0 : a[best][u[best]++];
    }
    return s;
}
int main(int argc, char **v) {
    if (argc < 15) return 2;
    int trace = argc > 15 ? atoi(v[15]) : 0;      /* the self-test's: print our picks in this many drafts a slot */
    FILE *f = fopen(v[1], "r"); if (!f) return 2;
    T = atoi(v[2]); for (int k = 0; k < 4; k++) Q[k] = atoi(v[3 + k]);
    FLEX = atoi(v[7]); ROUNDS = atoi(v[8]); int draws = atoi(v[9]); double noise = atof(v[10]), games = atof(v[11]); int REG = atoi(v[12]), PO = atoi(v[13]), SCH = atoi(v[14]), LAST = REG + (PO == 4 ? 2 : 3);
    if (fscanf(f, "%d %d %d %lf %lf %lf %lf", &np, &no, &nl, waiver, waiver + 1, waiver + 2, waiver + 3) != 7 || np > MAXP || no > MAXO || nl > MAXL || T > MAXT || ROUNDS > 16 || LAST > 17 || (PO != 4 && PO != 6)) return 2;
    for (int l = 0; l < nl; l++) { if (fscanf(f, "%d %d %d", &ord[l], &from[l], &other[l]) != 3) return 2; for (int r = 1; r <= 16; r++) { for (int k = 0; k < 4; k++) if (fscanf(f, "%d", &lo[l][r][k]) != 1) return 2; for (int k = 0; k < 4; k++) if (fscanf(f, "%d", &hi[l][r][k]) != 1) return 2; if (fscanf(f, "%d", &joint[l][r]) != 1) return 2; } }
    for (int i = 0; i < np; i++) { if (fscanf(f, "%d %lf %lf", &pos[i], &adp[i], &prior[i]) != 3) return 2; for (int w = 1; w <= 17; w++) if (fscanf(f, "%lf", &pts[i][w]) != 1) return 2; for (int o = 0; o < no; o++) if (fscanf(f, "%lf", &val[o][i]) != 1) return 2; }
    for (int i = 0; i < np; i++) { double s = 0; int n = 0; for (int w = 1; w <= 17; w++) { ex[w][i] = (games * prior[i] + s) / (games + n); if (pts[i][w] > DNP) { s += pts[i][w]; n++; } } }
    for (int l0 = 0; l0 < nl; l0++) for (int slot = 0; slot < T; slot++) {
        int l = slot + 1 >= from[l0] ? l0 : other[l0]; double margin = 0, first = 0, playoffs = 0, title = 0, cnt[4] = {0, 0, 0, 0}; long runs = 0;
        for (int d = 0; d < draws; d++) {
            static double price[MAXT][MAXP], x[MAXT][18]; static int taken[MAXP]; int team[MAXT][32], n[MAXT] = {0}, c[MAXT][4]; double total[MAXT] = {0}, others = 0; int rank = 1;
            rs = 88172645463325252ULL ^ ((unsigned long long)(d + 1) * 2654435761ULL) ^ ((unsigned long long)(slot + 1) * 40503ULL << 20);
            for (int q = 0; q < 8; q++) uniform();
            for (int t = 0; t < T; t++) for (int i = 0; i < np; i++) price[t][i] = adp[i] * exp(noise * normal());
            memset(taken, 0, sizeof taken); memset(c, 0, sizeof c);
            for (int r = 1; r <= ROUNDS; r++) for (int k = 0; k < T; k++) {
                int t = r & 1 ? k : T - 1 - k, b = -1, ok[4], c0[4]; double bv = -1e18; memcpy(c0, c[t], sizeof c0);
                for (int p = 0, any = 0; p < 4; p++) { ok[p] = allowed(c[t], p, r) && (t != slot || planned(l, c[t], p, r)); any |= ok[p]; if (p == 3 && !any) for (int g = 0; g < 4; g++) ok[g] = allowed(c[t], g, r); }   /* a plan that can't be kept gives way */
                for (int i = 0; i < np; i++) { if (taken[i] || !ok[pos[i]]) continue; double y = t == slot ? val[ord[l]][i] : -price[t][i]; if (y > bv) { bv = y; b = i; } }
                if (b >= 0) { taken[b] = 1; team[t][n[t]++] = b; c[t][pos[b]]++; if (t == slot && d < trace) printf("T %d %d %d %d %d %d %d\n", l0, slot + 1, d, r, pos[b], b, planned(l, c0, pos[b], r)); }
            }
            for (int t = 0; t < T; t++) for (int w = 1; w <= LAST; w++) { x[t][w] = lineup(team[t], n[t], w); if (w <= REG) total[t] += x[t][w]; }
            for (int t = 0; t < T; t++) if (t != slot) { rank += total[t] > total[slot]; others += total[t]; }
            margin += (total[slot] - others / (T - 1)) / REG; first += rank == 1;
            for (int s = 0; s < SCH; s++) {
                double win[MAXT] = {0}; int o[MAXT], seed[MAXT];
                for (int w = 1; w <= REG; w++) { for (int t = 0; t < T; t++) o[t] = t; for (int t = T - 1; t > 0; t--) { int j = (int)(uniform() * (t + 1)), q = o[t]; o[t] = o[j]; o[j] = q; }
                    for (int t = 0; t + 1 < T; t += 2) { int a = o[t], b = o[t + 1]; if (x[a][w] > x[b][w]) win[a]++; else if (x[a][w] < x[b][w]) win[b]++; else { win[a] += .5; win[b] += .5; } } }
                for (int t = 0; t < T; t++) seed[t] = t;
                for (int a = 0; a < PO; a++) for (int b = a + 1; b < T; b++) { int p = seed[a], q = seed[b]; if (win[q] > win[p] || (win[q] == win[p] && total[q] > total[p])) { seed[a] = q; seed[b] = p; } }
                for (int a = 0; a < PO; a++) playoffs += seed[a] == slot;
                int alive[6], m = PO, w = REG + 1; for (int a = 0; a < PO; a++) alive[a] = seed[a];
                if (PO == 6) { int a = x[alive[2]][w] >= x[alive[5]][w] ? 2 : 5, b = x[alive[3]][w] >= x[alive[4]][w] ? 3 : 4, hi_ = a < b ? a : b, lo_ = a < b ? b : a; int p = alive[hi_], q = alive[lo_]; alive[2] = p; alive[3] = q; m = 4; w++; }   /* seeds 1 and 2 rest; then best against worst left */
                int p = x[alive[0]][w] >= x[alive[3]][w] ? alive[0] : alive[3], q = x[alive[1]][w] >= x[alive[2]][w] ? alive[1] : alive[2]; w++; (void)m;
                title += (x[p][w] >= x[q][w] ? p : q) == slot;
            }
            runs++; for (int p = 0; p < 4; p++) cnt[p] += c[slot][p];
        }
        printf("%d %d %.5f %.5f %.5f %.5f %.2f %.2f %.2f %.2f\n", l0, slot + 1, margin / runs, first / runs, playoffs / runs / SCH, title / runs / SCH, cnt[0] / runs, cnt[1] / runs, cnt[2] / runs, cnt[3] / runs);
    }
    return 0;
}
