"""Journal figures from frozen browser exports; no fitting or data adjustment.

Run with --paper PATH; --output defaults to PATH/figures. Captions, numerical
checks and SHA-256 provenance are saved alongside the validation script.
"""
from pathlib import Path
import argparse
import hashlib
import json

import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.ticker import MaxNLocator
import numpy as np

parser = argparse.ArgumentParser()
parser.add_argument('--paper', type=Path, default=Path(__file__).resolve().parents[1])
parser.add_argument('--output', type=Path)
parser.add_argument('--reports', type=Path)
args = parser.parse_args()
paper = args.paper.resolve()
out = (args.output or paper/'figures').resolve()
reports = (args.reports or paper/'validation').resolve()
out.mkdir(parents=True, exist_ok=True)
reports.mkdir(parents=True, exist_ok=True)

MODELS = ['persistence', 'blendls', 'par', 'elm']
NAMES = ['Persistence', 'BLEND-LS', 'PAR-BIC', 'ELM ridge']
COLORS = ['#22699a', '#a53869', '#268279', '#aa7716']
plt.rcParams.update({
    'font.family': 'DejaVu Sans', 'font.size': 9,
    'axes.labelsize': 9, 'xtick.labelsize': 8, 'ytick.labelsize': 8,
    'legend.fontsize': 7.5, 'figure.facecolor': 'white',
    'axes.facecolor': 'white', 'savefig.facecolor': 'white',
    'text.color': 'black', 'axes.labelcolor': 'black',
    'axes.edgecolor': '#777777', 'axes.linewidth': .6,
    'axes.spines.top': False, 'axes.spines.right': False,
    'pdf.fonttype': 42, 'svg.fonttype': 'none',
})

data = {}
checks = []
hashes = {}
for series in ['ghi', 'edf']:
    file = paper/'validation'/f'{series}-browser.json'
    data[series] = d = json.loads(file.read_text(encoding='utf-8'))
    hashes[str(file)] = hashlib.sha256(file.read_bytes()).hexdigest()
    job = paper/'jobs'/f'{series}-h1.json'
    hashes[str(job)] = hashlib.sha256(job.read_bytes()).hexdigest()
    j = json.loads(job.read_text(encoding='utf-8'))
    obs = np.asarray(d['observed'], dtype=float)
    assert j['models'] == MODELS
    assert np.array_equal(obs, j['forecast'])
    assert d['horizon'] == 1 and d['settings']['period'] == 24
    assert d['settings']['interval'] == j['interval']
    assert np.array_equal(d['step'], np.arange(1, len(obs)+1))
    mask = obs > 0 if series == 'ghi' else np.ones(len(obs), dtype=bool)
    for model in MODELS:
        m = d['models'][model]
        pred, lo, hi = [np.asarray(m[k], dtype=float) for k in ['forecast','lower','upper']]
        assert len(obs) == len(pred) == len(lo) == len(hi)
        assert np.isfinite(np.r_[obs, pred, lo, hi]).all()
        assert (lo <= hi).all()
        assert m['score']['n'] == mask.sum()
        rmse = np.sqrt(np.mean((obs[mask]-pred[mask])**2))
        nrmse = rmse/obs[mask].mean()
        picp = np.mean((obs[mask] >= lo[mask]) & (obs[mask] <= hi[mask]))
        np.testing.assert_allclose([nrmse, picp], [m['score']['nrmse'], m['score']['picp']], rtol=0, atol=1e-12)
        if series == 'ghi':
            assert (pred[~mask] == 0).all() and (lo[~mask] == 0).all() and (hi[~mask] == 0).all()
        checks.append({'series':series, 'model':model, 'n':int(mask.sum()),
                       'nrmseRecomputed':float(nrmse), 'picpRecomputed':float(picp),
                       'nice2':m['score']['nice2'], 'crps':m['score']['crps']})
    base_rmse = d['models']['persistence']['score']['rmse']
    for model in MODELS:
        s = d['models'][model]['score']
        np.testing.assert_allclose(s['nice2'], s['rmse']/base_rmse, rtol=0, atol=1e-12)

