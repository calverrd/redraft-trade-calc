/* Draft and season simulator for the Pre-Season tab's backtests (built and run by simulate.py).
 *
 * One season's drafted players go in. For every draft slot and many random drafts, one team drafts by a given order (or
 * an order plus a plan that limits which positions it may take in a round) while the others draft by ADP, each with its
 * own noise. Then the season is played with what every player really scored: each week every team starts the players it
 * would have expected most from (his draft price, blended with his scoring so far), never someone who didn't play, and
 * fills a hole with a waiver-level player. The same random drafts are used for every order, so orders compare fairly.
 *
 * usage: draft_sim file teams QB RB WR TE flex superflex rounds draws noise prior_games first_week last_week
 * file:  players orders  waiver points per game (QB RB WR TE)
 *        per order: a position mask for each of rounds 1-16 (1 QB, 2 RB, 4 WR, 8 TE; 15 = any)
 *        per player: position adp expected_points_per_game  points in weeks 1-17 (-999 = didn't play)  one value per order
 * out:   per order: order, points a week over the other teams' average, share of weekly all-play games won, share of
 *        seasons finished first in points, share in the top half, players drafted at QB RB WR TE
 */
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#define MAXP 1000
#define MAXO 48
#define MAXT 16
#define DNP -900.0

static int np, no, pos[MAXP], mask[MAXO][17], T, Q[4], FLEX, SF, ROUNDS, W0, W1;
static double adp[MAXP], prior[MAXP], pts[MAXP][18], val[MAXO][MAXP], waiver[4], ex[18][MAXP];

static unsigned long long rs;
static double uniform(void) { rs ^= rs << 13; rs ^= rs >> 7; rs ^= rs << 17; return (rs >> 11) * (1.0 / 9007199254740992.0); }
static double normal(void) { double a = uniform(), b = uniform(); if (a < 1e-300) a = 1e-300; return sqrt(-2 * log(a)) * cos(6.283185307179586 * b); }

/* may this team take position p now? Usual drafting sense: one QB and one TE through round 9 and two at most (three QBs,
 * any time, in superflex), at most 7 RBs and 8 WRs, and every starting spot filled by the last round. */
static int allowed(const int *c, int p, int round) {
    int left = ROUNDS - round + 1, need = 0;
    if (p == 0 && (c[0] >= (SF ? 3 : 2) || (!SF && c[0] >= 1 && round <= 9))) return 0;
    if (p == 3 && (c[3] >= 2 || (c[3] >= 1 && round <= 9))) return 0;
    if ((p == 1 && c[1] >= 7) || (p == 2 && c[2] >= 8)) return 0;
    for (int k = 0; k < 4; k++) { int x = Q[k] - c[k] - (k == p); if (x > 0) need += x; }
    return need <= left - 1;
}

/* a team's points in week w: starters picked by what was expected before the week */
static double lineup(const int *team, int n, int w) {
    double e[4][32], a[4][32], s = 0; int m[4] = {0, 0, 0, 0}, u[4] = {0, 0, 0, 0};
    for (int i = 0; i < n; i++) {
        int j = team[i], p = pos[j], k;
        if (pts[j][w] < DNP) continue;
        for (k = m[p]++; k > 0 && e[p][k - 1] < ex[w][j]; k--) { e[p][k] = e[p][k - 1]; a[p][k] = a[p][k - 1]; }
        e[p][k] = ex[w][j]; a[p][k] = pts[j][w];
    }
    for (int p = 0; p < 4; p++) for (int k = 0; k < Q[p]; k++) {
        if (u[p] < m[p] && e[p][u[p]] >= waiver[p]) s += a[p][u[p]++]; else s += waiver[p];
    }
    for (int k = 0; k < FLEX + SF; k++) {
        int best = -1, any = k >= FLEX; double w0 = waiver[1] > waiver[2] ? waiver[1] : waiver[2], be = w0;
        for (int p = any ? 0 : 1; p < 4; p++) if (u[p] < m[p] && e[p][u[p]] > be) { be = e[p][u[p]]; best = p; }
        s += best < 0 ? w0 : a[best][u[best]++];
    }
    return s;
}

