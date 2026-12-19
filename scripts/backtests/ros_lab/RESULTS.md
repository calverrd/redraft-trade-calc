# ROS lab results

Rows: 9216 player-cutoffs, test seasons 2018-2025, cutoffs [4, 6, 8, 10, 12, 14].

## PPR

| Position | Model | MAE (pts per remaining team game) | Spearman |
|---|---|---|---|
| QB | ours (ridge) | 5.457 | 0.460 |
| QB | ours + SOS 0.5 | 5.472 | 0.456 |
| QB | ours + SOS 1.0 | 5.500 | 0.454 |
| QB | ours (boosting) | 5.349 | 0.459 |
| QB | season-to-date PPG | 6.465 | 0.447 |
| RB | ours (ridge) | 4.167 | 0.551 |
| RB | ours + SOS 0.5 | 4.164 | 0.553 |
| RB | ours + SOS 1.0 | 4.170 | 0.553 |
| RB | ours (boosting) | 4.152 | 0.525 |
| RB | season-to-date PPG | 4.387 | 0.492 |
| WR | ours (ridge) | 3.963 | 0.549 |
| WR | ours + SOS 0.5 | 3.951 | 0.552 |
| WR | ours + SOS 1.0 | 3.963 | 0.548 |
| WR | ours (boosting) | 3.987 | 0.530 |
| WR | season-to-date PPG | 4.336 | 0.438 |
| TE | ours (ridge) | 3.670 | 0.478 |
| TE | ours + SOS 0.5 | 3.683 | 0.477 |
| TE | ours + SOS 1.0 | 3.702 | 0.470 |
| TE | ours (boosting) | 3.405 | 0.445 |
| TE | season-to-date PPG | 3.734 | 0.337 |

## HALF

| Position | Model | MAE (pts per remaining team game) | Spearman |
|---|---|---|---|
| QB | ours (ridge) | 5.455 | 0.460 |
| QB | ours + SOS 0.5 | 5.470 | 0.455 |
| QB | ours + SOS 1.0 | 5.498 | 0.454 |
| QB | ours (boosting) | 5.348 | 0.459 |
| QB | season-to-date PPG | 6.464 | 0.448 |
| RB | ours (ridge) | 3.849 | 0.549 |
| RB | ours + SOS 0.5 | 3.845 | 0.551 |
| RB | ours + SOS 1.0 | 3.847 | 0.551 |
| RB | ours (boosting) | 3.828 | 0.524 |
| RB | season-to-date PPG | 4.027 | 0.489 |
| WR | ours (ridge) | 3.364 | 0.539 |
| WR | ours + SOS 0.5 | 3.355 | 0.543 |
| WR | ours + SOS 1.0 | 3.364 | 0.538 |
| WR | ours (boosting) | 3.393 | 0.517 |
| WR | season-to-date PPG | 3.691 | 0.408 |
| TE | ours (ridge) | 3.093 | 0.478 |
| TE | ours + SOS 0.5 | 3.103 | 0.473 |
| TE | ours + SOS 1.0 | 3.118 | 0.470 |
| TE | ours (boosting) | 2.827 | 0.442 |
| TE | season-to-date PPG | 3.093 | 0.309 |

## TEP6

| Position | Model | MAE (pts per remaining team game) | Spearman |
|---|---|---|---|
| QB | ours (ridge) | 6.573 | 0.452 |
| QB | ours + SOS 0.5 | 6.586 | 0.448 |
| QB | ours + SOS 1.0 | 6.617 | 0.443 |
| QB | ours (boosting) | 6.459 | 0.456 |
| QB | season-to-date PPG | 7.686 | 0.450 |
| RB | ours (ridge) | 4.168 | 0.552 |
| RB | ours + SOS 0.5 | 4.165 | 0.553 |
| RB | ours + SOS 1.0 | 4.170 | 0.553 |
| RB | ours (boosting) | 4.154 | 0.525 |
| RB | season-to-date PPG | 4.389 | 0.493 |
| WR | ours (ridge) | 3.965 | 0.550 |
| WR | ours + SOS 0.5 | 3.954 | 0.553 |
| WR | ours + SOS 1.0 | 3.966 | 0.548 |
| WR | ours (boosting) | 3.989 | 0.530 |
| WR | season-to-date PPG | 4.341 | 0.438 |
| TE | ours (ridge) | 4.282 | 0.477 |
| TE | ours + SOS 0.5 | 4.295 | 0.477 |
| TE | ours + SOS 1.0 | 4.318 | 0.473 |
| TE | ours (boosting) | 3.998 | 0.443 |
| TE | season-to-date PPG | 4.397 | 0.359 |

