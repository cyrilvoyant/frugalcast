(function(root){'use strict';
 const lanczos=[.99999999999980993,676.5203681218851,-1259.1392167224028,771.32342877765313,-176.61502916214059,12.507343278686905,-.13857109526572012,9.9843695780195716e-6,1.5056327351493116e-7];
 function logGamma(z){if(z<.5)return Math.log(Math.PI)-Math.log(Math.sin(Math.PI*z))-logGamma(1-z);z--;let x=lanczos[0];for(let i=1;i<lanczos.length;i++)x+=lanczos[i]/(z+i);const t=z+7.5;return .5*Math.log(2*Math.PI)+(z+.5)*Math.log(t)-t+Math.log(x);}
 function gammaQ(a,x){if(!(a>0)||x<0)return null;if(x===0)return 1;const factor=Math.exp(-x+a*Math.log(x)-logGamma(a)),tiny=1e-300;
  if(x<a+1){let sum=1/a,term=sum,ap=a;for(let n=1;n<10000;n++){ap++;term*=x/ap;sum+=term;if(Math.abs(term)<Math.abs(sum)*1e-15)return Math.max(0,Math.min(1,1-sum*factor));}}
  else{let b=x+1-a,c=1/tiny,d=1/b,h=d;for(let i=1;i<10000;i++){const an=-i*(i-a);b+=2;d=an*d+b;if(Math.abs(d)<tiny)d=tiny;c=b+an/c;if(Math.abs(c)<tiny)c=tiny;d=1/d;const delta=d*c;h*=delta;if(Math.abs(delta-1)<1e-15)return Math.max(0,Math.min(1,factor*h));}}
  return null;
 }
 function betaCF(a,b,x){let qab=a+b,qap=a+1,qam=a-1,c=1,d=1-qab*x/qap;if(Math.abs(d)<1e-300)d=1e-300;d=1/d;let h=d;for(let m=1;m<10000;m++){const m2=2*m;let aa=m*(b-m)*x/((qam+m2)*(a+m2));d=1+aa*d;if(Math.abs(d)<1e-300)d=1e-300;c=1+aa/c;if(Math.abs(c)<1e-300)c=1e-300;d=1/d;h*=d*c;aa=-(a+m)*(qab+m)*x/((a+m2)*(qap+m2));d=1+aa*d;if(Math.abs(d)<1e-300)d=1e-300;c=1+aa/c;if(Math.abs(c)<1e-300)c=1e-300;d=1/d;const delta=d*c;h*=delta;if(Math.abs(delta-1)<1e-15)return h;}return null;}
 function betaI(x,a,b){if(x<=0)return 0;if(x>=1)return 1;const f=Math.exp(logGamma(a+b)-logGamma(a)-logGamma(b)+a*Math.log(x)+b*Math.log1p(-x));return x<(a+1)/(a+b+2)?f*betaCF(a,b,x)/a:1-f*betaCF(b,a,1-x)/b;}
 const mean=x=>x.reduce((a,b)=>a+b,0)/x.length;
 function pearson(x,y){if(x.length!==y.length||x.length<2||!x.every(Number.isFinite)||!y.every(Number.isFinite))return null;const mx=mean(x),my=mean(y);let xx=0,yy=0,xy=0;for(let i=0;i<x.length;i++){const a=x[i]-mx,b=y[i]-my;xx+=a*a;yy+=b*b;xy+=a*b;}return xx>0&&yy>0?Math.max(-1,Math.min(1,xy/Math.sqrt(xx*yy))):null;}
 function williams(observed,best,other){const n=observed.length,df=n-3,r12=pearson(observed,best),r13=pearson(observed,other),r23=pearson(best,other);if(df<=0||[r12,r13,r23].some(r=>r===null))return {n,df,t:null,p:null,reason:'Insufficient or constant samples'};
  const determinant=1-r12*r12-r13*r13-r23*r23+2*r12*r13*r23;
  const den=2*(n-1)/df*Math.max(0,determinant)+((r12+r13)**2/4)*(1-r23)**3;
  if(determinant< -1e-12||den<=1e-30)return {n,df,t:null,p:null,reason:'Identical or degenerate correlations'};
  const t=(r12-r13)*Math.sqrt((n-1)*(1+r23)/den),p=betaI(df/(df+t*t),df/2,.5);return {n,df,t,p,r12,r13,r23};
 }
 function jarqueBera(x){const n=x.length;if(n<3||!x.every(Number.isFinite))return {n,statistic:null,p:null,reason:'Too few finite errors'};const mu=mean(x);let m2=0,m3=0,m4=0;for(const v of x){const d=v-mu;m2+=d*d;m3+=d**3;m4+=d**4;}m2/=n;m3/=n;m4/=n;if(m2===0)return {n,statistic:null,p:null,reason:'Constant errors'};const skew=m3/m2**1.5,kurtosis=m4/m2**2,statistic=n/6*(skew*skew+(kurtosis-3)**2/4);return {n,statistic,p:Math.exp(-statistic/2),skew,kurtosis};}
 function chiSquare(counts){const n=counts.reduce((a,b)=>a+b,0),df=counts.length-1;if(n<=0||df<1||!counts.every(v=>Number.isFinite(v)&&v>=0))return {n,df,statistic:null,p:null};const expected=n/counts.length,statistic=counts.reduce((s,v)=>s+(v-expected)**2/expected,0);return {n,df,statistic,p:gammaQ(df/2,statistic/2),expected,smallExpected:expected<5,fractionalCounts:counts.some(v=>Math.abs(v-Math.round(v))>1e-9)};}
 function diagnostics(h,ids){const idx=h.scored||h.y.map((_,i)=>i),observed=idx.map(i=>h.y[i]),pred=Object.fromEntries(ids.map(id=>[id,idx.map(i=>h.models[id].pred[i])])),byModel={};let best=null,bestR2=-Infinity;
  for(const id of ids){const r=pearson(observed,pred[id]),r2=r===null?null:r*r;byModel[id]={n:idx.length,r,r2};if(r2!==null&&r2>bestR2){best=id;bestR2=r2;}}
  for(const id of ids){const m=h.models[id],pit=m.qq?.pit||[];Object.assign(byModel[id],{williams:id===best?{n:idx.length,df:idx.length-3,t:null,p:null,reason:'Reference model'}:best?williams(observed,pred[best],pred[id]):{p:null,reason:'No finite correlation'},pit:chiSquare(pit.map(p=>p*idx.length)),jarqueBera:jarqueBera(pred[id].map((v,i)=>v-observed[i]))});}
  return {bestByR2:best,scoredTargets:idx.length,byModel,note:'Tests at 5%; errors are autocorrelated, so p-values are indicative (they overstate significance). Williams compares signed Pearson correlations, not squared correlations. PIT uses the histogram bin masses; fractional masses give an approximate chi-square diagnostic.'};
 }
 const api={logGamma,gammaQ,betaI,pearson,williams,jarqueBera,chiSquare,diagnostics};if(typeof module==='object'&&module.exports)module.exports=api;else root.FrugalCastDiagnostics=api;
})(typeof globalThis!=='undefined'?globalThis:this);
