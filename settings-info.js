(function(root){
 'use strict';
 const definitions={
 inputs:['inputs (lags)','Number of past observations supplied to the fitted model.'],
 neurons:['hidden neurons','Number of units in the ELM random hidden layer.'],
 candidate:['random layer no.','Index of the random hidden layer retained by temporal validation.'],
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
 'orders p(h)':['phase-specific AR orders','Range and median; order chosen per phase by BIC (Eq. 11), at most min(2T, 48, max(1, floor(n/4))), n = usable learning values of that phase in the fit (tool bound).']
 };
 function describe(id,m,cfg,models){
  const chosen=m.chosen||{},tried=m.tried||[],model=models[id]||{},grid=Array.isArray(model.grid)?model.grid:null;
  return Object.fromEntries(Object.keys(chosen).filter(k=>definitions[k]).map(k=>{
   let [label,title]=definitions[k];
   if(k==='theta')title=id==='arma'?'Direct-horizon regression coefficient on the current long-AR residual z(t); estimated by least squares, not mapped to an invertible-MA root.':'Theta coefficient estimated by least squares on the learning series.';
   if(k==='lam'&&['elmmae','elml3','elmlp','elmhuber','elmm'].includes(id))label='first-pass ridge λ';
   if(k==='lam'&&id==='elmtik')title='Anisotropic Tikhonov coefficient multiplying each diagonal entry of HᵀH divided by the fit size.';
   if(k==='lam'&&['elmlogmse','elmboxcox','elmglm'].includes(id))title='Diagonal ridge penalty in the transformed-target or weighted output solve.';
   if(k==='delta')title=id==='elml3'?'Smoothing constant in weights sqrt(residual² + δ²), on the standardized target scale.':'Smoothing constant in weights 1/sqrt(residual² + δ²), on the standardized target scale.';
   if(k==='c')title=id==='elmglm'?'Offset added to the positive target in the Gamma working response and subtracted after the inverse log-link.':'Offset added before log(y + c) and subtracted after exponentiating the forecast.';
   const values=[...new Set((grid||tried).map(o=>o[k]).filter(v=>v!==undefined))];
   const actual=[...new Set(tried.map(o=>o[k]).filter(v=>v!==undefined))];
   const searched=!['theta','orders p(h)','ridge λ (GCV)'].includes(k)&&actual.length>1&&!(k==='inputs'&&cfg.inputSelection?.method&&cfg.inputSelection.method!=='none');
   const criterion=k==='orders p(h)'?'BIC':k==='theta'?'estimated':k==='ridge λ (GCV)'||chosen[k]==='GCV'?'GCV':searched?'CV':'fixed';
   if(values.length)title+=' '+(values.length>1?'Values tested: ':'Fixed grid value: ')+values.join(', ')+'.';
   return [k,{key:k,label,title,value:chosen[k],criterion,searched:criterion==='CV',values}];
  }));
 }
 function note(id){return id==='par'?'PAR direct: order chosen per phase by BIC (Eq. 11), at most min(2T, 48, max(1, floor(n/4))), n = usable learning values of that phase in the fit (tool bound).':id==='elmhuber'?'Huber threshold: 1.345 × MAD-based residual scale of the first pass (fixed).':id==='elmm'?'Welsch scale: 2.985 × MAD-based residual scale of the first pass (fixed).':id==='complexar'?'6 complex lags without reduction; volatility window 30 steps; unpenalized complex least squares (ridge = 0, FrugalCast choice).':id==='cliper'?'Correlation and mean estimated on learning data.':id==='blendcorr'||id==='blendls'?'Mixing weight λ estimated separately for each phase.':id==='artu'?'Two coefficients read from tables using learning-series correlations.':null;}
 function summarizeLags(lags){
  if(!lags?.length)return 'none';
  if(lags.every((v,i)=>i===0||v===lags[i-1]+1))return lags.length===1?String(lags[0]):`${lags[0]}–${lags[lags.length-1]}`;
  return lags.length<=12?lags.join(', '):`${lags.length} lags: ${lags.slice(0,8).join(', ')}…`;
 }
 function summarizePhases(phases){
  const orders=phases.map(p=>p.zeroCoefficients?0:p.order).sort((a,b)=>a-b),n=orders.length;
  if(!n)return 'No phase-specific order available.';
  const mid=n>>1,median=n%2?orders[mid]:(orders[mid-1]+orders[mid])/2,zero=phases.filter(p=>p.zeroCoefficients).length;
  return `Order chosen by BIC for each of the ${n} phases: ${orders[0]} to ${orders[n-1]}, median ${median}; ${zero} all-zero phases${zero?' (night for solar data)':''}.`;
 }
 const api={describe,note,summarizeLags,summarizePhases};if(typeof module==='object'&&module.exports)module.exports=api;else root.FrugalCastSettings=api;
})(typeof globalThis!=='undefined'?globalThis:this);
