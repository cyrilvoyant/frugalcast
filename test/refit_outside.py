"""Recompute every FrugalCast forecast OUTSIDE FrugalCast, from a results file (Download JSON) alone.
Uses only: the two series (settings.learn, settings.forecast), the preparation block and each model's "fitted" block,
whose symbols are those of the protocol (https://frugalcast.cyrilvoyant.com/protocol#model-<id>). No FrugalCast code is run.
Usage: python -X utf8 refit_outside.py results.json [more.json ...]   (exit 1 if a forecast differs by more than 1e-9 SD)
Also a worked example for users: each function below is one equation of the protocol."""
import json, math, sys
import numpy as np

TOL = 1e-9


def load(p):
    return json.load(open(p, encoding='utf-8'), parse_float=float, parse_constant=lambda c: {'Infinity': math.inf, '-Infinity': -math.inf}[c])


def lag_inputs(inp, y, t, T):
    """x(t, h): standardised lags (oldest first), optional PCA (+ zero padding for the ELM), optional weighted lags, clocks at q = t + h."""
    lags = inp['lags']['lag']; mu = np.array(inp['standardisation']['mu']); s = np.array(inp['standardisation']['s'])
    x = (np.array([y[t + 1 - l] for l in lags]) - mu) / s
    vec = []
    if inp.get('pca'):
        P = np.array(inp['pca']['P']); comp = P @ x
        pad = sum(1 for v in inp['vector'] if v == '0 (padding)')
        vec = list(comp) + [0.0] * pad
    else:
        vec = list(x)
    if inp.get('attention'):
        b = inp['attention']['b']; v = x[::-1]                     # v_1 = standardised lag 1 (latest)
        a = -((v[0] - v) ** 2) / b ** 2; a = np.exp(a - a.max()); a /= a.sum()
        if inp['attention'].get('transform') == 'weighted-lags':
            vec = list((v * np.sqrt(len(v) * a))[::-1])
            post = inp['attention'].get('postStandardisation')
            if post: vec = list((np.array(vec) - np.array(post['mu'])) / np.array(post['s']))
        else: vec.append(float(a @ v))
    return vec


def clocks(inp, q, ntr=None):
    out = []
    c = inp.get('clocks')
    if not c: return out
    if c.get('resetAtForecastSeries') and ntr is not None and q >= ntr: q -= ntr
    sh = c.get('dayShift', 0)  # 1.9.0: first value's place in its day (Codex V-FINALE B2)
    for item in c['values']:
        T = item['T']
        if item['kind'] == 'phase': a = 2 * math.pi * (q % T) / T
        elif item['kind'] == 'week': a = 2 * math.pi * (math.floor((q + sh) / T) % 7) / 7
        else: a = 2 * math.pi * (math.floor((q + sh) / T) % 365) / 365  # 1.9.0: 365 days
        out += [math.sin(a), math.cos(a)]
    return out


def sum_seq(w, x):
    acc = 0.0
    for a, b in zip(w, x): acc += a * b
    return acc


def X_of(inp, y, t, h, ntr=None):
    return np.array(lag_inputs(inp, y, t, None) + clocks(inp, t + h, ntr))


def nw(v, b):
    a = -((v[0] - v) ** 2) / b ** 2; a = np.exp(a - a.max()); return a / a.sum()


def acts(name):
    return {'sigmoid': lambda a: 1 / (1 + np.exp(-a)), 'tanh': np.tanh, 'relu': lambda a: np.maximum(a, 0), 'sine': np.sin, 'gaussian': lambda a: np.exp(-a * a)}[name]


