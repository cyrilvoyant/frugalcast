"""Reproducible scientific plots of C4, from saved numerical evidence only."""
from pathlib import Path
import json,collections
import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.ticker import LogLocator,LogFormatterMathtext,MaxNLocator

base=Path(__file__).parent
figures=base.parent/'figures';figures.mkdir(exist_ok=True)
summary=json.loads((base/'parity-v2-summary.json').read_text())
conditioning=json.loads((base/'parity-v2-conditioning.json').read_text())
precision=json.loads((base/'parity-v2-high-precision.json').read_text())
rows=sum([json.loads((base/f'parity-v2-{name}.json').read_text())['comparisons'] for name in ['edf-ghi','edge']],[])
NAVY='#17354b';BLUE='#22699a';GREEN='#218262';AMBER='#c57b24';RED='#b05246';LIGHT='#e9eef3'
plt.rcParams.update({'font.family':'DejaVu Sans','font.size':11,'axes.titlesize':13,'axes.labelsize':11,'text.color':NAVY,'axes.labelcolor':NAVY,'xtick.color':NAVY,'ytick.color':NAVY,'axes.edgecolor':'#c6d1da','axes.spines.top':False,'axes.spines.right':False,'axes.titleweight':'bold','figure.facecolor':'white','axes.facecolor':'white','savefig.facecolor':'white','pdf.fonttype':42})
fig,axes=plt.subplots(2,2,figsize=(14,10.8))
fig.subplots_adjust(left=.085,right=.97,top=.82,bottom=.17,wspace=.31,hspace=.70)
fig.text(.065,.961,'FrugalCast · Independent numerical verification',fontsize=21,weight='bold')
fig.text(.065,.924,'248 of 273 configurations meet the strict threshold; remaining differences are localized.',fontsize=12)
fig.text(.065,.892,'Engine 1.5.3 unchanged  ·  273 configurations  ·  Strict threshold: 10⁻⁹  ·  No failures reclassified',fontsize=10,color='#536b7d')

ax=axes[0,0];ax.set_title('A  ·  Agreement across all outputs',loc='left',pad=19)
names=['References','Statistical','ELM'];yy=np.arange(3)
passed=np.array([f['strictPass'] for f in summary['families']]);total=np.array([f['configurations'] for f in summary['families']])
ax.barh(yy,passed/total,color=GREEN,height=.53,label='Strict agreement')
ax.barh(yy,(total-passed)/total,left=passed/total,color=AMBER,height=.53,label='Remaining difference')
for y,a,b in zip(yy,passed,total):ax.text(.025,y,f'{a}/{b}',va='center',color='white',weight='bold',fontsize=13)
ax.set_yticks(yy,names);ax.invert_yaxis();ax.set_xlim(0,1.02)
ax.set_xticks([0,.25,.5,.75,1],['0 %','25 %','50 %','75 %','100 %'])
ax.set_xlabel('Configurations meeting the strict threshold');ax.legend(frameon=False,loc='lower left',bbox_to_anchor=(0,-.32),ncol=2,fontsize=9)
ax.text(0,1.025,'Forecasts, bounds, scores, validation and selected settings compared',transform=ax.transAxes,fontsize=9,color='#536b7d')

ax=axes[0,1];ax.set_title('B  ·  Where are the 25 remaining differences?',loc='left',pad=19)
counts=collections.Counter(r['series'] for r in summary['remaining'])
cats=['EDF\nperiod specified','EDF\nno period specified','Random walk\nno period specified']
vals=[counts['EDF'],counts['EDF-none'],counts['walk']]
ax.bar(range(3),vals,color=[BLUE,AMBER,AMBER],width=.55)
for i,v in enumerate(vals):ax.text(i,v+.45,str(v),ha='center',weight='bold',fontsize=14)
ax.set_xticks(range(3),cats);ax.set_ylim(0,19);ax.yaxis.set_major_locator(MaxNLocator(integer=True,nbins=5));ax.set_ylabel('Configurations failing the strict threshold')
ax.grid(axis='y',color=LIGHT);ax.set_axisbelow(True)
ax.annotate('1 coverage calculation:\n3 observations on an\ninterval boundary',xy=(0,1),xytext=(-.28,7.3),fontsize=9,color=BLUE,arrowprops=dict(arrowstyle='-',color=BLUE))
ax.text(.98,.95,'24 ELM cases:\nill-conditioned matrices',ha='right',va='top',transform=ax.transAxes,color=AMBER,fontsize=10)
ax.text(0,1.025,'GHI and signed series: no remaining strict failures',transform=ax.transAxes,fontsize=9,color='#536b7d')

ax=axes[1,0];ax.set_title('C  ·  Isolating solver sensitivity',loc='left',pad=19)
for series,label,color,marker in [('EDF-none','EDF, no period specified',BLUE,'o'),('walk','Random walk',AMBER,'s')]:
    data=sorted([r for r in conditioning if r['series']==series],key=lambda r:r['neurons'])
    xx=[r['conditionH'] for r in data];yy=[r['sameMatrixMaxDifferenceStandardizedTarget'] for r in data]
    ax.loglog(xx,yy,color=color,marker=marker,lw=1.5,ms=7,label=label)
    for r in data:
        ax.annotate(f"{r['neurons']} neurons",(r['conditionH'],r['sameMatrixMaxDifferenceStandardizedTarget']),xytext=(7,8 if r['neurons']==10 else (-17 if series=='EDF-none' else 8)),textcoords='offset points',fontsize=9,color=color)
