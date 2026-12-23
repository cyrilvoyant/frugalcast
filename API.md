# FrugalCast API: send a job, compute in the browser

FrugalCast has no server. You send a **job** (JSON) to the page. The page fills in the series and the settings; **nothing is computed until the reader clicks Run**. The reader's browser then computes the job and gives the results back (JSON, CSV, plots). No data are uploaded: a job in a link sits after the `#`, and browsers never send that part of the address to any server.

Why a click: the reader sees what will be computed (series, models, settings) before the computation starts, and a link or a page cannot make a browser compute without its user's consent.

Free for research, teaching and any non-commercial use. Please cite it (see the end of this file).

Page address (provisional): `https://frugalcast.cyrilvoyant.com/`

The page writes this file for you: **Save file** downloads the JSON, **Share link** copies a link and **Open file** reads a saved file back. No code is needed.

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
  "fixed": { "inputs": 6, "neurons": 50, "ridge": 1e-6, "activation": "sigmoid", "cartDepth": 5, "gbTrees": 50, "gbDepth": 3, "gbRate": 0.2 },
  "pca": false,
  "interval": { "kind": "conformal", "coverage": 80 },
  "prep": "none",
  "norm": "mean",
  "clip": true
}
```

**Test (observed)** is measured data used for evaluation, not a series of future forecasts. The historical JSON key `forecast` keeps this meaning and is still written by Save file and results exports. Input jobs also accept `test` as an alias, and `dates.test` as an alias for `dates.forecast`. If both names are present with different values, the job is refused before changing the page. Model output `models[id].forecast` still means the model predictions.

Every field is optional. A **settings file** has no `learn` and no `forecast`: it sets the page and keeps the series already there. If you give the data, give both `learn` and `forecast`. A partial job can retain settings from the previous run. For example, omitted solar and interval fields can leave those controls unchanged. Preparation defaults to raw values if omitted. To replay a comparison, save the full job with **Include my series** selected.

**Automatic period in 2.0.** The page proposes cycles using only learning observations. Guided enables automatic search. Expert also prefills suggestions until a manual choice. Available dates and alignment can rule out a calendar cycle. When no cycle qualifies, the three cycle fields stay empty (no period). Supplying `period`, `weekly`, `annual` or `cycles` in a file or shared link locks the period controls against automatic replacement. Give all three for a reproducible choice, for example `{"period":24,"weekly":true,"annual":false}` for hourly data or `{"period":"none","weekly":false,"annual":false}` for no cycle. The page saves resolved settings. Do not send `"auto"` as a period.

| Field | Values | Meaning |
|---|---|---|
| `learn` | array of numbers (or one string, one value per line) | Learning series: at most **50,000** values in a job file or link (10,000 when pasted by hand). Fits, choices of settings and intervals all come from it. |
| `forecast` | array of numbers | Test (observed): at most **50,000** values in a job file or link (10,000 when pasted by hand). It follows `learn` directly, with the same time step. It supplies the observed targets for evaluation. At each forecast origin, test values already observed can also be used as inputs; future values are not used. |
| `period` | whole number of steps, or `"none"` | Steps per period (24 for hourly data with a daily cycle). `"none"`: no clock inputs; cyclic models are set aside. |
| `weekly` | true / false | Day of the week (sine and cosine) as two extra inputs of AR, kNN, CART, GB and the ELMs (needs a period of one day). With dates, the day changes at the first sample after midnight on the written clock (UTC when the dates carry different offsets, as with summer time); the engine's `dayShift` records the whole sampling steps before the first value that day. Without dates, the day starts at the first learning value. Days are numbered relative to the first learning day. Across a declared gap, dated series must start at the same hour and weekday, written with the same UTC offset; without dates, both alignment boxes must be ticked. |
| `annual` | true / false | Day of the year (sine and cosine) as two extra inputs of AR, kNN, CART, GB and the ELMs (days counted as for `weekly`, with the same `dayShift`); the PAR works on the gap to the average year (mean of each hour of each calendar day over the years; TMY in the paper, Eq. 6). Needs one period = one day and at least one year of learning data (5 for the PAR); a job that asks for it otherwise is refused. |
| `cycles` | list of whole numbers, for example `[100]` | 2.0. Any other cycle, in steps: 2 or more, no longer than the learning series, different from `period`. Each adds the sine and cosine of the position in the cycle to the same models. At most two extra cycles in all, `weekly` and `annual` included. Refused with a test series taken later. |
| `horizon` | 1 to 100 | Lead time in steps (lags). |
| `models` | exactly 4 ids | See § 4. |
| `search` | `inputs`, `neurons`, `ridge`, `smooth`: true / false | Settings chosen by temporal cross-validation; `ridge: true` means λ of the ELM ridge by generalised cross-validation (GCV, Golub, Heath and Wahba 1979) in each fit. A searched setting cannot also be fixed. |
| `fixed.inputs` | number of lags | Rounded to the nearest offered value (1/10, ¼, ½ or all of min(1 period, 500) past values, engine 1.3.0; 3, 8, 16 or 32 lags without a period or when the period is under 8 steps). |
| `fixed.neurons` | 10, 50, 100, 500 | Hidden neurons of the ELMs (nearest value). |
| `fixed.ridge` | 1e-6 | Ridge λ when it is not chosen by GCV (only value). |
| `fixed.activation` | sigmoid, tanh, relu, sine, gaussian | ELM activation. |
| `fixed.cartDepth` | 2 to 8 | CART (2.0): questions in a row. Default 5, at most 63 nodes. |
| `fixed.gbTrees` | 10, 25, 50, 100, 200 | GB (2.0): number of trees. Default 50. |
| `fixed.gbDepth` | 1 to 5 | GB: questions in a row in each tree. Default 3. |
| `fixed.gbRate` | 0.05, 0.1, 0.2, 0.5, 1 | GB: share of the error corrected by each tree. Default 0.2. |
| `pca` | true / false | PCA of the standardized lags: round(keep × L / 100) components, with L the number of lags and keep the percentage (95 by default). The percentage sets the number of components, not a share of variance; the explained variance is reported. |
| `interval` | `{kind, coverage}` or `{kind, lower, upper}` | `kind`: conformal (default, non-parametric signed-error ranks, asymmetric) or gaussian (separate distributional assumption). [Conformal prediction explained](https://www.cyrilvoyant.com/tools/probabilistic-solar-forecasting/). `coverage` in % (10–99), or explicit `lower` and `upper` levels in % for asymmetric signed-error intervals. `coverage` uses balanced tail levels with the chosen mode (asymmetric by default). |
| `interval.mode` | asymmetric (default), symmetric | Selects signed-error or absolute-error calibration. Saved and shared jobs record it explicitly. `mode: "symmetric"` uses `coverage`; explicit lower/upper levels require asymmetric mode. |
| `interval.perPhase` | true (default) / false | Conformal ranks of errors at the same phase of the period. Width can vary with phase. Needs a period. Fewer than 20 errors or insufficient ranks for the bounds/99 centiles trigger a reported fallback to global errors. Climatology always uses a global interval. |
| `prep` | none, center, standard, profile (none when the field is absent; the page starts on standard since 1.9.0) | Centre, or centre and scale, the series, or remove its mean profile (mean of the learning values at each step of the period; needs `period` ≥ 2). Outputs come back in the original units. Persistence and climatology use the raw series with profile removal; their forecasts are unchanged after reversing centring or scaling. |
| `boxcox` | true, false (default false) | Since 1.7.1. Box-Cox power on the raw series before `prep`, (y^λ − 1)/λ or log y. λ is chosen by maximum likelihood on the learning series (grid −2 to 2, step 0.01). Needs every value > 0: otherwise the job is refused, no shift is added. Every forecast, centile and limit is sent back to the original units; the forecast is then the median, not the mean. |
| `filledTest` | array of whole numbers (since 1.8.0) | Positions (0 = first value) of the test values that were filled, not measured. They stay in the series as inputs, but they are left out of every score, the Wilcoxon test and the diagnostic plots. Written by Save file after Fill or Import. |
| `filledLearn` | array of whole numbers (since 1.8.0) | Positions of the filled learning values (information only: they are used for fitting like the others). |
| `fillRule` | string (since 1.8.0) | The filling rule used, for the record. |
| `dates` | object (optional) | With included series, `learn` and `forecast` hold one original timestamp per value (or null for an undated series). Open file restores date;value lines at full numeric precision. A settings-only save/link omits this field. |
| `yours` | object (optional, since 2.0.0) | Your own forecasts, scored with the four models: `{name, madeStepsAhead, dates, forecasts}`. `dates` are written like those of the two series (both must be dated); `forecasts` hold one number or null per date. See [Your forecasts](#your-forecasts-200). Omitted from settings-only files/links. |
| `importProvenance` | object (optional) | With included series, retains source and data licence, selection/aggregation, counts, filled indices and original donor positions/dates. It survives save/reopen, including when only learning values were filled. Omitted from settings-only files/links. Editing either data box invalidates this provenance. |
| `boxcoxLambda` | number, written by Save file | The λ found when the file was saved. Information only: on opening, λ is estimated again from the series, not imposed. |
| `norm` | mean, sd, none | Divisor of the normalized errors (nRMSE, nMAE…). Normalized errors are fractions: 0.22, not 22 %. |
| `clip` | omitted = on for a solar series (`solar` set), off otherwise (1.8.0; it was always on before) / true / false | Set forecasts and limits below 0 to 0, when the learning series has no negative value. With `solar` set and clip on, negative measured values of both series are first set to 0 (night offset of pyranometers); the result gives their number in `clippedMeasurements: {learn, test}`. Without `solar`, measurements are never changed. The page uses the same rule: the box is off by default and ticked with Solar series. |
| `label` | text | Shown above the data. |
| `solar` | `{scoreOn, cvOn, night, lat, lon, start, startTest, stamp}` or null | Nonnegative solar series (GHI, GTI, PV). `night` sets the night rule (protocol § 5). `"sun"`: night = sun below the horizon at the start, centre and end of the step, from `lat` and `lon` (degrees, north and east positive), `start` (UTC time of the first learning value), `startTest` (UTC time of the first test value, needed when it was taken later) and `stamp` (`start` (default), `centre` or `end` of the step); known in advance, so causal. `"observed"` (default when `night` is absent): where the observed target is 0, the forecast, its limits and its centiles are written as 0, and so is the persistence reference: **not causal**, a retrospective view. `"none"`: forecasts kept as computed. `scoreOn: "day"` (default) evaluates daytime targets only: sun higher than 5° with `"sun"`, positive observed targets otherwise. `"all"` evaluates all observed targets. Scores on positive targets do not depend on this rule; `"all"` includes the zeroed night and is optimistic. `cvOn: "day"` uses positive validation targets and skips empty folds in the selection mean, falling back to all targets if no fold qualifies. `cvOn: "all"` is the default. Intervals use the validation errors of folds 2 to 4; the global group (used without phases, by climatology and by phases with too few errors) keeps only the errors of daytime targets, or all of them when there is none. Preserve the regular time grid. |


### Learning/test split and temporal validation

With pasted data, the two boxes define the split: earlier values in **Learning series**, later values in **Test (observed)**. There is no automatic split of pasted data. In Import, **Split by** offers **Share of the values** (Learning share 50 % by default) or **First test date** (UTC). The test is the end of the series. The share and slider are available as soon as the file is read, before **Check data**. The checked counts show any move to a midnight boundary. Each imported series is limited to 10,000 values; **Fit the split to 10,000 values per series** helps adjust the cut when necessary.

Only the learning series enters expanding-window temporal cross-validation: five successive blocks, four folds. Fit blocks 1..i and validate block i+1. Fitting targets h steps ahead end before the first validation issue time (purged folds). Settings marked CV minimise mean validation RMSE; the ELM ridge parameter uses GCV within each fit. Intervals use out-of-fold errors from folds 2–4 (fold 1 is omitted). The test provides the final scores. Fitted models use learning data for fitting, setting selection and error-based interval calibration. For supplied forecasts, the rolling interval can use test errors known by the forecast issue time.

## 2. Two ways to send it

A complete example, with settings and two real series (EDF Corsica, 4 weeks to learn, 2 days for testing): [example-job.json](https://frugalcast.cyrilvoyant.com/example-job.json). Open it with **Open file**, then click **Run**.

To prepare several jobs, save one with **Include my series** selected and pass the file to `python example-jobs.py my-data.json`. The generator copies `learn`, `forecast` and any dates into each job. Open and run each job in the browser. When a job is rejected, the data and settings on the page are restored. **Download JSON** gives the model outputs and scores under `models`. **Download CSV** gives the forecast columns on the test-step grid. Combine results across runs only after checking the data, horizon and scored targets.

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

The page does not take jobs from other websites or pages (no `?job=` address, no `postMessage`): it is meant to be used by a person. To automate forecasts (scheduled runs, saved models, several horizons, forecasts of the future, the available models, no size limit), use **FrugalCast Local**, the Windows kit (free key).

## 3. The results

**Cycles and forecastability (2.0).** `engineSettings.T` gives the main period in steps (0 if disabled). A true `weekly` or `annual` in `engineSettings` requests a cycle of 7T or 365T steps for models that use it. Light and Full report the active settings. A top-level `forecastability` object records the learning diagnostic at Run. Its fields are `value` (0–1), `level` (`hard` below 0.20, `intermediate` from 0.20 to below 0.60, `easy` otherwise), `n` (usable pairs), `bins` (equal-width bins), `horizon` and `period` (steps), and `solarZeroFilter` (boolean). The object is `null` if unavailable. It is an output only. The index measures dependence at one lag after seasonal differencing if a period is set. It cannot rank models. See [protocol §§16–17](https://frugalcast.cyrilvoyant.com/protocol#period-search).

**Replaying a report.** Choose **Download companion JSON** from either report. Open that file with **Open file** and click **Run**. Leave **Include my series** selected when saving for a complete replay. Without it, the input arrays are omitted from settings. Results still include observations, predictions and fitted parameters. Treat them as sensitive.

The `comparison` object records the metric selected at export (`niceS`, `mae` or `rmse`), common count and, when available, the model and score in focus. For NICEΣ, `runner` holds the best other alternative to persistence and `gap` is the absolute score difference before rounding. For MAE and RMSE, `gain` is the relative reduction from persistence, or null if its error is zero. Only the metric choice is restored. Scores are computed afresh on Run.

Full reports count exclusions in sequence. Largest errors and empirical P50 and P90 of absolute errors use all `scoredSteps`, independent of the plot zoom. The percentile at fraction p is the value at one-based rank ceil(p × n) after sorting the n errors.

**Download JSON** gives one file (format `frugalcast-results/2`, since version 1.6.0) that holds everything needed to check the run and to recompute every forecast **outside FrugalCast**:

```json
{
  "format": "frugalcast-results/2",
  "tool": "FrugalCast", "url": "https://frugalcast.cyrilvoyant.com/", "cite": "Voyant, C. (2026). FrugalCast: …",
  "settings": { "format": "frugalcast-job/1", "period": 24, "models": ["ar", "knn", "arma", "elm"], "learn": [], "forecast": [] },
  "engineSettings": { "T": 24, "horizon": 1, "prep": "none", "act": "sigmoid", "lbFixed": 6, "nhFixed": 50 },
  "horizon": 1, "step": [1, 2, 3], "scoredSteps": [1, 2], "issue": [9983, 9984, 9985], "observed": [530.2, 541.7, 538.0], "night": [0, 0, 1],
  "preparation": { "method": "none", "mean": 0, "sd": 1, "profile": null, "clip": {}, "forward": "…", "back": "…" },
  "models": {
    "ar": { "name": "AR (least squares)", "forecast": [], "lower": [], "upper": [],
            "score": { "rmse": 0, "nrmse": 0, "r2": 0, "nice2": 0, "picp": 0, "crps": 0 }, "chosen": {},
            "fitted": { "model": "ar", "protocol": "https://frugalcast.cyrilvoyant.com/protocol#model-ar", "horizon": 1,
                        "data": "y = prepared series (see preparation)", "forecast": "y_hat(t + h) = b_0 + sum_j b_j x_j(t, h)",
                        "inputs": { "vector": ["lag 6", "…", "lag 1", "sin phase", "cos phase"], "standardisation": { "mu": [], "s": [] } },
                        "parameters": { "b_0": { "value": 0, "meaning": "intercept", "unit": "units of the prepared series y" }, "b": { "value": [] } } },
            "intervals": { "formula": "lower = clip(forecast + lo[k]), upper = clip(forecast + hi[k]), k = (t + h) mod T", "offsets": [ { "lo": -40.1, "hi": 35.2 } ] } }
  },
  "skipped": [{ "id": "par", "why": "needs a period" }]
}
```

**The two saves coincide.** `settings` is exactly the file of **Save file** (`frugalcast-job/1`, § 1), frozen at the Run click, with the two series when "Include my series" is ticked. **Open file** reads a results file back as a job (it takes its `settings`). `engineSettings` holds the same settings in the form the engine uses (`T`, `prep`, `act`…), plus the horizon.

**Indices.** `issue` is the index t of each forecast issue time, counted from 0 over the learning values used followed by the test values; the target is t + horizon. `step` is the position of the target in the test series (1 = first value). `scoredSteps` contains the exact test positions used for the main scores, after the common scoring filters. Compare this list when combining runs. At horizon h, for a test series that follows the learning series, the first forecast is normally issued from the last learning observation and targets step h. `night` (solar series) is 1 for a night target, where the forecast and both limits are 0; it saves you the sun-position computation of the protocol (§ 5).

**Preparation** (`preparation`): `method` (none, center, standard, profile), `mean`, `sd`, `profile` (T phase means), `forward` (series to prepared y), `back` (forecast of y to the original units), the two clipping rules and the night rule. Statistics are in the units of the series when Box-Cox is off, or in Box-Cox units when it is on. Box-Cox precedes centring, scaling or profile removal. With the mean profile removed, persistence and climatology bypass profile removal but still use Box-Cox if selected; otherwise they use the same preparation as the other models.

**Fitted model** (`fitted`, new in 1.6.0). For each model: the link to its equations in the protocol, the data it uses, the forecast formula, its inputs and its parameters. Every parameter has a `value`, a `meaning` and a `unit`, and its name is the symbol of the protocol (`b_0`, `b_j`, `beta`, `mu`, `s`, `lambda`, `phi`, `theta`, `c`…). The table below lists them. Inputs (`inputs`, for AR, kNN and the ELMs) give the vector in order, the lag numbers (lag l = y(t + 1 − l), oldest first), the mean `mu` and SD `s` used to standardise each lag, the PCA matrix `P` if any, the attention width `b` and rule `u_j = sqrt(L alpha_j) x_j` if selected, the optional `postStandardisation` means and SDs for weighted AR/ELM columns, and the clock inputs (sine and cosine of the phase, day of the week, day of the year, at the target index t + h).

| Model id | Parameters (symbols of the protocol) |
|---|---|
| persistence, cyclic | none |
| climatology | `m`, mean of the fit targets |
| cycleclim, gap | `c[k]`, mean profile, k = 0 … T − 1 |
| cliper | `rho_h`, `mu` |
| blendcorr | `lambda[p]` by ISSUE phase p = t mod T |
| blendls | `lambda[k]` by TARGET phase k = (t + h) mod T |
| es | `rho_h`, `mu`, window `W` |
| artu | `alpha`, `K` (tables, R = 0.05), `rho(h)`, `rho(2h)`, `mu`, `a1`, `a2` |
| holtwinters | `alpha`, `beta`, `gamma`, `L_0`, `maxS`, end-of-learning `L`, `B`, `S[k]`; the recursion runs on every observed value |
| theta | `theta`, `c[k]`; trend = trailing mean over one period |
| ar | `b_0`, `b` (one per input, in the order of `inputs.vector`) |
| par | `byPhase[k]`: order `p`, `phi[1 … p]` (on weighted lags with attention, same coefficient count); `annualProfile` (TMY) |
| arma | `phi[j]`, `theta`, phase means `c`, long AR `a[1 … q]`, `q` |
| complexar | complex `c` (re, im), `s`, `tau`, `floor`, `lags`, optional PCA |
| knn | `k`, `d`; the bank = learning windows `bank.first` to `bank.last`, labels y(t′ + h) |
| cart, gb | `start` (mean change), `trees` (each question: `input`, `below`, `yes`, `no`; each answer: `value`, already multiplied by `rate`), `rate`; forecast = y(t) + `start` + the answers |
| the 14 ELMs | `hidden.w` (n × d input weights), `hidden.w0` (biases), activation `g`; `beta`, `mu`, `s` (log-MSE: `mu_v`, `s_v`, `c`; Box-Cox: `mu_v`, `s_v`, `l`; GLM: `beta`, `c`) |

`intervals.offsets` gives, per target phase k (or one pair without a period), the lower and upper offsets `lo` and `hi`, calibrated on the validation errors (§ Interval calibration). Without Box-Cox, add them to the forecast in the units of the series. With Box-Cox, add them to `models.<id>.boxcox.forecast` in Box-Cox units, then apply the inverse power and the clipping rules. Complex AR has dimensionless offsets: multiply them by its interval scale before adding them, on the same scale as that forecast. The exported `lower` and `upper` arrays are already in the original units; do not transform them again.

**Disjoint series.** `preparation.learningTrimmedCount` is the number of trailing learning values omitted to retain whole periods. Recompute from the remaining learning values followed by the test series. `inputs.clocks.resetAtForecastSeries` says whether the clock restarts at the first test-series value. Validation keeps this same physical boundary; it does not restart clocks at each fit cutoff.

**Attention.** `transform: "weighted-lags"` replaces lag values without adding any input. Each window has its own normalized Gaussian weights, alpha_j proportional to exp(-(x_1 - x_j)^2 / b^2), with the kernel width fixed at b = 1. AR and ELM export `postStandardisation.mu` and `.s`, fitted only on the fit rows; kNN has no second standardization. PAR exports the order and weights rule by phase; ARMA weights only its AR lags; complex AR weights both parts of each of its six complex inputs from their real levels. Clock inputs are unchanged. See [the complete conventions](https://frugalcast.cyrilvoyant.com/protocol#attention-formula).

Optional input diagnostics in `models.<id>.inputs.finalInputs.attention` include `meanWeights` (mean normalized kernel weight of each lag over the learning windows) and `meanFactors` (mean of the actual multiplier `sqrt(L alpha_j)`, not the square root of the mean weight). These are descriptive, not fitted regression coefficients or predictive importance. Clock inputs are outside this normalized lag weighting and keep multiplier 1. PAR has varying windows by phase, so its combined diagnostics must not be read as one fixed input window.

**Recompute outside FrugalCast.** [`test/refit_outside.py`](https://github.com/cyrilvoyant/frugalcast/blob/main/test/refit_outside.py) in the GitHub repository (Python with NumPy, no FrugalCast code) reads a results file and recomputes every forecast and both limits from `settings`, `preparation`, `night` and each `fitted` block. It is also a worked example: one function per equation of the protocol. On 2026-12-02 the ten export cases with weighted lags were recomputed, with a largest gap of 3.5e-13 standard deviations of the observations (threshold 1e-9). Three files downloaded through the browser are checked separately in the release log.

The other fields: `score` holds all the metric keys: rmse, nrmse, mae, nmae, mbe, nmbe, maxae, r2, r, nice1, nice2, nice3, niceS, picp, ace, mil, nmil, wink, crps, ncrps (normalised errors are fractions, never %). `chosen` gives the settings picked by cross-validation. `score` uses the selected test targets, including for the `persistence` reference. In solar mode with `scoreOn: "day"`, `scoreAll` uses all targets with the same forecasts. `score.notes` explains unavailable or adjusted metrics. `cvValidation` records the requested and effective selection mode, eligible folds and any fallback. Each model reports `validationFolds` (count, RMSE, and bias, as forecast minus observation), `validationScale`, and `tried` with each searched configuration's `cvRmse` in the units of the series.

### Your forecasts (2.0.0)

Optional. You give your own forecasts with their dates; FrugalCast scores them with the four models, on the same targets, and builds their interval with its own method.

- **Dates only.** Give the timestamp of each forecasted observation as `date;forecast`, or import the lines with **Import your forecasts** (CSV or NetCDF). Both observation series must be dated. Dates outside both series are listed and skipped. A timestamp within a series must match its time grid.
- **Common test targets.** All models use the same eligible test observations with a supplied forecast and an available interval. The results list the counts in `models.yours.coverage`.
- **How limits are calculated.** Fixed intervals use eligible learning errors (observation minus forecast). These exclude filled observations and use daytime errors for solar series. The run's Gaussian option uses the standard normal quantiles of the chosen levels, multiplied by the root mean square (RMS) of these errors. The conformal option uses at least 20 eligible errors and requires the ranks for the requested limits and centiles. It falls back to Gaussian when the count or ranks are insufficient. With fewer than two learning errors, **rolling Gaussian** limits use the errors already observed by each issue time, up to and including that time. The first targets without two known errors are excluded from all scores. `interval.scale` gives the rolling RMS per target. The supplied forecasts and their limits stay in the original units, including when Box–Cox is selected for the built-in models.
- **Horizon.** The `yours.madeStepsAhead` number must equal `horizon`. Each date is the target time, when the observation is made. For a different horizon, supply the forecasts produced at that horizon. The example generator keeps the supplied forecasts in jobs with their declared horizon.
- **Complete example.** [example-job-with-yours.json](example-job-with-yours.json) contains both dated observation series and a `yours` object for a six-step-ahead external forecast. Each forecast uses the value from 24 steps earlier, which was available when the six-step forecast was issued. A script can populate `yours` with `name`, `madeStepsAhead`, `dates` and `forecasts`. Dates and forecasts have the same length and `null` denotes a missing forecast.
- **Results file.** `models.yours` contains `forecast`, `lower`, `upper`, `hasForecast`, the interval method in `interval`, the offsets in `intervals`, the learning error count in `calibrationErrors`, `score` and `coverage` (`targets`, `withForecast`, `withInterval`, `scored`). Missing forecasts or limits are `null`. The CSV adds `yours_lower`, `yours_forecast`, `yours_upper`, with empty cells for missing values. The supplied forecasts appear in the scores, paired tests and plots. The input inspector covers the built-in models.
- **Out of sample.** FrugalCast cannot check how your forecasts were made. If your model was fitted on the learning values it forecasts, its errors there are too small and its interval too narrow.

### Check a six-hour electricity forecast

Open [example-load-audit.json](example-load-audit.json) and click **Run**. This synthetic hourly case has eight learning weeks and two test weeks in MW. The supplied forecast for hour t uses 0.65 times demand one week earlier, plus 0.35 times demand one day earlier, plus 0.30 times the change from t−30 to t−6 hours. All inputs are known at issue time. Nine forecasts are deliberately missing.

Use **MAE** to compare typical absolute errors. Of 336 test observations, five precede the first eligible target and nine lack a forecast. All five series are compared on the remaining 322. The supplied forecast has no original bounds. FrugalCast estimates them from past errors. The exported JSON includes the common target list in `scoredSteps`.

## 4. Model ids

- **Persistences:** persistence, cyclic, climatology, cycleclim, cliper, es, artu, blendcorr, blendls, gap.
- **Classical:** ar, arma, par, holtwinters, theta, complexar, knn.
- **Trees (2.0):** cart (one regression tree), gb (gradient boosting). Small by default, see `fixed`; only `inputs` (Size) is searched. Input reduction: `mi` and `pacf` only; `pca` and `attention` do not apply.
- **ELMs:** elm, elmols, elmrr, elmtik, elmen, elmmae, elml3, elmlp, elmhuber, elmm, elmlogmse, elmboxcox, elmglm, elmcorr.
- **Frugal foundation model (2.0):** fm (FrugalCast-FM). Pretrained, nothing is fitted on the job's series.
  - Horizons 1 to 24 only; at other horizons it is set aside with its reason in `skipped` (with `h`), the other models still run.
  - Reads the 96 values before each forecast start, as cleaned (filled, solar negatives clipped), without the preparation, Box-Cox or input reduction of the other models. Every value it reads, and every test value, must be ≥ 0; otherwise it is set aside.
  - When it takes part at a horizon, every model of the job is scored on the same targets: the forecast starts that have a full 96-value window. Where no start has one (short test series that does not follow the learning series), it is set aside at that horizon only.
  - Interval: only `qlo`, `qhi` and `bandAsym` apply, read from its own forecast distribution; `bandKind` = "gaussian", `bandPhase` and the conformal calibration do not apply. `filledTest` and `filledLearn` (indices of filled values) are left out of the solar scale centile.
  - Its weights (three files, 41.4 MB, checked by SHA-256) are downloaded from the same website the first time it is chosen and kept in the browser cache; the series never leaves the browser. Results add `fm` (scale rule, number of forecast starts, reused horizons).

Models that cannot run on a series (no period, negative values, or since 1.8.0 no finite fit at all, for instance a GLM after a Box-Cox power of 2) are set aside, with the reason in `skipped`; the other models still run. When test values were filled (`filledTest`), the results hold `filled` = { `test` (count), `testShare`, `byHorizon`: [{ `h`, `excluded`, `scored` }] }.

## 5. Beyond the page

The page is meant to be used by a person, with up to 50,000 values in a job and at least max(200, 3 × the longest input window + horizon + 50) learning values (the engine's own check). For automated or larger work (no fixed size limit, the available models, several horizons, saved models, forecasts of the future, scheduled runs), use **FrugalCast Local**, the Windows kit with a free personal key (in preparation).

## 6. Cite and licence

The tool is free for research, teaching and any non-commercial use, provided you cite it:

> Voyant, C. (2026). FrugalCast: a browser benchmark of frugal forecasting models with prediction intervals (Version 2.0.1) [Software]. Mines Paris – PSL. https://doi.org/10.5281/zenodo.24197717 (all versions)

Cite the papers of the models you use as well. After a job opened from a file or a link, the page offers a `.bib` file with the papers of the four models.

- Code: PolyForm Noncommercial 1.0.0.
- Texts and figures: CC BY-NC 4.0.
- Commercial use: ask the author.
- See `LICENSE.md`.


## Interval calibration and unbounded outputs

All models keep the same temporal cross-validation and final fit on the full learning series. Calibration pools out-of-sample errors from validation folds 2 to 4 (the first fold, fitted on one fifth of the learning series only, is left out), not in-sample errors of the final fit. Climatology, a constant forecast, always gets one global interval. The same cross-validation also selects settings: this is conformal-style calibration, not the CV+ algorithm or a separate split-conformal calibration block. No formal coverage guarantee is claimed for dependent time series.

- Symmetric (`interval.mode: "symmetric"`, with `interval.coverage`): sort absolute errors and take rank `ceil((n+1)*coverage/100)`, then forecast ± that margin.
- Asymmetric (default; balanced levels from `interval.coverage`, or explicit `interval.lower` and `interval.upper`): use the positive errors for the upper limit and the negative errors for the lower limit, each at rank `ceil((m+1)*(2p-1))` of its own sorted absolute values (m = number of errors of that sign, p = level as a fraction); the median is the forecast (1.7.0). The lower and upper fields explicitly select this method, even for balanced tails.
- Gaussian: a separate parametric method, point forecast plus normal quantile × root mean square of calibration errors, with the model interval scale where present. The residual mean is not added. With Box-Cox, margins are applied before the inverse power, so equal margins need not stay equal in the original units.
- A conformal rank outside 1…n is unbounded, not capped at the largest observed error. Small phase groups fall back to global errors; if global ranks also fail, the result carries a note. The 99 centiles, PIT, fan charts and approximate CRPS use the same quantile function. A zero forecast scale gives a point mass, including when an unscaled margin is infinite.
- Model results include `interval` metadata: method (`mode`), calibration error count, folds used (`folds`), per-phase flag (`perPhase`), source and fallback phases. JSON exports encode unbounded numeric values as strings `"Infinity"` or `"-Infinity"`; unavailable values remain `null`. CSV uses `Infinity` / `-Infinity`. The screen shows ∞ and notes; an unbounded fan is truncated to the plot frame and labelled.

Background: [Cyril Voyant’s conformal prediction tutorial](https://www.cyrilvoyant.com/tools/probabilistic-solar-forecasting/), which uses a separate chronological calibration block. The score and symmetric construction agree; the calibration protocol differs as explained above.

Cross-validation models use less training data than the final fit, so their errors can yield conservative intervals, especially for models that improve with more data. This is a possible explanation, not a guarantee: measured coverage can also fall below the target. Compare coverage and width on untouched test data.


## Version 1.5.0: Inputs and export compatibility

`inputSize` is `"0"` (one tenth), `"1"` (quarter), `"2"` (half), `"3"` (full period), or `"auto"`. The existing `search.inputs` and `fixed.inputs` fields are still read. For no period, the four candidate sizes come from the existing nonperiodic input grid (maximum32).

`inputSelection: {"method":"mi", "keep":20}` selects none/mi/pacf/pca with a whole percentage 1–99 in the interface. Retained count is `max(1, Math.round(keep*M/100))`. With reduction, Size Auto uses the maximum candidate window, not four reduced-size CV trials. MI/PACF rank the prepared learning series once per horizon. PCA retains that NUMBER of components; measured explained variance is reported. Legacy `pca:true,pcaVar:0.2` is read as PCA20% components: **the meaning of pcaVar changed from variance share to component share**. PCA and filters cannot be combined. Legacy combined jobs retain their explicitly selected MI/PACF method; the obsolete PCA flag is ignored.

Saved jobs may include `retainedInputs` (by horizon and model) and legacy `fittedInputs`, both informational only and ignored on reload. Rankings and fitted models are recomputed after Run. Metadata is omitted if current data/settings differ from the completed run. Result JSON contains raw chosen keys plus readable `parameters`, complete `inputs`, and diagnostic statistics. Since 1.6.0 the results file (`frugalcast-results/2`) also holds every fitted weight and parameter (`fitted`, § 3); the job file itself holds settings and series only.

Downloaded forecast CSV starts with comment lines beginning `#` containing version, reduction, percentage, size, preparation and each model's retained inputs/parameters/diagnostics. The matrix header and numeric rows are unchanged. In pandas use `pd.read_csv(path, comment='#')`; other readers must skip `#` lines before parsing the header.

