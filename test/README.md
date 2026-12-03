# Tests of FrugalCast 1.7.0

Run from the root of this repository (Node.js 22 or later; Python 3 with NumPy for the last step).

## Automated tests

```
node --test test/causality.mjs test/least-squares.mjs test/night-gap-wilcoxon.mjs test/weighted-lags.mjs test/scores.mjs
```

Expected: 29 tests pass, 1 is skipped (it compares with engine 1.3.0, which is not in this repository), 0 fail.

- `causality.mjs`: a changed future value does not change earlier validation or test forecasts; clipping never censors a signed series; PAR explains when the annual cycle cannot be used.
- `least-squares.mjs`: least squares give the minimum-norm solution for rank-deficient and underdetermined designs, with the NumPy cutoff on singular values.
- `night-gap-wilcoxon.mjs`: night from the sun position, series to forecast taken later (no input from the learning series, same phase), Wilcoxon p-values equal to those of `scipy.stats.wilcoxon`.
- `weighted-lags.mjs`: with the attention weights forced to be equal, forecasts and intervals are those without attention, for each preparation; the clock origin of a series taken later does not depend on the fold.
- `scores.mjs`: Pearson r is not defined (NaN, shown as –, null in JSON) for a constant forecast or constant observations, and follows its formula otherwise.

## Recompute the forecasts outside FrugalCast

```
node test/fitted-cases.cjs test/fitted-out
python -X utf8 -I test/refit_outside.py test/fitted-out/*.json
```

`fitted-cases.cjs` writes ten results files (format `frugalcast-results/2`) covering the preparations, the reductions, attention, horizons 1 to 24, activations, interval kinds and night rules. `refit_outside.py` uses no FrugalCast code: it reads each file (the two series, the preparation, the night targets and the `fitted` block of each model) and recomputes every forecast and interval bound. It exits with an error when a gap exceeds 1e-9 standard deviations of the observations.

The same script reads any file saved with Download JSON on the page:

```
python -X utf8 -I test/refit_outside.py my-results.json
```

Results for version 1.6.0: the ten test files agree within 3.5e-13 standard deviations. On 168 runs saved from the page (7 examples, all 31 models, 3 settings), forecasts agree within 6e-11 and interval bounds within 1.3e-9; the largest bound gap, on one complex AR run with PCA, is a rounding effect amplified by a small imaginary part.

For kNN, night windows often give equal or nearly equal distances. To pick the same neighbours as the engine, the script adds the terms of the distance in the same order as `engine.js` and breaks ties by the older window, as stated in the protocol.