def save(fig, stem):
    for extension in ['png','pdf','svg']:
        fig.savefig(out/f'{stem}.{extension}', dpi=300)
    plt.close(fig)

for series in ['ghi','edf']:
    d = data[series]
    # Fixed before looking at model errors: last 72 targets, as in the UI capture.
    window = slice(len(d['observed'])-72, len(d['observed']))
    x = np.arange(72)
    y = np.asarray(d['observed'])[window]
    fig, axes = plt.subplots(2,2, figsize=(7.8,5.9), sharex=True, sharey=True)
    fig.subplots_adjust(left=.10, right=.985, bottom=.105, top=.94, wspace=.16, hspace=.34)
    unit = 'GHI (W m$^{-2}$)' if series == 'ghi' else 'Electricity production (MW)'
    for i, (axis, model, name, color) in enumerate(zip(axes.flat,MODELS,NAMES,COLORS)):
        m = d['models'][model]
        pred, lo, hi = [np.asarray(m[k])[window] for k in ['forecast','lower','upper']]
        band = axis.fill_between(x,lo,hi,color=color,alpha=.16,lw=0,label='80% interval',zorder=1)
        forecast, = axis.plot(x,pred,color=color,lw=1.15,label=name,zorder=3)
        observed, = axis.plot(x,y,color='black',lw=.65,marker='o',ms=2.2,
                             markeredgewidth=.4,markerfacecolor='white',label='Observed',zorder=4)
        axis.text(-.06,1.05,f'({chr(97+i)})',transform=axis.transAxes,fontsize=10)
        axis.set_xlim(0,72);axis.set_xticks([0,24,48,72])
        axis.yaxis.set_major_locator(MaxNLocator(nbins=5))
        axis.grid(axis='y',color='#e5e5e5',lw=.5)
        axis.legend([observed,forecast,band],['Observed',name,'80% interval'],
                    loc='upper left',bbox_to_anchor=(0,1.025),frameon=False,
                    ncol=1,handlelength=1.8,borderaxespad=.2,labelspacing=.25)
        if i%2 == 0:axis.set_ylabel(unit)
        if i >= 2:axis.set_xlabel('Hours from window start')
    # The same limits for all four models: never hide an interval to improve appearance.
    all_values = np.concatenate([y]+[np.asarray(d['models'][m][k])[window]
                                   for m in MODELS for k in ['forecast','lower','upper']])
    low, high = float(all_values.min()), float(all_values.max())
    span = high-low
    axes[0,0].set_ylim(max(0,low-.04*span),high+.25*span)
    save(fig,f'{series}-forecasts-en')

# Whole-test scores; no inference from the displayed 72-hour windows.
fig,axes=plt.subplots(2,3,figsize=(9.6,6.0))
fig.subplots_adjust(left=.09,right=.985,top=.95,bottom=.14,wspace=.50,hspace=.53)
for row,series in enumerate(['ghi','edf']):
    d=data[series]
    for col,key in enumerate(['nice2','picp','crps']):
        ax=axes[row,col]
        values=[d['models'][m]['score'][key] for m in MODELS]
        ax.bar(np.arange(4),values,color=COLORS,width=.6,zorder=3)
        ax.set_xticks(np.arange(4),NAMES,rotation=27,ha='right')
        ax.grid(axis='y',color='#e5e5e5',lw=.5);ax.set_axisbelow(True)
        ax.text(-.14,1.05,f'({chr(97+row*3+col)})',transform=ax.transAxes,fontsize=10)
        tag=series.upper()
        ylabel={'nice2':f'NICE² ({tag})','picp':f'PICP ({tag})',
                'crps':f'CRPS ({"W m$^{-2}$" if series=="ghi" else "MW"})'}[key]
        ax.set_ylabel(ylabel)
        ax.set_ylim(0, max(values)*1.21)
        if key=='nice2':
            ax.axhline(1,color='#444444',lw=.8,ls='--',zorder=4,label='Persistence')
            ax.legend(frameon=False,loc='upper right',fontsize=7.5,handlelength=1.7)
        if key=='picp':
            ax.set_ylim(0,1)
            ax.axhline(.8,color='#444444',lw=.8,ls='--',zorder=4,label='Nominal coverage')
            ax.legend(frameon=False,loc='upper right',fontsize=7,handlelength=1.7)
        for i,value in enumerate(values):
            # Numerical labels only; interpretation belongs in the caption.
            ax.annotate(f'{value:.3f}' if key!='crps' else f'{value:.1f}',
                        (i,value),xytext=(0,-7 if key=='picp' else 4),textcoords='offset points',
                        ha='center',va='top' if key=='picp' else 'bottom',
                        color='white' if key=='picp' else 'black',fontsize=7.5)
