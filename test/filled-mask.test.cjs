// 1.8.0 (Cyril, 2026-12-04): filled test targets are left out of every score (common mask, cfg.filledTest)
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const S=process.env.FRUGALCAST_SITE||path.resolve(__dirname,'..'),E=require(path.join(S,'engine.js'));
const values=Array.from({length:1100},(_,i)=>50+20*Math.sin(i*2*Math.PI/24)+5*Math.cos(i*.37)+3*Math.sin(i*.091));
const base=(extra={})=>({T:24,horizons:[3],boxcox:false,prep:'standard',weekly:false,annual:false,lbOpts:E.inputOptions(24),lbFixed:6,nhOpts:[5],nhFixed:5,ncand:1,ncandFixed:1,lamFixed:1e-6,act:'sigmoid',opt:{inputs:false,neurons:false,ridge:false,smooth:false},qlo:.1,qhi:.9,bandKind:'conformal',bandAsym:true,bandPhase:true,norm:'mean',clip:true,seed:42,folds:5,inputSelection:{method:'none',keep:50},...extra});
const run=(extra={},ids=['ar','climatology'])=>E.run({train:values.slice(0,800),test:values.slice(800),models:ids,cfg:base(extra)});
const close=(a,b)=>assert.ok(a===b||Math.abs(a-b)<=1e-12*Math.max(1,Math.abs(b)),`${a} vs ${b}`);
test('no filled index: results identical to a run without the option',()=>{
 const a=run(),b=run({filledTest:[]});assert.deepEqual(JSON.parse(JSON.stringify(a.horizons)),JSON.parse(JSON.stringify(b.horizons)));assert.equal(b.filled,undefined);
});
test('filled test targets are left out of the scores, the scored indices and the persistence reference',()=>{
 const filled=[10,11,12,50,120,299],a=run(),b=run({filledTest:filled});
 const H=a.horizons[0],G=b.horizons[0],h=G.h;
 assert.equal(b.filled.test,filled.length);
 // forecasts are not changed by the mask: the filled values stay in the series as inputs
 assert.deepEqual(G.models.ar.pred,H.models.ar.pred);
 const out=new Set(filled),keep=G.t.map((t,i)=>out.has(t)?-1:i).filter(i=>i>=0);
 assert.deepEqual(G.scored,keep);assert.equal(b.filled.byHorizon[0].excluded,G.t.length-keep.length);
 assert.equal(G.persistence.n,keep.length);assert.ok(keep.length<H.persistence.n);
 const y=keep.map(i=>G.y[i]),p=keep.map(i=>G.models.ar.pred[i]),rmse=Math.sqrt(y.reduce((s,v,j)=>s+(v-p[j])**2,0)/y.length);
 close(G.models.ar.score.rmse,rmse);assert.equal(G.models.ar.score.n,keep.length);
});
test('out-of-range or repeated indices are ignored; all targets filled stops with a message',()=>{
 const b=run({filledTest:[5,5,-1,1e9,2.5]});assert.equal(b.filled.test,1);
 assert.throws(()=>run({filledTest:Array.from({length:300},(_,i)=>i)}),/every scored test target is a filled value/);
});