The page diagnostics use the scored test targets. The scatter plot shows a two-sided Student t test of Pearson r ≠ 0 for each model, not a comparison of forecast accuracy. The QQ plot standardises the same test errors (forecast minus observation) used by Jarque–Bera. PIT has an approximate chi-square uniformity test; the violin uses the paired Wilcoxon comparison of absolute errors. Autocorrelation, small samples and multiple comparisons limit p-value interpretation. See `/protocol#plot-diagnostic-tests`.

For export compatibility, the existing `diagnostics` object still contains `bestByR2` (highest squared Pearson correlation), `byModel.r`, `byModel.r2` and the legacy Williams comparisons of signed correlations. These fields are distinct from the forecast R² score. The page no longer displays Williams, and the new Student table adds no export field.


### ARMA reduction in 1.5.0

ARMA defaults to a direct-horizon HR-inspired extension: stage 1 retains the long Yule–Walker AR with m=max(20,largest lag+1), and stage 2 regresses w(t+h) on observed lags and its current residual z(t). MI/PACF select a lag subset; PCA does not apply. There is no forecast reinjection, no recalculated-innovation recursion and no reciprocal mapping of theta. Outputs can change even at h=1 and with Reduction=None. Saved engine states expose strategy=direct-hr, horizon, longAR, hrOrder and the raw theta coefficient. The legacy moments estimator is retired in 1.5.1: old moments jobs use HR direct and receive a migration note. A future local-kit predictor must support this new state strategy before loading these states. See /protocol#model-arma.