## Against Sleeper's projections added up (2022-2025)

Sleeper's archived projection for each week was made close to that week (it already knew that week's injuries), so it
has information our cutoff model doesn't. The comparison is tilted toward Sleeper.

### PPR

| Position | n | ours MAE | Sleeper MAE | STD MAE | ours rho | Sleeper rho | STD rho | blend w | blend MAE | blend rho |
|---|---|---|---|---|---|---|---|---|---|---|
| QB | 651 | 5.324 | 2.572 | 6.571 | 0.361 | 0.845 | 0.442 | 0.00 | 2.572 | 0.845 |
| RB | 1332 | 3.855 | 2.076 | 4.325 | 0.583 | 0.886 | 0.567 | 0.00 | 2.076 | 0.886 |
| WR | 1627 | 3.740 | 2.327 | 4.116 | 0.540 | 0.845 | 0.525 | 0.00 | 2.327 | 0.845 |
| TE | 696 | 3.332 | 1.862 | 3.621 | 0.460 | 0.849 | 0.383 | 0.00 | 1.862 | 0.849 |

### HALF

| Position | n | ours MAE | Sleeper MAE | STD MAE | ours rho | Sleeper rho | STD rho | blend w | blend MAE | blend rho |
|---|---|---|---|---|---|---|---|---|---|---|
| QB | 651 | 5.325 | 2.573 | 6.571 | 0.361 | 0.845 | 0.441 | 0.00 | 2.573 | 0.845 |
| RB | 1332 | 3.564 | 1.957 | 3.991 | 0.578 | 0.877 | 0.557 | 0.00 | 1.957 | 0.877 |
| WR | 1627 | 3.184 | 2.053 | 3.500 | 0.527 | 0.832 | 0.500 | 0.00 | 2.053 | 0.832 |
| TE | 696 | 2.788 | 1.613 | 2.995 | 0.463 | 0.841 | 0.346 | 0.00 | 1.613 | 0.841 |

### TEP6

| Position | n | ours MAE | Sleeper MAE | STD MAE | ours rho | Sleeper rho | STD rho | blend w | blend MAE | blend rho |
|---|---|---|---|---|---|---|---|---|---|---|
| QB | 651 | 6.448 | 3.228 | 7.829 | 0.354 | 0.836 | 0.432 | 0.00 | 3.228 | 0.836 |
| RB | 1332 | 3.853 | 2.078 | 4.327 | 0.583 | 0.886 | 0.567 | 0.00 | 2.078 | 0.886 |
| WR | 1627 | 3.740 | 2.329 | 4.117 | 0.540 | 0.845 | 0.525 | 0.00 | 2.329 | 0.845 |
| TE | 696 | 3.892 | 2.130 | 4.265 | 0.458 | 0.858 | 0.405 | 0.00 | 2.130 | 0.858 |

## Ours vs season-to-date PPG, 2018-2025 (season-resampled 95% intervals; negative MAE / positive rho = ours better)

- PPR QB: MAE -1.009 [-1.438, -0.543], rho +0.013 [-0.035, +0.059]
- PPR RB: MAE -0.219 [-0.423, -0.009], rho +0.059 [+0.013, +0.092]
- PPR WR: MAE -0.373 [-0.518, -0.239], rho +0.111 [+0.093, +0.128]
- PPR TE: MAE -0.064 [-0.595, +0.575], rho +0.141 [+0.077, +0.211]
- HALF QB: MAE -1.009 [-1.436, -0.544], rho +0.012 [-0.036, +0.058]
- HALF RB: MAE -0.179 [-0.375, +0.024], rho +0.060 [+0.018, +0.090]
- HALF WR: MAE -0.327 [-0.439, -0.221], rho +0.131 [+0.115, +0.148]
- HALF TE: MAE -0.000 [-0.493, +0.619], rho +0.170 [+0.110, +0.236]
- TEP6 QB: MAE -1.113 [-1.610, -0.572], rho +0.002 [-0.043, +0.044]
- TEP6 RB: MAE -0.221 [-0.426, -0.011], rho +0.059 [+0.013, +0.092]
- TEP6 WR: MAE -0.376 [-0.519, -0.240], rho +0.111 [+0.093, +0.129]
- TEP6 TE: MAE -0.115 [-0.702, +0.579], rho +0.118 [+0.053, +0.188]
