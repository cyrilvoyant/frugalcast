import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import engine from '../engine.js';

function makeJob(h, prep = 'none', model = 'climatology') {
  const signal = Array.from({ length: 1240 }, (_, i) =>
    15 + 3 * Math.sin(2 * Math.PI * i / 24) + 2 * Math.cos(i / 19) + i / 240);
  return {
    train: signal.slice(0, 1000), test: signal.slice(1000), models: [model],
    cfg: {
      T: 24, lbFixed: 12, nhFixed: 10, ncandFixed: 1, lamFixed: 1e-6,
      opt: {}, prep, norm: 'sd', qlo: .1, qhi: .9, seed: 42, folds: 5,
      horizons: [h], bandKind: 'conformal', bandPhase: true,
    },
  };
}

for (const h of [1, 6, 24]) {
  test(`causal windows and strictly purged folds at h=${h}`, () => {
    const job = makeJob(h);
    const context = engine.context(job.train, job.test, job.cfg);
    const { tr, te } = engine.samples(context, h);
    assert.equal(te[0], job.train.length - 1);
    assert.equal(te.length, job.test.length - h + 1);
    for (const { a, fitEnd } of engine.purgedFolds(tr, h, 5)) {
      assert.equal(a - fitEnd, h);
      assert.ok(tr[fitEnd - 1] + h < tr[a]);
      assert.equal(tr[fitEnd] + h, tr[a]);
    }
    const out = engine.run(job).horizons[0];
    assert.equal(out.t[0], h - 1);
    assert.equal(out.y.length, te.length);
    assert.equal(out.persistence.nice2, 1);
    assert.equal(Object.hasOwn(out.models.climatology.score, 'ss'), false);
  });
}

function firstCvForecast(job, id) {
  const model = engine.MODELS[id];
  const originalFit = model.fit;
  const first = [];
  model.fit = (context, horizon, trainIssues, params) => {
    const fit = originalFit(context, horizon, trainIssues, params);
    const capture = first.length === 0;
    return issue => {
      const value = fit(issue);
      if (capture && first.length === 0) {
        first.push([issue, context.toOriginal(value), trainIssues.at(-1) + horizon]);
      }
      return value;
    };
  };
  try {
    const output = engine.run(job);
    assert.equal(output.horizons.length, 1);
    return first[0];
  } finally {
    model.fit = originalFit;
  }
}

for (const model of ['climatology', 'holtwinters', 'ar']) {
  test(`future sentinel leaves the first validation forecast unchanged: ${model}`, () => {
    const job = makeJob(24, 'standard', model);
    const baseline = firstCvForecast(job, model);
    const issue = baseline[0];
    assert.ok(baseline[2] < issue);
    // This observation is inside the old fit label window and after the validation issue.
    job.train[issue + 1] = 1e5;
    assert.deepEqual(firstCvForecast(job, model), baseline);
  });
}

test('future sentinel does not change the first validation forecast of ELM GCV', () => {
  const filename = new URL('../engine.js', import.meta.url);
  const source = readFileSync(filename, 'utf8');
  const anchor = 'const predict = fitHiddenModel(m, H, nMax, n, y, fitEnd, params, stats);';
  assert.equal(source.split(anchor).length, 2);
  const traced = source.replace(anchor, anchor + '\n capture(tr[a], fold.context.toOriginal(predict(H, a)));');
  const module = { exports: {} }, forecasts = [];
  new Function('module', 'require', 'capture', traced)(module, createRequire(filename),
    (t, p) => forecasts.push([t, p]));
  const job = makeJob(24, 'standard', 'elm');
  job.cfg.opt.ridge = true;
  job.cfg.pca = true;
  module.exports.run(job);
  const baseline = forecasts[0];
  job.train[baseline[0] + 1] = 1e5;
  forecasts.length = 0;
  module.exports.run(job);
  assert.deepEqual(forecasts[0], baseline);
});

test('future test observations cannot change the first ELM GCV test forecast', () => {
  const job = makeJob(24, 'standard', 'elm');
  job.cfg.opt.ridge = true;
  job.cfg.pca = true;
  const first = engine.run(job).horizons[0].models.elm.pred[0];
  // At the first test issue, all test observations are still in the future.
  job.test[0] = -1e5;
  assert.equal(engine.run(job).horizons[0].models.elm.pred[0], first);
});

test('clipping is off by default, can be switched on, and never censors signed training series', () => {
  const job = makeJob(1, 'none', 'persistence');
  job.test[0] = -8;
  assert.equal(engine.run(job).horizons[0].models.persistence.pred[1], -8); // 1.8.0: no clip by default (no solar)
  job.cfg.clip = true;
  const clipped = engine.run(job).horizons[0].models.persistence;
  assert.equal(clipped.pred[1], 0);
  assert.ok(clipped.lo.every(value => value >= 0));
  job.cfg.clip = false;
  assert.equal(engine.run(job).horizons[0].models.persistence.pred[1], -8);
  job.cfg.clip = true;
  job.train[10] = -2;
  assert.equal(engine.run(job).horizons[0].models.persistence.pred[1], -8);
});

test('PAR annual reports why a full year per fold is unavailable', () => {
  const job = makeJob(1, 'none', 'par');
  job.cfg.annual = true;
  const result = engine.run(job);
  assert.deepEqual(Object.keys(result.horizons[0].models), []);
  assert.equal(result.skipped[0].id, 'par');
  assert.match(result.skipped[0].why, /needs five years of learning data/);
  assert.match(result.skipped[0].why, /one year in every cross-validation fit/);
  assert.ok(result.skipped[0].why.includes((5 * 365 * job.cfg.T).toLocaleString('en')));
  assert.match(result.skipped[0].why, /untick "annual"/);
});

test('1.8.0: one clip rule for page and API (off by default, on with solar, measurements clipped only for solar)', () => {
  const E = engine;
  const j = { train: [1, -2, 3], test: [-4, 5], cfg: { solar: { night: 'none' } } };
  const r = E.clipMeasurements(j);
  assert.deepEqual(r.clipped, { learn: 1, test: 1 });
  assert.deepEqual(r.job.train, [1, 0, 3]); assert.deepEqual(r.job.test, [0, 5]);
  assert.equal(j.train[1], -2); // the caller's series are not changed
  assert.equal(E.clipMeasurements({ ...j, cfg: { solar: { night: 'none' }, clip: false } }).clipped, null);
  assert.equal(E.clipMeasurements({ ...j, cfg: { clip: true } }).clipped, null); // no solar: measurements never changed
});