For complex-AR PCA, the real target is centered by the fit's learning-series mean and that mean is restored; imaginary target/volatility remain uncentered. Individual lag columns retain their own training-column means for PCA standardization.


### PAR order selection (1.5.1)

PAR: order chosen per phase by BIC (Eq. 11), at most min(2T, 48, max(1, floor(n/4))), n = usable learning values of that phase in the fit (tool bound). The model still uses contiguous lags; MI/PACF/PCA do not apply to PAR. This tool bound can change results from 1.5.0 at identical settings. Full phase-specific orders and lags remain in result JSON, saved retainedInputs and commented CSV; the interface shows their range and median. A phase whose design has rank zero (all its lag values zero) has order 0 and an empty lag list. A phase whose targets are all zero (night for solar data) can keep a positive order, with zero coefficients.


### Direct forecasts (1.5.1)

Every model forecasts directly: a separate fit for each horizon h predicts y(t+h) from values known at t; no forecast is fed back as an input. Holt–Winters uses L+hB+season from observation-updated states. PAR uses direct per-target-phase regressions instead of the recursive Eq.8 of the article; its h1 results match the previously bounded model. ARMA uses the direct HR-inspired extension and can change also at h1. Old armaMethod=moments jobs migrate to HR direct with the note: moments retired in 1.5.1, HR direct used. Prospective local-kit adapters must support direct-par/direct-hr states before importing states from this version; the existing recursive adapter is not compatible.


