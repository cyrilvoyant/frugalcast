// 2.0 automatic period and forecastability (period.js), protocol sections 16 and 17.
const test = require('node:test'), assert = require('node:assert/strict'), path = require('path');
const P = require(path.join(__dirname, '..', 'period.js'));
let seed = 1; const u = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const noise = n => Array.from({ length: n }, () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u()));
const wave = (n, T) => Array.from({ length: n }, (_, t) => Math.sin(2 * Math.PI * t / T));

test('a pure cycle repeats exactly', () => { assert.ok(Math.abs(P.repetition(wave(2400, 24), 24) - 1) < 1e-9); });
test('day, week and year are found together, at most three cycles', () => {
  const e = noise(10000), x = e.map((v, t) => 100 + 10 * Math.sin(2 * Math.PI * t / 24) + 6 * Math.sin(2 * Math.PI * t / 168) + 8 * Math.cos(2 * Math.PI * t / 8760) + v), o = P.search(x, 0);
  assert.equal(o.main.T, 24); assert.ok(o.week.on); assert.ok(o.year.on); assert.ok(o.year.years < 2);
});
test('centring and scaling change nothing', () => {
  const x = noise(3000).map((v, t) => 50 + 10 * Math.sin(2 * Math.PI * t / 48) + 3 * v), a = P.search(x, 0), b = P.search(x.map(v => (v - 50) / 7), 0);
  assert.equal(a.main.T, 48); assert.equal(b.main.T, 48); assert.ok(Math.abs(a.main.r - b.main.r) < 1e-9);
});
test('noise and short series give no period', () => { assert.equal(P.search(noise(5000), 0).main, null); assert.equal(P.search([1, 2, 3], 0).main, null); });
test('a harmonic is not taken for the period', () => {
  const x = noise(5000).map((v, t) => 10 * Math.sin(2 * Math.PI * t / 12) + 5 * Math.sin(2 * Math.PI * t / 24) + v); assert.equal(P.search(x, 0).main.T, 24);
});
test('a small fast ripple does not hide the main cycle', () => {
  assert.equal(P.search(Array.from({ length: 1500 }, (_, i) => 50 + 10 * Math.sin(2 * Math.PI * i / 48) + Math.sin(i * 7.7)), 0).main.T, 48);
});
test('forecastability: 0 for noise, high for a slow series, low once a cycle is removed', () => {
  const e = noise(8000); let s = 0; const walk = e.map(v => (s += v));
  assert.ok(P.forecastability(e, 1, 0).value < 0.02); assert.equal(P.forecastability(walk, 1, 0).level, 'easy');
  const x = e.map((v, t) => 20 * Math.sin(2 * Math.PI * t / 24) + v);
  assert.ok(P.forecastability(x, 1, 0).value > 0.3); assert.ok(P.forecastability(x, 1, 24).value < 0.02);
  const same = P.forecastability(x, 24, 24); assert.ok(same.value > 0.03 && same.value < 0.2); // h = T: correlation -1/2, still "hard"
  assert.equal(P.forecastability(new Array(500).fill(3), 1, 0), null);
});

test('no spurious cycle or memory from rounding, exact two-step oscillation and large scale', () => {
  assert.equal(P.search(Array(10000).fill(.1),24).main,null);
  assert.equal(P.search(Array.from({length:1200},(_,i)=>i%2),24).main.T,2);
  for (const a of [1e-100,1,1e100]) {
    const x=wave(3000,24).map(v=>a*v);
    assert.equal(P.search(x,0).main.T,24);
    assert.equal(P.forecastability(x,1,24),null);
  }
});
test('a calendar week cannot be inferred from a pure annual sine, or an incompatible clock',()=>{
  const annual=wave(10000,24).map((v,i)=>50+10*v+3*Math.sin(2*Math.PI*i/8760));
  const result=P.search(annual,24);
  assert.equal(result.year.on,true);
  assert.equal(result.week.on,false);
  assert.equal(P.search(annual,24,false).year,undefined);
});

test('a close preset cannot skip the minimum repetition threshold', () => {
  let s = 101;
  const x = wave(500, 18).map(y => y + 1.76 * (2 * ((s = s * 16807 % 2147483647) / 2147483647) - 1));
  assert.ok(P.repetition(x,19) < P.KEEP);
  assert.equal(P.search(x, 19).main.T, 18);
});
test('a known non-daily sampling interval blocks guessed calendar features', () => {
  const x = wave(2400,24);
  const a = P.search(x, 24, T => T * 30 === 1440);
  assert.equal(a.main.T, 24);
  assert.ok(!a.week && !a.year);
  assert.equal(P.search(x,24).week.on,false);
});
test('a week seen only at some hours is found, a smooth sun gives no week',()=>{
 const home=[],sun=[];let s=5;const u=()=>(s=(s*16807)%2147483647)/2147483647-.5;
 for(let d=0;d<120;d++)for(let h=0;h<24;h++){const off=d%7>4,peak=off?10:7;home.push(1+Math.exp(-((h-peak)**2)/2)+Math.exp(-((h-19)**2)/4)+.1*u());
  const a=.409*Math.sin(2*Math.PI*(d+284)/365);sun.push(Math.max(0,Math.sin(.73)*Math.sin(a)+Math.cos(.73)*Math.cos(a)*Math.cos((h-12)*Math.PI/12)));}
 const w=P.search(home,24).week;assert.equal(w.on,true);assert.equal(w.times,true);assert.equal(P.search(home.slice(0,59*24),24).week.on,false);assert.equal(P.search(sun,24).week.on,false);
});
