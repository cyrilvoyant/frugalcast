"""Fig. 2 of the SoftwareX paper: FrugalCast 1.6.0 (parity run again on 1.6.0) against the independent Python reference (Codex C4).
Same data and same four panels as Codex's c4-validation-synthesis (validation/plot_c4.py):
parity-v2-summary.json, parity-v2-conditioning.json and parity-v2-high-precision.json.
2026-12-02: the electricity series with no period is replaced by the two financial series (parity-v2-finance.json,
parity-v2-conditioning-finance.json, same check.py and c4_conditioning.py).
Only the layout changes: print-size fonts and the style of Figs. 3 and 4.
Output: figures/fig2-parity-synthesis.pdf and .png."""
import collections, json, os
import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.ticker import FixedLocator, LogLocator, NullFormatter, MaxNLocator

HERE = os.path.dirname(os.path.abspath(__file__))
VAL = os.path.join(HERE, '..', 'validation')
OUT = os.path.join(HERE, '..', 'figures')

plt.rcParams.update({
    'font.family': 'DejaVu Sans', 'font.size': 7.5, 'axes.labelsize': 7.5,
    'xtick.labelsize': 6.8, 'ytick.labelsize': 6.8, 'legend.fontsize': 6.6,
    'axes.edgecolor': '#555555', 'axes.linewidth': 0.8, 'pdf.fonttype': 42, 'ps.fonttype': 42,
    'axes.spines.top': False, 'axes.spines.right': False,
})
GRID = dict(color='#e4e7e9', lw=0.7, zorder=0)
OK, GAP, BLUE = '#1b9e77', '#d95f02', '#1f77b4'

summary = json.load(open(os.path.join(VAL, 'parity-v2-summary.json')))
conditioning = json.load(open(os.path.join(VAL, 'parity-v2-conditioning-finance.json')))
precision = json.load(open(os.path.join(VAL, 'parity-v2-high-precision.json')))

fig = plt.figure(figsize=(6.6, 4.9))
gs = fig.add_gridspec(2, 2, left=0.135, right=0.975, top=0.86, bottom=0.115, wspace=0.42, hspace=0.66)

# (a) configurations that agree on every output, by family of Table 2 (10/6/14). The audit grouped
# exponential smoothing and ARTU with the statistical models; regrouping changes no verdict.
ax = fig.add_subplot(gs[0, 0])
rows = [r for r in sum([json.load(open(os.path.join(VAL, f'parity-v2-{n}.json')))['comparisons'] for n in ('edf-ghi', 'edge')], [])
        if r['series'] != 'EDF-none'] + json.load(open(os.path.join(VAL, 'parity-v2-finance.json')))['comparisons']  # 2026-12-02: no-period columns = financial series
PERS = {'persistence', 'cyclic', 'climatology', 'cycleclim', 'cliper', 'blendcorr', 'blendls', 'gap', 'es', 'artu'}
CLAS = {'ar', 'holtwinters', 'theta', 'par', 'arma', 'complexar'}
member = (lambda m: m in PERS, lambda m: m in CLAS, lambda m: m.startswith('elm'))
labels = ['Persistence\n(10 models)', 'Classical\n(6 models)', 'ELM\n(14 models)']
passed = np.array([sum(r['strict_pass'] for r in rows if f(r['model'])) for f in member])
total = np.array([sum(1 for r in rows if f(r['model'])) for f in member])
assert list(passed) == [84, 51, 114] and list(total) == [85, 51, 137]
assert passed.sum() == 249 and total.sum() == 273
y = np.arange(3)
ax.barh(y, passed / total, color=OK, height=0.55, label='Every output agrees', zorder=2)
ax.barh(y, (total - passed) / total, left=passed / total, color=GAP, height=0.55, label='At least one gap', zorder=2)
for yy, a, b in zip(y, passed, total):
    ax.text(0.03, yy, f'{a}/{b}', va='center', color='white', fontweight='bold', fontsize=7)
ax.set_yticks(y, labels)
ax.invert_yaxis()
ax.set_xlim(0, 1)
ax.xaxis.set_major_locator(FixedLocator([0, 0.25, 0.5, 0.75, 1]))
ax.set_xticklabels(['0', '25', '50', '75', '100'])
ax.set_xlabel('Configurations (%)')
ax.tick_params(axis='y', length=0)
ax.grid(axis='x', **GRID)
ax.legend(loc='lower left', bbox_to_anchor=(0.0, 1.0), ncol=2, frameon=False, handlelength=1.2,
          columnspacing=1.0, borderaxespad=0.2)
