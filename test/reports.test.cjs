const {test}=require('node:test');
const assert=require('node:assert/strict');
const reports=require('../report-tools.js');
const compare=require('../comparison.js');
function sample(scores){
 const models=Object.fromEntries(Object.entries(scores).map(([id,niceS])=>[id,{name:id,score:{n:3,niceS,picp:.8,mil:12}}]));
 const s={models,persistence:{n:3},y:[1,2,3]};
 s.comparison={metric:'niceS',...compare(s,'niceS')};return s;
}
test('NICEΣ on a common sample compares competing models, not the known baseline',()=>{
 const s=sample({persistence:1,elm:.343,ar:.389,knn:.798});
 assert.equal(s.comparison.id,'elm');
 assert.equal(s.comparison.runner.id,'ar');
 assert.ok(Math.abs(s.comparison.gap-.046)<1e-12);
 const text=reports.decisionPanel(s,.8);
 assert.match(text,/elm · NICEΣ 0.343/);
 assert.doesNotMatch(text,/persistence|vs 1\b|beats/i);
 assert.match(text,/Absolute gap<strong>0.046/);
});
test('NICEΣ preserves a worse supplied forecast, ties, and a single alternative',()=>{
 const s=sample({elm:.88,ar:.65,yours:1.6});
 assert.equal(s.comparison.id,'yours');
 assert.equal(s.comparison.runner.id,'ar');
 assert.match(reports.decisionPanel(s,.8),/Lowest alternative · ar/);
 assert.match(reports.decisionPanel(sample({ar:.5,elm:.5}),.8),/Tied with/);
 assert.match(reports.decisionPanel(sample({ar:.5,persistence:1}),.8),/Comparable alternatives/);
 assert.match(reports.decisionPanel(sample({ar:NaN}),.8),/unavailable/);
});
test('External model size is unknown, even if the engine does no fit',()=>{
 const m=reports.parameters('yours',{parameterCount:0});
 assert.equal(m.inputs,null);assert.equal(m.count,null);
 assert.equal(reports.parameters('persistence',{}).count,0);
});
test('Printed test coordinates use the target step and avoid exposing omitted dates',()=>{
 const s={report:{window:{first:1,last:3}},step:[6,7,8],settings:{dates:{forecast:Array.from({length:8},(_,i)=>'2026-01-01T0'+i+':00:00Z')}}};
 assert.equal(reports.reportWindow(s),'Test steps 7–8 · 2026-01-01 06:00Z to 2026-01-01 07:00Z');
 delete s.settings.dates;
 assert.equal(reports.reportWindow(s),'Test steps 7–8');
});
test('Sequential counts reconcile. Missing / unscored targets cannot appear as largest errors',()=>{
 const s={report:{quality:{test:{values:10}}},models:{yours:{coverage:{targets:6,withForecast:5,withInterval:4},forecast:[null,1,6,9,8888,3],lower:[],upper:[]}},
 step:[5,6,7,8,9,10],observed:[1,7,1,1,3,7],scoredSteps:[7,8,10],comparison:{id:'yours',n:3}};
 assert.deepEqual(reports.auditRows(s).map(x=>x.slice(1)),[[10,0],[6,4],[5,1],[4,1],[3,1]]);
 const body=reports.evidence(s);
 assert.doesNotMatch(body,/8888|Step 9|Step 6/);
 assert.ok(body.indexOf('Step 8')<body.indexOf('Step 7'));
});
test('Labels and units are escaped in automated conclusions',()=>{
 const s=sample({elm:.3,ar:.7});
 s.models.ar.name='<script>bad</script>';s.settings={variableInfo:{unit:'<x>'}};
 const t=reports.decisionPanel(s,.8);
 assert.doesNotMatch(t,/<script>|<x>/);
 assert.match(t,/&lt;script&gt;/);
});
