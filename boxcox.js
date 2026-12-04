/* Canonical Box-Cox (no shift), fitted on strictly positive learning data only.
   Fixed FrugalCast grid: -2 ... 2 by 0.01; first exact maximum, no refinement.
   The likelihood calculation below rescales algebraically, never the model data.
   This avoids overflow/cancellation in the variance of (y^lambda - 1)/lambda. */
(function(root){'use strict';
  function positive(values){
    const x=Float64Array.from(values||[]);
    if(!x.length||!x.every(v=>Number.isFinite(v)&&v>0))throw new Error('Box-Cox needs every value > 0 and finite. No shift is added.');
    return x;
  }
  function sum(a){let s=0,c=0;for(const x of a){const y=x-c,t=s+y;c=(t-s)-y;s=t;}return s;}
  function logsOf(x){
    const ref=x[0],base=Math.log(ref),logs=Float64Array.from(x,v=>{
      const ratio=(v-ref)/ref;
      // log1p preserves adjacent observations; subtracting logs is safer far from ref.
      return Math.abs(ratio)<=.5?Math.log1p(ratio):Math.log(v)-base;
    });
    let lo=Infinity,hi=-Infinity;for(const v of logs){lo=Math.min(lo,v);hi=Math.max(hi,v);}
    return {logs,base,sum:sum(logs),lo,hi};
  }
  function logVariance(v){
    let scale=0;for(const x of v)scale=Math.max(scale,Math.abs(x));
    if(!(scale>0))return -Infinity;
    let total=0;for(const x of v)total+=x/scale;const mean=total/v.length;
    let ss=0;for(const x of v)ss+=(x/scale-mean)**2;
    return ss>0?2*Math.log(scale)+Math.log(ss/v.length):-Infinity;
  }
  function logLikelihoodNormalised(p,lambda,work){
    const anchor=lambda>0?p.hi:lambda<0?p.lo:0;
    for(let i=0;i<work.length;i++)work[i]=lambda===0?p.logs[i]:Math.expm1(lambda*(p.logs[i]-anchor))/lambda;
    const lv=logVariance(work)+2*lambda*anchor;
    return -work.length/2*lv+(lambda-1)*p.sum;
  }
  function profile(values,lambda){
    if(!Number.isFinite(lambda))throw new Error('Box-Cox lambda must be finite.');
    const x=positive(values),p=logsOf(x);
    return logLikelihoodNormalised(p,lambda,new Float64Array(x.length))-x.length*p.base;
  }
  function fit(values,options={}){
    const x=positive(values);if(x.length<2)throw new Error('Box-Cox needs at least two learning values.');
    const p=logsOf(x),work=new Float64Array(x.length),constant=x.every(v=>v===x[0]);
    let best=-Infinity,boxcoxLambda=-2;
    for(let k=-200;k<=200;k++){
      if(options.stop&&options.stop())throw new Error('stopped');
      const lambda=k/100,value=logLikelihoodNormalised(p,lambda,work);
      if(k===-200||value>best){best=value;boxcoxLambda=lambda;}
    }
    if(!constant&&!Number.isFinite(best))throw new Error('Box-Cox likelihood is not finite at this value scale.');
    return {boxcoxLambda,logLikelihood:best-x.length*p.base,n:x.length,constant,
      grid:{min:-2,max:2,step:.01,points:401,refinement:false,ties:'first maximum'},
      note:constant?'Constant learning values: Box-Cox lambda is not identifiable; first grid point retained.':null};
  }
  function forward(y,lambda){
    if(!(Number.isFinite(y)&&y>0))throw new Error('Box-Cox needs every value > 0 and finite. No shift is added.');
    if(!Number.isFinite(lambda))throw new Error('Box-Cox lambda must be finite.');
    return lambda===0?Math.log(y):Math.expm1(lambda*Math.log(y))/lambda;
  }
  function inverse(z,lambda){
    if(!Number.isFinite(lambda))throw new Error('Box-Cox lambda must be finite.');
    if(Number.isNaN(z))return NaN;
    if(lambda===0)return Math.exp(z);
    if(lambda*z+1<=0)return lambda>0?0:Infinity;
    return Math.exp(Math.log1p(lambda*z)/lambda);
  }
  function inverseCase(z,lambda){
    if(Number.isNaN(z))return 'invalid';
    if(lambda!==0&&lambda*z+1<=0)return lambda>0?'zero-extension':'unbounded-extension';
    const v=inverse(z,lambda);
    return Number.isFinite(z)&&v===Infinity?'overflow':Number.isFinite(z)&&v===0?'underflow':null;
  }
  const api={fit,profile,forward,inverse,inverseCase};
  if(typeof module==='object'&&module.exports)module.exports=api;else root.FrugalCastBoxCox=api;
})(typeof self!=='undefined'?self:this);
