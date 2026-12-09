(function(root){
 'use strict';
 function normalize(j, options){
  const explicit=j.inputSelection && j.inputSelection.method !== 'none';
  const selection=explicit ? j.inputSelection : j.pca ? {method:'pca',keep:100*(j.pcaVar ?? .95)} : (j.inputSelection||{method:'none',keep:95});
  if(!['none','mi','pacf','pca','attention'].includes(selection.method))throw new Error('Reduction must be none, mi, pacf, pca or attention.');
  const keep=selection.keep ?? 95;
  if(!Number.isInteger(keep)||keep<1||keep>99)throw new Error('Keep must be a whole percentage from 1 to 99.');
  let size=j.inputSize;
  if(size===undefined){
   if(j.search?.inputs)size='auto';
   else if(j.fixed?.inputs!==undefined){
    const n=Number(j.fixed.inputs);let best=0;
    for(let i=1;i<options.length;i++)if(Math.abs(options[i]-n)<Math.abs(options[best]-n))best=i;
    size=String(best);
   }else size='1';
  }
  if(!['auto','0','1','2','3'].includes(String(size)))throw new Error('Invalid input size.');
  return {size:String(size),method:selection.method,keep};
 }
 function csvPreamble(settings,byModel){
  const clean=v=>String(v??'').replace(/[\r\n]/g,' '),selection=settings.inputSelection||{method:'none'};
  return ['# FrugalCast 1.9.0',`# reduction=${clean(selection.method)}, keep=${selection.method==='attention'?'n/a':clean(selection.keep)+'%'}, size=${clean(settings.inputSize)}, prepared=${clean(settings.prep||'none')}, rankedOn=prepared learning series`,...(settings.boxcox?[`# Box-Cox lambda (series)=${settings.boxcoxLambda}; raw Box-Cox -> preparation -> model -> undo preparation -> inverse Box-Cox -> clip in original units`]:[]),...Object.entries(byModel).map(([id,inputs])=>'# '+clean(id)+': '+JSON.stringify(inputs))].join('\n')+'\n';
 }
 const api={normalize,csvPreamble};if(typeof module==='object'&&module.exports)module.exports=api;else root.FrugalCastInputs=api;
})(typeof globalThis!=='undefined'?globalThis:this);
