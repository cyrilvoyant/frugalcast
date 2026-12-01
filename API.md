# FrugalCast API: send a job, compute in the browser

FrugalCast has no server. You send a **job** (JSON) to the page. The page fills in the series and the settings; **nothing is computed until the reader clicks Run**. The reader's browser then computes the job and gives the results back (JSON, CSV, plots). No data are uploaded: a job in a link sits after the `#`, and browsers never send that part of the address to any server.

Why a click: the reader sees what will be computed (series, models, settings) before the computation starts, and a link or a page cannot make a browser compute without its user's consent.

Free for research, teaching and any non-commercial use. Please cite it (see the end of this file).

Page address (provisional): `https://frugalcast.cyrilvoyant.com/`

## 1. The job

```json
{
  "format": "frugalcast-job/1",
  "label": "Hourly load, my utility, 2024",
  "learn": [512.3, 498.1, 470.0],
  "forecast": [530.2, 541.7],
  "period": 24,
  "annual": false,
  "weekly": false,
  "horizon": 1,
  "models": ["cliper", "artu", "arma", "elm"],
  "search": { "inputs": false, "neurons": false, "ridge": false, "smooth": true },
  "fixed": { "inputs": 6, "neurons": 50, "ridge": 1e-6, "activation": "sigmoid" },
  "pca": false,
  "interval": { "kind": "conformal", "coverage": 80 },
  "prep": "none",
  "norm": "mean",
  "clip": true
}
```

Every field is optional. A **settings file** has no `learn` and no `forecast`: it sets the page and keeps the series already there. If you give the data, give both `learn` and `forecast`. Missing fields keep the value shown on the page.

