// node --test site/test/night-gap-wilcoxon.mjs
// Engine 1.4.0 (2026-11-25): night from the sun position, series to forecast taken later (gap), Wilcoxon test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const site = fileURLToPath(new URL('..', import.meta.url));
const E = require(site + 'engine.js');
globalThis.self = globalThis.self || {};
new Function('self', readFileSync(site + 'example-dkasc.js', 'utf8'))(globalThis.self);
const d = globalThis.self.PRED_EXAMPLES.dkasc;
const SUN = { lat: -23.762, lon: 133.875, start: '2021-02-25T14:35Z', stamp: 'end' };
const base = { T: 288, weekly: false, annual: false, horizons: [1, 12], opt: { inputs: false, neurons: false, ridge: true, smooth: false },
  lbFixed: 29, nhFixed: 20, nhOpts: [10, 50], lamFixed: 1e-6, ncand: 5, ncandFixed: 5, act: 'sigmoid', qlo: 0.1, qhi: 0.9, norm: 'mean', seed: 42, folds: 5,
  bandKind: 'conformal', bandAsym: true, bandPhase: true, prep: 'none', clip: true };
const models = ['persistence', 'cliper', 'ar', 'elm'];
const run = (eng, cfg) => eng.run({ train: d.learn, test: d.forecast, models, cfg: JSON.parse(JSON.stringify(cfg)) });

test('sun position on the Alice Springs example: no production while the sun is below the horizon', () => {
  const all = d.learn.concat(d.forecast), m = E.solarMask({ ...SUN, stepMin: 5 }, all.length);
  assert.equal(all.filter((v, j) => m.night[j] && v > 0).length, 0);
  assert.ok(m.night.reduce((a, b) => a + b, 0) > 0.4 * all.length);
});

test('night from the sun: forecasts and limits are 0 at night, scores on daytime targets only, warning when the place is wrong', () => {
  const r = run(E, { ...base, solar: { scoreOn: 'day', cvOn: 'all', night: 'sun', ...SUN } });
  assert.equal(r.solar.night, 'sun'); assert.equal(r.solar.producingAtNight, 0); assert.equal(r.solar.warning, undefined);
  const all = d.learn.concat(d.forecast), mask = E.solarMask({ ...SUN, stepMin: 5 }, all.length);
  for (const H of r.horizons) {
    const tgt = i => d.learn.length + H.t[i]; // index of the target in the joined series
    for (const m of Object.values(H.models)) for (let i = 0; i < H.y.length; i++) if (mask.night[tgt(i)]) assert.ok(m.pred[i] === 0 && m.lo[i] === 0 && m.hi[i] === 0);
    assert.ok(H.scored.every(i => mask.day[tgt(i)] === 1));
  }
  const wrong = run(E, { ...base, solar: { scoreOn: 'day', night: 'sun', ...SUN, lon: -46 } });
  assert.match(wrong.solar.warning, /check the latitude/);
});

test('observed zeros and no solar option: same numbers as engine 1.3.0', { skip: !existsSync(site + '../qa/engine-1.3.0.js') }, () => {
  const old = require(site + '../qa/engine-1.3.0.js');
  for (const solar of [null, { scoreOn: 'day', cvOn: 'all' }, { scoreOn: 'day', cvOn: 'day' }]) {
    const a = run(old, { ...base, solar }), b = run(E, { ...base, solar });
    for (let k = 0; k < a.horizons.length; k++) for (const id of Object.keys(a.horizons[k].models)) {
      assert.deepEqual(b.horizons[k].models[id].pred, a.horizons[k].models[id].pred);
      assert.deepEqual(b.horizons[k].models[id].score.nrmse, a.horizons[k].models[id].score.nrmse);
    }
  }
});

test('no night rule: forecasts kept as computed at night', () => {
  const r = run(E, { ...base, solar: { scoreOn: 'day', night: 'none' } }), plain = run(E, { ...base, solar: null });
  assert.equal(r.solar.night, 'none');
  assert.deepEqual(r.horizons[0].models.ar.pred, plain.horizons[0].models.ar.pred);
});

test('series to forecast taken later (gap): no input comes from the learning series', () => {
  const ctx = { T: 288, Ntr: d.learn.length, N: d.learn.length + d.forecast.length, cfg: { gap: true, lbOpts: E.inputOptions(288) } };
  const { te } = E.samples(ctx, 1), lbMax = Math.max(...E.inputOptions(288));
  assert.ok(te[0] - lbMax + 1 >= ctx.Ntr);
  const r = run(E, { ...base, gap: true, solar: null });
  assert.ok(r.horizons[0].y.length < d.forecast.length - lbMax + 1);
  assert.throws(() => run(E, { ...base, gap: true, weekly: true }), /day of the week is used only/); assert.ok(run(E, { ...base, gap: true, weekly: true, gapSameDay: true }).horizons[0].y.length > 0);
  assert.throws(() => run(E, { ...base, gap: true, solar: { night: 'sun', ...SUN } }), /time of its first value/);
});

