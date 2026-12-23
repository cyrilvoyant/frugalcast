/* FrugalCast-FM in JavaScript: a line-by-line port of frugalcast_fm.py (release package), which repeats the
   MATLAB code of the paper (fm_lot.m, fm_entrees.m, fm_descripteurs.m, fm_evaluer.m, isotone.m).
   Frugal foundation model, pretrained: nothing is fitted on the user's series. Input: the last 96 values and the scale s1.
   Output: for each horizon h = 1..24, a 101-class CDF on the support s * zsort, its quantiles and its median.
   Sums follow NumPy's pairwise summation so that the inputs match the reference before single-precision rounding. */
(function (root) {
  'use strict';
  const N_PAST = 96, N_HORIZONS = 24, N_ANALOGUE = 24, PATTERN = 6, N_HIDDEN = 2000, N_IN = 160, K = 101;
  const FLOOR = 0.05, BLOCK = 4, N_LAST = 12;

  // NumPy pairwise_sum for one contiguous row (n <= 128 here: 8 accumulators, then the remainder).
  function npsum(a, i0, n) {
    if (n < 8) { let r = 0; for (let i = 0; i < n; i++) r += a[i0 + i]; return r; }
    const r = [a[i0], a[i0 + 1], a[i0 + 2], a[i0 + 3], a[i0 + 4], a[i0 + 5], a[i0 + 6], a[i0 + 7]];
    let i = 8;
    for (; i < n - (n % 8); i += 8) for (let j = 0; j < 8; j++) r[j] += a[i0 + i + j];
    let res = ((r[0] + r[1]) + (r[2] + r[3])) + ((r[4] + r[5]) + (r[6] + r[7]));
    for (; i < n; i++) res += a[i0 + i];
    return res;
  }
  const sum = a => npsum(a, 0, a.length);
  const mean = a => sum(a) / a.length;
  const roundHalfAway = x => Math.floor(x + 0.5);

  // np.quantile(..., method="hazen") for one row
  function hazen(x, qs) {
    const s = Float64Array.from(x).sort(), n = s.length;
    return qs.map(q => {
      let v = n * q + (0.5 + q * (1 - 0.5 - 0.5)) - 1;
      let p = Math.floor(v); const g = v - p;
      let lo = Math.min(Math.max(p, 0), n - 1), hi = Math.min(Math.max(p + 1, 0), n - 1);
      if (v < 0) { lo = hi = 0; } else if (v >= n - 1) { lo = hi = n - 1; }
      const a = s[lo], b = s[hi], d = b - a;
      return g >= 0.5 ? b - d * (1 - g) : a + d * g;
    });
  }

  // two dominant FFT harmonics k = 1..n/2, and the complex coefficients F[k].
  // 2.0 tie rule (Codex D0, adopted by Cyril 2026-12-20): powers within tau of the best remaining one count as
  // tied and the smallest k (longest cycle) is taken; a picked component with power <= tau gets a zero coefficient.
  // tau = max(1e-9 * Pmax, (1e-9 * n * max|x|)^2), x = the scaled window. The same in MATLAB, NumPy and here,
  // whatever the rounding of each FFT.
  function harmonics(xc, levelScale) {
    const n = xc.length, re = new Float64Array(n / 2 + 1), im = new Float64Array(n / 2 + 1);
    for (let k = 1; k <= n / 2; k++) {
      let r = 0, m = 0;
      for (let t = 0; t < n; t++) { const w = -2 * Math.PI * k * t / n; r += xc[t] * Math.cos(w); m += xc[t] * Math.sin(w); }
      re[k] = r; im[k] = m;
    }
    const P = []; for (let k = 1; k <= n / 2; k++) P.push([-(Math.hypot(re[k], im[k]) ** 2), k]);
    P.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const tolerance = Math.max(Math.max(...P.map(pair => -pair[0])) * 1e-9, (1e-9 * n * levelScale) ** 2);
    for (let pick = 0; pick < 2; pick++) {
      const best = Math.min(...P.slice(pick).map(pair => pair[0]));
      let selected = -1;
      for (let j = pick; j < P.length; j++) if (P[j][0] <= best + tolerance && (selected < 0 || P[j][1] < P[selected][1])) selected = j;
      [P[pick], P[selected]] = [P[selected], P[pick]];
      if (-P[pick][0] <= tolerance) { const k = P[pick][1]; re[k] = 0; im[k] = 0; }
    }
    return { k12: [P[0][1], P[1][1]], re, im };
  }

  function descriptors(xn) {
    const n = xn.length, out = [];
    let mu = mean(xn); if (mu === 0) mu = 1;
    const m0 = mean(xn), xc = xn.map(v => v - m0);
    const { k12, re, im } = harmonics(xc, Math.max(...xn.map(Math.abs)));
    for (let j = 0; j < 2; j++) {                                        // F
      const k = k12[j], a = 2 * Math.PI * k * (n - 1) / n + Math.atan2(im[k], re[k]);
      out.push(1 / k, 2 * Math.hypot(re[k], im[k]) / n / Math.abs(mu), Math.cos(a), Math.sin(a));
    }
    const fin = []; for (let f = PATTERN; f <= n - N_ANALOGUE; f++) fin.push(f);   // T, U
    const D = fin.map(f => { const d = new Float64Array(PATTERN); for (let i = 0; i < PATTERN; i++) d[i] = (xn[f - PATTERN + i] - xn[n - PATTERN + i]) ** 2; return Math.sqrt(npsum(d, 0, PATTERN)); });
    for (const g of ['T', 'U']) {
      const D2 = D.map(d => d ** 2), srt = Float64Array.from(D2).sort();
      let tau = srt.length % 2 ? srt[(srt.length - 1) / 2] : (srt[srt.length / 2 - 1] + srt[srt.length / 2]) / 2;
      if (tau <= 0) tau = 1;
      const sc = D2.map((d, j) => -d / tau - (g === 'U' ? (n - fin[j]) / 24 : 0));
      const mx = Math.max(...sc), e = Float64Array.from(sc, v => Math.exp(v - mx)), se = sum(e), w = e.map(v => v / se);
      const att = new Float64Array(N_ANALOGUE);
      fin.forEach((f, j) => { for (let i = 0; i < N_ANALOGUE; i++) att[i] = att[i] + w[j] * xn[f + i]; });
      const ent = -sum(w.map(v => v * Math.log(Math.max(v, 2.2250738585072014e-308)))) / Math.log(fin.length);
      out.push(...att, ent);
    }
    const v = new Float64Array(n - 2); for (let i = 1; i < n - 1; i++) v[i - 1] = Math.abs(xn[i] - (xn[i - 1] + xn[i + 1]) / 2);
    out.push(mean(v), mean(v.subarray(v.length - 23)));                       // V
    const mx = Math.max(...xn);                                               // S
    let m2 = mean(xc.map(u => u ** 2)); if (m2 === 0) m2 = 1;
    const sk = mean(xc.map(u => u ** 3)) / m2 ** 1.5, ku = mean(xc.map(u => u ** 4)) / m2 ** 2 - 3;
    const sdv = Math.sqrt(sum(xc.map(u => u * u)) / (n - 1));
    out.push(sdv, sk, ku, Math.min(...xn), mx, mean(xn.map(u => +(u <= 0.01 * mx))));
    let den = sum(xc.map(u => u ** 2)); if (den === 0) den = 1;               // R
    const lagProd = L => { const p = new Float64Array(n - L); for (let i = 0; i < n - L; i++) p[i] = xc[L + i] * xc[i]; return sum(p); };
    const r1 = lagProd(1) / den, lag = roundHalfAway(n / k12[0]), rp = lag >= n ? 0 : lagProd(lag) / den;
    const t = [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5], last = xn.slice(n - 6), ml = mean(last);
    let dot = 0; for (let i = 0; i < 6; i++) dot += (last[i] - ml) * t[i];
    out.push(r1, rp, dot / 17.5);
    const Pd = Math.min(Math.max(roundHalfAway(n / k12[0]), 1), n - 1);       // C
    for (let h = 1; h <= 24; h++) out.push(xn[n - Pd + ((h - 1) % Pd)]);
    out.push(xn[n - 1] - xn[n - Pd - 1]);
    out.push(...hazen(xn, [0.1, 0.25, 0.5, 0.75, 0.9]));                     // Q
    return out;
  }

  /* x: 96 finite values (oldest first), s1: a-priori scale. Returns the 160 inputs (rounded to single precision) and s. */
  function features(x, s1) {
    if (x.length !== N_PAST || !Array.prototype.every.call(x, Number.isFinite)) throw new Error('FrugalCast-FM needs 96 finite values');
    let s = Math.max(Math.max(...x), FLOOR * s1); if (s <= 0) s = 1;
    const xn = Float64Array.from(x, v => v / s), J = N_PAST / BLOCK, m = [], d = [];
    for (let j = 0; j < J; j++) {
      m.push(npsum(xn, j * BLOCK, BLOCK) / BLOCK);
      const e = xn[j * BLOCK + BLOCK - 1], e0 = j ? xn[j * BLOCK - 1] : xn[0];
      d.push(e - e0);
    }
    const v = [...m, ...d, ...xn.slice(N_PAST - N_LAST), ...descriptors(xn), x[N_PAST - 1] / s];
    if (v.length !== N_IN) throw new Error('FrugalCast-FM: ' + v.length + ' inputs instead of 160');
    return { v: Float64Array.from(v, Math.fround), s };
  }

  // weights: core (W 2000x160, b, mu, sd, support, order 1-based) and B (2000 x 2424, row-major), all float64 LE
  function model(core, B) {
    const c = new Float64Array(core), o = [0];
    const take = len => c.subarray(o[0], (o[0] += len));
    const W = take(N_HIDDEN * N_IN), b = take(N_HIDDEN), mu = take(N_IN), sd = take(N_IN), support = take(K);
    const order = Int32Array.from(take(K), v => v - 1);
    if (o[0] !== c.length || B.length !== N_HIDDEN * N_HORIZONS * K) throw new Error('FrugalCast-FM: unexpected weight sizes');
    return { W, b, mu, sd, support, order, B };
  }

  function hidden(M, v) {
    const z = new Float64Array(N_IN); for (let i = 0; i < N_IN; i++) z[i] = (v[i] - M.mu[i]) / M.sd[i];
    const H = new Float64Array(N_HIDDEN);
    for (let r = 0; r < N_HIDDEN; r++) { let a = 0; const o = r * N_IN; for (let i = 0; i < N_IN; i++) a += z[i] * M.W[o + i]; H[r] = Math.tanh(a + M.b[r]); }
    return H;
  }

  // isotone.m: least-squares isotonic projection (min-max formula), then clipping to [0, 1]
  function isotone(F) {
    const C = new Float64Array(K + 1); for (let k = 0; k < K; k++) C[k + 1] = C[k] + F[k];
    const f = new Float64Array(K).fill(Infinity);
    for (let k = 0; k < K; k++) { let run = -Infinity; for (let j = 0; j <= k; j++) { run = Math.max(run, (C[k + 1] - C[j]) / (k - j + 1)); f[j] = Math.min(f[j], run); } }
    return f.map(v => Math.min(Math.max(v, 0), 1));
  }

  // CDF of horizon h (1..24) from the hidden layer H
  function cdf(M, H, h) {
    const S = new Float64Array(K), base = (h - 1) * K, stride = N_HORIZONS * K;
    for (let r = 0; r < N_HIDDEN; r++) { const hr = H[r], o = r * stride + base; for (let k = 0; k < K; k++) S[k] += hr * M.B[o + M.order[k]]; }
    const Fh = isotone(S); Fh[K - 1] = 1;
    const F = new Float64Array(K); let acc = 0, prev = 0;
    for (let k = 0; k < K; k++) { acc += Fh[k] - prev; prev = Fh[k]; F[k] = acc; }
    return F;
  }

  // smallest support value whose cumulative probability reaches a
  function quantile(F, s, M, a) {
    let k = 0; while (k < K && !(F[k] >= a - 1e-12)) k++;
    if (k === K) k = 0;
    return s * M.support[k];
  }

  const api = { N_PAST, N_HORIZONS, K, features, model, hidden, cdf, quantile, isotone };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.FrugalCastFM = api;
})(typeof self !== 'undefined' ? self : this);
