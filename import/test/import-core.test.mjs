import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareSeries,fillSeries,exportPreview,parseDate,cfClock,decode,isoWeek,detectFrequency} from '../import-core.mjs';
const day=86400000;
const dated=(values,start='2024-01-01',step=3600000)=>prepareSeries({values,times:values.map((_,i)=>parseDate(start)+step*i)});
test('markers precede packing, real zero and signed values stay measured',()=>{
  const r=decode([-999,0,-2,100,NaN,'text'],{_FillValue:new Float32Array([-999]),scale_factor:2,add_offset:10,valid_max:50});
  assert.deepEqual(r.values.map(v=>Number.isNaN(v)?null:v),[null,10,6,null,null,null]);
});
test('strict dates reject impossible dates, duplicates, unsupported CF calendars',()=>{
  assert.throws(()=>parseDate('2023-02-29'));assert.throws(()=>parseDate('2024-01-01T24:00'));
  assert.throws(()=>prepareSeries({values:[1,2],times:[0,0]}),/strictly/);
  assert.throws(()=>cfClock({units:'days since 2000-01-01',calendar:'360_day'}),/not supported/);
  assert.equal(parseDate('2024-03-31T03:00:00+02:00'),parseDate('2024-03-31T01:00:00Z'));
});
test('one and two missing slots use the same original donor, never a copied value',()=>{
  const p=prepareSeries({values:[5,NaN,NaN,8]}),r=fillSeries(p);
  assert.deepEqual(r.values,[5,5,5,8]);assert.deepEqual(r.donor,[null,0,0,null]);
  assert.ok(Number.isNaN(p.values[1]));
});
test('block length is assessed once; three hours use the previous UTC day',()=>{
  const v=Array.from({length:60},(_,i)=>i);v[48]=v[49]=v[50]=NaN;
  const r=fillSeries(dated(v));assert.deepEqual(r.values.slice(48,51),[24,25,26]);
  assert.deepEqual(r.donor.slice(48,51),[24,25,26]);
});
test('missing previous-day donors are skipped; values filled earlier never become donors',()=>{
  const v=Array.from({length:80},(_,i)=>i);for(const i of [24,25,26,48,49,50])v[i]=NaN;
  const r=fillSeries(dated(v));assert.deepEqual(r.donor.slice(48,51),[0,1,2]);
});
test('no measured seasonal donor leaves a gap unresolved and prevents application',()=>{
  const v=Array.from({length:10},(_,i)=>i);v[4]=v[5]=v[6]=NaN;
  const r=fillSeries(dated(v));assert.equal(r.diagnostic.invalidRemaining,3);
  assert.throws(()=>exportPreview(r),/unresolved/);
});
test('missing initial slots are removed and their count stays explicit',()=>{
  const p=prepareSeries({values:[NaN,NaN,3,4,NaN]});assert.equal(p.diagnostic.leadingRemoved,2);
  assert.equal(p.diagnostic.denominator,5);assert.deepEqual(fillSeries(p).values,[3,4,4]);
});
test('monthly gaps seek the same month of an earlier year, not a 30-day shift',()=>{
  const times=Array.from({length:28},(_,i)=>{const d=new Date(Date.UTC(2022,0,1));d.setUTCMonth(i);return +d;});
  const v=times.map((_,i)=>i+100);v[24]=v[25]=v[26]=NaN;
  const p=prepareSeries({values:v,times}),r=fillSeries(p);assert.equal(p.frequency.kind,'monthly');
  assert.deepEqual(r.donor.slice(24,27),[12,13,14]);
});
test('29 February uses 28 February of a preceding measured year, as Cyril decided',()=>{
  const start=parseDate('2023-01-01'),n=(parseDate('2024-03-03')-start)/day+1;
  const times=Array.from({length:n},(_,i)=>start+i*day),v=times.map((_,i)=>i);
  const at=times.indexOf(parseDate('2024-02-29'));v[at-1]=v[at]=v[at+1]=NaN;
  const r=fillSeries(prepareSeries({values:v,times}));
  assert.equal(r.donor[at],times.indexOf(parseDate('2023-02-28')));
});
test('weekly ISO53 skips years with no week53, and keeps the weekday anchor',()=>{
  const start=parseDate('2015-01-02'),end=parseDate('2021-01-15');
  const times=Array.from({length:(end-start)/(7*day)+1},(_,i)=>start+i*7*day),v=times.map((_,i)=>i);
  const at=times.indexOf(parseDate('2021-01-01'));v[at-1]=v[at]=v[at+1]=NaN;
  const r=fillSeries(prepareSeries({values:v,times}));
  assert.equal(isoWeek(times[at]).week,53);assert.equal(times[r.donor[at]],parseDate('2016-01-01'));
});
test('aggregation requires all samples and caps the last 20,000 output slots',()=>{
  const n=40004,times=Array.from({length:n},(_,i)=>i*60000),values=times.map((_,i)=>i);
  const p=prepareSeries({values,times,aggregationMinutes:2});
  assert.equal(p.values.length,20000);assert.equal(p.values[0],4.5);assert.equal(p.values.at(-1),40002.5);
  assert.equal(p.diagnostic.omittedByLimit,2);
  const missing=prepareSeries({values:[1,2,NaN,4,5,6],times:times.slice(0,6),aggregationMinutes:2});
  assert.ok(Number.isNaN(missing.values[1]));
});
test('implicit missing timestamps become slots, and score masks exclude copied targets',()=>{
  const p=prepareSeries({values:[1,2,4,5,6],times:[0,1,3,4,5].map(x=>x*3600000)});
  assert.equal(p.values.length,6);const r=fillSeries(p),job=exportPreview(r,.3);
  assert.equal(job.split.testTargetsExcluded,1);assert.equal(job.series.test.scoreEligibleMask[1],false);
  assert.equal(job.provenance[0].donorIndex,1);assert.equal(job.format,'frugalcast-import-preview/1');
});
test('monthly end-of-month observations preserve February and missing calendar months',()=>{
  const p=prepareSeries({values:[1,3,4],times:['2024-01-31','2024-03-31','2024-04-30'].map(parseDate)});
  assert.equal(p.values.length,4);assert.equal(new Date(p.times[1]).toISOString(),'2024-02-29T00:00:00.000Z');
});

