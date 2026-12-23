'use strict';
// CART and GB (2.0.0): fixed size, exact rebuild from the export, best cut by brute force, no effect of the unit.
const test=require('node:test'),assert=require('node:assert/strict'),E=require('../engine.js'),X=require('../fitted-export.js'),I=require('../inspect-inputs.js');
const T=24,n=1500,noise=(()=>{let a=7;return()=>{a=(a*16807)%2147483647;return a/2147483647-.5;};})();
const y=Array.from({length:n},(_,t)=>20+6*Math.sin(2*Math.PI*t/T)+3*Math.cos(2*Math.PI*Math.floor(t/T)/7)+.002*t+2*noise());
const job=(x={},v=y)=>({train:v.slice(0,1200),test:v.slice(1200),models:['ar','cart','gb'],cfg:{T,horizons:[1,6],lbOpts:[6,24],opt:{inputs:false,neurons:false,ridge:false,smooth:false},nhOpts:[50],ncand:1,ncandFixed:1,lbFixed:24,nhFixed:50,lamFixed:1e-6,act:'sigmoid',qlo:.1,qhi:.9,bandKind:'conformal',bandAsym:true,bandPhase:true,norm:'mean',prep:'none',seed:42,weekly:true,...x}});
const LAGS=Array.from({length:24},(_,i)=>24-i);
const depth=t=>t.yes?1+Math.max(depth(t.yes),depth(t.no)):0;
const near=(a,b,tol)=>{assert.equal(a.length,b.length);a.forEach((v,i)=>assert.ok(Math.abs(v-b[i])<=tol,i+': '+v+' '+b[i]));};