### Informational model warnings (1.5.1)

When PAR is selected and floor(learning length / T) < 30, the page displays a short-history warning without refusing, clipping or changing the forecast. Saved jobs and result JSON include `modelWarnings` records (`model`, `code`, `cycles`, `message`); model input metadata in JSON/Save/commented CSV also carries its applicable warnings. Saved warnings are informational: the page recomputes them from the current series, selected models and period, rather than trusting an imported warning. At 30 complete cycles or more, this particular warning is absent; that is not a guarantee of stable or accurate forecasts.


## Box-Cox power and diagnostic plots (1.7.1)

`boxcox: true` applies the Box-Cox power to the raw series, then the preparation. In the results, `preparation.boxcox` holds `boxcoxLambda`, and the `forward` and `back` formulas start and end with the power. Each model also holds `boxcox.boxcoxLambda` and `boxcox.counts` (back-transformed values out of the domain, set to 0 for λ > 0 or +∞ for λ < 0). With `boxcox` false or absent, forecasts, interval limits and metric scores are unchanged from 1.7.0; diagnostic plots and displayed tests are updated as described above.
The six diagnostic plots are descriptive and add no export field. A model with |nMBE| > 0.05 is flagged as biased on the page.

## Input labels and the dated annual example

The page calls the two inputs Learning series and Test (observed).
The JSON fields remain `learn` and `forecast`. Existing job files use the same format.
The test series contains observed values so the page can compute scores.