def model_forecasts(mid, F, y, raw, ts, h, T, N, Ntr, gap=False):
    """y_hat(t + h) in the prepared units (raw units for the references), one value per issue time t."""
    p = F.get('parameters', {}); val = lambda k: p[k]['value']
    cyc = lambda t: t + h - T * math.ceil(h / T)
    if mid == 'persistence': return [(raw if F['data'].startswith('y = series as it is') else y)[t] for t in ts]
    if mid == 'cyclic': return [y[cyc(t)] for t in ts]
    if mid == 'climatology': return [val('m')] * len(ts)
    if mid == 'cycleclim': c = val('c'); return [c[(t + h) % T] for t in ts]
    if mid == 'cliper': return [val('rho_h') * y[t] + (1 - val('rho_h')) * val('mu') for t in ts]
    if mid == 'blendcorr': l = val('lambda'); return [l[t % T] * y[cyc(t)] + (1 - l[t % T]) * y[t] for t in ts]
    if mid == 'blendls': l = val('lambda'); return [l[(t + h) % T] * y[t] + (1 - l[(t + h) % T]) * y[cyc(t)] for t in ts]
    if mid == 'gap': c = val('c'); return [y[t] + c[(t + h) % T] - c[t % T] for t in ts]
    if mid == 'es':
        r, mu, W = val('rho_h'), val('mu'), val('W')
        return [r * sum((1 - r) ** i * (y[t - i] if t - i >= 0 else mu) for i in range(W)) + mu * (1 - r) ** W for t in ts]
    if mid == 'artu':
        a, K, mu = val('alpha'), val('K'), val('mu')
        return [(a + K) * y[t] - a * K * (y[t - h] if t - h >= 0 else mu) for t in ts]  # 1.9.0: no constant
    if mid == 'holtwinters':
        al, be, ga, mx = val('alpha'), val('beta'), val('gamma'), val('maxS')
        L0 = y[:T].mean(); B = (y[T:2 * T].mean() - L0) / T; L = L0; S = y[:T] - L0; out = np.zeros(N)
        for t in range(T, N):
            Lp, Bp = L, B
            L = al * (y[t] - S[t % T]) + (1 - al) * (Lp + Bp); B = be * (L - Lp) + (1 - be) * Bp
            S[t % T] = ga * (y[t] - L) + (1 - ga) * S[t % T]
            if abs(L) > 5 * mx: L = Lp
            if abs(B) > abs(L0 / T): B = Bp
            out[t] = L + h * B + S[(t + h) % T]
        return [out[t] for t in ts]
    if mid == 'theta':
        th, c = val('theta'), val('c'); cs = np.concatenate([[0], np.cumsum(y)])
        tr = lambda t: (cs[t + 1] - cs[max(0, t - T + 1)]) / (t + 1 - max(0, t - T + 1))
        return [th * y[t] - (th - 1) * tr(t) + c[(t + h) % T] for t in ts]
    if mid == 'ar':
        b0, b = val('b_0'), np.array(val('b'))
        return [b0 + b @ X_of(F['inputs'], y, t, h, Ntr) for t in ts]
    if mid == 'par':
        profile = val('annualProfile'); positions = np.arange(N); positions = np.where(positions >= Ntr, positions - Ntr, positions) if gap else positions
        tmy = np.array(profile)[positions % len(profile)] if profile else np.zeros(N)
        w = y - tmy; att = F.get('attention'); out = []
        for t in ts:
            ph = val('byPhase')[(t + h) % T]
            vv = np.array([w[t + 1 - j] for j in range(1, len(ph['phi']) + 1)])
            if att and att.get('transform') == 'weighted-lags' and len(vv): vv *= np.sqrt(len(vv) * nw(vv / att['scale'], att['b']))
            v = np.array(ph['phi']) @ vv
            if ph.get('mCoefficient') is not None:
                sc = att['scale']; vv = np.array([w[t + 1 - j] / sc for j in range(1, att['window'] + 1)]); v += ph['mCoefficient'] * sc * float(nw(vv, att['b']) @ vv)
            out.append(v + tmy[t + h])
        return out
    if mid == 'arma':
        c = np.array(val('c')); per = len(c); w = y - c[np.arange(N) % per]; a = np.array(val('a')); q = val('q'); z = np.zeros(N)
        for j in range(q, N): z[j] = w[j] - a @ w[j - 1 - np.arange(q)]
        phi = val('phi'); att = F.get('attention'); out = []
        for t in ts:
            vv = np.array([w[t + 1 - j] for j in range(1, len(phi) + 1)])
            if att and att.get('transform') == 'weighted-lags': vv *= np.sqrt(len(vv) * nw(vv / att['scale'], att['b']))
            v = np.array(phi) @ vv + val('theta') * z[t]
            if att and 'mCoefficient' in p and val('mCoefficient') is not None:
                vv = np.array([w[t + 1 - j] / att['scale'] for j in range(1, att['window'] + 1)]); v += val('mCoefficient') * att['scale'] * float(nw(vv, att['b']) @ vv)
            out.append(v + c[(t + h) % per])
        return out
    if mid == 'complexar':
        s, tau, fl = val('s'), val('tau'), val('floor'); d = np.zeros(N); d[1:] = np.diff(y) / s; sg = np.zeros(N)
        a1 = a2 = 0.0   # running sums over the last tau differences, as in the engine (same value as the sample SD)
        for i in range(1, N):
            a1 += d[i]; a2 += d[i] * d[i]
            if i > tau: a1 -= d[i - tau]; a2 -= d[i - tau] ** 2
            n = min(i, tau); sg[i] = math.sqrt(max(0.0, (a2 - a1 * a1 / n) / (n - 1))) if n > 1 else 0
        c = np.array([e['re'] + 1j * e['im'] for e in val('c')]); lags = val('lags'); pca = val('pca'); out, scl = [], []
        for t in ts:
            re = np.array([y[t + 1 - l] / s for l in lags]); im = np.array([sg[t + 1 - l] for l in lags])
            if pca:
                re = (re - np.array(pca['mur'])) / np.array(pca['sd']); im = im / np.array(pca['sd']); P = pca['P']
                re, im = np.array([sum_seq(v, re) for v in P]), np.array([sum_seq(v, im) for v in P])
            u = re + 1j * im
            if F.get('attention',{}).get('transform') == 'weighted-lags' if F.get('attention') else False:
                u *= np.sqrt(len(lags) * nw(re, F['attention']['b']))
            if len(c) == len(lags) + 1:
                al = nw(re, F['attention']['b']); u = np.append(u, al @ u)
            zr = zi = 0.0   # terms added one by one, as in the engine
            for cj, uj in zip(c, u): zr += cj.real * uj.real - cj.imag * uj.imag; zi += cj.real * uj.imag + cj.imag * uj.real
            zh = complex(zr, zi); out.append((zh.real + (pca['targetMean'] if pca else 0)) * s); scl.append(s * max(abs(zh.imag), fl))
        model_forecasts.scale = scl
        return out
    if mid == 'knn':
        # Same arithmetic as the engine, so that equal or nearly equal distances (night windows) are ranked the same way:
        # without PCA or attention, D = sum_j ((v_j(t) - v_j(t')) / (s_j * sd))^2 on the lag values before centring
        # (algebraically the standardised distance of the protocol), clocks as they are; terms added one by one in the
        # order of the input vector; ties: the older window first; forecast = sum of y(t' + h) / k in distance order.
        inp = F['inputs']; first, last = F['bank']['first'], F['bank']['last']; assert last - first + 1 == F['bank']['windows']
        k = val('k'); lags = inp['lags']['lag']; s_l = inp['standardisation']['s']; mu_l = inp['standardisation']['mu']
        pr = model_forecasts.prep; direct = not inp.get('pca') and not inp.get('attention')
        src = y if pr['profile'] else raw; den = [sj * (1 if pr['profile'] else pr['sd']) for sj in s_l]
        def vec(t):
            if direct: v = [float(src[t + 1 - l]) for l in lags]
            elif inp.get('pca'):
                r = [(float(y[t + 1 - l]) - mu_l[j]) / s_l[j] for j, l in enumerate(lags)]; v = []
                for row in inp['pca']['P']:
                    acc = 0.0
                    for i, ri in enumerate(r): acc += row[i] * ri
                    v.append(acc)
            else: v = [float(a) for a in lag_inputs(inp, y, t, None)]
            return v + clocks(inp, t + h, Ntr)
        bank = [vec(u) for u in range(first, last + 1)]; lab = [float(y[u + h]) for u in range(first, last + 1)]
        nl = len(lags) if direct else 0; d = len(bank[0]); B = np.array(bank); out = []
        for t in ts:
            q = vec(t); D = np.zeros(len(bank))
            for j in range(d):
                dl = (q[j] - B[:, j]) / den[j] if j < nl else q[j] - B[:, j]; D = D + dl * dl
            idx = np.argsort(D, kind='stable')[:k]
            if all(lab[i] == lab[idx[0]] for i in idx): out.append(lab[idx[0]]); continue
            acc = 0.0
            for i in idx: acc += lab[i] / k
            out.append(acc)
        return out
    if 'hidden' in F:
        Hd = F['hidden']; W = np.array(Hd['w']); w0 = np.array(Hd['w0']); g = acts(Hd['g']); beta = np.array(val('beta')); out = []
        for t in ts:
            Hrow = g(W @ X_of(F['inputs'], y, t, h, Ntr) + w0); z = Hrow @ beta
            if mid == 'elmglm': out.append(max(0, math.exp(min(z, 20)) - val('c')))
            elif mid == 'elmlogmse': out.append(max(0, math.exp(min(z * val('s_v') + val('mu_v'), 20)) - val('c')))
            elif mid == 'elmboxcox':
                l = val('l'); v = z * val('s_v') + val('mu_v'); inv = math.exp(v) if l == 0 else max(1 + l * v, 1e-12) ** (1 / l); out.append(max(0, inv - 1))
            else: out.append(val('mu') + val('s') * z)
        return out
    raise KeyError(mid)


