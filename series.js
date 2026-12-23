/* FrugalCast — the pasted data at a glance, before any run: the whole series, and a closer look where learning ends and the test starts. */
(function (root) {
  'use strict';
  const W = 1000, H = 100, PAD = 6;
  // path of the values, from x0 to x1; a long series is drawn as the lowest and highest value of each small slice
  function path(v, x0, x1, lo, hi, slices = 400) {
    const n = v.length, y = u => (PAD + (H - 2 * PAD) * (1 - (hi > lo ? (u - lo) / (hi - lo) : 0.5))).toFixed(1), x = i => (n > 1 ? x0 + (x1 - x0) * i / (n - 1) : x0).toFixed(1);
    if (n <= 2 * slices) return 'M' + v.map((u, i) => x(i) + ' ' + y(u)).join('L');
    const p = [];
    for (let k = 0; k < slices; k++) {
      const a = Math.floor(k * n / slices), b = Math.floor((k + 1) * n / slices); let low = a, high = a;
      for (let i = a; i < b; i++) { if (v[i] < v[low]) low = i; if (v[i] > v[high]) high = i; }
      for (const i of [Math.min(low, high), Math.max(low, high)]) p.push(x(i) + ' ' + y(v[i]));
    }
    return 'M' + p.join('L');
  }
  // one picture: learning values on the left, test values on the right, a line between them; apart = the test starts later
  function picture(learn, test, apart) {
    let lo = Infinity, hi = -Infinity; for (const s of [learn, test]) for (const u of s) { if (u < lo) lo = u; if (u > hi) hi = u; }
    const n = learn.length + test.length, cut = test.length ? W * learn.length / n : W, blank = test.length && apart ? 14 : 0, step = test.length && !apart ? W / n : 0;
    return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">` +
      (test.length ? `<rect class="zone" x="${(cut + blank).toFixed(1)}" y="0" width="${(W - cut - blank).toFixed(1)}" height="${H}"/>` : '') +
      `<path class="learn" d="${path(learn, 0, cut - blank - step / 2, lo, hi)}"/>` +
      (test.length ? `<path class="test" d="${path(test, cut + blank + step / 2, W, lo, hi)}"/><path class="cut" d="M${cut.toFixed(1)} 0V${H}"/>` : '') + '</svg>';
  }
  // the drawing beside the settings: one time step, one cycle and the horizon. One cycle is drawn with 8 points: not to scale
  function scheme(step, cycle, horizon) {
    const x = i => 14 + 20 * i, y = i => 72 - 22 * Math.cos(2 * Math.PI * (i - 1) / 8), now = 11, to = now + Math.min(horizon, 5), many = n => n.toLocaleString('en') + (n === 1 ? ' step' : ' steps');
    const dots = Array.from({ length: 17 }, (_, i) => `<circle class="${i > now ? 'later' : ''}${i === to ? ' target' : ''}" cx="${x(i)}" cy="${y(i).toFixed(1)}" r="${i === to ? 5 : 3}"/>`).join('');
    const between = (a, b, h, cls) => `<path class="${cls}" d="M${x(a)} ${h - 4}v8M${x(a)} ${h}H${x(b)}M${x(b)} ${h - 4}v8"/>`;
    const text = `One time step${step ? ' is ' + step : ''}. ${cycle ? 'Cycle 1 is ' + many(cycle) : 'No cycle'}. The horizon is ${many(horizon)}.`;
    return `<svg viewBox="0 0 348 142" role="img" aria-label="${text}"><path class="curve" d="M${Array.from({ length: 65 }, (_, k) => x(k / 4) + ' ' + y(k / 4).toFixed(1)).join('L')}"/>${dots}` +
      `<path class="now" d="M${x(now)} 30V112"/><text x="${x(now)}" y="24" text-anchor="middle">now</text>` +
      (cycle ? between(1, 9, 32, 'cycle') + `<text class="cycle" x="${x(5)}" y="22" text-anchor="middle">cycle 1 = ${many(cycle)}</text>` : '') +
      between(3, 4, 112, 'step') + `<text x="${x(0) - 8}" y="134">1 step${step ? ' = ' + step : ''}</text>` +
      between(now, to, 112, 'horizon') + `<text class="horizon" x="342" y="134" text-anchor="end">horizon = ${many(horizon)}</text></svg>`;
  }
  const FrugalCastSeries = { path, picture, scheme };
  if (typeof module !== 'undefined' && module.exports) module.exports = FrugalCastSeries; else root.FrugalCastSeries = FrugalCastSeries;
})(typeof self !== 'undefined' ? self : this);
