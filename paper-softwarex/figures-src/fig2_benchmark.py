"""Fig. 2 of the SoftwareX paper: what the 31 models of FrugalCast 1.6.0 give on the 7 built-in series.
Input: validation/figruns/*.json written by run-bench.cjs (site/engine.js run in Node.js, page defaults
fixed before any run, except the ELM hidden layer: 100 neurons instead of 50 after a first run, stated in the paper). Nothing is tuned on the test. Output: figures/fig2-benchmark.pdf and .png."""
import json, os
import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.colors import Normalize
from matplotlib.patches import Rectangle
from matplotlib.ticker import FixedLocator, NullLocator, FuncFormatter

HERE = os.path.dirname(os.path.abspath(__file__))
RUNS = os.path.join(HERE, '..', 'validation', 'figruns')
OUT = os.path.join(HERE, '..', 'figures')

plt.rcParams.update({
    'font.family': 'DejaVu Sans', 'font.size': 7.5, 'axes.labelsize': 7.5, 'axes.titlesize': 7.5,
    'xtick.labelsize': 6.8, 'ytick.labelsize': 6.8, 'legend.fontsize': 6.6,
    'axes.edgecolor': '#555555', 'axes.linewidth': 0.8, 'pdf.fonttype': 42, 'ps.fonttype': 42,
    'axes.spines.top': False, 'axes.spines.right': False,
})
GRID = dict(color='#e4e7e9', lw=0.7, zorder=0)

SERIES = ['ghi', 'gti', 'dkasc', 'edf', 'sunspots', 'eurusd', 'us10y']
COL = {'ghi': 'GHI\n1 h', 'gti': 'GTI\n5 min', 'dkasc': 'PV\n5 min', 'edf': 'Electricity\n1 h',
       'sunspots': 'Sunspots\n1 month', 'eurusd': 'EUR/USD\n1 business day', 'us10y': 'US 10-y\n1 business day'}
LEG = {'ghi': 'GHI', 'gti': 'GTI', 'dkasc': 'PV power', 'edf': 'Electricity',
       'sunspots': 'Sunspots', 'eurusd': 'EUR/USD', 'us10y': 'US 10-y yield'}
SCOL = dict(zip(SERIES, ['#1f77b4', '#ff7f0e', '#2ca02c', '#d62728', '#9467bd', '#8c564b', '#e377c2']))
NAME = {'persistence': 'Persistence', 'cyclic': 'Cyclic persistence', 'climatology': 'Climatology',
        'cycleclim': 'Cyclic climatology', 'cliper': 'CLIPER', 'blendcorr': 'BLEND, correlation',
        'blendls': 'BLEND, least squares', 'gap': 'Smart persistence', 'es': 'Exponential smoothing',
        'artu': 'ARTU', 'ar': 'AR', 'holtwinters': 'Holt-Winters', 'theta': 'Theta', 'par': 'PAR',
        'arma': 'ARMA(p,1)', 'complexar': 'Complex AR', 'knn': 'kNN', 'elm': 'ELM ridge', 'elmols': 'ELM least squares',
        'elmrr': 'ELM robust risk', 'elmtik': 'ELM Tikhonov', 'elmen': 'ELM elastic net', 'elmmae': 'ELM MAE',
        'elml3': 'ELM L3', 'elmlp': 'ELM Lp', 'elmhuber': 'ELM Huber', 'elmm': 'ELM Welsch',
        'elmlogmse': 'ELM log-MSE', 'elmboxcox': 'ELM Box-Cox', 'elmglm': 'ELM Gamma GLM', 'elmcorr': 'Corr-ELM'}
ORDER = list(NAME)
FAMILY = [('Persistence', 0, 10), ('Classical', 10, 17), ('ELM', 17, 31)]


def load(s, h):
    d = json.load(open(os.path.join(RUNS, f'{s}-h{h}.json')))
    return {r['model']: r['score'] for r in d['rows'] if 'score' in r}


