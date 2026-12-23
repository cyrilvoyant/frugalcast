/* Descriptive plot summaries. Forecasts, calibration and engine scores are not changed. */
(function(root){'use strict';
  const mean=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:null;
  const quantile=(a,p)=>{const j=(a.length-1)*p,i=Math.floor(j);return a[i]+(a[Math.ceil(j)]-a[i])*(j-i);};
  const scored=h=>h.scored||h.y.map((_,i)=>i);
  // QQ on the scored TEST errors e = forecast - observation, standardised by their mean and sample SD,
  // the same errors as the Jarque-Bera test (Cyril and Codex, 2026-12-04). Quantiles k = 1, 3, ..., 99 %.
  const engineProbit=()=>(root.PredEngine||(typeof require==='function'?require('./engine.js'):{})).probit;
  function testQQ(h,id){
    const m=h.models[id],e=scored(h).map(i=>m.pred[i]-h.y[i]).filter(Number.isFinite).sort((a,b)=>a-b),n=e.length;
    if(n<3)return [];
    const mu=mean(e),sd=Math.sqrt(e.reduce((s,v)=>s+(v-mu)*(v-mu),0)/(n-1));
    if(!(sd>0))return [];
    const probit=engineProbit(),out=[];
    for(let k=1;k<=99;k+=2)out.push([probit(k/100),(quantile(e,k/100)-mu)/sd]);
    return out;
  }
  function metric(h,id,kind){
    const m=h.models[id],finite=a=>a.filter(Number.isFinite);
    if(kind==='rel')return mean((m.qq?.calib||[]).filter(p=>p.every(Number.isFinite)).map(([x,y])=>Math.abs(y-x)));
    if(kind==='qq')return mean(testQQ(h,id).filter(([x,y])=>Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x)>=1.5).map(([x,y])=>Math.abs(y-x)));
    if(kind==='pit'){const a=finite(m.qq?.pit||[]);return a.length===10?mean(a.map(v=>Math.abs(v-.1))):null;}
    // 1.7.1 (Cyril, 2026-12-04): error density = smallest |nMBE|, violin = nMAE.
    if(kind==='hist'){const v=m.score?.nmbe;return Number.isFinite(v)?Math.abs(v):null;}
    const key={fan:'crps',sc:'nrmse',violin:'nmae'}[kind],v=m.score?.[key];return Number.isFinite(v)?v:null;
  }
  function ranking(h,ids,kind){
    const values=ids.map(id=>({id,value:metric(h,id,kind)})).filter(r=>r.value!==null&&Number.isFinite(r.value));
    if(!values.length)return {ids:[],value:null};
    const value=Math.min(...values.map(r=>r.value)),epsilon=1e-12*Math.max(1,Math.abs(value));
    return {ids:values.filter(r=>Math.abs(r.value-value)<=epsilon).map(r=>r.id),value};
  }
  function bias(h,ids,cfg){
    return ids.flatMap(id=>{
      const m=h.models[id],v=m.score?.nmbe;if(!Number.isFinite(v)||Math.abs(v)<=.05)return [];
      const noPCA=cfg.inputSelection?.method!=='pca'&&!cfg.pca&&!m.fitted?.complexRow?.P;
      const suggest=cfg.prep==='none'&&((id==='par'&&!cfg.annual)||(id==='complexar'&&noPCA));
      return [{id,nmbe:v,suggest}];
    });
  }
  // abs (1.7.1, Cyril 2026-12-04): absolute errors for the violin; Gaussian KDE reflected at 0 so no mass falls below 0.
  function errorDistributions(h,ids,D,abs=false){
    const idx=scored(h),items=ids.map(id=>{
      const errors=idx.map(i=>{const e=h.models[id].pred[i]-h.y[i];return abs?Math.abs(e):e;}),values=errors.filter(Number.isFinite);
      const moments=D.moments(values),sorted=values.slice().sort((a,b)=>a-b),constant=!!values.length&&sorted[0]===sorted.at(-1);
      return {id,values,sorted,n:values.length,excluded:errors.length-values.length,mean:moments.mean,constant,bandwidth:constant?null:D.bandwidth(values),density:null};
    });
    const all=items.flatMap(r=>r.values).sort((a,b)=>a-b);
    if(!all.length)return {items,grid:[],lo:-1,hi:1,peak:1,reason:'No finite scored errors.'};
    let lo=Math.min(0,quantile(all,.005)),hi=Math.max(0,quantile(all,.995)),widest=0;
    for(const r of items){if(Number.isFinite(r.mean)){lo=Math.min(lo,r.mean);hi=Math.max(hi,r.mean);}if(Number.isFinite(r.bandwidth))widest=Math.max(widest,r.bandwidth);}
    if(hi===lo){const p=Math.max(1,Math.abs(lo)*.1);lo-=p;hi+=p;}else {lo-=3*widest;hi+=3*widest;}
    if(abs)lo=0;
    if(!Number.isFinite(lo)||!Number.isFinite(hi)||!Number.isFinite(hi-lo)||!(hi>lo))return {items,grid:[],lo:-1,hi:1,peak:1,reason:'The error range is too wide to draw.'};
    const grid=Array.from({length:240},(_,i)=>lo+(hi-lo)*i/239);let peak=0;
    if(!(grid.at(-1)>grid[0]))return {items,grid:[],lo:-1,hi:1,peak:1,reason:'The error scale is too small to draw.'};
    for(const r of items){
      if(r.constant||r.n<2)continue;
      if(!(r.bandwidth>0&&Number.isFinite(r.bandwidth))){r.reason='Density unavailable at this value scale.';continue;}
      let f=D.kde(r.values,grid,r.bandwidth);
      if(abs){const g=D.kde(r.values,grid.map(x=>-x),r.bandwidth);f=f.map((v,i)=>v+g[i]);}
      if(!f.every(Number.isFinite)){r.reason='Density unavailable at this value scale.';continue;}
      r.density=f;for(const v of f)peak=Math.max(peak,v);
    }
    return {items,grid,lo,hi,peak:peak||1,reason:null};
  }
  function paired(h,ids,E){
    const idx=E.spacedTargets(scored(h),h.h),err=id=>idx.map(i=>h.y[i]-h.models[id].pred[i]),out=[];
    for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++){
      const a=ids[i],b=ids[j],w=E.wilcoxon(err(a),err(b));
      out.push({a,b,p:w.p,n:w.n,zeros:w.zeros,significant:Number.isFinite(w.p)&&w.p<.05,better:w.better==='a'?a:w.better==='b'?b:null});
    }
    return {targets:idx.length,pairs:out};
  }
  // Rounded tick values inside the existing plotting range. Plot coordinates are unchanged.
  function niceTicks(lo,hi,n=4){
    if(!Number.isFinite(lo)||!Number.isFinite(hi)||hi<lo||!Number.isFinite(hi-lo))return [];
    if(lo===hi)return [lo===0?0:lo];
    const raw=(hi-lo)/Math.max(1,n),scale=10**Math.floor(Math.log10(raw));
    if(!(scale>0&&Number.isFinite(scale)))return [...new Set([lo,...(lo<0&&hi>0?[0]:[]),hi])];
    const fraction=raw/scale,factor=[1,2,2.5,5,10].find(v=>v>=fraction*(1-1e-12)),step=factor*scale;
    if(!(step>0&&Number.isFinite(step)))return [];
    const first=Math.ceil(lo/step-1e-12),last=Math.floor(hi/step+1e-12),out=[];
    for(let k=0;k<32&&first+k<=last;k++){
      const v=+(step*(first+k)).toPrecision(14);
      if(Number.isFinite(v)&&v>=lo&&v<=hi&&!out.includes(v))out.push(v===0?0:v);
    }
    if(lo<=0&&hi>=0&&!out.includes(0))out.push(0);
    return out.sort((a,b)=>a-b);
  }
  function tickLabel(v){
    if(!Number.isFinite(v))return 'unavailable';if(v===0)return '0';
    const a=Math.abs(v),x=+v.toPrecision(12);
    return a>=1e4&&a<1e9?x.toLocaleString('en',{maximumSignificantDigits:12}):String(x);
  }
  const SHORT_NAMES={yours:'Yours',fm:'FC-FM',persistence:'Persist.',cyclic:'Cyclic pers.',climatology:'CLIM',cycleclim:'Cyclic CLIM',cliper:'CLIPER',blendcorr:'BLEND corr',blendls:'BLEND LS',gap:'Smart pers.',es:'ES',artu:'ARTU',ar:'AR',arma:'ARMA',par:'PAR-BIC',complexar:'Complex AR',knn:'kNN',cart:'CART',gb:'GB',holtwinters:'Holt-Winters',theta:'Theta',elm:'ELM ridge',elmols:'ELM LS',elmrr:'Robust ELM',elmtik:'Tikhonov ELM',elmen:'Elastic ELM',elmmae:'ELM MAE',elml3:'ELM L3',elmlp:'ELM Lp',elmhuber:'ELM Huber',elmm:'Welsch ELM',elmlogmse:'ELM log-MSE',elmboxcox:'ELM Box-Cox',elmglm:'ELM Gamma',elmcorr:'Corr ELM'};
  const shortName=id=>SHORT_NAMES[id]||id;

  const api={testQQ,metric,ranking,bias,errorDistributions,paired,niceTicks,tickLabel,shortName};
  if(typeof module==='object'&&module.exports)module.exports=api;else root.FrugalCastPlotDiagnostics=api;
})(typeof self!=='undefined'?self:this);
