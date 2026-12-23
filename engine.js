/* pred-lab engine (Nov 2026). Frugal forecasting models of Cyril Voyant's repositories, without clear sky.
   Pure functions, no DOM: runs in a Web Worker (worker.js) and in Node (checks against the Python reference).
   Conventions follow PV_ELM_pred (utils.py, elm_common.py, blend_*.py, dr_ar_ols.py, dr_elm_ridge.py):
   - the test series follows the learning series in time; index j of the joined series S has phase j mod T;
   - a sample is an issue time t: inputs S[t-LB+1..t], target S[t+h];
   - lag inputs standardized with the mean and sd (ddof = 1) of the learning rows; cyclic sin/cos of the target index;
   - hyperparameters chosen by expanding-window temporal CV (k = 5, 4 folds) on the learning series only;
   - ELM: H = g(X IW' + bias), IW ~ U(-1, 1), bias ~ U(0, 1), target centred and scaled on the fit part,
     beta = (H'H + lam I)^-1 H'z; random generator mulberry32 so that the Python reference gives the same draws.
   Intervals (all models): conformal-style ranks of the out-of-fold errors of CV folds 2 to 4 (the first fold,
     fitted on the first block only, is left out), per horizon; climatology always gets a global interval. */
(function (root) {
  'use strict';
  const E = {};
  // QA preview only. Ranking uses the prepared learning series only, as decided by Cyril.
  // Validation folds therefore share this supervised ranking; the held-out test never enters it.
  E.FEATURE_SELECTION_PREVIEW = true;
  const inputSelections = new WeakMap();
  function selectedInputs(ctx, h) { return inputSelections.get(ctx.cfg)?.get(h) || null; }
  function prepareInputSelection(job, prepared) {
    const c = job.cfg, option = c.inputSelection?.method && c.inputSelection.method !== 'none' ? c.inputSelection : c.pca ? { method: 'pca', keep: 100 * (c.pcaVar ?? 0.95) } : c.inputSelection;
    inputSelections.delete(c);
    if (!option || option.method === 'none') return;
    if (option.method === 'attention') return; // analog attention: all lags of Size kept, no ranking
    if (!['mi', 'pacf', 'pca'].includes(option.method)) throw new Error('Input selection: choose none, mi, pacf or pca.');
    if (!Number.isFinite(option.keep) || option.keep < 1 || option.keep > 100) throw new Error('Input selection: keep must be a percentage from 1 to 100.');
    if (!job.models.some(id => id === 'knn' || id === 'ar' || id === 'arma' || id === 'complexar' || M[id]?.isTree || M[id]?.isELM || M[id]?.isELMv)) return;
    const learning = Array.from(prepared.S.subarray(0, prepared.Ntr));
    const filters = root.FrugalCastFilters || (typeof require === 'function' ? require('./filters.js') : null);
    if (!filters) throw new Error('Input selection preview: filters.js was not loaded.');
    const pool = c.opt.inputs ? Math.max(...E.inputOptions(c.T)) : c.lbFixed, byHorizon = new Map();
    if (!Number.isInteger(pool) || pool < 1) throw new Error('Input reduction: invalid input size.');
    for (const h of c.horizons) {
      if (option.method === 'pca') {
        byHorizon.set(h, { method: 'pca', keep: option.keep, pool, lags: Array.from({ length: pool }, (_, i) => i + 1) });
        continue;
      }
      const ranking = option.method === 'mi' ? filters.rankMI(learning, pool, h) : filters.rankPACF(learning, pool, h);
      byHorizon.set(h, { method: option.method, keep: option.keep, pool, rankedOn: 'prepared learning series', preparation: c.prep || 'none', lags: filters.keepLags(ranking, option.keep),
        scores: ranking.scores, nmi: ranking.ranking.slice().sort((a, b) => a.lag - b.lag).map(x => x.nmi ?? null),
        bins: ranking.bins, n: ranking.n, notes: ranking.notes, algorithm: ranking.algorithm || 'histograms',
        fallbackReason: ranking.fallbackReason, undefinedLags: ranking.ranking.filter(x => x.valid === false).map(x => x.lag) });
    }
    inputSelections.set(c, byHorizon);
  }
  function chosenInputDetails(ctx, h, row) {
    const selection = selectedInputs(ctx, h), chosen = {};
    if (selection) Object.assign(chosen, { inputs: selection.lags.length, maxLag: Math.max(...selection.lags),
      lags: selection.lags.slice(), inputSelection: selection.method, inputKeep: selection.keep });
    if (row?.P) Object.assign(chosen, { 'PCA components': row.k,
      pcaComponents: row.k, pcaVariance: row.explainedVariance, pcaKeep: selection?.keep });
    return chosen;
  }

  // Descriptive metadata is requested by the UI/kit capture hook; scientific outputs
  // from E.run remain byte-for-byte unchanged when reduction is off.
  E.inputMetadata=function(id,r,cfg,h){
    const state=r.fittedState||{},chosen=r.chosen||{};
    if(id==='par'&&state.W)return {kind:'optimized',criterion:'BIC',byPhase:state.W.map((w,phase)=>({phase,order:state.orders?.[phase]??w.length,lags:Array.from({length:state.orders?.[phase]??w.length},(_,i)=>i+1),zeroCoefficients:Array.from(w).every(v=>v===0)})),recursive:state.strategy!=='direct-par',strategy:state.strategy||'recursive-par',attention:state.attention};
    if(id==='arma'&&state.phi)return {kind:state.selectionMethod||'optimized',criterion:state.selectedLags?'reduction':cfg.opt.inputs?'CV':'fixed',order:state.phi.length,lags:state.selectedLags||Array.from({length:state.phi.length},(_,i)=>i+1),recursive:state.strategy!=='direct-hr',strategy:state.strategy||'recursive-moments',innovationLag:state.strategy==='direct-hr'?0:1,hrOrder:state.hrOrder,attention:state.attention};
    const row=state.row||state.complexRow;
    if(row){const lags=row.lags?Array.from(row.lags).sort((a,b)=>a-b):Array.from({length:row.mu.length},(_,i)=>i+1);
      return {kind:chosen.inputSelection||'none',criterion:chosen.inputSelection?'reduction':cfg.opt.inputs?'CV':'fixed',lags,keep:chosen.inputKeep,pcaComponents:row.P?row.k:undefined,explainedVariance:row.explainedVariance,pcaDefinition:row.pcaDefinition,attention:row.attention};}
    if(M[id]?.isTree)return {kind:chosen.inputSelection||'none',criterion:chosen.inputSelection?'reduction':cfg.opt.inputs?'CV':'fixed',lags:state.lags.slice().reverse(),keep:chosen.inputKeep};
    if(id==='complexar')return {kind:'none',criterion:'article',lags:[1,2,3,4,5,6],attention:state.attention};
    if(id==='artu')return {kind:'none',criterion:'article',lags:[1,h+1]};
    if(['persistence','cliper'].includes(id))return {kind:'none',criterion:'fixed',lags:[1]};
    if(['cyclic','blendcorr','blendls','gap'].includes(id)){const lag=cfg.T*Math.ceil(h/cfg.T)-h+1;return {kind:'none',criterion:'fixed',lags:id==='cyclic'?[lag]:[...new Set([1,lag])].sort((a,b)=>a-b)};}
    if(id==='es'&&state.mx)return {kind:'optimized',criterion:cfg.opt.smooth?'CV':'fixed',lags:Array.from({length:state.mx},(_,i)=>i+1)};
    return null;
  };

  // ---------- random numbers (same as the Python reference) ----------
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0; let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  E.mulberry32 = mulberry32;

  // ---------- parsing ----------
  /* Accepts values separated by new lines, spaces, tabs or semicolons; a decimal comma (12,5) is read as 12.5.
     Commas are separators only when a token holds several of them or mixes them with a dot (1.2,3.4).
     Returns {values} or {error} with the exact place of the first problem. */
  E.parse = function (text, label, maxN) {
    const values = [];
    if (!text || !text.trim()) return { error: label + ': nothing pasted.' };
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    for (let li = 0; li < lines.length; li++) {
      const raw = lines[li].trim();
      if (!raw) continue;
      for (let tok of raw.split(/[;\s]+/)) {
        if (!tok) continue;
        let parts = [tok];
        const nc = (tok.match(/,/g) || []).length;
        if (nc > 1 || (nc === 1 && tok.includes('.'))) parts = tok.split(',').filter(Boolean);
        for (let p of parts) {
          const q = p.replace(',', '.');
          if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(q)) {
            const what = /^(nan|na|n\/a|null|none|-|\?)$/i.test(p) ? 'a missing value' : 'not a number';
            return { error: `${label}: line ${li + 1}, value "${p}" is ${what}. Remove it or replace it with a number (missing values are not filled in automatically).` };
          }
          const x = parseFloat(q);
          if (!Number.isFinite(x)) return { error: `${label}: line ${li + 1}, value "${p}" is too large to be a number here.` };
          values.push(x);
          if (maxN && values.length > maxN) return { error: `${label}: more than ${maxN.toLocaleString('en')} values. Keep ${/forecast/i.test(label) ? 'the first' : 'the last'} ${maxN.toLocaleString('en')}${maxN < 50000 ? ', or send the series as a job file or link (up to 50,000 values)' : ''}, or use FrugalCast Local (no fixed limit).` };
        }
      }
    }
    return { values };
  };

  // ---------- small linear algebra ----------
  function cholSolve(A, n, b, ld) { // A: n x n block (row stride ld), symmetric positive definite; returns x or null
    const L = new Float64Array(n * n);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j <= i; j++) {
        let s = A[i * ld + j];
        for (let k = 0; k < j; k++) s -= L[i * n + k] * L[j * n + k];
        if (i === j) { if (!(s > 0)) return null; L[i * n + i] = Math.sqrt(s); }
        else L[i * n + j] = s / L[j * n + j];
      }
    }
    const y = new Float64Array(n);
    for (let i = 0; i < n; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= L[i * n + k] * y[k]; y[i] = s / L[i * n + i]; }
    const x = new Float64Array(n);
    for (let i = n - 1; i >= 0; i--) { let s = y[i]; for (let k = i + 1; k < n; k++) s -= L[k * n + i] * x[k]; x[i] = s / L[i * n + i]; }
    return x;
  }
  function luSolve(A0, n, b0, ld) { // Gaussian elimination with partial pivoting, fallback
    const A = new Float64Array(n * n), b = Float64Array.from(b0.subarray ? b0.subarray(0, n) : b0.slice(0, n));
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) A[i * n + j] = A0[i * ld + j];
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r * n + c]) > Math.abs(A[p * n + c])) p = r;
      if (Math.abs(A[p * n + c]) < 1e-300) return null;
      if (p !== c) { for (let k = 0; k < n; k++) { const t = A[c * n + k]; A[c * n + k] = A[p * n + k]; A[p * n + k] = t; } const t = b[c]; b[c] = b[p]; b[p] = t; }
      for (let r = c + 1; r < n; r++) { const f = A[r * n + c] / A[c * n + c]; if (!f) continue; for (let k = c; k < n; k++) A[r * n + k] -= f * A[c * n + k]; b[r] -= f * b[c]; }
    }
    const x = new Float64Array(n);
    for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let k = i + 1; k < n; k++) s -= A[i * n + k] * x[k]; x[i] = s / A[i * n + i]; }
    return x;
  }
  function solveSym(A, n, b, ld) { return cholSolve(A, n, b, ld) || luSolve(A, n, b, ld); }
  function applyHouseholder(A, m, k, tau, vector, offset) {
    const col = k * m;
    let dot = vector[offset + k];
    for (let i = k + 1; i < m; i++) dot += A[col + i] * vector[offset + i];
    dot *= tau;
    vector[offset + k] -= dot;
    for (let i = k + 1; i < m; i++) vector[offset + i] -= A[col + i] * dot;
  }

  function qrReduce(A, m, n, rhs) {
    const reflectors = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      const col = k * m, first = A[col + k];
      let norm2 = 0;
      for (let i = k; i < m; i++) norm2 += A[col + i] ** 2;
      const norm = Math.sqrt(norm2);
      if (!norm) continue;
      const diagonal = first >= 0 ? -norm : norm;
      const lead = first - diagonal, tau = (diagonal - first) / diagonal;
      reflectors[k] = tau;
      A[col + k] = diagonal;
      for (let i = k + 1; i < m; i++) A[col + i] /= lead;
      for (let j = k + 1; j < n; j++) applyHouseholder(A, m, k, tau, A, j * m);
      if (rhs) applyHouseholder(A, m, k, tau, rhs, 0);
    }
    return reflectors;
  }

  /* Unregularized minimum-norm least squares: Householder QR reduces the
     rectangular design before a one-sided Jacobi SVD of the small R factor.
     The singular-value cutoff is the NumPy lstsq default, eps*max(m,n)*sigma_max.
     Weighting is applied to the design and response, never via normal equations. */
  function leastSquares(m, n, value, y, weights = null) {
    const size = Math.min(m, n), tall = m >= n, leading = Math.max(m, n);
    const empty = () => Object.assign(new Float64Array(n), { rank: 0 });
    if (!size) return empty();
    const A = new Float64Array(m * n), rhs = new Float64Array(m);
    let magnitude = 0;
    for (let i = 0; i < m; i++) {
      const weight = weights ? Math.sqrt(weights[i]) : 1;
      rhs[i] = y[i] * weight;
      for (let j = 0; j < n; j++) {
        const a = value(i, j) * weight;
        A[tall ? j * m + i : i * n + j] = a;
        magnitude = Math.max(magnitude, Math.abs(a));
      }
    }
    if (!magnitude) return empty();
    for (let i = 0; i < A.length; i++) A[i] /= magnitude;
    for (let i = 0; i < m; i++) rhs[i] /= magnitude;
    // If wide, factor A^T = Q R and solve R^T z = y, then recover beta = Q [z; 0].
    const reflectors = qrReduce(A, leading, size, tall ? rhs : null);
    const R = new Float64Array(size * size);
    for (let j = 0; j < size; j++) for (let i = 0; i <= j; i++) {
      R[tall ? j * size + i : i * size + j] = A[j * leading + i];
    }
    const fit = jacobiMinimum(R, rhs, size, Number.EPSILON * leading);
    if (tall) return fit;
    const beta = empty();
    beta.set(fit);
    beta.rank = fit.rank;
    for (let k = size - 1; k >= 0; k--) {
      if (reflectors[k]) applyHouseholder(A, leading, k, reflectors[k], beta, 0);
    }
    return beta;
  }

  function jacobiMinimum(R, rhs, n, rcond) {
    const V = new Float64Array(n * n);
    let largestColumn = 0;
    for (let j = 0; j < n; j++) {
      V[j * n + j] = 1;
      let norm2 = 0;
      for (let i = 0; i < n; i++) norm2 += R[j * n + i] ** 2;
      largestColumn = Math.max(largestColumn, Math.sqrt(norm2));
    }
    const negligible = (rcond * largestColumn) ** 2;
    let converged = false;
    for (let sweep = 0; sweep < 60; sweep++) {
      let rotations = 0;
      for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
        const i = p * n, j = q * n;
        let aa = 0, bb = 0, ab = 0;
        for (let k = 0; k < n; k++) {
          const a = R[i + k], b = R[j + k];
          aa += a * a;
          bb += b * b;
          ab += a * b;
        }
        if (Math.min(aa, bb) <= negligible || Math.abs(ab) <= 4 * Number.EPSILON * Math.sqrt(aa * bb)) continue;
        const tau = (bb - aa) / (2 * ab);
        const t = (tau >= 0 ? 1 : -1) / (Math.abs(tau) + Math.hypot(1, tau));
        const c = 1 / Math.hypot(1, t), s = c * t;
        for (let k = 0; k < n; k++) {
          const a = R[i + k], b = R[j + k];
          R[i + k] = c * a - s * b;
          R[j + k] = s * a + c * b;
        }
        const vp = p * n, vq = q * n;
        for (let k = 0; k < n; k++) {
          const a = V[vp + k], b = V[vq + k];
          V[vp + k] = c * a - s * b;
          V[vq + k] = s * a + c * b;
        }
        rotations++;
      }
      if (!rotations) { converged = true; break; }
    }
    if (!converged) throw new Error('The least-squares SVD did not converge.');
    const norms = new Float64Array(n);
    let maxNorm = 0;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) norms[j] += R[j * n + i] ** 2;
      maxNorm = Math.max(maxNorm, norms[j]);
    }
    const threshold = rcond * rcond * maxNorm, beta = new Float64Array(n);
    let rank = 0;
    for (let j = 0; j < n; j++) {
      if (norms[j] <= threshold) continue;
      rank++;
      let dot = 0;
      for (let i = 0; i < n; i++) dot += R[j * n + i] * rhs[i];
      const factor = dot / norms[j];
      for (let i = 0; i < n; i++) beta[i] += V[j * n + i] * factor;
    }
    beta.rank = rank;
    return beta;
  }

  function lstsq(rows, y, d) {
    return leastSquares(rows.length, d, (i, j) => rows[i][j], y);
  }
  E.lstsq = lstsq;

  // ---------- statistics ----------
  const mean = a => { let s = 0; for (const v of a) s += v; return s / a.length; };
  const sd1 = a => { const m = mean(a); let s = 0; for (const v of a) s += (v - m) * (v - m); return Math.sqrt(s / (a.length - 1)); };
  function quantile(sorted, p) { // linear interpolation (numpy default)
    const n = sorted.length; if (!n) return NaN;
    const x = p * (n - 1), i = Math.floor(x), f = x - i;
    return i + 1 < n ? sorted[i] * (1 - f) + sorted[i + 1] * f : sorted[n - 1];
  }
  E.quantile = quantile;

  // ---------- activations ----------
  const ACT = {
    sigmoid: x => 1 / (1 + Math.exp(-x)),
    tanh: x => Math.tanh(x),
    relu: x => (x > 0 ? x : 0),
    sine: x => Math.sin(x),
    gaussian: x => Math.exp(-x * x),
  };
  E.ACTIVATIONS = Object.keys(ACT);

  // ---------- context: joined series, samples, features ----------
  /* cfg: {T, weekly, annual, cycles (2.0.0: other cycles, in steps, at most two extra cycles in all), dayShift (1.9.0: first value's place in its day, in steps), horizons:[...], lbOpts:[...], nhOpts:[...], lamOpts:[...], ncand, act, qlo, qhi, norm, seed, folds} */
  E.context = function (train, test, cfg) {
    const S = Float64Array.from(train.concat(test)), Ntr = train.length, N = S.length;
    const nonneg = train.every(v => v >= 0);
    return { S, Ntr, N, cfg, nonneg, T: cfg.T };
  };
  E.inputOptions = function (T, periods = 1) { // engine 1.3.0 (Cyril, 2026-11-26): one period at most, T/10, T/4, T/2 and T past values, capped at 500;
    // 1.1.0-1.2.0 used 0.5 to 2 periods (125 to 500 lags for 5-minute data, too long a memory: persistence won).
    // Without a period (or T < 8), M = 32: 3, 8, 16, 32 lags. FrugalCast Local may ask for 2 periods (periods = 2: longer learning).
    const M = T < 8 ? 32 : Math.min(periods * T, 500);
    return [...new Set([0.1, 0.25, 0.5, 1].map(k => Math.max(1, Math.round(k * M))))];
  };
  /* issue times: learning samples (target inside the learning series) and forecast samples (target in the test series).
     t0 leaves room for the longest input window and for one cycle, so that every model is scored on the same samples. */
  E.samples = function (ctx, h) {
    // the inputs actually offered (a fixed value outside the grid, or 2 periods in FrugalCast Local, may be longer than the default grid)
    const T = ctx.T, selection = selectedInputs(ctx, h);
    const lbMax = Math.max(...(ctx.cfg && ctx.cfg.lbOpts || E.inputOptions(T)), selection ? selection.pool : 0);
    // also room for ARTU (t - h) and for the longest exponential smoothing window (48 values)
    const t0 = Math.max(lbMax - 1, T * Math.ceil(h / Math.max(T, 1)) - h, h, 47, 0);
    const tr = [], te = [];
    for (let t = t0; t + h <= ctx.Ntr - 1; t++) tr.push(t);
    // The last learning observation is available at the first scored issue time. With cfg.gap (the test series
    // was taken later, for instance one year after: Cyril, 2026-11-25), the first issue time leaves a whole input window
    // inside the test series, so that no input comes from the learning series.
    // 2.0: with FrugalCast-FM in the run, an origin needs its 96-value window in a contiguous part (Cyril 2026-12-18)
    const fm0 = ctx.fmH && ctx.fmH.has(h) ? FM_PAST - 1 : 0; // only at the horizons where FrugalCast-FM takes part (Codex D2)
    for (let t = ctx.cfg && ctx.cfg.gap ? ctx.Ntr + Math.max(t0, fm0) : Math.max(ctx.Ntr - 1, t0, fm0); t + h < ctx.N; t++) te.push(t);
    return { tr, te };
  };
  E.folds = function (n, k) { // expanding window, as temporal_cv_splits of elm_common.py
    k = k || 5; const b = []; for (let j = 0; j <= k; j++) b.push(Math.round(n * j / k));
    const out = []; for (let i = 1; i < k; i++) if (b[i + 1] > b[i] && b[i] > 0) out.push([b[i], b[i + 1]]);
    return out;
  };
  E.purgedFolds = function (issues, h, k) {
    return E.folds(issues.length, k).flatMap(([a, b]) => {
      let fitEnd = a;
      // An adjustment label must precede the first validation issue strictly.
      while (fitEnd && issues[fitEnd - 1] + h >= issues[a]) fitEnd--;
      return fitEnd > 1 ? [{ a, b, fitEnd }] : [];
    });
  };

  const BC = typeof module==='object'&&module.exports ? require('./boxcox.js') : root.FrugalCastBoxCox;
  E.boxcox = BC;
  const bcContexts=new WeakMap();
  function boxcoxContext(raw,ntrain){
    let cache=bcContexts.get(raw);if(!cache){cache=new Map();bcContexts.set(raw,cache);}
    if(!cache.has(ntrain)){
      const fit=BC.fit(raw.subarray(0,ntrain)),values=raw.map(v=>BC.forward(v,fit.boxcoxLambda));
      if(!values.every(Number.isFinite))throw new Error('Box-Cox transformed values exceed the finite numeric range. Change the data units or disable Box-Cox.');
      cache.set(ntrain,{fit,values});
    }
    return cache.get(ntrain);
  }
  const cvScale=ctx=>ctx.boxcox?1:ctx.scale;
  function boxcoxForwardLimit(v,lambda){
    if(v===0)return lambda>0?-1/lambda:-Infinity;
    if(v===Infinity)return lambda<0?-1/lambda:Infinity;
    return BC.forward(v,lambda);
  }
  function attachCalibration(fold,ctx,original,h){
    if(!ctx.boxcox)return fold;
    const lambda=ctx.boxcox.boxcoxLambda;
    // Final lambda is used only to express OOF errors in one calibration space.
    // The CV score and every fit use the fold's own transformation instead.
    fold.calibrationAt=(t,prediction)=>
      (BC.forward(original[t+h],lambda)-boxcoxForwardLimit(fold.context.toOriginal(prediction,t+h),lambda))/ctx.scale;
    return fold;
  }
  function inverseBoxcoxDistribution(pred,bd,lambda,clip){
    const counts={forecast:{},lower:{},upper:{},centiles:{}},back=z=>clip(BC.inverse(z,lambda));
    const counted=(z,where)=>{
      const value=back(z),kind=lambda!==0&&lambda*z+1<=0?(lambda>0?'zero-extension':'unbounded-extension'):
        Number.isFinite(z)&&value===Infinity?'overflow':Number.isFinite(z)&&value===0?'underflow':Number.isNaN(value)?'invalid':null;
      if(kind)counts[where][kind]=(counts[where][kind]||0)+1;
      return value;
    };
    const point=pred.map(z=>counted(z,'forecast')),lo=bd.lo.map(z=>counted(z,'lower')),hi=bd.hi.map(z=>counted(z,'upper'));
    for(let i=0;i<pred.length;i++)for(let k=0;k<99;k++)counted(bd.cq(i,k),'centiles');
    const total=Object.values(counts).reduce((s,c)=>s+Object.values(c).reduce((a,b)=>a+b,0),0),notes={...bd.notes};
    if(total)notes.boxcoxDomain=`Box-Cox inverse: ${total} extended, overflowing or underflowing values across forecasts, bounds and the 99 centiles; see boxcox.counts. Zero and unbounded extensions follow the inverse domain. Some scores can be infinite.`;
    return {pred:point,counts,band:{...bd,lo,hi,notes,cq:(i,k)=>back(bd.cq(i,k)),
      pitSpan:(y,i)=>bd.pitSpan(boxcoxForwardLimit(y,lambda),i)}};
  }

  function preparedContext(raw, ntrain, cfg, forecastStart = ntrain) {
    const originalRaw=raw,bc=cfg.boxcox?boxcoxContext(raw,ntrain):null;
    if(bc)raw=bc.values;
    const train = raw.subarray(0, ntrain);
    const center = cfg.prep === 'center' || cfg.prep === 'standard' ? mean(train) : 0;
    const scale = cfg.prep === 'standard' ? (sd1(train) || 1) : 1;
    // 'profile': additive mean profile, prof[k] = mean of the learning values at phase k = j mod T (same phase as timeFeat)
    let prof = null;
    if (cfg.prep === 'profile') {
      const T = cfg.T;
      if (!(T >= 2)) throw new Error('Remove the mean profile needs a period: declare the number of steps per period, or choose another preparation.');
      if (ntrain < T) throw new Error('Remove the mean profile needs at least one full period in the learning series.');
      const sum = new Float64Array(T), cnt = new Float64Array(T);
      for (let j = 0; j < ntrain; j++) { sum[j % T] += raw[j]; cnt[j % T]++; }
      prof = Float64Array.from(sum, (v, k) => v / cnt[k]);
    }
    const level = j => center + (prof ? prof[j % prof.length] : 0);
    const S = prof ? raw.map((v, j) => v - prof[j % prof.length])
      : center !== 0 || scale !== 1 ? raw.map(v => (v - center) / scale) : raw;
    const nonneg = S.subarray(0, ntrain).every(v => v >= 0);
    const origNonneg = originalRaw.subarray(0,ntrain).every(v => v >= 0);
    // 1.8.0 (Cyril, 2026-12-05): clip is off by default and on by default for solar series; an explicit cfg.clip always wins.
    const clip = clipOn(cfg) && origNonneg ? (v => Math.max(0, v)) : (v => v);
    // toOriginal(v, j): back to the units of the series for a forecast whose target is at index j
    return { raw, S, Ntr: ntrain, N: raw.length, cfg, T: cfg.T, center, scale, prof, nonneg, origNonneg, clip,
      toOriginal: (v, j) => clip(bc?BC.inverse(v*scale+level(j),bc.fit.boxcoxLambda):v*scale+level(j)),
      ...(bc?{boxcox:bc.fit,toTransformed:(v,j)=>v*scale+level(j)}:{}),
      // clock position of value j: with a test series taken later (cfg.gap), its values are counted from its own first value,
      // which starts at the hour (and, with cfg.gapSameDay, on the day of the year) of the first learning value
      pos: j => cfg.gap && j >= forecastStart ? j - forecastStart : j };
  }
  function timeFeat(ctx, j) {
    const T = ctx.T, c = ctx.cfg, f = [];
    if (ctx.pos) j = ctx.pos(j);
    if (T >= 2 && c.hourly !== false) { const a = 2 * Math.PI * (j % T) / T; f.push(Math.sin(a), Math.cos(a)); }
    if (T < 2) return f; // non-periodic series: no time features
    // 1.9.0 (U2): cfg.dayShift = place of the first learning value in its day (in steps, 0 to T - 1, from the dates): the day
    // changes at midnight, not at the hour of the first value. 0 without dates (the day starts at the first value).
    const sh = Number.isInteger(c.dayShift) && c.dayShift > 0 && c.dayShift < T ? c.dayShift : 0;
    if (c.weekly) { const a = 2 * Math.PI * (Math.floor((j + sh) / T) % 7) / 7; f.push(Math.sin(a), Math.cos(a)); } // day of the week, 0 to 6 from the first day (Cyril, 2026-11-25: one value per day, not the hour in the week)
    if (c.annual) { const d = Math.floor((j + sh) / T) % 365, a = 2 * Math.PI * d / 365; /* 365 days, as the average year of PAR (Cyril, 2026-12-09) */ f.push(Math.sin(a), Math.cos(a)); }
    for (const n of c.cycles || []) { const a = 2 * Math.PI * (j % n) / n; f.push(Math.sin(a), Math.cos(a)); } // 2.0: any other cycle, in steps
    return f;
  }
  /* design rows for issue times `ts`: standardized lags (stats of the learning rows `trTs`) + time features of the target */
  /* Analog attention, FrugalCast extension: b = 1 on standardized lags,
     fixed by Cyril on 2026-12-02 to avoid bandwidth search. No proxy fit,
     validation selection or automatic Off. Choosing input method None
     disables attention. PAR chooses the order of its weighted lags by BIC.
     Weights: alpha_j proportional to exp(-(v[0]-v[j])^2); existing lag j is multiplied by sqrt(L alpha_j), no extra mean. */
  const NW_WIDTH = 1;
  const NW_GRID = [NW_WIDTH]; // compatibility export: one fixed value, not a search
  function nwWeights(v, hw) {
    const L = v.length, a = new Float64Array(L);
    if (!Number.isFinite(hw)) return a.fill(1 / L);
    let mx = -Infinity, z = 0;
    for (let j = 0; j < L; j++) { a[j] = -((v[0] - v[j]) ** 2) / (hw * hw); if (a[j] > mx) mx = a[j]; }
    for (let j = 0; j < L; j++) { a[j] = Math.exp(a[j] - mx); z += a[j]; }
    for (let j = 0; j < L; j++) a[j] /= z;
    return a;
  }
  // NW-inspired diagonal feature weighting, b=1 after preparation/scaling.
  // A window uses its own weights. Uniform weights give the identity.
  function nwGate(v, b = 1) {
    const a = nwWeights(v, b), L = v.length;
    if (a.every(weight => weight === a[0])) return v.slice(); // uniform weights: exact floating-point identity
    return v.map((value,j) => value * Math.sqrt(L * a[j]));
  }
  E.nwGate = nwGate;
  function nwGateUnits(values, scale) {
    const weights = nwWeights(values.map(v => v / scale), 1), L = values.length;
    if (weights.every(weight => weight === weights[0])) return values.slice();
    return values.map((value,j) => value * Math.sqrt(L * weights[j]));
  }
  function attentionOn(ctx) { return ctx.cfg.inputSelection?.method === 'attention'; }
  function chooseNW(V, _y) { // compatibility name: describes fixed attention, no target-based choice
    const n=V.length,meanWeights=new Float64Array(n?V[0].length:0),meanFactors=new Float64Array(meanWeights.length);
    for(const v of V){const a=nwWeights(v,NW_WIDTH),uniform=a.every(w=>w===a[0]);for(let j=0;j<a.length;j++){meanWeights[j]+=a[j]/n;meanFactors[j]+=(uniform?1:Math.sqrt(a.length*a[j]))/n;}}
    return {method:'NW-inspired lag weighting, one query, latest lag',transform:'weighted-lags',extraInputs:0,rule:'sqrt(L * alpha)',bFixed:true,
      b:NW_WIDTH,bLabel:String(NW_WIDTH),selection:'fixed',grid:[],
      meanWeights:Array.from(meanWeights),meanFactors:Array.from(meanFactors),rows:n};
  }
  // The shared full-learning context supplies descriptive mean weights only.
  // Each fit computes its actual lag weights from its own standardized lags.
  function chooseAttention(ctx, tag, L, h, ts, build) {
    const main = ctx.attentionMain;
    if (main) {
      const key = `${tag}|${L}|${h}`;
      if (!main.cache.has(key)) { const { V, y } = build(main.ctx, main.tr); main.cache.set(key, chooseNW(V, y)); }
      return main.cache.get(key);
    }
    let sum = 0; for (const t of ts) sum += t;
    const key = `${tag}|${L}|${h}|${ts.length}|${ts[0]}|${ts[ts.length - 1]}|${sum}`;
    const cache = ctx.attentionCache || (ctx.attentionCache = new Map());
    if (!cache.has(key)) { const { V, y } = build(ctx, ts); cache.set(key, chooseNW(V, y)); }
    return cache.get(key);
  }
  function stdLagWindows(c, ts, LB, h) { // the standardized lags of rowMaker (no selection), latest lag first, and targets
    const S = c.S, mu = new Float64Array(LB), sd = new Float64Array(LB);
    for (let k = 0; k < LB; k++) {
      let s = 0; for (const t of ts) s += S[t - LB + 1 + k]; mu[k] = s / ts.length;
      let v = 0; for (const t of ts) { const d = S[t - LB + 1 + k] - mu[k]; v += d * d; }
      sd[k] = Math.sqrt(v / (ts.length - 1)) || 1;
    }
    return { V: ts.map(t => { const r = []; for (let k = LB - 1; k >= 0; k--) r.push((S[t - LB + 1 + k] - mu[k]) / sd[k]); return r; }),
      y: ts.map(t => S[t + h]) };
  }
  E.nwWeights = nwWeights; E.chooseNW = chooseNW; E.NW_GRID = NW_GRID;

  function rowMaker(ctx, trTs, LB, h, withTime, postAttentionScale = true) {
    const selection = selectedInputs(ctx, h);
    const lagNumbers = selection ? selection.lags.slice().sort((a, b) => b - a) : null;
    if (selection) LB = lagNumbers.length;
    const S = ctx.S, mu = new Float64Array(LB), sd = new Float64Array(LB);
    for (let k = 0; k < LB; k++) {
      let s = 0; for (const t of trTs) s += S[lagNumbers ? t - lagNumbers[k] + 1 : t - LB + 1 + k]; mu[k] = s / trTs.length;
      let v = 0; for (const t of trTs) { const d = S[lagNumbers ? t - lagNumbers[k] + 1 : t - LB + 1 + k] - mu[k]; v += d * d; }
      sd[k] = Math.sqrt(v / (trTs.length - 1)) || 1;
    }
    const lags = t => { const r = []; for (let k = 0; k < LB; k++) r.push((S[lagNumbers ? t - lagNumbers[k] + 1 : t - LB + 1 + k] - mu[k]) / sd[k]); return r; };
    // QA PCA: keep a fixed count of components, fitted on this fold's training rows only.
    let P = null, K = LB, explainedVariance = null;
    if (selection?.method === 'pca') {
      const C = new Float64Array(LB * LB);
      for (const t of trTs) { const r = lags(t); for (let i = 0; i < LB; i++) for (let j = 0; j <= i; j++) C[i * LB + j] += r[i] * r[j]; }
      for (let i = 0; i < LB; i++) for (let j = 0; j <= i; j++) { C[i * LB + j] /= (trTs.length - 1); C[j * LB + i] = C[i * LB + j]; }
      const { vals, vecs } = eigSym(C, LB), tot = vals.reduce((a, b) => a + Math.max(b, 0), 0);
      K = Math.max(1, Math.round(selection.keep * LB / 100));
      const cum = vals.slice(0, K).reduce((a, b) => a + Math.max(b, 0), 0);
      explainedVariance = tot > 0 ? cum / tot : 0;
      P = vecs.slice(0, K);
    }
    const att = attentionOn(ctx) && !selection ? chooseAttention(ctx, 'lags', LB, h, trTs, (c, rows) => stdLagWindows(c, rows, LB, h)) : null;
    const attentionMu = att && postAttentionScale ? new Float64Array(LB) : null;
    const attentionSd = att && postAttentionScale ? new Float64Array(LB) : null;
    const gated = t => nwGate(lags(t).reverse(), 1).reverse();
    if(attentionMu){
      const identity=trTs.every(t=>{const x=lags(t),u=gated(t);return x.every((v,j)=>v===u[j]);});
      if(identity)attentionSd.fill(1); // already standardized: avoid a second rounding-only transform
      else {
        for(const t of trTs){const r=gated(t);for(let j=0;j<LB;j++)attentionMu[j]+=r[j]/trTs.length;}
        for(const t of trTs){const r=gated(t);for(let j=0;j<LB;j++)attentionSd[j]+=(r[j]-attentionMu[j])**2;}
        for(let j=0;j<LB;j++)attentionSd[j]=Math.sqrt(attentionSd[j]/(trTs.length-1))||1;
      }
    }
    const f = t => {
      let r = att ? gated(t) : lags(t);
      if(attentionMu)r=r.map((v,j)=>(v-attentionMu[j])/attentionSd[j]);
      if (P) r = P.map(v => { let value = 0; for (let i = 0; i < LB; i++) value += v[i] * r[i]; return value; });
      return withTime ? r.concat(timeFeat(ctx, t + h)) : r;
    };
    f.k = K;
    f.inputCount = LB;
    f.state = { mu, sd, P, k: K };
    if(att)Object.assign(f.state,{attentionMu,attentionSd});
    if (P) Object.assign(f.state, { explainedVariance, componentKeep: selection.keep });
    if (att) f.state.attention = {...att,postStandardization:!!attentionMu};
    if (selection) Object.assign(f.state, { lags: lagNumbers, inputSelection: { method: selection.method, keep: selection.keep, pool: selection.pool } });
    return f;
  }
  /* symmetric eigen-decomposition (cyclic Jacobi); eigenvectors sorted by decreasing eigenvalue */
  function eigSym(A0, n) {
    const A = Float64Array.from(A0), V = new Float64Array(n * n);
    for (let i = 0; i < n; i++) V[i * n + i] = 1;
    for (let sweep = 0; sweep < 60; sweep++) {
      let off = 0; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += A[i * n + j] ** 2;
      if (off < 1e-22) break;
      for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
        const apq = A[p * n + q]; if (Math.abs(apq) < 1e-300) continue;
        const th = (A[q * n + q] - A[p * n + p]) / (2 * apq), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
        for (let k = 0; k < n; k++) { const akp = A[k * n + p], akq = A[k * n + q]; A[k * n + p] = c * akp - s * akq; A[k * n + q] = s * akp + c * akq; }
        for (let k = 0; k < n; k++) { const apk = A[p * n + k], aqk = A[q * n + k]; A[p * n + k] = c * apk - s * aqk; A[q * n + k] = s * apk + c * aqk; }
        for (let k = 0; k < n; k++) { const vkp = V[k * n + p], vkq = V[k * n + q]; V[k * n + p] = c * vkp - s * vkq; V[k * n + q] = s * vkp + c * vkq; }
      }
    }
    const idx = [...Array(n).keys()].sort((a, b) => A[b * n + b] - A[a * n + a]);
    return { vals: idx.map(i => A[i * n + i]), vecs: idx.map(i => { const v = []; for (let k = 0; k < n; k++) v.push(V[k * n + i]); return v; }) };
  }
  E.eigSym = eigSym;
  function acf(x, k) { // numpy-style autocorrelation at lag k, as in the ARTU code
    const m = mean(x); let num = 0, den = 0;
    for (let i = 0; i < x.length; i++) { const d = x[i] - m; den += d * d; if (i + k < x.length) num += d * (x[i + k] - m); }
    return den > 0 ? num / den : 0;
  }
  const fitSeries = (ctx, ts, h) => Array.from(ctx.S.subarray(0, ts[ts.length - 1] + h + 1)); // values known when fitting
  function designRows(f, ts, LB, padPca) {
    LB = f.inputCount === undefined ? LB : f.inputCount;
    if (!padPca || f.k === LB) return ts.map(f);
    // Keep one random input layer across folds whose PCA retain different numbers of components.
    const zeros = new Array(LB - f.k).fill(0);
    return ts.map(t => { const row = f(t); return row.slice(0, f.k).concat(zeros, row.slice(f.k)); });
  }
  function design(ctx, ts, trTs, LB, h, withTime, padPca = false) {
    return designRows(rowMaker(ctx, trTs, LB, h, withTime), ts, LB, padPca);
  }

  // ---------- the cycle (no clear sky): helpers ----------
  const cyc = (ctx, t, h) => t + h - ctx.T * Math.ceil(h / ctx.T); // same phase, last cycle known at issue time
  function profile(ctx, upto) { // mean value per phase over S[0..upto]
    const T = ctx.T, s = new Float64Array(T), n = new Float64Array(T);
    for (let j = 0; j <= upto; j++) { s[j % T] += ctx.S[j]; n[j % T]++; }
    for (let p = 0; p < T; p++) s[p] = n[p] ? s[p] / n[p] : 0;
    return s;
  }

  /* ---------- models ----------
     Each model: fit(ctx, h, fitTs, p) -> predictor(t) ; fitTs = learning issue times usable for fitting (targets known).
     `grid(ctx)` lists the hyperparameter combinations searched by CV (one entry = fixed). */
  const REF = 'https://www.cyrilvoyant.com';
  const M = {};
  const fitted = (predict, state) => Object.assign(predict, { state });
  M.persistence = {
    name: 'Persistence', family: 'Persistence', ref: [REF + '/latest-publications-and-news/nice-forecast-evaluation/', 'NICE: errors relative to persistence'],
    rawOnly: true, // a reference: always the plain value of the series, whatever the preparation
    fit: ctx => fitted(t => ctx.S[t], {}),
  };
  M.cyclic = {
    name: 'Cyclic persistence', family: 'Persistence', needsCycle: true, ref: [REF + '/tools/forecast-comparison/', 'Compare forecasts'],
    fit: (ctx, h) => fitted(t => ctx.S[cyc(ctx, t, h)], {}),
  };
  M.climatology = {
    name: 'Climatology', family: 'Persistence', rawOnly: true, globalBand: true, ref: [REF + '/stories/solar-forecast-baseline-deep-learning/', 'Which baseline must a model beat?'],
    fit: (ctx, h, ts) => { const m = mean(ts.map(t => ctx.S[t + h])); return fitted(() => m, { m }); },
  };
  M.cycleclim = {
    name: 'Cyclic climatology (mean daily profile)', family: 'Persistence', needsCycle: true, ref: [REF + '/stories/variability-memory-forecastability/', 'Which forecast for which signal?'],
    fit: (ctx, h, ts) => { const c = profile(ctx, ts[ts.length - 1] + h); return fitted(t => c[(t + h) % ctx.T], { c }); },
  };
  M.cliper = {
    name: 'CLIPER', family: 'Persistence', ref: [REF + '/stories/solar-forecast-baseline-deep-learning/', 'Benchmarks for solar forecasting'],
    fit: (ctx, h, ts) => { // rho = autocorrelation at lag h on the fit targets; y = rho x_t + (1 - rho) mean
      const a = ts.map(t => ctx.S[t]), b = ts.map(t => ctx.S[t + h]), ma = mean(a), mb = mean(b);
      let sab = 0, saa = 0, sbb = 0; for (let i = 0; i < a.length; i++) { sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; sbb += (b[i] - mb) ** 2; }
      const rho = saa > 0 && sbb > 0 ? sab / Math.sqrt(saa * sbb) : 0, m = mb;
      return fitted(t => rho * ctx.S[t] + (1 - rho) * m, { rho, m });
    },
  };
  M.blendcorr = {
    name: 'BLEND (λ from the phase correlation)', family: 'Persistence', needsCycle: true, ref: [REF + '/tools/forecast-comparison/', 'BLEND: cyclostationary persistence'],
    fit: (ctx, h, ts) => { // compute_cyclic_correlation (blend_correlation.py): rho per issue phase, lam = (1 + rho)/2 on the cyclic term
      const T = ctx.T, S = ctx.S, end = ts[ts.length - 1] + h, lam = new Float64Array(T).fill(0.5);
      for (let phi = 0; phi < T; phi++) {
        const x = [], y = [];
        for (let t = phi; t <= end - h; t += T) { const c = cyc(ctx, t, h); if (c >= 0) { x.push(S[t]); y.push(S[c]); } }
        if (x.length < 3) continue;
        const mx = mean(x), my = mean(y); let sxy = 0, sxx = 0, syy = 0;
        for (let i = 0; i < x.length; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
        if (sxx < 1e-24 || syy < 1e-24) { lam[phi] = 0.5; continue; }
        lam[phi] = Math.min(1, Math.max(0, 0.5 * (1 + sxy / Math.sqrt(sxx * syy))));
      }
      return fitted(t => { const l = lam[t % T]; return l * S[cyc(ctx, t, h)] + (1 - l) * S[t]; }, { lam });
    },
  };
  M.blendls = {
    name: 'BLEND (λ by least squares)', family: 'Persistence', needsCycle: true, ref: [REF + '/tools/forecast-comparison/', 'BLEND: cyclostationary persistence'],
    fit: (ctx, h, ts) => { // fit_blend_lambda_per_phase (blend_optimisation.py): lam on P, per target phase, clipped to [0, 1]
      const T = ctx.T, S = ctx.S, end = ts[ts.length - 1] + h, lam = new Float64Array(T).fill(0.5);
      for (let k = 0; k < T; k++) {
        let num = 0, den = 0, n = 0;
        for (let t = ((k - h) % T + T) % T; t <= end - h; t += T) {
          const c = cyc(ctx, t, h); if (c < 0) continue;
          const d = S[c] - S[t]; num += (S[c] - S[t + h]) * d; den += d * d; n++;
        }
        if (n >= 3 && den >= 1e-12) lam[k] = Math.min(1, Math.max(0, num / den));
      }
      return fitted(t => { const l = lam[(t + h) % T]; return l * S[t] + (1 - l) * S[cyc(ctx, t, h)]; }, { lam });
    },
  };
  M.gap = {
    name: 'Smart persistence (gap to the mean profile)', family: 'Persistence', needsCycle: true, ref: [REF + '/stories/variability-memory-forecastability/', 'Difference to the cycle'],
    // predict_P_smart.m: y(t+h) = y(t) + CS(t+h) - CS(t), with the mean profile per phase in place of the clear sky
    fit: (ctx, h, ts) => { const c = profile(ctx, ts[ts.length - 1] + h), T = ctx.T; return fitted(t => c[(t + h) % T] + ctx.S[t] - c[t % T], { c }); },
  };
  M.ar = {
    name: 'AR (least squares)', family: 'Classical', usesInputs: true, ref: [REF + '/teaching/solar-forecasting-course/', 'Solar forecasting course: AR models'],
    fit: (ctx, h, ts, p) => { // dr_ar_ols.py: [1, standardized lags, time features], lstsq
      const row = rowMaker(ctx, ts, p.LB, h, true), X = ts.map(t => [1].concat(row(t)));
      const w = lstsq(X, ts.map(t => ctx.S[t + h]), X[0].length);
      return fitted(t => { const r = [1].concat(row(t)); let s = 0; for (let i = 0; i < r.length; i++) s += r[i] * w[i]; return s; }, { row: row.state, w });
    },
  };

  /* --- benchmark paper (Voyant et al., Renewable Energy 191, 2022, ARTU.pdf). The paper works on the clear-sky index kappa;
     without a clear sky, kappa is the series itself (I_CS = 1), as the paper allows for "any kind of time series".
     The bound min(., beta) and the night filtering, which need I_CS, are dropped. --- */
  const BENCH = [REF + '/latest-publications-and-news/forecasting-with-less/', 'Benchmarks for time series forecasting'];
  M.es = {
    name: 'Exponential smoothing (ES)', family: 'Persistence', ref: BENCH,
    grid: ctx => ctx.cfg.opt.smooth ? [10, 24, 48].map(mx => ({ window: mx })) : [{ window: 24 }], // Algorithm 4: max in [10, 48]; 24 or chosen by CV
    fit: (ctx, h, ts, p) => {
      const S = ctx.S, x = fitSeries(ctx, ts, h), kb = mean(x), rho = acf(x, h), mx = p.window;
      return fitted(t => { let s = 0; for (let i = 0; i < mx; i++) s += (1 - rho) ** i * (t - i >= 0 ? S[t - i] : kb); return rho * s + kb * (1 - rho) ** mx; }, { kb, rho, mx });
    },
  };
  const KA = (typeof module !== 'undefined' && module.exports) ? require('./kalpha.js') : root.PRED_KALPHA;
  function kalpha(r1, r2) { // interp2 of K_alpha.m: rows rho(h), columns rho(2h), grid -1:0.05:1, bilinear
    const at = (Z, r, c) => Z[r][c], cl = v => Math.min(40, Math.max(0, (Math.min(1, Math.max(-1, v)) + 1) / 0.05));
    const fi = cl(r1), fj = cl(r2), i = Math.min(39, Math.floor(fi)), j = Math.min(39, Math.floor(fj)), u = fi - i, v = fj - j;
    const bil = Z => (1 - u) * (1 - v) * at(Z, i, j) + u * (1 - v) * at(Z, i + 1, j) + (1 - u) * v * at(Z, i, j + 1) + u * v * at(Z, i + 1, j + 1);
    return { K: bil(KA.K), alpha: bil(KA.a) };
  }
  E.kalpha = kalpha;
  M.artu = {
    name: 'ARTU (AR with tabulated coefficients)', family: 'Persistence', ref: BENCH,
    fit: (ctx, h, ts) => { // R = 0.05: (alpha, K) from rho(h), rho(2h); y = S y(t) - P y(t-h), no constant (Cyril, 2026-12-09):
      // the series is centred only if the user asks (Before modelling: Centre and scale it by default), so the loss without it can be seen
      const S = ctx.S, x = fitSeries(ctx, ts, h), kb = mean(x), { K, alpha } = kalpha(acf(x, h), acf(x, 2 * h)), Su = alpha + K, P = alpha * K;
      return fitted(t => Su * S[t] - P * (t - h >= 0 ? S[t - h] : kb), { Su, P, kb, alpha, K, rhoH: acf(x, h), rho2H: acf(x, 2 * h) });
    },
  };

  /* --- cyclostationary-forecasting-matlab --- */
  const CYCLO = [REF + '/tools/forecast-comparison/', 'Compare forecasts'];
  M.holtwinters = {
    name: 'Holt-Winters (level, trend, season)', family: 'Classical', needsCycle: true, ref: CYCLO,
    // fixed: the parameters of predict_HW.m; searched: grid search by the same cross-validation (no closed form for HW)
    grid: ctx => ctx.cfg.opt.smooth
      ? cross(cross(g1('alpha', [0.0837, 0.05, 0.1, 0.2, 0.4, 0.6]), g1('beta', [0, 0.05, 0.2, 0.4657])), g1('gamma', [0, 0.05, 0.2]))
      : [{ alpha: 0.0837, beta: 0.4657, gamma: 0 }],
    fit: (ctx, h, ts, p) => { // the recursion only uses values up to t, so one pass serves every fold
      const key = `${h}_${p.alpha}_${p.beta}_${p.gamma}`; (ctx._hw = ctx._hw || {});
      if (!ctx._hw[key]) ctx._hw[key] = holtWinters(ctx, h, p.alpha, p.beta, p.gamma); const P = ctx._hw[key]; return fitted(t => P[t], P.state);
    },
  };
  function holtWinters(ctx, h, a, b, g) { // predict_HW.m and its stability checks
    const S = ctx.S, T = ctx.T, N = ctx.N;
    let m1 = 0, m2 = 0; for (let i = 0; i < T; i++) { m1 += S[i]; m2 += S[T + i]; } m1 /= T; m2 /= T;
    const level0 = m1, trend0 = (m2 - m1) / T, seas = new Float64Array(T); for (let i = 0; i < T; i++) seas[i] = S[i] - level0;
    let maxS = -Infinity; for (let i = 0; i < ctx.Ntr; i++) maxS = Math.max(maxS, S[i]);
    const P = new Float64Array(N); let L = level0, B = trend0; // the .m reads levels(T) = 0 at the first step; here the initial level is used
    for (let t = 0; t < T; t++) P[t] = S[t];
    for (let t = T; t < N; t++) {
      const Lp = L, Bp = B;
      L = a * (S[t] - seas[t % T]) + (1 - a) * (Lp + Bp);
      B = b * (L - Lp) + (1 - b) * Bp;
      seas[t % T] = g * (S[t] - L) + (1 - g) * seas[t % T];
      if (Math.abs(L) > 5 * maxS) L = Lp;
      if (Math.abs(B) > Math.abs(level0 / T)) B = Bp;
      P[t] = L + h * B + seas[(t + h) % T];
      if (t === ctx.Ntr - 1) P.state = { L, B, seas: seas.slice(), level0, maxS, a, b, g };
    }
    return P;
  }
  M.theta = {
    name: 'Theta method', family: 'Classical', needsCycle: true, ref: CYCLO,
    // fixed: theta = 0.6205 of predict_Theta.m; searched: the forecast is linear in theta, so theta comes from least squares on the fit part
    fit: (ctx, h, ts) => { // causal version of predict_Theta.m: trailing mean over one period, seasonal profile of the fit part
      const S = ctx.S, T = ctx.T, cs = new Float64Array(ctx.N + 1); for (let i = 0; i < ctx.N; i++) cs[i + 1] = cs[i] + S[i];
      const trend = t => { const a = Math.max(0, t - T + 1); return (cs[t + 1] - cs[a]) / (t + 1 - a); };
      const end = ts[ts.length - 1] + h, prof = new Float64Array(T), n = new Float64Array(T);
      for (let j = 0; j <= end; j++) { prof[j % T] += S[j] - trend(j); n[j % T]++; }
      for (let p = 0; p < T; p++) prof[p] = n[p] ? prof[p] / n[p] : 0;
      let th = 0.6205;
      if (ctx.cfg.opt.smooth) { // y(t+h) - trend - prof = theta (S_t - trend_t)
        let num = 0, den = 0; for (const t of ts) { const d = S[t] - trend(t); num += d * (S[t + h] - trend(t) - prof[(t + h) % T]); den += d * d; }
        if (den > 0) th = num / den;
      }
      const f = fitted(t => th * S[t] - (th - 1) * trend(t) + prof[(t + h) % T],
        { th, prof, cumulative: cs.slice(Math.max(0, end + 1 - T), end + 2) });
      f.theta = th; return f;
    },
  };
  // One direct predictor for the fitted Web model and the Local JSON replay.
  // w(j) is the prepared observation minus its seasonal component at j.
  // Web validation can reuse the long-AR residual already calculated in this fit.
  E.directPoint = function (state, t, w, baseline, innovation) {
    const target = t + state.horizon;
    const par = state.strategy === 'direct-par';
    if (!par && state.strategy !== 'direct-hr') throw new Error('Unsupported direct forecast strategy');
    const phase = par ? target % state.W.length : 0;
    const coefficients = par ? state.W[phase] : state.phi;
    const kept = state.selectedLags;
    const count = par ? state.orders[phase] : kept ? kept.length : coefficients.length;
    const row = Array.from({length: count}, (_, i) => w(t - (kept ? kept[i] - 1 : i)));
    const inputs = state.attention && count ? nwGateUnits(row, state.attentionScale) : row;
    let y = 0;
    if (!par) {
      if (innovation === undefined) {
        innovation = w(t);
        for (let i=0; i<state.longAR.length; i++) innovation -= state.longAR[i] * w(t-1-i);
      }
      y = state.signTheta * innovation;
    }
    for (let i=0; i<count; i++) y += coefficients[kept ? kept[i]-1 : i] * inputs[i];
    return y + baseline(target);
  };

  M.par = {
    name: 'Periodic AR, direct, order by BIC (PAR-BIC)', family: 'Classical', needsCycle: true,
    ref: ['https://doi.org/10.1016/j.solener.2018.08.076', 'Voyant, De Gooijer and Notton (2018), Solar Energy 174'],
    // Voyant, De Gooijer, Notton (2018), Sol. Energy 174, 121-129 (PAR-BIC of Table 3):
    //  Eq. (4)  y(t) = sum_{k=1..p(h)} phi_k(h) y(t-k) + eps(t), h = phase of t, no constant;
    //  Eq. (6)  the same on y - TMY(d, h), TMY = mean over the years for each day of the year d and phase h (when "annual" is ticked);
    //  Eq. (5)  phi(h) by least squares on the observations of phase h;
    //  Eq. (11) p(h) minimizes BIC = log sigma2_h(p) + p log(n)/n, sigma2_h = LS residual variance, n = observations of phase h;
    //  FrugalCast DIRECT extension: fit w(t+h) on observed lags at t, per TARGET phase and horizon; no Eq. (8) recursion.
    //  The article uses recursive forecasts; this direct strategy is an explicit author-approved tool adaptation.
    //  Tool bounds, not in the paper: p(h) <= min(2 T, 48, max(1, floor(n/4))), n = usable observations of this phase in the fit.
    //  Conservative sample-size cap inspired by Box-Jenkins-Reinsel order-identification guidance; this exact PAR cap is a tool choice; the paper's backward bootstrap intervals are replaced by the common CV residuals.
    needs: (job, cfg) => cfg.annual && job.train.length < 5 * 365 * cfg.T
      ? `the average-year version (Eq. 6, "annual" ticked) needs five years of learning data (one year in every cross-validation fit), i.e. at least ${(5 * 365 * cfg.T).toLocaleString('en')} learning values; untick "annual" for the PAR of Eq. (4)` : '',
    fit: (ctx, h, ts) => {
      const T=ctx.T,pmax=Math.min(2*T,48),{w,tmy,annualProfile,end}=parSeries(ctx,ts,h);
      const weighted=attentionOn(ctx),sw=weighted?(sd1(Array.from(w.subarray(0,end+1)))||1):1;
      const feature=(values)=>weighted?nwGateUnits(values,sw):values;
      const W=[],order=[],meanWeights=new Float64Array(pmax);let weightRows=0;
      for(let k=0;k<T;k++){
        const X=[],y=[],first=pmax+h-1;
        for(let j=first+((k-first)%T+T)%T;j<=end;j+=T){y.push(w[j]);X.push(Array.from({length:pmax},(_,i)=>w[j-h-i]));}
        const n=y.length;let best=null;
        for(let q=1;q<=Math.min(pmax,Math.max(1,Math.floor(n/4)));q++){
          const A=weighted?X.map(row=>feature(row.slice(0,q))):X;
          const phi=lstsq(A,y,q);if(!phi.rank)continue;
          let rss=0;for(let i=0;i<n;i++){let estimate=0;for(let j=0;j<q;j++)estimate+=A[i][j]*phi[j];rss+=(y[i]-estimate)**2;}
          const bic=Math.log(rss/n)+q*Math.log(n)/n;
          if(!best||bic<best.bic)best={bic,q,phi:Float64Array.from(Array.prototype.slice.call(phi,0,q))};
        }
        W.push(best?best.phi:new Float64Array(1));order.push(best?best.q:0);
        if(weighted&&best)for(const row of X){const weights=nwWeights(row.slice(0,best.q).map(v=>v/sw),1);for(let j=0;j<best.q;j++)meanWeights[j]+=weights[j];weightRows++;}
      }
      const att=weighted?{method:'NW-inspired lag weighting',transform:'weighted-lags',extraInputs:0,rule:'sqrt(L * alpha)',b:1,bLabel:'1',selection:'fixed',windowByPhase:order.slice(),meanWeights:Array.from(meanWeights,v=>weightRows?v/weightRows:0),rows:weightRows}:null;
      const state={W,annualProfile,orders:order,strategy:'direct-par',horizon:h,lagPool:pmax,...(att?{attention:att,attentionScale:sw}:{})};
      const at = j => w[j], f = t => E.directPoint(state,t,at,tmy);
      f.orders = order;
      return fitted(f,state);
    },
  };

  function parSeries(ctx, ts, h) { // PAR: series minus TMY(d, h) over the years of the fit part when "annual" is ticked
    const S = ctx.S, N = ctx.N, end = ts[ts.length - 1] + h, Y = 365 * ctx.T;
    const w = new Float64Array(N); let tmy = () => 0, annualProfile = null;
    if (ctx.cfg.annual) {
      const tm = new Float64Array(Y), n = new Float64Array(Y);
      for (let j = 0; j <= end; j++) { tm[j % Y] += S[j]; n[j % Y]++; }
      annualProfile = tm.map((sum, j) => n[j] ? sum / n[j] : 0);
      tmy = j => annualProfile[(ctx.pos ? ctx.pos(j) : j) % Y];
    }
    for (let j = 0; j < N; j++) w[j] = S[j] - tmy(j);
    return { w, tmy, annualProfile, end };
  }
  function armaSeries(ctx, ts, h) { // ARMA: mean of each phase removed (classical decomposition, Brockwell and Davis, Section 1.5.2)
    const S = ctx.S, N = ctx.N, end = ts[ts.length - 1] + h, per = ctx.T >= 2 ? ctx.T : 1;
    const sea = new Float64Array(per), cnt = new Float64Array(per);
    for (let j = 0; j <= end; j++) { sea[j % per] += S[j]; cnt[j % per]++; }
    for (let k = 0; k < per; k++) sea[k] = cnt[k] ? sea[k] / cnt[k] : 0;
    const w = new Float64Array(N); for (let j = 0; j < N; j++) w[j] = S[j] - sea[j % per];
    return { sea, w, end, per };
  }

  M.arma = {
    name: 'ARMA(p, 1), Hannan–Rissanen, direct', family: 'Classical', usesInputs: true, ref: [REF + '/teaching/solar-forecasting-course/', 'Solar forecasting course: ARMA models'],
    // An ARMA model assumes a stationary series. With a period T, the seasonal component is first removed by the mean of each phase
    // (classical decomposition, Brockwell and Davis, Introduction to Time Series and Forecasting, 3rd ed. 2016, Section 1.5.2, without trend);
    // without a period, the mean. The ARMA(p, 1) is fitted on what is left, and the seasonal component of the target is added back.
    // Direct HR-inspired extension: stage 1 unchanged (long Yule-Walker AR and residuals z).
    // Stage 2 fits w(t+h) on observed lags w(t+1-j) and z(t), separately for each h.
    // No predicted value is reinjected, no fitted-innovation recursion, no theta inversion.
    // This is a FrugalCast direct-horizon extension, not the recursive ARMA predictor in the reference.
    // Legacy cfg.armaMethod='moments' migrates to direct HR; E.run reports the retirement.
    fit: (ctx, h, ts, p) => {
      const requested=selectedInputs(ctx,h),selection=requested&&['mi','pacf'].includes(requested.method)?requested:null;
      const kept=selection?selection.lags:null;
      const N = ctx.N, P = kept?Math.max(...kept):p.LB, { sea, w, end, per } = armaSeries(ctx, ts, h); // classical decomposition: mean of each phase
      const x = Array.from(w.subarray(0, end + 1)), mu = 0;
      { // Direct HR for every job, including migrated moments jobs.
        const m = Math.max(20, P + 1), Rm = new Float64Array(m + 1); for (let k = 0; k <= m; k++) Rm[k] = k ? acf(x, k) : 1;
        const Am = new Float64Array(m * m), bm = new Float64Array(m); for (let i = 0; i < m; i++) { bm[i] = Rm[i + 1]; for (let j = 0; j < m; j++) Am[i * m + j] = Rm[Math.abs(i - j)]; }
        const al = solveSym(Am, m, bm, m) || new Float64Array(m), z = new Float64Array(N);
        for (let j = m; j < N; j++) { let s = w[j]; for (let i = 0; i < m; i++) s -= al[i] * w[j - 1 - i]; z[j] = s; }
        const weighted=attentionOn(ctx)&&!kept,sw=weighted?(sd1(x)||1):1;
        const feature=t=>{
          const raw=kept?kept.map(lag=>w[t+1-lag]):Array.from({length:P},(_,i)=>w[t-i]);
          return weighted?nwGateUnits(raw,sw):raw;
        };
        const rows=[],ys=[];
        for(let t=m;t+h<=end;t++){const row=feature(t);row.push(z[t]);rows.push(row);ys.push(w[t+h]);}
        const count=kept?kept.length:P,c=lstsq(rows,ys,count+1),phi=new Float64Array(P);
        if(kept)kept.forEach((lag,i)=>{phi[lag-1]=c[i];});else for(let i=0;i<P;i++)phi[i]=c[i];
        const th=c[count];
        const att=weighted?chooseAttention(ctx,'arma',P,h,ts,(cc,rr)=>{const a=armaSeries(cc,rr,h),scale=sd1(Array.from(a.w.subarray(0,a.end+1)))||1,V=[];for(let t=m;t+h<=a.end;t++)V.push(Array.from({length:P},(_,i)=>a.w[t-i]/scale));return {V,y:[]};}):null;
        const state={phi,sea,innovation:z[end],signTheta:th,strategy:'direct-hr',horizon:h,longAR:al,hrOrder:m,...(att?{attention:att,attentionScale:sw}:{}),
          ...(selection?{selectedLags:kept.slice(),selectionMethod:selection.method,selectionKeep:selection.keep}:{})};
        const at = j => w[j], base = j => sea[j%per];
        const f = t => E.directPoint(state,t,at,base,z[t]);
        f.theta=th;
        return fitted(f,state);
      }
    },
  };

  M.complexar = {
    name: 'Complex-valued AR (level + volatility)', family: 'Classical', ref: [REF + '/complex-valued-forecasting/', 'Forecasting with complex numbers'],
    // Voyant et al., J. Renew. Sustain. Energy 14, 066502 (2022): z = kappa + j sigma_tau, sigma_tau = sd of the step changes over tau = 30 steps,
    // complex AR with 6 coefficients; FrugalCast decision 2026-12-01: unpenalized complex least squares (lambda = 0), unlike the reference ridge; interval y_hat +/- mu sigma_hat, mu calibrated on the learning data
    // (here: conformal quantiles of the residuals divided by sigma_hat). Without clear sky: kappa = series / its sd on the fit part.
    fit: (ctx, h, ts) => {
      if (selectedInputs(ctx, h)) return fitReducedComplex(ctx, h, ts);
      const S = ctx.S, x = fitSeries(ctx, ts, h), s = sd1(x) || 1, tau = 30, p = 6, N = ctx.N;
      const sg = new Float64Array(N), d = new Float64Array(N); for (let i = 1; i < N; i++) d[i] = (S[i] - S[i - 1]) / s;
      let a1 = 0, a2 = 0, state;
      for (let i = 1; i < N; i++) {
        a1 += d[i]; a2 += d[i] * d[i];
        if (i > tau) { a1 -= d[i - tau]; a2 -= d[i - tau] ** 2; }
        const n = Math.min(i, tau); sg[i] = n > 1 ? Math.sqrt(Math.max(0, (a2 - a1 * a1 / n) / (n - 1))) : 0;
        if (i === ctx.Ntr - 1) state = { a1, a2, deltas: d.slice(i - tau + 1, i + 1), sigmas: sg.slice(i - p + 1, i + 1) };
      }
      const zr = j => S[j] / s, zi = j => sg[j];
      const cts = ts.filter(t => t - p + 1 >= 1);
      const att=attentionOn(ctx)?chooseAttention(ctx,'complexar',p,h,ts,(cc,rr)=>{const sc=sd1(fitSeries(cc,rr,h))||1,rows=rr.filter(t=>t-p+1>=1);return {V:rows.map(t=>Array.from({length:p},(_,j)=>cc.S[t-j]/sc)),y:[]};}):null,q=p;
      const feat=t=>{const r=Array.from({length:p},(_,j)=>zr(t-j)),im=Array.from({length:p},(_,j)=>zi(t-j));
        if(att){const a=nwWeights(r,1),uniform=a.every(v=>v===a[0]);for(let j=0;j<p;j++){const factor=uniform?1:Math.sqrt(p*a[j]);r[j]*=factor;im[j]*=factor;}}
        return {r,i:im};};
      const rows = [], targets = [];
      for (const t of cts) { rows.push(feat(t)); targets.push({r:zr(t+h), i:zi(t+h)}); }
      const c = complexLeastSquares(rows, targets, q), floor = 0.05 * (mean(Array.from(sg.subarray(1, x.length))) || 1);
      const zhat = t => { const z = feat(t); let r = 0, im = 0; for (let i = 0; i < q; i++) { const u = z.r[i], v = z.i[i]; r += c.r[i] * u - c.i[i] * v; im += c.r[i] * v + c.i[i] * u; } return [r, im]; };
      const f = t => zhat(t)[0] * s;
      f.scale = t => Math.max(Math.abs(zhat(t)[1]), floor) * s;
      return fitted(f, { ...state, c, floor, s, tau, p, ridge:0, estimator:'unregularized-complex-least-squares', ...(att ? { attention: att } : {}) });
    },
  };
  // QA extension: MI/PACF complex lags, or PCA fitted on real level lags only.
  // This is explicitly an extension, not the six-lag model of the reference paper.
  function fitReducedComplex(ctx,h,ts){
    const selection=selectedInputs(ctx,h),S=ctx.S,x=fitSeries(ctx,ts,h),s=sd1(x)||1,tau=30,N=ctx.N;
    const lags=selection.lags.slice(),history=Math.max(...lags),sg=new Float64Array(N),d=new Float64Array(N);
    for(let i=1;i<N;i++)d[i]=(S[i]-S[i-1])/s;
    let a1=0,a2=0,state;
    for(let i=1;i<N;i++){
      a1+=d[i];a2+=d[i]*d[i];if(i>tau){a1-=d[i-tau];a2-=d[i-tau]**2;}
      const n=Math.min(i,tau);sg[i]=n>1?Math.sqrt(Math.max(0,(a2-a1*a1/n)/(n-1))):0;
      if(i===ctx.Ntr-1)state={a1,a2,deltas:d.slice(Math.max(1,i-tau+1),i+1),sigmas:sg.slice(i-history+1,i+1)};
    }
    const row={lags,P:null,k:lags.length},train=ts.filter(t=>t-history+1>=1);
    if(!train.length)throw new Error('Complex AR reduction: insufficient learning history for candidate lags.');
    if(selection.method==='pca'){
      const basis=rowMaker(ctx,train,selection.pool,h,false).state;
      Object.assign(row,{lags:basis.lags,P:basis.P,k:basis.k,mur:Array.from(basis.mu,v=>v/s),sd:Array.from(basis.sd,v=>v/s),explainedVariance:basis.explainedVariance,
        pcaDefinition:'PCA fitted on the real part (level lags) only; same projection applied to the imaginary part; the level target is centred with the learning mean and the mean is added back'});
    }
    const features=t=>{
      let re=row.lags.map(lag=>S[t-lag+1]/s),im=row.lags.map(lag=>sg[t-lag+1]);
      if(row.P){re=re.map((v,j)=>(v-row.mur[j])/row.sd[j]);im=im.map((v,j)=>v/row.sd[j]);
        re=row.P.map(v=>v.reduce((sum,w,j)=>sum+w*re[j],0));im=row.P.map(v=>v.reduce((sum,w,j)=>sum+w*im[j],0));}
      return {r:re,i:im};
    };
    const targetMean=row.P?mean(x)/s:0;
    const p=row.k,rows=[],targets=[];
    for(const t of train){rows.push(features(t));targets.push({r:S[t+h]/s-targetMean,i:sg[t+h]});}
    const c=complexLeastSquares(rows,targets,p),floor=.05*(mean(Array.from(sg.subarray(1,x.length)))||1);
    const zhat=t=>{const z=features(t);let r=0,im=0;for(let i=0;i<p;i++){r+=c.r[i]*z.r[i]-c.i[i]*z.i[i];im+=c.r[i]*z.i[i]+c.i[i]*z.r[i];}return [r,im];};
    const f=t=>(zhat(t)[0]+targetMean)*s;f.scale=t=>Math.max(Math.abs(zhat(t)[1]),floor)*s;
    return fitted(f,{...state,c,floor,s,tau,p,history,targetMean,complexRow:row,ridge:0,estimator:'unregularized-complex-least-squares'});
  }
  // min ||Z c - target||^2, without a ridge penalty. Equivalent real design:
  // [Re Z, -Im Z; Im Z, Re Z] [Re c; Im c] = [Re target; Im target].
  // Reuse rank-aware QR/SVD least squares, including minimum-norm singular fits.
  function complexLeastSquares(rows, targets, p) {
    const n=rows.length,y=new Float64Array(2*n);
    for(let i=0;i<n;i++){y[i]=targets[i].r;y[n+i]=targets[i].i;}
    const beta=leastSquares(2*n,2*p,(i,j)=>{
      const z=rows[i%n],imag=i>=n;
      return j<p?(imag?z.i[j]:z.r[j]):(imag?z.r[j-p]:-z.i[j-p]);
    },y);
    return {r:beta.slice(0,p),i:beta.slice(p),rank:beta.rank};
  }

  /* ---------- FrugalCast-FM (2.0, Cyril 2026-12-18): frugal foundation model ----------
     Fixed weights (fm.js, fm/*.bin), nothing fitted on the user's series, no cross-validation, no conformal interval:
     the forecast distribution is the model's 101-class CDF. Origin t: inputs = the 96 last values S[t-95..t]
     (the end of the learning series only when the test series follows it), target S[t+h], h = 1..24.
     Window scale s = max(max of the window, 0.05 s1). s1: solar series = 99.9th centile (Hazen, = MATLAB prctile)
     of the values already measured at t (the window and the test values up to t), never a later value;
     other series: no floor (s1 = 0). Point forecast = median; limits and centiles from the CDF. */
  const FMJS = root.FrugalCastFM || (typeof require === 'function' ? require('./fm.js') : null);
  let FMW = null;
  E.setFM = (w, id) => { FMW = w; FMW.id = id || 'local'; };
  E.fmReady = () => !!FMW;
  M.fm = {
    name: 'FrugalCast-FM (frugal foundation model)', family: 'Foundation model', isFM: true, rawOnly: true, globalBand: true,
    ref: ['protocol.html#fm', 'FrugalCast-FM: frugal foundation model'],
  };
  const FM_PAST = 96, FM_HMAX = 24;
  function hazenTop(top, n, q) { // Hazen quantile of n values when `top` holds (ascending) at least the largest ones needed
    const v = n * q + (0.5 + q * (1 - 0.5 - 0.5)) - 1, off = n - top.length, at = j => top[j - off];
    if (v < 0) return at(0 < off ? off : 0);
    if (v >= n - 1) return at(n - 1);
    const lo = Math.floor(v), g = v - lo, a = at(lo), b = at(lo + 1), d = b - a;
    return g >= 0.5 ? b - d * (1 - g) : a + d * g;
  }
  // s1 for every origin of `origins` (ascending): 99.9th centile of S[min(t-95, Ntr) .. t] (solar), else 0
  // filled: optional mask (1 = value added by the gap-filling rule): left out of the centile, which counts measurements only (Codex D7)
  function fmScales(S, Ntr, origins, solar, filled) {
    if (!solar) return Float64Array.from(origins, () => 0);
    const out = new Float64Array(origins.length), q = 0.999;
    const K = Math.ceil(0.001 * S.length) + 3; let top = [], n = 0, from = -1;
    const add = (v, j) => { if (filled && filled[j]) return; n++; let i = top.length; top.push(v); while (i > 0 && top[i - 1] > v) { top[i] = top[i - 1]; i--; } top[i] = v; if (top.length > K) top.shift(); };
    origins.forEach((t, i) => {
      const a = Math.min(t - FM_PAST + 1, Ntr);
      if (a !== from) { // sliding window (still inside the learning series): recompute from scratch
        top = []; n = 0; for (let j = a; j <= t; j++) add(S[j], j); from = a; out[i] = n ? hazenTop(top, n, q) : 0; return;
      }
      for (let j = (i ? origins[i - 1] + 1 : a); j <= t; j++) add(S[j], j);
      out[i] = n ? hazenTop(top, n, q) : 0;
    });
    return out;
  }
  // reasons why FrugalCast-FM cannot run on this job (null = it can)
  function fmWhy(cfg, S, Ntr) {
    if (!FMJS) return 'fm.js was not loaded';
    if (!FMW) return 'the FrugalCast-FM weights are not loaded';
    if (!cfg.horizons.some(h => h <= FM_HMAX)) return `forecasts horizons 1 to ${FM_HMAX} steps only`;
    // first origin = last learning value (Ntr - 1), so its window starts at Ntr - 96 (Codex D1, 2026-12-20); with a gap, inside the test series
    const from = cfg.gap ? Ntr : Math.max(0, Ntr - FM_PAST);
    for (let j = from; j < S.length; j++) if (!(S[j] >= 0)) return 'needs values ≥ 0 in the test series and in the input window (it cannot forecast a negative value); for a solar series, negative measurements are set to 0 when “Clip” is ticked';
    return null;
  }
  /* One pass over the origins: hidden layer once per origin, then the 101-class CDF of every requested horizon <= 24
     (only the columns of B for those horizons: same numbers as the full product, 12 times faster).
     Kept between runs (2.0, Cyril 2026-12-18): a horizon is reused only if EVERYTHING the model sees is identical, checked
     value by value: the series as the FM reads it (after cleaning; any change of file, split, filling or clipping changes it),
     the learning length, the gap rule, the solar flag, the origin times and the weights. Otherwise it is computed again. */
  const sameArr = (a, b) => { if (!a || !b || a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return false; return true; };
  function fmCacheValid(C, S, ctx, cfg) {
    return !!(C && C.key && C.key.wid === FMW.id && C.key.Ntr === ctx.Ntr && C.key.gap === !!cfg.gap && C.key.solar === !!cfg.solar && sameArr(C.key.S, S) && sameArr(C.key.filled, ctx.fmFilled));
  }
  function runFM(S, ctx, cfg, hooks, frac, cache) {
    const hs = cfg.horizons.filter(h => ctx.fmH.has(h)), K = FMJS.K;
    const C = fmCacheValid(cache, S, ctx, cfg) ? cache : { key: { wid: FMW.id, Ntr: ctx.Ntr, gap: !!cfg.gap, solar: !!cfg.solar, S: Float64Array.from(S), filled: Uint8Array.from(ctx.fmFilled) }, byH: {} };
    const byH = new Map(), todo = [];
    for (const h of hs) {
      const te = Int32Array.from(E.samples(ctx, h).te), e = C.byH[h];
      if (e && sameArr(e.te, te)) byH.set(h, e); else { const n = te.length; const R = { te, n, s: new Float64Array(n), s1: new Float64Array(n), F: new Float64Array(n * K) }; byH.set(h, R); todo.push(h); }
    }
    if (todo.length) {
      const hmin = Math.min(...todo), all = E.samples(ctx, hmin).te, s1 = fmScales(S, ctx.Ntr, all, !!cfg.solar, ctx.fmFilled);
      let last = 0;
      for (let i = 0; i < all.length; i++) {
        const t = all[i];
        if (hooks.stop && hooks.stop()) throw new Error('Stopped.');
        const { v, s } = FMJS.features(S.subarray(t - FM_PAST + 1, t + 1), s1[i]), Hd = FMJS.hidden(FMW, v);
        for (const h of todo) {
          const R = byH.get(h); if (i >= R.n) continue;
          R.s[i] = s; R.s1[i] = s1[i]; R.F.set(FMJS.cdf(FMW, Hd, h), i * K);
        }
        const now = Date.now();
        if (hooks.progress && (now - last > 150 || i === all.length - 1)) { last = now; hooks.progress(frac((i + 1) / all.length), `FrugalCast-FM, origin ${i + 1} of ${all.length}`); }
      }
    }
    // keep at most 6 horizons (about 8 MB each for 10,000 origins), the ones of this run first
    const keep = {}; for (const h of hs) keep[h] = byH.get(h);
    for (const h of Object.keys(C.byH)) if (Object.keys(keep).length < 6 && !(h in keep)) keep[h] = C.byH[h];
    C.byH = keep;
    const R0 = byH.get(Math.min(...hs));
    return { byH: new Map([...byH].map(([h, R]) => [h, fmDerive(R, S, h, cfg)])), s1First: R0.s1[0], s1Last: R0.s1[R0.n - 1], origins: R0.n,
      reused: hs.filter(h => !todo.includes(h)), cache: C };
  }
  /* From the kept CDFs: 99 centile classes (plots), the interval of this run and the PIT. Interval: lower and upper levels of
     Prediction interval read from the model distribution, never conformal. Asymmetric (default): [Q(lower), Q(upper)].
     Symmetric: median ± m, m the smallest margin whose model probability reaches upper - lower (balanced levels), lower limit
     at 0 at most. Gaussian: the chosen asymmetric or symmetric rule still uses the model distribution. */
  /* Interval of one forecast from its CDF F[o .. o+100] and scale s, the same in the scores, the 24-step panel and the
     inspector (Codex D4, 2026-12-20): median, lower and upper limits, and the mode actually used. */
  function fmInterval(F, o, s, cfg, dist, ord) {
    const K = FMJS.K, sup = FMW.support, idx = a => { let k = 0; while (k < K && !(F[o + k] >= a - 1e-12)) k++; return k === K ? 0 : k; };
    const gauss = cfg.bandKind === 'gaussian', sym = cfg.bandAsym === false; // Codex D11b: the interval kind (conformal/Gaussian) does not change FrugalCast-FM
    if (sym && Math.abs(cfg.qlo + cfg.qhi - 1) > 1e-12) throw new Error('Symmetric intervals need balanced lower and upper levels; choose asymmetric intervals for separate tails.');
    const med = s * sup[idx(0.5)];
    if (!sym) return { med, lo: s * sup[idx(cfg.qlo)], hi: s * sup[idx(cfg.qhi)], mode: 'asymmetric', gauss, idx };
    dist = dist || new Float64Array(K); ord = ord || Array.from({ length: K }, (_, k) => k);
    for (let k = 0; k < K; k++) dist[k] = Math.abs(s * sup[k] - med);
    ord.sort((a, b) => dist[a] - dist[b] || a - b);
    let cum = 0, m = dist[ord[K - 1]];
    for (const k of ord) { cum += F[o + k] - (k ? F[o + k - 1] : 0); if (cum >= cfg.qhi - cfg.qlo - 1e-12) { m = dist[k]; break; } }
    let lo = Math.max(0, med - m), hi = med + m;
    // Reconstructing the limits can round past a class already included in the mass.
    for (const k of ord) {
      if (dist[k] > m) break;
      const z = s * sup[k];
      lo = Math.min(lo, z); hi = Math.max(hi, z);
    }
    return { med, lo, hi, mode: 'symmetric', gauss, idx };
  }
  function fmDerive(R, S, h, cfg) {
    const K = FMJS.K, sup = FMW.support, n = R.n, F = R.F;
    const gauss = cfg.bandKind === 'gaussian', sym = cfg.bandAsym === false; // Codex D11b: the interval kind (conformal/Gaussian) does not change FrugalCast-FM
    if (sym && Math.abs(cfg.qlo + cfg.qhi - 1) > 1e-12) throw new Error('Symmetric intervals need balanced lower and upper levels; choose asymmetric intervals for separate tails.');
    const D = { n, s: R.s, cIdx: new Uint8Array(n * 99), lo: new Float64Array(n), hi: new Float64Array(n), pit: new Float64Array(2 * n), mode: sym ? 'symmetric' : 'asymmetric', gauss };
    const dist = new Float64Array(K), ord = Array.from({ length: K }, (_, k) => k);
    for (let i = 0; i < n; i++) {
      const o = i * K, s = R.s[i], y = S[R.te[i] + h], I = fmInterval(F, o, s, cfg, dist, ord);
      for (let k = 0; k < 99; k++) D.cIdx[i * 99 + k] = I.idx((k + 1) / 100);
      D.lo[i] = I.lo; D.hi[i] = I.hi;
      let below = 0, upto = 0; // F(y-) and F(y) of the step CDF on the support s * zsort
      for (let k = 0; k < K; k++) { const z = s * sup[k]; if (z < y) below = F[o + k]; if (z <= y) upto = F[o + k]; }
      D.pit[2 * i] = below; D.pit[2 * i + 1] = upto;
    }
    return D;
  }
  // forecast, limits, centiles and PIT of one horizon, in the units of the series (band interface of `band`)
  function fmBand(R) {
    const sup = FMW.support, val = (i, k) => R.s[i] * sup[k];
    const pred = Array.from({ length: R.n }, (_, i) => val(i, R.cIdx[i * 99 + 49]));
    const notes = {}, lv = 'the lower and upper levels of Prediction interval, read from the model distribution (no conformal calibration)';
    notes.interval = R.gauss ? `Gaussian intervals do not apply; its interval uses ${lv}, ${R.mode} as chosen.`
      : `${R.mode[0].toUpperCase() + R.mode.slice(1)} interval from ${lv}.`;
    return { pred, bd: { lo: Array.from(R.lo), hi: Array.from(R.hi),
      cq: (i, k) => val(i, R.cIdx[i * 99 + k]), cent: null, cph: null, sc: null, rlo: NaN, rhi: NaN, notes, mode: 'model-cdf',
      calibration: { source: 'FrugalCast-FM cumulative distribution (no conformal calibration)', n: 0, mode: 'model-cdf', interval: R.mode },
      offsets: null, pitSpan: (y, i) => [R.pit[2 * i], R.pit[2 * i + 1]] } };
  }
  /* Next 24 steps after the last value of the series, as the models see it (no metric: nothing observed yet).
     Inputs: the last 96 values (the test series alone when it does not follow the learning series). Solar series with
     the sun-position night rule: the future night steps are known in advance and get 0, as in the scored forecasts. */
  function fmFilledMask(job, cfg) { // same mask as the run, on the series the panel reads (test alone when it does not follow)
    const off = cfg.gap ? 0 : job.train.length, n = (cfg.gap ? 0 : job.train.length) + job.test.length, f = new Uint8Array(n);
    for (const j of (Array.isArray(cfg.filledTest) ? cfg.filledTest : [])) if (Number.isInteger(j) && j >= 0 && j < job.test.length) f[off + j] = 1;
    if (!cfg.gap) for (const j of (Array.isArray(cfg.filledLearn) ? cfg.filledLearn : [])) if (Number.isInteger(j) && j >= 0 && j < job.train.length) f[j] = 1;
    return f;
  }
  E.fmFuture = function (job, levels, tAt) { // 2.0: tAt = origin index (slider of the panel); default: the last value
    if (!FMJS || !FMW) throw new Error('the FrugalCast-FM weights are not loaded');
    const cfg = job.cfg; ({ job } = clipMeasurements(job));
    const S = Float64Array.from(cfg.gap ? job.test : job.train.concat(job.test)), Ntr = cfg.gap ? 0 : job.train.length;
    if (S.length < FM_PAST) throw new Error(`FrugalCast-FM needs at least ${FM_PAST} values${cfg.gap ? ' in the test series (it does not follow the learning series)' : ''}`);
    { const why = fmWhy(cfg, S, Ntr); if (why) throw new Error('FrugalCast-FM ' + why); } // same refusal as the run (Codex D8)
    const tLast = S.length - 1, tFirst = Math.max(FM_PAST - 1, Ntr - 1); // first origin = first test issue time, as in the scores
    const t = tAt === undefined || tAt === null ? tLast : Math.min(tLast, Math.max(tFirst, Math.round(tAt)));
    if (!S.subarray(t - FM_PAST + 1, t + 1).every(v => v >= 0)) throw new Error('FrugalCast-FM needs values ≥ 0 in the 96 values up to the origin');
    const filled = fmFilledMask(job, cfg), s1 = fmScales(S, Ntr, [t], !!cfg.solar, filled)[0], { v, s } = FMJS.features(S.subarray(t - FM_PAST + 1, t + 1), s1), Hd = FMJS.hidden(FMW, v);
    const obs = Array.from(S.subarray(t + 1, Math.min(S.length, t + 1 + FM_HMAX))), obsFilled = obs.map((_, j) => !!filled[t + 1 + j]);
    let night = null;
    const c = cfg.solar;
    if (c && c.night === 'sun') {
      const stepMin = c.stepMin === undefined || c.stepMin === null ? (cfg.T >= 2 && 1440 % cfg.T === 0 ? 1440 / cfg.T : NaN) : c.stepMin, start = cfg.gap ? c.startTest : c.start;
      if (stepMin > 0 && start) night = solarMask({ start, stepMin, stamp: c.stamp === undefined ? 'start' : c.stamp, lat: c.lat, lon: c.lon, dayMin: c.dayMin }, S.length + FM_HMAX).night.subarray(t + 1, t + 1 + FM_HMAX);
    }
    // night from observed zeros (as in the scores): known only where the value is already observed
    const obsRule = !!(c && !night && !['sun', 'none'].includes(c.night)), isNight = j => (night ? !!night[j] : obsRule && j < obs.length && obs[j] === 0 && !obsFilled[j]);
    levels = [cfg.qlo, 0.5, cfg.qhi]; // the levels of the run (Codex D4)
    return { s1, s, levels, t, tFirst, tLast, ntr: Ntr, nTest: job.test.length, gap: !!cfg.gap, obs, obsFilled,
      last: Array.from(S.subarray(Math.max(0, t + 1 - 3 * FM_HMAX), t + 1)), nightRule: night ? 'sun' : obsRule ? 'observed' : (c ? c.night : null),
      mode: cfg.bandAsym === false ? 'symmetric' : 'asymmetric',
      // q = [lower limit, median, upper limit], computed exactly as in the scores (Codex D4)
      steps: Array.from({ length: FM_HMAX }, (_, j) => { const F = FMJS.cdf(FMW, Hd, j + 1), z = isNight(j), I = fmInterval(F, 0, s, cfg); return { h: j + 1, night: z, q: z ? [0, 0, 0] : [I.lo, I.med, I.hi] }; }) };
  };
  /* 2.0 (Cyril 2026-12-18): Inspect model inputs, FrugalCast-FM. One forecast start t (same index as fmFuture), one
     horizon h: the 96 values read, the scale, the 160 inputs, the 101-class cumulative distribution and the observation. */
  E.fmInspect = function (job, t, h, levels) {
    if (!FMJS || !FMW) throw new Error('the FrugalCast-FM weights are not loaded');
    const cfg = job.cfg; ({ job } = clipMeasurements(job));
    const S = Float64Array.from(cfg.gap ? job.test : job.train.concat(job.test)), Ntr = cfg.gap ? 0 : job.train.length;
    const tFirst = Math.max(FM_PAST - 1, Ntr - 1), tMax = S.length - 1 - h;
    if (!(h >= 1 && h <= FM_HMAX)) throw new Error(`FrugalCast-FM forecasts horizons 1 to ${FM_HMAX} steps only`);
    { const why = fmWhy(cfg, S, Ntr); if (why) throw new Error('FrugalCast-FM ' + why); } // same refusal as the run (Codex D8)
    if (tMax < tFirst) throw new Error('no forecast start with an observation at this horizon');
    t = Math.min(tMax, Math.max(tFirst, Math.round(t)));
    const x = S.subarray(t - FM_PAST + 1, t + 1);
    if (!x.every(v => v >= 0)) throw new Error('FrugalCast-FM needs values ≥ 0 in the 96 values up to the forecast start');
    const filled = fmFilledMask(job, cfg), s1 = fmScales(S, Ntr, [t], !!cfg.solar, filled)[0], { v, s } = FMJS.features(x, s1), F = FMJS.cdf(FMW, FMJS.hidden(FMW, v), h);
    let night = false; const c = cfg.solar;
    if (c && c.night === 'sun') {
      const stepMin = c.stepMin === undefined || c.stepMin === null ? (cfg.T >= 2 && 1440 % cfg.T === 0 ? 1440 / cfg.T : NaN) : c.stepMin, start = cfg.gap ? c.startTest : c.start;
      if (stepMin > 0 && start) night = !!solarMask({ start, stepMin, stamp: c.stamp === undefined ? 'start' : c.stamp, lat: c.lat, lon: c.lon, dayMin: c.dayMin }, t + h + 1).night[t + h];
    } else if (c && c.night !== 'none') night = S[t + h] === 0 && !filled[t + h];
    levels = [cfg.qlo, 0.5, cfg.qhi]; const I = fmInterval(F, 0, s, cfg); // same limits as the scores (Codex D4)
    return { mode: I.mode, t, h, tFirst, tMax, ntr: Ntr, gap: !!cfg.gap, nTest: job.test.length, window: Array.from(x), s, s1, inputs: Array.from(v), F: Array.from(F),
      z: Array.from(FMW.support, u => s * u), y: S[t + h], yFilled: !!filled[t + h], night, levels, q: [I.lo, I.med, I.hi] };
  };
  E.MODELS = M;

  // ---------- ELM (vectorized path with nested hidden sizes and incremental folds) ----------
  /* One candidate layer of nMax neurons; sizes in nhOpts use its first n neurons (nested), lam in lamOpts.
     Returns, for each (n, lam), the mean validation RMSE over the folds. Also usable for the final refit. */
  function elmLayer(d, nMax, rnd) {
    const IW = new Float64Array(nMax * d), bias = new Float64Array(nMax);
    for (let i = 0; i < nMax; i++) for (let k = 0; k < d; k++) IW[i * d + k] = 2 * rnd() - 1;
    for (let i = 0; i < nMax; i++) bias[i] = rnd();
    return { IW, bias, d, nMax };
  }
  function hidden(X, L, g, nMax) {
    const n = X.length, d = L.d, H = new Float64Array(n * nMax);
    for (let r = 0; r < n; r++) { const x = X[r]; for (let i = 0; i < nMax; i++) { let s = L.bias[i]; for (let k = 0; k < d; k++) s += x[k] * L.IW[i * d + k]; H[r * nMax + i] = g(s); } }
    return H;
  }
  /* Each scalar sum accumulates samples in chronological order.
     The single block is faster than tiling by 32 on the reference workstation. */
  function hiddenStats(H, y, nMax, end) {
    const A = new Float64Array(nMax * nMax), hy = new Float64Array(nMax), h1 = new Float64Array(nMax);
    const block = nMax;
    for (let start = 0; start < nMax; start += block) {
      const stop = Math.min(start + block, nMax);
      for (let r = 0; r < end; r++) {
        const offset = r * nMax, target = y[r];
        for (let i = start; i < stop; i++) {
          const hi = H[offset + i], row = i * nMax;
          hy[i] += hi * target;
          h1[i] += hi;
          for (let j = 0; j <= i; j++) A[row + j] += hi * H[offset + j];
        }
      }
    }
    for (let i = 0; i < nMax; i++) for (let j = 0; j < i; j++) A[j * nMax + i] = A[i * nMax + j];
    return { A, hy, h1 };
  }
  function elmBeta(st, yFit, n, nMax, lam) { // target centred and scaled on the fit part (PV_ELM_pred, July 2026)
    const mu = mean(yFit), sd = sd1(yFit) || 1, A = new Float64Array(n * n), b = new Float64Array(n);
    for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) A[i * n + j] = st.A[i * nMax + j]; A[i * n + i] += lam; b[i] = (st.hy[i] - mu * st.h1[i]) / sd; }
    return { beta: solveSym(A, n, b, n), mu, sd };
  }
  /* symmetric eigen-decomposition: Householder tridiagonalisation then implicit QL (tred2 / tql2 of EISPACK, as in JAMA). A = V diag(d) V' */
  function eigTri(A0, n) {
    const V = Float64Array.from(A0), d = new Float64Array(n), e = new Float64Array(n), at = (i, j) => i * n + j;
    for (let j = 0; j < n; j++) d[j] = V[at(n - 1, j)];
    for (let i = n - 1; i > 0; i--) {
      let scale = 0, h = 0;
      for (let k = 0; k < i; k++) scale += Math.abs(d[k]);
      if (scale === 0) {
        e[i] = d[i - 1];
        for (let j = 0; j < i; j++) { d[j] = V[at(i - 1, j)]; V[at(i, j)] = 0; V[at(j, i)] = 0; }
      } else {
        for (let k = 0; k < i; k++) { d[k] /= scale; h += d[k] * d[k]; }
        let f = d[i - 1], g = Math.sqrt(h); if (f > 0) g = -g;
        e[i] = scale * g; h -= f * g; d[i - 1] = f - g;
        for (let j = 0; j < i; j++) e[j] = 0;
        for (let j = 0; j < i; j++) {
          f = d[j]; V[at(j, i)] = f; g = e[j] + V[at(j, j)] * f;
          for (let k = j + 1; k <= i - 1; k++) { g += V[at(k, j)] * d[k]; e[k] += V[at(k, j)] * f; }
          e[j] = g;
        }
        f = 0;
        for (let j = 0; j < i; j++) { e[j] /= h; f += e[j] * d[j]; }
        const hh = f / (h + h);
        for (let j = 0; j < i; j++) e[j] -= hh * d[j];
        for (let j = 0; j < i; j++) {
          f = d[j]; g = e[j];
          for (let k = j; k <= i - 1; k++) V[at(k, j)] -= f * e[k] + g * d[k];
          d[j] = V[at(i - 1, j)]; V[at(i, j)] = 0;
        }
      }
      d[i] = h;
    }
    for (let i = 0; i < n - 1; i++) {
      V[at(n - 1, i)] = V[at(i, i)]; V[at(i, i)] = 1; const h = d[i + 1];
      if (h !== 0) {
        for (let k = 0; k <= i; k++) d[k] = V[at(k, i + 1)] / h;
        for (let j = 0; j <= i; j++) { let g = 0; for (let k = 0; k <= i; k++) g += V[at(k, i + 1)] * V[at(k, j)]; for (let k = 0; k <= i; k++) V[at(k, j)] -= g * d[k]; }
      }
      for (let k = 0; k <= i; k++) V[at(k, i + 1)] = 0;
    }
    for (let j = 0; j < n; j++) { d[j] = V[at(n - 1, j)]; V[at(n - 1, j)] = 0; }
    V[at(n - 1, n - 1)] = 1; e[0] = 0;
    for (let i = 1; i < n; i++) e[i - 1] = e[i];
    e[n - 1] = 0;
    let f = 0, tst1 = 0; const eps = Math.pow(2, -52);
    for (let l = 0; l < n; l++) {
      tst1 = Math.max(tst1, Math.abs(d[l]) + Math.abs(e[l]));
      let m = l; while (m < n) { if (Math.abs(e[m]) <= eps * tst1) break; m++; }
      if (m > l) {
        let iter = 0;
        do {
          if (++iter > 60) break;
          let g = d[l], p = (d[l + 1] - g) / (2 * e[l]), r = Math.hypot(p, 1); if (p < 0) r = -r;
          d[l] = e[l] / (p + r); d[l + 1] = e[l] * (p + r);
          const dl1 = d[l + 1]; let h = g - d[l];
          for (let i = l + 2; i < n; i++) d[i] -= h;
          f += h;
          p = d[m]; let c = 1, c2 = c, c3 = c; const el1 = e[l + 1]; let sn = 0, s2 = 0;
          for (let i = m - 1; i >= l; i--) {
            c3 = c2; c2 = c; s2 = sn; g = c * e[i]; h = c * p; r = Math.hypot(p, e[i]);
            e[i + 1] = sn * r; sn = e[i] / r; c = p / r; p = c * d[i] - sn * g; d[i + 1] = h + sn * (c * g + sn * d[i]);
            for (let k = 0; k < n; k++) { h = V[at(k, i + 1)]; V[at(k, i + 1)] = sn * V[at(k, i)] + c * h; V[at(k, i)] = c * V[at(k, i)] - sn * h; }
          }
          p = -sn * s2 * c3 * el1 * e[l] / dl1; e[l] = sn * p; d[l] = c * p;
        } while (Math.abs(e[l]) > eps * tst1);
      }
      d[l] += f; e[l] = 0;
    }
    return { d, V };
  }
  E.eigTri = eigTri;
  /* ridge lambda by generalised cross-validation (Golub, Heath and Wahba 1979, Technometrics 21, 215-223):
     lambda minimises GCV = N ||z - H beta_lambda||^2 / (N - tr A_lambda)^2, A_lambda = H (H'H + lambda I)^-1 H', z = centred and scaled target.
     With H'H = V diag(d) V' and b = V' H'z: RSS = z'z - sum b_i^2 (d_i + 2 lambda)/(d_i + lambda)^2, tr A = sum d_i/(d_i + lambda).
     The minimum is taken on lambda = 10^k, k = -8 to 6 by steps of 0.02 (tool choice, reported); beta = V diag(1/(d + lambda)) b. */
  function elmGCV(st, yFit, n, nMax) {
    const mu = mean(yFit), sd = sd1(yFit) || 1, N = yFit.length, A = new Float64Array(n * n), hz = new Float64Array(n);
    for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) A[i * n + j] = st.A[i * nMax + j]; hz[i] = (st.hy[i] - mu * st.h1[i]) / sd; }
    const { d, V } = eigTri(A, n), b = new Float64Array(n);
    for (let j = 0; j < n; j++) { let t = 0; for (let i = 0; i < n; i++) t += V[i * n + j] * hz[i]; b[j] = t; }
    let zz = 0;
    for (const y of yFit) zz += ((y - mu) / sd) ** 2;
    let best = null;
    for (let k = -8; k <= 6 + 1e-9; k += 0.02) {
      const lam = Math.pow(10, k); let rss = zz, tr = 0;
      for (let j = 0; j < n; j++) { const dj = Math.max(d[j], 0), q = dj + lam; rss -= b[j] * b[j] * (dj + 2 * lam) / (q * q); tr += dj / q; }
      const g = N * Math.max(rss, 0) / ((N - tr) * (N - tr));
      if (N - tr > 0 && (!best || g < best.g)) best = { g, lam };
    }
    const beta = new Float64Array(n);
    for (let j = 0; j < n; j++) { const w = b[j] / (Math.max(d[j], 0) + best.lam); for (let i = 0; i < n; i++) beta[i] += V[i * n + j] * w; }
    return { beta, mu, sd, lam: best.lam };
  }
  const predRow = (H, r, nMax, B, n) => { let s = 0; const o = r * nMax; for (let i = 0; i < n; i++) s += H[o + i] * B.beta[i]; return s * B.sd + B.mu; };

  M.elm = {
    name: 'ELM, ridge', family: 'ELM', usesInputs: true, isELM: true, ref: [REF + '/tools/extreme-learning-machine/', 'Understanding the ELM'],
  };
  M.elmols = {
    name: 'ELM, least squares (pseudo-inverse)', family: 'ELM', usesInputs: true, isELM: true, ols: true, ref: [REF + '/tools/extreme-learning-machine/', 'Understanding the ELM'],
  };

  /* --- ELM variants of the frugality study (PV_ELM_pred/scripts/dr_elm_*.py, Applied Energy 2026). Same hidden layer and CV;
     only the solve for beta changes. Each variant searches its own grid, the one of its script; "2-pass" variants:
     pass 1 = ridge, pass 2 = one weighted solve (no iteration), exactly as in the scripts. --- */
  const ELMREF = [REF + '/tools/extreme-learning-machine/', 'Understanding the ELM'];
  const cross = (a, b) => a.flatMap(x => b.map(y => Object.assign({}, x, y)));
  const g1 = (k, vals) => vals.map(v => ({ [k]: v }));
  const madSigma = r => { const s = Float64Array.from(r).sort(), med = quantile(s, 0.5), d = Float64Array.from(r, v => Math.abs(v - med)).sort(); return quantile(d, 0.5) / 0.6745; };
  const twoPass = wfun => c => { // pass 1 ridge on z, pass 2 one solve with weights w(r)
    const { z, mu, sd } = c.stdz(), b0 = c.ridge(z, c.p.lam), r = c.resid(b0, z), w = wfun(r, c.p);
    return c.lin(c.lstsq(z, w), mu, sd);
  };
  const V = {
    elmrr: { name: 'ELM, robust risk', grid: g1('eps', [0.01, 0.1, 0, Math.sqrt(10), 5, 10]),
      fit: c => { const { z, mu, sd } = c.stdz(); return c.lin(c.p.eps === 0 ? c.lstsq(z) : c.ridge(z, c.p.eps ** 2), mu, sd); } },
    elmtik: { name: 'ELM, anisotropic Tikhonov', grid: g1('lam', [10, 25]),
      fit: c => { const { z, mu, sd } = c.stdz(), A = c.G(); for (let j = 0; j < c.n; j++) A[j * c.n + j] += c.p.lam * A[j * c.n + j] / c.a; return c.lin(c.solve(A, c.hz(z)), mu, sd); } },
    elmen: { name: 'ELM, elastic net (2-pass)', grid: cross(g1('lam1', [1, 10]), g1('lam2', [10, 25])),
      fit: c => { const { z, mu, sd } = c.stdz(), b0 = c.ridge(z, c.p.lam2), A = c.G(); for (let j = 0; j < c.n; j++) A[j * c.n + j] += c.p.lam2 + c.p.lam1 / (Math.abs(b0[j]) + 1e-6); return c.lin(c.solve(A, c.hz(z)), mu, sd); } },
    elmmae: { name: 'ELM, MAE loss (2-pass)', grid: cross(g1('lam', [10, 25]), g1('delta', [0.05, 0.1, 0.5])),
      fit: twoPass((r, p) => r.map(v => 1 / Math.sqrt(v * v + p.delta * p.delta))) },
    elml3: { name: 'ELM, L3 loss (2-pass)', grid: cross(g1('lam', [10, 25]), g1('delta', [0.05, 0.1, 0.5])),
      fit: twoPass((r, p) => r.map(v => Math.sqrt(v * v + p.delta * p.delta))) },
    elmlp: { name: 'ELM, Lp loss (2-pass)', grid: cross(g1('lam', [10, 25]), g1('p', [1.25, 1.5, 1.75])),
      fit: twoPass((r, p) => r.map(v => Math.max(Math.abs(v), 1e-6) ** (p.p - 2))) },
    elmhuber: { name: 'ELM, Huber loss (2-pass)', grid: g1('lam', [10, 25]),
      fit: twoPass(r => { const dl = Math.max(1.345 * madSigma(r), 1e-6); return r.map(v => Math.abs(v) <= dl ? 1 : dl / Math.max(Math.abs(v), 1e-6)); }) },
    elmm: { name: 'ELM, M-estimator Welsch (2-pass)', grid: g1('lam', [10, 25]),
      fit: twoPass(r => { const cc = Math.max(2.985 * madSigma(r), 1e-6); return r.map(v => Math.exp(-((v / cc) ** 2))); }) },
    elmlogmse: { name: 'ELM, log-MSE', needsNonneg: true, grid: cross(g1('lam', [25]), g1('c', [0.1, 1, 10, 100])),
      fit: c => { const z0 = c.y.slice(0, c.a).map(v => Math.log(v + c.p.c)), mu = mean(z0), sd = sd1(z0) || 1, beta = c.ridge(z0.map(v => (v - mu) / sd), c.p.lam);
        return fitted((Hm, r) => Math.max(0, Math.exp(Math.min(c.dot(Hm, r, beta) * sd + mu, 20)) - c.p.c), { beta, mu, sd, offset: c.p.c }); } },
    elmboxcox: { name: 'ELM, Box-Cox target', needsNonneg: true, grid: cross(g1('lam', [25]), g1('lbc', [0, 0.25, 0.5, 0.75, 1])),
      fit: c => { const L = c.p.lbc, bc = v => L === 0 ? Math.log(v) : (v ** L - 1) / L, inv = z => L === 0 ? Math.exp(z) : Math.max(1 + L * z, 1e-12) ** (1 / L);
        const z0 = c.y.slice(0, c.a).map(v => bc(v + 1)), mu = mean(z0), sd = sd1(z0) || 1, beta = c.ridge(z0.map(v => (v - mu) / sd), c.p.lam);
        return fitted((Hm, r) => Math.max(0, inv(c.dot(Hm, r, beta) * sd + mu) - 1), { beta, mu, sd, power: L }); } },
    elmglm: { name: 'ELM, GLM Gamma log-link (2-pass)', needsNonneg: true, grid: cross(g1('lam', [25]), g1('c', [0.1, 1, 10, 100])),
      fit: c => { const y = c.y.slice(0, c.a), b0 = c.ridge(y, c.p.lam), muh = c.fitted(b0).map(v => Math.max(v, 1e-3));
        const zz = y.map((v, i) => Math.log(muh[i]) + (v + c.p.c - muh[i]) / muh[i]), w = muh.map(v => v * v), A = c.gramW(w);
        for (let j = 0; j < c.n; j++) A[j * c.n + j] += c.p.lam;
        const beta = c.solve(A, c.hz(zz, w)); return fitted((Hm, r) => Math.max(0, Math.exp(Math.min(c.dot(Hm, r, beta), 20)) - c.p.c), { beta, offset: c.p.c }); } },
    elmcorr: { name: 'ELM, correlated errors (Corr-ELM)', grid: cross(g1('tau', [1, 4, 12]), g1('sigma2', [10, 25])), // tau in steps (script: 0.5, 2, 6 h at 30 min)
      fit: c => { const { z, mu, sd } = c.stdz(), tau = c.p.tau, K = Math.max(1, Math.ceil(5 * tau)), n = c.n, a = c.a;
        const band = col => { const out = Float64Array.from(col); for (let k = 1; k <= K; k++) { const wk = Math.exp(-k / tau); for (let i = 0; i + k < a; i++) { out[i] += wk * col[i + k]; out[i + k] += wk * col[i]; } } return out; };
        const A = new Float64Array(n * n), Hc = [];
        for (let j = 0; j < n; j++) { const col = new Float64Array(a); for (let r = 0; r < a; r++) col[r] = c.H[r * c.nMax + j]; Hc.push(col); }
        const CH = Hc.map(band);
        for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) { let s = 0; const hi = Hc[i], cj = CH[j]; for (let r = 0; r < a; r++) s += hi[r] * cj[r]; A[i * n + j] = A[j * n + i] = s; }
        for (let i = 0; i < n; i++) A[i * n + i] += c.p.sigma2;
        const Cz = band(Float64Array.from(z)), b = new Float64Array(n); for (let i = 0; i < n; i++) { let s = 0; for (let r = 0; r < a; r++) s += Hc[i][r] * Cz[r]; b[i] = s; }
        return c.lin(c.solve(A, b), mu, sd); } },
  };
  for (const id in V) M[id] = Object.assign({ family: 'ELM', usesInputs: true, isELMv: true, ref: ELMREF }, V[id]);

  /* helper object handed to a variant: hidden matrix H (rows 0..a-1 = fit part), size n, combination p */
  function variantCtx(H, nMax, n, a, y, p, st) {
    const c = { H, nMax, n, a, y, p };
    c.G = () => { const A = new Float64Array(n * n); for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) A[i * n + j] = st.A[i * nMax + j]; return A; };
    c.hz = (z, w) => { const b = new Float64Array(n); for (let r = 0; r < a; r++) { const o = r * nMax, zr = w ? w[r] * z[r] : z[r]; for (let i = 0; i < n; i++) b[i] += H[o + i] * zr; } return b; };
    c.gramW = w => { const A = new Float64Array(n * n); for (let r = 0; r < a; r++) { const o = r * nMax, wr = w[r]; for (let i = 0; i < n; i++) { const hi = H[o + i] * wr; for (let j = 0; j <= i; j++) A[i * n + j] += hi * H[o + j]; } } for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) A[j * n + i] = A[i * n + j]; return A; };
    c.solve = (A, b) => solveSym(A, n, b, n) || new Float64Array(n);
    c.lstsq = (z, w) => leastSquares(a, n, (i, j) => H[i * nMax + j], z, w);
    c.ridge = (z, lam) => { const A = c.G(); for (let i = 0; i < n; i++) A[i * n + i] += lam; return c.solve(A, c.hz(z)); };
    c.stdz = () => { const yf = y.slice(0, a), mu = mean(yf), sd = sd1(yf) || 1; return { z: yf.map(v => (v - mu) / sd), mu, sd }; };
    c.dot = (Hm, r, beta) => { let s = 0; const o = r * nMax; for (let i = 0; i < n; i++) s += Hm[o + i] * beta[i]; return s; };
    c.fitted = beta => { const out = new Array(a); for (let r = 0; r < a; r++) out[r] = c.dot(H, r, beta); return out; };
    c.resid = (beta, z) => c.fitted(beta).map((v, r) => z[r] - v);
    c.lin = (beta, mu, sd) => fitted((Hm, r) => c.dot(Hm, r, beta) * sd + mu, { beta, mu, sd });
    return c;
  }

  // Direct analogue predictor. Brath et al. (2002), Eqs. (5)-(6).
  // FrugalCast adaptations: k = Size BEFORE reduction; shared preparation,
  // fold-fitted standardized features/clock inputs, temporal CV and common bands.
  M.knn = {
    name: 'kNN analogues', family: 'Classical',
    usesInputs: true, isKNN: true,
    ref: ['https://doi.org/10.5194/hess-6-627-2002', 'Nearest neighbours: published method'],
    fit: (ctx, h, ts, p) => {
      const k = p.LB;
      if (!Number.isInteger(k) || k < 1) throw new Error('kNN: input size and neighbour count must be positive integers.');
      if (ts.length < k) throw new Error(`kNN: ${k} neighbours requested but only ${ts.length} learning windows are available.`);
      // Refit supervised reduction inside a validation prefix, never using its labels.
      let context = ctx;
      const method = selectedInputs(ctx, h)?.method;
      if (method === 'mi' || method === 'pacf') {
        context = { ...ctx, cfg: { ...ctx.cfg } };
        prepareInputSelection({ cfg: context.cfg, models: ['knn'] }, context);
      }
      const row = rowMaker(context, ts, p.LB, h, true, false), first = row(ts[0]), d = first.length;
      const X = new Float64Array(ts.length * d), target = new Float64Array(ts.length);
      for (let i = 0; i < ts.length; i++) {
        if (ts[i] + h >= ctx.Ntr) throw new Error('kNN: a neighbour target lies outside the fit prefix.');
        const x = i ? row(ts[i]) : first;
        if (x.some(v => !Number.isFinite(v)) || !Number.isFinite(ctx.S[ts[i] + h])) throw new Error('kNN: non-finite learning inputs or targets.');
        X.set(x, i * d); target[i] = ctx.S[ts[i] + h];
      }
      // Difference before centring avoids creating unequal distances at exact
      // midpoints. It is algebraically the same standardized Euclidean metric.
      // Keep PCA in its projected coordinates; no metric tolerance is introduced.
      const useDifference = !row.state.P && !row.state.attention, source = ctx.raw || ctx.S;
      const lagIDs = row.state.lags || Array.from({length:p.LB},(_,j)=>p.LB-j);
      const uncentered = t => {
        const values = row(t);
        for(let j=0;j<lagIDs.length;j++) {
          const index=t-lagIDs[j]+1;
          values[j]=source[index]-(ctx.prof ? ctx.prof[index%ctx.prof.length] : 0);
        }
        return values;
      };
      const distanceScale = Array.from({length:d},(_,j)=>j<lagIDs.length ? row.state.sd[j]*(ctx.scale||1) : 1);
      const distanceBank = X; // reuse the sole bank allocation
      if(useDifference) for(let i=0;i<ts.length;i++)distanceBank.set(uncentered(ts[i]),i*d);
      function neighbours(t) {
        const query = useDifference ? uncentered(t) : row(t), distances = [], indexes = [];
        if (query.some(v => !Number.isFinite(v))) throw new Error('kNN: non-finite query inputs.');
        // A max heap retains only the best k rows. Equal distances keep older rows.
        const worse = (a, b) => distances[a] > distances[b] || (distances[a] === distances[b] && indexes[a] > indexes[b]);
        const swap = (a,b) => { [distances[a], distances[b]] = [distances[b], distances[a]]; [indexes[a], indexes[b]] = [indexes[b], indexes[a]]; };
        for (let i = 0; i < ts.length; i++) {
          if ((i & 1023) === 0 && p.stop?.()) throw new Error('kNN: stopped by user.');
          let distance = 0;
          for (let j = 0; j < d; j++) {
            const delta = (query[j] - distanceBank[i*d+j])/(useDifference ? distanceScale[j] : 1); distance += delta*delta;
            if (distances.length === k && distance > distances[0]) break;
          }
          if (!Number.isFinite(distance)) throw new Error('kNN: squared distance overflow; rescale the input series.');
          if (distances.length < k) {
            distances.push(distance); indexes.push(i);
            let a = indexes.length - 1;
            while (a > 0) { const b = (a-1) >> 1; if (!worse(a,b)) break; swap(a,b); a=b; }
          } else if (distance < distances[0] || (distance === distances[0] && i < indexes[0])) {
            distances[0] = distance; indexes[0] = i;
            let a = 0;
            while (true) { let b = a*2+1; if (b >= k) break;
              if (b+1 < k && worse(b+1,b)) b++;
              if (!worse(b,a)) break; swap(a,b); a=b;
            }
          }
        }
        const order = indexes.map((i,j) => ({ index:i, distance:distances[j] }))
          .sort((a,b) => a.distance-b.distance || a.index-b.index);
        return { indexes: order.map(v=>v.index), issues: order.map(v=>ts[v.index]), squaredDistances: order.map(v=>v.distance) };
      }
      const f = t => {
        const found = neighbours(t);
        const firstTarget = target[found.indexes[0]];
        if (found.indexes.every(i => target[i] === firstTarget)) return firstTarget;
        let value = 0; for (const i of found.indexes) value += target[i] / k;
        if (!Number.isFinite(value)) throw new Error('kNN: forecast overflow.');
        return value;
      };
      f.neighbours = neighbours;
      return fitted(f, { row:row.state, distanceBank, distanceScale, useDifference, target, issues:ts.slice(), k, dimension:d,
        history: Math.max(...(row.state.lags || Array.from({length:p.LB},(_,j)=>j+1))),
        strategy:'direct-knn', horizon:h, metric:'squared-euclidean', weights:'uniform',
        tieBreak:'older fit row first', neighboursEqual:'Size before reduction' });
    },
    run: (ctx, h, smp, clip, progress, stop) => {
      const selection = selectedInputs(ctx,h);
      const sizes = selection ? [selection.pool] : ctx.cfg.opt.inputs ? ctx.cfg.lbOpts : [ctx.cfg.lbFixed];
      let best = null; const tried = [], rejected = [];
      for (const LB of sizes) {
        if (!Number.isInteger(LB) || LB < 1) throw new Error('kNN: input size must be a positive integer.');
        const available = Math.min(...smp.folds.map(f=>f.fitTs.length));
        if (LB > available) { rejected.push({inputs:LB, neighbours:LB, why:`only ${available} fit windows in the shortest validation prefix`}); continue; }
        const residuals = [], statistics = [];
        for (const {a,b,fitTs,context,errorAt,calibrationAt} of smp.folds) {
          const predictor = M.knn.fit(context,h,fitTs,{LB,stop});
          let ss=0, bias=0, count=0;
          for(let i=a;i<b;i++) {
            const prediction=predictor(smp.tr[i]),e=errorAt(smp.tr[i],prediction);residuals.push(ctx.boxcox?calibrationAt(smp.tr[i],prediction):e);
            if(keepCV(smp,i)){ss+=e*e;bias+=e;count++;}
          }
          statistics.push(foldStats(ss,bias,count,cvScale(ctx)));
        }
        const cv = mean(statistics.filter(f=>f.n).map(f=>f.rmse/cvScale(ctx)));
        tried.push({inputs:LB,neighbours:LB,cv,cvFolds:statistics});
        if(Number.isFinite(cv) && (!best || cv < best.cv)) best={LB,cv,residuals,statistics};
        progress?.();
      }
      if(!best) throw new Error('kNN: no feasible input size with k = Size; reduce Size or provide more learning values.');
      const f=M.knn.fit(ctx,h,smp.tr,{LB:best.LB,stop});
      return {tried, pred:smp.te.map(t=>clip(f(t))),resid:best.residuals,cv:best.cv,cvFolds:best.statistics,
        fittedState:f.state,nparams:0,chosen:{...chosenInputDetails(ctx,h,f.state.row),inputs:best.LB,
          retainedLagCoordinates:f.state.row.k,
          neighbours:best.LB,neighboursEqual:'Size before reduction',metric:'squared-euclidean',weights:'uniform',
          featureDimension:f.state.dimension,trainingWindows:smp.tr.length,
          ...(rejected.length ? {rejectedCandidates:rejected} : {})}};
    }
  };

  /* 2.0 (Cyril 2026-12-23): CART and gradient boosting, the simplest form. Small by default; the user can choose the size, only Size (the lags) can be searched.
     A tree asks questions "input < limit?" and answers the mean of the learning targets that gave the same answers.
     CART (Breiman et al., 1984) is one tree. GB (Friedman, 2001, squared error) adds small trees: each one learns the errors
     left by the previous ones. Both forecast the change from the last value, y(t+h) - y(t): a tree cannot answer outside the
     values it has learned, so a trend would stop it. Inputs: the past values minus the last one, the last value, the clock.
     No scaling: a change of unit keeps the same questions. MI or PACF can keep fewer past values; no PCA and no attention, which
     mix the values and raised the validation error in 27 to 32 of 38 cases.
     Limits tried: the 31 cuts that put the same number of learning values in 32 classes. */
  const CLASSES = 32, MIN_LEAF = 20;
  function cutsOf(x) { const s = Float64Array.from(x).sort(); return Array.from({ length: CLASSES - 1 }, (_, k) => s[Math.floor((k + 1) * s.length / CLASSES)]); }
  function classesOf(x, cuts) { return Uint8Array.from(x, v => { let k = 0; while (k < cuts.length && v >= cuts[k]) k++; return k; }); }

  // One tree on the errors of the given rows. The errors are updated in place: error = error - rate x answer.
  function growTree(C, cuts, error, rows, depth, rate) {
    const n = rows.length; let total = 0; for (let q = 0; q < n; q++) total += error[rows[q]];
    let best = total * total / n, input = -1, cut = 0; // best split: largest (sum left)²/n left + (sum right)²/n right = smallest squared error; equal scores up to rounding: the first input is kept
    if (depth > 0) C.forEach((c, j) => {
      const sum = new Float64Array(CLASSES), count = new Uint32Array(CLASSES);
      for (let q = 0; q < n; q++) { const i = rows[q]; sum[c[i]] += error[i]; count[c[i]]++; }
      for (let k = 0, left = 0, m = 0; k < CLASSES - 1; k++) {
        left += sum[k]; m += count[k];
        if (m < MIN_LEAF || n - m < MIN_LEAF) continue;
        const score = left * left / m + (total - left) ** 2 / (n - m);
        if (score > best * (1 + 1e-9)) { best = score; input = j; cut = k; }
      }
    });
    if (input < 0) { const value = rate * total / n; for (let q = 0; q < n; q++) error[rows[q]] -= value; return { value }; }
    const c = C[input];
    return { input, below: cuts[input][cut],
      yes: growTree(C, cuts, error, rows.filter(i => c[i] <= cut), depth - 1, rate),
      no: growTree(C, cuts, error, rows.filter(i => c[i] > cut), depth - 1, rate) };
  }
  const answer = (node, x) => { while (node.yes) node = x[node.input] < node.below ? node.yes : node.no; return node.value; };
  const nodesOf = node => (node.yes ? 1 + nodesOf(node.yes) + nodesOf(node.no) : 1);
  E.treesPredict = (state, x) => state.trees.reduce((s, tree) => s + answer(tree, x), state.start); // also used by the inspector and Local
  E.treeNodes = nodesOf;

  // y = function giving the prepared value at a step; lags, oldest first, end with 1, the last value; clock = sine and cosine inputs of the target step
  E.treeInputs = (y, t, lags, clock) => lags.map(k => (k > 1 ? y(t - k + 1) - y(t) : y(t))).concat(clock);

  // cfg.trees, optional: cartDepth 1 to 8, gbTrees 1 to 200, gbDepth 1 to 5, gbRate above 0 up to 1
  E.treeDefaults = { cartDepth: 5, gbTrees: 50, gbDepth: 3, gbRate: 0.2 };
  E.treeSettings = cfg => {
    const s = { ...E.treeDefaults, ...cfg.trees }, whole = (v, max) => Number.isInteger(v) && v >= 1 && v <= max;
    if (Object.keys(s).length !== 4 || !whole(s.cartDepth, 8) || !whole(s.gbTrees, 200) || !whole(s.gbDepth, 5) || !(s.gbRate > 0 && s.gbRate <= 1))
      throw new Error('Trees: cartDepth is a whole number from 1 to 8, gbTrees from 1 to 200, gbDepth from 1 to 5, gbRate above 0 and up to 1.');
    return s;
  };

  function fitTrees(ctx, h, ts, { LB: L }, trees, depth, rate) {
    const kept = selectedInputs(ctx, h), all = kept && kept.method !== 'pca' ? kept.lags : Array.from({ length: L }, (_, k) => k + 1);
    const lags = all.filter(k => k > 1).sort((a, b) => b - a).concat(1); // the last value is always kept: the forecast starts from it
    const S = ctx.S, y = t => S[t], row = t => E.treeInputs(y, t, lags, timeFeat(ctx, t + h));
    const X = ts.map(row), change = ts.map(t => S[t + h] - S[t]), start = mean(change), state = { lags, start, rate, trees: [] };
    const inputs = X[0].map((_, j) => X.map(x => x[j])), cuts = inputs.map(cutsOf), C = inputs.map((x, j) => classesOf(x, cuts[j]));
    const error = Float64Array.from(change, v => v - start), rows = Uint32Array.from(ts, (_, i) => i);
    for (let k = 0; k < trees; k++) state.trees.push(growTree(C, cuts, error, rows, depth, rate));
    return fitted(t => S[t] + E.treesPredict(state, row(t)), state);
  }
  M.cart = { name: 'CART (one regression tree)', family: 'Trees', usesInputs: true, isTree: true,
    ref: ['https://doi.org/10.1201/9781315139470', 'Classification and regression trees'], fit: (ctx, h, ts, p) => fitTrees(ctx, h, ts, p, 1, E.treeSettings(ctx.cfg).cartDepth, 1) };
  M.gb = { name: 'GB (gradient-boosted trees)', family: 'Trees', usesInputs: true, isTree: true,
    ref: ['https://doi.org/10.1214/aos/1013203451', 'Gradient boosting machine'], fit(ctx, h, ts, p) { const s = E.treeSettings(ctx.cfg); return fitTrees(ctx, h, ts, p, s.gbTrees, s.gbDepth, s.gbRate); } };


  // ---------- running one model on one horizon ----------

  /* models without inputs; `grid` (if any) searched by CV; a predictor with .scale(t) gives scaled intervals (residual / scale) */
  /* validation RMSE of one fold: all targets, or only those flagged in smp.cvKeep (solar series, cvOn: 'day' = observed target > 0) */
  const foldStats = (sum, bias, n, scale) => ({
    n, rmse: n ? Math.sqrt(sum / n) * scale : null, bias: n ? -bias / n * scale : null,
  });
  const keepCV = (smp, i) => !smp.cvKeep || smp.cvKeep[i] === 1;
  // plainState: copy of a fitted state with typed arrays as plain arrays and no functions or contexts, for the JSON export (2026-12-02)
  function plainState(s, depth = 0) {
    if (s == null || depth > 16) return null; // 16: a CART tree of depth 8 goes 11 levels down
    if (typeof s === 'number' || typeof s === 'string' || typeof s === 'boolean') return s;
    if (typeof s === 'function') return undefined;
    if (ArrayBuffer.isView(s)) return Array.from(s);
    if (Array.isArray(s)) return s.map(v => plainState(v, depth + 1));
    if (typeof s === 'object') { if (s.cfg && s.S) return undefined; const o = {}; for (const k of Object.keys(s)) { const v = plainState(s[k], depth + 1); if (v !== undefined) o[k] = v; } return o; }
    return undefined;
  }
  // kNN: the bank of learning windows (one row per learning issue time) is rebuilt from the learning series with row.mu and row.sd,
  // so it is not copied (about 1 MB for 10k values); its size is given instead
  function exportState(id, s) {
    const o = plainState(s);
    if (id === 'knn' && o) { o.bankRows = o.issues ? o.issues.length : null; o.firstIssue = o.issues?.[0] ?? null; o.lastIssue = o.issues?.at(-1) ?? null; delete o.distanceBank; delete o.target; delete o.issues; }
    return o;
  }
  function runSimple(ctx, m, h, smp, clip) {
    const tr = smp.tr, grid = m.grid ? m.grid(ctx, h) : [{}];
    let best = null; const tried = [];
    for (const p of grid) {
      const resid = [], sc = [];
      for (const { a, b, fitTs, context, errorAt, calibrationAt } of smp.folds) {
        const f = m.fit(context, h, fitTs, p); let s = 0, nk = 0, bias = 0;
        for (let i = a; i < b; i++) {
          const t = tr[i],prediction=f(t), e = errorAt(t, prediction); if (keepCV(smp, i)) { s += e * e; bias += e; nk++; }
          resid.push(ctx.boxcox?(f.scale?(context.S[t+h]-prediction)/f.scale(t):calibrationAt(t,prediction)):(f.scale?e*ctx.scale/(f.scale(t)*context.scale):e));
        }
        sc.push(foldStats(s, bias, nk, cvScale(ctx)));
      }
      const cv = mean(sc.filter(f => f.n).map(f => f.rmse / cvScale(ctx)));
      tried.push(Object.assign({}, p, { cv, cvFolds: sc })); if (Number.isFinite(cv) && (!best || cv < best.cv)) best = { cv, p, resid, cvFolds: sc };
    }
    if (!best) throw new Error('No finite candidate for ' + m.name + '.');
    const f = m.fit(ctx, h, tr, best.p);
    return { tried: grid.length > 1 ? tried : [], pred: smp.te.map(t => clip(f(t))), resid: best.resid, cv: best.cv, cvFolds: best.cvFolds, fittedState: f.state, chosen: Object.assign(f.theta !== undefined ? { theta: +f.theta.toFixed(4) } : {}, f.orders ? { 'orders p(h)': `${Math.min(...f.orders)} to ${Math.max(...f.orders)}, median ${f.orders.slice().sort((x, y) => x - y)[f.orders.length >> 1]}` } : {}, best.p, m === M.complexar && selectedInputs(ctx,h) ? { ...chosenInputDetails(ctx,h,f.state.complexRow), extension: 'input-reduced complex AR', ...(f.state.complexRow.pcaDefinition ? { pcaDefinition:f.state.complexRow.pcaDefinition } : {}) } : {}), scale: f.scale ? smp.te.map(t => f.scale(t)) : null };
  }

  function runAR(ctx, m, h, smp, clip, progress) {
    const requested=selectedInputs(ctx,h),selection=(m===M.ar||((m===M.arma||m.isTree)&&requested?.method!=='pca'))?requested:null;
    const tr = smp.tr, lbs = selection ? [selection.pool] : ctx.cfg.opt.inputs ? ctx.cfg.lbOpts : [ctx.cfg.lbFixed];
    let best = null; const tried = [];
    for (const LB of lbs) {
      const resid = [], sc = [];
      for (const { a, b, fitTs, context, errorAt, calibrationAt } of smp.folds) {
        const f = m.fit(context, h, fitTs, { LB, _trTs: fitTs });
        let sum = 0, nk = 0, bias = 0;
        for (let i = a; i < b; i++) {
          const prediction=f(tr[i]),e=errorAt(tr[i],prediction);if(keepCV(smp,i)){sum+=e*e;bias+=e;nk++;}resid.push(ctx.boxcox?calibrationAt(tr[i],prediction):e);
        }
        sc.push(foldStats(sum, bias, nk, cvScale(ctx)));
      }
      const cv = mean(sc.filter(f => f.n).map(f => f.rmse / cvScale(ctx)));
      tried.push({ inputs: LB, cv, cvFolds: sc }); if (Number.isFinite(cv) && (!best || cv < best.cv)) best = { cv, LB, resid, cvFolds: sc };
      progress && progress();
    }
    if (!best) throw new Error('No finite candidate for ' + m.name + '.');
    const f = m.fit(ctx, h, tr, { LB: best.LB, _trTs: tr });
    const chosen = { inputs: best.LB }; if (f.theta !== undefined) chosen.theta = +(+f.theta).toFixed(4);
    if (ctx.cfg.pca && f.state && f.state.row && f.state.row.P) chosen['PCA components'] = f.state.row.k; // K of the 95 % PCA, shown next to the lags
    if (m === M.ar || ((m===M.arma||m.isTree)&&selection)) Object.assign(chosen, chosenInputDetails(ctx, h, f.state?.row));
    if (m.isTree) { chosen.inputs = f.state.lags.length; if (selection) chosen.lags = f.state.lags.slice().reverse(); chosen.trees = f.state.trees.length; chosen.nodes = f.state.trees.reduce((s, tree) => s + nodesOf(tree), 0); }
    return { tried: lbs.length > 1 ? tried : [], pred: smp.te.map(t => clip(f(t))), resid: best.resid, chosen, cv: best.cv, cvFolds: best.cvFolds, fittedState: f.state, nparams: m.isTree ? chosen.nodes : (selection ? (m===M.arma?selection.lags.length:f.state.row.k) : best.LB) + 1 + (m === M.arma ? 0 : timeFeat(ctx, 0).length) }; // 1.9.0 (U4): ARMA rows hold no clock input
  }

  function elmParameters(m, cfg) {
    if (m.isELMv) return m.grid;
    if (m.ols) return [{}];
    return [{ ridge: cfg.opt.ridge ? 'gcv' : cfg.lamFixed }];
  }

  function fitHiddenModel(m, H, nMax, n, y, fitEnd, params, stats) {
    if (m.isELMv) return m.fit(variantCtx(H, nMax, n, fitEnd, y, params, stats));
    const target = y.slice(0, fitEnd);
    let fit;
    if (m.ols) {
      const mu = mean(target), sd = sd1(target) || 1;
      const beta = leastSquares(fitEnd, n, (i, j) => H[i * nMax + j], target.map(v => (v - mu) / sd));
      fit = { beta, mu, sd };
    } else {
      fit = params.ridge === 'gcv' ? elmGCV(stats, target, n, nMax) : elmBeta(stats, target, n, nMax, params.ridge);
    }
    const predict = fit.beta ? (matrix, row) => predRow(matrix, row, nMax, fit, n) : () => NaN;
    predict.lambda = fit.lam;
    predict.state = fit;
    return predict;
  }

  function runELM(ctx, m, h, smp, clip, progress, shouldStop) {
    const c = ctx.cfg, tr = smp.tr, activation = ACT[c.act] || ACT.sigmoid;
    const selection = selectedInputs(ctx, h), searchInputs = c.opt.inputs && !selection;
    const lbs = selection ? [selection.pool] : c.opt.inputs ? c.lbOpts : [c.lbFixed];
    const nhs = c.opt.neurons ? c.nhOpts : [c.nhFixed];
    const ncand = (searchInputs || c.opt.neurons) ? c.ncand : c.ncandFixed;
    const nMax = Math.max(...nhs), rnd = mulberry32((c.seed + h) >>> 0);
    const options = nhs.flatMap(n => elmParameters(m, c).map(params => ({ n, params })));
    const calibrationSize = smp.folds.reduce((size, { a, b }) => size + b - a, 0);
    const foldInputs = (LB, { b, fitTs, context }) => {
      const issues = tr.slice(0, b);
      return { x: design(context, issues, fitTs, LB, h, true, true), y: issues.map(t => context.S[t + h]) };
    };
    let best = null; const tried = [];
    for (const LB of lbs) {
      const prepared = smp.folds.map(fold => foldInputs(LB, fold));
      const d = prepared[0].x[0].length;
      for (let candidate = 1; candidate <= ncand; candidate++) {
        if (shouldStop && shouldStop()) throw new Error('stopped');
        const layer = elmLayer(d, nMax, rnd), foldResults = options.map(() => []);
        const residuals = options.map(() => new Float64Array(calibrationSize));
        let offset = 0;
        for (const [fi, fold] of smp.folds.entries()) {
          const { a, b, fitEnd, errorAt, calibrationAt } = fold, { x, y } = prepared[fi];
          const H = hidden(x, layer, activation, nMax);
          const stats = m.ols ? null : hiddenStats(H, y, nMax, fitEnd);
          for (const [i, { n, params }] of options.entries()) {
            const predict = fitHiddenModel(m, H, nMax, n, y, fitEnd, params, stats);
            let sum = 0, nk = 0, bias = 0;
            for (let r = a; r < b; r++) {
              const prediction=predict(H,r),e=errorAt(tr[r],prediction);
              residuals[i][offset+r-a]=ctx.boxcox?calibrationAt(tr[r],prediction):e;
              if (keepCV(smp, r)) { sum += e * e; bias += e; nk++; }
            }
            foldResults[i].push(foldStats(sum, bias, nk, cvScale(ctx)));
          }
          offset += b - a;
        }
        for (const [i, { n, params }] of options.entries()) {
          const cvFolds = foldResults[i];
          const cv = mean(cvFolds.filter(f => f.n).map(f => f.rmse / cvScale(ctx)));
          tried.push(Object.assign({ inputs: LB, neurons: n }, selection ? { ...chosenInputDetails(ctx, h, null), candidatePool: selection.pool } : {}, params.ridge === 'gcv' ? { ridge: 'GCV' } : params, { candidate, cv, cvFolds }));
          if (Number.isFinite(cv) && (!best || cv < best.cv)) {
            best = { cv, LB, candidate, n, params, layer, resid: residuals[i], cvFolds };
          }
        }
        progress && progress();
      }
    }
    if (!best) throw new Error('No finite candidate for ' + m.name + '.');

    const { cv, LB, candidate, n, params, layer, resid } = best;
    const row = rowMaker(ctx, tr, LB, h, true);
    const x = designRows(row, tr, LB, true), y = tr.map(t => ctx.S[t + h]);
    const H = hidden(x, layer, activation, nMax);
    const stats = m.ols ? null : hiddenStats(H, y, nMax, tr.length);
    const predict = fitHiddenModel(m, H, nMax, n, y, tr.length, params, stats);
    const xTest = designRows(row, smp.te, LB, true), testHidden = hidden(xTest, layer, activation, nMax);
    const pred = smp.te.map((_, row) => clip(predict(testHidden, row)));
    const settings = params.ridge === 'gcv' ? { 'ridge λ (GCV)': +predict.lambda.toPrecision(3) } : params;
    return { tried: tried.length > 1 ? tried : [], pred, resid, cv, cvFolds: best.cvFolds, chosen: { inputs: LB, ...(ctx.cfg.pca && row.state && row.state.P ? { 'PCA components': row.k } : {}), neurons: n, ...settings, candidate, ...chosenInputDetails(ctx, h, row.state) },
      nparams: n * (x[0].length + 2), fittedState: { row: row.state, layer, n, nMax, fit: predict.state } };
  }

  /* ---------- intervals and scores ---------- */
  /* inverse of the standard normal CDF (Acklam), for Gaussian bands and QQ plots */
  function probit(p) {
    const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239],
      b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572],
      c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783],
      d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416], pl = 0.02425;
    if (p < pl) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
    if (p > 1 - pl) { const q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
    const q = p - 0.5, r = q * q;
    return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  E.probit = probit;
  /* Conformal-style calibration on temporal out-of-fold errors, NOT CV+ or split conformal.
     Symmetric: score |r|, rank ceil((n+1) coverage), centred on the point forecast.
     Asymmetric (1.7.0): alpha- from the negative errors, alpha+ from the positive ones, same rank rule on each pool; median = forecast.
     The complete quantile function also defines centiles, PIT and approximate CRPS.
     Rank outside 1..n means an unbounded tail; never silently cap that rank at n.
     Phases with <20 errors or insufficient ranks for the requested limits/99 centiles
     fall back to the global calibration group. No exchangeability guarantee is asserted. */
  function band(pred, resid, qlo, qhi, clip, kind, scale, ph, asymmetric, gkeep) {
    if (!resid.length || !resid.every(Number.isFinite)) throw new Error('Intervals need finite out-of-sample calibration errors.');
    const up = x => Math.ceil(x - 4 * Number.EPSILON * Math.max(1, Math.abs(x)));
    const down = x => Math.floor(x + 4 * Number.EPSILON * Math.max(1, Math.abs(x)));
    const mode = kind === 'gaussian' ? 'gaussian' : asymmetric ? 'asymmetric' : 'symmetric';
    if (mode === 'symmetric' && Math.abs(qlo + qhi - 1) > 1e-12) throw new Error('Symmetric intervals need balanced lower and upper levels; choose asymmetric intervals for separate tails.');
    const mk = rs => {
      const r = Float64Array.from(rs).sort(), n = r.length, gm = mean(r), gs = n > 1 ? sd1(r) : 0;
      // 1.7.0 (Cyril, 2026-12-03): Gaussian centred on the point forecast, width = root mean square of the errors (k_alpha x RMSE)
      const grms = n ? Math.sqrt(r.reduce((t, v) => t + v * v, 0) / n) : 0;
      const abs = Float64Array.from(rs, Math.abs).sort();
      // 1.7.0 (Cyril, 2026-12-03): asymmetric = alpha+ from the positive errors, alpha- from the negative ones, each by the
      // symmetric rule ceil((m+1)(2p-1)) on its own pool; Q(0.5) = 0, so every band contains the point forecast (Lean: SignSplitBand)
      const pos = Float64Array.from(rs.filter(v => v > 0)).sort(), neg = Float64Array.from(rs.filter(v => v < 0), v => -v).sort();
      const side = (vals, cover) => { const m = vals.length; if (!m) return 0; const k = Math.max(1, up((m + 1) * cover)); return k > m ? Infinity : vals[k - 1]; };
      const rank = (values, k) => k < 1 ? -Infinity : k > n ? Infinity : values[k - 1];
      const Q = mode === 'gaussian' ? (p => p === 0.5 ? 0 : grms * probit(p)) : mode === 'asymmetric'
        ? (p => p === 0.5 ? 0 : p < 0.5 ? -side(neg, 1 - 2 * p) : side(pos, 2 * p - 1))
        : (p => p === 0.5 ? 0 : (p < 0.5 ? -1 : 1) * rank(abs, Math.max(1, up((n + 1) * Math.abs(2 * p - 1)))));
      const cent = Array.from({ length: 99 }, (_, k) => Q((k + 1) / 100));
      return { lo: Q(qlo), hi: Q(qhi), cent, Q, n, gm, gs, grms, npos: pos.length, nneg: neg.length };
    };
    const finite = g => Number.isFinite(g.lo) && Number.isFinite(g.hi) && g.cent.every(Number.isFinite);
    // gkeep (solar series, Cyril 2026-11-26): the GLOBAL group keeps only daytime errors (night zeros would narrow it);
    // per-phase groups are unchanged, phases falling back to the global group get the daytime one
    const gres = gkeep ? resid.filter((_, k) => gkeep[k]) : resid, dayOnly = !!gkeep && gres.length > 0;
    const G = mk(dayOnly ? gres : resid), notes = {};
    let tab = null, cph = null, fallback = [];
    if (ph && ph.T >= 2 && ph.rph.length === resid.length) {
      const groups = Array.from({ length: ph.T }, () => []);
      for (let k = 0; k < resid.length; k++) groups[ph.rph[k]].push(resid[k]);
      tab = groups.map((g, phase) => {
        if (g.length >= 20) { const candidate = mk(g); if (mode === 'gaussian' || finite(candidate)) return candidate; }
        fallback.push(phase); return G;
      });
      cph = ph.tph;
    }
    if (fallback.length) notes.phaseFallback = `${fallback.length} phase(s) use the global calibration errors: too few errors for the requested conformal ranks or the 99 centiles.`;
    const usesG = !tab || (fallback.length > 0 && (fb => Array.from(cph).some(q => fb.has(q)))(new Set(fallback))); // Codex review 2026-12-09: a forecast's phase really falls back on G
    if (mode !== 'gaussian' && !finite(G) && usesG) { // 1.9.0 (step 1b): only when a forecast uses the global group;: say which side, how many errors and how many the rule needs (no number changes)
      const need = c => { if (!(c < 1 - 1e-9)) return Infinity; /* at or within 1e-9 of level 0 % or 100 %: over 10^9 errors, or none */ let m = Math.max(1, Math.floor(c / (1 - c)) - 2); while (Math.max(1, up((m + 1) * c)) > m) m++; while (m > 1 && Math.max(1, up(m * c)) <= m - 1) m--; return m; }; // fewest errors for which the rank k = ceil((m+1)c) exists (k <= m), checked both ways; level 0 % or 100 %: none
      const pct = p => `${(p * 100).toLocaleString('en', { maximumSignificantDigits: 15, maximumFractionDigits: 20 })} %`, s = (k, w) => `${k.toLocaleString('en')} ${w}${k === 1 ? '' : 's'}`, atLeast = (m, w) => Number.isFinite(m) ? `needs at least ${s(m, w)}` : 'is infinite for any realistic number of errors (level 0 % or 100 %, or within 0.00000005 % of them)', cnt = G.n.toLocaleString('en');
      const loOff = !Number.isFinite(G.lo) || G.cent.slice(0, 49).some(v => !Number.isFinite(v)), hiOff = !Number.isFinite(G.hi) || G.cent.slice(50).some(v => !Number.isFinite(v)), parts = [];
      const infC = (lo, hi) => G.cent.slice(lo, hi).filter(v => !Number.isFinite(v)).length; // infinite centiles sit at the ends (1 %, 2 %, ... or 99 %, 98 %, ...)
      const what = (lim, p, k, lowSide) => [!Number.isFinite(lim) ? `the ${pct(p)} limit` : '', k ? (lowSide ? `the 1 %${k > 1 ? ` to ${k} %` : ''} centile${k > 1 ? 's' : ''}` : `the ${k > 1 ? `${100 - k} % to ` : ''}99 % centile${k > 1 ? 's' : ''}`) : ''].filter(Boolean).join(' and ');
      const needs = (lim, p, m, k, c, w) => [!Number.isFinite(lim) ? `the ${pct(p)} limit ${atLeast(m, w)}` : '', k && !(!Number.isFinite(lim) && m === need(0.98)) ? `the ${c} centile needs at least ${s(need(0.98), w)}` : ''].filter(Boolean).join(', ');
      if (mode === 'asymmetric') {
        if (loOff) parts.push(`${what(G.lo, qlo, infC(0, 49), true)} = −∞: ${G.nneg.toLocaleString('en')} of ${cnt} calibration errors ${G.nneg === 1 ? 'is' : 'are'} negative (the forecast above the measure); ${needs(G.lo, qlo, need(1 - 2 * qlo), infC(0, 49), '1 %', 'negative error')}`);
        if (hiOff) parts.push(`${what(G.hi, qhi, infC(50, 99), false)} = +∞: ${G.npos.toLocaleString('en')} of ${cnt} calibration errors ${G.npos === 1 ? 'is' : 'are'} positive (the forecast below the measure); ${needs(G.hi, qhi, need(2 * qhi - 1), infC(50, 99), '99 %', 'positive error')}`);
      } else parts.push(`${[what(G.lo, qlo, infC(0, 49), true), what(G.hi, qhi, infC(50, 99), false)].filter(Boolean).join(' and ')} infinite: ${s(G.n, 'calibration error')}; ${[!Number.isFinite(G.lo) || !Number.isFinite(G.hi) ? `the ${pct(qlo)}–${pct(qhi)} limits ${atLeast(need(Math.abs(qhi - qlo)), 'calibration error').replace(/^needs /, 'need ').replace(/^is /, 'are ')}` : '', infC(0, 49) || infC(50, 99) ? `the 1 % and 99 % centiles need at least ${s(need(0.98), 'calibration error')}` : ''].filter(Boolean).join(', ')}`);
      notes.interval = `Conformal interval: ${parts.join('; ')}. Infinite values are exported explicitly; some probabilistic scores can be infinite.`;
    }
    const at = i => tab ? tab[cph[i]] : G, sc = scale || pred.map(() => 1);
    const value = (i, offset) => clip(pred[i] + (sc[i] === 0 ? 0 : offset * sc[i]));
    return { lo: pred.map((_, i) => value(i, at(i).lo)), hi: pred.map((_, i) => value(i, at(i).hi)),
      cq: (i, k) => value(i, at(i).cent[k]), cent: tab ? tab.map(t => t.cent) : G.cent, cph, sc, rlo: G.lo, rhi: G.hi,
      notes, mode, calibration: { source: 'temporal-out-of-fold-errors', n: resid.length, mode, fallbackPhases: fallback, globalPool: dayOnly ? 'daytime' : 'all', nGlobal: dayOnly ? gres.length : resid.length },
      offsets: tab ? tab.map(({ lo, hi }) => ({ lo, hi })) : { lo: G.lo, hi: G.hi },
      pitSpan: (y, i) => {
        const group = at(i), shift = pred[i], factor = sc[i], zeroClip = clip(-1) === 0;
        const point = v => y === v ? [0, 1] : y < v ? [0, 0] : [1, 1];
        if (zeroClip && y < 0) return [0, 0];
        if (factor === 0) return point(clip(shift));
        if (mode === 'gaussian') {
          const center = shift, sigma = group.grms * factor;
          if (!sigma) return point(clip(center));
          const u = normalCdf((y - center) / sigma);
          return [zeroClip && y === 0 ? 0 : u, u];
        }
        // Generalised inverse of the SAME stepwise quantile used by every output.
        // F(y-) = measure{p: Q(p)<y}, F(y) = measure{p: Q(p)<=y}; ties form a PIT span.
        const invert = inclusive => {
          let lo = 0, hi = 1;
          for (let k = 0; k < 54; k++) {
            const p = (lo + hi) / 2, q = value(i, group.Q(p));
            if (q < y || (inclusive && q === y)) lo = p; else hi = p;
          }
          return (lo + hi) / 2;
        };
        return [zeroClip && y === 0 ? 0 : invert(false), invert(true)];
      } };
  }
  /* ---------- solar series: sun elevation and night mask (option cfg.solar) ----------
     Sun position: U.S. Naval Observatory, Astronomical Applications Department, "Approximate Solar Coordinates"
     (about 1 arcminute from 1950 to 2050). D = JD - 2451545.0 (UT); g = 357.529 + 0.98560028 D; q = 280.459 + 0.98564736 D;
     L = q + 1.915 sin g + 0.020 sin 2g; e = 23.439 - 0.00000036 D; RA = atan2(cos e sin L, cos L); dec = asin(sin e sin L);
     GMST = 18.697374558 + 24.06570982441908 D (hours); hour angle = 15 GMST + longitude (east +) - RA;
     elevation = asin(sin lat sin dec + cos lat cos dec cos(hour angle)). Geometric elevation, no refraction. */
  function sunElevation(ms, lat, lon) {
    const rad = Math.PI / 180, D = ms / 86400000 + 2440587.5 - 2451545.0;
    const g = (357.529 + 0.98560028 * D) * rad, q = 280.459 + 0.98564736 * D;
    const L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * rad, e = (23.439 - 0.00000036 * D) * rad;
    const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L));
    const gmst = (18.697374558 + 24.06570982441908 * D) % 24, H = gmst * 15 * rad + lon * rad - ra;
    return Math.asin(Math.sin(lat * rad) * Math.sin(dec) + Math.cos(lat * rad) * Math.cos(dec) * Math.cos(H)) / rad;
  }
  E.sunElevation = sunElevation;
  /* Used when cfg.solar.night = 'sun' (site and local kit). Checked against pvlib SPA (0.006 deg). Causal: known in
     advance, so it also works in prospective use, where the observation is not known.
     For each value j of the series (learning then forecast): its averaging interval [a, b] from the time stamp of the
     first learning value (UTC), the step and the stamp convention ('start', 'centre' or 'end' of the interval).
     night[j] = 1 when the sun is below the horizon at a, at the centre and at b (tool rule): known in advance, from
     astronomy only, so forecasts set to 0 there stay causal and the rule works in prospective use.
     day[j] = 1 when the elevation at the centre exceeds dayMin (degrees, 5 by default): the hours scored with "daytime". */
  // ISO 8601 with an explicit time zone (Z or ±hh:mm) and a real calendar date (no 30 February): the time in ms, or NaN
  function isoTime(text) {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-](\d{2}):(\d{2}))$/.exec(String(text));
    if (!m) return NaN;
    const [y, mo, d, hh, mi, ss] = [1, 2, 3, 4, 5, 6].map(i => +(m[i] || 0)), day = new Date(Date.UTC(y, mo - 1, d));
    if (day.getUTCFullYear() !== y || day.getUTCMonth() !== mo - 1 || day.getUTCDate() !== d || hh > 23 || mi > 59 || ss > 59) return NaN;
    if (m[8] !== undefined && (+m[8] > 14 || +m[9] > 59)) return NaN;
    return Date.parse(text);
  }
  E.isoTime = isoTime;
  const finiteNumber = v => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) && Number.isFinite(+v);
  function solarMask(sol, N) {
    const t0 = isoTime(sol.start);
    if (!Number.isFinite(t0)) throw new Error('Solar series: the start time must be an ISO 8601 date with its time zone, for instance 2023-09-01T00:00Z or 2023-09-01T02:00+02:00');
    if (!finiteNumber(sol.stepMin) || !(+sol.stepMin > 0)) throw new Error('Solar series: the time step must be a positive number of minutes');
    if (!finiteNumber(sol.lat) || !finiteNumber(sol.lon) || Math.abs(sol.lat) > 90 || Math.abs(sol.lon) > 180) throw new Error('Solar series: latitude must be a number within ±90° and longitude a number within ±180°');
    if (!['start', 'centre', 'end'].includes(sol.stamp)) throw new Error('Solar series: the time stamp must mark the start, the centre or the end of the step');
    const dmin = sol.dayMin === undefined || sol.dayMin === null ? 5 : sol.dayMin;
    if (!finiteNumber(dmin) || dmin < 0 || dmin > 90) throw new Error('Solar series: the daytime threshold must be between 0 and 90 degrees');
    const step = +sol.stepMin * 60000, off = sol.stamp === 'end' ? -step : sol.stamp === 'centre' ? -step / 2 : 0;
    // the step in ms must be finite and at least one second (1e308 min overflows, 1e-20 min repeats the same instants),
    // and the last instant must stay a valid date (Codex audit 2026-11-25)
    if (!Number.isFinite(step) || step < 1000) throw new Error('Solar series: the time step must be at least one second and finite');
    if (!(Math.abs(t0 + (N + 1) * step) <= 8.64e15)) throw new Error('Solar series: the series ends beyond the valid range of dates');
    sol = Object.assign({}, sol, { lat: +sol.lat, lon: +sol.lon });
    const night = new Uint8Array(N), day = new Uint8Array(N), elev = new Float64Array(N);
    for (let j = 0; j < N; j++) {
      const a = t0 + j * step + off, ea = sunElevation(a, sol.lat, sol.lon), ec = sunElevation(a + step / 2, sol.lat, sol.lon), eb = sunElevation(a + step, sol.lat, sol.lon);
      elev[j] = ec; night[j] = ea < 0 && ec < 0 && eb < 0 ? 1 : 0; day[j] = ec > +dmin ? 1 : 0;
    }
    return { night, day, elev };
  }
  E.solarMask = solarMask;

  // Normal CDF via inversion of the same Acklam quantile used to construct the bands.
  function normalCdf(z) {
    if (z === 0) return 0.5;
    let lo = 0, hi = 0.5;
    for (let k = 0; k < 52; k++) {
      const p = (lo + hi) / 2;
      if (probit(p) < -Math.abs(z)) lo = p; else hi = p;
    }
    const p = (lo + hi) / 2;
    return z < 0 ? p : 1 - p;
  }

  /* Wilcoxon signed-rank test, paired (Wilcoxon 1945), two-sided, on two lists of errors for the same targets.
     d_i = |a_i| - |b_i|; zero differences dropped; |d_i| ranked, ties get their average rank; W+ = sum of the ranks of
     positive d_i. Normal approximation with tie and continuity corrections (n >= 20 nonzero pairs):
     z = (|W+ - n(n+1)/4| - 0.5) / sqrt(n(n+1)(2n+1)/24 - sum(t^3 - t)/48), p = 2 (1 - Phi(z)).
     Below 20 nonzero pairs: exact p-value from the 2^n equally likely sign patterns of the ranks (2026-11-26).
     better: 'a' when the errors of a are smaller (W+ below its mean), 'b' otherwise. medianDiff: median of d_i (all pairs). */
  /* erfc: power series below 2.5, continued fraction above (relative error under 1e-11 against scipy.special.erfc, z = 0 to 30) */
  function erfc(t) {
    if (t < 0) return 2 - erfc(-t);
    if (t < 2.5) { let s = 0, term = t, n = 0; do { s += term / (2 * n + 1); n++; term *= -t * t / n; } while (Math.abs(term) > 1e-17 * Math.abs(s) && n < 200); return 1 - 2 / Math.sqrt(Math.PI) * s; }
    let f = t; for (let k = 120; k >= 1; k--) f = t + (k / 2) / f;
    return Math.exp(-t * t) / Math.sqrt(Math.PI) / f;
  }
  E.erfc = erfc;
  function wilcoxon(a, b) {
    if (a.length !== b.length) throw new Error('Wilcoxon test: the two lists of errors must have the same length (the same targets).');
    const pairs = a.map((v, i) => Math.abs(v) - Math.abs(b[i])), all = pairs.filter(Number.isFinite), excluded = pairs.length - all.length;
    const d = all.filter(v => v !== 0), n = d.length;
    const sorted = all.slice().sort((x, y) => x - y), medianDiff = sorted.length ? (sorted[(sorted.length - 1) >> 1] + sorted[sorted.length >> 1]) / 2 : NaN;
    const out = { n, zeros: all.length - n, excluded, medianDiff, wPlus: NaN, z: NaN, p: NaN, better: null }; // excluded: pairs with a non-finite error
    if (!n) return out;
    const idx = d.map((v, i) => i).sort((i, j) => Math.abs(d[i]) - Math.abs(d[j])), rank = new Float64Array(n);
    let ties = 0;
    for (let k = 0; k < n;) {
      let e = k; while (e + 1 < n && Math.abs(d[idx[e + 1]]) === Math.abs(d[idx[k]])) e++;
      const r = (k + e + 2) / 2, t = e - k + 1; for (let q = k; q <= e; q++) rank[idx[q]] = r;
      ties += t * t * t - t; k = e + 1;
    }
    let wPlus = 0; for (let i = 0; i < n; i++) if (d[i] > 0) wPlus += rank[i];
    if (n < 20) { // exact null distribution of W+ given the ranks (2^n equally likely signs; ranks doubled to integers for ties)
      const r2 = Array.from(rank, v => Math.round(2 * v)), tot = r2.reduce((x, y) => x + y, 0), f = new Float64Array(tot + 1); f[0] = 1;
      for (const v of r2) for (let s = tot; s >= v; s--) f[s] += f[s - v];
      const w2 = Math.round(2 * wPlus), all2 = Math.pow(2, n); let le = 0, ge = 0;
      for (let s = 0; s <= tot; s++) { if (s <= w2) le += f[s]; if (s >= w2) ge += f[s]; }
      const mu0 = n * (n + 1) / 4;
      return Object.assign(out, { wPlus, z: NaN, exact: true, p: Math.min(1, 2 * Math.min(le, ge) / all2), better: wPlus < mu0 ? 'a' : wPlus > mu0 ? 'b' : null });
    }
    const mu = n * (n + 1) / 4, sd = Math.sqrt(n * (n + 1) * (2 * n + 1) / 24 - ties / 48);
    const z = sd > 0 ? Math.max(0, Math.abs(wPlus - mu) - 0.5) / sd : 0;
    return Object.assign(out, { wPlus, z: wPlus < mu ? -z : z, p: Math.min(1, erfc(z / Math.SQRT2)), better: wPlus < mu ? 'a' : wPlus > mu ? 'b' : null });
  }
  E.wilcoxon = wilcoxon;
  /* targets for the paired test at horizon h (Cyril, 2026-11-26): errors h steps ahead overlap (two neighbouring targets share
     h - 1 steps of the same path), so they are strongly correlated and the test would be far too optimistic. Keep one scored
     target every h steps of time: idx = positions of the scored targets in time order (H.scored or all). h = 1: all of them. */
  function spacedTargets(idx, h) { const out = []; let last = -Infinity; for (const i of idx) if (i - last >= h) { out.push(i); last = i; } return out; }
  E.spacedTargets = spacedTargets;

  // Czado, Gneiting and Held (2009): distribute mass uniformly across [F(y-), F(y)].
  const pitSpan = (y, bd, i) => bd.pitSpan(y, i);
  const Gof = (sp, u) => sp[0] === sp[1] ? +(u >= sp[0]) : Math.min(1, Math.max(0, (u - sp[0]) / (sp[1] - sp[0])));

  /* QQ data: residual quantiles against the normal law; calibration = observed share below each forecast centile
     (non-randomised PIT for ties, see pitSpan) */
  function qq(y, p, bd, resid) {
    const r = Float64Array.from(resid).sort(), m = mean(r), s = sd1(r) || 1, normal = [];
    if (r.length) for (let k = 1; k <= 99; k += 2) normal.push([probit(k / 100), (quantile(r, k / 100) - m) / s]); // FrugalCast-FM: no calibration errors
    const calib = [];
    if (!y.length) return { normal, calib, pit: [] };
    const spans = y.map((v, i) => pitSpan(v, bd, i));
    for (let k = 4; k < 99; k += 5) { let below = 0; for (let i = 0; i < y.length; i++) below += Gof(spans[i], (k + 1) / 100); calib.push([(k + 1) / 100, below / y.length]); }
    // PIT: position of each observation in its forecast distribution (99 centiles), histogram in 10 bins
    const pit = new Array(10).fill(0);
    for (let i = 0; i < y.length; i++) for (let j = 0; j < 10; j++) pit[j] += Gof(spans[i], (j + 1) / 10) - (j ? Gof(spans[i], j / 10) : 0);
    return { normal, calib, pit: pit.map(v => v / y.length), ...(E.keepPit ? { spans } : {}) }; // keepPit: calibration tests only (fmtest), off on the page
  }
  function normalizer(values, norm) {
    if (norm === 'none') return { value: 1, method: 'none' };
    if (!values.length) return { value: NaN, method: norm, note: 'No eligible observations.' };
    if (norm === 'mean') {
      const avg = mean(values);
      let amplitude = 0;
      for (const v of values) amplitude = Math.max(amplitude, Math.abs(v));
      if (avg > 0 && avg >= 1e-9 * amplitude) return { value: avg, method: 'mean' };
    }
    const sd = sd1(values);
    if (!(sd > 0) || !Number.isFinite(sd)) return { value: NaN, method: 'sd', note: 'Normalization unavailable: standard deviation is zero or undefined.' };
    return { value: sd, method: 'sd', note: norm === 'mean' ? 'Normalized by standard deviation because the mean is nonpositive or close to zero.' : undefined };
  }

  /* every metric, deterministic and probabilistic; the page shows those the user ticks */
  function scores(y, p, pers, bd, norm, qlo, qhi) {
    const n = y.length, L = (a, k) => { let s = 0; for (let i = 0; i < n; i++) s += Math.abs(y[i] - a[i]) ** k; return (s / n) ** (1 / k); };
    const rmse = L(p, 2), mae = L(p, 1), my = mean(y);
    const normal = normalizer(y, norm), den = normal.value;
    const ref = L(pers, 2);
    const n1 = ref > 0 ? mae / L(pers, 1) : NaN;
    const n2 = ref > 0 ? rmse / ref : NaN;
    const n3 = ref > 0 ? L(p, 3) / L(pers, 3) : NaN;
    const notes = Object.assign({}, (bd && bd.notes) || {});
    const hasBand = !!(bd && bd.lo && bd.hi), hasCq = hasBand && typeof bd.cq === 'function'; // 2.0: Your forecast may have no bounds and has no centiles
    if (!n) notes.sample = 'No positive observed targets in the aligned test window.';
    else {
      if (normal.note) notes.normalization = normal.note;
      if (ref === 0) notes.nice = 'NICE unavailable: the persistence error is zero.';
    }
    let mbe = 0, sse = 0, sst = 0, maxae = n ? 0 : NaN, spp = 0, syp = 0; const mp = mean(p);
    for (let i = 0; i < n; i++) { const e = p[i] - y[i]; mbe += e; sse += e * e; sst += (y[i] - my) ** 2; maxae = Math.max(maxae, Math.abs(e)); syp += (y[i] - my) * (p[i] - mp); spp += (p[i] - mp) ** 2; }
    mbe /= n;
    const constant = a => a.every(v => v === a[0]); // Pearson r is not defined when the forecasts or the observations are constant (1.6.1)
    let inside = 0, width = 0, crps = 0, wink = 0;
    for (let i = 0; i < n; i++) {
      if (!hasBand) break;
      const lo = bd.lo[i], hi = bd.hi[i];
      if (lo <= y[i] && y[i] <= hi) inside++;
      width += hi - lo;
      // interval score (Winkler; Gneiting & Raftery 2007), with separate lower and upper levels
      wink += (hi - lo) + (y[i] < lo ? (lo - y[i]) / qlo : 0) + (y[i] > hi ? (y[i] - hi) / (1 - qhi) : 0);
      if (!hasCq) continue;
      let s = 0; // CRPS from the 99 centiles: 2 x mean pinball loss
      for (let k = 0; k < 99; k++) { const q = bd.cq(i, k), u = y[i] - q, tau = (k + 1) / 100; s += u * (tau - (u < 0 ? 1 : 0)); }
      crps += 2 * s / 99;
    }
    const mil = hasBand ? width / n : NaN, picp = hasBand ? inside / n : NaN;
    if (!hasBand) wink = NaN; if (!hasCq) crps = NaN;
    return { rmse, nrmse: rmse / den, mae, nmae: mae / den, mbe, nmbe: mbe / den, maxae, r2: sst > 0 ? 1 - sse / sst : NaN, r: n && !constant(y) && !constant(p) ? syp / Math.sqrt(sst * spp) : NaN,
      nice1: n1, nice2: n2, nice3: n3, niceS: (n1 + n2 + n3) / 3,
      picp, ace: picp - (qhi - qlo), mil, nmil: mil / den, wink: wink / n, crps: crps / n, ncrps: crps / n / den,
      target: qhi - qlo, n, normalization: { method: normal.method, denominator: den }, notes };
  }

  /* ---------- public entry: run the chosen models on every horizon ----------
     job: {train, test, cfg, models:[ids]} ; hooks: {progress(frac, text), stop()} */
  // 1.8.0 (Cyril, 2026-12-05): one clip rule for the page, the API and the grid. Off by default, on by default for solar
  // series (cfg.solar), an explicit cfg.clip always wins. For a solar series it also sets negative MEASURED values to 0
  // (night offset of pyranometers) before anything else, and the run reports how many.
  const clipOn = cfg => cfg.clip ?? !!cfg.solar;
  function clipMeasurements(job) {
    if (!(job.cfg.solar && clipOn(job.cfg))) return { job, clipped: null };
    const neg = a => a.reduce((n, v) => n + (v < 0), 0), nl = neg(job.train), nt = neg(job.test);
    if (!(nl + nt)) return { job, clipped: null };
    const z = a => a.map(v => (v < 0 ? 0 : v));
    return { job: Object.assign({}, job, { train: z(job.train), test: z(job.test) }), clipped: { learn: nl, test: nt } };
  }
  E.clipMeasurements = clipMeasurements;
  // The same trimming and preparation as E.run. Optional supplied forecasts use this one learning fit for display.
  E.preparedView = function (train, test, cfg, suppliedTest) {
    ({ train, test } = clipMeasurements({ train, test, cfg }).job);
    const gapTrim = cfg.gap && cfg.T >= 2 ? train.length % cfg.T : 0, tr = gapTrim ? train.slice(0, train.length - gapTrim) : train;
    const c = preparedContext(Float64Array.from(tr.concat(test)), tr.length, cfg);
    const view = { train: Array.from(c.S.subarray(0, tr.length)), test: Array.from(c.S.subarray(tr.length)), rawTrain: tr, rawTest: test, ...(c.boxcox ? { boxcox: c.boxcox } : {}) };
    if (suppliedTest) {
      view.yours = Array.from(suppliedTest, (v, j) => {
        if (!Number.isFinite(v) || (c.boxcox && v <= 0)) return NaN;
        const y = c.boxcox ? BC.forward(v, c.boxcox.boxcoxLambda) : v;
        return c.prof ? y - c.prof[(tr.length + j) % c.prof.length] : (y - c.center) / c.scale;
      });
    }
    return view;
  };
  E.modelWarnings = function(job) {
    const T=Number(job.cfg?.T), cycles=T>=2?Math.floor((job.train?.length||0)/T):0;
    if(!(T>=2)||!job.models?.includes('par')||cycles>=30)return [];
    return [{model:'par',code:'par-short-history',cycles,message:`PAR: the learning period covers only ${cycles} cycles, so each phase is fitted on about ${cycles} values; with so few values the per-phase coefficients can be unstable and forecasts can be far outside the observed range. Check the PAR forecasts before using them.`}];
  };
  /* 2.0 (Cyril 2026-12-20): Your forecast. job.yours = {name, h, learn, test}: the user's forecasts, one per value of the
     learning series (learn) and of the test series (test), null where there is none (never filled). The page reads the dates
     and places each forecast on its value; each forecast was made h steps before that value. The test forecasts are scored;
     the learning forecasts (out of sample) give the calibration errors of FrugalCast's own interval method (no bounds are
     taken from the user). Returns null without job.yours. */
  // Cyril 2026-12-20: at least 20 learning forecasts for the conformal interval (as a phase group of band); with 2 to 19, or when
  // the conformal ranks are not reached, FrugalCast's Gaussian interval (forecast ± z·RMS of the errors) is used, and a note says so
  E.YOURS_MIN_CONFORMAL = 20; E.YOURS_MIN_CALIB = 2;
  E.checkYours = function (job, cfg) {
    const Y = job.yours; if (!Y) return null;
    const h = Number(Y.h), arr = (a, n, what) => {
      if (!Array.isArray(a) && !ArrayBuffer.isView(a)) throw new Error(`Your forecasts: "${what}" must be a list of ${n} numbers (one per ${what === 'test' ? 'test' : 'learning'} value; null where there is none).`);
      if (a.length !== n) throw new Error(`Your forecasts: "${what}" has ${a.length} values for ${n} ${what === 'test' ? 'test' : 'learning'} values.`);
      return Float64Array.from(a, v => (v === null || v === undefined || v === '' ? NaN : Number(v)));
    };
    if (!Number.isInteger(h) || !(cfg.horizons || []).includes(h)) throw new Error(`Your forecasts: their horizon (${Y.h}) must be one of the horizons of the run (${(cfg.horizons || []).join(', ')}).`);
    const test = arr(Y.test, job.test.length, 'test'), learn = arr(Y.learn, job.train.length, 'learn');
    if (!test.some(Number.isFinite)) throw new Error('Your forecasts: no forecast on the test series.');
    const name = String(Y.name || 'Your forecast').replace(/[<>]/g, '').slice(0, 40) || 'Your forecast';
    return { name, h, test, learn };
  };

  E.run = function (job, hooks) {
    hooks = hooks || {};
    const cfg = job.cfg;
    let clippedMeasurements; ({ job, clipped: clippedMeasurements } = clipMeasurements(job));
    if(cfg.boxcox&&!job.train.concat(job.test).every(v=>Number.isFinite(v)&&v>0))throw new Error('Box-Cox needs every learning and test value > 0 and finite. No shift is added.');
    // not right after (cfg.gap): the test series starts at the hour of the first learning value, so the learning series
    // ends on whole periods; its last (length mod T) values are not used (Cyril 2026-11-25: no whole-periods rule for the user)
    const gapTrim = cfg.gap && cfg.T >= 2 ? job.train.length % cfg.T : 0;
    if (gapTrim) job = Object.assign({}, job, { train: job.train.slice(0, job.train.length - gapTrim), ...(job.yours ? { yours: Object.assign({}, job.yours, { learn: Array.from(job.yours.learn || []).slice(0, job.train.length - gapTrim) }) } : {}) });
    const Sorig = Float64Array.from(job.train.concat(job.test));
    const ctx = preparedContext(Sorig, job.train.length, cfg);
    prepareInputSelection(job,ctx);
    const { center: m0, scale: s0, origNonneg, clip: clipO } = ctx;
    cfg.lbOpts = cfg.lbOpts || E.inputOptions(cfg.T);
    const clip = (!cfg.boxcox && clipOn(cfg) && ctx.nonneg) ? (v => (v < 0 ? 0 : v)) : (v => v);
    const out = { horizons: [], skipped: [], nonneg: origNonneg, prep: { mean: m0, sd: s0, profile: ctx.prof ? Array.from(ctx.prof) : undefined, preparedNonneg: ctx.nonneg, learningTrimmed: gapTrim } };
    if(ctx.boxcox){out.boxcoxLambda=ctx.boxcox.boxcoxLambda;out.prep.boxcox={...ctx.boxcox,foldsByHorizon:[],order:['Box-Cox on raw values','preparation','model','undo preparation','inverse Box-Cox','clip in original units']};}
    if(cfg.armaMethod==='moments'&&job.models.includes('arma'))out.migrationNotes=['moments retired in 1.5.1, HR direct used'];
    const warnings=E.modelWarnings(job);if(warnings.length)out.modelWarnings=warnings;
    if (inputSelections.has(cfg)) out.inputSelection = Array.from(inputSelections.get(cfg), ([h, value]) => ({ h, ...value }));
    if (gapTrim) out.gapTrim = gapTrim;
    if (clippedMeasurements) out.clippedMeasurements = clippedMeasurements;
    // 1.8.0 (Cyril, 2026-12-04): values added by the gap-filling rule are not measurements; filled test targets are left
    // out of every score, paired test and diagnostic (common mask). cfg.filledTest = indices in the test series.
    const filledT = new Uint8Array(Sorig.length); let nFilledTest = 0;
    const UF = E.checkYours(job, cfg);
    if (UF) out.yours = { name: UF.name, h: UF.h, onTest: UF.test.filter(Number.isFinite).length, onLearning: UF.learn.filter(Number.isFinite).length, rule: 'Every model uses the same eligible test targets with your forecast and an available interval. Calibration uses eligible learning errors for a fixed interval, or errors available at each issue time for rolling Gaussian limits.' };
    for (const j of (Array.isArray(cfg.filledTest) ? cfg.filledTest : [])) if (Number.isInteger(j) && j >= 0 && j < job.test.length && !filledT[job.train.length + j]) { filledT[job.train.length + j] = 1; nFilledTest++; }
    if (nFilledTest) out.filled = { test: nFilledTest, testShare: nFilledTest / job.test.length, rule: 'filled test targets are left out of every score, paired test and diagnostic', byHorizon: [] };
    if (cfg.gap && cfg.weekly && (cfg.gapSameWeekday !== undefined ? cfg.gapSameWeekday : cfg.gapSameDay) !== true) throw new Error(cfg.gapSameWeekday !== undefined ? 'The test series does not follow the learning series: the day of the week is used only when both series start on the same day of the week and at the same hour (untick “weekly”).' : 'The test series does not follow the learning series: the day of the week is used only when both series start on the same day of the year and at the same hour (untick “weekly”).');
    if (cfg.cycles !== undefined) {
      const extra = cfg.cycles, count = Array.isArray(extra) ? extra.length + !!cfg.weekly + !!cfg.annual : 9;
      if (count > 2 || new Set(extra).size !== extra.length || extra.some(n => !Number.isInteger(n) || n < 2 || n === cfg.T)) throw new Error('Cycles 2 and 3: give at most two different whole numbers of steps, 2 or more, different from cycle 1.');
      if (extra.length && !(cfg.T >= 2)) throw new Error('Cycles 2 and 3 need cycle 1.');
      if (extra.some(n => n > job.train.length)) throw new Error('Cycles 2 and 3: the learning series must hold at least one full cycle.');
      if (extra.length && cfg.gap) throw new Error('The test series was taken later: only a week or a year can be followed across the gap. Empty cycles 2 and 3.');
    }
    if (cfg.gap && cfg.annual && cfg.gapSameDay !== true) throw new Error('The test series was taken later: the day of the year can be used only when both series start on the same day of the year and at the same hour (confirm it, or untick “annual”).');
    let sol = null;
    if (cfg.solar) {
      if (!origNonneg || job.test.some(v => v < 0)) throw new Error('Solar series: learning and test values must be nonnegative before centring or scaling. Tick “Clip measurements and forecasts at 0”, correct the source data, or untick Solar series.');
      sol = { scoreOn: cfg.solar.scoreOn || 'day', cvOn: cfg.solar.cvOn || 'all', night: ['sun', 'none'].includes(cfg.solar.night) ? cfg.solar.night : 'observed' };
      const z = job.train.filter(v => v === 0).length;
      if (sol.night === 'sun') {
        // night from the sun position (latitude, longitude, time of the first learning value, step, stamp convention):
        // causal; night = sun below the horizon over the whole step, daytime = elevation above dayMin at the centre
        const c = cfg.solar, stepMin = c.stepMin === undefined || c.stepMin === null ? (cfg.T >= 2 && 1440 % cfg.T === 0 ? 1440 / cfg.T : NaN) : c.stepMin;
        if (!(stepMin > 0)) throw new Error('Sun position: give the time step (minutes), or a period T that divides one day (24 for hourly, 288 for 5-min steps).');
        const at = (start, n) => solarMask({ start, stepMin, stamp: c.stamp === undefined ? 'start' : c.stamp, lat: c.lat, lon: c.lon, dayMin: c.dayMin }, n);
        if (cfg.gap && !c.startTest) throw new Error('Sun position: the test series does not follow the learning series, so give the time of its first value too.');
        if (cfg.gap) { // two clocks: the learning series from c.start, the test series from c.startTest
          const a = at(c.start, job.train.length), b = at(c.startTest, job.test.length), cat = (x, y) => { const z = new x.constructor(x.length + y.length); z.set(x); z.set(y, x.length); return z; };
          if (cfg.T >= 2) { // same phase: the two starts are a whole number of periods apart
            const P = cfg.T * stepMin * 60000, off = Date.parse(c.startTest) - Date.parse(c.start), rem = ((off % P) + P) % P;
            if (!Number.isFinite(off)) throw new Error('Sun position: the times of the first learning value and of the first test value must be valid ISO 8601 times.');
            if (Math.min(rem, P - rem) > 500) throw new Error(`Same phase: the test series must start at the same phase of the period as the learning series (the same hour for hourly data with a daily cycle). Its first time is ${Math.round(rem / 60000)} min after a whole number of periods from the first learning time.`);
          }
          if (cfg.annual) { const md = t => new Date(Date.parse(t)).toISOString().slice(5, 19).replace('T', ' ');
            if (md(c.start) !== md(c.startTest)) throw new Error(`Same day: with “annual”, a test series taken later must start on the same day of the year and at the same hour (UTC) as the learning series. Learning: ${md(c.start)}, test: ${md(c.startTest)} (month-day hour). Untick “annual”.`); }
          sol.mask = { night: cat(a.night, b.night), day: cat(a.day, b.day), elev: cat(a.elev, b.elev) };
        } else sol.mask = at(c.start, Sorig.length);
        const nightLearn = sol.mask.night.subarray(0, job.train.length), prodNight = job.train.filter((v, j) => nightLearn[j] && v > 0).length;
        out.solar = { rule: 'sun below the horizon over the whole step → forecast 0 (causal, astronomy only: works in prospective use); scored daytime = sun elevation above ' + (c.dayMin ?? 5) + '°',
          night: 'sun', lat: +c.lat, lon: +c.lon, start: c.start, startTest: cfg.gap ? c.startTest : undefined, stepMin, stamp: c.stamp || 'start', dayMin: c.dayMin ?? 5, scoreOn: sol.scoreOn, cvOn: sol.cvOn, zeroShareLearn: z / job.train.length,
          nightShareLearn: nightLearn.reduce((a, b) => a + b, 0) / job.train.length, producingAtNight: prodNight,
          warning: prodNight > 0.01 * job.train.length ? `${prodNight} learning values are above 0 while the sun is below the horizon: check the latitude, the longitude, the time of the first value (UTC) and the stamp convention.` : undefined };
      } else if (sol.night === 'none') {
        // no night rule (Cyril, 2026-11-25): forecasts kept as computed at every step; only the choice of the scored targets (observed > 0) applies
        out.solar = { night: 'none', rule: 'no night rule: forecasts kept as computed at night', scoreOn: sol.scoreOn, cvOn: sol.cvOn, zeroShareLearn: z / job.train.length };
      } else

      // Author's rule (2026-11-13): where the observed target is 0 (night), the forecast, its limits
      // and its centiles are written as 0. NOT causal (uses the observation): a retrospective view. In prospective use the
      // night filtering is the user's job (sun position, outside the tool). Daytime scores (observed > 0) do not depend on it.
      out.solar = { night: 'observed', rule: 'observed zero → forecast 0 (not causal, retrospective; night filtering is the user’s job in prospective use)', scoreOn: sol.scoreOn, cvOn: sol.cvOn, zeroShareLearn: z / job.train.length };
    }
    // which models can run on this series
    const ids = [];
    for (const id of job.models) {
      const m = M[id];
      if (!m) { out.skipped.push({ id, why: 'unknown model' }); continue; }
      if (m.isFM) { const why = fmWhy(cfg, Sorig, ctx.Ntr); if (why) { out.skipped.push({ id, name: m.name, why }); continue; } }
      if (m.needs && cfg.T >= 2) { const why = m.needs(job, cfg); if (why) { out.skipped.push({ id, name: m.name, why }); continue; } }
      if (m.needsCycle && cfg.T < 2) { out.skipped.push({ id, name: m.name, why: 'needs a period, and the series was declared non-periodic (or with fewer than 2 steps per period)' }); continue; }
      if (m.needsPositive && !ctx.S.subarray(0, ctx.Ntr).every(v => v > 0)) { out.skipped.push({ id, name: m.name, why: 'needs strictly positive values' }); continue; }
      if (m.needsNonneg && !ctx.nonneg) { out.skipped.push({ id, name: m.name, why: 'needs values ≥ 0 (its transform takes the logarithm of y + c)' + (m0 !== 0 || ctx.prof ? (ctx.prof ? '; use the series as it is, not centred nor with the mean profile removed' : '; use the series as it is, not centred') : '') }); continue; }
      if (m.needsCycle && job.train.length < 3 * cfg.T) { out.skipped.push({ id, name: m.name, why: 'needs at least three periods in the learning series' }); continue; }
      ids.push(id);
    }
    // values added by the gap-filling rule (test: cfg.filledTest; learning: cfg.filledLearn), for the FrugalCast-FM centile (Codex D7)
    ctx.fmFilled = Uint8Array.from(filledT); for (const j of (Array.isArray(cfg.filledLearn) ? cfg.filledLearn : [])) if (Number.isInteger(j) && j >= 0 && j < job.train.length) ctx.fmFilled[j] = 1;
    ctx.fmOn = ids.includes('fm'); let fmRes = null;
    /* 2.0 (Codex D2, 2026-12-20): FrugalCast-FM takes part horizon by horizon. At a horizon <= 24 where no origin has its
       96-value window, it is set aside with its reason and the other models keep their usual targets; where it takes part,
       every model is scored on the same targets (origins with a full window). */
    ctx.fmH = new Set();
    if (ctx.fmOn) {
      const cand = cfg.horizons.filter(h => h <= FM_HMAX); ctx.fmH = new Set(cand);
      for (const h of cand) if (!E.samples(ctx, h).te.length) ctx.fmH.delete(h);
      if (!ctx.fmH.size) { ids.splice(ids.indexOf('fm'), 1); ctx.fmOn = false; out.skipped.push({ id: 'fm', name: M.fm.name, why: cand.length ? `the test series is too short for its ${FM_PAST}-value input window at every chosen horizon` : `forecasts horizons 1 to ${FM_HMAX} steps only` }); }
    }
    const fmHs = cfg.horizons.filter(h => ctx.fmH.has(h));
    // amount of work, for the progress bar
    const unit = id => { const m = M[id]; if (m.isELMv) { const n = (cfg.opt.inputs ? cfg.lbOpts.length : 1) * ((cfg.opt.inputs || cfg.opt.neurons) ? cfg.ncand : cfg.ncandFixed); return n * m.grid.length * Math.max(...(cfg.opt.neurons ? cfg.nhOpts : [cfg.nhFixed])) / 50; } if (m.isELM) { const n = (cfg.opt.inputs ? cfg.lbOpts.length : 1) * ((cfg.opt.inputs || cfg.opt.neurons) ? cfg.ncand : cfg.ncandFixed); return n * Math.max(...(cfg.opt.neurons ? cfg.nhOpts : [cfg.nhFixed])) / 50; } if (m.usesInputs) return cfg.opt.inputs ? cfg.lbOpts.length : 1; return 0.2; };
    const total = cfg.horizons.length * ids.reduce((s, id) => s + (M[id].isFM ? 0 : unit(id)), 0) + 2 * fmHs.length || 1; let done = 0;
    if (ctx.fmOn) { // one pass for every horizon where it takes part, before the horizon loop
      const share = 2 * fmHs.length / total;
      fmRes = runFM(Sorig, ctx, cfg, hooks, f => f * share, job.fmCache || null); out.fmCache = fmRes.cache;
      done += 2 * fmHs.length;
      out.fm = { s1Rule: cfg.solar ? '99.9th centile (Hazen) of the values already measured at the origin: the 96-value window and the test values up to it' : 'none (window maximum only)',
        s1First: fmRes.s1First, s1Last: fmRes.s1Last, origins: fmRes.origins, window: FM_PAST, horizons: '1 to ' + FM_HMAX, pretrained: true, reusedHorizons: fmRes.reused };
      // 2.0 (Cyril 2026-12-18): coarse case. The 101 classes are 0.06 s wide (s ~ window maximum): a window that varies by
      // less than 30 % of its maximum (high level, small changes: temperature in kelvin, exchange rates) is resolved coarsely.
      { const all = E.samples(ctx, Math.min(...fmHs)).te; let nc = 0;
        for (const t of all) { let lo = Infinity, hi = -Infinity; for (let j = t - FM_PAST + 1; j <= t; j++) { const v = Sorig[j]; if (v < lo) lo = v; if (v > hi) hi = v; } if (hi > 0 && hi - lo < 0.3 * hi) nc++; }
        if (all.length && nc >= 0.5 * all.length) (out.modelWarnings = out.modelWarnings || []).push({ model: 'fm', code: 'fm-coarse', share: nc / all.length,
          message: `FrugalCast-FM is coarse here: in ${Math.round(100 * nc / all.length)} % of the test windows the 96 values vary by less than 30 % of their maximum, while its forecast classes are at least 6 % of that maximum wide. It cannot follow small changes around a high level.` }); }
    }
    for (const h of cfg.horizons) {
      const smp = E.samples(ctx, h);
      if (smp.tr.length < 50) throw new Error(`Horizon ${h}: only ${smp.tr.length} learning samples once the input windows are set aside; paste a longer learning series (at least ${3 * Math.max(...cfg.lbOpts) + h + 50} values).`);
      if (!smp.te.length && !hooks.capture) throw new Error(`Horizon ${h}: the test series is too short to score anything at this horizon.`);
      smp.folds = E.purgedFolds(smp.tr, h, cfg.folds).map(({ a, b, fitEnd }) => {
        const fitTs = smp.tr.slice(0, fitEnd);
        const context = preparedContext(Sorig, fitTs[fitEnd - 1] + h + 1, cfg, ctx.Ntr);
        // One common unit for CV comparison and interval calibration, even with per-fold preparation.
        const errorAt=(t,prediction)=>(Sorig[t+h]-context.toOriginal(prediction,t+h))/(cfg.boxcox?1:s0);
        return attachCalibration({a,b,fitEnd,fitTs,context,errorAt},ctx,Sorig,h);
      });
      if(ctx.boxcox)out.prep.boxcox.foldsByHorizon.push({h,folds:smp.folds.map(f=>({learningValues:f.context.Ntr,boxcoxLambda:f.context.boxcox.boxcoxLambda}))});
      if (!smp.folds.length) throw new Error(`Horizon ${h}: not enough learning samples for purged cross-validation; paste a longer learning series.`);
      if (attentionOn(ctx)) { // fixed b=1; common context supplies descriptive mean weights
        const shared = { ctx, tr: smp.tr, cache: new Map() }; ctx.attentionMain = shared; for (const fold of smp.folds) fold.context.attentionMain = shared;
      }
      // solar series, cvOn 'day': validation RMSE (choice of the settings) on observed learning targets > 0 only;
      // causal, the learning targets are known when the settings are chosen; residuals for the intervals keep every target
      const isDay = sol && sol.mask ? (t => sol.mask.day[t]) : (t => Sorig[t] > 0); // t = index of the target in the series
      smp.cvKeep = sol && sol.cvOn === 'day' ? Uint8Array.from(smp.tr, t => (isDay(t + h) ? 1 : 0)) : null;
      const y = smp.te.map(t => Sorig[t + h]), pers = smp.te.map(t => Sorig[t]);
      const requested = sol ? sol.cvOn : 'all';
      const eligible = smp.folds.map(({ a, b }) => {
        if (!smp.cvKeep) return b - a;
        let count = 0;
        for (let i = a; i < b; i++) count += smp.cvKeep[i];
        return count;
      });
      const fallback = requested === 'day' && !eligible.some(Boolean);
      if (fallback) smp.cvKeep = null;
      const folds = smp.folds.map(({ a, b }, i) => ({ total: b - a, eligible: eligible[i], n: fallback ? b - a : eligible[i] }));
      const cvNormal = normalizer(smp.cvKeep ? job.train.filter((v, j) => (sol.mask ? sol.mask.day[j] : v > 0)) : job.train, cfg.norm);
      const cvValidation = { requested, effective: fallback ? 'all' : requested, folds, used: folds.filter(f => f.n).length,
        warning: fallback ? 'No validation targets above zero. Settings were chosen using all validation targets.' : undefined,
        normalization: { method: cvNormal.method, denominator: cvNormal.value }, normalizationNote: cvNormal.note };
      const H = { h, t: smp.te.map(t => t + h - ctx.Ntr), y, models: {}, cvValidation };
      const solPick = sol && sol.scoreOn === 'day' ? smp.te.map((t, i) => (isDay(t + h) ? i : -1)).filter(i => i >= 0) : null;
      const measured0 = nFilledTest ? smp.te.map((t, i) => (filledT[t + h] ? -1 : i)).filter(i => i >= 0) : null; // targets that are measurements
      const pick0 = nFilledTest ? (solPick ? solPick.filter(i => !filledT[smp.te[i] + h]) : measured0) : solPick;
      /* 2.0 (Cyril 2026-12-20): Your forecast. Its values are given by test index (the page matched them by date). A target
         without the user's forecast is left out of every score, for every model (common mask, as for filled values). */
      const uf = UF && UF.h === h ? UF : null, uIdx = uf ? smp.te.map(t => t + h - ctx.Ntr) : null;
      const uHas = uf ? uIdx.map(k => Number.isFinite(uf.test[k])) : null, all = () => smp.te.map((t, i) => i);
      // the user's learning errors (observed − forecast), measured values only, daytime only for a solar series
      const uCal = []; if (uf) for (let j = 0; j < ctx.Ntr; j++) if (Number.isFinite(uf.learn[j]) && !ctx.fmFilled[j] && Number.isFinite(Sorig[j]) && (!sol || isDay(j))) uCal.push(j);
      const uRes = uCal.map(j => Sorig[j] - clipO(uf.learn[j]));
      /* Rolling Gaussian (Cyril 2026-12-20): with fewer than 2 learning forecasts, the interval at each test target is
         forecast ± z·s, s = RMS of the user's errors already known at its issue time (learning errors and test errors at
         test steps ≤ issue time). Causal: no error of a later target is used. A target with fewer than 2 known errors has
         no interval; it is left out of the scores of every model (common mask). */
      let uScale = null;
      if (uf && uRes.length < E.YOURS_MIN_CALIB) {
        const ok = k => Number.isFinite(uf.test[k]) && !filledT[ctx.Ntr + k] && Number.isFinite(Sorig[ctx.Ntr + k]) && (!sol || isDay(ctx.Ntr + k));
        const nT = uf.test.length, cnt = new Float64Array(nT + 1), ss = new Float64Array(nT + 1); // prefix counts and sums of squares over the test steps
        for (let k = 0; k < nT; k++) { const e = ok(k) ? Sorig[ctx.Ntr + k] - clipO(uf.test[k]) : 0; cnt[k + 1] = cnt[k] + (ok(k) ? 1 : 0); ss[k + 1] = ss[k] + e * e; }
        const nL = uRes.length, sL = uRes.reduce((a, e) => a + e * e, 0);
        uScale = uIdx.map(k => { const known = Math.max(0, Math.min(nT, k - h + 1)), n = nL + cnt[known]; return n >= 2 ? Math.sqrt((sL + ss[known]) / n) : NaN; });
      }
      const uOk = uf ? uHas.map((u, i) => u && (!uScale || Number.isFinite(uScale[i]))) : null; // a forecast, and an interval for it
      const measured = uf ? (measured0 || all()).filter(i => uOk[i]) : measured0;
      const pick = uf ? (pick0 || all()).filter(i => uOk[i]) : pick0;
      if (uf) { (out.yours.byHorizon = out.yours.byHorizon || []).push({ h, targets: smp.te.length, withForecast: uHas.filter(Boolean).length, withInterval: uOk.filter(Boolean).length, scored: pick.length });
        if (!pick.length) throw new Error(`Your forecasts: none of the scored test targets at horizon ${h} has your forecast. Check that your dates are those of the forecast values, on the test series.`); }
      if (nFilledTest) { out.filled.byHorizon.push({ h, excluded: smp.te.length - measured0.length, scored: pick0 ? pick0.length : smp.te.length }); if (!pick.length && (solPick ? solPick.length : smp.te.length)) throw new Error(`Horizon ${h}: every scored test target is a filled value, so nothing can be scored.`); } // only when the mask itself empties the scored set (review Antigravity 2026-12-04)
      const subM = a => measured ? measured.map(i => a[i]) : a; // all hours (night included), filled targets left out
      const bandM = bd => measured ? { lo: subM(bd.lo), hi: subM(bd.hi), cq: (j, k) => bd.cq(measured[j], k), pitSpan: (v, j) => bd.pitSpan(v, measured[j]), notes: bd.notes } : bd;
      const sub = a => pick ? pick.map(i => a[i]) : a;
      H.scored = pick; // indices of the scored targets (null = all): the same targets for the paired tests (E.wilcoxon)
      const selectBand = bd => pick ? {
        lo: sub(bd.lo), hi: sub(bd.hi), cq: (j, k) => bd.cq(pick[j], k),
        pitSpan: (v, j) => bd.pitSpan(v, pick[j]), notes: bd.notes,
      } : bd;
      const night = !sol || sol.night === 'none' ? null : sol.mask ? Uint8Array.from(smp.te, t => sol.mask.night[t + h]) : Uint8Array.from(y, v => (v === 0 ? 1 : 0));
      if (night) H.night = Array.from(night); // 1 = night target (forecast and limits 0), exported for reuse outside FrugalCast
      // the persistence reference follows the same rule, so that NICE compares like with like on every hour
      const persAll = night ? pers.map((v, i) => (night[i] ? 0 : v)) : pers;
      const sy = sub(y), sp = sub(persAll);
      // 'profile' preparation: the references (rawOnly: persistence, climatology) stay on the plain series
      let raw = null;
      if (ctx.prof) {
        const cfgN = Object.assign({}, cfg, { prep: 'none' }), ctxN = preparedContext(Sorig, ctx.Ntr, cfgN);
        raw = { ctx: ctxN, clip: (!cfg.boxcox && clipOn(cfg) && ctxN.nonneg) ? (v => (v < 0 ? 0 : v)) : (v => v),
          smp: Object.assign({}, smp, { folds: smp.folds.map(f => {
            const context = preparedContext(Sorig, f.fitTs[f.fitEnd - 1] + h + 1, cfgN, ctx.Ntr);
            return attachCalibration({...f,context,errorAt:(t,prediction)=>(Sorig[t+h]-context.toOriginal(prediction,t+h))/(cfg.boxcox?1:s0)},ctx,Sorig,h);
          }) }) };
      }
      for (const id of ids) {
        const m = M[id], u = unit(id), nIt = (cfg.opt.inputs ? cfg.lbOpts.length : 1) * ((cfg.opt.inputs || cfg.opt.neurons) ? cfg.ncand : cfg.ncandFixed);
        const step = (m.isELM || m.isELMv) ? u / nIt : m.usesInputs ? 1 : u;
        const tick = () => { done += step; hooks.progress && hooks.progress(Math.min(1, done / total), `${m.name}, horizon ${h}`); };
        let r, bd0, cres = [], fmR = null; const useRaw = raw && m.rawOnly, mctx = useRaw ? raw.ctx : ctx;
        if (m.isFM) { // 2.0: pretrained, no fit, no CV, no conformal: forecast and distribution straight from the model's CDF
          if (!ctx.fmH.has(h)) { out.skipped.push({ id, name: m.name, h, why: h > FM_HMAX ? `FrugalCast-FM forecasts horizons 1 to ${FM_HMAX} steps only` : `the test series is too short for its ${FM_PAST}-value input window at horizon ${h}` }); continue; }
          const R = fmRes.byH.get(h);
          if (R.n !== smp.te.length) throw new Error(`FrugalCast-FM: ${R.n} origins for ${smp.te.length} test issue times at horizon ${h}.`);
          const fb = fmBand(R); bd0 = fb.bd; fmR = R;
          r = { pred: fb.pred, nparams: FMW.W.length + FMW.b.length + FMW.B.length, chosen: { model: 'fixed weights (pretrained)', window: FM_PAST },
            fittedState: { model: 'FrugalCast-FM', pretrained: true, window: FM_PAST, s1Rule: out.fm.s1Rule, s1First: out.fm.s1First, s1Last: out.fm.s1Last } };
          tick();
        } else {
        // 1.8.0 (2026-12-05): a model with no finite candidate on this series is set aside with its reason; the other models still run
        try {
          if (m.isELMv || m.isELM) r = runELM(ctx, m, h, smp, clip, tick, hooks.stop);
          else if (m.isKNN) r = M.knn.run(ctx, h, smp, clip, tick, hooks.stop);
          else if (m.usesInputs) r = runAR(ctx, m, h, smp, clip, tick);
          else { r = useRaw ? runSimple(raw.ctx, m, h, raw.smp, raw.clip) : runSimple(ctx, m, h, smp, clip); tick(); }
        } catch (e) {
          if (!/^No finite candidate for /.test(e && e.message)) throw e;
          out.skipped.push({ id, name: m.name, h, why: `no finite fit at horizon ${h} on this series (every candidate setting gave non-finite values${cfg.boxcox ? ', for instance after the Box-Cox power' : ''})` });
          continue;
        }
        // back to the units of the series (residuals scaled by s0; scaled residuals of complex AR stay unitless, their scale is mapped)
        r.pred = r.pred.map((v,i)=>cfg.boxcox?mctx.toTransformed(v,smp.te[i]+h):mctx.toOriginal(v,smp.te[i]+h));
        if (r.scale) r.scale = r.scale.map(v => v * s0); else r.resid = r.resid.map(v => v * s0);
        // calibration errors: out-of-fold errors of folds 2 to 4 (same folds and order in every run* routine);
        // the first fold, fitted on the first block only (one fifth of the learning series), is left out
        const nOOF = smp.folds.reduce((s, { a, b }) => s + b - a, 0);
        if (r.resid.length !== nOOF) throw new Error(`${m.name}: ${r.resid.length} out-of-fold errors for ${nOOF} validation targets.`);
        const calFolds = smp.folds.length > 1 ? smp.folds.slice(1) : smp.folds, skip0 = smp.folds.length > 1 ? smp.folds[0].b - smp.folds[0].a : 0;
        cres = Array.prototype.slice.call(r.resid, skip0);
        let ph = null;
        const perPhase = cfg.bandPhase && cfg.T >= 2 && !m.globalBand;
        if (perPhase) { // phase of the target of each calibration error
          const rph = []; for (const { a, b } of calFolds) for (let i = a; i < b; i++) rph.push((smp.tr[i] + h) % cfg.T);
          ph = { T: cfg.T, rph, tph: smp.te.map(t => (t + h) % cfg.T) };
        }
        const asymmetric = cfg.bandAsym !== undefined ? cfg.bandAsym : true;
        // solar series: the global calibration group keeps daytime targets only (isDay, same rule as the scores)
        let gkeep = null;
        if (sol) { gkeep = []; for (const { a, b } of calFolds) for (let i = a; i < b; i++) gkeep.push(isDay(smp.tr[i] + h)); }
        bd0=band(r.pred,cres,cfg.qlo,cfg.qhi,cfg.boxcox?(v=>v):clipO,cfg.bandKind,r.scale,ph,asymmetric,gkeep);
        if(ctx.boxcox){const lambda=ctx.boxcox.boxcoxLambda,back=inverseBoxcoxDistribution(r.pred,bd0,lambda,clipO);r.boxcox={boxcoxLambda:lambda,forecast:r.pred,counts:back.counts};r.pred=back.pred;bd0=back.band;bd0.calibration={...bd0.calibration,boxcoxLambda:lambda,space:r.scale?'fold Box-Cox errors divided by fold volatility':'OOF predictions and observations remapped using the final Box-Cox lambda',selectionUnits:'original'};}
        bd0.calibration = Object.assign({}, bd0.calibration, { folds: `${smp.folds.length - calFolds.length + 1} to ${smp.folds.length} of ${smp.folds.length}`, perPhase: !!ph });
        } // end of the fitted models (not FrugalCast-FM)
        if (bd0.notes && bd0.notes.interval) { // the note is about the calibration errors; the clip and the Box-Cox back-transform can make the exported side finite
          const zero = i => !!(night && night[i]), fin = (a, k) => a.every((v, i) => zero(i) || Number.isFinite(v)) && (typeof bd0.cq !== 'function' || r.pred.every((_, i) => zero(i) || Number.isFinite(bd0.cq(i, k)))) /* S1 below sets night values to 0 */, loF = fin(bd0.lo, 0), hiF = fin(bd0.hi, 98);
          const how = ctx.boxcox ? 'before the Box-Cox back-transform' : 'before clipping'; let t = bd0.notes.interval; if (loF) t = t.replace(' = −∞:', ` = −∞ ${how} (exported finite, at the bound):`); if (hiF) t = t.replace(' = +∞:', ` = +∞ ${how} (exported finite, at the bound):`);
          if (loF || hiF) t = t.replace(' infinite: ', ` infinite ${how} (exported finite on ${loF && hiF ? 'both sides' : loF ? 'the lower side' : 'the upper side'}): `);
          if (loF && hiF) t = t.replace(' Infinite values are exported explicitly; some probabilistic scores can be infinite.', '');
          bd0.notes = Object.assign({}, bd0.notes, { interval: `${m.name}: ${t}` });
        }
        if (m.globalBand && cfg.bandPhase && !m.isFM) bd0.notes = Object.assign({}, bd0.notes, { globalBand: `${m.name}: a constant forecast, so one global interval (not per phase).` });
        if (hooks.capture) hooks.capture({ id, h, ctx, smp, r, bd: bd0 });
        // solar rule (S1): observed 0 → forecast, limits and centiles 0; the forecast distribution there is a point mass at 0
        const bd = night ? Object.assign({}, bd0, { lo: bd0.lo.map((v, i) => (night[i] ? 0 : v)), hi: bd0.hi.map((v, i) => (night[i] ? 0 : v)),
          cq: (i, k) => (night[i] ? 0 : bd0.cq(i, k)), pitSpan: (v, i) => (night[i] ? (v === 0 ? [0, 1] : v < 0 ? [0, 0] : [1, 1]) : bd0.pitSpan(v, i)) }) : bd0;
        if (night) r.pred = r.pred.map((v, i) => (night[i] ? 0 : v));
        const sbd = selectBand(bd);
        H.models[id] = { pred: r.pred, lo: bd.lo, hi: bd.hi, chosen: r.chosen || {}, nparams: r.nparams || 0, cv: r.cv,
          tried: (r.tried || []).map(o => Object.assign({}, o, { cvRmse: o.cv * (cfg.boxcox?1:s0) })), cvDen: cvNormal.value, cvFolds: r.cvFolds,
          cvRmse: r.cv * (cfg.boxcox?1:s0), score: scores(sy, sub(r.pred), sp, sbd, cfg.norm, cfg.qlo, cfg.qhi), resid: { lo: bd.rlo, hi: bd.rhi, n: cres.length },
          scoreAll: solPick ? scores(subM(y), subM(r.pred), subM(persAll), bandM(bd), cfg.norm, cfg.qlo, cfg.qhi) : undefined, night: night ? night.reduce((a, b) => a + b, 0) : 0,
          interval: bd0.calibration, qq: qq(sy, sub(r.pred), sbd, cres), cent: bd.cent, cph: bd.cph, low0: clipO(-1) === 0, sc: r.scale ? bd.sc : null, fitted: exportState(id, r.fittedState), bandOffsets: bd0.offsets, ...(r.boxcox?{boxcox:r.boxcox}:{}),
          ...(fmR ? { fmq: { idx: fmR.cIdx, s: Float64Array.from(fmR.s), sup: Array.from(FMW.support), night: night ? Uint8Array.from(night) : null } } : {}) }; // fmq: the 99 centiles of FrugalCast-FM (support class per origin), for the plots; fitted parameters (2026-12-02, Cyril: rerun outside FrugalCast); forecasts unchanged
      }
      if (uf) { // the same interval method as the models, calibrated on the errors of the user's learning-period forecasts
        let pred = uIdx.map(k => clipO(uf.test[k]));
        const cal = uCal, ures = uRes;
        const perPhase = cfg.bandPhase && cfg.T >= 2, uph = perPhase ? { T: cfg.T, rph: cal.map(j => j % cfg.T), tph: smp.te.map(t => (t + h) % cfg.T) } : null;
        const p0 = pred.map(v => (Number.isFinite(v) ? v : 0)), asy = cfg.bandAsym !== undefined ? cfg.bandAsym : true, gk = sol ? cal.map(j => isDay(j)) : null;
        let ukind = cfg.bandKind, why = '';
        if (uScale) { ukind = 'rolling-gaussian'; why = `${ures.length} forecast${ures.length === 1 ? '' : 's'} on the learning series (2 are needed for a fixed interval)`; }
        if (!uScale && ukind !== 'gaussian' && ures.length < E.YOURS_MIN_CONFORMAL) { ukind = 'gaussian'; why = `only ${ures.length} forecasts on the learning series (${E.YOURS_MIN_CONFORMAL} are needed for the conformal interval)`; }
        let ubd0 = uScale ? band(p0, [-1, 1], cfg.qlo, cfg.qhi, clipO, 'gaussian', uScale.map(v => (Number.isFinite(v) ? v : NaN)), null, asy, null) // grms of [−1, 1] = 1: offsets in units of s
          : band(p0, ures, cfg.qlo, cfg.qhi, clipO, ukind, null, uph, asy, gk);
        if (uScale) ubd0.calibration = { source: 'your errors known at each issue time (learning and earlier test steps)', mode: 'rolling-gaussian', n: ures.length, scale: uScale.map(v => (Number.isFinite(v) ? v : null)) };
        const reached = b => uHas.every((u, i) => !u || (Number.isFinite(b.lo[i]) && Number.isFinite(b.hi[i]) && Number.isFinite(b.cq(i, 0)) && Number.isFinite(b.cq(i, 98))));
        if (ukind === cfg.bandKind && ukind !== 'gaussian' && !reached(ubd0)) { ukind = 'gaussian'; why = `the conformal ranks of the ${Math.round(100 * cfg.qlo)} % and ${Math.round(100 * cfg.qhi)} % levels or of the 99 centiles need more than your ${ures.length} learning forecasts`; ubd0 = band(p0, ures, cfg.qlo, cfg.qhi, clipO, ukind, null, uph, asy, gk); }
        ubd0.calibration = Object.assign({}, ubd0.calibration, { source: uScale ? ubd0.calibration.source : 'your forecasts on the learning series', errors: uScale ? 'your errors known at each issue time (observed minus forecast)' : `your ${ures.length} forecasts on the learning series (observed minus forecast)`, perPhase: !uScale && !!uph, kind: ukind, ...(why ? { gaussianBecause: why } : {}) });
        const bound = (v, i) => !uOk[i] ? NaN : (night && night[i] ? 0 : v); // absence takes precedence over the night rule
        const ubd = Object.assign({}, ubd0, { lo: ubd0.lo.map(bound), hi: ubd0.hi.map(bound),
          cq: (i, k) => bound(ubd0.cq(i, k), i), pitSpan: (v, i) => (night && night[i] ? (v === 0 ? [0, 1] : v < 0 ? [0, 0] : [1, 1]) : ubd0.pitSpan(v, i)) });
        if (night) pred = pred.map((v, i) => (uHas[i] && night[i] ? 0 : v));
        const sbd = selectBand(ubd);
        H.models.yours = { pred, lo: ubd.lo, hi: ubd.hi, has: uHas, chosen: {}, nparams: 0, isUser: true,
          score: scores(sy, sub(pred), sp, sbd, cfg.norm, cfg.qlo, cfg.qhi), resid: { lo: ubd.rlo, hi: ubd.rhi, n: ures.length },
          scoreAll: solPick ? scores(subM(y), subM(pred), subM(persAll), bandM(ubd), cfg.norm, cfg.qlo, cfg.qhi) : undefined,
          night: night ? night.reduce((a, b) => a + b, 0) : 0, interval: ubd0.calibration, qq: qq(sy, sub(pred), sbd, ures), cent: ubd.cent, cph: ubd.cph, low0: clipO(-1) === 0, sc: uScale ? ubd.sc : null, bandOffsets: ubd0.offsets, calibrationIndex: cal };
        if (ubd0.notes && ubd0.notes.phaseFallback) H.models.yours.score.notes.phaseFallback = `${uf.name}: ${ubd0.notes.phaseFallback}`;
        if (why) H.models.yours.score.notes.gaussian = uScale
          ? `${uf.name}: rolling Gaussian interval (forecast ± z·RMS of your errors known at each issue time), because ${why}. ${uOk.filter(Boolean).length < uHas.filter(Boolean).length ? `${(uHas.filter(Boolean).length - uOk.filter(Boolean).length).toLocaleString('en')} first target(s) without 2 known errors are left out of every model's scores.` : ''}`.trim()
          : `${uf.name}: Gaussian interval (forecast ± z·RMS of your learning errors), because ${why}.`;
      }
      H.persistence = scores(sy, sp, sp, band(sp, [0], cfg.qlo, cfg.qhi, v => v, 'gaussian'), cfg.norm, cfg.qlo, cfg.qhi);
      out.horizons.push(H);
    }
    return out;
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = E; else root.PredEngine = E;
})(typeof self !== 'undefined' ? self : this);
