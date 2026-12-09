/* Inspect model inputs: the real inputs, weights and output of every model, step by step. Engine unchanged. */
(function(root){'use strict';
 function context(E,job,m,h,prep){
  const state=m.fitted,row=state?.row;if(!row?.mu)throw Error('This model has no common lag-input vector. Its fitted states remain in Download JSON.');
  const cfg=job.cfg,V=E.preparedView(Array.from(job.train),Array.from(job.test),cfg),S=V.train.concat(V.test),Ntr=V.train.length,L=row.mu.length;
  const lags=row.lags||Array.from({length:L},(_,i)=>L-i),K=row.P?row.k:L,isELM=!!state.layer,knn=state.strategy==='direct-knn';
  const labels=(row.P?Array.from({length:K},(_,i)=>'PCA component '+(i+1)):lags.map(k=>'lag '+k+(row.attention?' (attention weighted)':'')));
  if(isELM&&K<L)labels.push(...Array.from({length:L-K},()=> 'zero padding'));
  if(cfg.T>=2&&cfg.hourly!==false)labels.push('phase sine','phase cosine');
  if(cfg.T>=2&&cfg.weekly)labels.push('weekday sine','weekday cosine');
  if(cfg.T>=2&&cfg.annual)labels.push('year sine','year cosine');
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
   let q=t+h;if(cfg.gap&&q>=Ntr)q-=Ntr;
   const T=cfg.T,sh=Number.isInteger(cfg.dayShift)&&cfg.dayShift>0&&cfg.dayShift<T?cfg.dayShift:0;
   const clock=a=>r.push(Math.sin(a),Math.cos(a));
   if(T>=2&&cfg.hourly!==false)clock(2*Math.PI*(q%T)/T);
   if(T>=2&&cfg.weekly)clock(2*Math.PI*(Math.floor((q+sh)/T)%7)/7);
   if(T>=2&&cfg.annual)clock(2*Math.PI*(Math.floor((q+sh)/T)%365)/365);
   if(raw)for(let j=0;j<lags.length;j++){const k=t-lags[j]+1;r[j]=(raw[k]-(prep?.profile?prep.profile[k%prep.profile.length]:0))/state.distanceScale[j];}
   if(r.length!==labels.length||r.some(v=>!Number.isFinite(v)))throw Error('The saved input state does not match these data. Run again before inspection.');
   return r;
  }
  const smp=E.samples({Ntr,N:S.length,T:cfg.T,cfg},h);
  return {at,labels,views,trainIssues:smp.tr,testIssues:smp.te,Ntr,kind:knn?'knn':'normal',note:knn?(state.useDifference?'kNN: actual distance coordinates divided by their fit scales. Differences are normalised; column means cancel in distances.':'kNN: the weighted or PCA coordinates used for distance. No AR/ELM post-attention scaling.'):'Final-fit model inputs after preparation, lag scaling, reduction/attention and model scaling. Sin/cos are included; the AR intercept is separate.'};
 }
 // Step-by-step view (Cyril, 2026-12-09): for every model, the real inputs after preparation on the rows t-5 ... t, their weights,
 // the model and its output. Nothing is computed before the panel is opened; the engine and the run results are not changed.
 const fmt=v=>(!Number.isFinite(v)?'':Math.abs(v)<1e-12?'0':Math.abs(v)>=1e4||(v!==0&&Math.abs(v)<1e-3)?v.toExponential(2):Math.abs(v)>=100?v.toFixed(1):v.toPrecision(4)).replace(/^-/,'−').replace('e-','e−');
 const lagName=l=>l==='zero padding'?null:l.replace(/^lag (\d+)( \(attention weighted\))?$/,(_,k,a)=>'y(t'+(k==='1'?'':'−'+(k-1))+')'+(a?' weighted':'')).replace(/^PCA component (\d+)$/,'PC$1').replace(/^(phase|weekday|year) (sine|cosine)$/,(_,c,f)=>(c==='weekday'?'week':c==='phase'?'day':c)+' '+(f==='sine'?'sin':'cos'));
 function build(E,r,id){
  const m=r.h.models[id],h=r.h.h,job=r.job,cfg=job.cfg,FI=root.FrugalCastFormulaInputs||globalThis.FrugalCastFormulaInputs;
  const V=E.preparedView(Array.from(job.train),Array.from(job.test),cfg),raw=V.rawTrain.concat(V.rawTest),P=r.result.prep||{mean:0,sd:1},lambda=V.boxcox?.boxcoxLambda;
  const plainRef=E.MODELS[id]?.rawOnly&&cfg.prep==='profile',orig=(v,j)=>{const x=plainRef?v:v*P.sd+P.mean+(P.profile?P.profile[j%P.profile.length]:0);return lambda!=null?E.boxcox.inverse(x,lambda):x;};
  let spec;
  if(m.fitted?.row?.mu){const c=context(E,job,m,h,r.result.prep),w=m.fitted.w&&!m.fitted.layer&&c.kind!=='knn'?m.fitted.w:null,keep=[];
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
   '<p class="warn" data-inspect="stale" hidden>The settings changed since this Run: run again to see their inputs.</p><p class="hint" data-inspect="note"></p>'+
   '<div class="inspect-wrap"><button type="button" class="inspect-copy" data-inspect="copy" title="Copy all rows of this series (tab-separated)" aria-label="Copy all rows"><svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><rect x="8" y="8" width="12" height="13" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M16 8V5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h2" fill="none" stroke="currentColor" stroke-width="1.7"/></svg></button><div class="inspect-scroll"><table class="inspect-table" data-inspect="table"></table></div></div><p role="status" class="hint" data-inspect="status"></p>';
  const el=k=>host.querySelector('[data-inspect="'+k+'"]'),set=()=>host.querySelector('input[name=inspSet]:checked').value;let snap=null,spec=null;
  const issues=()=>spec?(set()==='test'?spec.testIssues:spec.trainIssues):[];
  function refresh(){spec=null;const r=getRun();snap=r;el('stale').hidden=true;el('model').replaceChildren();el('table').replaceChildren();if(!r){el('status').textContent='Complete a Run first.';return;}
   for(const id of Object.keys(r.h.models))el('model').append(new Option(E.MODELS[id].name,id));choose();}
  function choose(){const r=getRun();if(!r||r.result!==snap?.result){refresh();return;}
   try{spec=build(E,r,el('model').value);}catch(e){spec=null;el('status').textContent='Inputs not available: '+e.message;}
   if(!spec){el('table').replaceChildren();el('note').textContent='';if(!el('status').textContent.startsWith('Inputs'))el('status').textContent='Its fitted state is in Download JSON.';return;}
   el('note').textContent=spec.note;el('status').textContent='';const n=issues().length;el('t').max=String(Math.max(0,n-1));el('t').value=String(Math.floor(Math.max(0,n-1)/2));draw();}
  function draw(){if(!spec||!host.open)return;const I=issues(),k=+el('t').value,lo=Math.max(0,k-5),test=set()==='test';
   if(!I.length){el('table').replaceChildren();return;}
   el('tval').textContent='t = '+I[k].toLocaleString('en')+' · row '+(k+1).toLocaleString('en')+' / '+I.length.toLocaleString('en');
   const cols=spec.cols,th=(t,c)=>{const e=document.createElement('th');e.textContent=t;if(c)e.className=c;return e;},td=(t,c)=>{const e=document.createElement('td');e.textContent=t;if(c)e.className=c;return e;};
   const head=document.createElement('tr');head.append(th('t'),...cols.map(c=>th(c.label)));if(spec.constant)head.append(th(spec.constLabel||'constant'));head.append(th('','model'),th('forecast ŷ(t+'+spec.h+')'),th('observed y(t+'+spec.h+')'));
   const wr=document.createElement('tr');wr.className='weights';const tk=I[k];wr.append(th(spec.weightLabel||'weight'),...cols.map(c=>td(c.w?fmt(c.w(tk)):'—')));if(spec.constant)wr.append(td('1'));wr.append(td(''),td(''),td(''));
   const body=document.createElement('tbody');
   for(let q=lo;q<=k;q++){const t=I[q],tr=document.createElement('tr');if(q===k)tr.className='now';tr.append(th(q===k?'t':'t−'+(k-q)));for(const c of cols){const w=c.w?c.w(t):1;tr.append(td(Number.isFinite(w)?fmt(c.x(t)):''));}
    if(spec.constant)tr.append(td(fmt(spec.constant(t))));
    if(q===lo){const mc=td('',' model');mc.rowSpan=k-lo+1;const pill=document.createElement('span');pill.className='pill';pill.textContent=spec.name;const ar=()=>Object.assign(document.createElement('div'),{className:'arrow',textContent:'→'});mc.append(ar());mc.append(pill,ar());tr.append(mc);}
    tr.append(td(fmt(spec.forecast(test?'test':'learn',q,t)),'out'),td(fmt(spec.observed(t)),'obs'));body.append(tr);}
   const thead=document.createElement('thead');thead.append(head,wr);el('table').replaceChildren(thead,body);}
  host.addEventListener('toggle',()=>{if(host.open)refresh();});el('model').onchange=choose;
  host.querySelectorAll('input[name=inspSet]').forEach(x=>x.onchange=()=>{const n=issues().length;el('t').max=String(Math.max(0,n-1));el('t').value=String(Math.floor(Math.max(0,n-1)/2));draw();});
  el('t').oninput=draw;for(const [key,d] of [['prev',-1],['next',1]])el(key).onclick=()=>{el('t').value=String(Math.min(+el('t').max,Math.max(0,+el('t').value+d)));draw();};
  el('copy').onclick=async()=>{if(!spec)return;const I=issues(),test=set()==='test',tab=String.fromCharCode(9),rows=[['t',...spec.cols.map(c=>c.label),...(spec.constant?[spec.constLabel||'constant']:[]),'forecast','observed'].join(tab)];
   I.forEach((t,q)=>rows.push([t,...spec.cols.map(c=>{const w=c.w?c.w(t):1;return Number.isFinite(w)?c.x(t):'';}),...(spec.constant?[spec.constant(t)]:[]),spec.forecast(test?'test':'learn',q,t),spec.observed(t)].join(tab)));
   try{await navigator.clipboard.writeText(rows.join(String.fromCharCode(10)));el('status').textContent=I.length.toLocaleString('en')+' rows copied.';}catch{el('status').textContent='The browser did not allow copying.';}};
  // settings changed after the Run: say it, the table keeps the inputs of that Run
  document.addEventListener('change',e=>{if(snap&&!host.contains(e.target)&&e.target.closest?.('main'))el('stale').hidden=false;});
  return {invalidate(){if(host.open)refresh();else{snap=null;spec=null;}}};
 }
 const api={context,mount,build};if(typeof module==='object'&&module.exports)module.exports=api;else root.FrugalCastInspector=api;
})(typeof self!=='undefined'?self:this);
