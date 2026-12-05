/* FrugalCast — page logic. The computation is in engine.js, run in worker.js. */
(() => {
  'use strict';
  const E = window.PredEngine, $ = id => document.getElementById(id);
  const num = x => { const t = String(x ?? '').trim().replace(',', '.'); return /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(t) ? +t : NaN; }; // one value as written (decimal comma accepted); NaN when not a number
  const COLORS = ['#07569a', '#b8306b', '#0f8a7e', '#b07d12'];
  const INK = '#172536', MUTED = '#46586a', GRID = '#e3e9ef';
  const VF = window.FrugalCastVariables;
  let shownVariable = null;
  function showVariableInfo(info) {
    shownVariable = VF.sourceInfo(info);
    const line = $('seriesInfo'); if (!line) return;
    line.hidden = !shownVariable; line.replaceChildren();
    if (!shownVariable) return;
    const label = document.createElement('strong'); label.textContent = shownVariable.label;
    line.append(label, document.createTextNode(' · Unit: ' + shownVariable.unitLabel + '. ' + shownVariable.description));
  }
  const DEFAULT = ['blendls', 'artu', 'arma', 'elm'];
  const selectionEligible = (id, method) => id === 'knn' || id === 'ar' || id === 'complexar' || id==='arma' || (id === 'par' && method === 'attention') || !!(E.MODELS[id]?.isELM || E.MODELS[id]?.isELMv);
  const FAMILIES = ['Persistence', 'Classical', 'ELM'];
  const store = { get(k, d) { try { const v = localStorage.getItem('frugalcast.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem('frugalcast.' + k, JSON.stringify(v)); } catch { /* private mode */ } } };

  const ABOUT = {
    knn: 'The mean of the values observed h steps after the nearest learning windows. Neighbours = Size before reduction. Auto chooses Size on learning validation; distance uses the prepared inputs. Attention weights lags inside each window; kNN searches historical windows.',
    persistence: 'The next value equals the last one. The reference of every score.',
    cyclic: 'The value one period earlier, at the same phase.',
    climatology: 'The mean of the learning series, whatever the time (CLIM).',
    cycleclim: 'The mean profile over one period, phase by phase.',
    cliper: 'Blend of persistence and mean, weighted by the autocorrelation at the horizon.',
    blendcorr: 'Blend of persistence and cyclic persistence; weight from the correlation of each phase.',
    blendls: 'Blend of persistence and cyclic persistence; weight per phase by least squares.',
    gap: 'Last value plus the change of the mean profile: smart persistence without clear sky.',
    es: 'Exponentially weighted past values, pulled toward the mean by the autocorrelation.',
    artu: 'Second-order AR whose two coefficients come from tables of ρ(h) and ρ(2h).',
    ar: 'Linear in its inputs: the last values (and clock inputs), fitted by least squares. With attention the lags are weighted by their own values, so the forecast is no longer linear in the past values.',
    arma: 'Direct prediction at each horizon: long Yule–Walker AR residuals and observed lags feed one least-squares regression; this is a FrugalCast extension of Hannan–Rissanen, with no forecast reinjection.',
    par: 'One AR model per phase, fitted by least squares, direct strategy: one model per phase and horizon (FrugalCast choice; the paper forecasts recursively, Eq. 8). With "annual" ticked: on the gap to the average year (Eq. 6).',
    holtwinters: 'Level, trend and seasonal profile updated at each step.',
    theta: 'Theta line: the series pulled toward its trailing trend, plus the seasonal profile.',
    complexar: 'Level and volatility as one complex number; its interval opens when the series gets unstable. The complex AR works on the prepared series; removing the mean profile is the additive analogue of the clear-sky index used in the paper, so the volatility then reflects real variability rather than the daily cycle.',
    elm: 'Random frozen hidden layer; output weights by ridge regression, λ = 10⁻⁶ or chosen by generalised cross-validation (GCV) in each fit.',
    elmols: 'Random frozen hidden layer; output weights by least squares.',
    elmrr: 'Ridge with an uncertainty radius ε on the hidden outputs (robust risk).',
    elmtik: 'Ridge penalty scaled by the energy of each neuron (anisotropic Tikhonov).',
    elmen: 'Elastic net approximated in two passes: it favours small output weights.',
    elmmae: 'Absolute-error loss, in two passes: less sensitive to large errors.',
    elml3: 'Cubic loss, in two passes: insists on the large errors.',
    elmlp: 'Lp loss with 1 < p < 2, in two passes: between MAE and MSE.',
    elmhuber: 'Huber loss, in two passes: squared for small errors, absolute for large ones.',
    elmm: 'Welsch M-estimator, in two passes: large errors get almost no weight.',
    elmlogmse: 'Fits the logarithm of y + c: relative errors, positive forecasts.',
    elmboxcox: 'Fits a Box-Cox transform of y: the transform is chosen by cross-validation.',
    elmglm: 'Gamma GLM with log link, in two passes: errors proportional to the level.',
    elmcorr: 'Least squares that know successive errors are correlated (Corr-ELM).',
  };

  /* metrics: id, label, sub-label, kind, rule for "best", definition */
  const MET = [
    ['rmse', 'RMSE', 'units', 'det', 'min', 'Root mean square error.'],
    ['nrmse', 'nRMSE', 'fraction', 'det', 'min', 'RMSE divided by the mean (or the standard deviation) of the observations, as a fraction: 0.22 is about a fifth of the mean.'],
    ['mae', 'MAE', 'units', 'det', 'min', 'Mean absolute error.'],
    ['nmae', 'nMAE', 'fraction', 'det', 'min', 'MAE divided by the mean (or the standard deviation) of the observations.'],
    ['mbe', 'MBE', 'units', 'det', 'zero', 'Mean bias error: mean of forecast minus observation. Best close to 0.'],
    ['nmbe', 'nMBE', 'fraction', 'det', 'zero', 'MBE divided by the mean (or the standard deviation) of the observations.'],
    ['maxae', 'MaxAE', 'units', 'det', 'min', 'Largest absolute error.'],
    ['r2', 'R²', '', 'det', 'max', 'Coefficient of determination, 1 − SSE/SST, with SSE the sum of squared errors and SST the sum of squares around the mean: share of the variance of the observations explained. 1 is perfect; below 0, worse than the mean.'],
    ['r', 'r', 'Pearson', 'det', 'max', 'Correlation between forecasts and observations; not defined (shown as –) when the forecasts or the observations are constant.'],
    ['nice1', 'NICE¹', '', 'det', 'min', 'Mean absolute error divided by that of persistence. Below 1: better than persistence.'],
    ['nice2', 'NICE²', '', 'det', 'min', 'RMSE divided by that of persistence. Below 1: better than persistence.'],
    ['nice3', 'NICE³', '', 'det', 'min', 'Cubic-mean error divided by that of persistence: weighs the large errors.'],
    ['niceS', 'NICE<sup>Σ</sup>', '', 'det', 'min', 'Mean of NICE¹, NICE² and NICE³.'],
    ['picp', 'PICP', 'target', 'prob', 'target', 'Prediction interval coverage probability: share of observations with lower ≤ observation ≤ upper (limits included). Best close to the nominal coverage.'],
    ['ace', 'ACE', 'PICP − target', 'prob', 'zero', 'Average coverage error: PICP minus the nominal coverage. Best close to 0; negative = intervals too narrow.'],
    ['mil', 'MIL', 'units', 'prob', 'min', 'Mean interval length. At equal coverage, narrower is better.'],
    ['nmil', 'nMIL', 'fraction', 'prob', 'min', 'MIL divided by the mean (or the standard deviation) of the observations.'],
    ['wink', 'Interval score', 'Winkler', 'prob', 'min', 'Width plus a penalty for each observation outside, divided by the level left outside (Gneiting and Raftery, 2007). Rewards coverage and sharpness together.'],
    ['crps', 'CRPS', 'units', 'prob', 'min', 'Continuous ranked probability score, approximated from 99 centiles (twice the mean pinball loss); not the exact integral. Lower is better.'],
    ['ncrps', 'nCRPS', 'fraction', 'prob', 'min', 'CRPS divided by the mean (or the standard deviation) of the observations.'],
  ];
  const MDEF = Object.fromEntries(MET.map(m => [m[0], m]));
  const MEQ = {
    rmse: String.raw`\mathrm{RMSE}=\sqrt{\frac1n\sum_{i=1}^{n}(y_i-\hat y_i)^2}`,
    nrmse: String.raw`\mathrm{nRMSE}=\frac{\mathrm{RMSE}}{D}`,
    mae: String.raw`\mathrm{MAE}=\frac1n\sum_{i=1}^{n}\lvert y_i-\hat y_i\rvert`,
    nmae: String.raw`\mathrm{nMAE}=\frac{\mathrm{MAE}}{D}`,
    mbe: String.raw`\mathrm{MBE}=\frac1n\sum_{i=1}^{n}(\hat y_i-y_i)`,
    nmbe: String.raw`\mathrm{nMBE}=\frac{\mathrm{MBE}}{D}`,
    maxae: String.raw`\mathrm{MaxAE}=\max_{i}\lvert y_i-\hat y_i\rvert`,
    r2: String.raw`R^2=1-\frac{\mathrm{SSE}}{\mathrm{SST}}=1-\frac{\sum_{i=1}^{n}(y_i-\hat y_i)^2}{\sum_{i=1}^{n}(y_i-\bar y)^2}`,
    r: String.raw`r=\frac{\sum_{i=1}^{n}(y_i-\bar y)(\hat y_i-\bar{\hat y})}{\sqrt{\sum_{i=1}^{n}(y_i-\bar y)^2\,\sum_{i=1}^{n}(\hat y_i-\bar{\hat y})^2}}`,
    nice1: String.raw`\mathrm{NICE}^{1}=\frac{\sum_{i=1}^{n}\lvert y_i-\hat y_i\rvert}{\sum_{i=1}^{n}\lvert y_i-p_i\rvert}`,
    nice2: String.raw`\mathrm{NICE}^{2}=\frac{\big(\frac1n\sum_{i=1}^{n}(y_i-\hat y_i)^2\big)^{1/2}}{\big(\frac1n\sum_{i=1}^{n}(y_i-p_i)^2\big)^{1/2}}`,
    nice3: String.raw`\mathrm{NICE}^{3}=\frac{\big(\frac1n\sum_{i=1}^{n}\lvert y_i-\hat y_i\rvert^3\big)^{1/3}}{\big(\frac1n\sum_{i=1}^{n}\lvert y_i-p_i\rvert^3\big)^{1/3}}`,
    niceS: String.raw`\mathrm{NICE}^{\Sigma}=\frac{\mathrm{NICE}^1+\mathrm{NICE}^2+\mathrm{NICE}^3}{3}`,
    picp: String.raw`\mathrm{PICP}=\frac1n\sum_{i=1}^{n}\mathbf 1\{l_i\le y_i\le u_i\}`,
    ace: String.raw`\mathrm{ACE}=\mathrm{PICP}-(q_{\mathrm{hi}}-q_{\mathrm{lo}})`,
    mil: String.raw`\mathrm{MIL}=\frac1n\sum_{i=1}^{n}(u_i-l_i)`,
    nmil: String.raw`\mathrm{nMIL}=\frac{\mathrm{MIL}}{D}`,
    wink: String.raw`\mathrm{Winkler}=\frac1n\sum_{i=1}^{n}\Big[(u_i-l_i)+\frac{l_i-y_i}{q_{\mathrm{lo}}}\,\mathbf 1\{y_i\lt l_i\}+\frac{y_i-u_i}{1-q_{\mathrm{hi}}}\,\mathbf 1\{y_i\gt u_i\}\Big]`,
    crps: String.raw`\mathrm{CRPS}\approx\frac1n\sum_{i=1}^{n}\frac{2}{99}\sum_{k=1}^{99}\rho_{k/100}\big(y_i-c_{i,k}\big),\quad \rho_\tau(u)=u\,\big(\tau-\mathbf 1\{u\lt 0\}\big)`,
    ncrps: String.raw`\mathrm{nCRPS}=\frac{\mathrm{CRPS}}{D}`,
  };
  let picked = store.get('metrics', ['nrmse', 'nmae', 'r2', 'niceS', 'picp', 'ncrps']).filter(k => MDEF[k]);
  let worker = null, result = null, job = null, ran = null, t0 = 0; // ran: the settings actually run, frozen at the click
  let savedBoxcoxLambda=null;
  let filledNote = ''; // note left in the learning check by the last gap filling
  let maxLearn = 10000;   // pasted by hand; a job sent through the API may hold up to 50,000 values (API.md)

  // ---------- model pickers, references, metric list ----------
  const ids = Object.keys(E.MODELS);
  const opts = d => FAMILIES.map(f => `<optgroup label="${f}">` + ids.filter(i => E.MODELS[i].family === f)
    .map(i => `<option value="${i}"${i === d ? ' selected' : ''}>${E.MODELS[i].name}</option>`).join('') + '</optgroup>').join('');
  const saved = store.get('models', DEFAULT).filter(i => E.MODELS[i]);
  const start = saved.length === 4 && new Set(saved).size === 4 ? saved : DEFAULT;
  $('models').innerHTML = start.map((d, k) => `<div class="card top mcard" style="--c:${COLORS[k]}">
    <h3><span class="sw"></span>Model ${k + 1}<span class="fam" style="margin-left:auto"></span></h3>
    <select data-k="${k}" aria-label="Model ${k + 1}">${opts(d)}</select><p class="about"></p></div>`).join('');
  const sels = [...document.querySelectorAll('#models select')];
  function about(s) {
    const m = E.MODELS[s.value], c = s.closest('.mcard'), need = [m.needsCycle && 'needs a period', m.needsNonneg && 'needs values ≥ 0'].filter(Boolean);
    c.querySelector('.fam').textContent = m.family;
    c.querySelector('.about').innerHTML = `${ABOUT[s.value] || ''} ${modelInputs(s.value)} <a href="/protocol#model-${s.value}">equations</a>${need.length ? ` <i>(${need.join(', ')})</i>` : ''} <a href="${m.ref[0]}" target="_blank" rel="noopener">${m.ref[1]} →</a>`;
  }
  sels.forEach(s => { about(s); s.addEventListener('change', () => { about(s); store.set('models', sels.map(x => x.value)); }); });
  function lockCycle(none) { // no period: the models that need one cannot be chosen; the previous choice comes back with the period
    sels.forEach(s => {
      [...s.options].forEach(o => { o.disabled = none && !!E.MODELS[o.value].needsCycle; });
      if (none && E.MODELS[s.value].needsCycle) {
        const used = new Set(sels.map(x => x.value)), alt = ids.find(i => !E.MODELS[i].needsCycle && !used.has(i));
        s.dataset.prev = s.value; s.value = alt; about(s);
      } else if (!none && s.dataset.prev) { if (!sels.some(x => x.value === s.dataset.prev)) { s.value = s.dataset.prev; about(s); } delete s.dataset.prev; }
    });
    store.set('models', sels.map(x => x.value));
  }
  function modelInputs(id){return id==='complexar'?'Inputs: six consecutive complex lags as in the paper; with MI/PACF/PCA, the reduced lags or components (FrugalCast extension).':id==='arma'?'Inputs: fixed Size or Auto by cross-validation, or MI/PACF lags; long AR of order q = max(20, largest lag + 1); direct regression includes its current residual z(t); PCA does not apply.':id==='par'?'Inputs: contiguous lags; one order p per phase h (each hour of the day for hourly data), the one that minimizes BIC(p) = ln σ²(p) + p ln(n) / n (Eq. 11 of the paper), where σ²(p) is the variance of the least-squares errors with p lags and n the number of learning values of that phase. Orders tried: 1 up to the smallest of 2T, 48 and n/4 (at least 1), so that every coefficient rests on at least four values when the phase has four or more (tool bound, not in the paper).':selectionEligible(id)?'Inputs: Size (fixed or Auto by cross-validation), or lags kept by MI/PACF, or PCA components.':'';}
  $('refs').innerHTML = ids.map(i => `<li><b>${E.MODELS[i].name}</b> — ${ABOUT[i] || ''} ${modelInputs(i)} <a href="/protocol#model-${i}">equations</a> · <a href="${E.MODELS[i].ref[0]}">${E.MODELS[i].ref[1]}</a></li>`).join('') +
    '<li><b>Prediction intervals</b> — <a href="https://www.cyrilvoyant.com/tools/probabilistic-solar-forecasting/">Probabilistic forecasting</a></li>' +
    '<li><b>NICE<sup>k</sup> scores</b> — <a href="https://www.cyrilvoyant.com/latest-publications-and-news/nice-forecast-evaluation/">NICE: errors relative to persistence</a></li>' +
    '<li><b>PCA of the inputs</b> — <a href="https://www.cyrilvoyant.com/prevision-pv-reduction-dimension/">Reducing the dimension</a> (<a href="https://cyrilvoyant.github.io/methods/pv-dimensionality-reduction-en.html">English</a>)</li>' +
    '<li><b>Course</b> — <a href="https://www.cyrilvoyant.com/teaching/solar-forecasting-course/">Solar forecasting course</a></li>';
  $('metdefs').innerHTML = MET.map(m => `<dt>${m[1]}${m[2] && m[2] !== 'target' ? ` <small>(${m[2]})</small>` : ''}</dt><dd>${m[5]}${MEQ[m[0]] ? `<div class="meq">\\(\\displaystyle ${MEQ[m[0]]}\\)</div>` : ''}</dd>`).join('');
  if (window.renderMathInElement) renderMathInElement($('metdefs'), {delimiters: [{left: '\\(', right: '\\)', display: false}], throwOnError: false});
  function drawMetsel() {
    $('metsel').innerHTML = ['det', 'prob'].map(k => `<div><span class="mk">${k === 'det' ? 'Deterministic' : 'Probabilistic'}</span>` +
      MET.filter(m => m[3] === k).map(m => `<label title="${m[5].replace(/"/g, '&quot;')}"><input type="checkbox" value="${m[0]}"${picked.includes(m[0]) ? ' checked' : ''}> ${m[1]}</label>`).join('') + '</div>').join('');
  }
  drawMetsel();
  $('metsel').addEventListener('change', () => { picked = [...document.querySelectorAll('#metsel input:checked')].map(c => c.value); store.set('metrics', picked); if (result) table(); });

  // ---------- inputs ----------
  let learnN = 0;
  const count = (id, out) => { const r = E.parse(seriesText(id), 'x'); const n = r.values ? r.values.length : 0; $(out).textContent = n ? `${n.toLocaleString('en')} values` : ''; if (id === 'learn') { learnN = n; syncAnnual(); if ($('fore').value.trim()) qc('fore'); } qc(id); };
  // optional date column: "date;value" or "date<TAB>value" on every line (ISO 8601: 2026-06-01, 2026-06-01T10:00, 2026-06-01 10:00+02:00, or 2026-06 for months)
  const DATE = /^(\d{4})-(\d{2})(?:-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/;
  function splitDates(text) { // null when the lines are not dated; otherwise the values (same line numbers) and the dates
    const lines = text.replace(/\r\n?/g, '\n').split('\n'), dates = [], vals = [], multi = [], invalid = [], blank = [];
    for (let i = 0; i < lines.length; i++) {
      const s = lines[i].trim(); if (!s) { vals.push(''); continue; }
      const f = s.split(/[;\t]/).map(x => x.trim()), m = f.length > 1 ? DATE.exec(f[0]) : null;
      if (!m) { if (!dates.length && !vals.some(Boolean) && !/\d/.test(f[f.length - 1])) { vals.push(''); continue; } return null; } // a header line is skipped
      if (f.length > 2) multi.push(i + 1);
      if (!realDate(m)) invalid.push(i + 1);
      if (!f[1]) blank.push(i + 1); // a dated line without its value is a missing value, not a final line break
      dates.push({ m, s: f[0], line: i + 1 }); vals.push(f[1]);
    }
    return dates.length ? { dates, multi, invalid, blank, text: vals.join('\n') } : null;
  }
  function realDate(m) { // the calendar date and the time exist (no 30 February, no 24:00, no 10:75)
    const y = +m[1], mo = +m[2], d = m[3] ? +m[3] : 1, h = +(m[4] || 0), mi = +(m[5] || 0), s = +(m[6] || 0);
    if (mo < 1 || mo > 12 || d < 1 || h > 23 || mi > 59 || s > 59) return false;
    if (new Date(Date.UTC(y, mo - 1, d)).getUTCDate() !== d) return false;
    if (m[7] && m[7] !== 'Z') { const z = m[7].slice(1).replace(':', ''); if (+z.slice(0, 2) > 14 || +z.slice(2) > 59) return false; }
    return true;
  }
  const offMin = z => { if (!z || z === 'Z') return 0; const s = z[0] === '-' ? -1 : 1, d = z.slice(1).replace(':', ''); return s * (+d.slice(0, 2) * 60 + +d.slice(2)); };
  function stamps(dates) { // month index for monthly dates, else minutes (a written offset is applied; no offset: read as written)
    const monthly = dates.every(d => !d.m[4] && (!d.m[3] || d.m[3] === dates[0].m[3]));
    return { monthly, t: dates.map(({ m }) => monthly ? +m[1] * 12 + +m[2] - 1
      : Date.UTC(+m[1], +m[2] - 1, +(m[3] || 1), +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)) / 60000 - offMin(m[7])) };
  }
  const stepName = (s, monthly) => monthly ? (s === 1 ? 'month' : `${s} months`) : s % 1440 === 0 ? (s === 1440 ? 'day' : `${s / 1440} days`) : s % 60 === 0 ? (s === 60 ? 'hour' : `${s / 60} hours`) : `${s} min`;
  const seriesText = id => { const d = splitDates($(id).value); return d ? d.text : $(id).value; };
  // data check, shared by the box under each series and by the Run button: each check passed (✓) or what is wrong (✗)
  function analyse(id) {
    const raw = $(id).value;
    if (!raw.trim()) return null;
    const D = splitDates(raw), text = D ? D.text : raw;
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    let gapCount = 0;
    let last = lines.length - 1; while (last > 0 && !lines[last].trim()) last--;
    let first = 0; while (first < last && !lines[first].trim()) first++;
    const empty = []; for (let i = first; i <= last; i++) if (!lines[i].trim()) empty.push(i + 1);
    const r = E.parse(text, 'Line check'), v = r.values || [];
    const ln = a => (a.length > 3 ? a.slice(0, 3).join(', ') + ` and ${(a.length - 3).toLocaleString('en')} more` : a.join(', '));
    const checks = [
      [!r.error, 'Every value is a number (no NaN, no empty cell, no text)', r.error ? r.error.replace(/^Line check: line/, 'Line') : ''],
      [!empty.length, 'No empty line inside the series', empty.length ? `Empty line ${ln(empty)}: a missing value? Use the button below to fill it, or put a number so that the line still exists.` : ''],
      [v.length < 2 || Math.max(...v) > Math.min(...v), 'The series is not constant', 'All values are equal: nothing to forecast.'],
    ], notes = [];
    const per = readT(), T = per.error ? 0 : per.T;
    if (D) {
      checks.push([!D.multi.length, 'One value after each date', `Line ${ln(D.multi)}: several values after the date; keep only the date and one value.`]);
      checks.push([!D.blank.length, 'A value after each date', `Line ${ln(D.blank)}: a date without its value. Use the button below to fill it, or put a number.`]);
      checks.push([!D.invalid.length, 'Every date written is a real calendar date (no 30 February, no 24:00)', `Line ${ln(D.invalid)}: this date or time does not exist (30 February, 24:00, 10:75…).`]);
      if (!D.invalid.length) {
        const S = stamps(D.dates), t = S.t, cnt = new Map(), bad = [], gaps = [], odd = [];
        for (let i = 1; i < t.length; i++) { const x = t[i] - t[i - 1]; if (x > 0) cnt.set(x, (cnt.get(x) || 0) + 1); }
        const step = [...cnt].sort((a, b) => b[1] - a[1])[0]?.[0];
        for (let i = 1; i < t.length; i++) { const x = t[i] - t[i - 1]; if (x <= 0) bad.push(D.dates[i].line); else if (x % step) odd.push(D.dates[i].line); else if (x > step) gaps.push(i - 1); }
        if (step === 1440 && !S.monthly && gaps.length) { // trading days: weekends and holidays absent, one value per trading day (EUR/USD, rates)
          const weekend = gaps.filter(g => { for (let m = t[g] + 1440; m < t[g + 1]; m += 1440) { const wd = new Date(m * 60000).getUTCDay(); if (wd !== 0 && wd !== 6) return false; } return true; }).length;
          if (weekend >= gaps.length / 2 && gaps.every(g => t[g + 1] - t[g] <= 5 * 1440)) { notes.push(`ℹ Trading days: ${gaps.length.toLocaleString('en')} jumps of 2 to 5 days (weekends, holidays) are not gaps; one value per trading day.`); gaps.length = 0; }
        }
        notes.push(`ℹ Dates read: ${D.dates[0].s} to ${D.dates[D.dates.length - 1].s}${step ? `, one line per ${stepName(step, S.monthly)}` : ''}. Only the values are used by the models.`);
        checks.push([!bad.length, 'Dates in increasing order, no duplicate', `Line ${ln(bad)}: date not after the previous one (duplicate or out of order; a clock change in local time?).`]);
        if (step) checks.push([!odd.length, `Same time step everywhere (${stepName(step, S.monthly)})`, `Line ${ln(odd)}: the time since the previous line is not a whole number of steps (one step = one ${stepName(step, S.monthly)}). Use one time step for the whole series.`]);
        gapCount = !bad.length && !odd.length ? gaps.length : 0;
        const g0 = gaps[0], gtxt = gaps.length ? `${gaps.length.toLocaleString('en')} gap${gaps.length > 1 ? 's' : ''}, the first after line ${D.dates[g0].line} (${D.dates[g0].s} → ${D.dates[g0 + 1].s})` : '';
        checks.push([!gaps.length, 'No gap: one line for every time step', `${gtxt}: fill them with the button below, or add one line per missing step with a number, so that every step has its line.`]);
        if (id === 'fore' && step) {
          const L = splitDates($('learn').value);
          if (L && !L.invalid.length) {
            const SL = stamps(L.dates);
            if (SL.monthly === S.monthly) {
              const gap = t[0] - SL.t[SL.t.length - 1], gd = gapDates(), okc = gd && gd.follows !== undefined ? gd.follows : gap === step /* trading days: Friday → Monday follows */, msg = `The learning series ends at ${L.dates[L.dates.length - 1].s} and this one starts at ${D.dates[0].s}`;
              if (T && $('gap').checked) {
                checks.push([gap > 0, 'Taken after the learning series', `${msg}: it must start later.`]);
              }
              else if (T) checks.push([okc, 'Follows the learning series with no step missing', `${msg}: it should start one step later, or tick “Not right after the learning series” if it does not follow.`]);
              else if (!okc) notes.push(`ℹ ${msg}.`);
            }
          }
        }
      }
    }
    if (id === 'learn' && T >= 2 && v.length % T && $('gap').checked) notes.push(`ℹ Not right after: the last ${v.length % T} learning value${v.length % T > 1 ? 's are' : ' is'} not used, so that the test series starts at the hour of the first learning value.`);
    if (T >= 2 && !D && id === 'fore' && !$('gap').checked) notes.push('⚠ No dates: the page takes this series as following the learning series right after its last value, so the phase is known. If it does not (later, or another site), tick the box below.');
    else if (id === 'fore' && T >= 2 && !$('gap').checked) notes.push('ℹ Right after the learning series: the phase is known, all sine/cosine inputs are kept.');
    if (id === 'fore' && $('gap').checked) notes.unshift(gapNote());
    if (v.length && Math.min(...v) < 0) notes.push('ℹ Some values are negative: the three ELMs that take a logarithm will be set aside.');
    if (!D) notes.push('ℹ No date column: gaps and the start of the period cannot be checked here. Optional: put the date before each value (2026-06-01T10:00;412.5).');
    if (id === 'learn' && filledNote) notes.unshift(filledNote);
    const dl = D ? new Set(D.dates.map(d => d.line)) : null;
    const missing = (D ? D.text.split('\n').filter((x, k) => dl.has(k + 1)) : lines.slice(first, last + 1)).filter(x => !Number.isFinite(num(x))).length; // empty, NaN or text values
    return { checks, notes, v, ok: checks.every(c => c[0]), gaps: gapCount, missing };
  }
  // test series taken later (Cyril, 2026-11-25): the user confirms, or the dates show, whether both series start at the same hour
  // and on the same day of the year. Not the same hour: no period at all (steps per period = none). Not the same day: no day of the year.
  let gapT = null; // steps per period saved while "taken later" switches the period off
  let gapAuto = false; // the last state came from the dates
  const sunTimes = () => { // the two UTC times of the sun-position option, when the test series does not follow
    if (!$('solar').checked || $('solNight').value !== 'sun' || !$('gap').checked) return null;
    const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2})$/, a = $('solStart').value.trim(), b = $('solStartTest').value.trim();
    if (!iso.test(a) || !iso.test(b) || !isFinite(Date.parse(a)) || !isFinite(Date.parse(b))) return null;
    const x = new Date(Date.parse(a)), y = new Date(Date.parse(b)), md = d => d.toISOString().slice(5, 16);
    return { follows: undefined, hour: md(x).slice(5) === md(y).slice(5), day: md(x).slice(0, 5) === md(y).slice(0, 5), week: x.getUTCDay() === y.getUTCDay(), a: md(x).replace('T', ' '), b: md(y).replace('T', ' '), sun: true };
  };
  function gapDates() {
    const L = splitDates($('learn').value), F = splitDates($('fore').value);
    if (!L || !F || L.invalid.length || F.invalid.length || L.dates.length < 2 || !F.dates.length) return sunTimes();
    const a = stamps(L.dates), b = stamps(F.dates); if (a.monthly !== b.monthly) return null;
    if (a.monthly) { // month indices: follows when the first test month is the month after the last learning month
      const after = b.t[0] - a.t[a.t.length - 1], d = b.t[0] - a.t[0], mo = m => `${Math.floor(m / 12)}-${String(m % 12 + 1).padStart(2, '0')}`;
      return { follows: after === 1, hour: d % 12 === 0, day: false, kind: 'month', a: mo(a.t[0]), b: mo(b.t[0]), monthly: true }; // monthly: question 2 = same month of the year
    }
    const cnt = new Map(); for (let i = 1; i < a.t.length; i++) { const z = a.t[i] - a.t[i - 1]; if (z > 0) cnt.set(z, (cnt.get(z) || 0) + 1); }
    const step = [...cnt].sort((p, q) => q[1] - p[1])[0][0], md = m => new Date(m * 60000).toISOString().slice(5, 16), x = md(a.t[0]), y = md(b.t[0]);
    const daily = step >= 1440, wd = m => new Date(m * 60000).getUTCDay(), days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']; // daily data: question 2 = same day of the week (Cyril 2026-11-25)
    let maxGap = step; for (let i = 1; i < a.t.length; i++) maxGap = Math.max(maxGap, a.t[i] - a.t[i - 1]); // trading days: weekends already inside the learning series
    const after = b.t[0] - a.t[a.t.length - 1];
    return daily ? { follows: after > 0 && after <= maxGap, hour: wd(a.t[0]) === wd(b.t[0]), day: false, kind: 'day', a: `${x.slice(0, 5)} (${days[wd(a.t[0])]})`, b: `${y.slice(0, 5)} (${days[wd(b.t[0])]})` }
      : { follows: after > 0 && after <= maxGap, hour: x.slice(5) === y.slice(5), day: x.slice(0, 5) === y.slice(0, 5), kind: 'hour', a: x.replace('T', ' '), b: y.replace('T', ' ') };
  }
  function presetsFromDates() { // the presets that fit the step read from the learning dates; null without dates or with another step
    const L = splitDates($('learn').value); if (!L || L.invalid.length || L.dates.length < 2) return null;
    const S = stamps(L.dates); if (S.monthly) return ['12', '132'];
    const cnt = new Map(); for (let i = 1; i < S.t.length; i++) { const x = S.t[i] - S.t[i - 1]; if (x > 0) cnt.set(x, (cnt.get(x) || 0) + 1); }
    const step = [...cnt].sort((x, y) => y[1] - x[1])[0]?.[0];
    // Cyril, 2026-12-05: with dates, the right default period: the day for intraday steps, the year for daily (365, the week 7 still offered) and weekly (52) steps
    return ({ 60: ['24'], 30: ['48'], 15: ['96'], 10: ['144'], 5: ['288'], 1: ['1440'], 1440: ['365', '7', 'none'], 10080: ['52', 'none'] })[step] || null;
  }
  function gapKind(D) { // what question 2 means: from the dates; without dates from the period chosen; otherwise a general wording
    if (D && D.kind) return D.kind; const n = parseInt(gapT !== null ? gapT : $('T').value, 10);
    return n === 7 ? 'day' : n === 12 ? 'month' : n >= 24 && 1440 % n === 0 ? 'hour' : 'nodates';
  }
  function syncGap() {
    const D = gapDates();
    const auto = D && D.follows !== undefined; // series dates: the page sees whether the test series follows
    if (auto) $('gap').checked = !D.follows;
    else if (gapAuto) { $('gap').checked = false; $('sameHour').checked = true; $('sameDay').checked = false; } // dates gone: back to the user's own answer
    gapAuto = !!auto;
    $('gap').disabled = !!auto; $('gap').parentElement.classList.toggle('gapoff', !!auto);
    $('gap').parentElement.classList.toggle('hidden', !!auto && D.follows); // the dates show that it follows: nothing to tick
    const g = $('gap').checked, kind = gapKind(D);
    $('sameHourTxt').textContent = { hour: 'Same hour of the day', day: 'Same day of the week', month: 'Same month of the year', nodates: 'Same hour (hourly data), same day of the week (daily), same month (monthly)' }[kind];
    $('sameDayTxt').textContent = kind === 'nodates' ? 'Same day of the year (hourly or finer data only)' : 'Same day of the year';
    $('sameDay').parentElement.classList.toggle('hidden', kind !== 'hour' && kind !== 'nodates'); if (kind !== 'hour' && kind !== 'nodates') $('sameDay').checked = false; // the day of the year only for hourly or finer data
    $('gapBox').classList.toggle('hidden', !g);
    if (D && g) { $('sameHour').checked = D.hour; $('sameDay').checked = D.day; }
    for (const id of ['sameHour', 'sameDay']) { $(id).disabled = !!D; $(id).parentElement.classList.toggle('gapoff', !!D); } // set from the dates: greyed, not editable
    $('gapHint').textContent = !g ? '' : D ? `From the ${D.sun ? 'two sun-position times' : 'dates'}: learning ${D.a}, test ${D.b} (UTC).` : 'No dates: tick what is true.';
    const st = Date.parse($('solStart').value.trim()); $('solStartTest').placeholder = isFinite(st) ? new Date(new Date(st).setUTCFullYear(new Date(st).getUTCFullYear() + 1)).toISOString().slice(0, 16) + 'Z (for instance)' : 'UTC, with Z or an offset';
    $('solStartTest').classList.toggle('need', g && $('solar').checked && $('solNight').value === 'sun' && !$('solStartTest').value.trim());
    const off = g && !$('sameHour').checked;
    if (off && gapT === null) { gapT = $('T').value; $('T').value = 'none'; } else if (!off && gapT !== null) { $('T').value = gapT; gapT = null; }
    $('T').disabled = off; $('T').title = off ? 'None: the test series does not start at the same hour.' : '';
    const fit = presetsFromDates(); // with dates, only the presets that match the time step (Cyril 2026-11-25)
    if (!off && fit && fit.length && !fit.includes($('T').value)) $('T').value = fit[0];
    $('Tquick').querySelectorAll('button').forEach(b => { b.disabled = off || !!(fit && b.dataset.v !== 'none' && !fit.includes(b.dataset.v)); }); $('Tquick').classList.toggle('gapoff', off); // no period at all: the presets are greyed too
    syncSolar(); syncPeriod();
  }
  function gapNote() { // short: which sine and cosine inputs are kept when the test series does not follow
    if ($('solar').checked && $('solNight').value === 'sun' && !$('solStartTest').value.trim()) return '⚠ Not right after, with the sun position: give the time of the first test value (Solar series, below), in UTC.';
    const kind = gapKind(gapDates()), what = { hour: 'hour', day: 'day of the week', month: 'month', nodates: 'hour, day or month' }[kind];
    if (!$('sameHour').checked) return `⚠ Not right after, not the same ${what}: no period, so no sine/cosine and no cyclic model (PAR, BLEND, Holt-Winters, Theta…).`;
    if (kind === 'nodates') return `${$('sameDay').checked ? 'ℹ' : '⚠'} Not right after, same ${what}: sine/cosine of the period kept${$('sameDay').checked ? ' with the day of the year' : '; day of the year not used'}.`;
    if (kind === 'day' || kind === 'month') return `ℹ Not right after, same ${what}: sine/cosine of the ${what} kept.`;
    return $('sameDay').checked ? 'ℹ Not right after, same day and hour: all sine/cosine inputs kept (hour, day of the week, day of the year).' : '⚠ Not right after, same hour: sine/cosine of the hour kept; day of the year not used.';
  }
  function boxcoxPreview(){
    const a=E.parse(seriesText('learn'),'Learning series'),b=E.parse(seriesText('fore'),'Test series'),p=readT();
    if(a.error||b.error||!a.values?.length||!b.values?.length||!a.values.concat(b.values).every(v=>Number.isFinite(v)&&v>0))throw new Error('Box-Cox needs every value > 0. No shift is added');
    if(p.error)throw new Error(p.error);
    return E.preparedView(a.values,b.values,{T:p.T,gap:$('gap').checked,prep:'none',boxcox:true}).boxcox;
  }
  const BOXCOX_METHOD='chosen by maximum likelihood (Box and Cox 1964) on the learning series only, grid −2 to 2 by 0.01';
  function boxcoxText(fit){return `Box-Cox λ (series) = ${fit.boxcoxLambda}, ${BOXCOX_METHOD}. λ = 1 would be a shift by −1 with no change of shape; λ = 0 is the logarithm.${fit.note?' '+fit.note:''}`;}
  function syncBoxcox(){
    if(!$('boxcox'))return false;
    const a=E.parse(seriesText('learn'),'x'),b=E.parse(seriesText('fore'),'x'),ok=!a.error&&!b.error&&a.values?.length&&b.values?.length&&a.values.concat(b.values).every(v=>Number.isFinite(v)&&v>0);
    $('boxcox').disabled=!ok;$('boxcoxLabel').title=ok?'Apply canonical Box-Cox to raw values before centring, scaling or profile removal. Its power λ is chosen by maximum likelihood (Box and Cox 1964) on the learning series only, grid −2 to 2 by 0.01.':'Box-Cox needs every value > 0';
    const wasOn=$('boxcox').checked;if(!ok)$('boxcox').checked=false;
    let text=!ok?(wasOn?'Box-Cox switched off. ':'')+'Box-Cox needs every value > 0. No shift is added.':'';
    if(ok&&$('boxcox').checked)try{const fit=boxcoxPreview();text=boxcoxText(fit);if(Number.isFinite(savedBoxcoxLambda)&&savedBoxcoxLambda!==fit.boxcoxLambda)text+=` Saved power ${savedBoxcoxLambda} was re-estimated; it is not imposed.`;}catch(e){text=e.message.replace(/\.?$/,".");}
    $('boxcoxInfo').textContent=text;return !!ok;
  }
  $('boxcox').addEventListener('change',()=>{savedBoxcoxLambda=null;syncBoxcox();drawDataViz();});
  for(const id of ['T','gap'])$(id).addEventListener('change',()=>{syncBoxcox();drawDataViz();});

  // Data distributions panel (collapsed by default): drawn from the pasted series, before any model is run
  let dvTimer = 0;
  function drawDataViz() {
    clearTimeout(dvTimer);
    dvTimer = setTimeout(() => {
      const box = $('dataViz'); if (!box || !box.open) return;
      $('dv-cap').textContent = CAP.data;
      const cv = $('dv-data');
      try {
        const L = analyse('learn'), F = analyse('fore');
        if (!L || !F || !L.v.length || !F.v.length) throw new Error('paste both series first');
        const P = readT(); if (P.error) throw new Error(P.error);
        const V = E.preparedView(Array.from(L.v), Array.from(F.v), { prep: radio('prep'), T: P.T, gap: $('gap').checked, boxcox: $('boxcox').checked });
        $('dv-boxcox').textContent=V.boxcox?boxcoxText(V.boxcox):'';
        // solar series: the night zeros of the RAW series are left out, also after centring or profile removal
        const solar = $('solar').checked, day = (p, r) => solar ? p.filter((_, j) => r[j] > 0) : p;
        PLOT.data(cv, day(V.train, V.rawTrain), day(V.test, V.rawTest), false, solar, radio('prep'));
      } catch (e) { const [g] = setup(cv, 60); g.fillStyle = MUTED; g.textAlign = 'left'; g.fillText(`Distribution not drawn: ${e && e.message ? e.message : 'unexpected values'}.`, 20, 30); }
    }, 250);
  }
  function qc(id) {
    syncBoxcox();
    drawDataViz();
    const box = $('qc-' + id), A = analyse(id);
    box.textContent = '';
    if (!A) { box.hidden = true; return; }
    const h = document.createElement('b'); h.textContent = A.ok ? `Data check: OK (${A.v.length.toLocaleString('en')} values)` : 'Data check: to fix'; box.append(h);
    for (const [pass, label, why] of A.checks) { const p = document.createElement('div'); p.className = pass ? 'ok' : 'ko'; p.textContent = (pass ? '✓ ' : '✗ ') + (pass ? label : why); box.append(p); }
    for (const n of A.notes) { const p = document.createElement('div'); p.className = n.startsWith('⚠') ? 'warn' : 'info'; p.textContent = n; box.append(p); }
    if (A.gaps || A.missing) {
      const row = document.createElement('div'); row.className = 'fill';
      const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Fill the gaps and missing values'; b.addEventListener('click', () => fillGaps()); row.append(b, ' ');
      const why = document.createElement('small'); why.textContent = ' Both series. Gap of 1 or 2 steps: last measured value; 3 or more: same time the day before (hourly or finer) or same date one year before (daily, weekly, monthly). Only measured values are copied; filled test values are not scored.'; row.append(why);
      box.append(row);
    }
    box.classList.toggle('bad', !A.ok); box.hidden = false;
  }
  // 1.8.0 (Cyril, 2026-12-04): one filling rule for the page and the import window (import/import-core.mjs through window.FCFill).
  // Missing = a date step with no line, an empty value or a value that is not a number. Gap of g steps (whole block):
  // g < 3 → last measured value; g ≥ 3 → intraday: same UTC time on the day before (then earlier days); daily, weekly, monthly:
  // same date, ISO week or month one year before (then earlier years; 29 February → 28 February). Only measured values are
  // copied. Initial missing values are cut. No date column (or trading days): last measured value only. No donor: the value
  // stays missing (NaN) and Run is blocked. Filled test values are left out of every score.
  function persistFill(y) { const v = y.slice(), f = v.map(() => false); let last = NaN; for (let i = 0; i < v.length; i++) { if (Number.isFinite(v[i])) last = v[i]; else if (Number.isFinite(last)) { v[i] = last; f[i] = true; } } return { values: v, filled: f }; }
  function fillGaps() {
    // A second click must not reclassify already filled values as measurements,
    // or split an original unresolved block into shorter gaps.
    const previous = window.FC_IMPORT;
    if (previous && typeof previous.isCurrent === 'function' && previous.isCurrent() && previous.counts?.unresolved > 0)
      return fail('Some values have no measured donor. Filling the same data again cannot supply a missing measurement. Choose another period or correct the source data.');
    const rawL = $('learn').value, rawF = $('fore').value, L = splitDates(rawL), F = rawF.trim() ? splitDates(rawF) : null;
    const lines = t => { const a = t.replace(/\r\n?/g, '\n').split('\n'); while (a.length && !a[a.length - 1].trim()) a.pop(); let k = 0; while (k < a.length && !a[k].trim()) k++; return a.slice(k); };
    let rowsL, rowsF, dated = !!L && (!rawF.trim() || !!F), trading = false, step = 0, S = null, fmt = null;
    if (dated) {
      if (L.invalid.length || L.multi.length || F && (F.invalid.length || F.multi.length)) return fail('Fill the gaps: first correct the dates marked ✗ in the data check.');
      const all = F ? [...L.dates, ...F.dates] : L.dates, valsL = L.text.split('\n'), valsF = F ? F.text.split('\n') : [];
      const yv = [...L.dates.map(d => num(valsL[d.line - 1])), ...(F ? F.dates.map(d => num(valsF[d.line - 1])) : [])];
      S = stamps(all); const t = S.t, cnt = new Map();
      for (let i = 1; i < t.length; i++) { const x = t[i] - t[i - 1]; if (x > 0) cnt.set(x, (cnt.get(x) || 0) + 1); }
      step = [...cnt].sort((a, b) => b[1] - a[1])[0]?.[0];
      if (!step) return fail('Fill the gaps: at least two dates are needed.');
      for (let i = 1; i < t.length; i++) if (t[i] <= t[i - 1] || (t[i] - t[i - 1]) % step) return fail(`Fill the gaps: at ${all[i].s} the dates are not in order or not on a ${stepName(step, S.monthly)} grid; correct this first.`);
      const jumps = []; for (let i = 1; i < t.length; i++) if (t[i] - t[i - 1] > step) jumps.push(i - 1);
      trading = step === 1440 && !S.monthly && jumps.length > 0 && jumps.every(g => t[g + 1] - t[g] <= 5 * 1440) && jumps.filter(g => { for (let m = t[g] + 1440; m < t[g + 1]; m += 1440) { const wd = new Date(m * 60000).getUTCDay(); if (wd !== 0 && wd !== 6) return false; } return true; }).length >= jumps.length / 2;
      const m0 = all[0].m, off = offMin(m0[7]), p2 = n => String(n).padStart(2, '0');
      fmt = x => {
        if (S.monthly) return `${Math.floor(x / 12)}-${p2(x % 12 + 1)}`;
        const d = new Date((x + off) * 60000), day = `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`;
        return m0[4] === undefined ? day : `${day}T${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}${m0[6] !== undefined ? ':' + p2(d.getUTCSeconds()) : ''}${m0[7] || ''}`;
      };
      const grid = [], lastLearn = t[L.dates.length - 1];
      for (let i = 0; i < t.length; i++) {
        if (i && !trading) for (let x = t[i - 1] + step; x < t[i]; x += step) grid.push({ x, s: fmt(x), y: NaN, learn: x < lastLearn });
        grid.push({ x: t[i], s: all[i].s, y: yv[i], learn: t[i] <= lastLearn });
      }
      rowsL = grid.filter(r => r.learn); rowsF = grid.filter(r => !r.learn);
    } else {
      if (L || F) return fail('Fill the gaps: either every line of both series starts with its date, or none does.');
      rowsL = lines(rawL).map(v => ({ y: num(v) })); rowsF = lines(rawF).map(v => ({ y: num(v) }));
    }
    const rows = [...rowsL, ...rowsF], nL0 = rowsL.length;
    let first = 0; while (first < rows.length && !Number.isFinite(rows[first].y)) first++;
    if (first === rows.length) return fail('Fill the gaps: no measured value.');
    if (first >= nL0) return fail('Fill the gaps: the learning series has no measured value.');
    const kept = rows.slice(first), y = kept.map(r => r.y);
    let res, how;
    if (dated && !trading) {
      if (!window.FCFill || !window.FCFill.fillDated) return fail('Fill the gaps: the filling module is still loading; try again in a second.');
      const iso = kept.map(r => S.monthly ? `${Math.floor(r.x / 12)}-${String(r.x % 12 + 1).padStart(2, '0')}` : step % 1440 === 0 ? new Date(r.x * 60000).toISOString().slice(0, 10) : new Date(r.x * 60000).toISOString().slice(0, 19) + 'Z'); // forms read by FCFill (UTC)
      try { res = window.FCFill.fillDated(iso, y); } catch (e) { return fail('Fill the gaps: ' + (e && e.message ? e.message : 'the filling module stopped') + ' Nothing was changed.'); }
      if (!res || !Array.isArray(res.values) || res.values.length !== y.length) return fail('Fill the gaps: the filling module returned an unexpected result; nothing was changed.');
      how = `gap of 1 or 2 steps: last measured value; 3 or more: ${S.monthly || step >= 1440 ? 'same date one year before (then earlier years)' : 'same time on the day before (then earlier days)'}`;
    } else { res = persistFill(y); how = trading ? 'trading days (no date grid): last measured value' : 'no date column: last measured value'; }
    const filled = res.filled.map(Boolean), vals = res.values, nL = nL0 - first;
    const out = kept.map((r, i) => (dated ? r.s + ';' : '') + (Number.isFinite(vals[i]) ? vals[i] : 'NaN'));
    const fL = [], fT = []; filled.forEach((f, i) => { if (f) (i < nL ? fL : fT).push(i < nL ? i : i - nL); });
    const unresolved = vals.filter(v => !Number.isFinite(v)).length;
    $('learn').value = out.slice(0, nL).join('\n'); $('fore').value = out.slice(nL).join('\n');
    window.FC_IMPORT = { rule: (res.rule || 'frugalcast-fill/persistence'), filledLearn: fL, filledTest: fT, source: { name: 'pasted data' },
      counts: { filledLearn: fL.length, filledTest: fT.length, unresolved, cutAtStart: first },
      provenance: filled.flatMap((f,i) => f ? [{index:i, donorIndex:res.donor?.[i] ?? null, method:res.method?.[i] || 'persistence',
        date:dated?kept[i].s:null, donorDate:dated && res.donor?.[i] != null?kept[res.donor[i]].s:null}] : []) };
    const originalFilledText = [$('learn').value, $('fore').value];
    Object.defineProperty(window.FC_IMPORT, 'isCurrent', {value: () => $('learn').value === originalFilledText[0] && $('fore').value === originalFilledText[1]});
    const pc = (a, n) => n ? (100 * a / n).toFixed(1) : '0.0';
    let note = `ℹ Filled (${how}): ${fL.length.toLocaleString('en')} learning value(s) (${pc(fL.length, nL)} %) and ${fT.length.toLocaleString('en')} test value(s) (${pc(fT.length, vals.length - nL)} %). They are not measurements: filled test values are left out of every score.`;
    if (first) note += ` ${first.toLocaleString('en')} missing value(s) at the start were cut.`;
    if (unresolved) note += ` ⚠ ${unresolved.toLocaleString('en')} value(s) have no measured value to copy and stay NaN: Run is blocked until you fix them.`;
    if (dated && !S.monthly && step === 1440 && !readT().error && readT().T === 0) { const yr = nL >= learnNeed(365); $('T').value = yr ? '365' : 'none'; note += yr ? ' One value per day: period set to 365 (the year).' : ` One value per day: too short for a yearly period (at least ${learnNeed(365).toLocaleString('en')} learning values), so no period.`; }
    filledNote = note;
    syncPeriod(); count('learn', 'nlearn'); count('fore', 'nfore');
  }
  // annual cycle: only when one period is one day and the learning series covers one year (Cyril, 2026-11-25; was two years)
  function annualNeed() { const r = readT(); return !r.error && r.T >= 24 && 1440 % r.T === 0 ? 365 * r.T : 0; } // the day of the year is j / T: only when one period is one day (24, 48, 96, 288… steps)
  function syncAnnual() {
    const need = annualNeed(), gap = $('gap').checked && !($('sameDay').checked && $('sameHour').checked), ok = need > 0 && learnN >= need && !gap;
    $('annualL').classList.toggle('off', !ok); if (!ok) $('annual').checked = false;
    const noWeek = $('gap').checked && !($('sameDay').checked && $('sameHour').checked); // not right after: the week only when both questions are ticked (Cyril 2026-11-25)
    $('weeklyL').classList.toggle('gapoff', noWeek); if (noWeek) $('weekly').checked = false; // taken later: no day of the week or of the year across the gap (Cyril, 2026-11-25)
    const active = ok && $('annual').checked;
    $('annualL').classList.toggle('annual-active', active);
    $('annualWhy').textContent = ok ? (active ? '(on: day-of-year sine and cosine)' : '') : gap ? '(not right after: needs the same day and the same hour)' : need ? `(needs one year of learning data: ${need.toLocaleString('en')} values)` : '(needs one period = one day: 24, 48 or 96 steps)';
  }
  // typed or pasted data are no longer the example: its description goes (Cyril, 2026-11-25)
  // 1.8.0: indices of filled test values (import window or Fill button); forgotten as soon as the user edits a box
  const filledTestNow = () => { const x = window.FC_IMPORT; if (!x || !Array.isArray(x.filledTest) || (typeof x.isCurrent === 'function' && !x.isCurrent())) return []; return x.filledTest.filter(Number.isInteger); }; // isCurrent: the boxes still hold what the import window wrote
  // The example list shows what the boxes hold: an imported file or pasted data is not the example still selected (Cyril, 2026-12-05)
  // smallest learning series the page accepts (same rule as the Run check); the import window uses it to warn (Codex review, 2026-12-05)
  // Cyril, 2026-12-05: at least 200 learning values (was 5 x (max(lags, 48) + h + T) + 100, which refused
  // short series the engine handles). The engine keeps its own check (50 fit samples once the input windows are set aside).
  // aligned with the engine's own check (3 x the longest input window + h + 50 samples), so the page never accepts a run the engine
  // refuses (Cyril, 2026-12-05: "sans période" when a yearly period is too long for the series)
  function learnNeed(T, h = 1) { return Math.max(200, 3 * Math.max(...E.inputOptions(T || 0)) + h + 50); }
  window.FC_learnNeed = T => learnNeed(T || 0, Math.max(1, Number($('horizon').value) || 1));
  function markSource(text, imported) {
    let o = $('exOwn');
    if (!text) { if (o) o.remove(); $('exlabel').classList.remove('imported'); return; }
    if (!o) { o = document.createElement('option'); o.id = 'exOwn'; o.value = '__own'; $('exsel').prepend(o); }
    o.textContent = text; $('exsel').value = '__own'; $('exlabel').classList.toggle('imported', !!imported);
  }
  window.addEventListener('fc-import-applied', e => { const d = (e.detail && e.detail.sourceDetails) || {}; markSource(`Imported file: ${d.fileName || 'file'} · ${d.variableLabel || String(d.variable || '').split('/').pop()}${d.unit ? ' (' + VF.unitText(d.unit) + ')' : ''}`, true); showVariableInfo(d); });
  $('learn').addEventListener('input', e => { if (e.isTrusted) { $('exlabel').textContent = ''; window.FC_IMPORT = null; markSource('Your own data (pasted)'); showVariableInfo(null); } maxLearn = 10000; filledNote = ''; count('learn', 'nlearn'); syncGap(); });
  $('fore').addEventListener('input', e => { if (e.isTrusted) { $('exlabel').textContent = ''; window.FC_IMPORT = null; markSource('Your own data (pasted)'); showVariableInfo(null); } count('fore', 'nfore'); syncGap(); });
  function syncSearch() {
    const size=$('inputSize').value;
    $('optIn').checked=size==='auto';
    if(size!=='auto')$('lbFix').value=size;
    $('pca').checked=$('inputSelection').value==='pca';
    const any=$('optIn').checked||$('optNh').checked||$('optLam').checked;
    $('slow').classList.toggle('hidden',!any);
    for(const [o,f] of [['optNh','nhFix'],['optLam','lamFix']])$(f).disabled=$(o).checked;
    syncSelectionControls();
  }
  ['optNh','optLam'].forEach(id=>$(id).addEventListener('change',syncSearch));
  $('inputSize').addEventListener('change',syncSearch);
  function selectionSettings(){return {method:$('inputSelection').value,keep:+$('inputKeep').value};}
  function syncSelectionControls(){
    const selection=selectionSettings(),attention=selection.method==='attention',active=selection.method!=='none'&&!attention,r=readT();
    const opts=r.error?null:E.inputOptions(r.T),M=opts?($('inputSize').value==='auto'?Math.max(...opts):opts[+$('inputSize').value]):null;
    $('inputKeepControl').classList.toggle('hidden',!active);
    $('attentionHelpLink').hidden=!attention;
    $('inputKeep').disabled=!active;
    $('inputKeepValue').value=selection.keep+' %';
    $('inputKeepGaugeText').textContent=selection.keep+' %';
    $('inputKeepArc').setAttribute('stroke-dasharray',selection.keep+' 100');
    $('inputGauge').setAttribute('aria-valuenow',String(selection.keep));
    $('inputGauge').setAttribute('aria-valuetext',selection.keep+' percent');
    $('inputGauge').setAttribute('aria-disabled',String(!active));
    $('inputKeepHelp').textContent=M?`${Math.max(1,Math.round(selection.keep*M/100))} of ${M} ${selection.method==='pca'?'components':'lags'}`:'';
    $('inputSelectionHelp').textContent=attention
      ? 'Weights each lag value according to its similarity to the latest observation. All lags are kept; no mean or extra input is added. Kernel width b = 1 is fixed; choose None to disable attention.'
      : active
      ? `${$('inputSize').value==='auto'?'With reduction, Auto uses the largest candidate window. ':''}${selection.method==='pca'?'PCA keeps a fixed number of components; explained variance is reported after fitting.':'Lags are ranked on learning data only, for this forecast horizon.'} Clock inputs are unchanged.`
      : 'No reduction. Auto compares the four input sizes by temporal validation.';
  }
  $('inputSelection').addEventListener('change',()=>{if($('inputSelection').value!=='none')$('inputKeep').value='50';syncSearch();});
  $('inputKeep').addEventListener('input',syncSelectionControls);
  $('horizon').addEventListener('change',syncSelectionControls);
  function setGauge(value){$('inputKeep').value=String(Math.max(1,Math.min(99,Math.round(value))));syncSelectionControls();}
  const gauge=$('inputGauge');
  function gaugePointer(e){
    if(!$('inputSelection').value||$('inputSelection').value==='none')return;
    const point=gauge.createSVGPoint();point.x=e.clientX;point.y=e.clientY;
    const p=point.matrixTransform(gauge.getScreenCTM().inverse());
    let angle=Math.atan2(p.y-48,p.x-48);if(angle>0)angle=p.x<48?-Math.PI:0;
    setGauge(100*(angle+Math.PI)/Math.PI);
  }
  gauge.addEventListener('pointerdown',e=>{if(e.button!==0)return;e.preventDefault();gauge.setPointerCapture(e.pointerId);gaugePointer(e);});
  gauge.addEventListener('pointermove',e=>{if(gauge.hasPointerCapture(e.pointerId))gaugePointer(e);});
  gauge.addEventListener('keydown',e=>{
    const v=+$('inputKeep').value,values={ArrowLeft:v-1,ArrowDown:v-1,ArrowRight:v+1,ArrowUp:v+1,PageDown:v-10,PageUp:v+10,Home:1,End:99};
    if(Object.hasOwn(values,e.key)){e.preventDefault();setGauge(values[e.key]);}
  });
  $('asym').addEventListener('change', () => { $('asymBox').classList.toggle('hidden', !$('asym').checked); syncLevels(); });
  $('cov').addEventListener('input', syncLevels);
  ['qlo', 'qhi'].forEach(id => $(id).addEventListener('input', syncLevels));
  function syncLevels() {
    const asymmetric = $('asym').checked;
    $('cov').readOnly = asymmetric;
    $('cov').title = asymmetric ? 'Calculated from Upper minus Lower; edit those two levels below.' : '';
    $('coverageHelp').classList.toggle('hidden', !asymmetric);
    if (asymmetric) {
      const lower = $('qlo').value, upper = $('qhi').value;
      $('cov').value = lower !== '' && upper !== '' && Number.isFinite(+lower) && Number.isFinite(+upper)
        ? Math.round((+upper - +lower) * 1e10) / 1e10 : '';
    } else {
      const c = +$('cov').value;
      $('qlo').value = (100 - c) / 2; $('qhi').value = 100 - (100 - c) / 2;
    }
  }

  // period: a whole number of steps, or "none"
  function readT() {
    const s = $('T').value.trim().toLowerCase();
    if (s === '' || s === 'none' || s === '0' || s === '-') return { T: 0 };
    const v = Number(s.replace(',', '.'));
    if (!Number.isInteger(v) || v < 1 || v > 10000) return { error: `Steps per period: "${$('T').value}" is not understood. Enter a whole number between 2 and 10,000, or "none".` };
    return { T: v < 2 ? 0 : v };
  }
  function syncPeriod() {
    const r = readT(), none = !r.error && r.T === 0;
    ['weeklyL', 'prepProfL'].forEach(id => $(id).classList.toggle('off', none || !!r.error));
    lockCycle(none); if ($('learn').value.trim()) qc('learn'); if ($('fore').value.trim()) qc('fore');
    if (none) { $('weekly').checked = false; $('annual').checked = false; const pp = document.querySelector('input[name="prep"][value="profile"]'); if (pp.checked) document.querySelector('input[name="prep"][value="none"]').checked = true; }
    const lb = r.error ? null : E.inputOptions(r.T), capped = !r.error && r.T > 500, short = !r.error && r.T > 0 && r.T < 8;
    $('Thint').textContent = r.error ? 'Enter a whole number of steps, or none.' : none
      ? 'Non-periodic: no clock inputs; cyclic models are set aside. Inputs: 3, 8, 16 or 32 lags (no period, so no natural scale: up to 32 past values).'
      : `Clock inputs (sine and cosine): ${r.T >= 24 && 1440 % r.T === 0 ? `hour of the day (${r.T} steps)` : `place in the period (${r.T} steps)`}CLOCKX. Inputs: ${lb.join(', ')} lags${capped ? ' (capped at 500 past values)' : short ? ' (period under 8 steps: up to 32 past values)' : ' (one tenth, a quarter, half or all of one period)'}.`;
    $('lbUnit').textContent = none || capped || short ? '(lags)' : '(periods)';
    if (lb) [...$('lbFix').options].forEach((o, i) => { o.textContent = none || capped || short ? `${lb[i]} lag${lb[i] > 1 ? 's' : ''}` : `${['1/10', '1/4', '1/2', '1'][i]} period = ${lb[i]} lag${lb[i] > 1 ? 's' : ''}`; });
    if (lb) [...$('inputSize').options].slice(0,4).forEach((o,i)=>{o.textContent=$('lbFix').options[i].textContent;});
    $('optInL').textContent = none || short ? `Inputs: ${lb.join(', ')} lags` : capped ? `Inputs: ${lb.join(', ')} lags` : 'Inputs: 1/10, 1/4, 1/2, 1 period';
    syncAnnual();
    // the clock inputs actually given to the AR and the ELMs: sin/cos of the hour, plus the week and the day in the year when ticked
    const extra = (!none && !r.error ? [$('weekly').checked ? ' + day of the week (1 to 7)' : '', $('annual').checked ? ' + day of the year (365.25 days)' : ''] : []).join('');
    $('Thint').textContent = $('Thint').textContent.replace('CLOCKX', extra);
    syncSelectionControls();
  }
  $('T').addEventListener('input', () => { syncPeriod(); syncGap(); }); // the questions follow the period when there are no dates
  $('weekly').addEventListener('change', syncPeriod); $('annual').addEventListener('change', syncPeriod);
  $('Tquick').addEventListener('click', e => { const b = e.target.closest('button'); if (!b || $('T').disabled) return; $('T').value = b.dataset.v; syncPeriod(); syncGap(); });

  const EXAMPLES = { 'quetta-ghi': ['example-quetta-ghi.js?v=1.8.0', () => (self.PRED_EXAMPLES || {})['quetta-ghi'], { scoreOn: 'day', night: 'sun', lat: 30.2708, lon: 66.9398, start: '2015-09-18T00:00Z', stamp: 'start' }], 'quetta-t2': ['example-quetta-t2.js?v=1.8.0', () => (self.PRED_EXAMPLES || {})['quetta-t2'], null], bike: ['example-bike.js?v=1.8.0', () => (self.PRED_EXAMPLES || {}).bike, null], bidmc: ['example-bidmc.js?v=1.8.0', () => (self.PRED_EXAMPLES || {}).bidmc, null], 'covid-idf': ['example-covid-idf.js?v=1.8.0', () => (self.PRED_EXAMPLES || {})['covid-idf'], null], 'deaths-ew': ['example-deaths-ew.js?v=1.8.0', () => (self.PRED_EXAMPLES || {})['deaths-ew'], null], 'retail-uk': ['example-retail-uk.js?v=1.8.0', () => (self.PRED_EXAMPLES || {})['retail-uk'], null], 'cpi-us': ['example-cpi-us.js?v=1.8.0', () => (self.PRED_EXAMPLES || {})['cpi-us'], null], 'ip-us': ['example-ip-us.js?v=1.8.0', () => (self.PRED_EXAMPLES || {})['ip-us'], null], 'online-retail': ['example-online-retail.js?v=1.8.0', () => (self.PRED_EXAMPLES || {})['online-retail'], null], ghi: ['example-ghi.js?v=1.7.1', () => (self.PRED_EXAMPLES || {}).ghi, { scoreOn: 'day', night: 'sun', lat: 44.0128, lon: 20.9114, start: '2023-09-01T00:00Z', stamp: 'start' }], edf: ['example.js?v=1.7.1', () => self.PRED_EXAMPLE, null], gti: ['example-gti.js?v=1.7.1', () => (self.PRED_EXAMPLES || {}).gti, { scoreOn: 'day', night: 'observed' }], sunspots: ['example-sunspots.js?v=1.7.1', () => (self.PRED_EXAMPLES || {}).sunspots, null], eurusd: ['example-eurusd.js?v=1.7.1', () => (self.PRED_EXAMPLES || {}).eurusd, null], us10y: ['example-us10y.js?v=1.7.1', () => (self.PRED_EXAMPLES || {}).us10y, null], dkasc: ['example-dkasc.js?v=1.7.1', () => (self.PRED_EXAMPLES || {}).dkasc, { scoreOn: 'day', night: 'sun', lat: -23.762, lon: 133.875, start: '2021-02-25T14:35Z', stamp: 'end' }] };
  const markSun = () => { const sun = $('solar').checked && $('solNight').value === 'sun'; for (const id of ['solLat', 'solLon', 'solStart']) $(id).classList.toggle('need', sun && !$(id).value.trim()); };
  const syncSolar = () => { markSun(); $('solarBox').classList.toggle('hidden', !$('solar').checked); $('sunBox').classList.toggle('hidden', $('solNight').value !== 'sun'); for (const id of ['solStartTest', 'solStartTestL']) $(id).classList.toggle('hidden', !$('gap').checked); };
  $('dataViz').addEventListener('toggle', drawDataViz); $('solar').addEventListener('change', drawDataViz); document.querySelectorAll('input[name=prep]').forEach(r => r.addEventListener('change', drawDataViz)); $('T').addEventListener('input', drawDataViz); $('T').addEventListener('change', drawDataViz); $('gap').addEventListener('change', drawDataViz);
  $('solar').addEventListener('change', syncGap); $('solNight').addEventListener('change', syncGap); ['solStart', 'solStartTest'].forEach(id => $(id).addEventListener('input', syncGap)); ['solLat', 'solLon', 'solStart'].forEach(id => $(id).addEventListener('input', markSun)); $('gap').addEventListener('change', syncGap);
  ['sameHour', 'sameDay'].forEach(id => $(id).addEventListener('change', syncGap));
  // Solar ticked: the clip box also covers the measurements (Cyril, 2026-12-05).
  function syncClipLabel() {
    const on = $('solar').checked;
    $('clipTxt').textContent = on ? 'Clip measurements and forecasts at 0' : 'Clip forecasts at 0';
    $('clip').parentElement.title = on ? 'Solar series: negative measured values (night offset of the sensor) are set to 0 before the run, and their number is shown with the results; forecasts and interval limits below 0 are set to 0.'
      : 'Off by default (ticked with Solar series). When ticked: forecasts and interval limits below 0 are set to 0 if the learning series has no negative value; measurements are not changed.';
  }
  // Cyril, 2026-12-05: not clipped by default; ticking Solar ticks the clip box (the user can untick it), unticking Solar unticks it.
  $('solar').addEventListener('change', () => { $('clip').checked = $('solar').checked; syncClipLabel(); });
  function setSolar(o) {
    $('solar').checked = !!o;
    if (o) {
      if (o.scoreOn) $('solScore').value = o.scoreOn; if (o.cvOn) $('solCv').value = o.cvOn;
      $('solNight').value = ['sun', 'none'].includes(o.night) ? o.night : 'observed';
      $('solLat').value = o.lat ?? ''; $('solLon').value = o.lon ?? ''; $('solStart').value = o.start || ''; $('solStartTest').value = o.startTest || ''; $('solStamp').value = o.stamp || 'start';
    }
    $('clip').checked = !!o; syncSolar(); syncClipLabel();
  }
  function annualExample(x, solar) {
    const T = +x.T, start = Date.parse(solar && solar.start), step = 86400000 / T;
    if (!(T >= 24 && 1440 % T === 0 && Number.isFinite(start))) throw new Error('The annual example needs a daily period and a valid UTC start time.');
    if (x.learn.length < 365 * T) throw new Error('The annual example needs at least one year of learning data.');
    const dates = (values, offset) => values.map((_, i) => new Date(start + (offset + i) * step).toISOString());
    return { ...x, annual: true, dates: { learn: dates(x.learn, 0), forecast: dates(x.forecast, x.learn.length) },
      label: x.label + ' Dates are UTC. Annual cycle is on for AR, kNN and ELM.' };
  }
  function loadExample(then, key) {
    const requested = key || $('exsel').value, annualPreset = requested === 'ghi-annual';
    if (requested === '__own') { $('exsel').focus(); return; } // the boxes already hold the user's data: choose an example first
    const [file, get, sol] = EXAMPLES[annualPreset ? 'ghi' : requested] || EXAMPLES.ghi;
    const load = () => {
      const x = annualPreset ? annualExample(get(), sol) : get();
      filledNote = ''; window.FC_IMPORT = null; $('gap').checked = false; if (gapT !== null) { $('T').disabled = false; gapT = null; } // an example follows its learning series: no leftover "not right after"
      const dl = (v, d) => d ? v.map((y, i) => d[i] + ';' + y) : v; $('learn').value = dl(x.learn, x.dates && x.dates.learn).join('\n'); $('fore').value = dl(x.forecast, x.dates && x.dates.forecast).join('\n'); $('T').value = x.T; $('weekly').checked = !!x.weekly; count('learn', 'nlearn'); count('fore', 'nfore'); $('annual').checked = !!x.annual; syncPeriod(); // the example's cycles before the hint is written
      setSolar(sol); markSource(null); showVariableInfo(VF.preset(requested)); if ([...$('exsel').options].some(o => o.value === requested)) $('exsel').value = requested; $('exlabel').textContent = x.label; count('learn', 'nlearn'); count('fore', 'nfore'); syncGap(); then && then();
    };
    if (get()) return load();
    const s = document.createElement('script'); s.src = file; s.onload = load; document.head.append(s);
  }
  $('example').addEventListener('click', () => loadExample());

  const radio = n => (document.querySelector(`input[name="${n}"]:checked`) || {}).value;
  function fail(msg, title) { const e = $('err'); e.innerHTML = `<b>${title || 'Something needs fixing'}</b>`; e.append(document.createTextNode(msg)); e.classList.add('on'); e.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  function solarSave() { const c = solarCfg(); if (!c || !c.error) return c; const o = { scoreOn: $('solScore').value, cvOn: $('solCv').value, night: $('solNight').value, lat: $('solLat').value.trim(), lon: $('solLon').value.trim(), start: $('solStart').value.trim(), stamp: $('solStamp').value }; if ($('gap').checked) o.startTest = $('solStartTest').value.trim(); return o; }
  function solarCfg() {
    if (!$('solar').checked) return null;
    const o = { scoreOn: $('solScore').value, cvOn: $('solCv').value, night: $('solNight').value };
    if (o.night !== 'sun') return o;
    const lat = $('solLat').value.trim(), lon = $('solLon').value.trim(), start = $('solStart').value.trim();
    if (lat === '' || !(Math.abs(+lat) <= 90)) return { error: 'Sun position: give the latitude of the site, in degrees between -90 and 90 (north positive), or choose "observed zeros".', field: 'solLat' };
    if (lon === '' || !(Math.abs(+lon) <= 180)) return { error: 'Sun position: give the longitude of the site, in degrees between -180 and 180 (east positive).', field: 'solLon' };
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2})$/.test(start) || !isFinite(Date.parse(start))) return { error: 'Sun position: give the time of the first learning value with its time zone, for instance 2021-02-25T14:35Z (UTC) or 2021-02-26T00:05+09:30.', field: 'solStart' };
    const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2})$/, startTest = $('solStartTest').value.trim();
    if ($('gap').checked && (!iso.test(startTest) || !isFinite(Date.parse(startTest)))) return { error: `Sun position: the test series does not follow the learning series, so give the time of its first value too, in UTC (for instance ${isFinite(Date.parse(start)) ? new Date(new Date(Date.parse(start)).setUTCFullYear(new Date(Date.parse(start)).getUTCFullYear() + 1)).toISOString().slice(0, 16) + 'Z' : '2024-09-01T00:00Z'}, one year after the first learning value).`, field: 'solStartTest' };
    return Object.assign(o, { lat: +lat, lon: +lon, start, stamp: $('solStamp').value }, $('gap').checked ? { startTest } : {});
  }
  function readJob() {
    $('err').classList.remove('on');
    for (const [id, name] of [['learn', 'Learning series'], ['fore', 'Test series']]) { const A = analyse(id), k = A && A.checks.find(c => !c[0]); if (k) { qc(id); return fail(`${name}: ${k[2]} (see the data check under the box).`); } }
    const L = E.parse(seriesText('learn'), 'Learning series', maxLearn); if (L.error) return fail(L.error);
    if (L.values.length > 10000) $('status').textContent = `Long learning series (${L.values.length.toLocaleString('en')} values): the search can take several minutes.`;
    const F = E.parse(seriesText('fore'), 'Test series', maxLearn); if (F.error) return fail(F.error);
    const P = readT(); if (P.error) return fail(P.error);
    const T = P.T, h = Number($('horizon').value);
    if (!Number.isInteger(h) || h < 1 || h > 100) return fail(`Horizon: "${$('horizon').value}" is not a whole number of lags between 1 and 100.`);
    const lbOpts = E.inputOptions(T), lbMax = Math.max(...lbOpts);
    const need = learnNeed(T, h);
    if (L.values.length < need) return fail(`Learning series: ${L.values.length.toLocaleString('en')} values; at least ${need.toLocaleString('en')} are needed (200, and 3 times the longest input window of ${lbMax} values${T ? ` for period ${T}` : ''} + horizon + 50)${T >= 100 ? '. Or choose a shorter period, or none' : ''}. Use a longer learning series${window.FC_IMPORT ? ' (a larger learning share in Import a file)' : ''}${h > 1 ? ', or lower the horizon' : ''}.`);
    if (F.values.length < h + 1) return fail(`Test series: ${F.values.length} values; at least ${h + 1} are needed to score horizon ${h}.`);
    if (L.values.every(v => v === L.values[0])) return fail('Learning series: all values are equal; there is nothing to forecast.');
    if (!$('asym').checked) { const c = +$('cov').value; if (!(c >= 10 && c <= 99)) return fail('Nominal coverage: enter a value between 10 and 99 %.'); }
    const qlo = +$('qlo').value / 100, qhi = +$('qhi').value / 100;
    if (!(qlo > 0 && qlo < 0.5 && qhi > 0.5 && qhi < 1)) return fail('Interval levels: the lower level must lie between 0 and 50 %, the upper level between 50 and 100 %.');
    const models = sels.map(s => s.value);
    if (new Set(models).size < 4) return fail('Models: choose four different models.');
    const selection = selectionSettings();
    if (!Number.isInteger(selection.keep) || selection.keep < 1 || selection.keep > 99) return fail('Percentage kept: enter a whole number from 1 to 99.');
    if (selection.method !== 'none' && !E.FEATURE_SELECTION_PREVIEW) return fail('This local preview has not loaded its input-selection engine. No filtered run was started.');
    const sol = solarCfg(); if (sol && sol.error) { fail(sol.error); if (sol.field) setTimeout(() => $(sol.field).focus(), 400); return; }
    if (sol && sol.night === 'sun' && 1440 % T) return fail('Sun position: the period T must divide one day (24 for hourly steps, 96 for 15 min, 288 for 5 min), so that the step is known.');
    // Negative measurements of a solar series with clip on: set to 0 by the engine (E.clipMeasurements), one rule for page and API.
    return {
      train: L.values, test: F.values, models,
      cfg: { T, gap: $('gap').checked, gapSameDay: $('gap').checked && $('sameDay').checked && $('sameHour').checked, weekly: $('weekly').checked, annual: $('annual').checked, horizons: [h], lbOpts, pca: selection.method === 'pca', pcaVar: selection.keep / 100, inputSelection: selection,
        opt: { inputs: $('optIn').checked, neurons: $('optNh').checked, ridge: $('optLam').checked, smooth: $('optSm').checked },
        nhOpts: [10, 50, 100, 500], ncand: 5, ncandFixed: 5, // every ELM keeps the best of 5 random hidden layers, for each input size tried when searched (Cyril, 2026-11-26: 30 made runs 6 to 30 times longer)
        lbFixed: lbOpts[+$('lbFix').value], nhFixed: +$('nhFix').value, lamFixed: +$('lamFix').value,
        act: $('act').value, qlo, qhi, bandKind: $('bandKind').value, bandAsym: $('asym').checked, bandPhase: $('bandPhase').checked, norm: radio('norm'), prep: radio('prep'), boxcox: $('boxcox').checked, clip: $('clip').checked, solar: sol, seed: 42, folds: 5, ...(filledTestNow().length ? { filledTest: filledTestNow() } : {}) },
    };
  }

  // ---------- run ----------
  // the three data rules, recalled once per visit before the first run (the tool cannot see time stamps)
  let rulesOk = false; try { rulesOk = sessionStorage.getItem('frugalcast.rulesOk') === '1'; } catch (e) { /* storage blocked */ }
  $('go').addEventListener('click', () => {
    if (rulesOk) return runNow();
    try { $('rulesDlg').showModal(); } catch (e) { runNow(); }
  });
  $('rulesBack').addEventListener('click', () => $('rulesDlg').close());
  $('rulesOk').addEventListener('click', () => {
    if ($('rulesSkip').checked) { rulesOk = true; try { sessionStorage.setItem('frugalcast.rulesOk', '1'); } catch (e) { /* storage blocked */ } }
    $('rulesDlg').close(); runNow();
  });
  function runNow() {
    const nj = readJob(); if (!nj) { API.error($('err').textContent); return; }
    job = nj; result = null; ran = API.snapshot(); $('results').classList.add('hidden'); $('kpis').innerHTML = ''; $('err').classList.remove('on'); // nothing from the previous run stays on screen
    $('go').disabled = true; $('stop').disabled = false; $('barfill').style.width = '0';
    $('status').textContent = 'Starting…'; t0 = performance.now();
    try { worker = new Worker('worker.js?v=1.8.0'); } catch (e) { reset(); return fail('Open this page through a web server (not as a local file) so that the computation can run in the background.'); }
    worker.onmessage = e => {
      const m = e.data;
      if (m.type === 'progress') { $('barfill').style.width = (100 * m.f).toFixed(1) + '%'; $('status').textContent = `${Math.round(100 * m.f)} % · ${m.text}`; }
      else if (m.type === 'done') { reset(); $('barfill').style.width = '100%'; $('status').textContent = `Done in ${((performance.now() - t0) / 1000).toFixed(1)} s.`; result = m.out; show(); API.done(); }
      else if (m.type === 'error') { reset(); $('status').textContent = 'Stopped on an error.'; fail(m.message); API.error(m.message); }
    };
    worker.onerror = e => { reset(); fail((e.message || 'unknown error') + '. Please report it with the settings used.', 'Computation error'); API.error(e.message || 'unknown error'); };
    worker.postMessage(job);
  }
  $('stop').addEventListener('click', () => { if (worker) worker.terminate(); reset(); $('status').textContent = 'Stopped.'; });
  function reset() { $('go').disabled = false; $('stop').disabled = true; worker = null; }

  // ---------- results ----------
  const fmt = (v, k) => v === Infinity ? '∞' : v === -Infinity ? '−∞' : !Number.isFinite(v) ? '–' : (k === 'picp' || k === 'ace') ? v.toFixed(3) : Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en') : Math.abs(v) >= 100 ? v.toFixed(1) : Math.abs(v) >= 1 ? v.toFixed(2) : v.toFixed(3);
  const H = () => result.horizons[0];
  const col = id => COLORS[job.models.indexOf(id)];
  const live = h => job.models.filter(id => h.models[id]);
  const shown = h => live(h).filter(id => { const c = document.querySelector(`#pmsel input[value="${id}"]`); return !c || c.checked; });
  function show() {
    $('results').classList.remove('hidden');
    if (result.skipped.length) fail(result.skipped.map(s => `• ${s.name || s.id}: ${s.why}`).join('\n'), 'Set aside on this series');
    const h = H();
    $('pmsel').innerHTML = live(h).map(id => `<label style="--c:${col(id)}"><input type="checkbox" value="${id}" checked><span class="sw"></span>${E.MODELS[id].name}</label>`).join('');
    $('win').max = Math.max(0, h.y.length - winLen()); $('win').value = $('win').max;
    draw();
    $('results').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  const winLen = () => { const T = job.cfg.T || 24; return Math.min(3 * T, Math.max(T, 150)); }; // 3 periods, at most 150 steps (one period if longer), so that the plot stays readable and scrolls
  $('pmsel').addEventListener('change', () => { drawSeries(); drawDx(); });
  $('win').addEventListener('input', () => { drawSeries(); if (on('fan')) PLOT.fan($('dx-fan'), H(), shown(H())); });
  document.querySelectorAll('.dx').forEach(c => c.addEventListener('change', drawDx));
  const on = k => document.querySelector(`.dx[value="${k}"]`).checked;
  function draw() { kpis(); table(); drawSeries(); drawDx(); }

  function best(k, vals, target) {
    const ok = vals.filter(Number.isFinite); if (!ok.length) return NaN;
    const rule = MDEF[k][4];
    if (rule === 'max') return Math.max(...ok);
    if (rule === 'zero') return ok.reduce((b, v) => Math.abs(v) < Math.abs(b) ? v : b);
    if (rule === 'target') return ok.reduce((b, v) => Math.abs(v - target) < Math.abs(b - target) ? v : b);
    return Math.min(...ok);
  }
  // result of the optimisation: what cross-validation kept (searched) and what was fixed, with the validation RMSE
  const SEARCHED = { inputs: 'inputs', neurons: 'neurons', ridge: 'ridge', 'ridge λ (GCV)': 'none' }; // GCV is not a CV search: no CV badge, the label says GCV
  // Keep the 1.7.0 JSON/CSV diagnostic fields for compatibility.
  const diagnosticCache=new WeakMap();
  function plotTests(h){if(!diagnosticCache.has(h))diagnosticCache.set(h,FrugalCastDiagnostics.diagnostics(h,Object.keys(h.models)));return diagnosticCache.get(h);}
  function inputDetails(id, m) {
    const c=m.chosen||{},info=m.finalInputs||null,cfg=job.cfg,requested=cfg.inputSelection?.method||'none';
    const lags=Array.isArray(c.lags)?c.lags:info?.lags||null;
    const pcaComponents=c.pcaComponents??c['PCA components']??info?.pcaComponents;
    const applied=id==='arma'&&requested==='pca'?'none':selectionEligible(id,requested)?requested:'none';
    return {warnings:(result.modelWarnings||[]).filter(w=>w.model===id),plotTests:plotTests(H()).byModel[id],parameters:FrugalCastSettings.describe(id,m,cfg,E.MODELS),applicable:selectionEligible(id,requested)&&!(id==='arma'&&requested==='pca'),finalInputs:info,method:applied,requestedReduction:requested,keep:applied==='none'?undefined:cfg.inputSelection?.keep,
      size:{mode:cfg.opt.inputs?'auto':'fixed',fraction:ran?.inputSize==='auto'?null:['1/10','1/4','1/2','1'][+(ran?.inputSize??1)],requested:cfg.lbFixed,retained:c.inputs??info?.order??lags?.length},
      pool:cfg.opt.inputs?Math.max(...cfg.lbOpts):cfg.lbFixed,lags,pcaComponents:Number.isInteger(pcaComponents)?pcaComponents:null,pcaVariance:c.pcaVariance??info?.explainedVariance,
      clock:{period:cfg.T>=2&&cfg.hourly!==false,weekly:!!cfg.weekly,annual:!!cfg.annual},preparation:cfg.prep||'none',rankedOn:['mi','pacf'].includes(applied)?'prepared learning series'+(cfg.prep==='profile'?' (mean profile removed)':''):null};
  }
  function attentionText(a) {
    if(a.bLabel==='off')return 'Attention is off.';
    return 'Attention weights the existing lag values. No extra input.';
  }
  function attentionWeightsDetails(a,id){
    if(!a||a.bLabel==='off')return '';
    if(id==='par')return '<p class="feature-detail">Attention weights the selected lags of each phase. Orders differ by phase; one combined weight table would mix different windows. Phase details are in the JSON.</p>';
    const weights=a.meanWeights||[],factors=a.meanFactors||[],num=v=>Number.isFinite(v)?'×'+(+v.toPrecision(4)):'–';
    const rows=weights.map((w,j)=>`<tr><th scope="row">Lag ${j+1}${j===0?' (latest)':''}</th><td>${(100*w).toFixed(1)} %</td><td>${num(factors[j])}</td></tr>`).join('');
    const common=id==='ar'||id==='knn'||E.MODELS[id]?.isELM||E.MODELS[id]?.isELMv,clocks=[];
    if(common&&job.cfg.T>=2){if(job.cfg.hourly!==false)clocks.push('Cycle sine','Cycle cosine');if(job.cfg.weekly)clocks.push('Weekly sine','Weekly cosine');if(job.cfg.annual)clocks.push('Annual sine','Annual cosine');}
    const clockRows=clocks.map(label=>`<tr><th scope="row">${label}</th><td title="Not included in the normalized lag weights">Not weighted</td><td>×1</td></tr>`).join('');
    const scale=id==='ar'||E.MODELS[id]?.isELM||E.MODELS[id]?.isELMv?' AR and ELM then standardize the weighted columns; the table shows the attention step before that scaling.':'';
    const complex=id==='complexar'?' The same multiplier is applied to the level and volatility of each complex lag.':'';
    return `<details class="tried attention-effect"><summary>Effect of attention on the inputs</summary><p>Learning-window averages. A multiplier of 1 leaves a value unchanged; above 1 increases its magnitude, below 1 reduces it. Weights change with each window; these are not regression coefficients or measures of predictive importance.${scale}${complex}</p><div class="attention-table-wrap${weights.length>16?' attention-long':''}"><table class="attention-effect-table"><colgroup><col style="width:42%"><col style="width:28%"><col style="width:30%"></colgroup><thead><tr><th>Input</th><th>Mean weight α</th><th>Mean multiplier</th></tr></thead><tbody>${rows}${clockRows}</tbody></table></div>${clockRows?'<p>Clock inputs are not part of the normalized lag weights. Their values stay unchanged.</p>':''}<p><a href="#attention-explanation" onclick="document.getElementById('inputSelectionInfo').open=true">Method and references</a></p></details>`;
  }
  function inputDescription(id, m) {
    const d = inputDetails(id, m), descriptions = [];
    if (d.finalInputs?.byPhase) descriptions.push(FrugalCastSettings.summarizePhases(d.finalInputs.byPhase));
    else if (d.lags) descriptions.push((d.method==='none'||d.method==='attention') ? `Lags used (${d.finalInputs?.criterion||'fixed'}): ${FrugalCastSettings.summarizeLags(d.lags)}${id==='arma'?' (p = '+d.lags.length+')':''}` : `${d.method==='pca'?'Input lags before PCA':'Lags kept'} (${d.method.toUpperCase()}, ${d.keep} %): ${FrugalCastSettings.summarizeLags(d.lags)}`);
    else if (job.cfg.inputSelection?.method !== 'none' && job.cfg.inputSelection?.method && d.applicable) descriptions.push('Selected lags were not reported by this preview engine.');
    else if (job.cfg.inputSelection?.method !== 'none' && job.cfg.inputSelection?.method && !d.applicable) descriptions.push('Input selection does not apply to this model.');
    const composition=FrugalCastSettings.inputComposition(id,m,job.cfg,E.MODELS);
    if(composition)descriptions.push(composition.text);
    if(id==='arma'&&d.lags)descriptions.push(`AR coefficients φ: one per retained lag (${d.lags.length} here). The coefficient θ multiplies the latest error estimate, not another lag value.`);
    if (d.finalInputs?.attention) descriptions.push(attentionText(d.finalInputs.attention));
    if(id==='knn'&&d.finalInputs?.attention?.bLabel!=='off'&&Number.isFinite(d.finalInputs?.attention?.b))descriptions.push('For kNN, the distance compares the weighted lag coordinates and unchanged clock inputs. Each window uses its own weights; the forecast averages the successors of the k nearest windows.');
    if (d.pcaComponents !== null) descriptions.push(`PCA: ${d.pcaComponents} components (${(100 * d.pcaVariance).toFixed(1)} % explained variance)`);
    return descriptions;
  }
  function settings(id, m) {
    const c = m.chosen || {}, o = job.cfg.opt || {}, keys = Object.keys(c);
    const params=FrugalCastSettings.describe(id,m,job.cfg,E.MODELS);
    const escapeAttr=t=>String(t).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
    const lab=k=>params[k]?.label||k;
    const title=k=>escapeAttr(params[k]?.title||'Fitted value; see model reference.');
    const featureKeys = [...(id==='par'?['orders p(h)']:[]), 'maxLag', 'candidatePool', 'extension', 'lags', 'inputSelection', 'inputKeep', 'pcaComponents', 'pcaVariance', 'pcaKeep', 'pcaDefinition', 'PCA components'];
    const shown = { metric: { 'squared-euclidean': 'squared Euclidean' }, weights: { uniform: 'equal (1/k)' } };
    const rows = keys.filter(k => !featureKeys.includes(k) && !['neighboursEqual', 'featureDimension'].includes(k) && !(k === 'retainedLagCoordinates' && c[k] === c.inputs) && c[k] !== null && c[k] !== undefined).map(k => {
      const searched=params[k]?.searched===true;
      return `<div class="row set"><span title="${title(k)}">${lab(k)}${searched?' <i class="cvk" title="Chosen by temporal cross-validation">CV</i>':''}</span><b>${shown[k]?.[c[k]] ?? (typeof c[k]==='number'?+c[k].toPrecision(4):c[k])}</b></div>`;
    }).join('');
    const T = (m.tried || []).slice().sort((a, b) => a.cvRmse - b.cvRmse), keysT = T.length ? Object.keys(T[0]).filter(k => !['cv','cvRmse','cvFolds',...featureKeys].includes(k)) : [];
    const canNormalize = Number.isFinite(m.cvDen) && m.cvDen > 0;
    const tried = T.length ? `<details class="tried"><summary>${T.length} configurations tested</summary><table><thead><tr>${keysT.map(k => `<th title="${title(k)}">${lab(k)}</th>`).join('')}<th>RMSE</th>${canNormalize ? '<th>nRMSE</th>' : ''}</tr></thead><tbody>${T.map((o, i) => `<tr${i ? '' : ' class="kept"'}>${keysT.map(k => `<td>${typeof o[k] === 'number' ? +o[k].toPrecision(4) : o[k]}</td>`).join('')}<td>${fmt(o.cvRmse)}</td>${canNormalize ? `<td>${Number.isFinite(o.cvRmse) ? (o.cvRmse / m.cvDen).toFixed(4) : '–'}</td>` : ''}</tr>`).join('')}</tbody></table></details>` : '';
    const folds = m.cvFolds?.length ? `<details class="tried"><summary>Validation by fold (${H().cvValidation?.used ?? m.cvFolds.length} used)</summary><table><thead><tr><th scope="col">Fold</th><th scope="col">Points scored</th><th scope="col">RMSE</th>${canNormalize ? '<th scope="col">nRMSE</th>' : ''}<th scope="col">Bias</th></tr></thead><tbody>${m.cvFolds.map((f, i) => `<tr><th scope="row">${i + 1}</th><td>${fmt(f.n)}</td><td>${fmt(f.rmse)}</td>${canNormalize ? `<td>${Number.isFinite(f.rmse) ? (f.rmse / m.cvDen).toFixed(4) : '–'}</td>` : ''}<td>${fmt(f.bias)}</td></tr>`).join('')}</tbody></table><small>Fold k: fitted on blocks 1 to k of the learning series, scored on block k + 1. A fold with a larger error often covers a harder season. Bias = forecast − observation.${canNormalize ? ` Validation scale ${fmt(m.cvDen)}.` : ''}</small></details>` : '';
    const inputs = inputDescription(id, m).map(t => `<p class="feature-detail">${t.replace(/</g, '&lt;')}</p>`).join('');
    return `<div class="sets"><div class="row"><span>Selected settings</span><small>validation RMSE ${fmt(m.cvRmse)}</small></div>${rows || (id==='par'?'':'<div class="row set"><span>none (no setting)</span></div>')}${FrugalCastSettings.note(id)?'<p class="hint">'+FrugalCastSettings.note(id)+'</p>':''}${inputs}${attentionWeightsDetails(m.finalInputs?.attention,id)}${folds}${tried}</div>`;
  }
  // Short reading of the run under the score table (Cyril, 2026-12-02): preparation, inputs, reduction or attention, result.
  // The settings chosen for each model stay in its card, so they are not repeated here.
  function runSummary(h) {
    const c = job.cfg, ids = live(h), esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'), name = id => esc(E.MODELS[id].name), sel = c.inputSelection || { method: 'none' };
    const prep = { none: 'Series used as it is', center: 'Series centred before modelling', standard: 'Series centred and scaled before modelling', profile: 'Mean profile removed before modelling and added back to forecasts and intervals' }[c.prep || 'none'] || 'Series prepared';
    const clocks = [c.T >= 2 && c.hourly !== false ? 'phase' : null, c.weekly ? 'day of the week' : null, c.annual ? 'day of the year' : null].filter(Boolean);
    const size = c.opt.inputs ? 'window chosen by cross-validation' : `${c.lbFixed} lags`;
    const att = ids.filter(id => { const a = h.models[id].finalInputs?.attention; return a && a.bLabel !== 'off'; }).map(name);
    const red = sel.method === 'attention' ? `attention (lag weighting) ${!att.length ? 'used by none of these models' : att.length === ids.length ? 'for all ' + ids.length + ' models' : 'for ' + att.join(' · ')}` : sel.method && sel.method !== 'none' ? `${esc(sel.method.toUpperCase())} keeps ${sel.keep} % of the inputs` : 'no reduction or attention';
    const ns = ids.map(id => [id, h.models[id].score.niceS]).filter(([, v]) => Number.isFinite(v)).sort((x, y) => x[1] - y[1]), beat = ns.filter(([, v]) => v < 1).length;
    return `${result.prep?.boxcox?'Box-Cox λ (series) = '+result.prep.boxcox.boxcoxLambda+' ('+BOXCOX_METHOD+'), applied before preparation. ':''}${prep}. Inputs: ${size}${clocks.length ? ' + sine/cosine of the ' + clocks.join(', ') : ''}; ${red}. ` +
      (ns.length ? `${beat} of ${ns.length} models beat persistence (NICE<sup>Σ</sup> below 1); best: ${name(ns[0][0])} (${ns[0][1].toFixed(3)}). ` : '') +
      'The settings chosen for each model are in its card below.';
  }
  function kpis() {
    const h = H(), ms = live(h), bn = best('nrmse', ms.map(id => h.models[id].score.nrmse));
    const sc0 = h.persistence.n, positiveOnly = result.solar?.scoreOn === 'day';
    $('rsub').textContent = `Learning: ${job.train.length.toLocaleString('en')} values · Test: ${job.test.length.toLocaleString('en')} values · Horizon ${h.h} · ${sc0.toLocaleString('en')} of ${h.y.length.toLocaleString('en')} forecasts scored` + (positiveOnly ? (result.solar.night === 'sun' ? ` · daytime targets (sun above ${result.solar.dayMin}°)` : ' · observed targets > 0') : '') + (!result.solar ? '' : result.solar.night === 'sun' ? ' · night from the sun position written as 0 (causal)' : result.solar.night === 'none' ? ' · no night rule' : ' · night (observed 0) written as 0: not causal')
      + (result.filled ? ` · ${Number((result.filled.byHorizon.find(x => x.h === h.h) || {}).excluded ?? result.filled.test).toLocaleString('en')} filled test value(s) left out (${(100 * result.filled.testShare).toFixed(1)} % of the test series filled: not measurements)` : '')
      + (result.clippedMeasurements ? ` · negative measurements set to 0 (Solar + clip): ${result.clippedMeasurements.learn.toLocaleString('en')} learning, ${result.clippedMeasurements.test.toLocaleString('en')} test` : '');
    const warnings = new Set(live(h).flatMap(id => Object.values(h.models[id].score.notes || {})).filter(x => typeof x === 'string'));
    for(const note of result.migrationNotes||[])warnings.add(note);
    for(const note of result.modelWarnings||[])warnings.add(note.message);
    if (h.cvValidation?.warning) warnings.add(h.cvValidation.warning);
    if (result.solar?.warning) warnings.add('Sun position: ' + result.solar.warning);
    if (h.cvValidation?.normalizationNote) warnings.add(`Validation: ${h.cvValidation.normalizationNote}`);
    if (!sc0 && positiveOnly) warnings.add('No positive observations remain at this horizon. Scores on positive targets are unavailable.');
    $('scoreNotes').textContent = [...warnings].join(' ');
    $('scoreNotes').hidden = !warnings.size;
    $('kpis').innerHTML = job.models.map((id, k) => {
      const m = h.models[id], name = E.MODELS[id].name;
      if (!m) { const why = (result.skipped.find(s => s.id === id) || {}).why;
        return `<div class="kpi gone" style="--c:${COLORS[k]}"><div class="nm">${name}</div><div class="row">set aside on this series</div>${why ? `<div class="row"><small>${why.replace(/</g, '&lt;')}</small></div>` : ''}</div>`; }
      const s = m.score;
      return `<div class="kpi" style="--c:${COLORS[k]}">${s.nrmse === bn ? '<span class="crown">best nRMSE</span>' : ''}<div class="nm">${name}</div>
        <div class="big">${fmt(s.nrmse, 'nrmse')}<small>nRMSE</small></div>
        <div class="row"><span>R²</span><b>${fmt(s.r2)}</b></div>
        <div class="row"><span>NICE² <small>(vs persistence)</small></span>${s.nice2 > 1 ? `<b class="poor" title="NICE > 1: worse than persistence">${fmt(s.nice2)}*</b>` : `<b>${fmt(s.nice2)}</b>`}</div>${s.nice2 > 1 ? '<div class="row poor-note">* Not reliable: no better than persistence on this series</div>' : ''}
        <div class="row"><span>PICP (target ${(job.cfg.qhi - job.cfg.qlo).toFixed(2)})</span><b>${fmt(s.picp, 'picp')}</b></div>
        <div class="row"><span>CRPS</span><b>${fmt(s.crps)}</b></div>${settings(id, m)}</div>`;
    }).join('');
  }
  function rows() {
    const h = H(), out = [['Persistence (reference)', h.persistence, null]];
    job.models.forEach((id, k) => { if (h.models[id]) out.push([E.MODELS[id].name, h.models[id].score, k]); });
    return out;
  }
  const cols = () => MET.filter(m => picked.includes(m[0]));
  function table() {
    const h = H(), R = rows(), M = R.slice(1), target = job.cfg.qhi - job.cfg.qlo, b = {}, C = cols();
    for (const [k] of C) b[k] = best(k, M.map(r => r[1][k]), target);
    $('met').innerHTML = '<thead><tr><th>Model</th>' + C.map(c => `<th title="${c[5].replace(/"/g, '&quot;')}">${c[1]}${c[2] ? `<small>${c[2] === 'target' ? 'target ' + target.toFixed(2) : c[2]}</small>` : ''}</th>`).join('') + '</tr></thead><tbody>' +
      R.map(([name, s, k]) => `<tr${k === null ? ' class="ref"' : ''}><td>${k === null ? name : `<span class="sw" style="background:${COLORS[k]}"></span>${name}`}</td>` + C.map(c => {
        if (k === null && c[3] === 'prob') return '<td>–</td>';
        // NICE > 1 (Cyril, 2026-11-26; strictly above 1 since 2026-12-02, so persistence itself is never flagged): the model does worse than persistence; red with an asterisk, explained under the table
        const poor = k !== null && /^nice/.test(c[0]) && s[c[0]] > 1;
        return `<td${k !== null && s[c[0]] === b[c[0]] ? ' class="best"' : poor ? ' class="poor"' : ''}>${fmt(s[c[0]], c[0])}${poor ? '*' : ''}</td>`;
      }).join('') + '</tr>').join('') + '</tbody>';
    if ($('wilBox').open) wilTable();
    const anyPoor = M.some(r => C.some(c => /^nice/.test(c[0]) && r[1][c[0]] > 1));
    $('chosen').innerHTML = `${anyPoor ? '<b class="poor">* NICE > 1: worse than persistence.</b> The model does worse than persistence (repeating the last value) on these targets. ' : ''}${job.cfg.norm === 'none' ? 'Errors shown in the units of the series.' : 'Normalized errors are fractions. See the notes for any change to the requested scale.'} ${Math.round(100 * target)} % ${job.cfg.bandKind === 'gaussian' ? 'Gaussian' : job.cfg.bandAsym ? 'asymmetric conformal-style' : 'symmetric conformal-style'} intervals. Best value in bold. Hover a column name for its definition.<br><b>This run</b> — ${runSummary(h)}`;
    $('biasNotesTable').innerHTML = biasNotes(h,live(h));
  }

  // ---------- Wilcoxon signed-rank test, pair by pair, on demand (Cyril, 2026-11-25) ----------
  // absolute errors of two models on the same scored targets of the horizon shown; E.wilcoxon gives the two-sided p-value
  function wilTable() {
    const h = H(), ids = live(h), idx = E.spacedTargets(h.scored || h.y.map((_, i) => i), h.h); // one target every h steps: errors that do not overlap
    const err = id => idx.map(i => h.y[i] - h.models[id].pred[i]), name = id => E.MODELS[id].name, esc = t => String(t).replace(/</g, '&lt;');
    if (ids.length < 2) { $('wil').innerHTML = '<p class="note">Tick at least two models.</p>'; return; }
    const E_ = Object.fromEntries(ids.map(id => [id, err(id)])), pairs = ids.length * (ids.length - 1) / 2;
    const fp = p => !Number.isFinite(p) ? '–' : p < 1e-4 ? '&lt; 10<sup>−4</sup>' : p.toFixed(4);
    let rows = '';
    for (const a of ids) {
      rows += `<tr><th scope="row">${esc(name(a))}</th>`;
      for (const b of ids) {
        if (a === b) { rows += '<td class="diag"></td>'; continue; }
        const w = E.wilcoxon(E_[a], E_[b]);
        if (!Number.isFinite(w.p)) { rows += `<td class="ns">–<small>no nonzero difference</small></td>`; continue; }
        const sig = w.p < 0.05, win = w.better === 'a' ? a : w.better === 'b' ? b : null, ea = E_[a], eb = E_[b];
        let closer = 0; for (let i = 0; i < ea.length; i++) if (Math.abs(win === b ? eb[i] : ea[i]) < Math.abs(win === b ? ea[i] : eb[i])) closer++;
        rows += `<td class="${sig ? 'sig' : 'ns'}" title="n = ${w.n} nonzero differences, ${w.zeros} ties at 0; median of |error| ${esc(name(a))} − |error| ${esc(name(b))} = ${+w.medianDiff.toPrecision(3)}">p ${fp(w.p)}<small>${sig && win ? esc(name(win)) + ' better, closer on ' + Math.round(100 * closer / ea.length) + ' % of targets' : 'no significant difference'}</small></td>`;
      }
      rows += '</tr>';
    }
    $('wil').innerHTML = `<p class="note">Horizon ${h.h}, ${idx.length.toLocaleString('en')} scored targets${h.h > 1 ? `, one every ${h.h} steps so that the errors do not overlap` : ''}${h.scored ? ' (taken from the scored targets above)' : ''}. Each cell compares the model of its row with the model of its column.</p>
      <div class="tablewrap"><table><thead><tr><th></th>${ids.map(id => `<th scope="col">${esc(name(id))}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>
      <p class="note"><b>What the test does.</b> For every scored target, it takes the absolute error of each of the two models and looks at the difference. It ranks these differences by size and checks whether one model wins more often, and by larger margins, than chance would give (Wilcoxon signed-rank test, paired, two-sided; normal approximation with continuity and tie corrections, exact p-value below 20 pairs). At horizon h, two neighbouring targets share h − 1 steps of the same path, so their errors are not independent: the test keeps one target every h steps. With few targets the test has little power: not significant is not proof of equality.</p>
      <p class="note"><b>What the p-value means.</b> It is the probability of seeing a difference at least this large if the two models were in fact equally accurate.</p>
      <ul class="note"><li><b>p &lt; 0.05</b>: the difference is significant at the 5 % level; the cell names the model with the smaller errors.</li>
      <li><b>p ≥ 0.05</b>: these data do not show a difference. This does not prove that the two models are equal.</li>
      <li>The test looks at the typical error (ranks of the differences), while RMSE is driven by the largest errors. Two close nRMSE can hide very different typical errors: one model can be closer most of the time while both miss the same big jumps.</li><li>The p-value says nothing about the size of the gain: a tiny gain on many targets can be significant. Look at the MAE and the nRMSE for the size.</li>
      <li>Successive errors of a time series can be correlated. The test assumes independent pairs, so its p-values are then only indicative.</li>
      <li>${pairs} pair${pairs > 1 ? 's are' : ' is'} tested here: even with equally good models, about ${(0.05 * pairs).toFixed(pairs < 20 ? 2 : 1)} would come out below 0.05 by chance.</li></ul>`;
  }
  $('wilBox').addEventListener('toggle', () => { if ($('wilBox').open && result) wilTable(); });

  // ---------- canvas helpers ----------
  function setup(cv, hgt) {
    const r = window.devicePixelRatio || 1, w = cv.clientWidth || cv.parentNode.clientWidth;
    cv.width = w * r; cv.height = hgt * r; cv.style.height = hgt + 'px';
    const g = cv.getContext('2d'); g.scale(r, r); g.font = '12px system-ui,Segoe UI,sans-serif'; g.lineJoin = 'round'; return [g, w, hgt];
  }
  const tick = v => { const a = Math.abs(v); return a >= 1000 ? Math.round(v).toLocaleString('en') : a >= 10 ? v.toFixed(0) : a >= 1 ? v.toFixed(1) : v.toFixed(2); };
  function yAxis(g, x0, y0, w, hh, lo, hi, n, f) {
    g.lineWidth = 1; g.textAlign = 'right'; g.textBaseline = 'middle';
    for (const v of self.FrugalCastPlotDiagnostics.niceTicks(lo,hi,n)) {
      const y=Math.round(y0+hh-hh*(v-lo)/(hi-lo))+.5;
      g.strokeStyle=GRID;g.beginPath();g.moveTo(x0,y);g.lineTo(x0+w,y);g.stroke();
      g.fillStyle=MUTED;g.fillText(f?f(v):self.FrugalCastPlotDiagnostics.tickLabel(v),x0-6,y);
    }
    g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  }
  function xAxis(g, x0, y0, w, lo, hi, n, f) {
    g.textAlign = 'center'; g.fillStyle = MUTED;
    for (const v of self.FrugalCastPlotDiagnostics.niceTicks(lo,hi,n)) {
      const x=Math.round(x0+w*(v-lo)/(hi-lo))+.5;
      g.strokeStyle=GRID;g.beginPath();g.moveTo(x,8);g.lineTo(x,y0);g.stroke();
      g.fillText(f?f(v):self.FrugalCastPlotDiagnostics.tickLabel(v),x,y0+16);
    }
    g.textAlign = 'left';
  }
  function path(g, a, b, X, Yf, c, lw, dash) { g.strokeStyle = c; g.lineWidth = lw; g.setLineDash(dash || []); g.beginPath(); for (let i = a; i < b; i++) i === a ? g.moveTo(X(i), Yf(i)) : g.lineTo(X(i), Yf(i)); g.stroke(); g.setLineDash([]); g.lineWidth = 1; }
  function dots(g, a, b, X, Yf, c) { g.fillStyle = '#fff'; g.strokeStyle = c; g.lineWidth = 1.4; const r = b - a > 150 ? 1.6 : 2.6; for (let i = a; i < b; i++) { g.beginPath(); g.arc(X(i), Yf(i), r, 0, 7); g.fill(); g.stroke(); } g.lineWidth = 1; }
  function area(g, a, b, X, Yup, Ylo, fill) { g.fillStyle = fill; g.beginPath(); for (let i = a; i < b; i++) g.lineTo(X(i), Yup(i)); for (let i = b - 1; i >= a; i--) g.lineTo(X(i), Ylo(i)); g.closePath(); g.fill(); }
  const rgba = (hex, a) => `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${a})`;
  const pad = (lo, hi) => { const p = (hi - lo) * 0.06 || 1; return [lo - p, hi + p]; };
  // night rule: the engine sets the forecast and both limits to 0 there, and every centile too (point mass at 0)
  const cen = (m, i, k) => { if(m.boxcox){const sc=m.sc?m.sc[i]:1,offset=(m.cph?m.cent[m.cph[i]]:m.cent)[k],z=m.boxcox.forecast[i]+(sc===0?0:offset*sc),v=E.boxcox.inverse(z,m.boxcox.boxcoxLambda);return m.low0&&v<0?0:v;} if (m.pred[i] === 0 && m.lo[i] === 0 && m.hi[i] === 0) return 0; const sc = m.sc ? m.sc[i] : 1, v = m.pred[i] + (sc === 0 ? 0 : (m.cph ? m.cent[m.cph[i]] : m.cent)[k] * sc); return m.low0 && v < 0 ? 0 : v; };
  function title(g, x, y, txt, c) { g.font = '600 13px system-ui,Segoe UI,sans-serif'; g.fillStyle = c; g.fillText(txt, x, y); g.font = '12px system-ui,Segoe UI,sans-serif'; }

  function drawSeries() {
    if (!result) return;
    const h = H(), a = +$('win').value, b = Math.min(h.y.length, a + winLen()), ms = shown(h);
    $('winlab').textContent = `forecasts ${(a + 1).toLocaleString('en')}–${b.toLocaleString('en')} of ${h.y.length.toLocaleString('en')}`;
    // deterministic view: all the ticked models on one plot, one colour and one marker each; the intervals are in the fan charts below
    const [g, W] = setup($('series'), 420);
    if (!ms.length) { g.fillStyle = MUTED; g.fillText('Tick at least one model above.', 20, 24); return; }
    let lo = Infinity, hi = -Infinity;
    for (let i = a; i < b; i++) { lo = Math.min(lo, h.y[i]); hi = Math.max(hi, h.y[i]); for (const id of ms) { lo = Math.min(lo, h.models[id].pred[i]); hi = Math.max(hi, h.models[id].pred[i]); } }
    [lo, hi] = pad(lo, hi);
    const x0 = 64, pw = W - x0 - 14, y0 = 40, ph = 420 - y0 - 30, X = i => x0 + pw * (i - a) / Math.max(1, b - a - 1), Y = v => y0 + ph - ph * (v - lo) / (hi - lo);
    yAxis(g, x0, y0, pw, ph, lo, hi, 5);
    const T = job.cfg.T;
    if (T) for (let i = a; i < b; i++) if (h.t[i] % T === 0) { g.strokeStyle = '#d3dce5'; g.setLineDash([2, 3]); g.beginPath(); g.moveTo(X(i), y0); g.lineTo(X(i), y0 + ph); g.stroke(); g.setLineDash([]); }
    const every = Math.max(1, Math.ceil((b - a) / 80));
    path(g, a, b, X, i => Y(h.y[i]), INK, 2.2);
    for (let i = a; i < b; i += every) { g.fillStyle = INK; g.beginPath(); g.arc(X(i), Y(h.y[i]), 2.4, 0, 7); g.fill(); }
    ms.forEach(id => {
      const m = h.models[id], c = col(id), mk = MARK[job.models.indexOf(id)];
      path(g, a, b, X, i => Y(m.pred[i]), c, 1.6);
      for (let i = a; i < b; i += every) mark(g, mk, X(i), Y(m.pred[i]), c, 3.4);
    });
    // legend
    let lx = x0; g.font = '12.5px system-ui,Segoe UI,sans-serif'; g.textBaseline = 'middle';
    const item = (draw, txt) => { draw(lx + 11, 16); g.fillStyle = INK; g.fillText(txt, lx + 26, 16); lx += 36 + g.measureText(txt).width; };
    item((x, y) => { g.strokeStyle = INK; g.lineWidth = 2.2; g.beginPath(); g.moveTo(x - 11, y); g.lineTo(x + 11, y); g.stroke(); g.fillStyle = INK; g.beginPath(); g.arc(x, y, 2.6, 0, 7); g.fill(); g.lineWidth = 1; }, 'observed');
    ms.forEach(id => { const c = col(id), mk = MARK[job.models.indexOf(id)]; item((x, y) => { g.strokeStyle = c; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x - 11, y); g.lineTo(x + 11, y); g.stroke(); g.lineWidth = 1; mark(g, mk, x, y, c, 3.6); }, E.MODELS[id].name); });
    g.textBaseline = 'alphabetic'; g.font = '12px system-ui,Segoe UI,sans-serif';
  }
  const MARK = ['circle', 'square', 'triangle', 'diamond'];
  function mark(g, kind, x, y, c, r) { // open markers, white inside, so the lines and the observed points stay readable
    g.fillStyle = '#fff'; g.strokeStyle = c; g.lineWidth = 1.5; g.beginPath();
    if (kind === 'circle') g.arc(x, y, r, 0, 7);
    else if (kind === 'square') g.rect(x - r, y - r, 2 * r, 2 * r);
    else if (kind === 'triangle') { g.moveTo(x, y - 1.2 * r); g.lineTo(x + 1.1 * r, y + 0.8 * r); g.lineTo(x - 1.1 * r, y + 0.8 * r); g.closePath(); }
    else { g.moveTo(x, y - 1.3 * r); g.lineTo(x + 1.3 * r, y); g.lineTo(x, y + 1.3 * r); g.lineTo(x - 1.3 * r, y); g.closePath(); }
    g.fill(); g.stroke(); g.lineWidth = 1;
  }

  const PDIAG = self.FrugalCastPlotDiagnostics, plotSummaryCache = new WeakMap();
  const plotEsc = t => String(t).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  const plotNumber = v => !Number.isFinite(v) ? 'unavailable' : v!==0&&(Math.abs(v)>=1e5||Math.abs(v)<.001) ? v.toExponential(2) : String(+v.toPrecision(3));
  const plotNames = {fan:'Forecast intervals',rel:'Reliability',pit:'PIT histogram',qq:'Normal QQ plot',sc:'Forecast against observed',hist:'Error density',violin:'Error comparison'};
  const plotCriteria = {fan:'CRPS',rel:'mean calibration gap',pit:'mean gap from a flat histogram',qq:'mean tail gap',sc:'nRMSE',hist:'|nMBE|',violin:'nMAE'};
  function plotBundle(h,ids){
    let map=plotSummaryCache.get(h);if(!map){map=new Map();plotSummaryCache.set(h,map);}
    const key=ids.join('|');if(!map.has(key))map.set(key,{density:PDIAG.errorDistributions(h,ids,self.FrugalCastData),absDensity:PDIAG.errorDistributions(h,ids,self.FrugalCastData,true),paired:PDIAG.paired(h,ids,E)});
    return map.get(key);
  }
  function biasNotes(h,ids){
    const a=PDIAG.bias(h,ids,job.cfg);if(!a.length)return '';
    return '<div class="bias-notes">'+a.map(r=>`<p><b>${plotEsc(E.MODELS[r.id].name)}</b>: errors are biased (nMBE = ${plotNumber(r.nmbe)}).${r.suggest?' This model has no constant term: try Center it in Before modelling and compare the scores.':''}</p>`).join('')+'<small>Bias flag: |nMBE| &gt; 0.05, using the same normalisation as nRMSE.</small></div>';
  }
  function bestBand(kind,h,ids){
    const r=PDIAG.ranking(h,ids,kind),names=r.ids.map(id=>E.MODELS[id].name).join(' / '),c=r.ids.length?col(r.ids[0]):MUTED;
    return `<div class="plot-best" style="--best-color:${c}"><span>Best: ${r.ids.length?plotEsc(names):'unavailable'}</span><small>${plotEsc(plotCriteria[kind])}: ${plotNumber(r.value)}${r.ids.length>1?' (tie)':''}</small></div>`;
  }
  const plotModelLabel=id=>PDIAG.shortName(id);
  function plotLegend(ids){return '<div class="plot-legend">'+ids.map(id=>`<span><i style="background:${col(id)}"></i>${job.models.indexOf(id)+1}. ${plotEsc(E.MODELS[id].name)}</span>`).join('')+'</div>';}
  // 1.7.1 (Cyril, 2026-12-04): show the three existing tests of diagnostic-tests.js under their plots (name, statistic, p, rule at 5%).
  const plotP=p=>!Number.isFinite(p)?'unavailable':p<1e-4?'&lt; 10<sup>−4</sup>':p.toFixed(4);
  function testTable(kind,h,ids){
    const T=plotTests(h),fmtP=plotP,f=v=>Number.isFinite(v)?plotNumber(v):'–';
    // Scatter (Cyril, 2026-12-04): Student t test of r ≠ 0 (same test as r² ≠ 0) for each model, t = r √(n−2) / √(1−r²), n − 2 degrees of freedom.
    const DX=FrugalCastDiagnostics,student=r=>{const n=T.scoredTargets,df=n-2;if(!Number.isFinite(r)||df<1)return {t:null,p:null};if(Math.abs(r)>=1)return {t:Infinity,p:0};const t=r*Math.sqrt(df/(1-r*r));return {t,p:DX.betaI(df/(df+t*t),df/2,.5)};};
    const head={pit:'Pearson χ² test (9 df): is the histogram flat?',qq:'Jarque–Bera test: are these errors normal?',sc:'Student t test: is r (Pearson) significantly different from 0?'}[kind];
    const cols={pit:['χ²','p','Flat?'],qq:['JB','p','Normal?'],sc:['r (Pearson)','p','Significant?']}[kind];
    const rows=ids.map(id=>{const b=T.byModel[id]||{},name=plotEsc(plotModelLabel(id));
      if(kind==='pit'){const t=b.pit||{};return [name,f(t.statistic),fmtP(t.p),!Number.isFinite(t.p)?'unavailable':t.p<.05?'<b>no</b>':'yes'];}
      if(kind==='qq'){const t=b.jarqueBera||{};return [name,f(t.statistic),fmtP(t.p),!Number.isFinite(t.p)?(t.reason||'unavailable'):t.p<.05?'<b>no</b>':'yes'];}
      const st=student(b.r);return [name,(Number.isFinite(b.r)?b.r.toFixed(3):'–'),fmtP(st.p),!Number.isFinite(st.p)?'unavailable':st.p<.05?'<b>yes</b>':'no'];
    });
    return `<div class="wilcoxon-verdict"><b>${head}</b><table><thead><tr><th>Model</th>${cols.map(c=>'<th>'+c+'</th>').join('')}</tr></thead><tbody>${rows.map(r=>'<tr><th scope="row">'+r[0]+'</th>'+r.slice(1).map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')}</tbody></table></div><p class="plot-note">${T.scoredTargets.toLocaleString('en')} targets. p &lt; 0.05: significant at 5 %.</p>`;
  }
  function diagnosticDetails(kind,h,ids){
    if(kind==='rel')return '<p class="plot-note">'+ids.map(id=>{const v=PDIAG.metric(h,id,'rel');return `${plotEsc(E.MODELS[id].name)}: ${plotNumber(v)} <b>${v===null?'unavailable':v<=.05+1e-12?'OK':'check'}</b>`;}).join('<br>')+'</p><p class="plot-note">Mean gap to the diagonal. OK if 0.05 or less.</p>';
    if(kind==='qq')return '<p class="plot-note">Tail gap: mean gap to the diagonal where |normal quantile| ≥ 1.5. Normal errors matter only for Gaussian bands.</p>'+testTable('qq',h,ids);
    if(kind==='pit')return ''+testTable('pit',h,ids);
    if(kind==='sc')return testTable('sc',h,ids);
    if(kind==='hist'||kind==='violin'){
      const bundle=plotBundle(h,ids),density=bundle.density;
      let note='';
      if(kind==='hist')return note+'<p class="plot-note">Solid line: 0. Dashed lines: mean error of each model.</p><p class="plot-note">'+ids.map(id=>{const v=h.models[id].score?.nmbe;return `${plotEsc(E.MODELS[id].name)}: nMBE = ${Number.isFinite(v)?plotNumber(v):'unavailable'}`;}).join('<br>')+'<br>Positive: forecasts too high on average. Negative: too low.</p>'+biasNotes(h,ids);
      const verdict=bundle.paired;
      const slot=id=>job.models.indexOf(id)+1;
      if(verdict.pairs.length)note+='<div class="wilcoxon-verdict"><b>Wilcoxon test: which model has smaller errors?</b><table><thead><tr><th>Pair</th><th>Smaller errors</th><th>p</th></tr></thead><tbody>'+verdict.pairs.map(r=>{
        const pair=plotEsc(E.MODELS[r.a].name)+' / '+plotEsc(E.MODELS[r.b].name),p=plotP(r.p);
        const outcome=!Number.isFinite(r.p)?(r.n===0?'identical errors':'unavailable'):r.significant&&r.better?'<b>'+plotEsc(plotModelLabel(r.better))+'</b>':'no significant difference';
        return `<tr><th scope="row" title="${pair}">${plotEsc(plotModelLabel(r.a))} / ${plotEsc(plotModelLabel(r.b))}</th><td>${outcome}</td><td>${p}</td></tr>`;
      }).join('')+'</tbody></table></div>';
      if(!verdict.pairs.length)note+='<p class="plot-note">Show at least two models for a paired comparison.</p>';
      return note+`<p class="plot-note">${verdict.targets.toLocaleString('en')} targets, ${h.h===1?'one every step':'one every '+h.h+' steps'}, same targets for both models. p &lt; 0.05: significant difference, the named model has smaller absolute errors. p ≥ 0.05: no significant difference.</p>`;
    }
    return '';
  }
  function drawDx() {
    if(!result)return;
    const selected=[...document.querySelectorAll('.dx:checked')].map(c=>c.value),h=H(),ids=shown(h);
    const card=k=>`<figure class="diagnostic-card" data-diagnostic="${k}"><h4>${plotNames[k]}</h4>${bestBand(k,h,ids)}${k==='fan'?'':plotLegend(ids)}<canvas id="dx-${k}"></canvas><figcaption>${CAP[k]}</figcaption>${diagnosticDetails(k,h,ids)}</figure>`;
    const keys=['rel','pit','qq','sc','hist','violin'].filter(k=>selected.includes(k));
    $('dx').innerHTML=(selected.includes('fan')?'<div class="fan-plots">'+card('fan')+'</div>':'')+'<div class="diagnostic-grid">'+keys.map(card).join('')+'</div>';
    for(const k of selected)if(PLOT[k])PLOT[k]($('dx-'+k),h,ids);
  }
  const CAP = {
    data: 'Learning and test values after preparation.',
    fan: 'Dots: observations. Dashed line: forecast. Bands: 40-60 % to 10-90 %.',
    rel: 'On the diagonal, the forecast probabilities match what was observed.',
    pit: 'Dashed line: 0.1 per bin, the target. U shape: bands too narrow. Hump: bands too wide.',
    qq: 'Standardised test errors (forecast − observation) against a normal law: the same errors as the Jarque–Bera test. Bent ends: tails heavier or lighter than normal.',
    sc: 'Forecast against observation. On the diagonal, the forecast is exact.',
    hist: 'Errors = forecast − observation. Narrow and centred on 0 is best.',
    violin: 'Absolute errors |forecast − observation|. Dot: median. Thick bar: middle half. Lower is better.'
  };

  const PLOT = {
    data(cv, train, test, solar, nightOut, prep) { // never blocks the page: any problem with the series gives a short alert in the frame instead of the plot
      if (!cv) return;
      try { PLOT.dataPlot(cv, train, test, solar, nightOut, prep); }
      catch (e) { const [g] = setup(cv, 60); g.fillStyle = MUTED; g.textAlign = 'left'; g.fillText(`Distribution not drawn: ${e && e.message ? e.message : 'unexpected values'}. The forecasts are not affected.`, 20, 30); }
    },
    dataPlot(cv, train, test, solar, nightOut, prep) {
      const fail = msg => { throw new Error(msg); };
      if (!train || !test) fail('paste both series first');
      const D = self.FrugalCastData; if (!D) fail('the distribution module did not load (reload the page)');
      const keep = v => Number.isFinite(v) && (!solar || v > 0);
      const rawA = Array.from(train), rawB = Array.from(test);
      const A = rawA.filter(keep), B = rawB.filter(keep);
      if (A.length < 2) fail(`only ${A.length} usable learning value${A.length === 1 ? '' : 's'}`);
      if (B.length < 2) fail(`only ${B.length} usable test value${B.length === 1 ? '' : 's'}`);
      const lost = rawA.concat(rawB).filter(v => !Number.isFinite(v)).length;
      const [g, W, Ht] = setup(cv, 320), x0 = 52, pw = W - 66, top = 74, ph = Ht - top - 28;
      // a constant series has no spread, hence no kernel density: it is drawn as a vertical line at its single value;
      // a varying series whose bandwidth is not a positive finite number (underflow, overflow) gives an alert, never a false density
      const constant = s => { let a = Infinity, b = -Infinity; for (const v of s) { if (v < a) a = v; if (v > b) b = v; } return a === b; };
      const cA = constant(A), cB = constant(B), hA = cA ? NaN : D.bandwidth(A), hB = cB ? NaN : D.bandwidth(B), all = A.concat(B);
      if (!cA && !(hA > 0 && Number.isFinite(hA)) || !cB && !(hB > 0 && Number.isFinite(hB))) fail('the value scale is too small or too large to draw a density');
      let lo = Infinity, hi = -Infinity; for (const v of all) { if (v < lo) lo = v; if (v > hi) hi = v; }
      const spread = Math.max(cA ? 0 : hA, cB ? 0 : hB) || Math.max(1, Math.abs(lo) * 0.1);
      const vmin = lo; lo -= 3 * spread; hi += 3 * spread; if (vmin >= 0) lo = Math.max(lo, 0); if (!(hi > lo)) { lo -= 1; hi += 1; }
      if (!(Number.isFinite(lo) && Number.isFinite(hi) && Number.isFinite(hi - lo) && hi > lo)) fail('the value range is too wide to plot');
      const grid = Array.from({ length: 240 }, (_, i) => lo + (hi - lo) * i / 239);
      if (!grid.every(Number.isFinite) || grid[239] <= grid[0]) fail('the value range cannot be plotted');
      const fA = cA ? null : D.kde(A, grid, hA), fB = cB ? null : D.kde(B, grid, hB);
      if ([fA, fB].some(f => f && f.some(v => !Number.isFinite(v)))) fail('the density could not be computed');
      let peak = 0; for (const f of [fA, fB]) if (f) for (const v of f) if (v > peak) peak = v;
      const ymax = peak * 1.2 || 1;
      const num = v => !Number.isFinite(v) ? '–' : v !== 0 && (Math.abs(v) >= 1e6 || Math.abs(v) < 1e-3) ? v.toExponential(2) : Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en') : (+v.toPrecision(3)).toString();
      yAxis(g, x0, top, pw, ph, 0, 1.2, 4); xAxis(g, x0, top + ph, pw, lo, hi, 5, num); // relative density: 1 = highest peak of the two curves
      [[fA, A, COLORS[0]], [fB, B, COLORS[1]]].forEach(([f, s, c]) => {
        g.strokeStyle = c; g.fillStyle = c + '22'; g.lineWidth = 2; g.beginPath();
        if (!f) { const x = x0 + pw * (s[0] - lo) / (hi - lo); g.moveTo(x, top + ph); g.lineTo(x, top + ph / 6); g.stroke(); g.lineWidth = 1; return; }
        g.moveTo(x0, top + ph);
        f.forEach((v, i) => g.lineTo(x0 + pw * i / 239, top + ph - ph * v / ymax)); g.lineTo(x0 + pw, top + ph); g.closePath(); g.fill(); g.stroke(); g.lineWidth = 1;
      });
      if (!fA || !fB) { g.fillStyle = MUTED; g.textAlign = 'center'; g.fillText(`${!fA && !fB ? 'Both series are' : (!fA ? 'Learning values are' : 'Test values are')} constant: vertical line, no density`, x0 + pw / 2, top + ph / 6 - 6); g.textAlign = 'left'; }
      const block = (m, label, c, x, align) => {
        g.textAlign = align; g.fillStyle = c; g.font = 'bold 12px system-ui,Segoe UI,sans-serif'; g.fillText(`${label} (n = ${m.n.toLocaleString('en')})`, x, 16);
        g.font = '12px system-ui,Segoe UI,sans-serif'; g.fillStyle = INK;
        g.fillText(`mean ${num(Math.abs(m.mean) < 1e-9 * (m.sd || 1) ? 0 : m.mean)} · sd ${num(m.sd)}`, x, 34); g.fillText(`skewness ${num(m.skewness)} · kurtosis ${num(m.kurtosis)}`, x, 52); // a centred series shows mean 0, not a rounding residue
      };
      block(D.moments(A), 'Learning', COLORS[0], x0 + 4, 'left'); block(D.moments(B), 'Test', COLORS[1], x0 + pw - 4, 'right');
      g.fillStyle = MUTED; g.textAlign = 'right'; const left = [nightOut ? 'night zeros' : '', lost ? `${lost.toLocaleString('en')} missing value${lost === 1 ? '' : 's'}` : ''].filter(Boolean).join(' and ');
      const unit = { center: 'value minus learning mean', standard: 'standardized value', profile: 'value minus mean profile' }[prep] || 'value';
      g.fillText(left ? `${unit} → (${left} left out)` : `${unit} →`, x0 + pw - 4, top + 12);
      g.textAlign = 'left'; g.fillText('↑ density (1 = highest peak)', x0 + 6, top + 12);
    },
    fan(cv, h, ms) {
      if (!cv) return;
      const panel = 220, [g, W] = setup(cv, Math.max(40, panel * ms.length + 6));
      if (!ms.length) { g.fillStyle = MUTED; g.fillText('Tick at least one model above.', 20, 24); return; }
      const a = +$('win').value, b = Math.min(h.y.length, a + winLen()), x0 = 64, pw = W - 78, X = i => x0 + pw * (i - a) / Math.max(1, b - a - 1);
      ms.forEach((id, k) => {
        const m = h.models[id], c = col(id), y0 = 6 + k * panel, ph = panel - 22;
        let lo = Infinity, hi = -Infinity, unbounded = false;
        for (let i = a; i < b; i++) for (const v of [h.y[i], m.pred[i], cen(m, i, 9), cen(m, i, 89)]) {
          if (Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); } else unbounded = true;
        }
        [lo, hi] = pad(lo, hi); const Y = v => y0 + ph - ph * (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo);
        yAxis(g, x0, y0, pw, ph, lo, hi, 3);
        for (const [p, q, al] of [[9, 89, .12], [19, 79, .14], [29, 69, .17], [39, 59, .22]]) area(g, a, b, X, i => Y(cen(m, i, q)), i => Y(cen(m, i, p)), rgba(c, al));
        path(g, a, b, X, i => Y(m.pred[i]), c, 1.8, [5, 4]);
        dots(g, a, b, X, i => Y(h.y[i]), INK);
        title(g, x0 + 8, y0 + 15, E.MODELS[id].name, c);
        if (unbounded) title(g, x0 + 8, y0 + 32, 'Unbounded interval: clipped to the plot frame', MUTED);
      });
    },
    rel(cv, h, ms) { square(cv, 'forecast centile', 'observed share below', [0, 1], [0, 1], ms.map(id => [h.models[id].qq.calib, id]), true); },
    qq(cv,h,ids){const pts=Object.fromEntries(ids.map(id=>[id,PDIAG.testQQ(h,id)]));let lo=-2.6,hi=2.6;for(const id of ids)for(const p of pts[id])if(Number.isFinite(p[1])){lo=Math.min(lo,p[1]);hi=Math.max(hi,p[1]);}square(cv,'normal quantile','error quantile',[-2.6,2.6],pad(lo,hi),ids.map(id=>[pts[id],id]),false);},
    sc(cv,h,ids){
      const [g,W,Ht]=setup(cv,300),x0=52,pw=W-66,ph=Ht-42,idx=h.scored||h.y.map((_,i)=>i);
      let lo=Infinity,hi=-Infinity;
      for(const id of ids)for(const i of idx)if(Number.isFinite(h.y[i])&&Number.isFinite(h.models[id].pred[i])){lo=Math.min(lo,h.y[i],h.models[id].pred[i]);hi=Math.max(hi,h.y[i],h.models[id].pred[i]);}
      if(!Number.isFinite(lo)||!Number.isFinite(hi)){g.fillStyle=MUTED;g.fillText('No finite scored pairs to draw.',20,30);return;}
      [lo,hi]=pad(lo,hi);if(!Number.isFinite(hi-lo)||!(hi>lo)){g.fillStyle=MUTED;g.fillText('The value range is too wide to draw.',18,30);return;}const X=v=>x0+pw*(v-lo)/(hi-lo),Y=v=>8+ph-ph*(v-lo)/(hi-lo);
      yAxis(g,x0,8,pw,ph,lo,hi,4);xAxis(g,x0,8+ph,pw,lo,hi,4);
      const step=Math.max(1,Math.floor(idx.length/1500));
      for(const id of ids){g.fillStyle=rgba(col(id),.35);for(let j=0;j<idx.length;j+=step){const i=idx[j],p=h.models[id].pred[i];if(Number.isFinite(h.y[i])&&Number.isFinite(p))g.fillRect(X(h.y[i])-1.5,Y(p)-1.5,3,3);}}
      g.strokeStyle=INK;g.setLineDash([4,4]);g.beginPath();g.moveTo(X(lo),Y(lo));g.lineTo(X(hi),Y(hi));g.stroke();g.setLineDash([]);
      g.fillStyle=MUTED;g.textAlign='right';g.fillText('observed',x0+pw-4,ph+2);g.textAlign='left';g.fillText('forecast',x0+4,22);
    },
    pit(cv, h, ms) {
      const [g, W, Ht] = setup(cv, 300), x0 = 52, pw = W - 66, ph = Ht - 36, top = Math.max(0.2, ...ms.flatMap(id => h.models[id].qq.pit)) * 1.08;
      yAxis(g, x0, 8, pw, ph, 0, top, 4); xAxis(g, x0, 8 + ph, pw, 0, 1, 5, v => v.toFixed(1));
      const gw = pw / 10, bw = (gw - 6) / Math.max(1, ms.length);
      ms.forEach((id, k) => h.models[id].qq.pit.forEach((v, i) => { g.fillStyle = rgba(col(id), .8); const hh = ph * v / top; g.fillRect(x0 + i * gw + 3 + k * bw, 8 + ph - hh, bw - 1, hh); }));
      const yf = 8 + ph - ph * 0.1 / top; g.strokeStyle = INK; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(x0, yf); g.lineTo(x0 + pw, yf); g.stroke(); g.setLineDash([]);
    },
    hist(cv,h,ids){
      const [g,W,Ht]=setup(cv,300),d=plotBundle(h,ids).density,x0=52,pw=W-66,top=10,ph=Ht-66;
      if(d.reason){g.fillStyle=MUTED;g.fillText(d.reason,18,30);return;}
      const peak=d.peak*1.12,X=v=>x0+pw*(v-d.lo)/(d.hi-d.lo),Y=v=>top+ph-ph*v/peak;
      yAxis(g,x0,top,pw,ph,0,peak,4,plotNumber);xAxis(g,x0,top+ph,pw,d.lo,d.hi,4,plotNumber);
      for(const r of d.items){
        g.strokeStyle=col(r.id);g.lineWidth=2;g.beginPath();
        if(r.constant){g.moveTo(X(r.values[0]),Y(0));g.lineTo(X(r.values[0]),top+ph*.15);}
        else if(r.density)r.density.forEach((v,i)=>i?g.lineTo(X(d.grid[i]),Y(v)):g.moveTo(X(d.grid[i]),Y(v)));
        g.stroke();g.lineWidth=1;
      }
      g.strokeStyle=INK;g.beginPath();g.moveTo(X(0),top);g.lineTo(X(0),top+ph);g.stroke();
      for(const r of d.items)if(Number.isFinite(r.mean)){g.strokeStyle=col(r.id);g.setLineDash([5,4]);g.beginPath();g.moveTo(X(r.mean),top);g.lineTo(X(r.mean),top+ph);g.stroke();}
      g.setLineDash([]);g.fillStyle=MUTED;g.fillText('density',x0+5,23);g.textAlign='center';g.fillText('forecast - observed',x0+pw/2,Ht-6);g.textAlign='left';
    },
    violin(cv,h,ids){
      const [g,W,Ht]=setup(cv,300),d=plotBundle(h,ids).absDensity,x0=52,pw=W-66,top=10,ph=Ht-62;
      if(d.reason||!ids.length){g.fillStyle=MUTED;g.fillText(d.reason||'Show at least one model.',18,30);return;}
      const slot=pw/ids.length,Y=v=>top+ph-ph*(v-d.lo)/(d.hi-d.lo);
      yAxis(g,x0,top,pw,ph,d.lo,d.hi,4);g.strokeStyle=INK;g.lineWidth=1;g.beginPath();g.moveTo(x0,Y(0));g.lineTo(x0+pw,Y(0));g.stroke();
      const q=(a,p)=>{const j=(a.length-1)*p,i=Math.floor(j);return a[i]+(a[Math.ceil(j)]-a[i])*(j-i);};
      d.items.forEach((r,k)=>{
        const x=x0+slot*(k+.5),c=col(r.id),half=.36*slot;
        if(r.density){g.fillStyle=rgba(c,.18);g.strokeStyle=c;g.beginPath();r.density.forEach((v,i)=>{const xx=x-half*v/d.peak,yy=Y(d.grid[i]);i?g.lineTo(xx,yy):g.moveTo(xx,yy);});for(let i=r.density.length-1;i>=0;i--)g.lineTo(x+half*r.density[i]/d.peak,Y(d.grid[i]));g.closePath();g.fill();g.stroke();}
        if(r.n){g.strokeStyle=c;g.lineWidth=5;g.beginPath();g.moveTo(x,Y(q(r.sorted,.25)));g.lineTo(x,Y(q(r.sorted,.75)));g.stroke();g.lineWidth=1;g.fillStyle=c;g.beginPath();g.arc(x,Y(q(r.sorted,.5)),3.7,0,7);g.fill();}
        g.fillStyle=MUTED;g.textAlign='center';const words=plotModelLabel(r.id).split(' '),lines=[''];for(const word of words){const line=lines[lines.length-1],next=line?line+' '+word:word;if(line&&g.measureText(next).width>slot-6)lines.push(word);else lines[lines.length-1]=next;}lines.forEach((line,i)=>g.fillText(line,x,top+ph+17+13*i,slot-4));g.textAlign='left';
      });
      g.fillStyle=MUTED;g.fillText('|forecast − observed|',x0+5,23);
    },
  };
  function square(cv, xl, yl, xr, yr, sets, markers) {
    const [g, W, Ht] = setup(cv, 300), x0 = 52, pw = W - 66, ph = Ht - 36;
    const X = v => x0 + pw * (v - xr[0]) / (xr[1] - xr[0]), Y = v => 8 + ph - ph * (Math.max(yr[0], Math.min(yr[1], v)) - yr[0]) / (yr[1] - yr[0]);
    yAxis(g, x0, 8, pw, ph, yr[0], yr[1], 4); xAxis(g, x0, 8 + ph, pw, xr[0], xr[1], 4);
    g.strokeStyle = INK; g.setLineDash([5, 4]); const d0 = Math.max(xr[0], yr[0]), d1 = Math.min(xr[1], yr[1]); g.beginPath(); g.moveTo(X(d0), Y(d0)); g.lineTo(X(d1), Y(d1)); g.stroke(); g.setLineDash([]);
    for (const [pts, id] of sets) {
      g.strokeStyle = col(id); g.lineWidth = 2; g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y))); g.stroke(); g.lineWidth = 1;
      if (markers) { g.fillStyle = col(id); pts.forEach(([x, y]) => { g.beginPath(); g.arc(X(x), Y(y), 2.6, 0, 7); g.fill(); }); }
    }
    g.fillStyle = MUTED; g.textAlign = 'right'; g.fillText(xl + ' →', x0 + pw - 4, 8 + ph - 6); g.textAlign = 'left'; g.fillText('↑ ' + yl, x0 + 6, 22);
  }

  // ---------- copy and download ----------
  function matrix(sep) {
    const h = H(), ms = live(h);
    const head = ['step', 'observed'].concat(...ms.map(id => [`${id}_lower`, `${id}_forecast`, `${id}_upper`]));
    const lines = [head.join(sep)];
    for (let i = 0; i < h.y.length; i++) lines.push([h.t[i] + 1, h.y[i]].concat(...ms.map(id => [h.models[id].lo[i], h.models[id].pred[i], h.models[id].hi[i]].map(v => +v.toPrecision(7)))).join(sep));
    return lines.join('\n');
  }
  function metricsText() {
    const C=cols();
    return ['model\t'+C.map(c=>c[1].replace(/<[^>]+>/g,'')).join('\t')].concat(rows().map(([n,s,k])=>n+'\t'+C.map(c=>(k===null&&c[3]==='prob')?'':s[c[0]]===Infinity||s[c[0]]===-Infinity?String(s[c[0]]):!Number.isFinite(s[c[0]])?'':+s[c[0]].toPrecision(6)).join('\t'))).join('\n');
  }
  async function copy(text, what) {
    try { await navigator.clipboard.writeText(text); $('copied').textContent = `✓ ${what} copied: tab-separated, it pastes into a spreadsheet.`; }
    catch { $('copied').textContent = 'The browser refused the copy: use Download CSV.'; }
  }
  $('copyMet').addEventListener('click', () => copy(metricsText(), 'Metrics'));
  $('copyMat').addEventListener('click', () => copy(matrix('\t'), `Forecast matrix (horizon ${H().h})`));
  $('csv').addEventListener('click', () => {
    const preamble=FrugalCastInputs.csvPreamble(ran,Object.fromEntries(live(H()).map(id=>[id,inputDetails(id,H().models[id])])));
    const blob = new Blob([preamble+matrix(',')], { type: 'text/csv' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `frugalcast_h${H().h}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  document.querySelectorAll('[data-copy]').forEach(b => b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($(b.dataset.copy).textContent); b.textContent = '✓ Copied'; } catch { b.textContent = 'Select and copy'; }
    setTimeout(() => (b.textContent = 'Copy BibTeX'), 1800);
  }));
  // ---------- citations: tick the papers, download one .bib ----------
  const PAPERS_OF = id => {
    if (/^elm/.test(id)) return ['Voyant2026Short', 'Despotovic2024Solar', 'PVELMpred'];
    if (id === 'par') return ['Voyant2018Periodic', 'Voyant2026Symmetry', 'Cyclo'];
    if (['blendcorr', 'blendls', 'holtwinters', 'theta', 'cyclic', 'cycleclim'].includes(id)) return ['Voyant2026Symmetry', 'Cyclo'];
    if (['persistence', 'climatology', 'cliper', 'es', 'artu'].includes(id)) return ['Voyant2022Benchmarks'];
    if (id === 'gap') return ['Voyant2018Solar', 'Voyant2025Importance'];
    if (id === 'complexar') return ['Voyant2022Complex'];
    if (id === 'knn') return ['Brath2002Knn'];
    if (id === 'ar' || id === 'arma') return ['Despotovic2024Solar', 'Voyant2012Numerical'];
    return [];
  };
  const pks = () => [...document.querySelectorAll('.pk')];
  const bibText = () => pks().filter(c => c.checked).map(c => (self.PRED_BIB || {})[c.value]).filter(Boolean).join('\n\n') + '\n';
  const pkCount = () => { $('pkN').textContent = pks().filter(c => c.checked).length; };
  document.addEventListener('change', e => { if (e.target.classList && e.target.classList.contains('pk')) pkCount(); });
  $('pkAll').addEventListener('click', () => { pks().forEach(c => (c.checked = true)); pkCount(); });
  $('pkNone').addEventListener('click', () => { pks().forEach(c => (c.checked = false)); pkCount(); });
  $('pkUsed').addEventListener('click', () => {
    const want = new Set(['FrugalCast', 'Voyant2025Nice'].concat(...sels.map(s => PAPERS_OF(s.value))));
    pks().forEach(c => (c.checked = want.has(c.value))); pkCount();
  });
  $('bibDl').addEventListener('click', () => {
    const blob = new Blob([bibText()], { type: 'application/x-bibtex' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'frugalcast-references.bib'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $('bibCopy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(bibText()); $('bibCopy').textContent = '✓ Copied'; } catch { $('bibCopy').textContent = 'Copy refused'; }
    setTimeout(() => ($('bibCopy').textContent = 'Copy'), 1800);
  });
  pkCount();

  // ---------- jobs from outside (API.md): #job= link, .json file (opened or dropped). ?job=<url> and postMessage removed (Cyril, 13 Nov. 2026): automation goes through FrugalCast Local ----------
  // Everything is computed here, in the visitor's browser. The #fragment of a URL is never sent to the server.
  const SITE = 'https://frugalcast.cyrilvoyant.com/';   // provisional address, until Cyril chooses the subdomain
  const CITE = `Voyant, C. (2026). FrugalCast: a browser benchmark of frugal forecasting models with prediction intervals (Version 1.8.0) [Software]. Mines Paris – PSL. https://doi.org/10.5281/zenodo.24197717`;
  const API = (() => {
    let via = null, asked = false;
    const enc = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
    const dec = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    const pipe = async (u8, T) => new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new T('deflate-raw'))).arrayBuffer());
    async function pack(o) { const u = new TextEncoder().encode(JSON.stringify(o)); return self.CompressionStream ? 'z' + enc(await pipe(u, CompressionStream)) : 'j' + enc(u); }
    async function unpack(s) {
      s = decodeURIComponent(s.trim());
      if (s[0] === '{') return JSON.parse(s);
      if (s[0] === 'z') return JSON.parse(new TextDecoder().decode(await pipe(dec(s.slice(1)), DecompressionStream)));
      if (s[0] === 'j') return JSON.parse(new TextDecoder().decode(dec(s.slice(1))));
      throw new Error('the link is cut or damaged');
    }
    const near = (v, list) => list.reduce((b, x) => Math.abs(Math.log(x) - Math.log(v)) < Math.abs(Math.log(b) - Math.log(v)) ? x : b);
    const setRadio = (n, v) => { const r = document.querySelector(`input[name="${n}"][value="${v}"]`); if (!r) throw new Error(`"${n}" must be one of: ${[...document.querySelectorAll(`input[name="${n}"]`)].map(x => x.value).join(', ')}`); r.checked = true; };
    const arr = v => Array.isArray(v) ? v.join('\n') : String(v);
    function apply(j) {
      if (!j || typeof j !== 'object') throw new Error('the job is not a JSON object');
      if ((j.learn == null) !== (j.forecast == null)) throw new Error('give both "learn" and "forecast", or neither (settings only)');
      if (j.learn != null) { // settings files may hold no data: the series on the page are then kept
        maxLearn = 50000;
        const withDates = (values, dates, label) => {
          if (dates == null) return arr(values);
          if (!Array.isArray(values) || !Array.isArray(dates) || dates.length !== values.length || dates.some(d => typeof d !== 'string'))
            throw new Error('"dates.' + label + '" must match the series, one timestamp per value');
          return values.map((v,i) => dates[i] + ';' + String(v)).join('\n');
        };
        const learningText=withDates(j.learn,j.dates?.learn,'learn'),testText=withDates(j.forecast,j.dates?.forecast,'forecast');
        $('learn').value = learningText; $('fore').value = testText; count('learn', 'nlearn'); count('fore', 'nfore');
        $('exlabel').textContent = j.label ? String(j.label).slice(0, 120) : 'Loaded from a settings file';
        // 1.8.0: positions of filled (not measured) test values, left out of every score
        const savedImport=j.importProvenance && typeof j.importProvenance === 'object' && !Array.isArray(j.importProvenance) ? JSON.parse(JSON.stringify(j.importProvenance)) : null;
        const cleanIndices=(a,n)=>Array.isArray(a)?[...new Set(a.filter(i=>Number.isInteger(i)&&i>=0&&i<n))]:[];
        const fL=cleanIndices(j.filledLearn ?? savedImport?.filledLearn,j.learn.length),fT=cleanIndices(j.filledTest ?? savedImport?.filledTest,j.forecast.length);
        window.FC_IMPORT = savedImport || fL.length || fT.length ? {...(savedImport || {}),rule:String(j.fillRule || savedImport?.rule || 'from a settings file'),filledLearn:fL,filledTest:fT,source:savedImport?.source || {name:'settings file'}} : null;
        if(window.FC_IMPORT)Object.defineProperty(window.FC_IMPORT,'isCurrent',{value:()=>$('learn').value===learningText&&$('fore').value===testText});
        showVariableInfo(j.variableInfo || window.FC_IMPORT?.sourceDetails || window.FC_IMPORT?.source || null);
      }
      if (j.period !== undefined) $('T').value = j.period === null || j.period === 0 ? 'none' : String(j.period);
      syncPeriod();
      $('gap').checked = !!j.gap; $('sameHour').checked = j.gapSameHour !== false && !!j.gap; $('sameDay').checked = !!j.gapSameDay; syncSolar(); syncGap();
      if (j.weekly !== undefined) $('weekly').checked = !!j.weekly;
      if (j.annual) { const need = annualNeed(); if (!(need > 0 && learnN >= need)) throw new Error(need ? `"annual" needs one year of learning data: at least ${need.toLocaleString('en')} values` : '"annual" needs one period = one day (24, 48 or 96 steps, for instance)'); }
      if (j.annual !== undefined) $('annual').checked = !!j.annual;
      syncAnnual();
      if (j.horizon !== undefined) { if (!(Number.isInteger(+j.horizon) && +j.horizon >= 1 && +j.horizon <= 100)) throw new Error('"horizon" must be a whole number from 1 to 100'); $('horizon').value = String(+j.horizon); }
      if (j.models) {
        const bad = j.models.filter(i => !E.MODELS[i]);
        if (bad.length) throw new Error(`unknown model id: ${bad.join(', ')} (ids are listed in API.md)`);
        if (j.models.length !== 4) throw new Error('"models" must hold exactly four ids');
        sels.forEach((s, k) => { s.value = j.models[k]; about(s); });
      }
      const s = j.search || {};
      [['inputs', 'optIn'], ['neurons', 'optNh'], ['ridge', 'optLam'], ['smooth', 'optSm']].forEach(([k, id]) => { if (s[k] !== undefined) $(id).checked = !!s[k]; });
      syncSearch();
      const f = j.fixed || {}, r = readT();
      if (f.inputs !== undefined && !r.error) { const lb = E.inputOptions(r.T); $('lbFix').value = lb.indexOf(near(+f.inputs, lb)); }
      if (f.neurons !== undefined) $('nhFix').value = near(+f.neurons, [10, 50, 100, 500]);
      if (f.ridge !== undefined) $('lamFix').value = '1e-6';
      if (f.activation !== undefined) { if (![...$('act').options].some(o => o.value === f.activation)) throw new Error('"fixed.activation" must be sigmoid, tanh, relu, sine or gaussian'); $('act').value = f.activation; }
      const normalized=FrugalCastInputs.normalize(j,E.inputOptions(readT().T));
      $('inputSize').value=normalized.size;
      $('inputSelection').value=normalized.method;
      $('inputKeep').value=String(normalized.keep);syncSearch();
      const iv = j.interval || {};
      if (iv.kind) { if (!['conformal', 'gaussian'].includes(iv.kind)) throw new Error('"interval.kind" must be conformal or gaussian'); $('bandKind').value = iv.kind; }
      if (iv.mode !== undefined && !['symmetric', 'asymmetric'].includes(iv.mode)) throw new Error('"interval.mode" must be symmetric or asymmetric');
      if (iv.lower !== undefined || iv.upper !== undefined) {
        if (iv.mode === 'symmetric') throw new Error('Use interval.coverage for symmetric intervals, or choose interval.mode asymmetric for separate levels.');
        $('asym').checked = true; $('qlo').value = iv.lower ?? 10; $('qhi').value = iv.upper ?? 90;
      } else if (iv.coverage !== undefined) {
        const c = +iv.coverage;
        if (!(c >= 10 && c <= 99)) throw new Error('"interval.coverage" must lie between 10 and 99 %.');
        $('cov').value = c; $('qlo').value = (100 - c) / 2; $('qhi').value = (100 + c) / 2;
        $('asym').checked = iv.mode !== 'symmetric';
      } else if (iv.mode !== undefined) $('asym').checked = iv.mode === 'asymmetric';
      $('asymBox').classList.toggle('hidden', !$('asym').checked);
      syncLevels();
      if (iv.perPhase !== undefined) $('bandPhase').checked = !!iv.perPhase;
      if (j.prep) setRadio('prep', j.prep);
      if (j.prep === 'profile' && !(readT().T >= 2)) { setRadio('prep', 'none'); throw new Error('"prep": "profile" (remove the mean profile) needs a period of 2 steps or more'); }
      if (j.norm) setRadio('norm', j.norm);
      if (j.solar !== undefined) setSolar(j.solar || null);
      if (j.clip !== undefined) $('clip').checked = !!j.clip; // after Solar: a saved choice wins over the Solar default
      savedBoxcoxLambda=Number.isFinite(j.boxcoxLambda)?j.boxcoxLambda:null;$('boxcox').checked=!!j.boxcox;const bcOK=syncBoxcox();if(j.boxcox&&!bcOK)throw new Error('Box-Cox needs every value > 0. No shift is added');drawDataViz();
    }
    function current() {
      const r = readT(), lb = r.error ? null : E.inputOptions(r.T);
      const j = { format: 'frugalcast-job/1', label: $('exlabel').textContent || undefined,
        learn: E.parse(seriesText('learn'), 'x').values || [], forecast: E.parse(seriesText('fore'), 'x').values || [],
        period: r.T || 'none', gap: $('gap').checked || undefined, gapSameHour: $('gap').checked ? $('sameHour').checked : undefined, gapSameDay: $('gap').checked ? $('sameDay').checked : undefined, weekly: $('weekly').checked, annual: $('annual').checked, horizon: +$('horizon').value,
        models: sels.map(s => s.value),
        search: { inputs: $('optIn').checked, neurons: $('optNh').checked, ridge: $('optLam').checked, smooth: $('optSm').checked },
        fixed: { inputs: lb ? lb[+$('lbFix').value] : undefined, neurons: +$('nhFix').value, ridge: +$('lamFix').value, activation: $('act').value },
        inputSize: $('inputSize').value, pca: $('inputSelection').value === 'pca', pcaVar: +$('inputKeep').value / 100, inputSelection: selectionSettings(),
        interval: Object.assign($('asym').checked ? { kind: $('bandKind').value, mode: 'asymmetric', lower: +$('qlo').value, upper: +$('qhi').value } : { kind: $('bandKind').value, mode: 'symmetric', coverage: +$('cov').value }, { perPhase: $('bandPhase').checked }),
        prep: radio('prep'), norm: radio('norm'), clip: $('clip').checked, solar: solarSave() };
      if(shownVariable)j.variableInfo={...shownVariable};
      if($('boxcox').checked){j.boxcox=true;j.boxcoxLambda=boxcoxPreview().boxcoxLambda;}
      const dateValues = id => {const d=splitDates($(id).value);return d && !d.invalid.length && !d.multi.length ? d.dates.map(r=>r.s) : null;};
      const dates={learn:dateValues('learn'),forecast:dateValues('fore')};
      if(dates.learn || dates.forecast)j.dates=dates;
      if(window.FC_IMPORT && (typeof window.FC_IMPORT.isCurrent !== 'function' || window.FC_IMPORT.isCurrent())) {
        j.filledLearn=(window.FC_IMPORT.filledLearn || []).slice();j.filledTest=filledTestNow();j.fillRule=window.FC_IMPORT.rule;
        j.importProvenance=JSON.parse(JSON.stringify(window.FC_IMPORT));
      } // indices, original dates, source/licence and donor provenance survive a local save/load
      const modelWarnings=E.modelWarnings({train:j.learn,models:j.models,cfg:{T:r.T}});
      if(modelWarnings.length)j.modelWarnings=modelWarnings;
      // Descriptive fitted metadata only: never reuse it as a new filter ranking.
      // A changed series or setting must not carry a previous run's retained lags.
      const comparable = o => { const { label, learn, forecast, fittedInputs, retainedInputs, modelWarnings, boxcoxLambda, ...rest } = o; return JSON.stringify(rest); };
      if (result && ran && job && comparable(j) === comparable(ran) && j.learn.length===job.train.length && j.forecast.length===job.test.length && j.learn.every((v,i)=>v===job.train[i]) && j.forecast.every((v,i)=>v===job.test[i])) {
        j.retainedInputs={infoOnly:true,byHorizon:Object.fromEntries(result.horizons.map(h=>[String(h.h),Object.fromEntries(Object.entries(h.models).map(([id,m])=>[id,inputDetails(id,m)]))]))};
        j.fittedInputs={infoOnly:true,byModel:j.retainedInputs.byHorizon[String(H().h)]};
      }
      return j;
    }
    function results() {
      const h = H(), FX = self.FrugalCastFitted, cfgH = { ...job.cfg, horizon: h.h, ...(result.prep?.boxcox?{boxcoxLambda:result.prep.boxcox.boxcoxLambda}:{}) };
      // settings frozen at the click, in the format of Save file (frugalcast-job/1): Open file reads this file back as a job;
      // the two series are included when "Include my series" is ticked, as for Save file (2026-12-02, Cyril: the two saves must coincide)
      const j = $('jobData').checked ? { ...ran, learn: Array.from(job.train), forecast: Array.from(job.test) } : { ...ran };
      if (!$('jobData').checked) { delete j.variableInfo; delete j.dates; delete j.importProvenance; delete j.filledLearn; delete j.filledTest; delete j.fillRule; }
      const trimmed = result.prep?.learningTrimmed || 0, ntr = job.train.length - trimmed;
      return { format: 'frugalcast-results/2', tool: 'FrugalCast', url: SITE, cite: CITE, licence: 'Free for non-commercial use (PolyForm Noncommercial 1.0.0 / CC BY-NC 4.0). Please cite.',
        guide: 'Every field is described in API.md section 3; each model block "fitted" uses the symbols of the protocol (protocol#model-<id>) and is enough to recompute the forecasts outside FrugalCast (test/refit_outside.py).',
        settings: j, engineSettings: cfgH, modelWarnings:result.modelWarnings||[], diagnostics: plotTests(h), horizon: h.h, step: h.t.map(t => t + 1),
        issue: h.t.map(k => k + ntr - h.h), indexNote: 'issue = index t of the forecast issue time, counted from 0 over the learning values used followed by the test values; the target is t + horizon; step = position of the target in the test series (1 = first value)',
        observed: h.y, night: h.night || null, clippedMeasurements: result.clippedMeasurements || null, preparation: FX ? FX.preparation(result.prep, job.cfg, result.nonneg, result.solar) : null,
        models: Object.fromEntries(live(h).map(id => {
          const m = h.models[id];
          return [id, { name: E.MODELS[id].name, ...(m.boxcox?{boxcox:m.boxcox}:{}), forecast: m.pred, lower: m.lo, upper: m.hi, interval: m.interval, fitted: FX ? FX.describe(id, m, cfgH, E.MODELS) : null, intervals: FX ? FX.intervals(m, cfgH) : null, score: m.score, scoreAll: m.scoreAll, chosen: m.chosen, parameters: FrugalCastSettings.describe(id,m,job.cfg,E.MODELS), inputs: inputDetails(id, m), inputDetails: inputDetails(id, m), lambda: m.lambda ?? m.chosen?.['ridge λ (GCV)'] ?? m.chosen?.ridge, validationRmse: m.cvRmse, validationScale: m.cvDen, validationFolds: m.cvFolds, tried: m.tried }];
        })),
        solar: result.solar || null, cvValidation: h.cvValidation, persistence: h.persistence,
        skipped: result.skipped };
    }
    // provenance (2026-11-25): what is needed to check and repeat the run; computed in the browser, nothing is sent
    const sha256 = async text => { try { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); } catch (e) { return null; } };
    async function provenance(h) {
      let engine = null,boxcoxHash=null;
      try { engine = await sha256((await (await fetch(document.querySelector('script[src^="engine.js"]').src, { cache: 'force-cache' })).text()).replace(/\r\n?/g, '\n')); } catch (e) { /* offline copy */ }
      if(job.cfg.boxcox)try{boxcoxHash=await sha256((await(await fetch(document.querySelector('script[src^="boxcox.js"]').src,{cache:'force-cache'})).text()).replace(/\r\n?/g,'\n'));}catch(e){/* offline copy */}
      const ids = live(h), idx = h.scored || h.y.map((_, i) => i), err = id => idx.map(i => h.y[i] - h.models[id].pred[i]), wil = [];
      const sidx = E.spacedTargets(idx, h.h), errS = id => sidx.map(i => h.y[i] - h.models[id].pred[i]);
      for (let i = 0; i < ids.length; i++) for (let k = i + 1; k < ids.length; k++) { const w = E.wilcoxon(errS(ids[i]), errS(ids[k])); wil.push({ a: ids[i], b: ids[k], n: w.n, ties: w.zeros, medianDiff: w.medianDiff, z: w.z, p: w.p, exact: !!w.exact, better: w.better === 'a' ? ids[i] : w.better === 'b' ? ids[k] : null }); }
      return {
        created_utc: new Date().toISOString(), ...(job.cfg.boxcox?{boxcox:{source:'boxcox.js',sha256:boxcoxHash}}:{}), engine: { version: (/Version ([\d.]+)/.exec(CITE) || [])[1] || null, sha256: engine, note: 'SHA-256 of engine.js with LF line ends, as the local kit computes it' },
        inputs: { learning: { n: job.train.length, sha256: await sha256(job.train.join('\n')) }, forecast: { n: job.test.length, sha256: await sha256(job.test.join('\n')) }, note: 'SHA-256 of the values, one per line, as JavaScript writes numbers' },
        scoredTargets: idx.length, wilcoxon: { test: 'Wilcoxon signed-rank, paired, two-sided, on absolute errors of one scored target every h steps (errors that do not overlap); normal approximation with tie and continuity corrections from 20 nonzero pairs, exact p-value below; successive errors can still be correlated', targets: sidx.length, step: h.h, pairs: wil },
        reproduce: 'Same series (same SHA-256), same settings and same engine SHA-256 give the same numbers (random draws seeded, seed 42).',
        bibtex: [...new Set(['FrugalCast', 'Voyant2025Nice'].concat(...job.models.map(PAPERS_OF)))].map(k => (self.PRED_BIB || {})[k]).filter(Boolean).join('\n\n'),
      };
    }
    async function take(j, how) {
      via = how;
      try { apply(j); } catch (e) { via = null; fail(`The job could not be read: ${e.message}.`, 'Job not loaded'); return; }
      // never computed on arrival: the reader checks the series and settings, then clicks Run
      $('status').textContent = `${j.learn != null ? 'Settings and data' : 'Settings'} loaded from ${how}.${(j.armaMethod==='moments'||j.cfg?.armaMethod==='moments')?' moments retired in 1.5.1, HR direct used.':''} Check the series and the settings, then click Run.`;
      $('go').scrollIntoView({ behavior: 'smooth', block: 'center' }); try { $('go').focus({ preventScroll: true }); } catch (e) { /* old browser */ }
    }
    function citeBox() {
      if (asked) return; asked = true;
      const want = new Set(['FrugalCast', 'Voyant2025Nice'].concat(...job.models.map(PAPERS_OF)));
      const bib = [...want].map(k => (self.PRED_BIB || {})[k]).filter(Boolean).join('\n\n') + '\n';
      $('citeTxt').textContent = CITE;
      $('citeCopy').onclick = async () => { try { await navigator.clipboard.writeText(CITE); $('citeCopy').textContent = '✓ Copied'; } catch { $('citeCopy').textContent = 'Select and copy'; } };
      $('citeBib').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bib], { type: 'application/x-bibtex' })); a.download = 'frugalcast-references.bib'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
      $('citeN').textContent = want.size;
      try { $('citeDlg').showModal(); } catch (e) { $('citeDlg').setAttribute('open', ''); }
    }
    $('citeOk').addEventListener('click', () => $('citeDlg').close());

    // routes in
    async function fromHash() {
      const m = /[#&]job=([^&]+)/.exec(location.hash); if (!m) return;
      try { await take(await unpack(m[1]), 'a link'); } catch (e) { fail(`The job in the link could not be read: ${e.message}.`, 'Job not loaded'); }
    }
    fromHash();
    window.addEventListener('hashchange', fromHash);
    async function readFile(file) {
      try { const o = JSON.parse(await file.text()); await take(/^frugalcast-results\//.test(o.format || '') && o.settings ? o.settings : o, file.name); } catch (e) { fail(`${file.name}: ${e.message}.`, 'Job not loaded'); }
    }
    $('jobFile').addEventListener('change', async e => {
      const file = e.target.files[0]; if (!file) return;
      $('status').textContent = `Reading ${file.name}…`;
      $('go').disabled = true;
      try { await readFile(file); }
      finally { e.target.value = ''; $('go').disabled = false; }
    });
    $('jobLoad').addEventListener('click', () => $('jobFile').click());
    document.addEventListener('dragover', e => { if ([...e.dataTransfer.items].some(i => i.kind === 'file')) { e.preventDefault(); document.body.classList.add('dropping'); } });
    document.addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
    document.addEventListener('drop', e => {
      document.body.classList.remove('dropping');
      const f = [...e.dataTransfer.files].find(x => /\.json$/i.test(x.name)); if (!f) return; e.preventDefault(); readFile(f);
    });

    // routes out
    // settings only by default; the series only when "Include my series" is ticked
    const outJob = () => { const j = current(); if (!$('jobData').checked) { delete j.learn; delete j.forecast; delete j.label; delete j.variableInfo; delete j.dates; delete j.importProvenance; delete j.filledLearn; delete j.filledTest; delete j.fillRule; return j; } return j.learn.length ? j : null; };
    $('jobShare').addEventListener('click', async () => {
      const j = outJob(); if (!j) return fail('Paste or load the series first, or untick "Include my series".');
      const link = location.origin + location.pathname + '#job=' + await pack(j);
      try { await navigator.clipboard.writeText(link); $('status').textContent = `✓ Link copied (${link.length < 2000 ? link.length + ' characters' : (link.length / 1000).toFixed(0) + ' k characters'}). It holds the settings${j.learn ? ' and the series' : ' only (no data)'}; opening it fills the page, and the bench runs in the reader's browser when they click Run.`; }
      catch { $('status').textContent = 'The browser refused the copy.'; }
    });
    $('jobSave').addEventListener('click', () => {
      const j = outJob(); if (!j) return fail('Paste or load the series first, or untick "Include my series".');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(j, null, 1)], { type: 'application/json' })); a.download = j.learn ? 'frugalcast-settings-and-data.json' : 'frugalcast-settings.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    $('resJson').addEventListener('click', async () => {
      const out = results(); out.provenance = await provenance(H());
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(out, (_, v) => v === Infinity ? 'Infinity' : v === -Infinity ? '-Infinity' : v)], { type: 'application/json' })); a.download = `frugalcast_results_h${H().h}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    return {
      done() { if (!via) return; citeBox(); via = null; },
      error() { via = null; },
      snapshot() { const { learn, forecast, ...settings } = current(); return settings; },
      pack, unpack,
    };
  })();
  self.FrugalCast = { pack: API.pack, unpack: API.unpack };

  let rz; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => result && (drawSeries(), drawDx()), 150); });
  // video tour, hosted on YouTube: a local thumbnail (21 kB) stays hidden until an id is set; nothing is loaded from YouTube before the click
  const YT_ID = 'GGKfmyKVib8' || (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).get('yt')) || '';
  if (YT_ID) {
    const fig = $('video'), play = () => {
      if (fig.querySelector('iframe')) return;
      $('vidBox').innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${YT_ID}?autoplay=1&rel=0&cc_load_policy=1&hl=en" title="FrugalCast: a guided tour" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
    };
    fig.hidden = false; fig.closest('.hero').classList.add('has-video');
    $('vidYT').href = `https://www.youtube.com/watch?v=${YT_ID}`;
    $('vidPlay').addEventListener('click', play);
    document.querySelectorAll('.vidOpen').forEach(a => { a.hidden = false; a.addEventListener('click', e => { e.preventDefault(); fig.scrollIntoView({ behavior: 'smooth', block: 'center' }); play(); }); });
  }
  syncPeriod(); syncSearch(); syncLevels();
})();
