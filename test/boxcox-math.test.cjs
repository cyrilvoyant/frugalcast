const test=require('node:test'),assert=require('node:assert/strict'),B=require('../boxcox.js');
const near=(a,b,tol=1e-12)=>assert.ok(Math.abs(a-b)<=tol*Math.max(1,Math.abs(b)),`${a} differs from ${b}`);
test('canonical transformation includes the translation at lambda=1, and no data shift',()=>{
 assert.equal(B.forward(1,1),0);near(B.forward(5,1),4);near(B.forward(5,0),Math.log(5));near(B.forward(4,.5),2);
 for(const x of [0,-1,NaN,Infinity])assert.throws(()=>B.forward(x,1),/every value > 0/);
 for(const x of [[],[1,0],[1,-1],[1,NaN],[1,Infinity]])assert.throws(()=>B.fit(x),/every value > 0/);
 assert.throws(()=>B.fit([1]),/at least two/);
});
test('inverse round trips and monotonicity on all 401 permitted powers',()=>{
 const values=[.02,.1,.5,1,2,7,30,100];
 for(let k=-200;k<=200;k++){
  const lambda=k/100,z=values.map(v=>B.forward(v,lambda));
  assert.ok(z.every((v,i)=>!i||v>z[i-1]));
  z.forEach((v,i)=>near(B.inverse(v,lambda),values[i],2e-10));
 }
});
test('domain extensions and numerical overflow are distinguished',()=>{
 for(const z of [-1,-.5]){assert.equal(B.inverse(z,2),0);assert.equal(B.inverseCase(z,2),'zero-extension');}
 for(const z of [.5,1]){assert.equal(B.inverse(z,-2),Infinity);assert.equal(B.inverseCase(z,-2),'unbounded-extension');}
 assert.equal(B.inverse(0,0),1);assert.equal(B.inverseCase(1000,0),'overflow');assert.equal(B.inverseCase(-1000,0),'underflow');assert.equal(B.inverseCase(NaN,1),'invalid');
 assert.equal(B.inverse(-Infinity,-1),0);assert.equal(B.inverse(Infinity,1),Infinity);
});
test('profile likelihood follows the population variance formula on independent simple values',()=>{
 const x=[.5,1,1.5,2,5,8],logs=x.reduce((s,v)=>s+Math.log(v),0);
 for(const lambda of [-2,-1,0,.5,1,2]){
  const z=x.map(v=>lambda===0?Math.log(v):(v**lambda-1)/lambda),mean=z.reduce((s,v)=>s+v,0)/x.length;
  const variance=z.reduce((s,v)=>s+(v-mean)**2,0)/x.length,expected=-x.length/2*Math.log(variance)+(lambda-1)*logs;
  near(B.profile(x,lambda),expected);
 }
});
test('grid fitting is deterministic, uses the first exact tie and supports cancellation',()=>{
 const x=Array.from({length:300},(_,i)=>Math.exp(.8*Math.sin(i*.33)+.25*Math.cos(i*.87))),f=B.fit(x);
 assert.deepEqual(B.fit(x),f);assert.ok(f.boxcoxLambda>=-2&&f.boxcoxLambda<=2);near(f.boxcoxLambda*100,Math.round(f.boxcoxLambda*100));
 assert.deepEqual(f.grid,{min:-2,max:2,step:.01,points:401,refinement:false,ties:'first maximum'});
 const constant=B.fit([3,3,3]);assert.equal(constant.boxcoxLambda,-2);assert.equal(constant.constant,true);assert.match(constant.note,/not identifiable/);
 let calls=0;assert.throws(()=>B.fit(x,{stop:()=>++calls===3}),/stopped/);assert.equal(calls,3);
});
test('likelihood rescaling preserves the selected power across extreme measurement units',()=>{
 const x=Array.from({length:300},(_,i)=>Math.exp(.8*Math.sin(i*.33)+.25*Math.cos(i*.87))),lambda=B.fit(x).boxcoxLambda;
 for(const unit of [1e-150,1e-50,1,1e50,1e150])assert.equal(B.fit(x.map(v=>v*unit)).boxcoxLambda,lambda);
});
test('a broad value range does not make the log likelihood depend on the first observation',()=>{
 const x=[1,1e-16,1.5e-16,1e-12,.3,6,9,12],logs=x.map(Math.log),mean=logs.reduce((s,v)=>s+v,0)/x.length;
 const variance=logs.reduce((s,v)=>s+(v-mean)**2,0)/x.length,expected=-x.length/2*Math.log(variance)-logs.reduce((s,v)=>s+v,0);
 near(B.profile(x,0),expected);near(B.profile(x.slice().reverse(),0),expected);
 assert.equal(B.fit(x).boxcoxLambda,B.fit(x.slice().reverse()).boxcoxLambda);
});
test('the browser UMD path needs no Node module and gives the same fitted power',()=>{
 const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path'),ctx=vm.createContext({self:{}});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'..','boxcox.js'),'utf8'),ctx);
 const x=[.5,1,1.5,2,5,8],api=ctx.self.FrugalCastBoxCox;
 assert.equal(api.fit(x).boxcoxLambda,B.fit(x).boxcoxLambda);near(api.inverse(api.forward(8,.3),.3),8);
});
