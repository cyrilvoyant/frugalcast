// Writes export files (results + fitted parameters) for refit_outside.py: node site/test/fitted-cases.cjs <out-dir>
// Cases cover the preparations, the reductions, attention, solar night and a series without period.
const path = require('node:path'), fs = require('node:fs');
const SITE = path.resolve(__dirname, '..');
global.self = global;
for (const f of ['example.js', 'example-ghi.js', 'example-eurusd.js']) require(path.join(SITE, f));
const E = require(path.join(SITE, 'engine.js')), X = require(path.join(SITE, 'fitted-export.js'));
const ALL = Object.assign({ edf: global.PRED_EXAMPLE }, global.PRED_EXAMPLES);
const out = process.argv[2] || path.join(__dirname, 'fitted-out'); fs.mkdirSync(out, { recursive: true });
const CASES = [
  ['edf', 'none', 'none', 1], ['edf', 'profile', 'attention', 6], ['edf', 'standard', 'pca', 1],
  ['ghi', 'center', 'mi', 1], ['ghi', 'none', 'attention', 24], ['eurusd', 'none', 'pacf', 1], ['eurusd', 'standard', 'attention', 1],
  ['edf', 'center', 'attention', 3, { annual: true, act: 'tanh', bandKind: 'gaussian', full: true }], ['edf', 'none', 'none', 2, { act: 'relu', bandAsym: false, bandPhase: false }],
  ['edf', 'standard', 'none', 3, { weekly: true, annual: true, dayShift: 12, act: 'tanh' }], // 1.9.0 (Codex V-FINALE B2): first value at noon, week and year clocks
  ['ghi', 'none', 'attention', 1, { act: 'sine', full: true, solar: { scoreOn: 'day', cvOn: 'all', night: 'sun', lat: 44.0128, lon: 20.9114, start: '2023-09-01T00:00Z', stamp: 'start' } }],
];
const only = process.argv[3] ? process.argv[3].split(',') : null;
for (const [id, prep, meth, h, extra = {}] of CASES) {
  const x = ALL[id], T = x.T === 'none' ? 0 : +x.T, lb = E.inputOptions(T);
  const learn = extra.full ? x.learn : id === 'edf' ? x.learn.slice(-4000) : x.learn.slice(-3000), test = x.forecast.slice(0, 500);
  const cfg = { T, gap: false, gapSameDay: false, weekly: !!x.weekly && T > 0, annual: false, horizons: [h], lbOpts: lb, pca: meth === 'pca', pcaVar: 0.5,
    inputSelection: { method: meth, keep: 50 }, opt: { inputs: false, neurons: false, ridge: false, smooth: true }, nhOpts: [10, 50, 100, 500], ncand: 2, ncandFixed: 2,
    lbFixed: lb[1], nhFixed: 20, lamFixed: 1e-6, act: 'sigmoid', qlo: 0.1, qhi: 0.9, bandKind: 'conformal', bandAsym: true, bandPhase: T > 0, norm: 'mean', prep, clip: true,
    solar: id === 'ghi' ? { night: 'observed', scoreOn: 'day', cvOn: 'all' } : null, seed: 42, folds: 5, ...extra };
  delete cfg.full;
  const ids = (only || Object.keys(E.MODELS)).filter(m => !(E.MODELS[m].needsCycle && !T));
  const r = E.run({ train: learn, test, models: ids, cfg }), H = r.horizons[0], c = { ...cfg, horizon: h };
  const models = {};
  for (const m of Object.keys(H.models)) {
    const o = H.models[m];
    if (!o.pred.every(Number.isFinite) || o.lo.some(Number.isNaN) || o.hi.some(Number.isNaN)) throw new Error(`${id}/${m}: invalid forecast or NaN interval`);
    if (o.fitted?.attentionCoefficient !== undefined || o.fitted?.withM !== undefined) throw new Error(`${id}/${m}: obsolete attention mean state`);
    models[m] = { forecast: o.pred, lower: o.lo, upper: o.hi, fitted: X.describe(m, o, c, E.MODELS), intervals: X.intervals(o, c) };
    const descriptor = models[m].fitted;
    if (descriptor.inputs?.attention && descriptor.inputs.attention.transform !== 'weighted-lags') throw new Error(`${id}/${m}: obsolete attention export`);
  }
  const file = { format: 'frugalcast-results/2', settings: { ...cfg, learn, forecast: test }, engineSettings: c, horizon: h, issue: H.t.map(k => k + learn.length - (r.prep.learningTrimmed || 0) - h), observed: H.y, night: H.night || null,
    preparation: X.preparation(r.prep, cfg, r.nonneg, r.solar), skipped: r.skipped, models };
  fs.writeFileSync(path.join(out, `${id}-${prep}-${meth}-h${h}${extra.act ? '-' + extra.act : ''}.json`), JSON.stringify(file, (_, v) => v === Infinity ? 'Infinity' : v === -Infinity ? '-Infinity' : v));
  console.log(id, prep, meth, h, Object.keys(models).length, 'models');
}
