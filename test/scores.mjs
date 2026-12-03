import assert from 'node:assert/strict';
import { test } from 'node:test';
import engine from '../engine.js';

// A smooth daily cycle plus a deterministic noise, so that AR is good but not perfect.
const noise = i => { const s = Math.sin(i * 12.9898) * 43758.5453; return s - Math.floor(s) - 0.5; };
const signal = Array.from({ length: 1240 }, (_, i) =>
  15 + 3 * Math.sin(2 * Math.PI * i / 24) + 2 * Math.cos(i / 19) + i / 240 + 2 * noise(i));
const cfg = {
  T: 24, lbFixed: 12, nhFixed: 10, ncandFixed: 1, lamFixed: 1e-6,
  opt: {}, prep: 'none', norm: 'sd', qlo: .1, qhi: .9, seed: 42, folds: 5,
  horizons: [1], bandKind: 'conformal', bandPhase: true,
};

function pearson(y, p) {
  const n = y.length, my = y.reduce((a, b) => a + b, 0) / n, mp = p.reduce((a, b) => a + b, 0) / n;
  let syp = 0, syy = 0, spp = 0;
  for (let i = 0; i < n; i++) { syp += (y[i] - my) * (p[i] - mp); syy += (y[i] - my) ** 2; spp += (p[i] - mp) ** 2; }
  return syp / Math.sqrt(syy * spp);
}

test('Pearson r is not defined for a constant forecast (climatology) and follows its formula otherwise', () => {
  const out = engine.run({ train: signal.slice(0, 1000), test: signal.slice(1000), models: ['climatology', 'ar'], cfg }).horizons[0];
  const clim = out.models.climatology;
  assert.ok(clim.pred.every(v => v === clim.pred[0]), 'climatology forecasts one value');
  assert.ok(Number.isNaN(clim.score.r), 'r of a constant forecast is NaN (shown as –, null in JSON)');
  assert.ok(Number.isFinite(clim.score.r2), 'R² stays defined when the observations vary');
  const ar = out.models.ar, r = ar.score.r;
  assert.ok(Number.isFinite(r) && r > 0.5 && r < 1);
  assert.ok(Math.abs(r - pearson(out.y, ar.pred)) < 1e-12);
});

test('Pearson r is not defined when the observations are constant', () => {
  const flat = Array.from({ length: 1240 }, () => 10);
  const out = engine.run({ train: flat.slice(0, 1000), test: flat.slice(1000), models: ['climatology'], cfg }).horizons[0];
  assert.ok(Number.isNaN(out.models.climatology.score.r));
});
