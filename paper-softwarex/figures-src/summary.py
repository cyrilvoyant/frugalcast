import json, glob, os, sys
D = os.path.join(os.path.dirname(__file__), '..', 'validation', 'figruns')
h = sys.argv[1] if len(sys.argv) > 1 else '1'
for f in sorted(glob.glob(os.path.join(D, f'*-h{h}.json'))):
    d = json.load(open(f))
    rows = [r for r in d['rows'] if 'score' in r]
    rows.sort(key=lambda r: r['score']['nice2'])
    print(f"== {d['series']} T={d['T']} h={d['h']} n={rows[0]['score']['n']} models={len(rows)} skipped={[r['model'] for r in d['rows'] if 'score' not in r]}")
    for r in rows:
        s = r['score']
        print(f"  {r['model']:12s} {r['family'][:5]:5s} nice2={s['nice2']:.3f} niceS={s['niceS']:.3f} r2={s['r2']:.4f} nrmse={s['nrmse']:.3f} picp={s['picp']:.3f} crps={s['crps']:.4g} np={r['nparams']} t={r['seconds']:.2f}s")
