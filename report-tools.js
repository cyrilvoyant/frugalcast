/* Local reports of a COMPLETED run. No model is fitted and no data are uploaded. */
(function(root){'use strict';
 const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const defs=[['nrmse','nRMSE','min'],['r2','R²','max'],['niceS','NICEΣ','min'],['picp','PICP','target'],['nmil','nMIL','min'],['ncrps','nCRPS','min']];
 const more=[['rmse','RMSE','min'],['mae','MAE','min'],['nmae','nMAE','min'],['mbe','MBE','zero'],['nmbe','nMBE','zero'],['maxae','Max AE','min'],['r','Pearson r','max'],['nice1','NICE¹','min'],['nice2','NICE²','min'],['nice3','NICE³','min'],['ace','ACE','zero'],['mil','MIL','min'],['nmil','nMIL','min'],['wink','Interval score','min'],['crps','CRPS','min']];
 const number=v=>v==='Infinity'||v===Infinity?'∞':v==='-Infinity'||v===-Infinity?'−∞':!Number.isFinite(v)?'n/a':v!==0&&(Math.abs(v)>=1e4||Math.abs(v)<.001)?v.toExponential(2):Math.abs(v)<.00005?'0.0000':v.toFixed(4);
 function quality(values,filled=[]){
  const n=values.length,marks=new Set(filled.filter(i=>Number.isInteger(i)&&i>=0&&i<n)),missing=new Set(marks);let remaining=0,done=0;
  for(let i=0;i<n;i++)if(!Number.isFinite(values[i])){remaining++;missing.add(i);}else if(marks.has(i))done++;
  const item=k=>({count:k,percent:n?100*k/n:null});return {values:n,missing:item(missing.size),filled:item(done),remaining:item(remaining),denominator:n};
 }
 function winners(models,definitions=defs,target=.8){
  return Object.fromEntries(definitions.map(([key,,rule])=>{const rows=Object.entries(models).filter(([,m])=>Number.isFinite(m.score?.[key]));const cost=v=>rule==='max'?-v:rule==='zero'?Math.abs(v):rule==='target'?Math.abs(v-target):v;
   const best=Math.min(...rows.map(([,m])=>cost(m.score[key])));return [key,rows.filter(([,m])=>Math.abs(cost(m.score[key])-best)<=1e-12*Math.max(1,Math.abs(best))).map(([id])=>id)];}));
 }
 function parameters(id,m){
  const f=m.fitted||{},p=f.parameters||{},v=f.inputs?.vector||[],h=f.hidden;
  let count=m.parameterCount??null,inputs=h?.w?.[0]?.length??(v.length||null),lags=f.inputs?.lags?.lag?.length??null,clocks=v.filter(x=>/^(sin|cos) /.test(x)).length,components=f.inputs?.pca?.K??null,padding=h?v.filter(x=>x==='0 (padding)').length+Math.max(0,inputs-v.length):0,detail='';
  if(id==='yours'){inputs=null;count=null;detail='Supplied point forecasts. Inputs and parameter count unknown.';}
  else if(id==='fm'){inputs=96;count=m.parameterCount>0?m.parameterCount:null;detail='Pretrained. Bounds come from the model distribution.';}
  else if(h){const random=h.w.reduce((s,a)=>s+a.length,0)+(h.w0?.length||0),beta=p.beta?.value?.length;
   detail=`${h.n} hidden neurons; ${random} fixed random weights/biases + ${beta??'n/a'} output weights; ${h.g||'activation n/a'}`;
   if(inputs>v.length)detail+=`; ${inputs-v.length} zero-padding columns`;
  }else if(id==='ar')detail=`${p.b?.value?.length??'n/a'} coefficients + intercept`;
  else if(id==='cart'||id==='gb')detail=`${p.trees?.value?.length??'n/a'} tree${id==='gb'?'s':''}; ${count??'n/a'} nodes (questions and answers)`;
  else if(id==='knn')detail=`k=${p.k?.value??'n/a'}; ${f.bank?.windows===undefined?'n/a':integer(f.bank.windows)} stored learning windows; no fitted coefficients`;
  else if(id==='arma'){lags=m.chosen?.lags?.length??m.chosen?.inputs??p.phi?.value?.length??null;inputs=lags===null?null:lags+1;detail=`${lags} kept AR coefficients + θ; long AR(${p.q?.value??'n/a'}); ${p.c?.value?.length??0} phase means`;}
  else if(id==='par'){const phases=p.byPhase?.value||[],orders=phases.map(x=>x.p);count=orders.reduce((a,b)=>a+b,0);inputs=orders.length?Math.min(...orders)+'–'+Math.max(...orders)+' lags/phase':null;detail=`${count} AR coefficients over ${phases.length} phases; ${p.annualProfile?.value?.length||0} annual-profile values; no sin/cos inputs`;}
  else if(id==='complexar'){const n=p.c?.value?.length??0;count=2*n;inputs=n+' complex';lags=p.lags?.value?.length??null;components=p.pca?.value?.P?.length??null;detail=`${n} complex coefficients (${count} real values); level + volatility; no sin/cos inputs`;}
  else if(id==='persistence'||id==='cyclic'){count=0;inputs=1;detail='One observed value; no fitted coefficient';}
  else if(id==='climatology'){count=1;inputs=0;detail='One fitted mean';}
  else if(id==='cycleclim'||id==='gap'){count=p.c?.value?.length??null;inputs=id==='gap'?'1 + phase':'phase';detail=`${count??'n/a'} mean-profile values; no sin/cos inputs`;}
  else if(id==='cliper'){count=2;inputs=1;detail='Correlation weight + fitted mean';}
  else if(id==='blendcorr'||id==='blendls'){count=p.lambda?.value?.length??null;inputs='2 + phase';detail=`${count??'n/a'} phase-specific blending weights; no sin/cos inputs`;}
  else if(id==='es'){count=2;inputs=p.W?.value??null;detail='Correlation weight + fitted mean; window W='+inputs;}
  else if(id==='artu'){count=2;inputs=2;detail='Two table coefficients selected by correlation. No constant.';}
  else if(id==='holtwinters'){count=3;inputs='recursive';detail=`Three smoothing weights; level, trend and ${p.S?.value?.length??0} seasonal states`;}
  else if(id==='theta'){count=1+(p.c?.value?.length??0);inputs='1 + trend';detail=`One blending weight + ${p.c?.value?.length??0} profile values`;}
  else detail=Object.entries(m.chosen||{}).filter(([,v])=>typeof v!=='object').slice(0,4).map(([k,v])=>`${k}: ${v}`).join('; ');
  return {count,engineCount:m.parameterCount??null,inputs,lags,clocks,components,padding,hidden:h?.n??null,detail};
 }
 const qualityCell=v=>`${v.count.toLocaleString('en')} (${v.percent===null?'n/a':v.percent.toFixed(1)+'%'})`;
 function table(models,definitions,target){const best=winners(models,definitions,target);return `<table class="metrics"><thead><tr><th>Model</th>${definitions.map(d=>`<th>${escape(d[1])}</th>`).join('')}</tr></thead><tbody>${Object.entries(models).map(([id,m])=>`<tr><th>${escape(m.shortName||m.name||id)}</th>${definitions.map(([key])=>`<td${best[key].includes(id)?' class="best"':''}>${number(m.score?.[key])}</td>`).join('')}</tr>`).join('')}</tbody></table>`;}
 const inline=s=>escape(s).replace(/\n/g,'<br>');
 const integer=v=>Number.isFinite(v)?v.toLocaleString('en',{maximumFractionDigits:0}):String(v??'none');
 const significant=v=>Number.isInteger(v)?integer(v):Number.isFinite(v)?v.toLocaleString('en',{maximumSignificantDigits:4}):v===Infinity?'∞':v===-Infinity?'−∞':'none';
 const labels={T:'Steps per period',horizons:'Forecast horizons',lbOpts:'Input windows searched',lbFixed:'Fixed input window',nhOpts:'Hidden neurons searched',nhFixed:'Fixed hidden neurons',trees:'CART and GB settings',ncand:'Candidate search (random layers)',ncandFixed:'Random layers tested',lamFixed:'Fixed ridge λ',opt:'Search options',act:'Hidden-layer activation',qlo:'Lower interval level',qhi:'Upper interval level',bandKind:'Interval method',bandAsym:'Asymmetric intervals',bandPhase:'Calibration by phase',norm:'Error normalisation',seed:'Random seed',folds:'Temporal validation folds',prep:'Series preparation',clip:'Clip forecasts at zero',weekly:'Weekly sine/cosine',hourly:'Phase sine/cosine',annual:'Annual cycle',gap:'Test starts later',gapSameDay:'Same day of year across the gap',gapSameHour:'Same hour across the gap',gapSameWeekday:'Same weekday across the gap',inputs:'Input window (lags)',neighbours:'Neighbours k',retainedLagCoordinates:'Retained lag coordinates',featureDimension:'Total input coordinates',trainingWindows:'Learning windows stored',metric:'Distance',weights:'Neighbour weights',neighboursEqual:'Neighbour-count rule',validationRMSE:'Validation RMSE',validationScale:'Validation scale',scoreNotes:'Score notes',interval:'Interval calibration',validationFolds:'Validation by fold',requested:'Requested validation targets',effective:'Scored validation targets',used:'Folds used',normalization:'Validation normalisation',denominator:'Normalisation scale',mean:'Learning mean',sd:'Learning standard deviation',profile:'Mean profile',learningTrimmedCount:'Unused final learning values',forward:'Before modelling',back:'Return to original units',references:'Reference forecasts',night:'Night rule',unit:'Units',parameters:'Fitted parameters',b_0:'Intercept',b:'Input coefficients',beta:'Output weights β',mu:'Target mean',s:'Target scale',phi:'AR coefficients φ',theta:'Innovation coefficient θ',c:'Mean-profile values',a:'Auxiliary AR coefficients',q:'Auxiliary AR order',k:'Neighbours k',d:'Total input coordinates',lambda:'Phase weights λ',byPhase:'AR coefficients by phase',annualProfile:'Annual mean profile',learning:'Learning series',forecast:'Test (observed)',n:'Values',sha256:'SHA-256',first:'First value',last:'Last value',rule:'Filling rule',source:'Source',licence:'Licence',license:'Licence',variable:'Variable',modelWarnings:'Model notes',method:'Method',boxcoxLambda:'Box-Cox λ',alpha:'α',K:'K',W:'Window (steps)'};
 const label=k=>Object.hasOwn(labels,k)?labels[k]:String(k).replace(/([a-z])([A-Z])/g,'$1 $2').replace(/_/g,' ').replace(/^./,c=>c.toUpperCase());
 const present=v=>v!==null&&v!==undefined&&v!==''&&v!=='n/a'&&!(typeof v==='number'&&Number.isNaN(v))&&!(Array.isArray(v)&&!v.length)&&!(v&&typeof v==='object'&&!Array.isArray(v)&&!Object.keys(v).length);
 function simpleValue(v,depth=0){
  if(typeof v==='number')return significant(v);
  if(typeof v==='boolean')return v?'yes':'no';
  if(v===null||v===undefined)return 'none';
  if(Array.isArray(v)){
   if(!v.length)return 'none';
   if(v.every(x=>typeof x==='number')&&v.length<=16)return v.map(significant).join(', ');
   if(v.every(x=>typeof x==='string')&&v.length<=16)return v.join(', ');
   return integer(v.length)+' values; exact contents in companion JSON';
  }
  if(typeof v==='object'){if(depth>=2)return 'Exact details in companion JSON';return Object.entries(v).filter(([,x])=>present(x)).map(([k,x])=>label(k)+': '+simpleValue(x,depth+1)).join('; ')||'none';}
  return String(v);
 }
 const pairs=o=>{const rows=Object.entries(o||{}).filter(([,v])=>present(v));return rows.length?`<table class="pairs"><tbody>${rows.map(([k,v])=>`<tr><th>${escape(label(k))}</th><td>${escape(simpleValue(v))}</td></tr>`).join('')}</tbody></table>`:'';};
 function settingsRows(c){return {
  'Input windows (lags)':c.opt?.inputs?c.lbOpts:[c.lbFixed],
  'Hidden neurons':c.opt?.neurons?c.nhOpts:[c.nhFixed],
  'Candidate search (random hidden layers)':c.opt?.inputs||c.opt?.neurons?c.ncand:c.ncandFixed,
  'Ridge λ':c.opt?.ridge?'Chosen by generalised cross-validation (GCV)':c.lamFixed,
  'ELM activation':c.act,...(c.trees?{'CART size':c.trees.cartDepth+' questions in a row','GB size':c.trees.gbTrees+' trees, '+c.trees.gbDepth+' questions in a row, learning rate '+c.trees.gbRate}:{}),'Input reduction':c.inputSelection?.method||'none',
  'Interval method':c.bandKind==='gaussian'?'Gaussian':'Conformal-style (non-parametric)',
  'Interval levels':significant(100*c.qlo)+'% to '+significant(100*c.qhi)+'%',
  'Interval shape':c.bandAsym?'One calibrated margin on each side':'Symmetric margins',
  'Calibration by phase':!!c.bandPhase,'Error normalisation':({sd:'Standard deviation',mean:'Mean of observations',none:'Original units'})[c.norm]||c.norm,
  'Random seed':c.seed,'Weekly sine/cosine':!!c.weekly,'Annual cycle':!!c.annual,...(c.cycles?.length?{'Other cycles (steps)':c.cycles.join(', ')}:{}),
  ...(c.gap?{'Test starts later':true,'Same hour across gap':c.gapSameHour,'Same day of year across gap':c.gapSameDay}:{}),
 };}
 function foldsTable(folds){return folds?.length?`<table class="folds"><thead><tr><th>Validation fold</th><th>Scored targets</th><th>RMSE</th><th>Bias</th></tr></thead><tbody>${folds.map((f,i)=>`<tr><th>${i+1}</th><td>${integer(f.n)}</td><td>${significant(f.rmse)}</td><td>${significant(f.bias)}</td></tr>`).join('')}</tbody></table>`:'';}
 const pValue=p=>!Number.isFinite(p)?'unavailable':p<1e-4?'&lt; 10<sup>−4</sup>':p.toFixed(4);
 function wilcoxonTable(s){const w=s.provenance?.wilcoxon;if(!w?.pairs?.length)return '';const name=id=>s.models[id]?.shortName||s.models[id]?.name||id;
  return `<h2>Paired Wilcoxon tests</h2><p class="fine">Absolute errors on ${integer(w.targets)} spaced targets. A small p-value concerns this pair only. No correction for multiple comparisons is applied.</p><table><thead><tr><th>Pair</th><th>p-value</th><th>Nonzero pairs</th><th>Smaller absolute errors</th></tr></thead><tbody>${w.pairs.map(p=>{const best=p.better==='a'?name(p.a):p.better==='b'?name(p.b):p.better?name(p.better):'not distinguished';return `<tr><th>${escape(name(p.a)+' / '+name(p.b))}</th><td>${pValue(p.p)}</td><td>${integer(p.n)}</td><td>${escape(p.p<.05?best:'not distinguished')}</td></tr>`;}).join('')}</tbody></table><p class="fine">${escape(w.test||'Paired, two-sided comparison of absolute errors.')}</p>`;
 }
 function bibliography(bib){const entries=String(bib||'').split(/(?=@[a-z]+\s*\{)/i).filter(x=>/^@/i.test(x.trim()));if(!entries.length)return `<p>${escape(bib||'No reference recorded.')}</p>`;
  const field=(s,k)=>{const m=new RegExp('^\\s*'+k+'\\s*=\\s*[{"](.+)[}"]\\s*,?\\s*$','im').exec(s);return (m?.[1]||'').replace(/[{}]/g,'').replace(/\\&/g,'&');};
  return '<ol class="references">'+entries.map(e=>{const authors=field(e,'author').split(/\s+and\s+/),by=authors.slice(0,3).join('; ')+(authors.length>3?' et al.':''),doi=field(e,'doi');return `<li>${escape([by,field(e,'year'),field(e,'title'),field(e,'journal')||field(e,'publisher')].filter(Boolean).join('. '))}${doi?`. <a href="https://doi.org/${escape(doi)}">doi:${escape(doi)}</a>`:''}.</li>`;}).join('')+'</ol>';
 }
 const safeTable=html=>String(html||'').replace(/<\/?([A-Za-z][\w-]*)(?:\s[^<>]*)?\/?\s*>/g,(tag,name)=>new Set(['div','p','b','strong','small','table','thead','tbody','tr','th','td','br','sup']).has(name.toLowerCase())?`<${tag.startsWith('</')?'/':''}${name.toLowerCase()}>`:'');
 function figure(f){if(!f)return '';return `<figure><img src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(f.svg)}" alt="${escape(f.title)}"><figcaption>${escape(f.title)}${f.caption?' — '+escape(f.caption):''}</figcaption></figure>`;}
 // One comparison is frozen at the click, shared by the report and its companion JSON.
 const short=(m,id)=>m?.shortName||m?.name||id;
 const pct=v=>Number.isFinite(v)?(100*v).toLocaleString('en',{maximumFractionDigits:2})+'%':'n/a';
 const metricName=key=>({mae:'MAE',rmse:'RMSE',niceS:'NICEΣ'})[key]||'NICEΣ';
 function decisionPanel(s,target){
  const d=s.comparison;
  if(!d)return '';
  const metric=metricName(d.metric), m=s.models[d.id];
  if(!d.n || d.unavailable || !m) return '<div class="decision">'+(!d.n?'No common targets to score.':metric+' unavailable on the common sample. Check the baseline and model notes.')+'</div>';
  const unit=s.settings?.variableInfo?.unit, suffix=unit&&unit!=='1'?' '+escape(unit):'';
  const display=x=>significant(x)+(d.metric==='niceS'?'':suffix);
  const who=d.id==='yours'?'Your forecast':escape(short(m,d.id));
  const change=d.value===d.reference?'matches':d.value<d.reference?'beats':'trails';
  const diff=Math.abs(d.gain);
  const margin=d.metric==='niceS'||!Number.isFinite(d.gain)||diff===0?'':diff<.0001?' by less than 0.01%':' by '+pct(diff);
  const nice=d.metric==='niceS';
  const other=d.runner;
  const title=nice ? who+' · NICEΣ '+significant(d.value) : who+' '+change+' persistence'+margin+' on '+metric;
  const detail=[];
  if(s.models.fm)detail.push('FM uses its own distribution. Check observed coverage.');
  if(Object.values(s.models).some(x=>[Infinity,-Infinity,'Infinity','-Infinity'].includes(x.score?.ncrps)))detail.push('∞ marks an unbounded score. Check the calibration sample.');

  if(d.reference===0)detail.push('The reference is exact. A relative gain is undefined.');
  if(d.best.length>1 && (!nice||d.best.length>2||!d.best.includes(d.id)))detail.push('Tied alternatives: '+d.best.map(k=>escape(short(s.models[k],k))).join(', ')+'.');
  else if(!nice && d.best[0]!==d.id)detail.push('Lowest '+metric+' among alternatives: '+escape(short(s.models[d.best[0]],d.best[0]))+' ('+display(s.models[d.best[0]].score[d.metric])+').');
  if(d.id==='yours'){
   const kind=m.interval?.kind;
   detail.push(!Number.isFinite(m.score.picp)?'No interval score available.':kind==='rolling-gaussian'?'Rolling Gaussian intervals use earlier test errors.':'FrugalCast estimated the intervals from earlier forecast errors.');
  }
  if(m.score.picp!=null&&Number.isFinite(m.score.picp)&&Math.abs(m.score.picp-target)>.05)
   detail.push(m.score.picp>target?'Above target by over 5 points. Check interval width.':'Below target by over 5 points. Check missed targets.');
  const pair=nice ? (other ? [[(d.gap===0?'Tied with ':d.value>other.value?'Lowest alternative · ':'Next · ')+escape(short(s.models[other.id],other.id)),display(other.value)],['Absolute gap',display(d.gap)]] : [['Comparable alternatives','None'],['Scored targets',integer(d.n)]]) : [[metric,display(d.value)],['Persistence',display(d.reference)]];
  const cells=[...pair,['Coverage / target',pct(m.score.picp)+' / '+pct(target)],['Mean width',Number.isFinite(m.score.mil)?significant(m.score.mil)+suffix:'n/a']];
  return '<section class="decision"><h2>'+title+'</h2><div class="facts">'+cells.map(([k,v])=>'<div>'+k+'<strong>'+v+'</strong></div>').join('')+'</div>'+(detail.length?'<p>'+detail.join(' ')+'</p>':'')+'</section>';
 }
 // Exclusions are successive filters. A missing forecast on an imputed target is counted once.
 function auditRows(s){
  const u=s.models.yours?.coverage;
  const n=s.scoredSteps?.length??s.provenance?.scoredTargets??s.observed.length;
  const all=s.report.quality.test.values;
  const after=s.observed.length;
  const available=u?.withForecast??after,banded=u?.withInterval??available;
  const rows=[['Test observations and fills',all,0],['Target positions at this horizon',after,all-after]];
  if(u)rows.push(['Supplied forecast present',available,after-available],['Interval available at issue time',banded,available-banded]);
  rows.push(['Shared scoring sample',n,banded-n]);
  return rows;
 }
 function calibration(id,m) {
  const b=m.interval||{};
  if(id==='fm')return 'Bounds are read from the pretrained distribution. Discrete classes can make the covered probability exceed the nominal level.';
  if(id==='yours')return b.kind==='rolling-gaussian'?
    'Rolling Gaussian limits. The scale uses only errors known when the forecast was issued. At least two errors are required.':
    (b.kind==='gaussian'?'Gaussian':'Conformal-style')+' limits estimated by FrugalCast from '+integer(b.n??m.calibrationErrors)+' eligible errors on the learning series. The supplied forecasts contain no original bounds.';
  return escape(simpleValue(b));
 }
 function evidence(s){
  const d=s.comparison;
  if(!d?.n||d.unavailable||!s.models[d.id])return '';
  const m=s.models[d.id],rows=auditRows(s);
  const funnel='<h2>Which targets count?</h2><table class="audit"><thead><tr><th>Successive filters</th><th>Retained</th><th>Removed here</th></tr></thead><tbody>'+
    rows.map(([why,n,removed])=>'<tr><th>'+why+'</th><td>'+integer(n)+'</td><td>'+integer(removed)+'</td></tr>').join('')+
    '</tbody></table><p class="fine">The last filter excludes filled test observations'+(s.solar?.scoreOn==='day'?' and targets outside the daytime rule':'')+'. All models use the same remaining targets. The companion JSON lists their one-based test positions in scoredSteps.</p>';
  const mask=new Set(s.scoredSteps||s.step);
  const misses=[];
  for(let i=0;i<s.step.length;i++){
   const k=s.step[i],y=s.observed[i],v=m.forecast[i];
   if(!mask.has(k)||!Number.isFinite(y)||!Number.isFinite(v))continue;
   misses.push({k,y,v,diff:v-y,lo:m.lower?.[i],hi:m.upper?.[i]});
  }
  if(!misses.length)return funnel;
  const title=d.id==='yours'?'Your forecast':escape(short(m,d.id));
  const when=k=>escape(s.settings?.dates?.forecast?.[k-1]?.replace('T',' ').replace(/(\d\d:\d\d):00Z$/,'$1Z')||'Step '+integer(k));
  const largest=misses.sort((a,b)=>Math.abs(b.diff)-Math.abs(a.diff)||a.k-b.k).slice(0,5);
  const unit=s.settings?.variableInfo?.unit;
  const line=(r)=>'<tr><th>'+when(r.k)+'</th><td>'+significant(r.y)+'</td><td>'+significant(r.v)+'</td><td>'+significant(r.diff)+'</td><td>'+number(r.lo)+'</td><td>'+number(r.hi)+'</td></tr>';
  return '<section class="evidence">'+funnel+'<h2>Largest absolute errors · '+title+'</h2><table class="misses"><thead><tr><th>Target</th><th>Observed</th><th>Forecast</th><th>Error</th><th>Lower</th><th>Upper</th></tr></thead><tbody>'+
    largest.map(line).join('')+'</tbody></table><p class="fine">Signed error = forecast − observed'+(unit&&unit!=='1'?' in '+escape(unit):'')+'. Ranked over the entire scoring sample, including targets outside the plotted window. The lower and upper bounds correspond to the requested interval.</p></section>';
 }
 function sampleLine(s){
  const n=s.provenance?.scoredTargets??s.scoredSteps?.length??s.observed.length;
  const available=s.observed.length, c=s.models.yours?.coverage;
  const gap=c?c.targets-c.withForecast:0;
  const bits=['<b>'+integer(n)+' of '+integer(available)+' targets scored</b>'];
  if(gap>0)bits.push(integer(gap)+' missing supplied forecasts');
  const more=available-n-gap;
  if(more>0)bits.push(integer(more)+' other exclusions');
  if(s.solar?.scoreOn==='day')bits.push('daytime scoring');
  return bits.join(' · ');
 }
 function summaryTitle(s,mode,version,label,unit){
  const e=s.engineSettings||{},q=s.report.quality;
  const nominal=s.models[Object.keys(s.models)[0]]?.score?.target??(Number.isFinite(e.qhi-e.qlo)?e.qhi-e.qlo:.8);
  const method=s.settings?.interval||{};
  const prep=({none:'raw data',center:'centred',standard:'standardised',profile:'mean profile removed'})[e.prep||'none']||e.prep;
  const meta=['Horizon '+integer(s.horizon)+(s.horizon===1?' step':' steps'),e.T?'Cycles (steps) '+[e.T,e.weekly?7*e.T:0,e.annual?365*e.T:0,...(e.cycles||[])].filter(Boolean).map(n=>integer(n)).join(' / '):'No cycle',escape(prep)+(s.preparation?.boxcoxLambda!=null?' + Box-Cox':''),e.norm && e.norm!=='none'?'normalisation by '+escape(e.norm):'original units'];
  const f=s.forecastability;
  const signal=f && Number.isFinite(f.value) ? escape((f.level==='hard'&&f.value>=.1995)?'< 0.20':(f.level==='intermediate'&&f.value>=.5995)?'< 0.60':f.value.toFixed(3))+' · '+escape(f.level)+' · one lag on learning data, no model ranking' : 'unavailable · needs 50 usable learning pairs with variation';
  const type=[method.mode||'asymmetric',method.kind||'conformal',method.perPhase?'per phase':'global'].join(' · ');
  return `<header><div><div class="eyebrow">FrugalCast &nbsp; / &nbsp; ${escape(version)} &nbsp; / &nbsp; ${mode.toUpperCase()} REPORT</div><h1>${escape(label)}${unit?' · '+escape(unit):''}</h1></div>${s.report.logoData?`<img class="logo" src="${escape(s.report.logoData)}" alt="Mines Paris - PSL, O.I.E.">`:''}</header>
  <div class="meta">${meta.join(' · ')}<br>Requested intervals · ${pct(nominal)} · ${escape(type)}<br>${sampleLine(s)}<br>Forecastability ${signal}</div>`;
 }
 function reportWindow(s){
  const pos=s.report.window;
  if(!pos||!s.step)return '';
  const a=s.step[pos.first],b=s.step[pos.last-1],dates=s.settings?.dates?.forecast;
  if(!a||!b)return '';
  const stamp=t=>String(t).replace('T',' ').replace(/(\d\d:\d\d):00Z$/,'$1Z');
  return 'Test steps '+integer(a)+'–'+integer(b)+(dates?.[a-1]&&dates[b-1]?' · '+stamp(dates[a-1])+' to '+stamp(dates[b-1]):'');
 }
 function scoreColumns(metric){
  if(!['mae','rmse'].includes(metric))return defs;
  return [[metric,metricName(metric),'min'],...defs];
 }
 function errorSummary(s){
  if(!s.scoredSteps?.length)return '';
  const scored=new Set(s.scoredSteps);
  const rows=Object.entries(s.models).map(([id,m])=>{
   const errors=[];
   for(let i=0;i<s.step.length;i++) if(scored.has(s.step[i]) && Number.isFinite(m.forecast[i]) && Number.isFinite(s.observed[i]))
     errors.push(Math.abs(m.forecast[i]-s.observed[i]));
   errors.sort((a,b)=>a-b);
   const at=f=>significant(errors[Math.ceil(errors.length*f)-1]);
   return '<tr><th>'+escape(short(m,id))+'</th><td>'+at(.5)+'</td><td>'+at(.9)+'</td><td>'+at(1)+'</td></tr>';
  });
  const unit=s.settings?.variableInfo?.unit;
  return '<div class="tails"><h3>Absolute errors'+(unit&&unit!=='1'?' · '+escape(unit):'')+'</h3><table><thead><tr><th>Model</th><th>P50</th><th>P90</th><th>Max</th></tr></thead><tbody>'+rows.join('')+'</tbody></table><p class="fine">P90 is the smallest error threshold covering at least 90% of the scored targets. P50 uses the same rule at 50%.</p></div>';
 }
 function printDiagnostics(s){
  const blocks=s.report.figures.filter(f=>f.key!=='series').map(f=>{
   const isWide=['data','data-raw','fan'].includes(f.key);
   const html=figure(f).replace(/data:image\/svg\+xml;charset=utf-8,([^"<>]+)/g,(_,uri)=>{
    let svg=decodeURIComponent(uri),w=Number(/<svg[^>]*\bwidth="([\d.]+)"/.exec(svg)?.[1])||600;
    const height=Number(/<svg[^>]*\bheight="([\d.]+)"/.exec(svg)?.[1])||400;
    const scale=Math.min((isWide?190:92)*96/25.4/w,isWide?820/height:Infinity),font=(8*96/72/scale).toFixed(2);
    svg=svg.replace(/font-size="[\d.]+"/g,'font-size="'+font+'"');
    return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
   });
   return {key:f.key,isWide,html:'<div class="report-diagnostic-block">'+html+safeTable(s.report.testTables?.[f.key])+'</div>'};
  });
  const wide=blocks.filter(b=>b.isWide),small=blocks.filter(b=>!b.isWide);
  if(small.at(-1)?.key==='violin')small.push({html:errorSummary(s)});
  return wide.map(b=>b.html).join('')+'<div class="report-diagnostic-grid">'+small.map(b=>b.html).join('')+'</div>'+wilcoxonTable(s);
 }
 function build(s,mode='light'){
  if(!['light','full'].includes(mode))throw Error('Unknown report mode.');
  if(Object.keys(s.models||{}).filter(id=>id!=='yours').length>4)throw Error('The report includes at most the four FrugalCast models of this completed run.');
  const models=s.models||{},first=Object.values(models)[0],target=first?.score?.target??(Number.isFinite(s.engineSettings?.qhi-s.engineSettings?.qlo)?s.engineSettings.qhi-s.engineSettings.qlo:.8),settings=s.engineSettings||{},job=s.settings||{},q=s.report.quality;
  const version=s.provenance?.engine?.version||'unrecorded',fullLabel=job.variableInfo?.label||job.label||'Time-series forecast',label=mode==='light'&&fullLabel.length>150?fullLabel.slice(0,147).replace(/\s+\S*$/,'')+'…':fullLabel,unit=job.variableInfo?.unitLabel||job.variableInfo?.unit||null;
  if(s.report.logoData&&!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(s.report.logoData))throw Error('The application logo is not embedded correctly.');
  const header=summaryTitle(s,mode,version,label,unit);
  const columns=scoreColumns(s.comparison?.metric);
  const chart=s.report.figures.find(f=>f.key==='series');
  const line=figure(chart&&{...chart,caption:reportWindow(s)||chart.caption});
  const summary=decisionPanel(s,target);
  const qc=`<table class="quality"><thead><tr><th>Data quality</th><th>Values</th><th>Missing*</th><th>Filled</th><th>Remaining</th></tr></thead><tbody>${[['Learning',q.learning],['Test',q.test]].map(([k,v])=>`<tr><th>${k}</th><td>${integer(v.values)}</td><td>${qualityCell(v.missing)}</td><td>${qualityCell(v.filled)}</td><td>${qualityCell(v.remaining)}</td></tr>`).join('')}</tbody></table><p class="fine">*Missing includes filled observations. Percentages use the retained length. Filled test observations are excluded from scores.</p>`;
  const param=`<h2>Inputs and parameters</h2><table class="params"><thead><tr><th>Model</th><th>Inputs</th><th>Params*</th><th>Details</th></tr></thead><tbody>${Object.entries(models).map(([id,m])=>{const p=parameters(id,m);return `<tr><th>${escape(m.shortName||m.name||id)}</th><td>${p.inputs===null?'n/a':escape(integer(p.inputs))}${p.lags!==null?`<small>${p.components!==null?p.components+' PCA components':p.lags+' lags'}${p.clocks?' + '+p.clocks+' sin/cos':''}${p.padding?' + '+p.padding+' zero padding':''}${id==='arma'?' + innovation':''}</small>`:''}</td><td>${p.count===null?'n/a':integer(p.count)}</td><td>${escape(p.detail)}</td></tr>`;}).join('')}</tbody></table><p class="fine">*Parameter counts include fixed ELM weights. Additional states are listed separately. n/a means unavailable.</p>`;
  const ranking=`<p class="fine">Bold marks lowest errors and NICEΣ, highest R² and PICP closest to ${(100*target).toFixed(1)}%. Ties use unrounded scores. Normalised errors are fractions.</p>`;
  const skipped=(s.skipped||[]).length?`<h2>Set aside</h2>${pairs(Object.fromEntries(s.skipped.map(m=>[m.name||m.id,m.why])))}`:'';
  let body='<section class="summary-page">'+header+summary+line+table(models,columns,target)+ranking+qc+param+skipped+'</section>';
  if(mode==='full'){
   body+=`<section class="report-section"><h2>Additional metrics</h2><p class="fine">Bold marks the lowest errors, bias and coverage error closest to zero, and highest Pearson correlation. Compare interval widths at similar coverage.</p>`;
   for(let i=0;i<more.length;i+=5)body+=table(models,more.slice(i,i+5),target);
   body+=`<h2>Run settings</h2>${pairs(settingsRows(settings))}<h2>Preparation</h2>${pairs({'Before modelling':({none:'No centring or scaling',center:'Learning mean removed',standard:'Centred and scaled',profile:'Mean profile removed'})[settings.prep||'none'],mean:s.preparation?.mean,sd:s.preparation?.sd,profile:s.preparation?.profile,boxcoxLambda:s.preparation?.boxcoxLambda,'Unused final learning values':s.preparation?.learningTrimmedCount,'Return to original units':s.preparation?.back,'Clipping rule':s.preparation?.clip})}<h2>Validation</h2><p class="fine">For fitted models, train on the first blocks and validate on the next one. Calibration uses held-out errors from the later folds. Each method below lists its source of uncertainty. Supplied forecasts must have been issued without access to future observations.</p>${pairs({'Validation target rule':s.cvValidation?.effective,'Validation folds used':s.cvValidation?.used,'Validation normalisation':s.cvValidation?.normalization})}`;
   for(const [id,m]of Object.entries(models))body+=`<section class="model-report"><h3>${escape(m.shortName||m.name||id)}</h3><p class="fine">${escape(m.name||id)}</p>${pairs({'Selected settings':m.chosen,validationRMSE:m.validationRmse,validationScale:m.validationScale,scoreNotes:m.score?.notes})}${pairs(Object.fromEntries(Object.entries(m.fitted?.parameters||{}).filter(([,p])=>present(p.value)).map(([k,p])=>[k,simpleValue(p.value)+(p.meaning?' | '+p.meaning:'')])))}${foldsTable(m.validationFolds)}<p class="fine">Calibration: ${calibration(id,m)}</p></section>`;
   body+=evidence(s);
   body+='</section><section class="report-section"><h2>Forecast diagnostics</h2>';
   body+=printDiagnostics(s);
   body+=`</section><section class="report-section"><h2>Provenance and reproduction</h2>${pairs(s.provenance?.inputs)}${pairs({'Comparison metric':metricName(s.comparison?.metric),'Scored targets':s.provenance?.scoredTargets,'Test steps shown':reportWindow(s),'Series':job.label,variable:job.variableInfo,'Engine version':version,'Engine SHA-256':s.provenance?.engine?.sha256,'Exported (UTC)':s.provenance?.created_utc,'Filled learning values':qualityCell(q.learning.filled),'Filled test values':qualityCell(q.test.filled),'Filled learning positions (zero-based)':s.report.filledPositions?.learning?.length?s.report.filledPositions.learning:'none','Filled test positions (zero-based)':s.report.filledPositions?.test?.length?s.report.filledPositions.test:'none','Filling rule':job.fillRule||'No recorded fill','Import source':job.importProvenance?.source,'Model notes':s.modelWarnings?.length?s.modelWarnings:'none'})}<p class="fine">Metric tables show four decimals or scientific notation. Other values are rounded for display. Exact fitted arrays and full settings are retained in the companion results JSON. ${s.report.includesData?'The companion JSON includes the input series. Share only with authorised readers.':'The input series are omitted from settings. Observed test values and forecasts remain in the results. Replaying requires the original series.'}</p><h2>References</h2>${bibliography(s.provenance?.bibtex||s.cite)}</section>`;
  }
  body+='<footer>FrugalCast · Free for non-commercial use · <a href="https://doi.org/10.5281/zenodo.24197717">doi:10.5281/zenodo.24197717</a> · '+escape(s.provenance?.created_utc?.slice(0,16).replace('T',' ')||'')+' UTC · engine '+escape(s.provenance?.engine?.sha256?.slice(0,12)||'unrecorded')+'</footer>';
  const css="@page{size:A4 portrait;margin:11mm 10mm 13mm;@bottom-left{content:\"FrugalCast   /   VERSIONSTAMP\";font:8pt \"Segoe UI\",sans-serif;color:#465b71}@bottom-right{content:counter(page)\"   /   \"counter(pages);font:8pt \"Segoe UI\",sans-serif;color:#465b71}}\n*{box-sizing:border-box}body{margin:0;color:#122b43;background:#fff;font:9pt/1.35 \"Segoe UI\",Arial,sans-serif;font-variant-numeric:tabular-nums}main{max-width:190mm;margin:auto;overflow-wrap:anywhere}\nheader{display:flex;justify-content:space-between;align-items:center;border-bottom:1.6pt solid #095991;padding-bottom:2.4mm;margin-bottom:2mm;gap:4mm}.eyebrow{font-size:8pt;font-weight:650;color:#075995;letter-spacing:.1em;text-transform:uppercase}\nh1{font-size:16pt;line-height:1.16;margin:1.1mm 0 0;letter-spacing:-.02em}.logo{width:37mm;height:auto}\n.meta{color:#3f5469;font-size:8pt;line-height:1.48;margin-bottom:2.8mm}.meta b{color:#142d44}\n.decision{border-left:2.5pt solid #047b72;padding:0 0 0 3mm;margin:2.5mm 0 3mm}.decision h2{color:#075e5a;font-size:12pt;margin:0 0 1.8mm}.decision p{margin:1.4mm 0 0;font-size:8pt}\n.facts{display:grid;grid-template-columns:1fr 1fr 1.3fr 1fr;gap:2mm;font-size:8pt;color:#40586b}\n.facts strong{display:block;color:#112d48;font-weight:650;font-size:11pt}\nh2,h3{break-after:avoid;margin:4mm 0 1.8mm;line-height:1.2}h2{font-size:12pt;color:#114771}h3{font-size:10pt}.summary-page h2{font-size:10pt;margin:2.6mm 0 1.2mm}.summary-page .decision h2{font-size:12pt;margin:0 0 1.6mm}\ntable{width:100%;border-collapse:collapse;font-size:8.25pt;table-layout:fixed;margin:1.8mm 0}thead{display:table-header-group}tr{break-inside:avoid}\nth,td{padding:1.23mm 1mm;border-bottom:.5pt solid #cedae3;text-align:right;vertical-align:top;overflow-wrap:anywhere}\nth:first-child{width:24%;text-align:left}thead th{font-weight:650;color:#174e77;border-bottom:.85pt solid #7790a7}tbody th{font-weight:400}.best{font-weight:750;color:#09233d}\n.metrics td{white-space:nowrap}.metrics .chosen{color:#006864}.metrics thead th:first-child{width:21%}\nsmall{display:block;font-size:7.3pt;color:#425b72}.fine,figcaption{font-size:7.5pt;color:#42586b;line-height:1.35;margin:1mm 0 2mm}.fine{break-inside:avoid}figure{margin:2.7mm 0;break-inside:avoid}figure img{display:block;width:100%;max-width:100%;height:auto;max-height:215mm;object-fit:contain}\n.summary-page figure img{height:46mm}.summary-page table{font-size:8pt;margin:1mm 0}.summary-page th,.summary-page td{padding:1.15mm .85mm}\n.summary-page .params,.summary-page .quality{font-size:7.7pt}.params th:first-child{width:17%}.params th:nth-child(2){width:18%}.params th:nth-child(3){width:11%}.params th:last-child{width:54%;text-align:left}.params td:last-child{text-align:left}.params td:nth-child(3){font-weight:600}.pairs th{width:33%;text-align:left}.pairs td{text-align:left}.pairs td,.pairs th{padding:1mm}.pairs td{font-variant-numeric:tabular-nums}\nfooter{break-inside:avoid;font-size:7.4pt;color:#46586a;border-top:.8pt solid #9aafbe;padding-top:1.8mm;margin-top:3mm;line-height:1.5}footer a{color:inherit;text-decoration:none}\n.full .summary-page{break-after:page}.full .report-section>h2:first-child{margin-top:0}.full .model-report{break-inside:avoid}.full .model-report h3{border-top:1pt solid #5884a2;color:#144a6e;padding-top:2mm}\n.full .references{font-size:8pt;line-height:1.28;padding-left:5mm}.full .references li{margin:0 0 1.15mm;break-inside:avoid}.full .folds{break-inside:avoid}.full .references a{color:#0a5487;text-decoration:none}\n.tails{break-inside:avoid}.tails h3{margin-top:2mm}.tails th:first-child{width:32%}.full .tails td{white-space:nowrap}.full .audit th:first-child{width:55%}.full .misses th:first-child{width:28%}.full .misses td{white-space:nowrap}.evidence,.full .audit,.full .misses{break-inside:avoid}.full .report-section{break-before:page}.full .report-section table{font-size:8pt}.full .report-section td,.full .report-section th{padding:1mm}\n.report-diagnostic-block{break-inside:avoid}.report-diagnostic-block b{break-after:avoid}.report-diagnostic-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4mm 6mm}.report-diagnostic-grid figure{margin:2mm 0}.report-diagnostic-grid figure img{width:100%;height:auto;max-height:none}.full .report-diagnostic-grid table{font-size:7.5pt}.full .report-diagnostic-grid th,.full .report-diagnostic-grid td{padding:.8mm .5mm}.report-diagnostic-grid p,.report-diagnostic-grid figcaption{font-size:7.5pt;line-height:1.35}\n.printbar{position:sticky;top:0;padding:12px;background:white;border-bottom:1px solid #ccd6e0;display:flex;gap:12px;justify-content:center;align-items:center;flex-wrap:wrap;z-index:5}.printbar button{font:600 14px \"Segoe UI\",sans-serif;padding:9px 14px;color:#07569a;border:1px solid #99b5cc;border-radius:4px;background:white;cursor:pointer}.printbar button:first-child{background:#07569a;color:white}\n@media screen{body{background:#edf1f5}main{background:white;padding:10mm;max-width:210mm;margin:20px auto;box-shadow:0 2px 12px #17253612}.report-section{border-top:1px solid #b1c6d9;padding-top:6mm;margin-top:6mm}}\n@media screen and (max-width:700px){main{padding:4mm}.report-diagnostic-grid{grid-template-columns:1fr}.facts{grid-template-columns:repeat(2,1fr)}.metrics td{white-space:normal}.printbar{gap:4px}.printbar button{font-size:9pt}.summary-page figure img{height:auto}.logo{width:26mm}.summary-page .metrics{font-size:7pt}}\n@media print{.printbar{display:none}main{max-width:none}.compact .summary-page th,.compact .summary-page td{padding:.7mm}.compact .summary-page figure img{height:38mm}.compact .fine{margin-bottom:1mm}}".replace('VERSIONSTAMP',String(version).replace(/[^0-9.]/g,''));
  const compact=Boolean(skipped)||label.length>92||Object.values(models).some(m=>(m.shortName||m.name||'').length>24);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>FrugalCast ${escape(version)} ${mode.toUpperCase()} report</title><style>${css}</style></head><body class="${compact?'compact':''}"><div class="printbar"><button onclick="window.print()">Print / Save as PDF</button><button id="reportJson" disabled>Download companion JSON</button><span>Local report · ${mode.toUpperCase()} · ${metricName(s.comparison?.metric)}</span></div><main class="${mode}">${body}</main></body></html>`;
 }
 function open(snapshot,mode,frame){if(!frame||frame.tagName!=='IFRAME')throw Error('The report preview frame is unavailable.');frame.onload=()=>{const button=frame.contentDocument.querySelector('#reportJson');if(!button)return;button.disabled=false;button.onclick=()=>{const {report,...out}=snapshot;out.models=Object.fromEntries(Object.entries(out.models).map(([id,m])=>{const {shortName,parameterCount,...original}=m;return [id,original];}));const u=URL.createObjectURL(new Blob([JSON.stringify(out,(_,v)=>v===Infinity?'Infinity':v===-Infinity?'-Infinity':v)],{type:'application/json'})),a=frame.ownerDocument.createElement('a');a.href=u;a.download='frugalcast-results-h'+out.horizon+'.json';frame.ownerDocument.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),3000);};};frame.srcdoc=build(snapshot,mode);}
 const api={quality,winners,parameters,build,open,defs,more,number,integer,significant,simpleValue,settingsRows,pValue,bibliography,decisionPanel,reportWindow,sampleLine,auditRows,evidence};if(typeof module==='object'&&module.exports)module.exports=api;else root.FrugalCastReports=api;
})(typeof self!=='undefined'?self:this);
