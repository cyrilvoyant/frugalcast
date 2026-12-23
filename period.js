/* Automatic period and forecastability (2.0.0). Learning series only, after its preparation.
   Equations and tests: /protocol#period-search and /protocol#forecastability. No forecast is computed here. */
(function (root) {
  'use strict';
  const KEEP = 0.4;                                    // smallest repetition, or height of the year line, that is kept
  const HALF = 0.5;                                    // year and half-year lines together
  const CALENDAR = [7, 12, 24, 48, 52, 96, 144, 288, 365, 1440];
  const SMALL = 0.1;                                   // a cycle whose repeated variance is below 10 % of the largest is not the main one
  const LEVELS = [0.2, 0.6];                           // forecastability: hard, intermediate, easy

  const mean = v => v.reduce((a, b) => a + b, 0) / v.length;
  const variance = v => { const m = mean(v); return mean(v.map(u => (u - m) ** 2)); };
  // Scale by a power of two only when squaring the values would lose precision.
  // Removing the offset first also protects the moving sum of nearly constant levels.
  function scaled(x) {
    let lo = Infinity, hi = -Infinity;
    for (const v of x) { if (!Number.isFinite(v)) return null; lo = Math.min(lo, v); hi = Math.max(hi, v); }
    if (!(hi > lo)) return null;
    const a = Math.max(Math.abs(lo), Math.abs(hi));
    if (a > 1e65 || a < 1e-65) {
      const unit = 2 ** Math.min(1023, Math.floor(Math.log2(a)));
      return Array.from(x, v => v / unit);
    }
    return hi - lo < 1e-5 * a ? Array.from(x, v => v - lo) : x;
  }
  function correlation(a, b) {
    const ma = mean(a), mb = mean(b); let ab = 0, aa = 0, bb = 0;
    for (let i = 0; i < a.length; i++) { const u = a[i] - ma, v = b[i] - mb; ab += u * v; aa += u * u; bb += v * v; }
    return aa > 0 && bb > 0 ? Math.max(-1, Math.min(1, ab / Math.sqrt(aa) / Math.sqrt(bb))) : NaN;
  }

  // The series minus its centred moving average over T steps: the trend and the slower cycles go.
  function withoutTrend(x, T) {
    const n = x.length, sum = new Float64Array(n + 1), half = Math.floor(T / 2), z = [];
    for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + x[i];
    const m = i => (sum[i + T] - sum[i]) / T;
    for (let t = half; t < n - half; t++) z.push(x[t] - (T % 2 ? m(t - half) : (m(t - half) + m(t - half + 1)) / 2));
    return z;
  }
  // Repetition r(T): correlation of the series without its trend with itself one cycle earlier.
  function repetition(x, T, cycles = 5) {
    if (!(T >= 2) || x.length < cycles * T) return NaN;
    const z = withoutTrend(x, T);
    return z.length > T + 2 ? correlation(z.slice(T), z.slice(0, -T)) : NaN;
  }

  function fft(re, im) { // radix 2, in place
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit;
      if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const half = len / 2, c = new Float64Array(half), s = new Float64Array(half);
      for (let k = 0; k < half; k++) { c[k] = Math.cos(2 * Math.PI * k / len); s[k] = -Math.sin(2 * Math.PI * k / len); }
      for (let i = 0; i < n; i += len) for (let k = 0; k < half; k++) {
        const a = i + k, b = a + half, r = re[b] * c[k] - im[b] * s[k], q = re[b] * s[k] + im[b] * c[k];
        re[b] = re[a] - r; im[b] = im[a] - q; re[a] += r; im[a] += q;
      }
    }
  }
  // Periods of the 12 highest peaks of the amplitude spectrum (Hann window, at least 3 cycles, 10 % of the highest).
  function peaks(d) {
    const n = d.length, m = mean(d); let N = 1; while (N < 4 * n) N *= 2;
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < n; i++) re[i] = (d[i] - m) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1)));
    fft(re, im);
    const A = new Float64Array(N / 2 + 1); let top = 0;
    for (let j = 0; j <= N / 2; j++) if (j / N >= 3 / n) { A[j] = Math.hypot(re[j], im[j]); top = Math.max(top, A[j]); }
    const found = [];
    for (let j = 1; j < N / 2; j++) if (A[j] > 0.1 * top && A[j] >= A[j - 1] && A[j] > A[j + 1]) found.push([N / j, A[j]]);
    // The last real FFT bin represents a two-step alternation and has no right neighbour.
    if (A[N / 2] > 0.1 * top && A[N / 2] >= A[N / 2 - 1]) found.push([2, A[N / 2]]);
    return found.sort((a, b) => b[1] - a[1]).slice(0, 12).map(p => p[0]);
  }
  function straightLineOff(x) {
    const n = x.length, mt = (n - 1) / 2, mx = mean(x); let a = 0, b = 0;
    for (let i = 0; i < n; i++) { a += (i - mt) * (x[i] - mx); b += (i - mt) ** 2; }
    return Array.from(x, (v, i) => v - mx - a / b * (i - mt));
  }

  // Main period: the FFT and the calendar propose, the repetition decides.
  function mainPeriod(x, current) {
    const n = x.length; if (n < 20) return null;
    x = scaled(x); if (!x) return null;
    const memo = new Map(), r = T => { if (!memo.has(T)) memo.set(T, repetition(x, T)); return memo.get(T); };
    const known = current >= 2 ? [...new Set([current, ...CALENDAR])] : CALENDAR, kept = new Set(known);
    const steps = Array.from({ length: n - 1 }, (_, i) => x[i + 1] - x[i]);
    for (const p of [...peaks(straightLineOff(x)), ...peaks(steps)]) {
      const w = Math.max(0.6, p * p / n), lo = Math.max(2, Math.ceil(p - w)), hi = Math.floor(p + w); // resolution of the FFT around p
      let best = null; const step = Math.max(1, (hi - lo) / 24);
      for (let t = lo; t <= hi; t += step) { const T = Math.floor(t); if (Number.isFinite(r(T)) && (best === null || r(T) > r(best))) best = T; }
      if (best === null) continue;
      const usual = known.filter(T => Math.abs(T - p) <= w && r(T) >= r(best) - 0.05); // a usual period wins when it repeats as well
      kept.add(usual.length ? usual[0] : best);
    }
    const repeats = [...kept].filter(T => r(T) >= KEEP); if (!repeats.length) return null;
    const size = new Map(repeats.map(T => [T, r(T) * variance(withoutTrend(x, T))])), largest = Math.max(...size.values()); // variance of the part that repeats
    if (!(largest > 0) || !Number.isFinite(largest)) return null;
    const ok = repeats.filter(T => size.get(T) >= SMALL * largest);                                     // a small fast ripple is not the main period
    const shortest = Math.min(...ok), near = ok.filter(T => T - shortest <= 0.15 * shortest);
    let T = near.reduce((a, b) => (r(b) > r(a) ? b : a));
    for (let up; (up = [2, 3, 4].map(k => k * T).find(t => r(t) > r(T) + 0.05));) T = up;             // 12 h is often half of a day
    if (ok.includes(current) && Math.abs(current - T) <= 0.15 * T && r(current) >= r(T) - 0.05) T = current;       // the usual value is kept when it repeats as well
    return { T, r: r(T), cycles: n / T };
  }

  // Share of the variance of the daily means explained by the lines of 365 days (and 182.5 days).
  function yearLine(days, lines) {
    const n = days.length, k = 2 * lines + 1, M = Array.from({ length: k }, () => new Float64Array(k + 1)), m = mean(days);
    const row = i => { const v = [1]; for (let q = 1; q <= lines; q++) v.push(Math.cos(2 * Math.PI * q * i / 365), Math.sin(2 * Math.PI * q * i / 365)); return v; };
    for (let i = 0; i < n; i++) { const v = row(i); for (let a = 0; a < k; a++) { for (let b = 0; b < k; b++) M[a][b] += v[a] * v[b]; M[a][k] += v[a] * (days[i] - m); } }
    for (let c = 0; c < k; c++) for (let a = 0; a < k; a++) if (a !== c) { const f = M[a][c] / M[c][c]; for (let b = c; b <= k; b++) M[a][b] -= f * M[c][b]; }
    let left = 0, all = 0;
    for (let i = 0; i < n; i++) { const v = row(i), g = v.reduce((s, u, a) => s + u * M[a][k] / M[a][a], 0), d = days[i] - m; left += (d - g) ** 2; all += d * d; }
    return all > 0 ? 1 - left / all : NaN;
  }
  // Seven days: r(7) as above. A real week repeats better after 7 days than after 6 or 8; a smooth curve does not.
  function seven(days) {
    const r = repetition(days, 7); if (!Number.isFinite(r)) return { r, on: false };
    const z = withoutTrend(days, 7), after = q => correlation(z.slice(q), z.slice(0, -q));
    return { r, on: r >= KEEP && r > Math.max(after(6), after(8)) + 0.05 };
  }
  // The week can change the mean of the day, or only some hours (a later morning peak on Sunday): then each time of day is
  // read as a daily series, and at least one in ten must show the week. 60 days or more: fewer give false weeks by chance.
  function week(days, times) {
    const w = seven(days); if (w.on || days.length < 60) return w;
    const all = times.map(seven).filter(s => Number.isFinite(s.r)).map(s => (s.on ? s.r : 0)).sort((a, b) => b - a);
    const r = all.length ? all[Math.ceil(all.length / 10) - 1] : 0;
    return r > 0 ? { r, on: true, times: true } : w;
  }
  function year(days) {
    const years = days.length / 365; if (years < 1) return { years, on: false };
    const one = yearLine(days, 1), two = yearLine(days, 2);
    return { years, share: one, both: two, on: one >= KEEP || two >= HALF };
  }
  function search(x, current, allowDay = true, daily = false) { // daily: one step is known to be one day
    x = scaled(Array.from(x)); if (!x) return { main: null }; const main = mainPeriod(x, current), out = { main };
    if (main && (typeof allowDay === "function" ? allowDay(main.T) : allowDay) && main.T >= 24 && 1440 % main.T === 0) { // one period is one day: look for the week and the year on the daily means
      const T = main.T, days = Array.from({ length: Math.floor(x.length / T) }, (_, d) => mean(x.slice(d * T, (d + 1) * T)));
      // A completely flat daily mean has no weekly or yearly information.
      const tiny = 64 * Number.EPSILON * x.length * Math.max(...x.map(Math.abs)), flat = v => Math.max(...v) - Math.min(...v) <= tiny;
      const times = Array.from({ length: T }, (_, h) => days.map((_, d) => x[d * T + h])).filter(v => !flat(v));
      if (flat(days)) days.fill(0); // keep constant sums exact in cumulative moving averages
      out.week = week(days, times); out.year = year(days);
      // A perfect annual/half-year fit leaves no separate weekly signal.
      if (out.year.both >= 1 - 1e-12 && out.week.on) out.week = { r: NaN, on: false, annualOnly: true };
    }
    if (daily && main && main.T === 7) out.year = year(x);
    return out;
  }

  // Forecastability at horizon h: normalized mutual information between y(t) and y(t−h), with y(t) = x(t) − x(t−T).
  // Same estimator as the choice of inputs by MI: equal-width classes, Sturges, MI / H of the past value.
  function forecastability(x, h, T, zeroNight) {
    x = scaled(x); if (!x) return null;
    const y = []; for (let t = T || 0; t < x.length; t++) y.push(T ? x[t] - x[t - T] : x[t]);
    const A = [], B = [];
    for (let t = h; t < y.length; t++) if (!(zeroNight && zeroNight(t + (T || 0)))) { A.push(y[t - h]); B.push(y[t]); }
    const n = A.length; if (n < 50) return null;
    let lo = Infinity, hi = -Infinity; for (const v of A.concat(B)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    // Round-off from subtracting exactly repeating values must not become a signal.
    if (!(hi > lo) || (T && hi - lo <= 64 * Number.EPSILON * x.length * Math.max(...x.map(Math.abs)))) return null;
    const bins = Math.ceil(1 + Math.log2(n)), code = v => Math.min(bins - 1, Math.floor((v - lo) / (hi - lo) * bins));
    const pa = new Float64Array(bins), pb = new Float64Array(bins), pab = new Float64Array(bins * bins);
    for (let i = 0; i < n; i++) { const a = code(A[i]), b = code(B[i]); pa[a] += 1 / n; pb[b] += 1 / n; pab[a * bins + b] += 1 / n; }
    let mi = 0, ha = 0;
    for (let a = 0; a < bins; a++) { if (pa[a] > 0) ha -= pa[a] * Math.log2(pa[a]); for (let b = 0; b < bins; b++) { const p = pab[a * bins + b]; if (p > 0) mi += p * Math.log2(p / (pa[a] * pb[b])); } }
    if (!(ha > 0)) return null;
    const value = Math.max(0, Math.min(1, mi / ha));
    return { value, n, bins, level: value < LEVELS[0] ? 'hard' : value < LEVELS[1] ? 'intermediate' : 'easy' };
  }

  const api = { KEEP, HALF, LEVELS, repetition, mainPeriod, yearLine, search, forecastability };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.PERIOD = api;
})(typeof self !== 'undefined' ? self : globalThis);