| Field | Values | Meaning |
|---|---|---|
| `learn` | array of numbers (or one string, one value per line) | Learning series: at most **50,000** values in a job file or link (10,000 when pasted by hand). Fits, choices of settings and intervals all come from it. |
| `forecast` | array of numbers | Series to forecast: at most **50,000** values in a job file or link (10,000 when pasted by hand). It follows `learn` directly, with the same time step. It supplies the observed targets for evaluation. At each forecast origin, test values already observed can also be used as inputs; future values are not used. |
| `period` | whole number of steps, or `"none"` | Steps per period (24 for hourly data with a daily cycle). `"none"`: no clock inputs; cyclic models are set aside. |
| `weekly` | true / false | Day of the week (1 to 7, counted from the first day of the learning series; sine and cosine) as two extra inputs of the AR and the ELMs (needs a period of one day; the learning series holds whole weeks). |
| `annual` | true / false | Day of the year (sine and cosine) as two extra inputs of the AR and the ELMs; the PAR works on the gap to the average year (mean of each hour of each calendar day over the years; TMY in the paper, Eq. 6). Needs one period = one day and at least one year of learning data (5 for the PAR); a job that asks for it otherwise is refused. |
| `horizon` | 1 to 100 | Lead time in steps (lags). |
| `models` | exactly 4 ids | See § 4. |
| `search` | `inputs`, `neurons`, `ridge`, `smooth`: true / false | Settings chosen by temporal cross-validation; `ridge: true` means λ of the ELM ridge by generalised cross-validation (GCV, Golub, Heath and Wahba 1979) in each fit. A searched setting cannot also be fixed. |
| `fixed.inputs` | number of lags | Rounded to the nearest offered value (1/10, ¼, ½ or all of min(1 period, 500) past values, engine 1.3.0; 3, 8, 16 or 32 lags without a period or when the period is under 8 steps). |
| `fixed.neurons` | 10, 50, 100, 500 | Hidden neurons of the ELMs (nearest value). |
| `fixed.ridge` | 1e-6 | Ridge λ when it is not chosen by GCV (only value). |
| `fixed.activation` | sigmoid, tanh, relu, sine, gaussian | ELM activation. |
| `pca` | true / false | PCA of the inputs, keeping 95 % of the variance. |
| `interval` | `{kind, coverage}` or `{kind, lower, upper}` | `kind`: conformal (default, non-parametric signed-error ranks, asymmetric) or gaussian (separate distributional assumption). [Conformal prediction explained](https://www.cyrilvoyant.com/tools/probabilistic-solar-forecasting/). `coverage` in % (10–99), or explicit `lower` and `upper` levels in % for asymmetric signed-error intervals. `coverage` uses balanced tail levels with the chosen mode (asymmetric by default). |
| `interval.mode` | asymmetric (default), symmetric | Selects signed-error or absolute-error calibration. Saved and shared jobs record it explicitly. `mode: "symmetric"` uses `coverage`; explicit lower/upper levels require asymmetric mode. |
| `interval.perPhase` | true (default) / false | Conformal ranks of errors at the same phase of the period. Width can vary with phase. Needs a period. Fewer than 20 errors or insufficient ranks for the bounds/99 centiles trigger a reported fallback to global errors. Climatology always uses a global interval. |
| `prep` | none, center, standard, profile | Centre, or centre and scale, the series, or remove its mean profile (mean of the learning values at each step of the period; needs `period` ≥ 2). Outputs come back in the original units. Persistence and climatology always use the series as it is. |
| `norm` | mean, sd, none | Divisor of the normalized errors (nRMSE, nMAE…). Normalized errors are fractions: 0.22, not 22 %. |
| `clip` | true (default) / false | Set forecasts and limits below 0 to 0, when the learning series has no negative value. For GHI, GTI or PV, keep every hour (a regular grid is needed) and see `solar`. |
| `label` | text | Shown above the data. |
| `solar` | `{scoreOn, cvOn}` or null | Nonnegative solar series (GHI, GTI, PV). `scoreOn: "day"` (default) evaluates positive observed targets only. `"all"` evaluates all observed targets. Where the observed target is 0 (night), the forecast, its limits and its centiles are written as 0, and so is the persistence reference: **not causal**, a retrospective view. In prospective use, filtering the night is the user's job (sun position, outside the tool). Scores on positive targets do not depend on this rule; `"all"` includes the zeroed night and is optimistic. `cvOn: "day"` uses positive validation targets and skips empty folds in the selection mean, falling back to all targets if no fold qualifies. `cvOn: "all"` is the default. Calibration always uses all validation errors of folds 2 to 4. Preserve the regular time grid. |

## 2. Two ways to send it

A complete example, with settings and two real series (EDF Corsica, 4 weeks to learn, 2 days to forecast): [example-job.json](https://frugalcast.cyrilvoyant.com/example-job.json). Open it with **Open file**, then click **Run**.

### a. A link: `#job=…`

The button **Share link** builds it from the page: settings and series by default, or settings only when *Include my series* is unticked. You can also write it yourself:

- `#job=` followed by the JSON, URL-encoded (`encodeURIComponent`): fine for short series;
- or `#job=z` followed by the JSON compressed with raw DEFLATE and encoded in base64url. This is what the button makes; it is about 3 times shorter.

Python:

```python
import json, zlib, base64, webbrowser
job = {"learn": learn, "forecast": test, "period": 24, "horizon": 1,
       "models": ["cliper", "artu", "arma", "elm"]}
c = zlib.compressobj(9, zlib.DEFLATED, -15)          # raw DEFLATE
z = c.compress(json.dumps(job).encode()) + c.flush()
link = "https://frugalcast.cyrilvoyant.com/#job=z" + base64.urlsafe_b64encode(z).decode().rstrip("=")
webbrowser.open(link)        # the page opens filled in; click Run
```

R: `paste0(url, "#job=", URLencode(jsonlite::toJSON(job, auto_unbox = TRUE), reserved = TRUE))`.

Browsers accept links of several megabytes. For long series, a file is simpler.

### b. A local file

Button **Open file**, or drop the `.json` file on the page. **Save file** writes the current settings as a file (with the series unless *Include my series* is unticked).

### Automation

The page does not take jobs from other websites or pages (no `?job=` address, no `postMessage`): it is meant to be used by a person. To automate forecasts (scheduled runs, saved models, several horizons, forecasts of the future, all 30 models, no size limit), use **FrugalCast Local**, the Windows kit (free key).

## 3. The results

**Download JSON** gives:

```json
{
  "format": "frugalcast-results/1",
  "tool": "FrugalCast", "url": "https://frugalcast.cyrilvoyant.com/",
  "cite": "Voyant, C. (2026). FrugalCast: …",
  "settings": { "period": 24, "horizon": 1, "models": ["cliper", "artu", "arma", "elm"] },
  "horizon": 1,
  "step": [1, 2, 3],
  "observed": [530.2, 541.7, 538.0],
  "models": {
    "artu": { "name": "ARTU", "forecast": [], "lower": [], "upper": [],
              "score": { "rmse": 0, "nrmse": 0, "r2": 0, "nice1": 0, "picp": 0, "crps": 0 },
              "chosen": {} }
  },
  "skipped": [{ "id": "par", "why": "needs a period" }]
}
```

The `settings` object holds the full settings (§ 1). `score` holds all the metric keys: rmse, nrmse, mae, nmae, mbe, nmbe, maxae, r2, r, nice1, nice2, nice3, niceS, picp, ace, mil, nmil, wink, crps, ncrps.

`step` is the index in the series to forecast (1 = first value). At horizon h, the first forecast is issued from the last learning observation and targets step h. `chosen` gives the settings picked by cross-validation. `score` uses the selected test targets, including for the `persistence` reference. In solar mode with `scoreOn: "day"`, `scoreAll` uses all targets with the same forecasts. `score.notes` explains unavailable or adjusted metrics. `cvValidation` records the requested and effective selection mode, eligible folds and any fallback. Each model reports `validationFolds` (count, RMSE, and bias, as forecast minus observation), `validationScale`, and `tried` with each searched configuration's `cvRmse` in the units of the series. The export freezes the settings at the Run click.

## 4. Model ids

- **Persistences:** persistence, cyclic, climatology, cycleclim, cliper, es, artu, blendcorr, blendls, gap.
- **Classical:** ar, arma, par, holtwinters, theta, complexar.
- **ELMs:** elm, elmols, elmrr, elmtik, elmen, elmmae, elml3, elmlp, elmhuber, elmm, elmlogmse, elmboxcox, elmglm, elmcorr.

Models that cannot run on a series (no period, negative values) are set aside, with the reason in `skipped`.

## 5. Beyond the page

The page is meant to be used by a person, with up to 50,000 values in a job. For automated or larger work (no fixed size limit, all 30 models, several horizons, saved models, forecasts of the future, scheduled runs), use **FrugalCast Local**, the Windows kit with a free personal key (in preparation).

## 6. Cite and licence

The tool is free for research, teaching and any non-commercial use, provided you cite it:

> Voyant, C. (2026). FrugalCast: a browser benchmark of frugal forecasting models with prediction intervals (Version 1.4.0) [Software]. Mines Paris – PSL. https://doi.org/10.5281/zenodo.24197717

Cite the papers of the models you use as well. After a job opened from a file or a link, the page offers a `.bib` file with the papers of the four models.

- Code: PolyForm Noncommercial 1.0.0.
- Texts and figures: CC BY-NC 4.0.
- Commercial use: ask the author.
- See `LICENSE.md`.


## Interval calibration and unbounded outputs

All models keep the same temporal cross-validation and final fit on the full learning series. Calibration pools out-of-sample errors from validation folds 2 to 4 (the first fold, fitted on one fifth of the learning series only, is left out), not in-sample errors of the final fit. Climatology, a constant forecast, always gets one global interval. The same cross-validation also selects settings: this is conformal-style calibration, not the CV+ algorithm or a separate split-conformal calibration block. No formal coverage guarantee is claimed for dependent time series.

- Symmetric (`interval.mode: "symmetric"`, with `interval.coverage`): sort absolute errors and take rank `ceil((n+1)*coverage/100)`, then forecast ± that margin.
- Asymmetric (default; balanced levels from `interval.coverage`, or explicit `interval.lower` and `interval.upper`): use the signed errors at ranks `floor((n+1)*lower/100)` and `ceil((n+1)*upper/100)`. The lower and upper fields explicitly select this method, even for balanced tails.
- Gaussian: a separate parametric method, residual mean ± normal quantile × residual standard deviation.
- A conformal rank outside 1…n is unbounded, not capped at the largest observed error. Small phase groups fall back to global errors; if global ranks also fail, the result carries a note. The 99 centiles, PIT, fan charts and approximate CRPS use the same quantile function. A zero forecast scale gives a point mass, including when an unscaled margin is infinite.
- Model results include `interval` metadata: method (`mode`), calibration error count, folds used (`folds`), per-phase flag (`perPhase`), source and fallback phases. JSON exports encode unbounded numeric values as strings `"Infinity"` or `"-Infinity"`; unavailable values remain `null`. CSV uses `Infinity` / `-Infinity`. The screen shows ∞ and notes; an unbounded fan is truncated to the plot frame and labelled.

Background: [Cyril Voyant’s conformal prediction tutorial](https://www.cyrilvoyant.com/tools/probabilistic-solar-forecasting/), which uses a separate chronological calibration block. The score and symmetric construction agree; the calibration protocol differs as explained above.

Cross-validation models use less training data than the final fit, so their errors can yield conservative intervals, especially for models that improve with more data. This is a possible explanation, not a guarantee: measured coverage can also fall below the target. Compare coverage and width on untouched test data.


## Version 1.5.0: Inputs and export compatibility

`inputSize` is `"0"` (one tenth), `"1"` (quarter), `"2"` (half), `"3"` (full period), or `"auto"`. The existing `search.inputs` and `fixed.inputs` fields are still read. For no period, the four candidate sizes come from the existing nonperiodic input grid (maximum32).

`inputSelection: {"method":"mi", "keep":20}` selects none/mi/pacf/pca with a whole percentage 1–99 in the interface. Retained count is `max(1, Math.round(keep*M/100))`. With reduction, Size Auto uses the maximum candidate window, not four reduced-size CV trials. MI/PACF rank the prepared learning series once per horizon. PCA retains that NUMBER of components; measured explained variance is reported. Legacy `pca:true,pcaVar:0.2` is read as PCA20% components: **the meaning of pcaVar changed from variance share to component share**. PCA and filters cannot be combined. Legacy combined jobs retain their explicitly selected MI/PACF method; the obsolete PCA flag is ignored.

Saved jobs may include `retainedInputs` (by horizon and model) and legacy `fittedInputs`, both informational only and ignored on reload. Rankings and fitted models are recomputed after Run. Metadata is omitted if current data/settings differ from the completed run. Result JSON contains raw chosen keys plus readable `parameters`, complete `inputs`, and diagnostic statistics. This job format does not serialize trained weights; FrugalCastLocal model artifacts are separate.

Downloaded forecast CSV starts with comment lines beginning `#` containing version, reduction, percentage, size, preparation and each model's retained inputs/parameters/diagnostics. The matrix header and numeric rows are unchanged. In pandas use `pd.read_csv(path, comment='#')`; other readers must skip `#` lines before parsing the header.

Plot diagnostics use scored targets only: squared Pearson correlation with Williams comparisons of signed correlations; chi-square approximate uniformity diagnostic on PIT bin masses; Jarque–Bera on forecast errors. Autocorrelation, small samples and multiple comparisons limit p-value interpretation. See `/protocol`.


### ARMA reduction in 1.5.0

ARMA defaults to a direct-horizon HR-inspired extension: stage1 retains the long Yule–Walker AR with m=max(20,largest lag+1), and stage2 regresses w(t+h) on observed lags and its current residual z(t). MI/PACF select a lag subset; PCA does not apply. There is no forecast reinjection, no recalculated-innovation recursion and no reciprocal mapping of theta. Outputs can change even at h=1 and with Reduction=None. Saved engine states expose strategy=direct-hr, horizon, longAR, hrOrder and the raw theta coefficient. The legacy moments estimator is retired in 1.5.1: old moments jobs use HR direct and receive a migration note. A future local-kit predictor must support this new state strategy before loading these states. See /protocol#model-arma.

For complex-AR PCA, the real target is centered by the fit's learning-series mean and that mean is restored; imaginary target/volatility remain uncentered. Individual lag columns retain their own training-column means for PCA standardization.


### PAR order selection (1.5.1)

PAR: order chosen per phase by BIC (Eq. 11), at most min(2T, 48, max(1, floor(n/4))), n = usable learning values of that phase in the fit (tool bound). The model still uses contiguous lags; MI/PACF/PCA do not apply to PAR. This tool bound can change results from 1.5.0 at identical settings. Full phase-specific orders and lags remain in result JSON, saved retainedInputs and commented CSV; the interface shows their range and median. All-zero phases have order 0 and an empty lag list.


### Direct forecasts (1.5.1)

Every model forecasts directly: a separate fit for each horizon h predicts y(t+h) from values known at t; no forecast is fed back as an input. Holt–Winters uses L+hB+season from observation-updated states. PAR uses direct per-target-phase regressions instead of the recursive Eq.8 of the article; its h1 results match the previously bounded model. ARMA uses the direct HR-inspired extension and can change also at h1. Old armaMethod=moments jobs migrate to HR direct with the note: moments retired in 1.5.1, HR direct used. Prospective local-kit adapters must support direct-par/direct-hr states before importing states from this version; the existing recursive adapter is not compatible.


### Informational model warnings (1.5.1)

When PAR is selected and floor(learning length / T) < 30, the page displays a short-history warning without refusing, clipping or changing the forecast. Saved jobs and result JSON include `modelWarnings` records (`model`, `code`, `cycles`, `message`); model input metadata in JSON/Save/commented CSV also carries its applicable warnings. Saved warnings are informational: the page recomputes them from the current series, selected models and period, rather than trusting an imported warning. At 30 complete cycles or more, this particular warning is absent; that is not a guarantee of stable or accurate forecasts.
