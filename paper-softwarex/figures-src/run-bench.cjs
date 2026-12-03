// FrugalCast SoftwareX paper: runs the 31 models of site/engine.js (version 1.6.0) on the built-in examples.
// Settings fixed before the test was used, except the ELM hidden layer: 100 neurons instead of 50 after a first run (stated in the paper).
// inputs = 1/4 period (lbOpts[1]), 100 sigmoid neurons (Cyril 2026-12-02: 100 instead of the page default 50, chosen after a first run with 50; stated in the paper), ridge 1e-6, 5 random layers, smoothing searched,
// no input reduction, no preparation, conformal-style asymmetric 10/90 intervals (per phase if a period exists).
// Solar series: night from observed zeros (retrospective), scores on positive observed targets.
// Usage: node run-bench.cjs <series|all> <h1,h2,...> <models|all>
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const here = path.resolve(__dirname, '..');                       // the paper-softwarex folder
const root = path.resolve(here, '..');                             // the FrugalCast repository (engine.js at its root) or pred-lab (site/engine.js)
const site = fs.existsSync(path.join(root, 'site', 'engine.js')) ? path.join(root, 'site') : root;
global.self = global;
for (const f of ['example.js', 'example-ghi.js', 'example-gti.js', 'example-dkasc.js', 'example-sunspots.js', 'example-eurusd.js', 'example-us10y.js'])
  require(path.join(site, f));
const E = require(path.join(site, 'engine.js'));
const ALL = Object.assign({ edf: global.PRED_EXAMPLE }, global.PRED_EXAMPLES);
const SOLAR = new Set(['ghi', 'gti', 'dkasc']);
const [, , seriesArg = 'all', hArg = '1', modelsArg = 'all'] = process.argv;
const series = seriesArg === 'all' ? ['ghi', 'gti', 'dkasc', 'edf', 'sunspots', 'eurusd', 'us10y'] : seriesArg.split(',');
const hs = hArg.split(',').map(Number);
const out = path.join(here, 'validation/figruns');
fs.mkdirSync(out, { recursive: true });
const sha = crypto.createHash('sha256').update(fs.readFileSync(path.join(site, 'engine.js'))).digest('hex');
for (const id of series) {
  const x = ALL[id], T = x.T === 'none' ? 0 : +x.T;
  const ids = (modelsArg === 'all' ? Object.keys(E.MODELS) : modelsArg.split(',')).filter(m => !(E.MODELS[m].needsCycle && !T));
  const lbOpts = E.inputOptions(T);
  const solar = SOLAR.has(id) ? { night: 'observed', scoreOn: 'day', cvOn: 'all' } : null;
  for (const h of hs) {
    const cfg = { T, gap: false, gapSameDay: false, weekly: !!x.weekly, annual: false, horizons: [h], lbOpts, pca: false, pcaVar: 0.95,
      inputSelection: { method: 'none', keep: 95 }, opt: { inputs: false, neurons: false, ridge: false, smooth: true },
      nhOpts: [10, 50, 100, 500], ncand: 5, ncandFixed: 5, lbFixed: lbOpts[1], nhFixed: 100, lamFixed: 1e-6, act: 'sigmoid',
      qlo: 0.1, qhi: 0.9, bandKind: 'conformal', bandAsym: true, bandPhase: T > 0, norm: 'mean', prep: 'none', clip: true, solar, seed: 42, folds: 5 };
    const rows = [];
    for (const m of ids) {
      const t0 = performance.now();
      let r;
      try { r = E.run({ train: x.learn, test: x.forecast, models: [m], cfg }); }
      catch (e) { rows.push({ model: m, error: String(e) }); console.log(id, h, m, 'ERROR', String(e)); continue; }
      const s = (performance.now() - t0) / 1000, hm = r.horizons[0].models[m];
      if (!hm) { rows.push({ model: m, skipped: r.skipped }); console.log(id, h, m, 'skipped'); continue; }
      const sc = Object.assign({}, hm.score); delete sc.normalization; delete sc.notes;
      rows.push({ model: m, family: E.MODELS[m].family, name: E.MODELS[m].name, seconds: s, nparams: hm.nparams, chosen: hm.chosen, score: sc });
      console.log(id, h, m, s.toFixed(2), sc.nice2 != null ? sc.nice2.toFixed(3) : '-', sc.picp != null ? sc.picp.toFixed(3) : '-');
    }
    fs.writeFileSync(path.join(out, `${id}-h${h}.json`), JSON.stringify({ engineSHA256: sha, series: id, label: x.label, T, h, cfg, rows }, null, 1));
  }
}