H1 = {s: load(s, 1) for s in SERIES}

fig = plt.figure(figsize=(6.6, 8.4))
gs = fig.add_gridspec(3, 2, width_ratios=[1.18, 1], height_ratios=[1.12, 1, 1],
                      left=0.255, right=0.985, top=0.905, bottom=0.055, wspace=0.30, hspace=0.42)

# (a) NICE2 of every model on every series, horizon of one step
ax = fig.add_subplot(gs[:, 0])
M = np.full((len(ORDER), len(SERIES)), np.nan)
for j, s in enumerate(SERIES):
    for i, m in enumerate(ORDER):
        if m in H1[s]:
            M[i, j] = H1[s][m]['nice2']
L = np.log2(M)
norm = Normalize(-1, 1)
cmap = plt.get_cmap('RdBu_r').copy()
cmap.set_bad('#eeeeee')
im = ax.imshow(np.ma.masked_invalid(np.clip(L, -1, 1)), cmap=cmap, norm=norm, aspect='auto', interpolation='nearest')
for i in range(M.shape[0]):
    for j in range(M.shape[1]):
        v = M[i, j]
        if np.isnan(v):
            ax.text(j, i, 'n/a', ha='center', va='center', fontsize=5.2, color='#999999')
            continue
        txt = f'{v:.3f}' if v < 9.9995 else f'{v:.0f}'  # three decimals: 0.902691 shows as 0.903, not 0.90
        ax.text(j, i, txt, ha='center', va='center', fontsize=4.9,
                color='white' if abs(L[i, j]) > 0.62 else '#222222')
for j in range(M.shape[1]):
    i = int(np.nanargmin(M[:, j]))
    ax.add_patch(Rectangle((j - 0.5, i - 0.5), 1, 1, fill=False, ec='black', lw=1.1, zorder=5))
for _, a, b in FAMILY[1:]:
    ax.axhline(a - 0.5, color='white', lw=2.2)
ax.set_xticks(range(len(SERIES)), [COL[s].replace(chr(10), ', ') for s in SERIES], fontsize=6.2, rotation=38, ha='left', rotation_mode='anchor')
ax.xaxis.tick_top()
ax.tick_params(axis='x', length=0, pad=2)
ax.set_yticks(range(len(ORDER)), [NAME[m] for m in ORDER], fontsize=6.4)
ax.tick_params(axis='y', length=0, pad=2)
for sp in ax.spines.values():
    sp.set_visible(False)
for fam, a, b in FAMILY:
    y = (a + b - 1) / 2
    ax.annotate(fam, xy=(-0.60, y), xycoords=('axes fraction', 'data'), rotation=90, ha='center', va='center',
                fontsize=7, fontweight='bold', color='#444444', annotation_clip=False)
    ax.annotate('', xy=(-0.555, a - 0.35), xytext=(-0.555, b - 0.65), xycoords=('axes fraction', 'data'),
                arrowprops=dict(arrowstyle='-', color='#888888', lw=0.8), annotation_clip=False)
cb = fig.colorbar(im, ax=ax, orientation='horizontal', fraction=0.03, pad=0.012, aspect=30, extend='both')
ticks = [0.5, 0.71, 1, 1.41, 2]
cb.set_ticks(np.log2(ticks), labels=[f'{t:g}' for t in ticks])
cb.ax.tick_params(labelsize=6.2, length=2)
cb.set_label('NICE$^2$ (RMSE of the model / RMSE of persistence)', fontsize=6.4)
cb.outline.set_linewidth(0.5)
PA = ax

