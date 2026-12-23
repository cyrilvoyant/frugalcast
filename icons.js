/* FrugalCast — one small drawing per model: thin line = the past, thick line = what the model uses, dot = the forecast. */
(function (root) {
  'use strict';
  const past = d => `<path class="past" d="${d}"/>`, use = d => `<path class="use" d="${d}"/>`, dash = d => `<path class="dash" d="${d}"/>`;
  const dots = (points, r = 2.4) => points.map(([x, y]) => `<circle class="node" cx="${x}" cy="${y}" r="${r}"/>`).join('');
  const goal = (x, y, r = 4.5) => `<circle class="goal" cx="${x}" cy="${y}" r="${r}"/>`;
  const lines = (from, to) => from.map(([a, b]) => to.map(([c, d]) => `M${a} ${b}L${c} ${d}`).join('')).join('');
  // a tree of yes/no questions; x, y = its first question, w = width, s = height of one level, answer = the leaf reached
  const tree = (x, y, w, s, answer) => {
    const q = [[x - w / 2, y + s], [x + w / 2, y + s]], a = q.flatMap(([u, v]) => [[u - w / 4, v + s], [u + w / 4, v + s]]);
    return use(lines([[x, y]], q) + lines([q[0]], a.slice(0, 2)) + lines([q[1]], a.slice(2))) + dots([[x, y], ...q], s / 5) +
      a.map(([u, v], k) => k === answer ? goal(u, v, s / 4) : `<rect class="leaf" x="${u - s / 5}" y="${v - s / 5}" width="${s / 2.5}" height="${s / 2.5}" rx="1"/>`).join('');
  };
  const wave = 'M6 34C16 34 18 10 28 10S40 34 50 34';
  const input = [[30, 14], [30, 28], [30, 42]], hidden = [[60, 8], [60, 21], [60, 35], [60, 48]], arcs = 'M22 32Q56 -6 92 22M44 20Q68 0 92 22M66 34Q76 14 92 22';
  const lags = [[22, 32], [44, 20], [66, 34]];

  // id: [what the drawing shows, the drawing in a box of 120 × 56]
  const draw = {
    persistence: ['The last value, repeated', past('M8 40L22 26L36 34L50 16L64 24') + dash('M64 24H102') + dots([[64, 24]], 3) + goal(106, 24)],
    cyclic: ['The value seen one cycle earlier', past(wave) + dash('M50 34C60 34 62 10 72 10S84 34 94 34') + dots([[28, 10]], 3) + goal(72, 10)],
    climatology: ['The mean of all past values', past('M8 36L18 18L28 40L38 14L48 34L58 20L68 38L78 24') + use('M8 28H100') + goal(106, 28)],
    cycleclim: ['The average cycle', past('M12 44C34 44 40 6 60 6S86 44 108 44M12 48C34 48 40 22 60 22S86 48 108 48') + use('M12 46C34 46 40 14 60 14S86 46 108 46') + goal(60, 14)],
    cliper: ['Between the last value and the mean', past('M8 40L22 22L36 32L50 12') + dash('M50 12H100') + use('M8 42H100') + dots([[50, 12]], 3) + past('M106 14V40') + goal(106, 25)],
    blend: ['A balance between two past values', use('M26 18H94M60 20L70 46H50Z') + dots([[26, 18], [94, 18]], 7) + goal(70, 18)],
    gap: ['The average cycle, shifted to today', past('M8 48C36 48 40 24 60 24S84 48 112 48') + use('M8 34C36 34 40 10 60 10') + dash('M60 10C80 10 84 34 104 34') + past('M60 13V22') + goal(84, 22)],
    ar: ['A weighted sum of the last values', use(arcs) + dots(lags, 3.4) + goal(98, 25)],
    es: ['Recent values count more', [6, 9, 13, 19, 27, 37].map((h, k) => `<rect class="leaf" x="${12 + 13 * k}" y="${48 - h}" width="8" height="${h}" rx="1.5"/>`).join('') + dash('M90 12H98') + goal(105, 12)],
    artu: ['Weights read in a table', past('M14 10H62V46H14ZM14 22H62M14 34H62M30 10V46M46 10V46') + '<rect class="leaf" x="30" y="22" width="16" height="12"/>' + dash('M46 28H98') + goal(104, 28)],
    holtwinters: ['Level, trend and season', past('M8 48L108 14') + use('M8 44C16 30 22 32 30 40S44 38 50 26S62 28 70 32') + dash('M70 32C78 30 82 18 90 14S98 14 102 18') + goal(106, 19)],
    theta: ['A trend and a smoothed level, averaged', past('M12 44H100M12 44L100 8') + use('M12 44L100 26') + '<path class="use" d="M36 44A24 24 0 0 0 34 35"/>' + goal(104, 25)],
    par: ['Different weights through the cycle', '<circle class="past" cx="48" cy="28" r="21"/>' + use('M48 28V14M48 28L58 34') + dots([[48, 7], [69, 28], [48, 49], [27, 28]]) + dash('M72 28H96') + goal(102, 28)],
    arma: ['The last values and the last error', use(arcs) + past('M22 32V46M44 20V46M66 34V46M14 46H74') + dots(lags, 3.4) + goal(98, 25)],
    complexar: ['The level and its volatility', '<path class="leaf" d="M8 30C30 24 44 32 60 28L108 8V48L60 32C44 38 30 32 8 36Z"/>' + use('M8 33C30 28 44 35 60 30L98 28') + goal(104, 28)],
    knn: ['The most similar past situations', dots([[14, 14], [26, 42], [38, 10], [92, 12], [104, 40], [82, 48], [18, 28]]) + '<circle class="dash" cx="58" cy="28" r="18"/>' + dots([[48, 20], [66, 18], [52, 38], [69, 36]], 3.6) + goal(58, 28)],
    cart: ['One tree of yes/no questions', tree(60, 9, 56, 18, 2)],
    gb: ['Each small tree corrects the last ones', tree(18, 14, 18, 13) + tree(60, 14, 18, 13) + tree(102, 14, 18, 13, 2) + past('M36 24H42M39 21V27M78 24H84M81 21V27')],
    elm: ['A neural network with one hidden layer', past(lines(input, hidden)) + use(lines(hidden, [[92, 28]])) + dots(input, 3.6) + dots(hidden, 4.2) + goal(92, 28)],
    fm: ['Learned beforehand on many series', past('M6 12L12 6L18 14L26 8M6 30L12 24L18 32L26 26M6 48L12 42L18 50L26 44') + [38, 52, 66].map(x => `<rect class="leaf" x="${x}" y="8" width="9" height="40" rx="2.5"/>`).join('') + dash('M80 28H100') + goal(106, 28)],
    yours: ['The forecasts you gave', past('M10 40L28 24L44 32') + use('M54 38L58 28L88 8L96 16L66 36Z') + goal(104, 38)]
  };
  // complexity from 1 to 5: what the model learns from the data, not how good it is
  const levels = [
    ['a rule, at most a mean', 'persistence cyclic climatology cycleclim gap yours'],
    ['a few fitted numbers', 'cliper blend es artu theta holtwinters'],
    ['a linear regression or similar past cases', 'ar par arma complexar knn'],
    ['one nonlinear model', 'cart elm'],
    ['many trees, or a large trained network', 'gb fm']];
  const key = id => draw[id] ? id : /^blend/.test(id) ? 'blend' : /^elm/.test(id) ? 'elm' : '';
  const FrugalCastIcons = {
    level: id => levels.findIndex(l => l[1].split(' ').includes(key(id))) + 1,
    gauge: id => { const n = FrugalCastIcons.level(id), say = `Complexity ${n} of 5: ${levels[n - 1][0]}`;
      return `<span class="gauge" role="img" aria-label="${say}" title="${say}">Complexity ${[1, 2, 3, 4, 5].map(k => `<i${k <= n ? ' class="on"' : ''}></i>`).join('')}</span>`; },
    label: id => (draw[key(id)] || [''])[0],
    svg: id => { const d = draw[key(id)]; return d ? `<svg class="micon" viewBox="0 0 120 56" aria-hidden="true">${d[1]}</svg>` : ''; }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = FrugalCastIcons; else root.FrugalCastIcons = FrugalCastIcons;
})(typeof self !== 'undefined' ? self : this);
