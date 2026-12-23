/* FrugalCast 1.9.0 (Cyril, 2026-12-09): the inputs and weights of every model at an issue time t, for the step-by-step view.
   Each column is a real input after preparation (and scaling, reduction or attention when the model uses them); `w(t)` is its
   weight at t when the model has one, `c(t)` a constant term. For the linear models, constant + sum of weight x input gives the
   model output in prepared units; the test (qa: inspect-formula test) checks it against the engine's own forecasts.
   AR, kNN and ELM columns come from inspect-inputs.js context() (checked against the engine row builder). Engine unchanged. */
(function(root){'use strict';
 const cyc=(T,t,h)=>t+h-T*Math.ceil(h/T),sub=n=>n===0?'t':'t−'+n;
 function series(E,job){const V=E.preparedView(Array.from(job.train),Array.from(job.test),job.cfg);return {V,S:V.train.concat(V.test),Ntr:V.train.length};}
 function gate(E,values,scale){const a=E.nwWeights(values.map(v=>v/scale),1),L=values.length;if(a.every(x=>x===a[0]))return values.slice();return values.map((v,j)=>v*Math.sqrt(L*a[j]));}
 function make(E,job,id,m,h){
  const cfg=job.cfg,T=cfg.T,st=m.fitted||{},{S:prepared,Ntr}=series(E,job);
  // the references (persistence, climatology) stay on the plain series when the mean profile is removed, as in the engine
  const plain=E.MODELS[id]?.rawOnly&&cfg.prep==='profile',S=plain?series(E,{...job,cfg:{...cfg,prep:'none'}}).S:prepared,N=S.length;
  const cols=[];let constant=null,constLabel=null,note='',linear=true;
  const col=(label,x,w)=>cols.push({label,x,w:typeof w==='function'?w:(w==null?null:()=>w)});
  switch(id){
   case 'persistence':col('y(t)',t=>S[t],1);note='The last value.';break;
   case 'cyclic':col('y(t+h−kT)',t=>S[cyc(T,t,h)],1);note='The same phase in the last known cycle.';break;
   case 'climatology':constant=()=>st.m;note='No input: a constant, the mean of the learning targets.';break;
   case 'cycleclim':col('profile(t+h)',t=>st.c[(t+h)%T],1);note='The mean of the target phase over the learning data.';break;
   case 'cliper':col('y(t)',t=>S[t],st.rho);constant=()=>(1-st.rho)*st.m;note='ρ y(t) + (1 − ρ) mean.';break;
   case 'blendcorr':col('y(t)',t=>S[t],t=>1-st.lam[t%T]);col('y(t+h−kT)',t=>S[cyc(T,t,h)],t=>st.lam[t%T]);note='λ of the issue phase on the last cycle, 1 − λ on y(t).';break;
   case 'blendls':col('y(t)',t=>S[t],t=>st.lam[(t+h)%T]);col('y(t+h−kT)',t=>S[cyc(T,t,h)],t=>1-st.lam[(t+h)%T]);note='λ of the target phase on y(t), 1 − λ on the last cycle.';break;
   case 'gap':col('y(t)',t=>S[t],1);col('profile(t+h)',t=>st.c[(t+h)%T],1);col('profile(t)',t=>st.c[t%T],-1);note='y(t) moved by the change of the mean profile.';break;
   case 'es':for(let i=0;i<st.mx;i++)col('y('+sub(i)+')',t=>t-i>=0?S[t-i]:st.kb,st.rho*(1-st.rho)**i);constant=()=>st.kb*(1-st.rho)**st.mx;note='Exponential weights ρ(1 − ρ)^i over '+st.mx+' values.';break;
   case 'artu':col('y(t)',t=>S[t],st.Su);col('y(t−h)',t=>t-h>=0?S[t-h]:st.kb,-st.P);note='No constant: centred only by Before modelling (default: Centre and scale it).';break;
   case 'theta':{const cs=new Float64Array(N+1);for(let i=0;i<N;i++)cs[i+1]=cs[i]+S[i];const trend=t=>{const a=Math.max(0,t-T+1);return (cs[t+1]-cs[a])/(t+1-a);};
    col('y(t)',t=>S[t],st.th);col('trend(t)',trend,-(st.th-1));col('profile(t+h)',t=>st.prof[(t+h)%T],1);note='Trend = mean of the last period.';break;}
   case 'holtwinters':{ // the recursion of the engine (holtWinters), replayed on the same series with the fitted constants
    const a=st.a,b=st.b,g=st.g;let m1=0,m2=0;for(let i=0;i<T;i++){m1+=S[i];m2+=S[T+i];}m1/=T;m2/=T;
    const level0=m1,trend0=(m2-m1)/T,seas=new Float64Array(T);for(let i=0;i<T;i++)seas[i]=S[i]-level0;let maxS=-Infinity;for(let i=0;i<Ntr;i++)maxS=Math.max(maxS,S[i]);
    const Lv=new Float64Array(N).fill(NaN),Bv=new Float64Array(N).fill(NaN),Sv=new Float64Array(N).fill(NaN);let L=level0,B=trend0;
    for(let t=T;t<N;t++){const Lp=L,Bp=B;L=a*(S[t]-seas[t%T])+(1-a)*(Lp+Bp);B=b*(L-Lp)+(1-b)*Bp;seas[t%T]=g*(S[t]-L)+(1-g)*seas[t%T];if(Math.abs(L)>5*maxS)L=Lp;if(Math.abs(B)>Math.abs(level0/T))B=Bp;Lv[t]=L;Bv[t]=B;Sv[t]=seas[(t+h)%T];}
    col('level(t)',t=>t<T?S[t]:Lv[t],1);col('trend(t)',t=>t<T?0:Bv[t],h);col('season(t+h)',t=>t<T?0:Sv[t],1);note='States updated with each new value (α = '+a+', β = '+b+', γ = '+g+').';break;}
   case 'par':{if(cfg.annual&&cfg.gap){linear=false;note='PAR with the average year on a later test: its states are in Download JSON.';break;}
    const Y=365*T,tmy=t=>st.annualProfile?st.annualProfile[t%Y]:0,w=t=>S[t]-tmy(t),pmax=Math.max(1,...st.orders),q=t=>st.orders[(t+h)%T];
    const feat=t=>{const v=Array.from({length:q(t)},(_,i)=>w(t-i));return st.attention?gate(E,v,st.attentionScale):v;};
    for(let i=0;i<pmax;i++)col((st.annualProfile?'w(':'y(')+sub(i)+')'+(st.attention?' weighted':''),t=>i<q(t)?feat(t)[i]:NaN,t=>i<q(t)?st.W[(t+h)%T][i]:NaN);
    if(st.annualProfile)constant=t=>tmy(t+h);note='One AR per target phase: the weights are those of the phase of t; blank: lag not used at that phase.'+(st.annualProfile?' w = y − average year.':'');break;}
   case 'arma':{const per=T>=2?T:1,w=new Float64Array(N);for(let j=0;j<N;j++)w[j]=S[j]-st.sea[j%per];const al=st.longAR,mm=st.hrOrder,z=new Float64Array(N);
    for(let j=mm;j<N;j++){let s=w[j];for(let i=0;i<mm;i++)s-=al[i]*w[j-1-i];z[j]=s;}
    const lags=st.selectedLags||st.phi.map((_,i)=>i+1),feat=t=>{const v=lags.map(l=>w[t+1-l]);return st.attention?gate(E,v,st.attentionScale):v;};
    lags.forEach((l,i)=>col('w('+sub(l-1)+')'+(st.attention?' weighted':''),t=>feat(t)[i],st.phi[l-1]));col('z(t)',t=>z[t],st.signTheta);constant=t=>st.sea[(t+h)%per];
    note='w = y − phase mean; z = innovation (residual of AR('+mm+') on w).';break;}
   case 'complexar':{const s=st.s,tau=st.tau,d=new Float64Array(N),sg=new Float64Array(N);for(let i=1;i<N;i++)d[i]=(S[i]-S[i-1])/s;let a1=0,a2=0;
    for(let i=1;i<N;i++){a1+=d[i];a2+=d[i]*d[i];if(i>tau){a1-=d[i-tau];a2-=d[i-tau]**2;}const n=Math.min(i,tau);sg[i]=n>1?Math.sqrt(Math.max(0,(a2-a1*a1/n)/(n-1))):0;}
    const R=st.complexRow;let feat,k;
    if(R){k=R.k;feat=t=>{let re=R.lags.map(l=>S[t-l+1]/s),im=R.lags.map(l=>sg[t-l+1]);if(R.P){re=re.map((v,j)=>(v-R.mur[j])/R.sd[j]);im=im.map((v,j)=>v/R.sd[j]);re=R.P.map(v=>v.reduce((q,w,j)=>q+w*re[j],0));im=R.P.map(v=>v.reduce((q,w,j)=>q+w*im[j],0));}return {r:re,i:im};};}
    else{k=st.p;feat=t=>{const r=Array.from({length:k},(_,j)=>S[t-j]/s),im=Array.from({length:k},(_,j)=>sg[t-j]);if(st.attention){const a=E.nwWeights(r,1),u=a.every(v=>v===a[0]);for(let j=0;j<k;j++){const f=u?1:Math.sqrt(k*a[j]);r[j]*=f;im[j]*=f;}}return {r,i:im};};}
    const nm=j=>R?(R.P?'PC'+(j+1):'lag '+R.lags[j]):sub(j);
    for(let j=0;j<k;j++)col('Re '+nm(j),t=>feat(t).r[j],st.c.r[j]*s);for(let j=0;j<k;j++)col('Im '+nm(j),t=>feat(t).i[j],-st.c.i[j]*s);
    if(st.targetMean)constant=()=>st.targetMean*s;note='z = y/s + jσ (σ = volatility); forecast = s·Re Σ c z.';break;}
   default:return null;
  }
  const output=linear?t=>{let v=constant?constant(t):0;for(const c of cols){const w=c.w(t),x=c.x(t);if(Number.isFinite(w))v+=w*x;}return v;}:null;
  const smp=E.samples({Ntr,N,T,cfg,fmH:job._fmH||null},h); // 2.0: same targets as the run when FrugalCast-FM took part
  return {cols,constant,constLabel,output,note,trainIssues:smp.tr,testIssues:smp.te,Ntr,kind:'formula'};
 }
 const api={make,cyc,gate};if(typeof module==='object'&&module.exports)module.exports=api;else root.FrugalCastFormulaInputs=api;
})(typeof self!=='undefined'?self:this);