# (b) R2 against NICE2: on one series every model lies on R2 = 1 - (NICE2)^2 (1 - R2 of persistence)
ax = fig.add_subplot(gs[0, 1])
x = np.geomspace(0.4, 3.2, 200)
for s in SERIES:
    r2p = H1[s]['persistence']['r2']
    ax.plot(x, 1 - x ** 2 * (1 - r2p), color=SCOL[s], lw=0.7, ls=(0, (3, 2)), alpha=0.8, zorder=2)
    pts = np.array([(v['nice2'], v['r2']) for v in H1[s].values()])
    ax.scatter(pts[:, 0], pts[:, 1], s=9, color=SCOL[s], edgecolor='white', lw=0.3, zorder=3, label=LEG[s])
ax.axvline(1, color='#555555', ls='--', lw=0.9, zorder=2.5)  # white background, no comment on the image (Cyril)
ax.set_xscale('log')
ax.set_xlim(0.4, 3.2)
ax.set_ylim(0, 1.0)
ax.xaxis.set_major_locator(FixedLocator([0.5, 1, 2, 3]))
ax.xaxis.set_minor_locator(NullLocator())
ax.xaxis.set_major_formatter(FuncFormatter(lambda v, _: f'{v:g}'))
ax.set_xlabel('NICE$^2$ (log scale)')
ax.set_ylabel('$R^2$')
ax.grid(**GRID)
inside = sum(1 for s in SERIES for v in H1[s].values() if 0.4 <= v['nice2'] <= 3.2 and 0 <= v['r2'] <= 1)
assert inside == 192, inside  # 192 of the 201 one-step runs fall inside the axes (stated in the caption)
ax.legend(loc='lower left', bbox_to_anchor=(0.0, 0.0), ncol=1, frameon=False, handletextpad=0.1,
          markerscale=1.3, fontsize=5.8, borderaxespad=0.2, labelspacing=0.25)
PB = ax

# (c), (d) nRMSE against the horizon for five models, settings unchanged
HS = [1, 2, 3, 6, 12, 24]
LINES = [('persistence', 'Persistence', '#666666', (0, (4, 2)), 'o'),
         ('cyclic', 'Cyclic persistence', '#666666', (0, (1, 1.5)), 's'),
         ('blendls', 'BLEND, least squares', '#1b9e77', '-', 'D'),
         ('par', 'PAR', '#d95f02', '-', '^'),
         ('elm', 'ELM ridge', '#7570b3', '-', 'v')]
for k, (s, lab) in enumerate((('ghi', '(c)'), ('edf', '(d)'))):
    ax = fig.add_subplot(gs[1 + k, 1])
    R = {h: load(s, h) for h in HS}
    for m, name, c, ls, mk in LINES:
        ax.plot(HS, [R[h][m]['nrmse'] for h in HS], color=c, ls=ls, lw=1.1, marker=mk, ms=3.2, label=name, zorder=3)
    ax.set_xscale('log')
    ax.xaxis.set_major_locator(FixedLocator(HS))
    ax.xaxis.set_minor_locator(NullLocator())
    ax.xaxis.set_major_formatter(FuncFormatter(lambda v, _: f'{v:g}'))
    ax.set_ylim(0, None)
    ax.set_xlabel('Horizon (h)')
    ax.set_ylabel('nRMSE (fraction of the mean)')
    ax.grid(which='both', **GRID)
    if k == 0:
        ax.legend(loc='lower center', bbox_to_anchor=(0.45, 1.0), ncol=2, frameon=False, handlelength=2.2,
                  columnspacing=0.8, fontsize=6.0)
        PC = ax
    else:
        PD = ax

for lab, a_, dx, dy in (('(a)', PA, -0.235, 0.075), ('(b)', PB, -0.075, 0.012), ('(c)', PC, -0.075, 0.045), ('(d)', PD, -0.075, 0.012)):
    pos = a_.get_position()
    fig.text(pos.x0 + dx, pos.y1 + dy, lab, fontweight='bold', fontsize=8.5, ha='left', va='bottom')

os.makedirs(OUT, exist_ok=True)
fig.savefig(os.path.join(OUT, 'fig2-benchmark.pdf'))
fig.savefig(os.path.join(OUT, 'fig2-benchmark.png'), dpi=300)
print('ok')
