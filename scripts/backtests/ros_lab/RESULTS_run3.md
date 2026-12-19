# ROS lab, run 3: per-stat combining and ranges

Per-stat combining (any league's scoring can be applied) vs season-to-date PPG, 2018-2025, same pool as runs 1-2.

| Format | Position | MAE ours / STD | MAE diff [95%] | rho diff [95%] | Result |
|---|---|---|---|---|---|
| PPR | QB | 5.272 / 6.465 | -1.193 [-1.518, -0.838] | +0.081 [+0.014, +0.138] | PASS |
| PPR | RB | 3.987 / 4.387 | -0.400 [-0.516, -0.277] | +0.089 [+0.052, +0.117] | PASS |
| PPR | WR | 3.980 / 4.336 | -0.356 [-0.449, -0.273] | +0.119 [+0.104, +0.135] | PASS |
| PPR | TE | 3.346 / 3.734 | -0.389 [-0.614, -0.160] | +0.148 [+0.099, +0.204] | PASS |
| HALF | QB | 5.271 / 6.464 | -1.192 [-1.516, -0.839] | +0.081 [+0.013, +0.137] | PASS |
| HALF | RB | 3.671 / 4.027 | -0.356 [-0.465, -0.242] | +0.091 [+0.057, +0.119] | PASS |
| HALF | WR | 3.378 / 3.691 | -0.313 [-0.387, -0.244] | +0.138 [+0.119, +0.155] | PASS |
| HALF | TE | 2.786 / 3.093 | -0.308 [-0.500, -0.110] | +0.175 [+0.125, +0.232] | PASS |
| TEP6 | QB | 6.338 / 7.686 | -1.348 [-1.727, -0.937] | +0.072 [+0.009, +0.125] | PASS |
| TEP6 | RB | 3.985 / 4.389 | -0.403 [-0.522, -0.279] | +0.089 [+0.052, +0.117] | PASS |
| TEP6 | WR | 3.984 / 4.341 | -0.357 [-0.450, -0.273] | +0.119 [+0.104, +0.134] | PASS |
| TEP6 | TE | 3.916 / 4.397 | -0.481 [-0.734, -0.217] | +0.125 [+0.077, +0.179] | PASS |

## Ranges (PPR): share of later seasons' rows inside their 10-90 range (target about 80%)

| Position | rows | inside | below 10th | above 90th | median width (pts per team game) |
|---|---|---|---|---|---|
| QB | 1080 | 80.6% | 7.5% | 11.9% | 18.7 |
| RB | 2160 | 80.0% | 9.9% | 10.1% | 13.8 |
| WR | 2592 | 80.8% | 8.4% | 10.8% | 13.4 |
| TE | 1080 | 88.5% | 3.1% | 8.4% | 12.6 |

Ranges are built from 2020 on (each season needs two earlier seasons of rows).
