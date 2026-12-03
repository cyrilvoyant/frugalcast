import json, os
D = os.path.join(os.path.dirname(__file__), '..', 'validation', 'figruns')
for s in ('ghi', 'edf'):
    print('==', s)
    for h in (1, 2, 3, 6, 12, 24):
        d = json.load(open(os.path.join(D, f'{s}-h{h}.json')))
        R = {r['model']: r for r in d['rows'] if 'score' in r}
        fam = {}
        for m, r in R.items():
            f = r['family']
            if f not in fam or r['score']['nrmse'] < R[fam[f]]['score']['nrmse']:
                fam[f] = m
        pick = ['persistence', 'cyclic', 'cycleclim', 'blendls', 'par', 'arma', 'elm']
        txt = ' '.join(f"{m}={R[m]['score']['nrmse']:.3f}" for m in pick)
        best = ' | '.join(f"{f}:{m} {R[m]['score']['nrmse']:.3f} N2={R[m]['score']['nice2']:.2f} picp={R[m]['score']['picp']:.2f}" for f, m in fam.items())
        print(f' h={h:2d} {txt}\n      best {best}')