ax.set_xlim(2e3,2e10);ax.set_ylim(1e-14,1e-2)
ax.set_xlabel('Condition number of H')
ax.set_ylabel('Max. JavaScript − NumPy difference\n(in fitting-target standard deviations)')
ax.grid(which='major',color=LIGHT);ax.legend(frameon=False,loc='lower right',fontsize=9)
ax.text(0,1.025,'Identical Float64 matrix supplied to both solvers',transform=ax.transAxes,fontsize=9,color='#536b7d')

ax=axes[1,1];ax.set_title('D  ·  Comparison with high precision',loc='left',pad=19)
v=[precision['javascriptVsHighPrecision'],precision['numpyVsHighPrecision']]
bars=ax.barh([0,1],v,color=[AMBER,BLUE],height=.48)
for y,value in enumerate(v):ax.text(value+2e-5,y,f'{value:.2e}',va='center',fontsize=11,weight='bold')
ax.set_yticks([0,1],['JavaScript\nFloat64','NumPy\nFloat64']);ax.invert_yaxis();ax.set_xlim(0,1.05e-3)
ax.ticklabel_format(axis='x',style='sci',scilimits=(-3,-3));ax.grid(axis='x',color=LIGHT);ax.set_axisbelow(True)
ax.set_xlabel('Maximum difference from the 90-digit reference\n(in fitting-target standard deviations)')
ax.text(0,1.025,'Random walk · 50 neurons · rank 50 for both solvers',transform=ax.transAxes,fontsize=9,color='#536b7d')
ax.text(.97,.50,'70- and 90-digit references give\nidentical forecasts after\nconversion to Float64.',transform=ax.transAxes,fontsize=9,va='center',ha='right',bbox=dict(facecolor='none',edgecolor='none'))

fig.text(.065,.073,'Conclusion: the updated reference confirms the statistical models on these tests.\nELM cases with no specified period still require numerical investigation.',fontsize=10,weight='bold')
fig.text(.065,.039,'A–B: unchanged threshold; physical errors normalized by test standard deviation. C–D: separate same-matrix diagnostics, normalized by fitting-target standard deviation.\nCode agreement guarantees neither forecast quality nor 80% coverage. Source: C4 reports, 1 December 2026.',fontsize=8.5,color='#536b7d')
# Journal figure: commentary belongs in the caption, not in the artwork.
for artist in list(fig.texts):
    artist.remove()
for letter,axis in zip('ABCD',axes.flat):
    for location in ['left','center','right']:axis.set_title('',loc=location)
    for artist in list(axis.texts):
        # Keep numerical values and the labels identifying neuron counts.
        if artist.get_transform() == axis.transAxes or isinstance(artist, matplotlib.text.Annotation) and axis is axes[0,1]:
            artist.remove()
    axis.text(-.06,1.04,f'({letter.lower()})',transform=axis.transAxes,
              fontsize=12,color='black',weight='normal')
fig.subplots_adjust(top=.94,bottom=.11,hspace=.62)
for ext in ['png','pdf','svg']:fig.savefig(figures/f'c4-validation-synthesis-en.{ext}',dpi=180)
plt.close(fig)

# Compact per-model view, to locate every residual failure without mixing scores.
ids=list(dict.fromkeys(r['model'] for r in rows));labels=[('EDF',1),('EDF',6),('EDF',24),('GHI',1),('GHI',6),('GHI',24),('EDF-none',1),('EDF-none',24),('walk',1),('negative',1)]
values=np.full((len(ids),len(labels)),np.nan)
for r in rows:values[ids.index(r['model']),labels.index((r['series'],r['horizon']))]=np.log10(max(r['differences']['pred'],1e-16))
fig,ax=plt.subplots(figsize=(13,11.5));fig.subplots_adjust(left=.19,right=.88,bottom=.15,top=.88)
im=ax.imshow(np.ma.masked_invalid(values),vmin=-16,vmax=-3,cmap='cividis',aspect='auto')
ax.set_yticks(np.arange(len(ids)),ids,fontsize=9)
ax.set_xticks(np.arange(len(labels)),[f'{s}\nh = {h}' for s,h in labels],fontsize=9)
for i,row in enumerate(values):
 for j,value in enumerate(row):
  if np.isfinite(value) and value>=-9:ax.text(j,i,'×',color='#b52d22',ha='center',va='center',fontsize=15,weight='bold')
ax.set_title('Forecast differences by model',loc='left',fontsize=18,pad=45)
fig.text(.19,.903,'Red crosses mark differences at or above 10⁻⁹; grey indicates a model that is not applicable.',fontsize=10)
im.cmap.set_bad('#e6e9ed');cb=fig.colorbar(im,ax=ax,fraction=.035,pad=.025);cb.set_label('log₁₀(max |JS − Python forecast| / test standard deviation)')
fig.text(.19,.072,'All 24 exceedances involve ELMs with no specified period. Selected settings agree in all 273 cases.\nThis map shows point forecasts only; the interval-boundary coverage difference is detailed in the synthesis.',fontsize=10)
for location in ['left','center','right']:ax.set_title('',loc=location)
for artist in list(fig.texts):artist.remove()
fig.subplots_adjust(top=.97,bottom=.08)
for ext in ['png','pdf']:fig.savefig(figures/f'c4-point-errors-map-en.{ext}',dpi=180)
plt.close(fig)
print('Saved C4 synthesis PNG/PDF/SVG and point-error map PNG/PDF.')