test('sizes stay within the fixed limits, and PCA is left out',()=>{
 for(const h of E.run(job({inputSelection:{method:'pca',keep:50}})).horizons){const c=h.models.cart,g=h.models.gb;
  assert.equal(c.fitted.trees.length,1);assert.ok(depth(c.fitted.trees[0])<=5&&c.chosen.nodes<=63);
  assert.equal(g.fitted.trees.length,50);assert.ok(g.fitted.trees.every(t=>depth(t)<=3)&&g.chosen.nodes<=750);
  assert.equal(c.chosen.inputs,24);assert.equal(c.nparams,c.chosen.nodes);}
});
test('the first cut is the one with the smallest squared error (brute force)',()=>{
 const h=1,j=job(),m=E.run(j).horizons[0].models.cart,S=y,clock=t=>{const a=2*Math.PI*(t%T)/T,b=2*Math.PI*(Math.floor(t/T)%7)/7;return[Math.sin(a),Math.cos(a),Math.sin(b),Math.cos(b)];};
 const ts=E.samples({Ntr:1200,N:n,T,cfg:j.cfg,fmH:null},h).tr,rows=ts.map(t=>E.treeInputs(k=>S[k],t,LAGS,clock(t+h))),d=ts.map(t=>S[t+h]-S[t]);
 const sse=v=>{const a=v.reduce((s,x)=>s+x,0)/v.length;return v.reduce((s,x)=>s+(x-a)**2,0);};let best=Infinity,cut=null;
 rows[0].forEach((_,i)=>{const s=rows.map(r=>r[i]).sort((a,b)=>a-b);for(let k=1;k<32;k++){const c=s[Math.floor(k*s.length/32)],l=d.filter((_,q)=>rows[q][i]<c),r=d.filter((_,q)=>rows[q][i]>=c);
  if(l.length<20||r.length<20)continue;const e=sse(l)+sse(r);if(e<best-1e-9){best=e;cut=[i,c];}}});
 assert.deepEqual([m.fitted.trees[0].input,m.fitted.trees[0].below],cut);
});
test('the exported trees and the inspector rebuild every test forecast',()=>{
 for(const x of [{},{prep:'standard'},{prep:'profile',annual:true},{boxcox:true},{inputSelection:{method:'mi',keep:50}},{inputSelection:{method:'pacf',keep:25}}]){const j=job(x),out=E.run(j);
  for(const h of out.horizons)for(const id of ['cart','gb']){const s=I.build(E,{h,job:j,result:out},id),orig=s.testIssues.map(t=>s.forecast('x',0,t));
   near(orig,Array.from(h.models[id].pred),1e-9);assert.match(s.path(s.testIssues[5]),/answer/);assert.ok(s.cols.some(c=>c.w()>0));
   const f=X.describe(id,h.models[id],{...j.cfg,horizon:h.h},E.MODELS);assert.equal(f.parameters.trees.value.length,id==='cart'?1:50);assert.equal(f.inputs.vector.length,s.cols.length);assert.ok(JSON.stringify(f).length>200&&!JSON.stringify(f).includes('null,"yes"'));}}
});
test('centring, scaling and a change of unit leave the forecasts unchanged',()=>{
 const a=E.run(job()),b=E.run(job({prep:'standard'})),c=E.run(job({},y.map(v=>1024*v)));
 for(const i of [0,1])for(const id of ['cart','gb']){const p=Array.from(a.horizons[i].models[id].pred);near(p,Array.from(b.horizons[i].models[id].pred),1e-8);near(p,Array.from(c.horizons[i].models[id].pred,v=>v/1024),1e-8);}
});
test('a later test value never changes an earlier forecast',()=>{
 const v=y.slice();v[1450]+=1000;const a=E.run(job()),b=E.run(job({},v));
 for(const id of ['cart','gb'])assert.deepEqual(Array.from(a.horizons[1].models[id].pred).slice(0,200),Array.from(b.horizons[1].models[id].pred).slice(0,200));
});
test('the sizes chosen by the user are used, wrong ones are refused, bigger trees fit the learning series better',()=>{
 const at=x=>E.run(job(x)).horizons[0].models,big=at({trees:{cartDepth:8,gbTrees:100,gbDepth:5,gbRate:.5}}),small=at({trees:{cartDepth:2,gbTrees:10,gbDepth:1,gbRate:.1}}),usual=at({}),given=at({trees:E.treeDefaults});
 assert.deepEqual(Array.from(usual.gb.pred),Array.from(given.gb.pred));
 assert.equal(small.gb.fitted.trees.length,10);assert.ok(small.gb.fitted.trees.every(t=>depth(t)<=1)&&depth(small.cart.fitted.trees[0])<=2);
 assert.equal(big.gb.fitted.trees.length,100);assert.ok(depth(big.cart.fitted.trees[0])>5);
 const j=job(),ts=E.samples({Ntr:1200,N:n,T,cfg:j.cfg,fmH:null},1).tr,clock=t=>{const a=2*Math.PI*(t%T)/T,b=2*Math.PI*(Math.floor(t/T)%7)/7;return[Math.sin(a),Math.cos(a),Math.sin(b),Math.cos(b)];};
 const sse=m=>ts.reduce((s,t)=>s+(y[t+1]-y[t]-E.treesPredict(m.fitted,E.treeInputs(k=>y[k],t,LAGS,clock(t+1))))**2,0);
 for(const id of ['cart','gb'])assert.ok(sse(big[id])<sse(usual[id])&&sse(usual[id])<sse(small[id]),id);
 for(const bad of [{cartDepth:0},{cartDepth:2.5},{gbTrees:500},{gbRate:0},{depth:3}])assert.throws(()=>E.treeSettings({trees:bad}),/Trees:/);
});
test('MI and PACF keep fewer past values and always the last one; attention changes nothing',()=>{
 const plain=E.run(job()).horizons[0].models,att=E.run(job({inputSelection:{method:'attention',keep:100}})).horizons[0].models;
 for(const id of ['cart','gb'])assert.deepEqual(Array.from(plain[id].pred),Array.from(att[id].pred));
 for(const method of ['mi','pacf']){const j=job({inputSelection:{method,keep:25}}),out=E.run(j).horizons[1].models;
  for(const id of ['cart','gb']){const l=out[id].fitted.lags,c=out[id].chosen;assert.equal(l.at(-1),1);assert.ok(l.length>=6&&l.length<=7);assert.ok(l.every((k,i)=>!i||k<l[i-1]));assert.equal(c.inputs,l.length);assert.equal(c.inputSelection,method);assert.deepEqual(c.lags,l.slice().reverse());}}
});
