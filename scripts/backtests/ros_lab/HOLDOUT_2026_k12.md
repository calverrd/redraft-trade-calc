# Holdout: 2026, cutoffs [12], graded through Week 15

Trained on 2016-2025 only; combining weights from 2018-2025 out-of-sample rows. Same pool and baseline as the lab.

| Format | Position | n | MAE ours / STD | Spearman ours / STD | Better on both? |
|---|---|---|---|---|---|
| PPR | QB | 30 | 5.72 / 6.10 | 0.593 / 0.382 | yes |
| PPR | RB | 60 | 4.38 / 3.77 | 0.525 / 0.563 | no |
| PPR | WR | 72 | 3.73 / 4.36 | 0.628 / 0.346 | yes |
| PPR | TE | 30 | 3.56 / 2.55 | 0.612 / 0.527 | no |
| TEP6 | QB | 30 | 7.07 / 7.58 | 0.584 / 0.345 | yes |
| TEP6 | RB | 60 | 4.38 / 3.77 | 0.525 / 0.563 | no |
| TEP6 | WR | 72 | 3.73 / 4.36 | 0.629 / 0.344 | yes |
| TEP6 | TE | 30 | 4.21 / 3.01 | 0.617 / 0.532 | no |

One season, so no confidence intervals: this checks direction, not size.