test('export enforces 10,000 per series; an exact date/index split preserves values',()=>{
  const p=prepareSeries({values:Array.from({length:20000},(_,i)=>i)});
  assert.throws(()=>exportPreview(p,.7),/10,000/);
  const result=exportPreview(p,.5);assert.equal(result.split.learning,10000);assert.equal(result.split.test,10000);
  const q=prepareSeries({values:[1,2,3,4],times:['2024-01-01','2024-01-02','2024-01-03','2024-01-04'].map(parseDate)});
  assert.equal(exportPreview(q,.7,2).split.firstTestDate,'2024-01-03T00:00:00.000Z');
});
test('complete means stay finite for huge numbers and preserve subnormal equal values',()=>{
  const times=[0,1800000,3600000,5400000];
  for(const value of [1e308,Number.MIN_VALUE]){
    const p=prepareSeries({values:[value,value,value,value],times,aggregationMinutes:60});
    assert.deepEqual(p.values,[value,value]);
  }
  assert.deepEqual(prepareSeries({values:[1e308,-1e308,1e308,-1e308],times,aggregationMinutes:60}).values,[0,0]);
});

test('from leaves out the oldest learning values (midnight split near 20,000 values)',()=>{
  const p=prepareSeries({values:Array.from({length:20000},(_,i)=>i)});
  assert.throws(()=>exportPreview(p,.5,10010),/10,000/);
  const r=exportPreview(p,.5,10010,10);
  assert.equal(r.split.learning,10000);assert.equal(r.split.test,9990);assert.equal(r.split.droppedOldest,10);
  assert.equal(r.series.learning.values[0],10);assert.equal(r.series.test.values[0],10010);
  assert.throws(()=>exportPreview(p,.5,10010,10010),/at least one/);
});

test('one shifted date counts as one row off the grid (not its two neighbouring steps)',()=>{
  const H=3600000, t=Array.from({length:10},(_,i)=>Date.UTC(2024,0,1)+i*H); t[4]+=30*60000;
  assert.throws(()=>detectFrequency(t),/: 1 row\(s\) off the grid, for instance row 5 \(2024-01-01T04:30/);
});