PA = ax

# (b) the 24 gaps left
ax = fig.add_subplot(gs[0, 1])
counts = collections.Counter(r['series'] for r in rows if not r['strict_pass'])
vals = [counts['EDF'], counts['EURUSD'], counts['US10Y'], counts['walk']]
assert vals == [1, 7, 8, 8]
ax.bar(range(4), vals, color=[BLUE, GAP, GAP, GAP], width=0.55, zorder=2)
for i, v in enumerate(vals):
    ax.text(i, v + 0.4, str(v), ha='center', va='bottom', fontweight='bold', fontsize=7)
ax.set_xticks(range(4), ['Electricity,\nperiod', 'EUR/USD,\nno period', 'US10Y,\nno period', 'Random walk,\nno period'], fontsize=6.2)
ax.tick_params(axis='x', length=0)
ax.set_ylim(0, 10)
ax.yaxis.set_major_locator(MaxNLocator(integer=True, nbins=5))
ax.set_ylabel('Configurations with a gap')
ax.grid(axis='y', **GRID)
PB = ax

# (c) same matrix given to both solvers: gap against the condition number of H
ax = fig.add_subplot(gs[1, 0])
for series, label, color, marker in (('EURUSD', 'EUR/USD', BLUE, 'o'), ('US10Y', 'US10Y', '#7570b3', '^'), ('walk', 'Random walk', GAP, 's')):
    d = sorted((r for r in conditioning if r['series'] == series), key=lambda r: r['neurons'])
    xs = [r['conditionH'] for r in d]
    ys = [r['sameMatrixMaxDifferenceStandardizedTarget'] for r in d]
    assert [r['neurons'] for r in d] == [10, 50]  # left point: 10 neurons, right point: 50 (stated in the caption)
    ax.plot(xs, ys, color=color, marker=marker, ms=4, lw=1.1, label=label, zorder=3)
ax.set_xscale('log')
ax.set_yscale('log')
ax.set_xlim(2e3, 3e11)
ax.set_ylim(1e-14, 1e-2)
ax.xaxis.set_major_locator(LogLocator(base=10, numticks=10))
ax.yaxis.set_major_locator(FixedLocator([1e-14, 1e-11, 1e-8, 1e-5, 1e-2]))
ax.yaxis.set_minor_formatter(NullFormatter())
ax.set_xlabel('Condition number of H')
ax.set_ylabel('JavaScript vs NumPy gap')
ax.grid(which='major', **GRID)
ax.legend(loc='lower right', frameon=False, borderaxespad=0.2)
PC = ax

# (d) gap of each double-precision solver to the 90-digit reference, worst case
ax = fig.add_subplot(gs[1, 1])
v = [precision['javascriptVsHighPrecision'], precision['numpyVsHighPrecision']]
assert precision['javascriptRank'] == precision['numpyRank'] == 50 and precision['precision70vs90'] == 0.0
ax.barh([0, 1], v, color=[GAP, BLUE], height=0.5, zorder=2)
for yy, val in enumerate(v):
    m, e = f'{val:.1e}'.split('e')
    ax.text(val + 1.5e-5, yy, f'{m}$\\times10^{{{int(e)}}}$', va='center', fontsize=6.8, fontweight='bold')
ax.set_yticks([0, 1], ['JavaScript', 'NumPy'])
ax.invert_yaxis()
ax.set_xlim(0, 1.05e-3)
ax.xaxis.set_major_locator(FixedLocator([0, 2.5e-4, 5e-4, 7.5e-4, 1e-3]))
ax.set_xticklabels(['0', '2.5', '5', '7.5', '10'])
ax.set_xlabel('Gap to the 90-digit reference ($\\times10^{-4}$)')
ax.tick_params(axis='y', length=0)
ax.grid(axis='x', **GRID)
PD = ax

for lab, a_, dx, dy in (('(a)', PA, -0.125, 0.085), ('(b)', PB, -0.085, 0.085),
                        ('(c)', PC, -0.125, 0.03), ('(d)', PD, -0.085, 0.03)):
    pos = a_.get_position()
    fig.text(pos.x0 + dx, pos.y1 + dy, lab, fontweight='bold', fontsize=8.5, ha='left', va='bottom')

os.makedirs(OUT, exist_ok=True)
fig.savefig(os.path.join(OUT, 'fig2-parity-synthesis.pdf'))
fig.savefig(os.path.join(OUT, 'fig2-parity-synthesis.png'), dpi=300)
print('ok')
