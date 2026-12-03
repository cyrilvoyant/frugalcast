"""Fig. 3 of the SoftwareX paper: largest gap between the JavaScript engine and the independent Python
reference, per model, series and horizon. Same data as Codex's c4-point-errors-map (validation/plot_c4.py):
validation/parity-v2-edf-ghi.json, parity-v2-edge.json (without the electricity series with no period) and
parity-v2-finance.json (EUR/USD and US10Y, h = 1, same check.py, 2026-12-02), field differences.pred (largest absolute forecast
gap divided by the standard deviation of the test series). Only the layout changes: paper model names and
order (Table 2, Fig. 4), grouped columns, same style as Fig. 4. Output: figures/fig3-parity-map.pdf and .png."""
import json, os
import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.colors import Normalize

HERE = os.path.dirname(os.path.abspath(__file__))
VAL = os.path.join(HERE, '..', 'validation')
OUT = os.path.join(HERE, '..', 'figures')

plt.rcParams.update({
    'font.family': 'DejaVu Sans', 'font.size': 7.5, 'axes.labelsize': 7.5,
    'xtick.labelsize': 6.8, 'ytick.labelsize': 6.8,
    'axes.edgecolor': '#555555', 'axes.linewidth': 0.8, 'pdf.fonttype': 42, 'ps.fonttype': 42,
})

NAME = {'persistence': 'Persistence', 'cyclic': 'Cyclic persistence', 'climatology': 'Climatology',
        'cycleclim': 'Cyclic climatology', 'cliper': 'CLIPER', 'blendcorr': 'BLEND, correlation',
        'blendls': 'BLEND, least squares', 'gap': 'Smart persistence', 'es': 'Exponential smoothing',
        'artu': 'ARTU', 'ar': 'AR', 'holtwinters': 'Holt-Winters', 'theta': 'Theta', 'par': 'PAR',
        'arma': 'ARMA(p,1)', 'complexar': 'Complex AR', 'elm': 'ELM ridge', 'elmols': 'ELM least squares',
        'elmrr': 'ELM robust risk', 'elmtik': 'ELM Tikhonov', 'elmen': 'ELM elastic net', 'elmmae': 'ELM MAE',
        'elml3': 'ELM L3', 'elmlp': 'ELM Lp', 'elmhuber': 'ELM Huber', 'elmm': 'ELM Welsch',
        'elmlogmse': 'ELM log-MSE', 'elmboxcox': 'ELM Box-Cox', 'elmglm': 'ELM Gamma GLM', 'elmcorr': 'Corr-ELM'}
ORDER = list(NAME)
FAMILY = [('Persistence', 0, 10), ('Classical', 10, 16), ('ELM', 16, 30)]
COLS = [('EDF', 1), ('EDF', 6), ('EDF', 24), ('GHI', 1), ('GHI', 6), ('GHI', 24),
        ('EURUSD', 1), ('US10Y', 1), ('walk', 1), ('negative', 1)]
GROUPS = [('Electricity', 0, 2), ('GHI', 3, 5), ('EUR/USD', 6, 6), ('US10Y', 7, 7),
          ('Random\nwalk', 8, 8), ('Signed\nseries', 9, 9)]
THRESHOLD = 1e-9

rows = [r for r in sum([json.load(open(os.path.join(VAL, f'parity-v2-{n}.json')))['comparisons'] for n in ('edf-ghi', 'edge')], [])
        if r['series'] != 'EDF-none'] + json.load(open(os.path.join(VAL, 'parity-v2-finance.json')))['comparisons']  # 2026-12-02: no-period columns = financial series
G = np.full((len(ORDER), len(COLS)), np.nan)
for r in rows:
    G[ORDER.index(r['model']), COLS.index((r['series'], r['horizon']))] = r['differences']['pred']
assert np.isfinite(G).sum() == len(rows) == 273
L = np.log10(np.maximum(G, 1e-16))

fig, ax = plt.subplots(figsize=(6.6, 6.6))
fig.subplots_adjust(left=0.225, right=0.985, top=0.875, bottom=0.115)
cmap = plt.get_cmap('cividis').copy()
cmap.set_bad('#eeeeee')
im = ax.imshow(np.ma.masked_invalid(L), cmap=cmap, norm=Normalize(-16, -3), aspect='auto', interpolation='nearest')
n_out = 0
for i in range(G.shape[0]):
    for j in range(G.shape[1]):
        if np.isnan(G[i, j]):
            ax.text(j, i, 'n/a', ha='center', va='center', fontsize=5.2, color='#999999')
        elif G[i, j] >= THRESHOLD:
            n_out += 1
            ax.text(j, i, '×', ha='center', va='center', fontsize=9, color='#d62728', fontweight='bold')
assert n_out == 22
for _, a, b in FAMILY[1:]:
    ax.axhline(a - 0.5, color='white', lw=2.2)
for j in (3, 6, 8, 9):
    ax.axvline(j - 0.5, color='white', lw=2.2)
ax.set_xticks(range(len(COLS)), [f'h = {h}' for _, h in COLS], fontsize=6.4)
ax.xaxis.tick_top()
ax.tick_params(axis='x', length=0, pad=2)
ax.set_yticks(range(len(ORDER)), [NAME[m] for m in ORDER], fontsize=6.4)
ax.tick_params(axis='y', length=0, pad=2)
for sp in ax.spines.values():
    sp.set_visible(False)
for lab, a, b in GROUPS:
    ax.annotate('', xy=(a - 0.42, -1.25), xytext=(b + 0.42, -1.25), xycoords='data',
                arrowprops=dict(arrowstyle='-', color='#888888', lw=0.8), annotation_clip=False)
    ax.text((a + b) / 2, -1.55, lab, ha='center', va='bottom', fontsize=6.6, fontweight='bold', color='#444444',
            clip_on=False)
for fam, a, b in FAMILY:
    y = (a + b - 1) / 2
    ax.annotate(fam, xy=(-0.255, y), xycoords=('axes fraction', 'data'), rotation=90, ha='center', va='center',
                fontsize=7, fontweight='bold', color='#444444', annotation_clip=False)
    ax.annotate('', xy=(-0.232, a - 0.35), xytext=(-0.232, b - 0.65), xycoords=('axes fraction', 'data'),
                arrowprops=dict(arrowstyle='-', color='#888888', lw=0.8), annotation_clip=False)
cax = fig.add_axes([0.40, 0.045, 0.42, 0.016])
cb = fig.colorbar(im, cax=cax, orientation='horizontal', extend='min')
ticks = [-16, -12, -9, -6, -3]
cb.set_ticks(ticks, labels=[f'$10^{{{t}}}$' for t in ticks])
cb.ax.tick_params(labelsize=6.4, length=2)
cb.ax.axvline(-9, color='#d62728', lw=1.4)
cb.ax.set_title('Largest forecast gap (standard deviations of the test series)',
                fontsize=6.6, pad=3)
cb.outline.set_linewidth(0.5)

os.makedirs(OUT, exist_ok=True)
fig.savefig(os.path.join(OUT, 'fig3-parity-map.pdf'))
fig.savefig(os.path.join(OUT, 'fig3-parity-map.png'), dpi=300)
print('ok', n_out, 'gaps >= 1e-9;', int(np.isnan(G).sum()), 'n/a')
