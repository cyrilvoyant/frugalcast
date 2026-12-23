const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('path');
const S=process.env.FRUGALCAST_SITE||path.resolve(__dirname,'..'),P=require(path.join(S,'series.js'));
const points=d=>d.slice(1).split('L').map(p=>p.split(' ').map(Number));
test('a short series is drawn value by value, the highest value at the top',()=>{
 const p=points(P.path([1,3,2],0,100,1,3));assert.deepEqual(p.map(q=>q[0]),[0,50,100]);assert.ok(p[1][1]<p[2][1]&&p[2][1]<p[0][1]);
});
test('a long series keeps its peaks and stays light',()=>{
 const v=Array.from({length:50000},(_,i)=>Math.sin(i/9));v[31234]=9;const p=points(P.path(v,0,1000,-1,9));
 assert.equal(p.length,800);assert.equal(Math.min(...p.map(q=>q[1])),6);assert.ok(p.every((q,i)=>!i||q[0]>=p[i-1][0]));
});
test('the cut is at the share of the learning values; a constant or missing test does not break the picture',()=>{
 assert.match(P.picture([1,2,3],[4],false),/class="cut" d="M750\.0 0V100"/);
 for(const s of [P.picture([1,2,3],[],false),P.picture([5,5,5],[5,5],true),P.picture([1,2],[3],true)])assert.doesNotMatch(s,/NaN|Infinity|undefined/);
 assert.doesNotMatch(P.picture([1,2,3],[],false),/class="cut"/);
});
