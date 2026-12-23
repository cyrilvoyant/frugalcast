const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const SITE=fs.existsSync(path.join(__dirname,'site','engine.js'))?path.join(__dirname,'site'):path.resolve(__dirname,'..');
const BASE=process.env.FRUGALCAST_BASELINE||String.raw`C:\Users\cvoyant\Documents\pred-lab\publish\upload-1.7.0`;
const app=fs.readFileSync(path.join(SITE,'app.js'),'utf8'),html=fs.readFileSync(path.join(SITE,'index.html'),'utf8');
const start=app.indexOf('  function annualExample('),end=app.indexOf('  function loadExample(',start);
assert.ok(start>=0&&end>start);
const ctx=vm.createContext({});vm.runInContext(app.slice(start,end),ctx);
global.self=global;require(path.join(BASE,'example-ghi.js'));const original=global.PRED_EXAMPLES.ghi;
const solar={start:'2023-09-01T00:00Z'};
test('dated annual preset retains the exact observations without changing the existing example',()=>{
 const y=ctx.annualExample(original,solar);
 assert.equal(y.learn,original.learn);assert.equal(y.forecast,original.forecast);assert.equal(y.annual,true);
 assert.equal(original.annual,undefined);assert.equal(original.dates,undefined);
 assert.equal(y.dates.learn.length,9984);assert.equal(y.dates.forecast.length,10000);
 assert.equal(y.dates.learn[0],'2023-09-01T00:00:00.000Z');
 const timestamps=y.dates.learn.concat(y.dates.forecast).map(Date.parse);
 for(let i=1;i<timestamps.length;i++)assert.equal(timestamps[i]-timestamps[i-1],3600000);
 assert.ok(y.dates.learn.some(s=>s.startsWith('2024-02-29T')));
 assert.equal(Date.parse(y.dates.forecast[0])-Date.parse(y.dates.learn.at(-1)),3600000);
});
test('annual preset rejects incomplete learning years or invalid time origins',()=>{
 assert.throws(()=>ctx.annualExample({...original,learn:original.learn.slice(0,100)},solar),/one year/);
 assert.throws(()=>ctx.annualExample(original,{start:'not a date'}),/valid UTC/);
 assert.throws(()=>ctx.annualExample({...original,T:12},solar),/daily period/);
});
test('human input labels change while data element ids remain stable',()=>{
 assert.match(html,/<label for="learn"><b>Learning series<\/b><\/label>/);
 assert.match(html,/<label for="fore"><b>Test \(observed\)<\/b><\/label>/); // 1.9.0 (L2): "Test (observed)"
 for(const name of ['index.html','app.js','engine.js','protocol.html','API.md','llms.txt'])assert.ok(!/series to forecast/i.test(fs.readFileSync(path.join(SITE,name),'utf8')),name);
});
test('legacy example-job file and all seven data files are byte-for-byte unchanged',()=>{
 for(const name of ['example-job.json','example.js','example-ghi.js','example-gti.js','example-dkasc.js','example-sunspots.js','example-eurusd.js','example-us10y.js'])assert.deepEqual(fs.readFileSync(path.join(SITE,name)),fs.readFileSync(path.join(BASE,name)),name);
 const job=JSON.parse(fs.readFileSync(path.join(SITE,'example-job.json'),'utf8'));
 assert.ok(Array.isArray(job.learn)&&Array.isArray(job.forecast));
 assert.equal(job.annual,false);assert.equal(job.period,24);
 assert.equal(Object.hasOwn(job,'test'),false);assert.equal(Object.hasOwn(job,'training'),false);
});
test('example list: a supplied forecast and nineteen series grouped by type (2.0.0 adds the electricity use of homes; 1.8.0 adds ten: COVID admissions, Quetta GHI and T2, bikes, respiration, deaths, retail, CPI, industrial production, online sales)',()=>{
 const sel=html.match(/<select id="exsel"[\s\S]*?<\/select>/)[0];
 assert.deepEqual([...sel.matchAll(/<optgroup label="([^"]+)"/g)].map(m=>m[1]),['Energy','Weather','Mobility','Health','Economy','Commerce','Nature','Finance']);
 const values=[...sel.matchAll(/<option value="([^"]+)"/g)].map(m=>m[1]);
 assert.deepEqual(values,['load-audit','ghi','quetta-ghi','gti','dkasc','edf','homes-mean','home-one','quetta-t2','bike','covid-idf','deaths-ew','bidmc','retail-uk','cpi-us','ip-us','online-retail','sunspots','eurusd','us10y']);
 assert.match(sel,/<option value="ghi" selected>/);
});
test('three cycle fields, each with a live explanation, and one drawing',()=>{
 for(const id of ['T','T2','T3']){assert.match(html,new RegExp(`<input type="text" id="${id}" value=""[^>]*aria-describedby="${id}why"`));assert.ok(html.includes(`<small id="${id}why"></small>`));}
 assert.ok(html.includes('id="scheme"')&&html.includes('id="cycleWarn" role="status"'));
 assert.ok(!html.includes('id="weekly"')&&!html.includes('id="annual"'));
 assert.equal(html.split('<b>Before modelling</b>').length,2);
 assert.equal(html.split('<b>Data viz</b>').length,2);
});
test('interval explanations match 1.7.0 calibration centred on the point forecast',()=>{
 assert.ok(html.includes('Gaussian (forecast ± z·RMS)'));
 assert.ok(html.includes('root mean square of the calibration errors'));
 assert.ok(!html.includes('forecast plus the mean error'));
 assert.ok(html.includes('positive errors set the upper margin and negative errors set the lower margin'));
});
