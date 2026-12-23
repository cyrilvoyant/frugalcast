// cycles 2 and 3 of any length (2.0.0)
const test=require('node:test'),assert=require('node:assert/strict');
const E=require('../engine.js'),S=require('../series.js');
const wave=(n,off=0)=>Array.from({length:n},(_,i)=>{const j=i+off;return 50+8*Math.sin(2*Math.PI*j/24)+6*Math.sin(2*Math.PI*j/100)+Math.cos(j*j*.37);});
const job=(cfg={},n=1200)=>({train:wave(n),test:wave(300,n),models:['persistence','ar','elm','gb'],cfg:{T:24,weekly:false,annual:false,horizons:[6],lbOpts:[2,6,12,24],opt:{inputs:false,neurons:false,ridge:false,smooth:false},
 nhOpts:[10],ncand:1,ncandFixed:1,lbFixed:6,nhFixed:10,lamFixed:1e-3,act:'sigmoid',qlo:.1,qhi:.9,bandKind:'conformal',bandAsym:true,bandPhase:false,norm:'mean',prep:'none',clip:false,seed:42,folds:5,...cfg}});
const score=r=>r.horizons[0].models;
test('no cycle and an empty list give the same numbers; a real cycle lowers the error of the AR',()=>{
 const a=score(E.run(job())),b=score(E.run(job({cycles:[]}))),c=score(E.run(job({cycles:[100]})));
 for(const id of ['ar','elm','gb'])assert.equal(a[id].score.rmse,b[id].score.rmse);
 assert.ok(c.ar.score.rmse<a.ar.score.rmse);
 assert.notEqual(c.elm.score.rmse,a.elm.score.rmse);
});
test('wrong cycles are refused with a sentence',()=>{
 for(const cycles of [[1],[2.5],[24],[100,100],[5000],[50,60,70],'100'])assert.throws(()=>E.run(job({cycles})),/Cycles 2 and 3/);
 assert.throws(()=>E.run(job({cycles:[50,60],weekly:true})),/Cycles 2 and 3/);
 assert.throws(()=>E.run(job({cycles:[100],T:0,lbOpts:[3,8,16,32]})),/need cycle 1/);
 assert.throws(()=>E.run(job({cycles:[100],gap:true})),/across the gap/);
});
test('the drawing says the step, the cycle and the horizon',()=>{
 const s=S.scheme('1 h',24,6);assert.ok(s.includes('1 step = 1 h')&&s.includes('cycle 1 = 24 steps')&&s.includes('horizon = 6 steps'));
 const none=S.scheme('',0,1);assert.ok(!none.includes('cycle 1 =')&&none.includes('No cycle')&&none.includes('horizon = 1 step<'));
});
