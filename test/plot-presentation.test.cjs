const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const S=process.env.FRUGALCAST_SITE||path.resolve(__dirname,'..'),P=require(path.join(S,'plot-diagnostics.js')),E=require(path.join(S,'engine.js'));
test('rounded diagnostic ticks use readable steps and include zero within the displayed range',()=>{
 for(const [lo,hi,expected] of [[-361,350,[-200,0,200]],[-2.9,2.9,[-2,0,2]],[0,.0108,[0,.005,.01]],[-64,1128,[0,500,1000]],[0,1,[0,.25,.5,.75,1]]])assert.deepEqual(P.niceTicks(lo,hi),expected);
 assert.deepEqual(P.niceTicks(1,1),[1]);assert.deepEqual(P.niceTicks(NaN,1),[]);
 assert.equal(P.tickLabel(.005),'0.005');assert.equal(P.tickLabel(-0),'0');
});
test('rounded ticks stay finite and ordered on small, large and offset ranges',()=>{
 for(const [lo,hi] of [[-1e300,1e300],[-1e-300,1e-300],[0,Number.MIN_VALUE],[1e15,1e15+1],[10,100],[0,.00672]]){
  const ticks=P.niceTicks(lo,hi);assert.ok(ticks.length&&ticks.length<=32);
  assert.ok(ticks.every((v,i)=>Number.isFinite(v)&&v>=lo&&v<=hi&&(i===0||v>ticks[i-1])));
  if(lo<=0&&hi>=0)assert.ok(ticks.includes(0));
  assert.equal(new Set(ticks.map(P.tickLabel)).size,ticks.length);
 }
});
test('every selectable model has a distinct short name for violin and paired verdicts',()=>{
 const ids=Object.keys(E.MODELS),names=ids.map(P.shortName);
 assert.equal(new Set(names).size,ids.length);assert.ok(names.every((s,i)=>s!==ids[i]||['ar','arma','par','knn'].includes(ids[i])));
 assert.equal(P.shortName('elm'),'ELM ridge');assert.equal(P.shortName('blendls'),'BLEND LS');
});
test('KDE caption is below the axis, violin labels name the models and h=1 uses singular step',()=>{
 const app=fs.readFileSync(path.join(S,'app.js'),'utf8'),html=fs.readFileSync(path.join(S,'index.html'),'utf8');
 assert.match(app,/fillText\('forecast - observed',x0\+pw\/2,Ht-6\)/);
 assert.match(app,/words=plotModelLabel\(r.id\)/);assert.doesNotMatch(app,/fillText\('Model '\+/);
 assert.match(app,/h\.h===1\?'one every step'/);
 assert.doesNotMatch(html,/learning and to forecast|learning values and values to forecast|value TO FORECAST/i);
});