int main(int argc, char **v) {
    if (argc < 15) return 2;
    FILE *f = fopen(v[1], "r"); if (!f) return 2;
    T = atoi(v[2]); for (int k = 0; k < 4; k++) Q[k] = atoi(v[3 + k]);
    FLEX = atoi(v[7]); SF = atoi(v[8]); ROUNDS = atoi(v[9]); int draws = atoi(v[10]); double noise = atof(v[11]), games = atof(v[12]); W0 = atoi(v[13]); W1 = atoi(v[14]);
    if (fscanf(f, "%d %d %lf %lf %lf %lf", &np, &no, waiver, waiver + 1, waiver + 2, waiver + 3) != 6 || np > MAXP || no > MAXO || T > MAXT || ROUNDS > 16) return 2;
    for (int o = 0; o < no; o++) for (int r = 1; r <= 16; r++) if (fscanf(f, "%d", &mask[o][r]) != 1) return 2;
    for (int i = 0; i < np; i++) {
        if (fscanf(f, "%d %lf %lf", &pos[i], &adp[i], &prior[i]) != 3) return 2;
        for (int w = 1; w <= 17; w++) if (fscanf(f, "%lf", &pts[i][w]) != 1) return 2;
        for (int o = 0; o < no; o++) if (fscanf(f, "%lf", &val[o][i]) != 1) return 2;
    }
    for (int i = 0; i < np; i++) { double s = 0; int n = 0; for (int w = 1; w <= 17; w++) { ex[w][i] = (games * prior[i] + s) / (games + n); if (pts[i][w] > DNP) { s += pts[i][w]; n++; } } }
    for (int o = 0; o < no; o++) {
        double margin = 0, won = 0, first = 0, half = 0, cnt[4] = {0, 0, 0, 0}; long runs = 0;
        for (int slot = 0; slot < T; slot++) for (int d = 0; d < draws; d++) {
            static double price[MAXT][MAXP]; static int taken[MAXP]; int team[MAXT][32], n[MAXT] = {0}, c[MAXT][4]; double total[MAXT] = {0}, w1 = 0, others = 0; int rank = 1, weeks = 0;
            rs = 88172645463325252ULL ^ ((unsigned long long)(d + 1) * 2654435761ULL) ^ ((unsigned long long)(slot + 1) * 40503ULL << 20);
            for (int q = 0; q < 8; q++) uniform();
            for (int t = 0; t < T; t++) for (int i = 0; i < np; i++) price[t][i] = adp[i] * exp(noise * normal());
            memset(taken, 0, sizeof taken); memset(c, 0, sizeof c);
            for (int r = 1; r <= ROUNDS; r++) for (int k = 0; k < T; k++) {
                int t = r & 1 ? k : T - 1 - k, b = -1, M = 15; double bv = -1e18;
                if (t == slot) {   /* the plan's positions this round, unless none of them can be taken */
                    int ok = 0; M = mask[o][r];
                    for (int i = 0; i < np && !ok; i++) ok = !taken[i] && (M >> pos[i] & 1) && allowed(c[t], pos[i], r);
                    if (!ok) M = 15;
                }
                for (int i = 0; i < np; i++) {
                    if (taken[i] || !(M >> pos[i] & 1) || !allowed(c[t], pos[i], r)) continue;
                    double x = t == slot ? val[o][i] : -price[t][i];
                    if (x > bv) { bv = x; b = i; }
                }
                if (b >= 0) { taken[b] = 1; team[t][n[t]++] = b; c[t][pos[b]]++; }
            }
            for (int w = W0; w <= W1; w++, weeks++) {
                double x[MAXT];
                for (int t = 0; t < T; t++) { x[t] = lineup(team[t], n[t], w); total[t] += x[t]; }
                for (int t = 0; t < T; t++) if (t != slot) w1 += x[slot] > x[t] ? 1 : x[slot] == x[t] ? .5 : 0;
            }
            for (int t = 0; t < T; t++) if (t != slot) { rank += total[t] > total[slot]; others += total[t]; }
            margin += (total[slot] - others / (T - 1)) / weeks; won += w1 / (weeks * (T - 1)); first += rank == 1; half += rank <= T / 2; runs++;
            for (int p = 0; p < 4; p++) cnt[p] += c[slot][p];
        }
        printf("%d %.5f %.5f %.5f %.5f %.2f %.2f %.2f %.2f\n", o, margin / runs, won / runs, first / runs, half / runs, cnt[0] / runs, cnt[1] / runs, cnt[2] / runs, cnt[3] / runs);
    }
    return 0;
}
