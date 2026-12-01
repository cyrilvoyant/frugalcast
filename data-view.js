/* FrugalCast: distribution of the learning and test values (Data plot).
   moments: mean, sample standard deviation (n - 1), skewness g1 = m3 / m2^1.5 and kurtosis b2 = m4 / m2^2
   (moment estimators, normal law: g1 = 0, b2 = 3; the same moments as the Jarque-Bera test under the error histogram).
   kde: Gaussian kernel, Silverman's rule of thumb h = 0.9 min(sd, IQR / 1.34) n^(-1/5)
   (Silverman, Density Estimation for Statistics and Data Analysis, 1986, Eq. 3.31). */
(function (root) {
  'use strict';
  function finite(values) { return Array.from(values || []).filter(Number.isFinite); }
  function moments(values) {
    const x = finite(values), n = x.length;
    if (!n) return { n: 0, mean: NaN, sd: NaN, skewness: NaN, kurtosis: NaN };
    // computed on x / a, a = max |x|, then rescaled: same values, no overflow for very large or very small series
    let a = 0; for (const v of x) a = Math.max(a, Math.abs(v)); if (!(a > 0) || !Number.isFinite(a)) a = 1;
    let s = 0; for (const v of x) s += v / a; const mu = s / n;
    let m2 = 0, m3 = 0, m4 = 0;
    for (const v of x) { const d = v / a - mu, d2 = d * d; m2 += d2; m3 += d2 * d; m4 += d2 * d2; }
    const sd = n > 1 ? a * Math.sqrt(m2 / (n - 1)) : NaN;
    m2 /= n; m3 /= n; m4 /= n;
    return { n, mean: a * mu, sd, skewness: m2 > 0 ? m3 / Math.pow(m2, 1.5) : NaN, kurtosis: m2 > 0 ? m4 / (m2 * m2) : NaN };
  }
  function quantile(sorted, p) { // linear interpolation between order statistics (numpy default)
    const i = (sorted.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
  }
  function bandwidth(values) {
    const x = finite(values).sort((a, b) => a - b), n = x.length;
    if (n < 2) return NaN;
    const sd = moments(x).sd, iqr = quantile(x, 0.75) - quantile(x, 0.25);
    const spread = iqr > 0 ? Math.min(sd, iqr / 1.34) : sd;
    return spread > 0 ? 0.9 * spread * Math.pow(n, -0.2) : NaN;
  }
  function kde(values, grid, h) {
    const x = finite(values), n = x.length, bw = h || bandwidth(x), c = 1 / (n * bw * Math.sqrt(2 * Math.PI));
    if (!n || !(bw > 0)) return grid.map(() => 0);
    const sorted = x.slice().sort((a, b) => a - b), reach = 8 * bw; // terms beyond 8 bandwidths are below 1e-14
    return grid.map(g => {
      let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m] < g - reach) lo = m + 1; else hi = m; }
      let s = 0; for (let i = lo; i < n && sorted[i] <= g + reach; i++) { const u = (g - sorted[i]) / bw; s += Math.exp(-0.5 * u * u); }
      return s * c;
    });
  }
  const api = { moments, bandwidth, kde };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.FrugalCastData = api;
})(typeof self !== 'undefined' ? self : this);