The Kragujevac GHI example has its UTC start time, 2023-09-01T00:00Z, so `annual: true` can be used with it.
The active annual option is shown beside the checkbox. PAR still needs five years of learning data for its annual mode.


### Variable names and source units

`variableInfo` is optional descriptive metadata saved with the series (name, label, unit, unitLabel, description). It changes no data or model setting. NetCDF units are read from the variable `units` attribute; if absent, the page says that the file supplies no unit. UCI Bike Sharing temperature, feels-like temperature and wind speed are labelled as normalized, not converted. Settings-only exports omit this metadata.


### Two-file import

Two files: learning, then test uses two independent file readers for one site. Choose the same quantity and units. Dates are checked on the learning grid; a later test is separate, and no date is inserted between the files. Units or positions that conflict are refused; missing metadata require explicit confirmation. Each file keeps at most 10,000 output values. Fill is the same rule as on the page; filled test targets are excluded from scores. Without dates, say whether the test follows directly.

### Inspect model inputs

After a completed Run, the collapsed panel shows, step by step, what each of the 34 models receives and returns. Nothing is calculated until the panel is opened. Choose a model, the learning or test series and a time t (slider or arrows): a table gives the real inputs at t and at the 5 previous issue times, after preparation, scaling, PCA or attention and with the clock inputs; a row gives the weight of each input, then the model, its forecast and the observed value. For the linear models (persistences, climatologies, CLIPER, BLEND, smart persistence, ES, ARTU, Theta, Holt-Winters states, AR, PAR, ARMA, complex AR), constant + sum of weight x input rebuilds the forecast exactly. For ELMs the row gives the mean path weight of each input, (s/n) sum_i W_ik beta_i over the n neurons (random input weight x learned output weight x output scale): a structural summary, not an exact weight nor a sensitivity. kNN inputs have no weight. For CART and GB the row counts the questions asked about each input, and a line gives the questions followed at time t. For ELM and kNN the note also gives R2, the share of the variance of their test forecasts that the best linear formula of the same inputs reproduces (how linear the model acts; not an accuracy score). Test rows show the forecasts of the Run; learning rows describe the final fit. A copy icon copies all rows (tab-separated). Inspection neither refits a model nor changes forecasts, scores or the JSON export; when settings change after the Run, the panel says so. Details: protocol, section Inspect model inputs.
