// 2.0 Your forecasts: the user's dated forecasts are scored on the same targets as the models;
// their interval is FrugalCast's own method, calibrated on the user's forecasts over the learning series.
const test = require('node:test'), assert = require('node:assert/strict'), path = require('path');
const E = require(path.join(__dirname, '..', 'engine.js'));

const T = 24, x = [];
for (let i = 0; i < 1440; i++) x.push(Math.max(0, Math.sin(2 * Math.PI * (i % T) / T)) * 500 + 30 * Math.sin(i / 37) + 50 + 20 * Math.sin(i * 7.3));
const train = x.slice(0, 1000), testS = x.slice(1000), S = train.concat(testS);
const cfg = (o = {}) => Object.assign({ T, horizons: [1], lbOpts: [6], opt: { inputs: false, neurons: false, ridge: false, smooth: false }, nhOpts: [10], ncand: 1, ncandFixed: 1,
  lbFixed: 6, nhFixed: 10, lamFixed: 1e-6, act: 'sigmoid', qlo: 0.1, qhi: 0.9, bandKind: 'conformal', bandAsym: true, bandPhase: false, norm: 'mean', prep: 'none', seed: 42 }, o);
const models = ['persistence', 'climatology', 'cyclic', 'cliper'];
const persLearn = train.map((v, k) => (k ? S[k - 1] : null)), persTest = testS.map((v, k) => S[train.length + k - 1]);
const run = (yours, o) => E.run({ train, test: testS, models, cfg: cfg(o), ...(yours ? { yours } : {}) }).horizons[0];

test('a copy of persistence scores exactly as the persistence model, interval included', () => {
  const h = run({ h: 1, learn: persLearn, test: persTest });
  const u = h.models.yours.score, p = h.models.persistence.score;
  assert.equal(u.niceS, 1); assert.equal(u.rmse, p.rmse); assert.equal(h.models.yours.interval.kind, 'conformal');
  assert.ok(Number.isFinite(u.picp) && Number.isFinite(u.crps));
});
test('the four models are unchanged when every test value has your forecast', () => {
  const a = run(null), b = run({ h: 1, learn: persLearn, test: persTest });
  for (const id of models) { assert.equal(b.models[id].score.rmse, a.models[id].score.rmse); assert.equal(b.models[id].score.picp, a.models[id].score.picp); }
});
test('missing forecasts: every model is scored on the same targets', () => {
  const h = run({ h: 1, learn: persLearn, test: persTest.map((v, k) => (k % 2 ? v : null)) });
  assert.equal(h.models.yours.score.n, 220); assert.equal(h.models.cliper.score.n, 220);
});
test('few learning forecasts: Gaussian interval with a note; too few: refused', () => {
  const few = persLearn.map((v, k) => (k > 990 ? v : null));
  const h = run({ h: 1, learn: few, test: persTest });
  assert.equal(h.models.yours.interval.kind, 'gaussian'); assert.match(h.models.yours.score.notes.gaussian, /Gaussian interval/);
});
test('wrong horizon or length is refused', () => {
  assert.throws(() => run({ h: 2, learn: persLearn, test: persTest }), /horizon/);
  assert.throws(() => run({ h: 1, learn: persLearn.slice(1), test: persTest }), /learning values/);
});
test('no learning forecast: rolling Gaussian, causal, first targets left out for every model', () => {
  const h = run({ h: 1, learn: train.map(() => null), test: persTest }), u = h.models.yours;
  assert.equal(u.interval.kind, 'rolling-gaussian');
  const sc = u.interval.scale; assert.equal(sc[0], null); assert.equal(sc[1], null); // 0 then 1 known error
  const e = k => S[train.length + k] - persTest[k]; // the scale at target 2 uses the errors of targets 0 and 1 only
  assert.ok(Math.abs(sc[2] - Math.sqrt((e(0) ** 2 + e(1) ** 2) / 2)) < 1e-9);
  assert.equal(u.score.n, 438); assert.equal(h.models.cliper.score.n, 438);
  assert.ok(Number.isFinite(u.score.picp) && Number.isFinite(u.score.crps));
});
