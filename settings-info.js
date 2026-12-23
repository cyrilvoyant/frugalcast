(function(root){
 'use strict';
 const definitions={
 neighbours:['neighbours k','Number of nearest learning windows averaged. Equal to Size before input reduction.'],
 retainedLagCoordinates:['Lag inputs kept','Retained lag values (weighted in place with attention) or PCA components, before cycle inputs.'],
 featureDimension:['Values compared','Total values used to compare two windows. The breakdown below lists the lags and cycle inputs; attention adds none.'],
 trainingWindows:['learning windows','Number of labelled learning windows retained in the final neighbour bank.'],
 neighboursEqual:['neighbour rule','The neighbour count equals the Size window length before reduction.'],
 metric:['distance','Squared Euclidean distance. It ranks neighbours in the same order as Euclidean distance.'],
 weights:['neighbour weights','Each selected neighbour has the same weight, 1/k.'],
 trees:['trees','Number of trees added together. Chosen by you.'],
 nodes:['nodes','Questions and answers, all trees together. A question must leave at least 20 learning rows on each side.'],
 inputs:['Input lags','Number of past observations supplied to the model, before any PCA projection. Cycle inputs are counted separately below; attention adds none.'],
 neurons:['hidden neurons','Number of units in the ELM random hidden layer.'],
 candidate:['candidate','Number of the random hidden layer (1 to 5): input weights and biases drawn at random, then frozen. The first row, in bold, is the candidate kept by temporal validation.'],
 ridge:['ridge λ','Penalty added to the diagonal of the output-weight normal equations.'],
 'ridge λ (GCV)':['ridge λ (GCV)','Output-weight penalty chosen by generalized cross-validation within the fit.'],
 lam:['ridge λ','Penalty added to the diagonal in the initial ridge fit.'],
 lam1:['elastic-net λ₁','Coefficient of the adaptive penalty λ₁/(|initial weight| + 10⁻⁶) in the second solve.'],
 lam2:['elastic-net λ₂','Ridge penalty used in the first solve and added to the diagonal in the second solve.'],
 delta:['loss smoothing δ','Positive smoothing constant in the two-pass residual weights, measured on the standardized target scale.'],
 p:['loss exponent p','Exponent of the Lp loss: second-pass weights are proportional to max(|residual|, 10⁻⁶)^(p−2).'],
 eps:['robust-risk ε','The output-weight penalty is ε²; ε = 0 uses unregularized least squares.'],
 c:['positive offset c','Positive offset used by the logarithmic target or Gamma log-link variant.'],
 lbc:['Box–Cox power λ','Power of the Box–Cox target transform applied to y + 1; zero uses the logarithm.'],
 tau:['correlation time τ (steps)','Decay time of the exponential residual-correlation weights, measured in time steps.'],
 sigma2:['correlation penalty σ²','Diagonal regularization added after weighting the hidden-layer system by residual correlations.'],
 alpha:['level smoothing α','Weight of the new observation when updating the Holt–Winters level.'],
 beta:['trend smoothing β','Weight of the new level change when updating the Holt–Winters trend.'],
 gamma:['season smoothing γ','Weight of the new seasonal deviation when updating Holt–Winters seasonality.'],
 theta:['estimated θ','Coefficient estimated from the learning series, rather than chosen from a parameter grid.'],
 window:['smoothing window (steps)','Window length used to estimate the exponential-smoothing reference from the learning series.'],
 'orders p(h)':['phase-specific AR orders','Range and median; one order p per phase h (each hour of the day for hourly data), the one that minimizes BIC(p) = ln σ²(p) + p ln(n) / n (Eq. 11 of the paper), where σ²(p) is the variance of the least-squares errors with p lags and n the number of learning values of that phase. Orders tried: 1 up to the smallest of 2T, 48 and n/4 (at least 1), so that every coefficient rests on at least four values when the phase has four or more (tool bound, not in the paper).']
 };
 function describe(id,m,cfg,models){
  const chosen=m.chosen||{},tried=m.tried||[],model=models[id]||{},grid=Array.isArray(model.grid)?model.grid:null;
  return Object.fromEntries(Object.keys(chosen).filter(k=>definitions[k]).map(k=>{
   let [label,title]=definitions[k];
   if(k==='inputs'&&id==='knn'){label='Window length (lags)';title='Number of past observations in the candidate window before reduction. Also the number of neighbours.';}
   if(k==='theta')label=id==='arma'?'Recent-error coefficient θ':'Level coefficient θ';
   if(k==='theta')title=id==='arma'?'ARMA: coefficient multiplying z(t), the latest error estimate from the preliminary AR fit. The retained lag values have their own coefficients φ. This direct-horizon coefficient is not restricted to [-1, 1].':'Theta method: coefficient multiplying the latest value in the level/trend blend. Fitted on learning data when smoothing is searched. It is different from the ARMA error coefficient, which uses the same Greek letter in a different model.';
   if(k==='lam'&&['elmmae','elml3','elmlp','elmhuber','elmm'].includes(id))label='first-pass ridge λ';
   if(k==='lam'&&id==='elmtik')title='Anisotropic Tikhonov coefficient multiplying each diagonal entry of HᵀH divided by the fit size.';
   if(k==='lam'&&['elmlogmse','elmboxcox','elmglm'].includes(id))title='Diagonal ridge penalty in the transformed-target or weighted output solve.';
   if(k==='delta')title=id==='elml3'?'Smoothing constant in weights sqrt(residual² + δ²), on the standardized target scale.':'Smoothing constant in weights 1/sqrt(residual² + δ²), on the standardized target scale.';
   if(k==='c')title=id==='elmglm'?'Offset added to the positive target in the Gamma working response and subtracted after the inverse log-link.':'Offset added before log(y + c) and subtracted after exponentiating the forecast.';
   const values=[...new Set((grid||tried).map(o=>o[k]).filter(v=>v!==undefined))];
   const actual=[...new Set(tried.map(o=>o[k]).filter(v=>v!==undefined))];
   const searched=!['theta','orders p(h)','ridge λ (GCV)'].includes(k)&&actual.length>1&&!(k==='inputs'&&cfg.inputSelection?.method&&cfg.inputSelection.method!=='none'&&!(id==='knn'&&cfg.inputSelection.method==='attention'));
   const criterion=k==='orders p(h)'?'BIC':k==='theta'?'estimated':k==='ridge λ (GCV)'||chosen[k]==='GCV'?'GCV':searched?'CV':'fixed';
   if(values.length)title+=' '+(values.length>1?'Values tested: ':'Fixed grid value: ')+values.join(', ')+'.';
   return [k,{key:k,label,title,value:chosen[k],criterion,searched:criterion==='CV',values}];
  }));
 }
 function note(id){return id==='par'?'PAR direct: one order p per phase h (each hour of the day for hourly data), the one that minimizes BIC(p) = ln σ²(p) + p ln(n) / n (Eq. 11 of the paper), where σ²(p) is the variance of the least-squares errors with p lags and n the number of learning values of that phase. Orders tried: 1 up to the smallest of 2T, 48 and n/4 (at least 1), so that every coefficient rests on at least four values when the phase has four or more (tool bound, not in the paper).':id==='elmhuber'?'Huber threshold: 1.345 × MAD-based residual scale of the first pass (fixed).':id==='elmm'?'Welsch scale: 2.985 × MAD-based residual scale of the first pass (fixed).':id==='complexar'?'6 complex lags without reduction; volatility window 30 steps; unpenalized complex least squares (ridge = 0, FrugalCast choice).':id==='cliper'?'Correlation and mean estimated on learning data.':id==='blendcorr'||id==='blendls'?'Mixing weight λ estimated separately for each phase.':id==='artu'?'Two coefficients read from tables using learning-series correlations.':null;}
 function summarizeLags(lags){
  if(!lags?.length)return 'none';
  if(lags.every((v,i)=>i===0||v===lags[i-1]+1))return lags.length===1?String(lags[0]):`${lags[0]}–${lags[lags.length-1]}`;
  return lags.length<=12?lags.join(', '):`${lags.length} lags: ${lags.slice(0,8).join(', ')}…`;
 }
 function summarizePhases(phases){
  const orders=phases.map(p=>p.order).sort((a,b)=>a-b),n=orders.length;
  if(!n)return 'No phase-specific order available.';
  const mid=n>>1,median=n%2?orders[mid]:(orders[mid-1]+orders[mid])/2,zero=phases.filter(p=>p.zeroCoefficients).length;
  return `Order chosen by BIC for each of the ${n} phases: ${orders[0]} to ${orders[n-1]}, median ${median}; ${zero} phases with zero coefficients${zero?' (all targets zero: night for solar data)':''}.`;
 }

 function inputComposition(id,m,cfg,models){
  const c=m.chosen||{},info=m.finalInputs||{},isRow=id==='knn'||id==='ar'||models[id]?.isTree||models[id]?.isELM||models[id]?.isELMv;
  if(!isRow)return null;
  const lagCount=info.lags?.length??c.retainedLagCoordinates??c.inputs;
  const components=c.pcaComponents??c['PCA components']??info.pcaComponents;
  const base=Number.isInteger(components)?components:lagCount;
  if(!Number.isInteger(base))return null;
  const a=info.attention,attention=0; // attention replaces lag values; it never adds a coordinate
  const clocks=[];
  if(cfg.T>=2){
   if(cfg.hourly!==false)clocks.push('2 cycle inputs (sine/cosine)');
   if(cfg.weekly)clocks.push('2 weekly inputs (sine/cosine)');
   if(cfg.annual)clocks.push('2 annual inputs (sine/cosine)');
   for(const n of cfg.cycles||[])clocks.push('2 inputs for the '+n+'-step cycle (sine/cosine)');
  }
  const terms=[`${base} ${Number.isInteger(components)?'PCA components':base===1?'lag':'lags'}`,
   ...clocks];
  const count=base+2*clocks.length+attention,total=id==='knn'&&Number.isInteger(c.featureDimension)?c.featureDimension:count;
  return {total,count,terms,text:`${id==='knn'?'Values compared':'Model inputs'}: ${terms.join(' + ')} = ${total}.`,consistent:count===total};
 }

 const api={describe,note,summarizeLags,summarizePhases,inputComposition};if(typeof module==='object'&&module.exports)module.exports=api;else root.FrugalCastSettings=api;
})(typeof globalThis!=='undefined'?globalThis:this);
