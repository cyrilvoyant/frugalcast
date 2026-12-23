const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),vm=require('node:vm');
const S=process.env.FRUGALCAST_SITE||path.resolve(__dirname,'..'),E=require(path.join(S,'engine.js')),B=require(path.join(S,'boxcox.js'));
const values=Array.from({length:1100},(_,i)=>Math.exp(4.5+.25*Math.sin(i*2*Math.PI/24)+.1*Math.cos(i*.37)+.07*Math.sin(i*.091)));
const base=(extra={})=>({T:24,horizons:[3],boxcox:true,prep:'standard',weekly:false,annual:false,lbOpts:E.inputOptions(24),lbFixed:6,nhOpts:[5],nhFixed:5,ncand:1,ncandFixed:1,lamFixed:1e-6,act:'sigmoid',opt:{inputs:false,neurons:false,ridge:false,smooth:false},qlo:.1,qhi:.9,bandKind:'conformal',bandAsym:true,bandPhase:true,norm:'mean',clip:true,seed:42,folds:5,inputSelection:{method:'none',keep:50},...extra});
const run=(ids,extra={},source=values,capture)=>E.run({train:source.slice(0,800),test:source.slice(800),models:ids,cfg:base(extra)},{capture});
const near=(a,b,tol=2e-10)=>assert.ok(a===b||Math.abs(a-b)<=tol*Math.max(1,Math.abs(b)),`${a} differs from ${b}`);

