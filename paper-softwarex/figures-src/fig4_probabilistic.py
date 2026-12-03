"""Fig. 4 of the SoftwareX paper: forecasts and 80 % intervals of the two jobs of Section 3.1 on three
consecutive days of high variability. Input: validation/ghi-browser.json and edf-browser.json, the results
exported by the FrugalCast 1.6.0 page (forecast, lower and upper bound of every model for every test target).
The days are chosen by a rule fixed before looking at the forecasts: the three consecutive test days with the
largest mean absolute hour-to-hour change of the observations (GHI: days with a peak above 300 W/m2 only).
Output: figures/fig4-probabilistic.pdf and .png."""
import json, os
from datetime import datetime, timedelta
import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
import matplotlib.dates as mdates
from matplotlib.lines import Line2D
from matplotlib.patches import Patch

HERE = os.path.dirname(os.path.abspath(__file__))
VAL = os.path.join(HERE, '..', 'validation')
OUT = os.path.join(HERE, '..', 'figures')

plt.rcParams.update({
    'font.family': 'DejaVu Sans', 'font.size': 7.5, 'axes.labelsize': 7.5,
    'xtick.labelsize': 6.8, 'ytick.labelsize': 6.8, 'legend.fontsize': 6.8,
    'axes.edgecolor': '#555555', 'axes.linewidth': 0.8, 'pdf.fonttype': 42, 'ps.fonttype': 42,
    'axes.spines.top': False, 'axes.spines.right': False,
})
GRID = dict(color='#e4e7e9', lw=0.7, zorder=0)
MODELS = [('persistence', 'Persistence', '#6b6b6b'), ('blendls', 'BLEND-LS', '#1b9e77'),
          ('par', 'PAR-BIC', '#d95f02'), ('elm', 'ELM ridge', '#7570b3')]
OUTSIDE = '#d62728'
# test series start: learning series start + its length (labels of the job files, UTC)
SERIES = [('ghi', 'GHI (W/m$^2$)', datetime(2023, 9, 1, 0) + timedelta(hours=9984), 300),
          ('edf', 'Electricity (MW)', datetime(2021, 8, 18, 22) + timedelta(hours=9912), None)]
NDAYS = 3

fig, axes = plt.subplots(4, 2, figsize=(6.6, 7.4), sharex='col')
fig.subplots_adjust(left=0.09, right=0.975, top=0.925, bottom=0.075, wspace=0.28, hspace=0.18)
report = []
for col, (key, ylabel, t0, peak) in enumerate(SERIES):
    d = json.load(open(os.path.join(VAL, f'{key}-browser.json')))
    assert d['provenance']['engine']['version'] == '1.6.0' and d['horizon'] == 1
    y = np.array(d['observed'], float)
    days = len(y) // 24
    Y = y[:days * 24].reshape(days, 24)
    change = np.abs(np.diff(y))[:days * 24 - 1]
    var = np.array([change[24 * k:24 * k + 23].mean() for k in range(days)])
    if peak is not None:
        var[Y.max(1) < peak] = -np.inf
    score = np.array([var[k:k + NDAYS].sum() for k in range(days - NDAYS + 1)])
    k0 = int(np.argmax(score))
    i0, i1 = 24 * k0, 24 * (k0 + NDAYS)
    t = [t0 + timedelta(hours=i) for i in range(i0, i1)]
    obs = y[i0:i1]
    day = obs > 0 if key == 'ghi' else np.ones_like(obs, bool)  # GHI is scored on daytime targets only
    for row, (m, name, c) in enumerate(MODELS):
        ax = axes[row, col]
        r = d['models'][m]
        f, lo, hi = (np.array(r[k][i0:i1], float) for k in ('forecast', 'lower', 'upper'))
        ax.fill_between(t, lo, hi, color=c, alpha=0.35, lw=0, zorder=1)
        ax.plot(t, lo, color=c, lw=0.5, ls=(0, (2, 1.5)), zorder=2)
        ax.plot(t, hi, color=c, lw=0.5, ls=(0, (2, 1.5)), zorder=2)
        ax.plot(t, f, color=c, lw=1.2, zorder=3)
        out = day & ((obs < lo) | (obs > hi))
        ax.scatter(np.array(t)[day & ~out], obs[day & ~out], s=7, color='#222222', lw=0, zorder=4)
        ax.scatter(np.array(t)[out], obs[out], s=13, color=OUTSIDE, edgecolor='white', lw=0.4, zorder=5)
        cover = 1 - out[day].mean()
        width = (hi - lo)[day].mean()
        report.append(f'{key} {name}: window coverage {cover:.2f} ({day.sum() - out.sum()}/{day.sum()}), '
                      f'mean width {width:.0f}, whole test PICP {r["score"]["picp"]:.2f}')
        ax.text(0.01, 0.97, name, transform=ax.transAxes, ha='left', va='top', fontsize=7, fontweight='bold', color=c)
        ax.grid(**GRID)
        ax.set_ylim(0 if key == 'ghi' else None, None)
        ax.set_ylabel(ylabel)
    report.append(f'{key} window {t[0]:%Y-%m-%d %H:%M} to {t[-1]:%Y-%m-%d %H:%M} UTC (test days {k0} to {k0 + NDAYS - 1})')
    ax = axes[-1, col]
    ax.xaxis.set_major_locator(mdates.DayLocator())
    ax.xaxis.set_major_formatter(mdates.DateFormatter('%d %b'))
    ax.set_xlabel('Time (UTC)')
    if key == 'edf':  # same y range in every row of a column
        lo_all = min(a.get_ylim()[0] for a in axes[:, col]); hi_all = max(a.get_ylim()[1] for a in axes[:, col])
        for a in axes[:, col]:
            a.set_ylim(lo_all, hi_all)
    else:
        hi_all = max(a.get_ylim()[1] for a in axes[:, col])
        for a in axes[:, col]:
            a.set_ylim(0, hi_all)

for lab, ax in (('(a)', axes[0, 0]), ('(b)', axes[0, 1])):
    pos = ax.get_position()
    fig.text(pos.x0 - 0.075, pos.y1 + 0.008, lab, fontweight='bold', fontsize=8.5, ha='left', va='bottom')
handles = [Line2D([], [], color='#444444', lw=1.2, label='Point forecast'),
           Patch(fc=(0.27, 0.27, 0.27, 0.35), ec='#444444', ls=(0, (2, 1.5)), lw=0.5, label='80 % interval'),
           Line2D([], [], ls='', marker='o', ms=3, color='#222222', label='Observation inside'),
           Line2D([], [], ls='', marker='o', ms=4, color=OUTSIDE, mec='white', mew=0.4, label='Observation outside')]
fig.legend(handles=handles, loc='upper center', bbox_to_anchor=(0.53, 0.995), ncol=4, frameon=False,
           handlelength=1.8, columnspacing=1.6)
os.makedirs(OUT, exist_ok=True)
fig.savefig(os.path.join(OUT, 'fig4-probabilistic.pdf'))
fig.savefig(os.path.join(OUT, 'fig4-probabilistic.png'), dpi=300)
print('\n'.join(report))