save(fig,'example-scores-en')

captions = '''Forecast figures (proposed captions; final numbering to be assigned by Claude).

GHI forecasts. One-hour-ahead forecasts of global horizontal irradiance at Kragujevac for the last 72 test targets (9929–10000): (a) persistence, (b) BLEND with its weight fitted by least squares, (c) periodic autoregression with order selected by BIC and (d) ridge ELM. Circles show observations, coloured lines show point forecasts and shaded bands show nominal 80% asymmetric conformal-style prediction intervals. Time zero is the first target of this fixed window. All panels use the same targets and axis limits; no curves are smoothed. The observed-zero night rule retrospectively forces forecasts and bounds to zero when the observation is zero, so this is not a causal demonstration of nighttime prediction. Whole-test scores use the 5222 positive observed targets among 10000 targets, rather than only this plotted window. The plots are redrawn from the saved browser export ghi-browser.json and are not screenshots of the interface. The full job is ghi-h1.json.

EDF forecasts. One-hour-ahead forecasts of total electricity production in Corsica for the last 72 test targets (2018–2089): (a) persistence, (b) BLEND with its weight fitted by least squares, (c) periodic autoregression with order selected by BIC and (d) ridge ELM. Circles show observations, coloured lines show point forecasts and shaded bands show nominal 80% asymmetric conformal-style prediction intervals. Time zero is the first target of this fixed window. All panels use the same targets and axis limits; no curves are smoothed. This is electricity production in MW, not electricity consumption. The distributed series is on an hourly UTC grid; its documented preparation forward-filled two missing hours and removed one duplicated hour. Whole-test scores use all 2089 targets, rather than only this plotted window. The plots are redrawn from the saved browser export edf-browser.json and are not screenshots of the interface. The full job is edf-h1.json.

Example scores. Comparison of the four models on the complete scored test sets, with GHI in (a)–(c) and electricity production in (d)–(f). The columns give NICE², empirical interval coverage (PICP) and continuous ranked probability score (CRPS). NICE² is the model RMSE divided by the RMSE of persistence on the same targets; values below one indicate a smaller RMSE. The dashed lines mark NICE² = 1 and nominal coverage 0.80. Lower CRPS is better; its physical units differ between the two series, so CRPS bar heights must not be compared across rows. The GHI scores use only the 5222 positive observed targets and the retrospective observed-zero night rule; the EDF scores use all 2089 targets. ELM has the smallest GHI RMSE, while PAR has the smallest GHI CRPS and the smallest EDF RMSE and CRPS. All four EDF intervals under-cover (PICP 0.649–0.743). The four settings were fixed before inspecting test scores; no model was retuned for this figure. These results establish neither a universal model ranking nor calibrated coverage. Values come from the frozen browser exports, not a new fit. nRMSE remains a fraction and is reported in the manuscript table rather than duplicated here.
'''
(reports/'example-figure-captions.txt').write_text(captions,encoding='utf-8')
manifest={'sourceSHA256':hashes,'checks':checks,'scoreTolerance':1e-12,
          'windowRule':'last 72 test targets, fixed identically for all models',
          'figures':['ghi-forecasts-en','edf-forecasts-en','example-scores-en'],
          'sourceScriptSHA256':hashlib.sha256(Path(__file__).read_bytes()).hexdigest()}
(reports/'example-figures-checks.json').write_text(json.dumps(manifest,indent=2),encoding='utf-8')
print('PASS: 8 forecasts/bounds checked; nRMSE, NICE2 and PICP independently recomputed within 1e-12.')
print('Saved 3 figures as PNG (300 dpi), PDF and SVG; captions and provenance saved.')
