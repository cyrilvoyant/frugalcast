# FrugalCast

[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.24197717.svg)](https://doi.org/10.5281/zenodo.24197717)

**Does your model beat a simple one?** Paste a regularly sampled time series and choose four of 34 frugal forecasting models. Compare their forecasts and prediction intervals with 20 point and probabilistic metrics. The calculations run in your browser.

**Live tool: https://frugalcast.cyrilvoyant.com/**

- **34 models:**
  - persistences, climatology, CLIPER, BLEND, smart persistence, exponential smoothing, ARTU;
  - Holt-Winters, Theta, AR, ARMA (Hannan-Rissanen), periodic AR (PAR-BIC), complex-valued AR, kNN analogues;
  - two tree models, small by default: CART (one regression tree) and GB (gradient boosting, 50 very small trees);
  - 14 extreme learning machines;
  - FrugalCast-FM, a frugal foundation model (fixed weights, nothing fitted on your series).

  Each model follows its paper or reference code; every change is stated in the protocol.
- **Intervals:** conformal-style or Gaussian for models calibrated on the learning series. FrugalCast-FM provides intervals from its own distribution.
- **20 metrics:** RMSE, nRMSE, MAE, MBE, R², NICE¹ to NICE³ (skill against persistence), PICP, ACE, MIL, interval score, CRPS, and more.
- **Validation:** purged, expanding-window, time-ordered.

## Try a forecast audit

Choose **Compare a supplied forecast** in Data, click **Load the example**, then **Run**. Select **MAE** in Forecast comparison. Can a simple model beat the supplied six-hour electricity forecast? Check the interval coverage as well. The [synthetic example](example-load-audit.json) includes observations and dated forecasts, including deliberate omissions. [How to reproduce the comparison](API.md#check-a-six-hour-electricity-forecast).

## Data rules

1. No gap: one value per time step, night included. A measurement is missing: put a number (0, the previous value or a mean), so that the line still exists.
2. No missing value: no NaN, NA or empty line.
3. Phase known: the models know the hour of a value only from its position. When the series to forecast follows the learning series from the very next step, the phase is known. Otherwise, two questions say which sine/cosine inputs are kept (see 1.4.0 below).

A data check appears under each box as soon as data are pasted. Each line may start with its date (`2026-06-01T10:00;412.5`): only the values go to the models, and the dates let the page also check rules 1 and 3.

## What is new in 2.0.1

No change to the results: `engine.js` is identical to 2.0.0.

- Protocol: the explanation of **Your forecasts** (section 15) is back, and **Automatic period** (section 16) has its title again.
- The top menu fits medium screens, the Lower and Upper boxes are level, and long formulas no longer widen the page on a phone.
- FrugalCast-FM is also available for Python and MATLAB: https://huggingface.co/CyrilVoyant/FrugalCast-FM

## What is new in 2.0

- **Guided and Expert.** Guided explains the four steps. Expert opens settings and diagnostics. Both run the same calculations for the same inputs.
- **34 models.** CART (one small tree), GB (50 very small trees) and FrugalCast-FM (a small foundation model) join the 31 models of 1.9.0, which keep the same numbers with the same settings. Tree sizes can be changed. Each model has a small drawing and five complexity bars.
- **Three cycles, found automatically.** An FFT search in the learning series fills cycles 1, 2 and 3 in time steps, or leaves them empty. Change them as you like; any length works. Try with and without: cycles do not always help.
- **See your data first.** The page draws the pasted series, its distributions, and what the models receive after the preparation you choose.
- **Forecastability.** This index measures dependence at the chosen horizon in learning data, after differencing one cycle apart when a period is set. Its labels describe one lag only. Judge the models on test observations. [Method and limits](https://frugalcast.cyrilvoyant.com/protocol#forecastability).

- **Report Light and Full.** Choose NICEΣ, MAE or RMSE in Forecast comparison. Both reports give the cycles in steps and the forecastability diagnostic. Light summarises the completed run on one A4 page. Full adds the target counts after each exclusion, largest errors, interval diagnostics, fitted parameters and references. Download the companion JSON to replay with the same comparison metric.

- **Your forecasts.** Paste or import dated forecasts from another model. FrugalCast scores them alongside four built-in models on the same eligible test targets, and builds their prediction intervals. The results table, charts, JSON, CSV and printable reports include the supplied forecasts.
- **Electricity use of homes.** Two new hourly examples from the Sydney region: the mean of 276 homes, and one home, much harder to forecast.
- **FrugalCast-FM.** The Foundation model group contains a fixed-weight model that uses the last 96 values and returns a forecast distribution for up to 24 future steps.
- **A clearer workflow.** Choose an example in the list and it loads. Start with a model preset or choose four individually. Advanced settings can stay folded. The information icons work with keyboard, mouse and touch.
- **Results and citations.** The comparison uses the selected metric and reports coverage against the requested level. Cards and tables use NICE<sup>Σ</sup> as their main skill score. Charts have text descriptions, and the coverage plot marks the chosen tolerance. Copy the citation or download relevant BibTeX entries below the results. The full bibliography is organised by topic.

## Changes in 1.9.0

- Inspect model inputs, for all 31 models: at a chosen time t and the 5 previous times, the inputs the model really receives (after preparation, scaling, PCA or attention), their weights, the model, its forecast and the observed value. Linear models rebuild their forecast exactly; ELMs show the mean path weight of each input; ELM and kNN show an R² of how linear they act. Explained in the protocol.
- ARTU has no constant term any more: y = (α+K) y(t) − αK y(t−h). Before modelling now starts on Centre and scale it for all models; choose Use the series as it is to see what it brings (centred, ARTU forecasts are the same as 1.8.0). A job file without "prep" still means the series as it is.
- The annual clock inputs use a 365-day year, as the average year of PAR (was 365.25).
- Fill the gaps on the page now gives the same values, dates and filled positions as the import window. Filled values stay marked through edits and saved jobs and are never copied into another gap; filled test values are never scored.
- Clearer refusals that name the series and the line and change nothing; infinite interval limits are reported as not computable.
- A printer icon on every figure exports it as PNG or SVG (current window kept). Printable reports: LIGHT (one A4 page) and FULL (all scores, figures, settings, tests, provenance, references), with a companion results JSON.
- "Test (observed)" names the observed test values (old job files still open). Help on the train/test split and on the temporal cross-validation. Import of two files: learning, then test. Ask a question (address shown), Collaborate and Code links; 404 page. nMIL in the results table by default; the ELM search table is called Candidate search; plots and inspector open in the middle of the series.

## What is new in 1.8.0

- Import window for .csv and NetCDF (.nc) files, from the computer or a web address, read in the browser: share of invalid values, gap filling, at most the last 20,000 time steps, split into learning and test series (default 50 %, test starting at midnight UTC).
- One rule to fill gaps and missing values (page and import): fewer than 3 steps, the last measured value; longer gaps, the same UTC time the day before, or the same date, ISO week or month the year before. Filled test values are never scored.
- Variable names and source units shown; NetCDF units come from the file, none is invented.
- Clip off by default, ticked with Solar series (then negative measurements are also set to 0). Minimum learning length max(200, 3 × longest input window + h + 50). Default period from the dates (day, or year for daily and weekly data, or none).
- A model with no finite fit is set aside; the other models still run. 17 examples grouped by type.

## What is new in 1.7.1

- Optional Box-Cox power in Before modelling (Box and Cox 1964), only when every value is > 0, with no shift. Lambda is chosen by maximum likelihood on the learning series (grid -2 to 2 by 0.01) and shown on the page and in saved files. Forecasts, centiles and limits go back to the original units. Unticked, every forecast, interval and metric is the same as 1.7.0.
- Six diagnostic plots, each naming its best model: reliability, PIT, QQ, forecast against observation, error density (smallest |nMBE|, nMBE of each model) and a violin of the absolute errors (nMAE). Chi-square, Jarque-Bera, Student t (r ≠ 0) and paired Wilcoxon tests under them. The QQ plot and Jarque-Bera use the same test errors.
- Bias flag when |nMBE| > 0.05, with advice to try centring for PAR without annual cycle and complex AR without PCA.
- Inputs named Learning series and Test series (forecast and scored); the annual cycle can be ticked on the Kragujevac GHI example.

## What is new in 1.7.0

- Every prediction interval now contains the point forecast and the median of the forecast distribution is the forecast.
- Asymmetric conformal intervals: the upper limit is the forecast plus alpha+ times the scale, from the positive errors; the lower limit is the forecast minus alpha- times the scale, from the negative errors (one pair per phase when per phase is ticked). Before, the limits were ranks of the signed errors and could lie on one side of the forecast.
- Gaussian intervals: centred on the forecast with the root mean square of the errors (before: forecast plus mean error, with the standard deviation).
- The dashed line of the fan chart is the point forecast. Symmetric intervals, forecasts and point scores are unchanged; PICP, MIL, Winkler, CRPS and PIT change. Checked in Lean 4 and on the seven examples (no band without its forecast).

## What is new in 1.6.1

- Pearson r is not defined when the scored forecasts or observations are constant (climatology without a night rule, for example): it is now shown as – and exported as null, instead of 0. No forecast, interval or other score changes (checked on 11 jobs and every model: about one million numbers identical to 1.6.0).
- Protocol: the kNN link and section title no longer say experimental.
- Tests: `test/scores.mjs` checks r for constant and varying series.

## What is new in 1.6.0

- New model: kNN analogues (Brath, Montanari and Toth 2002), the 31st model. It averages the values observed h steps after the k learning windows closest to the current one; no fitted coefficient.
- New option: attention on the lags. Every lag is kept and weighted in place, u_j = sqrt(L alpha_j) x_j, with alpha_j = exp(-(x_1 - x_j)^2 / b^2) / sum_l exp(-(x_1 - x_l)^2 / b^2) and a kernel width fixed at b = 1. No input is added. Used by AR, ARMA, PAR, complex AR, kNN and the ELMs. It does not always improve the forecast: compare it with None.
- Download JSON holds every fitted weight and parameter of each model, with the symbols of the protocol, their meaning and unit. `test/refit_outside.py` (Python and NumPy only) recomputes every forecast and interval bound from this file. Open file reads a results file as a job.
- Correction: when the series to forecast was taken later, the validation folds restarted the clock inputs at the end of their fit part; AR and the ELMs can change for such jobs. Otherwise, without attention, the 30 models of 1.5.3 give the same numbers.
- Tests: `test/` holds the automated tests and the recomputation script (see `test/README.md`).

## What is new in 1.5.3

- No change to the results: `engine.js` is identical to 1.5.2.
- Main page: wider layout, equations typeset with KaTeX as in the protocol, the equation of each of the 20 metrics, the BIC of PAR written out.
- New section "Words used on this page": short definitions of the terms used by the settings and the results.
- How to read the p-values of the plot tests (PIT chi-square, Williams, Jarque–Bera); clearer Reduction menu and help.

## What is new in 1.5.2

- Complex-valued AR: coefficients fitted by unpenalized complex least squares (λ = 0; minimum-norm solution when the design is rank-deficient) instead of the reference ridge λ = 3.74. This is a stated FrugalCast choice; on the examples the nRMSE changes are small, in both directions. Other models are unchanged.
- Protocol: smoothed cubic (L3) loss written out, Huber multiplier 1.345 explained, ARTU tables related to the Yule–Walker equations on lags h and 2h, BLEND clipping written min(1, max(0, ·)).

## What is new in 1.5.1

- Every model forecasts **directly**: a separate fit for each horizon h predicts y(t+h) from values known at t; no forecast is fed back as an input. ARMA(p, 1) (Hannan–Rissanen) and PAR are now fitted per horizon; the papers forecast PAR recursively (Eq. 8), and this direct strategy is a stated FrugalCast choice. The legacy ARMA moments estimator is retired (old jobs run with HR direct and a note).
- PAR: candidate order capped by the usable per-phase sample count, p ≤ min(2T, 48, max(1, floor(n/4))); a warning appears when the learning series covers fewer than 30 cycles.
- New protocol section **Models: equations and estimation**: for each of the 30 models, the forecast equation at horizon h, the coefficients, how they are estimated, and the stated adaptations. Each model card links to its equations.
- New **Data distributions** panel under Before modelling (collapsed by default): kernel densities of the learning values and of the values to forecast as the models see them, with mean, standard deviation, skewness and kurtosis, before any model is run.
- Protocol equations typeset with KaTeX 0.16.11 (MIT licence, `katex/LICENSE`), served from this site: no third-party request.
- Sun-position fields checked before the run; settings saved with incomplete fields; protocol reordered and linked from the main page (model equations, metric formulas, tests).

## What is new in 1.5.0

- One **Inputs** block: the window size (a fraction of the period, or Auto by temporal cross-validation) and one input reduction, None, mutual information (MI), partial autocorrelation (PACF) or principal components (PCA). A gauge sets the share kept, from 1 %: max(1, round(p × M / 100)) lags or components.
- MI and PACF rank the lags on the prepared learning series only (mean profile removed if chosen), once per horizon; the test series never enters the ranking. PCA keeps a number of components, not a share of variance.
- Reduction works for AR, ELM, complex-valued AR (PCA fitted on the real part) and ARMA(p, 1) (MI or PACF lags in Hannan–Rissanen; no PCA). The inputs finally kept are shown on each model card and saved in the job file, the JSON and the CSV.
- Each setting on the model cards has a short definition; a CV badge marks values chosen by cross-validation.
- Short tests under the diagnostic plots: Student t test of r ≠ 0 (forecast against observation), χ² test of PIT uniformity, Jarque–Bera test of the test errors (the same errors as the QQ plot). p-values are indicative, since errors are autocorrelated.
- CSV export starts with `#` comment lines (settings and kept inputs); read it with `pandas.read_csv(..., comment='#')`.
- Six metrics ticked by default (nRMSE, nMAE, R², NICEΣ, PICP, nCRPS); all others stay available.

## What is new in 1.4.0

- Night for solar series (GHI, GTI, PV), three choices: from the **sun position** (latitude, longitude, UTC time of the first value; causal, as in real use: forecasts 0 when the sun is below the horizon over the whole step, daytime scored when the sun is above 5°), from observed zeros (retrospective, as before), or no night rule.
- Series to forecast taken later (for instance one year after the learning series): its first forecasts wait for a whole input window inside it. Right after the learning series, all sine/cosine inputs are kept. Not right after (later, or another site): two questions, read from the dates or confirmed by you: same day of the year, and same hour of the day (daily data: same day of the week; monthly data: same month). Not the same: no period, so no clock inputs and no cyclic model. Same hour only: the sine/cosine of the period kept, not the day of the week nor of the year. Both: all kept. The last learning values that do not fill a whole period are left out. With dates, only the period buttons that match the time step are active. The data check says what is used.
- Are two models really different? Wilcoxon signed-rank test between every pair of ticked models, on demand under the scores, with what the p-value means and does not mean.
- The JSON export holds the SHA-256 of the engine and of both series, the Wilcoxon pairs and the BibTeX references.
- New page [protocol.html](https://frugalcast.cyrilvoyant.com/protocol): the protocol with its formulas, known limits and version history.
- Alice Springs example: 12 days to learn and 5 to forecast (was 15 and 2), same 4,896 values.
- Results of the "observed zeros" mode and of non-solar series are unchanged.

## What is new in 1.3.0

- Inputs: 1/10, 1/4, 1/2 or all of one period, capped at 500 past values (was 0.5 to 2 periods). For 5-minute data (period 288): 29, 72, 144 or 288 lags instead of 125 to 500; the recent past now has its say. Without a period: 3, 8, 16 or 32 lags. Results change for every model (the scored samples start after the longest input window).
- ELM draws: each ELM keeps the best of 5 random hidden layers (was 30 in 1.1.0 and 1.2.0), searched settings or not: runs are about 6 times faster.
- NICE of 1 or more is shown in red with an asterisk: the model does no better than persistence on this series, so it is not reliable there.

## What is new in 1.2.0

- Same phase: both series start at the same hour (the same phase of the period). The data check refuses a learning series that is not whole periods (whole weeks when the week is ticked) and, with dates, a series to forecast that does not start at the same phase; without dates, a warning asks to check it. The examples are cut into whole days or weeks.
- Week: the clock input is now the day of the week (1 to 7, sine and cosine), not the hour in the week. Results change when "weekly" is ticked.
- Annual cycle (sine and cosine of the day of the year): one year of learning data is enough (was two).
- Dated series with gaps (weekends, holidays): one click fills every missing step of both series with the previous value or the mean of the values around it; daily data then get the period 7.
- Clock inputs written in full under the period (hour of the day, day of the week, day of the year).

## What is new in 1.1.0

- Inputs: 1/4, 1/2, 3/4 or all of M past values, with M = min(2 periods, 500); without a period, M = 32 (8 to 32 lags instead of 1 to 8). Series with a period of up to 250 steps give the same numbers as 1.0.0.
- Optional date column and a data check under each box; empty lines and non-finite values are refused with their line number.
- Models that need a period cannot be chosen when the series has none.
- New examples: GTI Ajaccio (5 min), PV production Alice Springs (5 min, DKASC), monthly sunspot number (SILSO), daily euro exchange rate (ECB), daily US 10-year Treasury yield (Federal Reserve); EDF Corsica on a regular UTC grid.
- Folds explained on the page and in the fold table; a reminder of the data rules before each run.

## FrugalCast Local (in preparation, not available yet)

FrugalCast Local is an offline Windows kit for data sovereignty and edge computing:
- several supported models and horizons in one run,
- saved models that can be reloaded for prediction,
- scheduled forecasting from your latest data.

The kit and programmatic access (API) are not available for now. To be told when they are, use the [Collaborate](https://www.cyrilvoyant.com/collaborate/) page.

## Licence and citation

Free for research, teaching and any other non-commercial use: code under [PolyForm Noncommercial 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0), texts under CC BY-NC 4.0 (see `LICENSE.md`). Please cite:

> Voyant, C. (2026). FrugalCast: a browser benchmark of frugal forecasting models with prediction intervals (Version 2.0.1) [Software]. Mines Paris – PSL. https://doi.org/10.5281/zenodo.24197717

Example data: hourly GHI in Kragujevac (Serbia), which contains modified Copernicus Atmosphere Monitoring Service information, 2026; EDF SEI open data, Corsica; GTI, Ajaccio; PV production, Alice Springs, from the [DimRed data set](https://stac.webservice-energy.org/collections/dimred) (Webservice-Energy STAC catalog, MINES Paris PSL), quality-checked data from the Desert Knowledge Australia Solar Centre; monthly sunspot number, WDC-SILSO, Royal Observatory of Belgium, Brussels (CC BY-NC 4.0); daily euro exchange rate, source: ECB statistics; daily US 10-year Treasury yield, source: Board of Governors of the Federal Reserve System (H.15) and U.S. Treasury.
