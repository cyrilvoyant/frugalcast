(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FrugalCastFilters = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function input(train, M, h) {
    if (!train || !Number.isSafeInteger(train.length) || train.length < 1) throw new TypeError('Learning series: a nonempty numeric array is required.');
    if (!Number.isInteger(M) || M < 1 || M > 500) throw new RangeError('Candidate lag pool M must be an integer from 1 to 500.');
    if (!Number.isInteger(h) || h < 1) throw new RangeError('Horizon h must be a positive integer.');
    for (let i = 0; i < train.length; i++) if (typeof train[i] !== 'number' || !Number.isFinite(train[i])) throw new TypeError('Learning value ' + (i + 1) + ' must be a finite number.');
    const n = train.length - M - h + 1;
    if (n < 2) throw new RangeError('Not enough learning values for pool M=' + M + ', horizon h=' + h + ': at least two aligned rows are required.');
    return { N: train.length, M, h, n, firstIssue: M - 1, lastIssue: train.length - h - 1 };
  }

  function rankResult(method, data, entries, extra) {
    const ranking = entries.slice().sort((a, b) => b.score - a.score || a.lag - b.lag);
    return Object.assign({ method, M: data.M, h: data.h, n: data.n,
      firstIssue: data.firstIssue, lastIssue: data.lastIssue,
      alignment: 'lag k = S(t-k+1), target = S(t+h); common learning-only rows',
      scores: entries.map(x => x.score), ranking }, extra);
  }

  // One common equal-width binning of the entire learning series. Sturges uses
  // the number n of ALIGNED learning pairs, not test length or a chosen p.
  // This is a documented implementation choice; the IJETP paper does not fix bins.
  function rankMI(train, M, h) {
    const data = input(train, M, h), { N, n, firstIssue, lastIssue } = data;
    const requestedBins = Math.ceil(1 + Math.log2(n));
    let min = Infinity, max = -Infinity;
    for (let i = 0; i < N; i++) { min = Math.min(min, train[i]); max = Math.max(max, train[i]); }
    const bins = min === max ? 1 : requestedBins, codes = new Uint16Array(N), span = max - min;
    if (!Number.isFinite(span)) throw new RangeError('Learning range is too large for finite equal-width histogram bins.');
    if (bins > 1) for (let i = 0; i < N; i++) codes[i] = Math.min(bins - 1, Math.floor(((train[i] - min) / span) * bins));
    const countY = new Uint32Array(bins), countX = new Uint32Array(bins), joint = new Uint32Array(bins * bins);
    for (let t = firstIssue; t <= lastIssue; t++) countY[codes[t + h]]++;
    const entropy = counts => { let value = 0; for (const c of counts) if (c) { const p = c / n; value -= p * Math.log2(p); } return value; };
    const hy = entropy(countY), entries = [];
    for (let lag = 1; lag <= M; lag++) {
      countX.fill(0); joint.fill(0);
      for (let t = firstIssue; t <= lastIssue; t++) { const x = codes[t - lag + 1], y = codes[t + h]; countX[x]++; joint[x * bins + y]++; }
      let mi = 0;
      for (let x = 0; x < bins; x++) if (countX[x]) for (let y = 0; y < bins; y++) {
        const c = joint[x * bins + y];
        if (c) mi += (c / n) * Math.log2((c * n) / (countX[x] * countY[y]));
      }
      // Negative MI at roundoff level has no statistical meaning.
      if (mi < 0 && mi >= -64 * Number.EPSILON) mi = 0;
      if (mi < 0 || !Number.isFinite(mi)) throw new Error('Histogram mutual information became invalid.');
      const hx = entropy(countX);
      entries.push({ lag, score: mi, mi, nmi: hx > 0 ? mi / hx : 0, entropyX: hx, entropyY: hy });
    }
    return rankResult('mi', data, entries, { bins, requestedBins, binRule: 'Sturges: ceil(1 + log2(aligned learning rows))',
      binEdges: { min, max, equalWidth: true, sharedAcrossLagsAndTarget: true }, logBase: 2,
      normalization: 'nMI = MI(Xlag,Ytarget) / H(Xlag); 0 by convention if H(Xlag)=0',
      scope: 'entire learning series, once per horizon; validation folds are not independent of this ranking',
      notes: bins === 1 ? ['The learning series is constant; every MI is 0. Ties keep smaller lags first.'] : [] });
  }

  // Exact finite-window covariance, not a stationary Toeplitz approximation:
  // products are accumulated by displacement, and each lag pair uses its own
  // shifted prefix interval. Complexity O(N*(M+h) + M^2), memory O(N+M^2).
  function commonGram(train, M, h) {
    const data = input(train, M, h), { N, n, firstIssue: a, lastIssue: b } = data;
    if (n <= M + 1) throw new RangeError('PACF needs more aligned rows than predictors plus intercept.');
    let sum = 0, correction = 0, magnitude = 0;
    for (let i = 0; i < N; i++) magnitude = Math.max(magnitude, Math.abs(train[i]));
    magnitude = magnitude || 1;
    for (let i = 0; i < N; i++) { const y = train[i] / magnitude - correction, next = sum + y; correction = (next - sum) - y; sum = next; }
    const normalizedMean = sum / N, center = normalizedMean * magnitude;
    let spread = 0;
    for (let i = 0; i < N; i++) spread = Math.max(spread, Math.abs(train[i] - center));
    // Preserve subtraction accuracy for large offsets with small spread; use a
    // bounded representation only when opposite extreme signs overflow a delta.
    const z = Number.isFinite(spread)
      ? Float64Array.from(train, v => (v - center) / (spread || 1))
      : Float64Array.from(train, v => v / magnitude - normalizedMean);
    const pref = new Float64Array(N + 1);
    sum = 0; correction = 0;
    for (let i = 0; i < N; i++) { const y = z[i] - correction, next = sum + y; correction = (next - sum) - y; sum = next; pref[i + 1] = sum; }
    const d = M + 1, raw = new Float64Array(d * d), means = new Float64Array(d), ranges = [];
    ranges.push([a + h, b + h]);
    for (let lag = 1; lag <= M; lag++) ranges.push([a - lag + 1, b - lag + 1]);
    for (let col = 0; col < d; col++) means[col] = (pref[ranges[col][1] + 1] - pref[ranges[col][0]]) / n;
    const products = new Float64Array(N + 1);
    for (let delta = 0; delta < M + h; delta++) {
      products.fill(0); sum = 0; correction = 0;
      for (let u = delta; u < N; u++) {
        const y = z[u] * z[u - delta] - correction, next = sum + y; correction = (next - sum) - y; sum = next; products[u + 1] = sum;
      }
      const interval = (from, to) => products[to + 1] - products[from];
      if (delta === 0) for (let col = 0; col < d; col++) raw[col * d + col] = interval(...ranges[col]);
      if (delta > 0 && delta < M) for (let i = 1; i + delta <= M; i++) { const j = i + delta, v = interval(a - i + 1, b - i + 1); raw[i * d + j] = raw[j * d + i] = v; }
      const lag = delta - h + 1;
      if (lag >= 1 && lag <= M) { const v = interval(a + h, b + h); raw[lag] = raw[lag * d] = v; }
    }
    const cov = new Float64Array(d * d), sd = new Float64Array(d), corr = new Float64Array(d * d);
    for (let i = 0; i < d; i++) for (let j = 0; j < d; j++) cov[i * d + j] = raw[i * d + j] / n - means[i] * means[j];
    for (let i = 0; i < d; i++) sd[i] = Math.sqrt(Math.max(0, cov[i * d + i]));
    for (let i = 0; i < d; i++) for (let j = 0; j < d; j++) corr[i * d + j] = sd[i] && sd[j] ? cov[i * d + j] / (sd[i] * sd[j]) : 0;
    return { ...data, corr, sd, dimension: d, centeredSeries: z, means };
  }

  function rankPACFCholesky(train, M, h) {
    const gram = commonGram(train, M, h), { corr: G, sd, dimension: d } = gram;
    const L = new Float64Array(M * M), projectedY = new Float64Array(M), entries = [], notes = [];
    const tol = 64 * Number.EPSILON * Math.max(1, M), targetVariance = sd[0] > 0 ? 1 : 0;
    let explained = 0;
    for (let j = 0; j < M; j++) {
      // Adding controls cannot restore target variance once it is explained.
      // Do not continue factorizing a rank-deficient predictor Gram merely to
      // report undefined correlations; that would amplify roundoff needlessly.
      if (targetVariance - explained <= tol) {
        entries.push({ lag: j + 1, score: 0, pacf: 0, valid: false, olsCoefficient: 0,
          reason: 'target-conditional-variance-zero' });
        notes.push('Lag ' + (j + 1) + ': target conditional variance is zero or below numerical tolerance; score 0 by convention.');
        continue;
      }
      let diagonal = G[(j + 1) * d + j + 1];
      for (let k = 0; k < j; k++) {
        let numerator = G[(j + 1) * d + k + 1];
        for (let m = 0; m < k; m++) numerator -= L[j * M + m] * L[k * M + m];
        const pivot = L[k * M + k], v = pivot > 0 ? numerator / pivot : 0;
        L[j * M + k] = v; diagonal -= v * v;
      }
      if (diagonal < -tol) throw new Error('PACF Gram matrix lost positive semidefiniteness at lag ' + (j + 1) + '.');
      // Correlations of tiny residuals lose relative accuracy when obtained by
      // subtracting nearly equal Gram terms. Recompute from the row vectors.
      if (diagonal > tol && diagonal < 1e-6 || targetVariance - explained > tol && targetVariance - explained < 1e-6) {
        throw new Error('PACF Cholesky conditioning below the stable residual-correlation threshold at lag ' + (j + 1) + '.');
      }
      const pivot = diagonal > tol ? Math.sqrt(diagonal) : 0; L[j * M + j] = pivot;
      let covariance = G[j + 1];
      for (let k = 0; k < j; k++) covariance -= L[j * M + k] * projectedY[k];
      const remainingY = targetVariance - explained;
      const valid = pivot > 0 && remainingY > tol;
      const value = valid ? covariance / (pivot * Math.sqrt(remainingY)) : 0;
      if (!Number.isFinite(value) || Math.abs(value) > 1 + 10 * tol) throw new Error('PACF is outside its numerical correlation bounds at lag ' + (j + 1) + '.');
      projectedY[j] = pivot > 0 ? covariance / pivot : 0; explained += projectedY[j] ** 2;
      const pacf = Math.max(-1, Math.min(1, value));
      const olsCoefficient = pivot > 0 && sd[j + 1] > 0 ? projectedY[j] / pivot * sd[0] / sd[j + 1] : 0;
      entries.push({ lag: j + 1, score: Math.abs(pacf), pacf, valid, olsCoefficient });
      if (!valid) notes.push('Lag ' + (j + 1) + ': conditional variance is zero or below numerical tolerance; score 0 by convention.');
    }
    return rankResult('pacf', gram, entries, { notes, algorithm: 'cholesky', choleskyTolerance: tol, conditioningThreshold: 1e-6, regularization: 'none',
      definition: 'corr(Ytarget, Xlag | Xlag1,...,Xlag(k-1)) on common centered learning rows',
      olsNote: 'olsCoefficient is diagnostic; statsmodels PACF OLS reports a regression coefficient on a different finite-sample convention, not necessarily this partial correlation.' });
  }

  function rankPACFQR(train, M, h, fallbackReason) {
    const gram = commonGram(train, M, h), { n, firstIssue, lastIssue, centeredSeries: z, means } = gram;
    const tol = 64 * Number.EPSILON * Math.max(1, M), basis = [], entries = [], notes = [];
    const dot = (a, b) => { let s = 0, c = 0; for (let i = 0; i < n; i++) { const y = a[i] * b[i] - c, next = s + y; c = (next - s) - y; s = next; } return s; };
    const column = lag => {
      const values = new Float64Array(n);
      for (let t = firstIssue, i = 0; t <= lastIssue; t++, i++) values[i] = z[lag ? t - lag + 1 : t + h] - means[lag];
      const norm = Math.sqrt(Math.max(0, dot(values, values)));
      if (norm > 0) for (let i = 0; i < n; i++) values[i] /= norm;
      return { values, norm };
    };
    const target = column(0), residualY = target.values.slice();
    for (let lag = 1; lag <= M; lag++) {
      const yVariance = dot(residualY, residualY), x = column(lag), residualX = x.values;
      if (!(yVariance > tol) || !(x.norm > 0)) {
        entries.push({ lag, score: 0, pacf: 0, valid: false, olsCoefficient: 0, reason: !(yVariance > tol) ? 'target-conditional-variance-zero' : 'constant-predictor' });
        continue;
      }
      // Two orthogonalization passes avoid cancellation in nearly deterministic
      // periodic series. Zero residual columns add no direction to the span.
      for (let pass = 0; pass < 2; pass++) for (const q of basis) { const a = dot(q, residualX); for (let i = 0; i < n; i++) residualX[i] -= a * q[i]; }
      const xVariance = dot(residualX, residualX);
      if (!(xVariance > tol)) { entries.push({ lag, score: 0, pacf: 0, valid: false, olsCoefficient: 0, reason: 'predictor-conditional-variance-zero' }); continue; }
      const covariance = dot(residualX, residualY), raw = covariance / Math.sqrt(xVariance * yVariance);
      if (!Number.isFinite(raw) || Math.abs(raw) > 1 + 10 * tol) throw new Error('Reorthogonalized PACF is outside its numerical correlation bounds at lag ' + lag + '.');
      const pacf = Math.max(-1, Math.min(1, raw));
      entries.push({ lag, score: Math.abs(pacf), pacf, valid: true, olsCoefficient: covariance / xVariance * target.norm / x.norm });
      const norm = Math.sqrt(xVariance); for (let i = 0; i < n; i++) residualX[i] /= norm;
      basis.push(residualX);
      for (let pass = 0; pass < 2; pass++) for (const q of basis) { const a = dot(q, residualY); for (let i = 0; i < n; i++) residualY[i] -= a * q[i]; }
    }
    const undefinedCount = entries.filter(x => !x.valid).length;
    if (undefinedCount) notes.push(undefinedCount + ' lag(s) have numerically zero conditional variance; score 0 by convention.');
    return rankResult('pacf', gram, entries, { algorithm: 'reorthogonalized-QR-fallback', fallbackReason, conditioningRank: basis.length,
      choleskyTolerance: tol, conditioningThreshold: 1e-6, regularization: 'none', notes,
      definition: 'corr(Ytarget, Xlag | Xlag1,...,Xlag(k-1)) on common centered learning rows',
      olsNote: 'OLS coefficient diagnostic on the same rows; undefined conditional correlations are marked explicitly.' });
  }

  function rankPACF(train, M, h) {
    try { return rankPACFCholesky(train, M, h); }
    catch (error) {
      if (!/^PACF (Gram matrix lost positive semidefiniteness|is outside its numerical correlation bounds|Cholesky conditioning below)/.test(error.message)) throw error;
      return rankPACFQR(train, M, h, error.message);
    }
  }

  function keepLags(result, percent) {
    if (!result || !Array.isArray(result.ranking) || !Number.isInteger(result.M) || result.ranking.length !== result.M) throw new TypeError('A complete filter ranking is required.');
    if (typeof percent !== 'number' || !Number.isFinite(percent) || percent < 1 || percent > 100) throw new RangeError('Percentage kept must be between 1 and 100.');
    return result.ranking.slice(0, Math.max(1, Math.round(percent * result.M / 100))).map(x => x.lag).sort((a, b) => a - b);
  }
  return { rankMI, rankPACF, keepLags, commonGram };
});
