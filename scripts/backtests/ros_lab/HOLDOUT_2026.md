# Holdout: 2026, cutoffs [4, 6, 8, 10], graded through Week 15

Trained on 2016-2025 only; combining weights from 2018-2025 out-of-sample rows. Same pool and baseline as the lab.

| Format | Position | n | MAE ours / STD | Spearman ours / STD | Better on both? |
|---|---|---|---|---|---|
| PPR | QB | 120 | 4.21 / 4.95 | 0.667 / 0.560 | yes |
| PPR | RB | 240 | 3.40 / 3.70 | 0.658 / 0.595 | yes |
| PPR | WR | 288 | 3.23 / 3.40 | 0.597 / 0.503 | yes |
| PPR | TE | 120 | 2.72 / 2.31 | 0.534 / 0.508 | no |
| TEP6 | QB | 120 | 5.20 / 6.08 | 0.660 / 0.532 | yes |
| TEP6 | RB | 240 | 3.40 / 3.70 | 0.658 / 0.595 | yes |
| TEP6 | WR | 288 | 3.22 / 3.40 | 0.596 / 0.503 | yes |
| TEP6 | TE | 120 | 3.18 / 2.68 | 0.530 / 0.492 | no |

One season, so no confidence intervals: this checks direction, not size.
