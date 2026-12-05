import test from 'node:test';
import assert from 'node:assert/strict';
import {fillDated,formatDate,normaliseDate} from '../fcfill.mjs';
import {RULE_VERSION} from '../import-core.mjs';
const H=3600000,DAY=86400000;
const hours=(n,start=Date.UTC(2024,0,1))=>Array.from({length:n},(_,i)=>new Date(start+i*H).toISOString().slice(0,19)+'Z');
const days=(from,to)=>{const a=[];for(let t=Date.parse(from+'T00:00:00Z');t<=Date.parse(to+'T00:00:00Z');t+=DAY)a.push(new Date(t).toISOString().slice(0,10));return a;};

test('g=1: persistence from the last measured value',()=>{
  const v=Array.from({length:60},(_,i)=>i);v[40]=NaN;
  const r=fillDated(hours(60),v);
  assert.equal(r.values[40],39);assert.equal(r.filled[40],true);assert.equal(r.donor[40],39);
  assert.equal(r.method[40],'persistence');assert.deepEqual(r.unresolved,[]);assert.equal(r.counts.filled,1);
  assert.equal(r.rule,RULE_VERSION);assert.equal(r.filled.filter(Boolean).length,1);
});
test('g=2: both slots copy the same last measured value (never a copied one)',()=>{
  const v=Array.from({length:60},(_,i)=>i);v[40]=v[41]=NaN;
  const r=fillDated(hours(60),v);
  assert.deepEqual(r.values.slice(40,42),[39,39]);assert.deepEqual(r.donor.slice(40,42),[39,39]);
});
test('g=3 intraday: same UTC time on the previous day',()=>{
  const v=Array.from({length:60},(_,i)=>i*1.000001);v[48]=v[49]=v[50]=NaN;
  const r=fillDated(hours(60),v);
  assert.deepEqual(r.donor.slice(48,51),[24,25,26]);assert.deepEqual(r.values.slice(48,51),[24*1.000001,25*1.000001,26*1.000001]);
  assert.match(r.method[48],/previous measured UTC day/);
});
test('g=3 daily on 29 February: 28 February of the previous year',()=>{
  const d=days('2023-01-01','2024-03-03'),v=d.map((_,i)=>i+0.5),at=d.indexOf('2024-02-29');
  v[at-1]=v[at]=v[at+1]=NaN;
  const r=fillDated(d,v);
  assert.equal(r.datesISO[r.donor[at]],'2023-02-28');assert.equal(r.values[at],v[d.indexOf('2023-02-28')]);
  assert.equal(r.datesISO[r.donor[at-1]],'2023-02-28');assert.equal(r.datesISO[r.donor[at+1]],'2023-03-01');
  assert.match(r.method[at],/29 February/);
});
test('no donor: values stay NaN and are listed as unresolved',()=>{
  const v=Array.from({length:10},(_,i)=>i);v[4]=v[5]=v[6]=NaN;
  const r=fillDated(hours(10),v);
  assert.deepEqual(r.unresolved,[4,5,6]);assert.ok(r.values.slice(4,7).every(Number.isNaN));
  assert.equal(r.counts.unresolved,3);assert.equal(r.counts.filled,0);
});
test('skipped dates are inserted as missing steps and the dates are returned',()=>{
  const d=hours(30).filter((_,i)=>i!==10),v=d.map((_,i)=>i);
  const r=fillDated(d,v);
  assert.equal(r.datesISO.length,30);assert.equal(r.datesISO[10],'2024-01-01T10:00:00Z');
  assert.equal(r.inserted[10],true);assert.equal(r.filled[10],true);assert.equal(r.values[10],v[9]);
  assert.equal(r.counts.inserted,1);assert.equal(r.counts.input,29);assert.equal(r.counts.slots,30);
});
test('three skipped hours are one block of 3 (previous day), not three gaps of 1',()=>{
  const all=hours(60),d=all.filter((_,i)=>i<48||i>50),v=d.map(s=>Date.parse(s)/H%1000);
  const r=fillDated(d,v);assert.deepEqual(r.donor.slice(48,51),[24,25,26]);
});
test('initial gap is cut and counted; percentages use the grid before the cut',()=>{
  const v=[NaN,NaN,3,4,NaN,6];const r=fillDated(hours(6),v);
  assert.equal(r.counts.leadingRemoved,2);assert.equal(r.values.length,4);assert.equal(r.datesISO[0],'2024-01-01T02:00:00Z');
  assert.equal(r.counts.slots,6);assert.equal(r.counts.missingBefore,3);assert.equal(r.counts.filledPercent,100/6);
});
test('no dates: persistence only, even for long blocks',()=>{
  const r=fillDated(null,[1,2,NaN,NaN,NaN,NaN,7]);
  assert.deepEqual(r.values,[1,2,2,2,2,2,7]);assert.equal(r.datesISO,null);assert.equal(r.method[3],'persistence');
});
test('page date forms are read: offsets without colon, space separator, months',()=>{
  assert.equal(normaliseDate('2026-06-01 10:00+0200'),'2026-06-01 10:00+02:00');
  const r=fillDated(['2026-06-01 10:00+02:00','2026-06-01 09:00Z','2026-06-01 10:00Z'],[1,NaN,3]);
  assert.deepEqual(r.datesISO,['2026-06-01T08:00:00Z','2026-06-01T09:00:00Z','2026-06-01T10:00:00Z']);assert.equal(r.values[1],1);
  const m=fillDated(['2024-01','2024-02','2024-04'],[1,2,4]);
  assert.deepEqual(m.datesISO,['2024-01-01','2024-02-01','2024-03-01','2024-04-01']);assert.equal(m.values[2],2);
});
test('invalid input fails loudly',()=>{
  assert.throws(()=>fillDated(['2024-01-02','2024-01-01'],[1,2]),/strictly/);
  assert.throws(()=>fillDated(['2023-02-29','2023-03-01'],[1,2]),/line 1/);
  assert.throws(()=>fillDated(['2024-01-01'],[1,2]),/lengths/);
  assert.equal(formatDate(Date.UTC(2024,0,1),'daily'),'2024-01-01');assert.equal(formatDate(Date.UTC(2024,0,1),'intraday'),'2024-01-01T00:00:00Z');
});
test('more than 20,000 slots are accepted for page series (job files), 50,000 is the ceiling',()=>{
  const n=30000,d=Array.from({length:n},(_,i)=>new Date(i*60000).toISOString()),v=d.map((_,i)=>i);v[29000]=NaN;
  const r=fillDated(d,v);assert.equal(r.values.length,n);assert.equal(r.values[29000],28999);
  assert.throws(()=>fillDated([d[0],d[1],new Date(60000*60000).toISOString()],[1,2,3]),/50,000/);
});
