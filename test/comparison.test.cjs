const test=require('node:test');
const assert=require('node:assert/strict');
const compare=require('../comparison.js');
const row=(mae,rmse,niceS,n=2)=>({score:{n,mae,rmse,niceS}});
const sample=()=>({y:[1,2,3],persistence:row(4,5,1).score,models:{ar:row(2,4,0.8),elm:row(3,3,0.7)}});
test('Without supplied forecasts, each metric picks the best eligible alternative',()=>{
 const h=sample();
 h.models.other=row(0,0,0,1);
 assert.equal(compare(h,'mae').id,'ar');
 assert.equal(compare(h,'rmse').id,'elm');
 assert.equal(compare(h,'niceS').reference,1);
 assert.equal(compare(h,'mae').gain,0.5);
 assert.equal(compare(h,'mae').excluded,1);
});
test('A supplied forecast remains the focus even if an alternative wins',()=>{
 const h=sample();
 h.models.yours=row(6,7,1.3);
 const d=compare(h,'mae');
 assert.equal(d.id,'yours');assert.equal(d.gain,-0.5);
 assert.deepEqual(d.best,['ar']);
 h.models.yours.score.n=1;
 assert.ok(compare(h,'mae').unavailable);
});
test('Ties are visible, persistence itself is never ranked as a challenger',()=>{
 const h=sample();
 h.models.persistence=row(4,5,1);h.models.elm.score.mae=2;
 assert.deepEqual(compare(h,'mae').best,['ar','elm']);
});
test('No relative gain for a perfect baseline, no equivalent NICE score',()=>{
 const h=sample();h.persistence.mae=0;h.models.yours=row(1,2,NaN);
 assert.equal(compare(h,'mae').gain,null);
 assert.ok(compare(h,'niceS').unavailable);
});
test('Missing scores and empty samples do not produce a winner',()=>{
 const h=sample();h.models={};
 assert.ok(compare(h,'rmse').unavailable);
 h.persistence.n=0;assert.deepEqual(compare(h,'mae'),{n:0});
 assert.throws(()=>compare(h,'unknown'));
});