def boxcox_forward(values, lam):
    return np.log(values) if lam == 0 else np.expm1(lam * np.log(values)) / lam


def boxcox_inverse(values, lam):
    values = np.asarray(values, float)
    with np.errstate(over='ignore', under='ignore', divide='ignore', invalid='ignore'):
        if lam == 0: return np.exp(values)
        base = 1 + lam * values
        return np.where(base <= 0, 0.0 if lam > 0 else math.inf, np.exp(np.log1p(lam * values) / lam))


def check(path):
    R = load(path); st = R['settings']; cfg = R.get('engineSettings', st); h = R['horizon']; T = cfg['T']
    T = 0 if T == 'none' else int(T)
    trim = R['preparation'].get('learningTrimmedCount', 0)
    learn = st['learn'][:-trim] if trim else st['learn']
    raw = np.array(learn + st['forecast'], float); Ntr = len(learn); N = len(raw); ts = R['issue']
    # Solar measurement clipping precedes every preparation, as declared in the export.
    # The settings keep the original values; do not silently substitute different input data.
    if cfg.get('solar') and cfg.get('clip', bool(cfg.get('solar'))):
        raw = np.maximum(raw, 0)
    pr = R['preparation']; prof = np.array(pr['profile']) if pr['profile'] else None
    original_raw = raw.copy(); bc = pr.get('boxcox'); lam = bc['boxcoxLambda'] if bc else None
    if bc: raw = boxcox_forward(raw, lam)
    y = raw - prof[np.arange(N) % T] if prof is not None else (raw - pr['mean']) / pr['sd']
    clip_on = isinstance(pr['clip'], dict); learn_nonneg = clip_on and pr['clip']['series'].startswith('after'); prep_nonneg = clip_on and pr['clip']['prepared'].startswith('y_hat below 0')
    obs = original_raw[[t + h for t in ts]]; sd = obs.std(ddof=1) or 1; worst = 0; bad = []
    for mid, M in R['models'].items():
        F = M['fitted']; is_ref = mid in ('persistence', 'climatology') and prof is not None
        model_forecasts.prep = pr
        yh = np.array(model_forecasts(mid, F, y, raw, ts, h, T, N, Ntr, cfg.get('gap', False)), float)
        if is_ref: f = np.maximum(yh, 0) if not bc and clip_on and learn_nonneg else yh
        else:
            if prep_nonneg and not bc: yh = np.maximum(yh, 0)
            back = yh + prof[(np.array(ts) + h) % T] if prof is not None else yh * pr['sd'] + pr['mean']
            f = np.maximum(back, 0) if not bc and clip_on and learn_nonneg else back
        transformed_point = f.copy()
        if bc: f = boxcox_inverse(f, lam)
        night = np.array(R['night'], bool) if R.get('night') else None
        if night is not None: f = np.where(night, 0, f)
        expected = np.array(M['forecast'], float)
        same_inf = np.isinf(f) & (f == expected)
        valid = not (np.isnan(f).any() or np.isnan(expected).any() or np.any((~np.isfinite(f) | ~np.isfinite(expected)) & ~same_inf))
        e = (float(np.max(np.abs(f[~same_inf] - expected[~same_inf]))) / sd if np.any(~same_inf) else 0.0) if valid else math.inf
        # intervals: forecast (before the night rule) plus the calibrated offsets of the target phase
        off = M['intervals']['offsets']; pre = transformed_point if bc else f
        if isinstance(off, list): lo = np.array([off[(t + h) % T]['lo'] for t in ts], float); hi = np.array([off[(t + h) % T]['hi'] for t in ts], float)
        else: lo, hi = np.full(len(ts), off['lo'], dtype=float), np.full(len(ts), off['hi'], dtype=float)
        sc = np.array(model_forecasts.scale) * (pr['sd'] if prof is None else 1) if mid == 'complexar' else 1
        L = pre + np.where(sc == 0, 0, lo * sc); U = pre + np.where(sc == 0, 0, hi * sc)
        if bc: L, U = boxcox_inverse(L, lam), boxcox_inverse(U, lam)
        if clip_on and learn_nonneg: L, U = np.maximum(L, 0), np.maximum(U, 0)
        if night is not None: L, U = np.where(night, 0, L), np.where(night, 0, U)
        with np.errstate(invalid='ignore'):
            def gap(a, b):
                b = np.array(b, float); same_inf = np.isinf(a) & (a == b)
                if np.isnan(a).any() or np.isnan(b).any() or np.any((~np.isfinite(a) | ~np.isfinite(b)) & ~same_inf): return math.inf
                return float(np.max(np.abs(a[~same_inf] - b[~same_inf]))) / sd if np.any(~same_inf) else 0.0
            ei = gap(L, M['lower'])
            eu = gap(U, M['upper'])
        worst = max(worst, e, ei, eu)
        if max(e, ei, eu) > TOL: bad.append(f'{mid} forecast {e:.1e} lower {ei:.1e} upper {eu:.1e}')
    print(f'{path.split("/")[-1].split(chr(92))[-1]}: {len(R["models"])} models, worst gap {worst:.1e} SD' + ('' if not bad else '\n  ' + '\n  '.join(bad)))
    return not bad


if __name__ == '__main__':
    ok = all([check(p) for p in sys.argv[1:]])
    sys.exit(0 if ok else 1)