test('series to forecast taken later: it must start at the same phase as the learning series', () => {
  const sol = startTest => ({ ...base, gap: true, solar: { scoreOn: 'day', cvOn: 'all', night: 'sun', ...SUN, startTest } });
  assert.equal(run(E, sol('2022-02-25T14:35Z')).solar.startTest, '2022-02-25T14:35Z'); // 365 whole days later
  assert.equal(run(E, sol('2022-02-26T00:05+09:30')).solar.night, 'sun'); // same instant written with an offset
  for (const bad of ['2022-02-25T15:35Z', '2022-02-25T14:40Z', '2022-02-25T14:35:30Z']) assert.throws(() => run(E, sol(bad)), /Same phase/, bad);
  assert.equal(run(E, sol('2021-03-27T14:35Z')).solar.night, 'sun'); // same hour, another day: accepted (only the phase counts, Cyril 2026-11-25)
  { const r = E.run({ train: d.learn.slice(1), test: d.forecast, models, cfg: JSON.parse(JSON.stringify({ ...base, gap: true })) }); assert.equal(r.gapTrim, 287); } // taken later: the last values that do not fill a whole period are left out (Cyril 2026-11-25)
});

test('taken later with the annual cycle (Cyril 2026-11-25): only when both series start on the same day of the year and at the same hour', () => {
  assert.throws(() => run(E, { ...base, gap: true, annual: true }), /day of the year/);
  const r = run(E, { ...base, gap: true, annual: true, gapSameDay: true });
  assert.ok(r.horizons[0].y.length > 0);
  const sol = startTest => ({ ...base, gap: true, annual: true, gapSameDay: true, solar: { scoreOn: 'day', cvOn: 'all', night: 'sun', ...SUN, startTest } });
  assert.equal(run(E, sol('2022-02-25T14:35Z')).solar.night, 'sun');
  assert.throws(() => run(E, sol('2021-03-27T14:35Z')), /Same day/);
});

test('Wilcoxon signed-rank: same p-values as scipy.stats.wilcoxon (wilcox zeros, continuity correction, normal approximation)', () => {
  // d = |a| - |b|: scipy gives p = 0.625545 for n = 29 nonzero pairs (W+ = 240.5) and 0.340623 for n = 47 (W+ = 473.5)
  let s = 3; const r = () => (s = (s * 16807) % 2147483647) / 2147483647, cases = [];
  for (const [n, shift] of [[30, 0], [200, 0.05], [1000, 0.02], [50, 0.3]]) { const a = [], b = []; for (let i = 0; i < n; i++) { a.push(Math.round((r() - 0.5) * 20) / 10); b.push(Math.round((r() - 0.5 + shift) * 20) / 10); } cases.push(E.wilcoxon(a, b)); }
  assert.deepEqual(cases.map(w => +w.p.toFixed(6)), [0.625545, 0.296492, 0.628235, 0.340623]);
  assert.deepEqual(cases.map(w => w.wPlus), [240.5, 9463, 211091, 473.5]);
  assert.equal(E.wilcoxon([1, 2, 3], [2, 3, 4]).p, 0.25); // fewer than 20 pairs: exact p (scipy method='exact': 0.25)
  assert.ok(Number.isNaN(E.wilcoxon([1, 2], [1, 2]).p)); // no nonzero difference: no p-value
  assert.deepEqual(E.spacedTargets([0, 1, 2, 3, 5, 9, 10, 12], 3), [0, 3, 9, 12]);
});

test('Wilcoxon tails (Codex audit 1.4): very small p-values are not rounded to 0; same as scipy', () => {
  const rel = (x, y) => Math.abs(x - y) / y;
  assert.ok(rel(E.wilcoxon(Array(100).fill(1), Array(100).fill(0)).p, 1.554747963376877e-23) < 1e-9);
  assert.ok(rel(E.wilcoxon([...Array(100)].map((_, i) => i + 1), Array(100).fill(0)).p, 3.955911608899571e-18) < 1e-9);
  assert.ok(rel(E.wilcoxon([...Array(200)].map((_, i) => 1 + (i % 2)), Array(200).fill(0)).p, 9.718532314044028e-37) < 1e-9);
  assert.throws(() => E.wilcoxon([1, 2], [1]), /same length/);
  assert.equal(E.wilcoxon([...Array(30)].map((_, i) => i), [...Array(29)].map((_, i) => i / 2).concat([NaN])).excluded, 1);
});

test('sun position inputs are checked strictly (Codex audit 1.4)', () => {
  const ok = { start: '2021-02-25T14:35Z', stepMin: 5, stamp: 'end', lat: -23.7, lon: 133.8 };
  assert.equal(E.solarMask(ok, 3).night.length, 3);
  assert.equal(E.solarMask({ ...ok, start: '2021-02-26T00:05+09:30' }, 3).night.length, 3);
  for (const bad of [{ start: '2021-02-30T00:00Z' }, { start: '2021-02-25T14:35' }, { start: '2021-02-25' }, { stepMin: 0 }, { stepMin: -5 }, { stepMin: Infinity }, { stepMin: 1e308 }, { stepMin: 1e-20 },
    { stamp: 'middle' }, { lat: null }, { lat: '' }, { lat: 91 }, { lon: 181 }, { dayMin: Infinity }, { dayMin: -1 }]) assert.throws(() => E.solarMask({ ...ok, ...bad }, 3), /Solar series/, JSON.stringify(bad));
  assert.throws(() => run(E, { ...base, solar: { night: 'sun', ...SUN, stepMin: 0 } }), /time step/);
});
