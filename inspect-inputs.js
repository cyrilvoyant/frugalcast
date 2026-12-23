/* Inspect model inputs: the real inputs, weights and output of every model, step by step. Engine unchanged. */
(function(root){'use strict';
 // sine and cosine inputs of the target step q
 function clocks(cfg,Ntr,q){if(cfg.gap&&q>=Ntr)q-=Ntr;
  const r=[],T=cfg.T,sh=Number.isInteger(cfg.dayShift)&&cfg.dayShift>0&&cfg.dayShift<T?cfg.dayShift:0,clock=a=>r.push(Math.sin(a),Math.cos(a));
  if(T>=2&&cfg.hourly!==false)clock(2*Math.PI*(q%T)/T);
  if(T>=2&&cfg.weekly)clock(2*Math.PI*(Math.floor((q+sh)/T)%7)/7);
  if(T>=2&&cfg.annual)clock(2*Math.PI*(Math.floor((q+sh)/T)%365)/365);
  if(T>=2)for(const n of cfg.cycles||[])clock(2*Math.PI*(q%n)/n);
  return r;}
 // CART and GB (2.0): the real inputs, how many questions each one gets, and the questions followed at time t
 function trees(E,job,m,h){
  const cfg=job.cfg,V=E.preparedView(Array.from(job.train),Array.from(job.test),cfg),S=V.train.concat(V.test),Ntr=V.train.length,s=m.fitted,y=t=>S[t],one=s.trees.length===1;
  const labels=s.lags.map(k=>k>1?'y(t−'+(k-1)+') − y(t)':'y(t)');
  if(cfg.T>=2&&cfg.hourly!==false)labels.push('day sin','day cos');if(cfg.T>=2&&cfg.weekly)labels.push('week sin','week cos');if(cfg.T>=2&&cfg.annual)labels.push('year sin','year cos');if(cfg.T>=2)for(const n of cfg.cycles||[])labels.push(n+'-step sin',n+'-step cos');
  const at=t=>E.treeInputs(y,t,s.lags,clocks(cfg,Ntr,t+h)),asked=labels.map(()=>0),count=n=>{if(n.yes){asked[n.input]++;count(n.yes);count(n.no);}};s.trees.forEach(count);
  const path=t=>{const x=at(t),steps=[];let n=s.trees[0];while(n.yes){const yes=x[n.input]<n.below;steps.push(labels[n.input]+' < '+fmt(n.below)+'? '+(yes?'yes':'no'));n=yes?n.yes:n.no;}
   return (one?'Questions at t: ':'First of the '+s.trees.length+' trees at t: ')+(steps.join(' → ')||'none')+' → answer '+fmt(n.value)+'. Forecast = last value '+fmt(y(t))+' + mean change '+fmt(s.start)+' + '+(one?'answer '+fmt(n.value):'sum of the '+s.trees.length+' answers '+fmt(E.treesPredict(s,x)-s.start))+' = '+fmt(y(t)+E.treesPredict(s,x))+' (in the units of the prepared series).';};
  const smp=E.samples({Ntr,N:S.length,T:cfg.T,cfg,fmH:job._fmH||null},h);
  return {cols:labels.map((label,i)=>({label,x:t=>at(t)[i],w:()=>asked[i]})),constant:null,weightLabel:'questions asked',trainIssues:smp.tr,testIssues:smp.te,path,output:t=>y(t)+E.treesPredict(s,at(t)),
   note:(one?'CART: one tree that forecasts':'GB: '+s.trees.length+' small trees that forecast')+' the change from the last value. The first row shows how many questions use each input (0: not used).'};
 }
 function context(E,job,m,h,prep){
  const state=m.fitted,row=state?.row;if(!row?.mu)throw Error('This model has no common lag-input vector. Its fitted states remain in Download JSON.');
  const cfg=job.cfg,V=E.preparedView(Array.from(job.train),Array.from(job.test),cfg),S=V.train.concat(V.test),Ntr=V.train.length,L=row.mu.length;
  const lags=row.lags||Array.from({length:L},(_,i)=>L-i),K=row.P?row.k:L,isELM=!!state.layer,knn=state.strategy==='direct-knn';
  const labels=(row.P?Array.from({length:K},(_,i)=>'PCA component '+(i+1)):lags.map(k=>'lag '+k+(row.attention?' (attention weighted)':'')));
  if(isELM&&K<L)labels.push(...Array.from({length:L-K},()=> 'zero padding'));
  if(cfg.T>=2&&cfg.hourly!==false)labels.push('phase sine','phase cosine');
  if(cfg.T>=2&&cfg.weekly)labels.push('weekday sine','weekday cosine');
  if(cfg.T>=2&&cfg.annual)labels.push('year sine','year cosine');
  if(cfg.T>=2)for(const n of cfg.cycles||[])labels.push(n+'-step sine',n+'-step cosine');
  // Views (Cyril, 2026-12-09): plain lags are one curve shifted, so they are shown once; each clock pair is one plot; PCA and attention inputs one by one.
  const views=[];
  if(row.P||row.attention)for(let j=0;j<K;j++)views.push({label:labels[j],cols:[j]});
  else{const j=lags.indexOf(Math.min(...lags));views.push({label:'Series as input (lag '+lags[j]+'); the '+lags.length+' lag inputs ('+lags.slice().sort((a,b)=>a-b).join(', ')+') are this curve shifted, each with its own scaling',cols:[j]});}
  {const cols=[],names=[];for(const [a,n] of [['phase sine','phase'],['weekday sine','week'],['year sine','year']]){const j=labels.indexOf(a);if(j>=0){cols.push(j,j+1);names.push(n+' sin',n+' cos');}}
   if(cols.length)views.push({label:'Clock inputs (sine and cosine'+(cols.length>2?' of each cycle':'')+')',cols,names});}
  const raw=knn&&state.useDifference?V.rawTrain.concat(V.rawTest).map(v=>cfg.boxcox?E.boxcox.forward(v,V.boxcox.boxcoxLambda):v):null;
  function at(t){
   let r=lags.map((lag,j)=>(S[t-lag+1]-row.mu[j])/row.sd[j]);
   if(row.attention){r=E.nwGate(r.slice().reverse(),1).reverse();if(row.attentionMu)r=r.map((v,j)=>(v-row.attentionMu[j])/row.attentionSd[j]);}
   if(row.P)r=row.P.map(v=>{let s=0;for(let j=0;j<L;j++)s+=v[j]*r[j];return s;});
   if(isELM&&K<L)r=r.slice(0,K).concat(new Array(L-K).fill(0));
   r.push(...clocks(cfg,Ntr,t+h));
   if(raw)for(let j=0;j<lags.length;j++){const k=t-lags[j]+1;r[j]=(raw[k]-(prep?.profile?prep.profile[k%prep.profile.length]:0))/state.distanceScale[j];}
   if(r.length!==labels.length||r.some(v=>!Number.isFinite(v)))throw Error('The saved input state does not match these data. Run again before inspection.');
   return r;
  }
  const smp=E.samples({Ntr,N:S.length,T:cfg.T,cfg,fmH:job._fmH||null},h); // 2.0: same targets as the run when FrugalCast-FM took part
  return {at,labels,views,trainIssues:smp.tr,testIssues:smp.te,Ntr,kind:knn?'knn':'normal',note:knn?(state.useDifference?'kNN: actual distance coordinates divided by their fit scales. Differences are normalised; column means cancel in distances.':'kNN: the weighted or PCA coordinates used for distance. No AR/ELM post-attention scaling.'):'Final-fit model inputs after preparation, lag scaling, reduction/attention and model scaling. Sin/cos are included; the AR intercept is separate.'};
 }
 // Step-by-step view (Cyril, 2026-12-09): for every model, the real inputs after preparation on the rows t-5 ... t, their weights,
 // the model and its output. Nothing is computed before the panel is opened; the engine and the run results are not changed.
 const fmt=v=>(!Number.isFinite(v)?'':Math.abs(v)<1e-12?'0':Math.abs(v)>=1e4||(v!==0&&Math.abs(v)<1e-3)?v.toExponential(2):Math.abs(v)>=100?v.toFixed(1):v.toPrecision(4)).replace(/^-/,'−').replace('e-','e−');
 const lagName=l=>l==='zero padding'?null:l.replace(/^lag (\d+)( \(attention weighted\))?$/,(_,k,a)=>'y(t'+(k==='1'?'':'−'+(k-1))+')'+(a?' weighted':'')).replace(/^PCA component (\d+)$/,'PC$1').replace(/^(phase|weekday|year) (sine|cosine)$/,(_,c,f)=>(c==='weekday'?'week':c==='phase'?'day':c)+' '+(f==='sine'?'sin':'cos'));
 function build(E,r,id){
  if(E.MODELS[id]?.isFM)return {fm:true,name:E.MODELS[id].name,h:r.h.h,future:r.result.fmFuture,cfg:r.job.cfg}; // 2.0: own view, computed on request by the panel worker
  const m=r.h.models[id],h=r.h.h,job=r.h.models.fm?{...r.job,_fmH:new Set([r.h.h])}:r.job,cfg=job.cfg,FI=root.FrugalCastFormulaInputs||globalThis.FrugalCastFormulaInputs;
  const V=E.preparedView(Array.from(job.train),Array.from(job.test),cfg),raw=V.rawTrain.concat(V.rawTest),P=r.result.prep||{mean:0,sd:1},lambda=V.boxcox?.boxcoxLambda;
  const plainRef=E.MODELS[id]?.rawOnly&&cfg.prep==='profile',orig=(v,j)=>{const x=plainRef?v:v*P.sd+P.mean+(P.profile?P.profile[j%P.profile.length]:0);return lambda!=null?E.boxcox.inverse(x,lambda):x;};
  let spec;
  if(E.MODELS[id]?.isTree)spec=trees(E,job,m,h);
  else if(m.fitted?.row?.mu){const c=context(E,job,m,h,r.result.prep),w=m.fitted.w&&!m.fitted.layer&&c.kind!=='knn'?m.fitted.w:null,keep=[];
   c.labels.forEach((l,i)=>{if(lagName(l))keep.push(i);});const cache=new Map(),at=t=>{if(!cache.has(t)){if(cache.size>64)cache.clear();cache.set(t,c.at(t));}return cache.get(t);};
   spec={cols:keep.map(i=>({label:lagName(c.labels[i]),x:t=>at(t)[i],w:w?()=>w[i+1]:null})),constant:w?()=>w[0]:null,trainIssues:c.trainIssues,testIssues:c.testIssues,
    note:(c.kind==='knn'?'kNN: inputs standardised by the model itself, always; no weight (it averages the nearest learning rows).':m.fitted.layer?'ELM: each input is standardised by the model itself, always (mean 0, sd 1 over the learning rows), whatever Before modelling says; weight = mean path weight.':'AR: each input is standardised by the model itself, always (mean 0, sd 1 over the learning rows), whatever Before modelling says.')};
   if(w)spec.output=t=>{let v=w[0];const x=at(t);for(let i=0;i<x.length;i++)v+=w[i+1]*x[i];return v;};
   else if(m.fitted.layer&&m.fitted.fit?.beta&&m.fitted.layer.d===c.labels.length){ // ELM: mean path weight (Cyril, 2026-12-09)
    // input k -> neuron i -> output: IW(i,k) x beta(i) x sd; mean over the n neurons used. Structural, no fit, no data.
    const L=m.fitted.layer,F=m.fitted.fit,n=m.fitted.n,sd=F.sd??1,pw=keep.map(k=>{let q=0;for(let i=0;i<n;i++)q+=L.IW[i*L.d+k]*F.beta[i];return sd*q/n;});
    spec.cols.forEach((col,j)=>{col.w=()=>pw[j];});spec.pathWeights=pw;spec.weightLabel='mean path weight';
}
   if(!w){ // ELM, kNN: "how linear" (Cyril, 2026-12-09). Straight-line formula of the same inputs fitted by least squares to the
    // model's own test forecasts; R² = share of their variance it reproduces. 1 = the model acts like a linear one.
    const X=c.testIssues.map(t=>{const x=at(t);return [1,...keep.map(i=>x[i])];}),y=Array.from(m.pred),beta=E.lstsq(X,y,keep.length+1);
    const my=y.reduce((q,v)=>q+v,0)/y.length,sse=y.reduce((q,v,i)=>q+(v-X[i].reduce((a,x,j)=>a+x*beta[j],0))**2,0),sst=y.reduce((q,v)=>q+(v-my)**2,0);
    spec.r2=sst>0?1-sse/sst:1;spec.note+=' Linear? R² = '+spec.r2.toFixed(2)+' (1: acts like a linear model).';}}
  else{spec=FI&&FI.make(E,job,id,m,h);if(!spec)return null;}
  spec.name=E.MODELS[id].name;spec.forecast=(set,k,t)=>set==='test'?m.pred[k]:spec.output?orig(spec.output(t),t+h):NaN;spec.observed=t=>raw[t+h];spec.h=h;return spec;
 }
 function mount(host,E,getRun){
  if(!host)return;
  host.innerHTML='<summary>Inspect model inputs</summary><p class="hint">The inputs a model receives after preparation, their weights and its output, step by step. <a href="protocol#inspect-inputs" target="_blank" rel="noopener">How to read</a></p>'+
   '<div class="toolbar"><label>Model <select data-inspect="model"></select></label><div class="seg" role="radiogroup" aria-label="Series"><label><input type="radio" name="inspSet" value="learn"> Learning</label><label><input type="radio" name="inspSet" value="test" checked> Test</label></div>'+
   '<span class="tnav"><button class="btn sm" type="button" data-inspect="prev" aria-label="Previous time">◀</button><input type="range" data-inspect="t" min="0" value="0" aria-label="Time t"><button class="btn sm" type="button" data-inspect="next" aria-label="Next time">▶</button></span><span class="tval" data-inspect="tval"></span></div>'+
   '<p class="warn" data-inspect="stale" hidden>The settings changed since this Run: run again to see their inputs.</p><p class="hint" data-inspect="note"></p><p class="hint" data-inspect="path" hidden></p>'+
   '<div class="inspect-wrap"><button type="button" class="inspect-copy" data-inspect="copy" title="Copy all rows of this series (tab-separated)" aria-label="Copy all rows"><svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><rect x="8" y="8" width="12" height="13" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M16 8V5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h2" fill="none" stroke="currentColor" stroke-width="1.7"/></svg></button><div class="inspect-scroll"><table class="inspect-table" data-inspect="table"></table></div></div><div class="fm-inspect" data-inspect="fm" hidden></div><p role="status" class="hint" data-inspect="status"></p>';
  const el=k=>host.querySelector('[data-inspect="'+k+'"]'),set=()=>host.querySelector('input[name=inspSet]:checked').value;let snap=null,spec=null;
  const issues=()=>spec?(set()==='test'?spec.testIssues:spec.trainIssues):[];
  function refresh(){spec=null;const r=getRun();snap=r;el('stale').hidden=true;el('model').replaceChildren();el('table').replaceChildren();if(!r){el('status').textContent='Complete a Run first.';return;}
   for(const id of Object.keys(r.h.models).filter(id=>id!=='yours'))el('model').append(new Option(E.MODELS[id].name,id));choose();}
  function choose(){const r=getRun();if(!r||r.result!==snap?.result){refresh();return;}
   try{spec=build(E,r,el('model').value);}catch(e){spec=null;el('status').textContent='Inputs not available: '+e.message;}
   if(!spec?.path)el('path').hidden=true;
   if(!spec){el('table').replaceChildren();el('note').textContent='';if(!el('status').textContent.startsWith('Inputs'))el('status').textContent='Its fitted state is in Download JSON.';return;}
   if(spec.fm){fmSetup();return;}
   el('fm').hidden=true;host.querySelector('.inspect-wrap').hidden=false;
   el('note').textContent=spec.note;el('status').textContent='';const n=issues().length;el('t').max=String(Math.max(0,n-1));el('t').value=String(Math.floor(Math.max(0,n-1)/2));draw();}
  function draw(){el('path').hidden=!(spec&&spec.path);if(!spec||!host.open)return;if(spec.fm){fmDraw();return;}const I=issues(),k=+el('t').value,lo=Math.max(0,k-5),test=set()==='test';
   if(!I.length){el('table').replaceChildren();return;}
   el('tval').textContent='t = '+I[k].toLocaleString('en')+' · row '+(k+1).toLocaleString('en')+' / '+I.length.toLocaleString('en');
   if(spec.path)el('path').textContent=spec.path(I[k]);
   const cols=spec.cols,th=(t,c)=>{const e=document.createElement('th');e.textContent=t;if(c)e.className=c;return e;},td=(t,c)=>{const e=document.createElement('td');e.textContent=t;if(c)e.className=c;return e;};
   const head=document.createElement('tr');head.append(th('t'),...cols.map(c=>th(c.label)));if(spec.constant)head.append(th(spec.constLabel||'constant'));head.append(th('','model'),th('forecast ŷ(t+'+spec.h+')'),th('observed y(t+'+spec.h+')'));
   const wr=document.createElement('tr');wr.className='weights';const tk=I[k];wr.append(th(spec.weightLabel||'weight'),...cols.map(c=>td(!c.w?'—':spec.path?String(c.w(tk)):fmt(c.w(tk)))));if(spec.constant)wr.append(td('1'));wr.append(td(''),td(''),td(''));
   const body=document.createElement('tbody');
   for(let q=lo;q<=k;q++){const t=I[q],tr=document.createElement('tr');if(q===k)tr.className='now';tr.append(th(q===k?'t':'t−'+(k-q)));for(const c of cols){const w=c.w?c.w(t):1;tr.append(td(Number.isFinite(w)?fmt(c.x(t)):''));}
    if(spec.constant)tr.append(td(fmt(spec.constant(t))));
    if(q===lo){const mc=td('',' model');mc.rowSpan=k-lo+1;const pill=document.createElement('span');pill.className='pill';pill.textContent=spec.name;const ar=()=>Object.assign(document.createElement('div'),{className:'arrow',textContent:'→'});mc.append(ar());mc.append(pill,ar());tr.append(mc);}
    tr.append(td(fmt(spec.forecast(test?'test':'learn',q,t)),'out'),td(fmt(spec.observed(t)),'obs'));body.append(tr);}
   const thead=document.createElement('thead');thead.append(head,wr);el('table').replaceChildren(thead,body);}
  host.addEventListener('toggle',()=>{if(host.open)refresh();});el('model').onchange=choose;
  host.querySelectorAll('input[name=inspSet]').forEach(x=>x.onchange=()=>{if(spec&&spec.fm){fmDraw();return;}const n=issues().length;el('t').max=String(Math.max(0,n-1));el('t').value=String(Math.floor(Math.max(0,n-1)/2));draw();});
  el('t').oninput=draw;for(const [key,d] of [['prev',-1],['next',1]])el(key).onclick=()=>{el('t').value=String(Math.min(+el('t').max,Math.max(0,+el('t').value+d)));draw();};
  /* 2.0 (Cyril 2026-12-18): FrugalCast-FM. Test only (nothing is fitted on the learning series). For the forecast start t:
     what it reads (the 96 values divided by its scale), how it sums them up (the 160 inputs by group) and what it answers
     (chance that the value at t+h is below each level, with the median, the interval and what was observed). */
  const FM_GROUPS=[['Block means',24,'mean of each block of 4 values, oldest first'],['Block changes',24,'change from one block end to the next'],['Last 12 values',12,'the 12 most recent values'],
   ['Main cycles',8,'the two strongest cycles of the window: length, size, where we are in them'],['Similar past patterns',25,'what followed the past stretches that look like the last 6 values (24) and how spread the choice is (1)'],
   ['Similar recent patterns',25,'the same, favouring recent stretches'],['Roughness',2,'how jagged the curve is: whole window, last 24 values'],['Shape of the window',6,'spread, skewness, tails, minimum, maximum, share of near-zero values'],
   ['Dependence',3,'correlation with one step before and one cycle before, slope of the last 6 values'],['One cycle ago',25,'the values one main cycle earlier, for the next 24 steps (24), and the change over one cycle (1)'],
   ['Quantiles',5,'10, 25, 50, 75 and 90 % of the window'],['Last value',1,'the most recent value']];
  let fmReq=0;
  function fmSetup(){const f=spec.future;host.querySelector('.inspect-wrap').hidden=true;el('fm').hidden=false;
   if(!f||f.error){el('fm').innerHTML='';el('status').textContent='FrugalCast-FM: no forecast to inspect'+(f&&f.error?' ('+f.error+')':'')+'.';return;}
   const n=Math.max(1,f.tLast-spec.h-f.tFirst+1);el('t').max=String(n-1);el('t').value=String(Math.max(0,n-1));
   el('note').textContent='FrugalCast-FM: its weights are fixed (learned once on other series) and spread over 2,000 hidden units, so there is no simple weight per past value to show. Below, for one forecast start in the test series: what it reads, how it sums it up in 160 numbers, and what it answers for horizon '+spec.h+'. Computed on request with the same code and weights as the run.';
   el('status').textContent='';fmDraw();}
  function fmDraw(){const f=spec.future;if(!f||f.error)return;
   if(set()==='learn'){el('fm').innerHTML='<p class="hint">FrugalCast-FM is not fitted on the learning series: choose Test.</p>';return;}
   const t=f.tFirst+(+el('t').value),id=++fmReq,ask=root.FC_fmAsk;if(!ask)return;
   el('tval').textContent='forecast start '+(t-(f.gap?-1:f.ntr-1)).toLocaleString('en')+' of '+f.nTest.toLocaleString('en')+' test values · horizon '+spec.h;
   el('status').textContent='Computing…';
   ask({kind:'inspect',t,h:spec.h,levels:[spec.cfg.qlo,0.5,spec.cfg.qhi]}).then(o=>{if(id!==fmReq)return;el('status').textContent='';if(o.error){el('fm').innerHTML='<p class="warn">'+o.error+'</p>';return;}fmRender(o);});}
  function fmRender(o){const unit=(root.FC_unit&&root.FC_unit())||'',u=v=>fmt(v)+(unit?' '+unit:''),pc=a=>(100*a).toLocaleString('en',{maximumFractionDigits:2})+' %';
   let k=0;const rows=FM_GROUPS.map(([g,n,what])=>{const vals=o.inputs.slice(k,k+n);k+=n;return '<tr><th>'+g+' <small>('+n+')</small></th><td>'+what+'</td><td class="vals">'+vals.map(v=>fmt(v)).join(' · ')+'</td></tr>';}).join('');
   el('fm').innerHTML='<h4>1. What it reads</h4><p class="hint">The 96 values up to the forecast start, divided by its scale s = '+u(o.s)+' (so 1 means '+u(o.s)+')'+(o.s1>0?'. Solar series: s is never below 5 % of the highest values measured so far ('+u(o.s1)+').':'.')+'</p><canvas data-fm="win" height="170"></canvas>'+
    '<h4>2. How it sums it up: 160 numbers</h4><p class="hint">All computed on the values divided by s. They are the only thing the network sees.</p><div class="inspect-wrap"><table class="fm-groups"><thead><tr><th>Group</th><th>What it measures</th><th>Values</th></tr></thead><tbody>'+rows+'</tbody></table></div>'+
    '<h4>3. What it answers for t+'+o.h+'</h4><p class="hint">Chance that the value is below each level (101 levels from 0 to '+u(o.z[o.z.length-1])+'). Median '+u(o.q[1])+'; '+(o.mode==='symmetric'?'symmetric interval with nominal coverage '+pc(o.levels[2]-o.levels[0]):pc(o.levels[0])+'–'+pc(o.levels[2])+' interval')+' ['+u(o.q[0])+' ; '+u(o.q[2])+'], as in the scores; observed '+u(o.y)+(o.yFilled?' (filled by the gap filling, not measured)':'')+'.'+(o.night?' Night at t+'+o.h+': the scored forecast is 0.':'')+'</p><canvas data-fm="cdf" height="230"></canvas>';
   fmPlotWin(el('fm').querySelector('[data-fm=win]'),o);fmPlotCdf(el('fm').querySelector('[data-fm=cdf]'),o);}
  function fmCanvas(cv){const W=cv.clientWidth||600,H=+cv.getAttribute('height'),d=root.devicePixelRatio||1;cv.width=W*d;cv.height=H*d;cv.style.height=H+'px';const g=cv.getContext('2d');g.scale(d,d);g.font='12px system-ui,Segoe UI,sans-serif';return [g,W,H];}
  function fmAxes(g,x0,y0,pw,ph,lo,hi,lab){g.strokeStyle='#e3e8ee';g.fillStyle='#5b6b7c';g.textAlign='right';g.textBaseline='middle';for(let i=0;i<=4;i++){const v=lo+(hi-lo)*i/4,y=y0+ph-ph*i/4;g.beginPath();g.moveTo(x0,y);g.lineTo(x0+pw,y);g.stroke();g.fillText(lab(v),x0-6,y);}g.textAlign='left';g.textBaseline='alphabetic';}
  function fmPlotWin(cv,o){const [g,W,H]=fmCanvas(cv),x0=46,y0=10,pw=W-x0-10,ph=H-y0-26,n=o.window.length,xs=o.window.map(v=>v/o.s),hi=Math.max(1.05,...xs),X=i=>x0+pw*i/(n-1),Y=v=>y0+ph-ph*v/hi;
   fmAxes(g,x0,y0,pw,ph,0,hi,v=>v.toFixed(2));g.strokeStyle='#16283a';g.lineWidth=2;g.beginPath();xs.forEach((v,i)=>i?g.lineTo(X(i),Y(v)):g.moveTo(X(i),Y(v)));g.stroke();g.lineWidth=1;
   g.strokeStyle='#9aa9b8';g.setLineDash([3,3]);g.beginPath();g.moveTo(x0,Y(1));g.lineTo(x0+pw,Y(1));g.stroke();g.setLineDash([]);g.fillStyle='#5b6b7c';g.textAlign='center';g.fillText('t−95',X(0)+14,H-8);g.fillText('t (forecast start)',X(n-1)-40,H-8);g.textAlign='left';}
  function fmPlotCdf(cv,o){const [g,W,H]=fmCanvas(cv),x0=46,y0=12,pw=W-x0-14,ph=H-y0-30,top=Math.max(o.z[o.z.length-1]*0.4,o.q[2]*1.3,(o.y||0)*1.2,1e-9),zmax=Math.min(o.z[o.z.length-1],top),X=v=>x0+pw*Math.min(v,zmax)/zmax,Y=p=>y0+ph-ph*p;
   fmAxes(g,x0,y0,pw,ph,0,1,v=>Math.round(100*v)+' %');g.fillStyle='rgba(106,61,154,.15)';g.fillRect(X(o.q[0]),y0,Math.max(1,X(o.q[2])-X(o.q[0])),ph);
   g.strokeStyle='#6a3d9a';g.lineWidth=2;g.beginPath();g.moveTo(X(0),Y(0));o.z.forEach((z,i)=>{if(z>zmax)return;if(i)g.lineTo(X(z),Y(o.F[i-1]));g.lineTo(X(z),Y(o.F[i]));});g.lineTo(X(zmax),Y(o.F[o.z.findIndex(z=>z>=zmax)]??1));g.stroke();g.lineWidth=1;
   const vl=(v,c,dash)=>{g.strokeStyle=c;g.setLineDash(dash);g.beginPath();g.moveTo(X(v),y0);g.lineTo(X(v),y0+ph);g.stroke();g.setLineDash([]);};vl(o.q[1],'#6a3d9a',[4,3]);if(Number.isFinite(o.y))vl(o.y,'#16283a',[]);
   g.fillStyle='#5b6b7c';g.textAlign='center';for(let i=0;i<=4;i++)g.fillText(fmt(zmax*i/4),X(zmax*i/4),H-8);g.textAlign='left';
   g.fillStyle='#6a3d9a';g.fillText('median',X(o.q[1])+4,y0+12);if(Number.isFinite(o.y)){g.fillStyle='#16283a';g.fillText('observed',X(o.y)+4,y0+28);}}
  el('copy').onclick=async()=>{if(!spec)return;const I=issues(),test=set()==='test',tab=String.fromCharCode(9),rows=[['t',...spec.cols.map(c=>c.label),...(spec.constant?[spec.constLabel||'constant']:[]),'forecast','observed'].join(tab)];
   I.forEach((t,q)=>rows.push([t,...spec.cols.map(c=>{const w=c.w?c.w(t):1;return Number.isFinite(w)?c.x(t):'';}),...(spec.constant?[spec.constant(t)]:[]),spec.forecast(test?'test':'learn',q,t),spec.observed(t)].join(tab)));
   try{await navigator.clipboard.writeText(rows.join(String.fromCharCode(10)));el('status').textContent=I.length.toLocaleString('en')+' rows copied.';}catch{el('status').textContent='The browser did not allow copying.';}};
  // settings changed after the Run: say it, the table keeps the inputs of that Run
  document.addEventListener('change',e=>{if(snap&&!host.contains(e.target)&&e.target.closest?.('main'))el('stale').hidden=false;});
  return {invalidate(){if(host.open)refresh();else{snap=null;spec=null;}}};
 }
 const api={context,mount,build};if(typeof module==='object'&&module.exports)module.exports=api;else root.FrugalCastInspector=api;
})(typeof self!=='undefined'?self:this);
