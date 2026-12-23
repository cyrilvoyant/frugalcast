/* FrugalCast fitted-model export (version 1.6.0, Cyril 2026-12-02: "rerun every model outside FrugalCast").
   describe(id, model, cfg, prep, h) turns the fitted state kept by engine.js into the symbols of the protocol
   (protocol.html#model-<id>), with the meaning and unit of every value. The forecast can then be recomputed
   from the exported numbers and the two series alone; test/refit_outside.py in the GitHub repository does it for every model.
   Index convention: j = 0, 1, 2 ... runs over the learning values followed by the test values;
   t is the issue index, the target is t + h. */
(function (root) {
  'use strict';
  const PROTOCOL = 'https://frugalcast.cyrilvoyant.com/protocol';
  const arr = v => (v == null ? null : Array.from(v));
  const UNIT_PREP = 'units of the prepared series y';

  // inputs x(t, h) of the common row builder (AR, kNN, ELM): order, standardisation, reduction, attention, clocks
  function inputs(row, cfg) {
    if (!row) return null;
    const L = row.mu.length, lags = row.lags ? arr(row.lags) : Array.from({ length: L }, (_, k) => L - k);
    const pca = row.P ? row.P.map(arr) : null;
    const att = row.attention && Number.isFinite(row.attention.b) ? row.attention : null;
    const vector = (pca ? pca.map((_, i) => `PCA component ${i + 1}`) : lags.map(l => `lag ${l}`))
      .concat(clockLabels(cfg));
    return {
      vector,
      lags: { lag: lags, meaning: 'lag l is the value y(t + 1 - l); lag 1 is the latest value known at issue time t', order: 'oldest first, as in the vector' },
      standardisation: { mu: arr(row.mu), s: arr(row.sd), formula: 'x_k = (y(t + 1 - lag_k) - mu_k) / s_k', meaning: 'mean and sample SD (n - 1) of each lag over the fit rows', unit: UNIT_PREP },
      pca: pca ? { P: pca, K: row.k, explainedVariance: row.explainedVariance ?? null, formula: 'component i = sum_k P[i][k] x_k, on the standardised lags in the order above',
        padding: 'for the ELM the K components are followed by L - K zeros, so the hidden layer keeps L lag columns' } : null,
      attention: att ? { b: att.b, transform: 'weighted-lags', extraInputs: 0,
        formula: 'u_j = sqrt(L alpha_j) x_j; alpha_j = exp(-(x_1 - x_j)^2 / b^2) / sum_l exp(-(x_1 - x_l)^2 / b^2), b = 1; x_1 is the latest standardized lag; L is the lag count',
        postStandardisation: row.attentionMu ? {mu: arr(row.attentionMu), s: arr(row.attentionSd), formula: 'z_j = (u_j - mu_j) / s_j', meaning: 'mean and sample SD of each weighted lag on fit rows only, in inputs.lags order'} : null,
        place: 'replaces existing lag values in the same order, no new input; clocks unchanged', protocol: PROTOCOL + '#attention-formula' } : null,
      clocks: clocks(cfg),
    };
  }
  function clockLabels(cfg) {
    const out = [];
    if (cfg.T >= 2 && cfg.hourly !== false) out.push('sin phase', 'cos phase');
    if (cfg.T >= 2 && cfg.weekly) out.push('sin day of week', 'cos day of week');
    if (cfg.T >= 2 && cfg.annual) out.push('sin day of year', 'cos day of year');
    if (cfg.T >= 2) for (const n of cfg.cycles || []) out.push(`sin cycle of ${n} steps`, `cos cycle of ${n} steps`);
    return out;
  }
  function clocks(cfg) {
    const c = [];
    const sh = Number.isInteger(cfg.dayShift) && cfg.dayShift > 0 && cfg.dayShift < cfg.T ? cfg.dayShift : 0;
    const day = `floor(${sh ? `(q + ${sh})` : 'q'} / ${cfg.T})`;
    if (cfg.T >= 2 && cfg.hourly !== false) c.push({ input: 'sin phase, cos phase', kind: 'phase', T: cfg.T, formula: `a = 2 pi (q mod ${cfg.T}) / ${cfg.T}; sin a, cos a` });
    if (cfg.T >= 2 && cfg.weekly) c.push({ input: 'sin day of week, cos day of week', kind: 'week', T: cfg.T, formula: `a = 2 pi (${day} mod 7) / 7` });
    if (cfg.T >= 2 && cfg.annual) c.push({ input: 'sin day of year, cos day of year', kind: 'year', T: cfg.T, formula: `d = ${day} mod 365; a = 2 pi d / 365` });
    if (cfg.T >= 2) for (const n of cfg.cycles || []) c.push({ input: `sin cycle of ${n} steps, cos cycle of ${n} steps`, kind: 'cycle', T: n, formula: `a = 2 pi (q mod ${n}) / ${n}` });
    return c.length ? { at: 'the target index q = t + h' + (cfg.gap ? ', counted from the first test value when that series was taken later' : ''), resetAtForecastSeries: !!cfg.gap, ...(sh ? {dayShift:sh, dayShiftMeaning:'whole sampling steps before the first learning value in its written calendar day; the day changes at the first sample after midnight'} : {}), values: c, unit: 'none, between -1 and 1, used as they are' } : null;
  }
  const head = (id, name, h, data) => ({ model: id, name, protocol: `${PROTOCOL}#model-${id}`, horizon: h, data });
  const P = (value, meaning, unit) => ({ value, meaning, unit });

  function describe(id, m, cfg, models) {
    const s = m.fitted, h = cfg.horizon, name = models?.[id]?.name || id;
    if (!s) return null;
    const prepared = 'y = prepared series (see preparation)', raw = cfg.prep === 'profile' ? 'y = series as it is (with the mean profile removed, the references use the plain series)' : prepared;
    const refUnit = cfg.prep === 'profile' ? 'units of the series' : UNIT_PREP;
    const T = cfg.T;
    switch (id) {
      case 'persistence': return { ...head(id, name, h, raw), forecast: 'y_hat(t + h) = y(t)', parameters: {} };
      case 'cyclic': return { ...head(id, name, h, prepared), forecast: `y_hat(t + h) = y(c), c = t + h - ${T} ceil(h / ${T})`, parameters: {} };
      case 'climatology': return { ...head(id, name, h, raw), forecast: 'y_hat(t + h) = m', parameters: { m: P(s.m, 'mean of the fit targets y(t\' + h)', refUnit) } };
      case 'cycleclim': return { ...head(id, name, h, prepared), forecast: `y_hat(t + h) = c[(t + h) mod ${T}]`, parameters: { c: P(arr(s.c), 'mean of the fit-prefix values of each phase k = 0 ... T - 1', UNIT_PREP) } };
      case 'cliper': return { ...head(id, name, h, prepared), forecast: 'y_hat(t + h) = rho_h y(t) + (1 - rho_h) mu', parameters: { rho_h: P(s.rho, 'Pearson correlation of y(t\'), y(t\' + h) over the fit issue times', 'none'), mu: P(s.m, 'mean of the fit targets', UNIT_PREP) } };
      case 'blendcorr': return { ...head(id, name, h, prepared), forecast: `y_hat(t + h) = lambda[p] y(c) + (1 - lambda[p]) y(t), p = t mod ${T}, c = t + h - ${T} ceil(h / ${T})`, parameters: { lambda: P(arr(s.lam), 'weight of cyclic persistence for each ISSUE phase p = 0 ... T - 1', 'none, in [0, 1]') } };
      case 'blendls': return { ...head(id, name, h, prepared), forecast: `y_hat(t + h) = lambda[k] y(t) + (1 - lambda[k]) y(c), k = (t + h) mod ${T}, c = t + h - ${T} ceil(h / ${T})`, parameters: { lambda: P(arr(s.lam), 'weight of persistence for each TARGET phase k = 0 ... T - 1', 'none, in [0, 1]') } };
      case 'gap': return { ...head(id, name, h, prepared), forecast: `y_hat(t + h) = y(t) + c[(t + h) mod ${T}] - c[t mod ${T}]`, parameters: { c: P(arr(s.c), 'fit-prefix mean profile, phase k = 0 ... T - 1', UNIT_PREP) } };
      case 'es': return { ...head(id, name, h, prepared), forecast: 'y_hat(t + h) = rho_h sum_{i=0}^{W-1} (1 - rho_h)^i y(t - i) + mu (1 - rho_h)^W; y(t - i) = mu when t - i < 0',
        parameters: { rho_h: P(s.rho, 'autocorrelation at lag h of the fit prefix (numpy style)', 'none'), mu: P(s.kb, 'mean of the fit prefix', UNIT_PREP), W: P(s.mx, 'window length', 'steps') } };
      case 'artu': return { ...head(id, name, h, prepared), forecast: 'y_hat(t + h) = (alpha + K) y(t) - alpha K y(t - h), no constant (1.9.0); y(t - h) = mu when t - h < 0',
        parameters: { alpha: P(s.alpha, 'table value (K_alpha.m, R = 0.05), bilinear in rho(h), rho(2h)', 'none'), K: P(s.K, 'table value (K_alpha.m, R = 0.05)', 'none'),
          'rho(h)': P(s.rhoH, 'autocorrelation at lag h of the fit prefix', 'none'), 'rho(2h)': P(s.rho2H, 'autocorrelation at lag 2h', 'none'), mu: P(s.kb, 'mean of the fit prefix, used only for y(t - h) when t - h < 0', UNIT_PREP),
          a1: P(s.Su, 'alpha + K', 'none'), a2: P(-s.P, '- alpha K', 'none') } };
      case 'holtwinters': return { ...head(id, name, h, prepared),
        forecast: `y_hat(t + h) = L_t + h B_t + S[(t + h) mod ${T}], states updated on every OBSERVED value up to t (learning and test)`,
        recursion: 'for t = T ... : L_t = alpha (y_t - S[t mod T]) + (1 - alpha)(L_{t-1} + B_{t-1}); B_t = beta (L_t - L_{t-1}) + (1 - beta) B_{t-1}; S[t mod T] = gamma (y_t - L_t) + (1 - gamma) S[t mod T]; if |L_t| > 5 maxS keep L_{t-1}; if |B_t| > |L_0 / T| keep B_{t-1}',
        initialisation: 'L_0 = mean of the first period, B_0 = (mean of the second period - L_0) / T, S[k] = y(k) - L_0 for k = 0 ... T - 1',
        parameters: { alpha: P(s.a, 'level weight', 'none'), beta: P(s.b, 'trend weight', 'none'), gamma: P(s.g, 'season weight', 'none'), L_0: P(s.level0, 'initial level', UNIT_PREP),
          maxS: P(s.maxS, 'largest learning value (stability rule)', UNIT_PREP), L: P(s.L, 'level at the last learning index', UNIT_PREP), B: P(s.B, 'trend per step at the last learning index', UNIT_PREP + ' per step'),
          S: P(arr(s.seas), 'seasonal offsets by phase at the last learning index', UNIT_PREP) } };
      case 'theta': return { ...head(id, name, h, prepared), forecast: `y_hat(t + h) = theta y(t) + (1 - theta) trend(t) + c[(t + h) mod ${T}]`,
        trend: `trend(t) = mean of y(max(0, t - ${T} + 1)) ... y(t)`,
        parameters: { theta: P(s.th, 'weight of the latest value', 'none'), c: P(arr(s.prof), 'fit-prefix mean of y(j) - trend(j) for each phase', UNIT_PREP) } };
      case 'par': {
        const att = s.attention && Number.isFinite(s.attention.b);
        return { ...head(id, name, h, prepared),
          forecast: `k = (t + h) mod ${T}; y_hat(t + h) = sum_{j=1}^{p_k} phi_k[j] w(t + 1 - j)` + '' + ' + TMY(t + h)' + (att ? '; phi multiplies the weighted lags specified in attention' : ''),
          w: s.annualProfile ? 'w(j) = y(j) - TMY(j), TMY(j) = annualProfile[q mod (365 T)], q = position of j' : 'w = y (annual off, TMY = 0)',
          attention: att ? { b: s.attention.b, transform: 'weighted-lags', extraInputs: 0, windowByPhase: arr(s.orders), scale: s.attentionScale, formula: 'for phase k use its p_k lags; v_j = w(t + 1 - j) / scale; replace w_j by sqrt(p_k alpha_j) w_j, alpha_j from v with b = 1' } : null,
          parameters: {
            byPhase: P(s.W.map((c, k) => { return { k, p: s.orders[k], phi: c.slice(0, s.orders[k]) }; }),
              'phase k: order p_k (BIC), coefficients phi_k[1 ... p_k] of lags 1 ... p_k (weighted lags when attention is selected)', 'none'),
            annualProfile: P(s.annualProfile ? arr(s.annualProfile) : null, 'TMY: mean of each step of the year over the learned years (Eq. 6), 365 T values', UNIT_PREP) } };
      }
      case 'arma': {
        const att = s.attention && Number.isFinite(s.attention.b), per = s.sea.length;
        return { ...head(id, name, h, prepared),
          forecast: `w = y - c[j mod ${per}]; y_hat(t + h) = sum_j phi[j] w(t + 1 - j) + theta z(t)` + '' + ` + c[(t + h) mod ${per}]` + (att ? '; phi multiplies the weighted lags specified in attention' : ''),
          z: `z(t) = w(t) - sum_{k=1}^{q} a[k] w(t - k) for t >= q, z(t) = 0 before`,
          attention: att ? { b: s.attention.b, transform: 'weighted-lags', extraInputs: 0, window: s.phi.length, scale: s.attentionScale, formula: 'v_j = w(t + 1 - j) / scale; replace w_j by sqrt(L alpha_j) w_j, alpha_j from v with b = 1; innovation unchanged' } : null,
          parameters: { phi: P(arr(s.phi), 'phi[j], j = 1 ... L: coefficient of lag j (0 for a lag not kept)', 'none'), theta: P(s.signTheta, 'coefficient of z(t), direct regression (not inverted)', 'none'),
            c: P(arr(s.sea), 'fit-prefix mean of each phase (one mean without a period)', UNIT_PREP), a: P(arr(s.longAR), 'long AR a[1 ... q], Yule-Walker on the fit prefix of w', 'none'),
            q: P(s.hrOrder, 'order of the long AR', 'lags') } };
      }
      case 'complexar': {
        const red = s.complexRow, att = s.attention && Number.isFinite(s.attention.b), q = s.c.r.length;
        return { ...head(id, name, h, prepared),
          forecast: 'y_hat(t + h) = s Re(sum_i c_i u_i(t))' + (red && red.P ? ' + s targetMean' : '') + '; interval scale = s max(|Im(sum_i c_i u_i(t))|, floor)',
          sigma: 'd(j) = (y(j) - y(j - 1)) / s for j >= 1; sigma(j) = sample SD (n - 1) of the last min(j, tau) values of d ending at j, 0 when fewer than 2',
          u: red ? (red.P ? 'u = P applied to the standardised complex lags: Re part (y(t + 1 - l)/s - mur_l) / sd_l, Im part sigma(t + 1 - l) / sd_l' : 'u_i = y(t + 1 - l_i)/s + i sigma(t + 1 - l_i), l_i the kept lags')
            : 'u_i = y(t + 1 - i)/s + i sigma(t + 1 - i), i = 1 ... 6' + (att ? '; multiply each u_j by sqrt(6 alpha_j), alpha from the six real parts with b = 1; still six complex inputs' : ''),
          attention: att ? { b: s.attention.b, transform: 'weighted-lags', extraInputs: 0 } : null,
          parameters: { c: P(Array.from({ length: q }, (_, i) => ({ re: s.c.r[i], im: s.c.i[i] })), 'complex coefficients, unpenalised complex least squares', 'none'),
            s: P(s.s, 'sample SD of the fit prefix (fallback 1)', UNIT_PREP), tau: P(s.tau, 'window of the volatility', 'steps'), floor: P(s.floor, '0.05 mean(sigma) over the fit part (FrugalCast safeguard)', 'none'),
            lags: P(red ? arr(red.lags) : [1, 2, 3, 4, 5, 6], 'lags l of the complex inputs', 'steps'),
            pca: P(red && red.P ? { P: red.P.map(arr), mur: arr(red.mur), sd: arr(red.sd), targetMean: s.targetMean } : null, 'PCA on the real level lags (extension)', 'none') } };
      }
      case 'knn': {
        const x = inputs(s.row, cfg);
        return { ...head(id, name, h, prepared), inputs: x,
          forecast: 'y_hat(t + h) = (1/k) sum over the k fit windows t\' nearest to x(t) of y(t\' + h)',
          distance: 'D(t, t\') = sum_j (x_j(t) - x_j(t\'))^2 on the input vector above; equal distances: the older window first',
          bank: { first: s.firstIssue, last: s.lastIssue, windows: s.bankRows, issues: `every learning issue time t' from ${s.firstIssue} to ${s.lastIssue} (${s.bankRows} windows) whose target t' + h is in the learning series`, labels: 'y(t\' + h), prepared series' },
          parameters: { k: P(s.k, 'number of neighbours = Size before reduction', 'windows'), d: P(s.dimension, 'length of the input vector', 'none') } };
      }
    }
    if (id === 'cart' || id === 'gb') {
      const lags = arr(s.lags); // oldest first; lag 1 = y(t)
      const vector = lags.map(l => (l > 1 ? `y(t - ${l - 1}) - y(t)` : 'y(t)')).concat(clockLabels(cfg));
      const rules = n => (n.yes ? { input: vector[n.input], below: n.below, yes: rules(n.yes), no: rules(n.no) } : { value: n.value });
      return { ...head(id, name, h, prepared), forecast: 'y_hat(t + h) = y(t) + start + sum of the answers of the trees',
        inputs: { vector, lags: { lag: lags, meaning: 'past values minus the last one, then the last value y(t)', order: 'oldest first, as in the vector' }, clocks: clocks(cfg) },
        reading: 'in each tree, follow yes when the input is below the limit, no otherwise, until a value',
        parameters: { start: P(s.start, 'mean change y(t + h) - y(t) over the fit rows', UNIT_PREP), trees: P(s.trees.map(rules), 'questions (input, below) and answers (value, already multiplied by the learning rate)', UNIT_PREP), rate: P(s.rate, 'learning rate', 'none') } };
    }
    if (id === 'ar') {
      const x = inputs(s.row, cfg);
      return { ...head(id, name, h, prepared), inputs: x, forecast: 'y_hat(t + h) = b_0 + sum_j b_j x_j(t, h)',
        parameters: { b_0: P(s.w[0], 'intercept', UNIT_PREP), b: P(arr(s.w).slice(1), 'b_j, coefficient of input j in the order of inputs.vector', UNIT_PREP + ' per unit of input') } };
    }
    if (s.layer) { // the 14 ELMs: inputs, hidden layer, output weights
      const x = inputs(s.row, cfg), n = s.n, d = s.layer.d, IW = s.layer.IW, f = s.fit;
      if (x.pca) { const L = s.row.mu.length, K = x.pca.K; x.vector.splice(K, 0, ...Array(L - K).fill('0 (padding)')); }
      const W = Array.from({ length: n }, (_, i) => IW.slice(i * d, i * d + d));
      const out = { ...head(id, name, h, prepared), inputs: x,
        hidden: { formula: 'H_i(t) = g(w_i0 + sum_k w_ik x_k(t, h)), i = 1 ... n', g: cfg.act || 'sigmoid',
          activation: { sigmoid: '1 / (1 + exp(-a))', tanh: 'tanh a', relu: 'max(a, 0)', sine: 'sin a', gaussian: 'exp(-a^2)' }[cfg.act || 'sigmoid'],
          w: W, w0: Array.from(s.layer.bias).slice(0, n), n, note: 'w[i][k] multiplies input k of inputs.vector; drawn uniform in [-1, 1] (biases in [0, 1]) by mulberry32(seed + h), then frozen' } };
      if (id === 'elmglm') { out.forecast = 'y_hat(t + h) = max(0, exp(min(H(t) beta, 20)) - c)'; out.parameters = { beta: P(arr(f.beta), 'output weights', 'none'), c: P(f.offset, 'offset', UNIT_PREP) }; }
      else if (id === 'elmlogmse') { out.forecast = 'y_hat(t + h) = max(0, exp(min(s_v H(t) beta + mu_v, 20)) - c)'; out.parameters = { beta: P(arr(f.beta), 'output weights', 'none'), mu_v: P(f.mu, 'mean of v = log(y + c) on the fit rows', 'log units'), s_v: P(f.sd, 'SD of v', 'log units'), c: P(f.offset, 'offset', UNIT_PREP) }; }
      else if (id === 'elmboxcox') { out.forecast = 'y_hat(t + h) = max(0, BC_l^{-1}(s_v H(t) beta + mu_v) - 1), BC_0^{-1}(v) = exp v, BC_l^{-1}(v) = max(1 + l v, 1e-12)^{1/l}'; out.parameters = { beta: P(arr(f.beta), 'output weights', 'none'), mu_v: P(f.mu, 'mean of v = BC_l(y + 1) on the fit rows', 'transformed units'), s_v: P(f.sd, 'SD of v', 'transformed units'), l: P(f.power, 'Box-Cox exponent', 'none') }; }
      else { out.forecast = 'y_hat(t + h) = mu + s H(t) beta'; out.parameters = { beta: P(arr(f.beta), 'output weights', 'none'), mu: P(f.mu, 'mean of the fit targets y(t\' + h)', UNIT_PREP), s: P(f.sd, 'sample SD of the fit targets', UNIT_PREP) }; }
      return out;
    }
    return { ...head(id, name, h, prepared), engineStateOnly: true };
  }

  // preparation and the way back to the units of the series (common to every model except the references)
  function preparation(prep, cfg, nonneg, solar) {
    const clipEnabled = cfg.clip ?? !!cfg.solar;
    const out = { method: cfg.prep || 'none', mean: prep?.mean ?? 0, sd: prep?.sd ?? 1, profile: prep?.profile ? arr(prep.profile) : null,
      forward: cfg.prep === 'profile' ? 'y(j) = series(j) - profile[j mod T]' : 'y(j) = (series(j) - mean) / sd',
      back: cfg.prep === 'profile' ? 'forecast = y_hat + profile[(t + h) mod T]' : 'forecast = y_hat sd + mean',
      clip: clipEnabled ? { prepared: prep?.preparedNonneg ? 'y_hat below 0 is set to 0 (the prepared learning series has no negative value)' : 'none on y_hat (the prepared learning series has negative values)',
        series: nonneg ? 'after the way back, values below 0 are set to 0 (the learning series has no negative value)' : 'none after the way back (the learning series has negative values)' } : 'no clipping',
      measurementClipping: cfg.solar && clipEnabled ? { formula: 'max(0, original observation)', stage: 'before Box-Cox and preparation', series: 'learning and test', source: 'settings.learn and settings.forecast retain the original observations' } : null,
      learningTrimmedCount: prep?.learningTrimmed || 0,
      learningTrimmed: prep?.learningTrimmed ? `the last ${prep.learningTrimmed} learning values are not used (test series taken later, whole periods kept)` : null,
      night: solar ? 'solar series: at night the forecast and both limits are 0 (' + (solar.night || 'rule') + ')' : null,
      references: cfg.prep === 'profile' ? 'persistence and climatology use the series as it is (no profile removed, no way back)' : 'persistence and climatology go through the same preparation and way back as the other models (same forecast as on the plain series)',
      unit: 'mean and profile in the units of the series; sd in the units of the series (y is then dimensionless)' };
    if(prep?.boxcox){out.boxcox=prep.boxcox;out.boxcoxLambda=prep.boxcox.boxcoxLambda;out.order=prep.boxcox.order;out.forward='Canonical Box-Cox on raw values, then '+out.forward;out.back=out.back+' in Box-Cox units, then inverse Box-Cox, then optional clipping in original units';out.clip=clipEnabled?{prepared:'none with global Box-Cox',series:nonneg?'after inverse Box-Cox, values below 0 are set to 0':'none'}:'no clipping';out.references=cfg.prep==='profile'?'references use the Box-Cox series before profile removal':'references use the same Box-Cox preparation';out.unit='mean, profile and sd refer to Box-Cox transformed values; predictions and limits are exported in original units';} return out;
  }
  function intervals(m, cfg) {
    const out = { formula: cfg.T >= 2 && cfg.bandPhase !== false ? 'lower = clip(forecast + lo[k]), upper = clip(forecast + hi[k]), k = (t + h) mod T' : 'lower = clip(forecast + lo), upper = clip(forecast + hi)',
      complexAR: 'for complex AR, lo and hi multiply the interval scale of the model', offsets: m.bandOffsets ?? null,
      unit: 'units of the series (complex AR: no unit, multiplied by its interval scale)', calibration: m.interval || null };
    if(m.boxcox){out.boxcox={boxcoxLambda:m.boxcox.boxcoxLambda,counts:m.boxcox.counts};out.formula='undo affine preparation on the fitted prediction; add lo/hi times the interval scale in Box-Cox units; inverse Box-Cox on each point and bound; optional clip in original units';out.unit='Box-Cox transformed units; complex AR offsets are dimensionless and multiply its scale in those transformed units';} return out;
  }
  const api = { describe, preparation, intervals, inputs };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.FrugalCastFitted = api;
})(typeof self !== 'undefined' ? self : this);