test('global Box-Cox precedes every affine preparation and its power uses learning values only',()=>{
 const train=values.slice(0,800),testValues=values.slice(800),fit=B.fit(train);
 for(const prep of ['none','center','standard','profile']){
  const view=E.preparedView(train,testValues,{T:24,prep,boxcox:true});assert.equal(view.boxcox.boxcoxLambda,fit.boxcoxLambda);
  const z=train.map(v=>B.forward(v,fit.boxcoxLambda)),mean=z.reduce((s,v)=>s+v,0)/z.length,sd=Math.sqrt(z.reduce((s,v)=>s+(v-mean)**2,0)/(z.length-1));
  const sums=Array(24).fill(0),n=Array(24).fill(0);z.forEach((v,i)=>{sums[i%24]+=v;n[i%24]++;});
  z.forEach((v,i)=>near(view.train[i],prep==='center'?v-mean:prep==='standard'?(v-mean)/sd:prep==='profile'?v-sums[i%24]/n[i%24]:v));
 }
 const modified=values.slice();modified[900]*=20;
 const a=run(['ar']),b=run(['ar'],{},modified);assert.equal(a.boxcoxLambda,b.boxcoxLambda);assert.deepEqual(a.prep.boxcox.foldsByHorizon,b.prep.boxcox.foldsByHorizon);
 near(a.horizons[0].models.ar.pred[0],b.horizons[0].models.ar.pred[0]);near(a.horizons[0].models.ar.lo[0],b.horizons[0].models.ar.lo[0]);
});
test('CV errors stay in original units while ordinary calibration uses the final common transform',()=>{
 let saved;const out=run(['persistence'],{},values,x=>saved=x),lambda=out.boxcoxLambda;
 let offset=0;
 for(const fold of saved.smp.folds){let ss=0;
  for(let i=fold.a;i<fold.b;i++){
   const t=saved.smp.tr[i],rawPred=fold.context.toOriginal(fold.context.S[t],t+3),rawTarget=values[t+3],err=rawTarget-rawPred;
   ss+=err*err;near(saved.r.resid[offset++],B.forward(rawTarget,lambda)-B.forward(rawPred,lambda));
  }
  near(saved.r.cvFolds[saved.smp.folds.indexOf(fold)].rmse,Math.sqrt(ss/(fold.b-fold.a)));
 }
 const later=values.slice(),last=saved.smp.folds[0].b;later[saved.smp.tr[last]+10]*=3;
 let changed;run(['persistence'],{},later,x=>changed=x);
 assert.equal(saved.smp.folds[0].context.boxcox.boxcoxLambda,changed.smp.folds[0].context.boxcox.boxcoxLambda);
 near(saved.r.cvFolds[0].rmse,changed.r.cvFolds[0].rmse);
});
test('complex AR calibrates errors by its volatility inside each fold transform',()=>{
 let saved;run(['complexar'],{},values,x=>saved=x);let offset=0;
 for(const fold of saved.smp.folds){const predictor=E.MODELS.complexar.fit(fold.context,3,fold.fitTs,{});
  for(let i=fold.a;i<fold.b;i++){const t=saved.smp.tr[i];near(saved.r.resid[offset++],(fold.context.S[t+3]-predictor(t))/predictor.scale(t));}
 }
});
test('all interval modes keep point forecast as centile 50, contain it and stay ordered after the inverse',()=>{
 const source=fs.readFileSync(path.join(S,'app.js'),'utf8'),line=source.match(/  const cen = [^\r\n]+/)[0],context=vm.createContext({E});vm.runInContext(line+'\nthis.centile=cen;',context);
 for(const bandKind of ['conformal','gaussian'])for(const bandAsym of [false,true])for(const bandPhase of [false,true]){
  const captured=[],out=run(['persistence','ar','par','complexar'],{bandKind,bandAsym,bandPhase},values,x=>captured.push(x)),h=out.horizons[0];
  for(const c of captured){const m=h.models[c.id];
   for(let i=0;i<m.pred.length;i++){
    near(c.bd.cq(i,49),m.pred[i]);assert.ok(m.lo[i]<=m.pred[i]&&m.pred[i]<=m.hi[i]);let last=-Infinity;
    for(let k=0;k<99;k++){const q=c.bd.cq(i,k);assert.ok(!Number.isNaN(q)&&q>=last);near(context.centile(m,i,k),q);last=q;}
   }
  }
 }
});
test('every applicable model runs with Box-Cox and all four preparations',()=>{
 for(const prep of ['none','center','standard','profile']){
  const out=run(Object.keys(E.MODELS),{prep}),h=out.horizons[0];assert.equal(Object.keys(h.models).length,prep==='none'?33:30);
  for(const m of Object.values(h.models)){assert.ok(m.boxcox);assert.ok(m.pred.every(Number.isFinite));assert.ok(m.lo.every(v=>!Number.isNaN(v)));assert.ok(m.hi.every(v=>!Number.isNaN(v)));}
 }
});
test('nonpositive values are rejected even in unused learning tails, not shifted or silently removed',()=>{
 for(const [index,value] of [[0,0],[805,-1],[798,0]]){const source=values.slice();source[index]=value;assert.throws(()=>run(['ar'],{gap:true},source),/every learning and test value > 0/);}
});
test('inverse extensions count points, bounds and centiles and expose the same raw CDF',()=>{
 const source=fs.readFileSync(path.join(S,'engine.js'),'utf8'),a=source.indexOf('  function boxcoxForwardLimit('),b=source.indexOf('  function preparedContext(',a),context=vm.createContext({BC:B});
 vm.runInContext(source.slice(a,b)+'\nthis.back=inverseBoxcoxDistribution;',context);
 for(const lambda of [-2,2]){
  const bd={lo:[-1],hi:[1],notes:{},cq:(_,k)=>(k-49)/50,pitSpan:y=>[y,y]},o=context.back([0],bd,lambda,v=>v);
  near(o.pred[0],1);assert.equal(o.band.cq(0,49),1);assert.ok(o.band.lo[0]<=1&&o.band.hi[0]>=1);
  if(lambda>0)assert.equal(o.band.lo[0],0);else assert.equal(o.band.hi[0],Infinity);
  assert.ok(Object.values(o.counts.centiles).reduce((s,n)=>s+n,0)>0);assert.match(o.band.notes.boxcoxDomain,/inverse/);
  const p=o.band.pitSpan(2,0);near(p[0],B.forward(2,lambda));
 }
});
test('off and absent flags retain the engine output of 1.8.0, except the documented 1.9.0 changes',()=>{
 // 1.9.0: ARTU has no constant term (Cyril, 2026-12-09); ARMA nparams = LB + 1 without clock inputs (U4, display only).
 const old=require(String.raw`C:\Users\cvoyant\Documents\pred-lab\publish\upload-1.8.0\engine.js`);
 const strip=o=>{const c=structuredClone(o);for(const H of c.horizons){delete H.models.artu;if(H.models.arma)delete H.models.arma.nparams;}return c;};
 for(const prep of ['none','profile']){const job={train:values.slice(0,800),test:values.slice(800),models:Object.keys(E.MODELS).filter(id=>old.MODELS[id]),cfg:base({boxcox:false,prep})};const a=E.run(structuredClone(job));assert.deepEqual(strip(a),strip(old.run(structuredClone(job))));/* 2.0: parity with the old engine on its 31 models (Codex D15) */delete job.cfg.boxcox;assert.deepEqual(E.run(structuredClone(job)),a);}
});
