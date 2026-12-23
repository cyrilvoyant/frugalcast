/* Descriptive diagnostics: independent numeric checks and engine-contract checks. */
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const SITE=process.env.FRUGALCAST_SITE||path.resolve(__dirname,'..');
const P=require(path.join(SITE,'plot-diagnostics.js')),D=require(path.join(SITE,'data-view.js')),E=require(path.join(SITE,'engine.js'));
const near=(a,b,tol=1e-12)=>assert.ok(Math.abs(a-b)<=tol,`${a} differs from ${b}`);
const model=(overrides={})=>({pred:[0,0,0],score:{mae:2,nrmse:.3,crps:1,nmbe:0},qq:{calib:[],normal:[],pit:[]},...overrides});
const horizon=(models,extra={})=>({h:1,y:[0,0,0],models,...extra});

test('reliability reports mean absolute calibration error, not signed cancellation',()=>{
 const h=horizon({a:model({qq:{calib:[[.1,.12],[.5,.4],[.9,.95]]}})});
 near(P.metric(h,'a','rel'),(.02+.1+.05)/3);
 h.models.a.qq.calib=[[.1,.15],[.5,.55]];near(P.metric(h,'a','rel'),.05);
 h.models.a.qq.calib=[];assert.equal(P.metric(h,'a','rel'),null);
});
test('QQ uses the scored test errors (as Jarque-Bera) and its tail gap keeps |normal quantile| >= 1.5',()=>{
 global.PredEngine=undefined;const E=require(path.join(__dirname,'..','engine.js'));
 const y=Array.from({length:200},(_,i)=>Math.sin(i)*3+10),pred=y.map((v,i)=>v+((i*37)%11-5)*0.3+(i===7?6:0));
 const h=horizon({a:model({pred})},{y,scored:Array.from({length:180},(_,i)=>i+10)});
 const pts=P.testQQ(h,'a');assert.equal(pts.length,50);
 const e=h.scored.map(i=>pred[i]-y[i]).sort((a,b)=>a-b),n=e.length,mu=e.reduce((s,v)=>s+v,0)/n,sd=Math.sqrt(e.reduce((s,v)=>s+(v-mu)**2,0)/(n-1));
 const q=p=>{const j=(n-1)*p,i=Math.floor(j);return e[i]+(e[Math.ceil(j)]-e[i])*(j-i);};
 pts.forEach(([x,v],k)=>{near(x,E.probit((2*k+1)/100));near(v,(q((2*k+1)/100)-mu)/sd);});
 const tail=pts.filter(([x])=>Math.abs(x)>=1.5);near(P.metric(h,'a','qq'),tail.reduce((s,[x,v])=>s+Math.abs(v-x),0)/tail.length);
 assert.deepEqual(P.testQQ(horizon({a:model({pred:[1,1,1]})},{y:[0,0,0]}),'a'),[]);
});
test('PIT flatness requires all ten finite bins and does not rank an absent diagnostic',()=>{
 const h=horizon({a:model({qq:{pit:[.2,0,...Array(8).fill(.1)]}})});
 near(P.metric(h,'a','pit'),.02);
 h.models.a.qq.pit=Array(10).fill(.1);near(P.metric(h,'a','pit'),0);
 h.models.a.qq.pit[0]=NaN;assert.equal(P.metric(h,'a','pit'),null);
 assert.deepEqual(P.ranking(h,['a'],'pit'),{ids:[],value:null});
});
test('Best uses its declared criterion, handles ties and leaves missing scores unavailable',()=>{
 const h=horizon({a:model({score:{mae:2,nmae:.2,nrmse:.3,crps:1,nmbe:-.04}}),b:model({score:{mae:1,nmae:.1,nrmse:.5,crps:1,nmbe:.01}}),c:model({score:{mae:NaN,nrmse:NaN,crps:NaN}})});
 assert.deepEqual(P.ranking(h,['a','b','c'],'fan'),{ids:['a','b'],value:1});
 assert.deepEqual(P.ranking(h,['a','b'],'sc'),{ids:['a'],value:.3});
 assert.deepEqual(P.ranking(h,['a','b'],'violin'),{ids:['b'],value:.1}); // nMAE
 assert.deepEqual(P.ranking(h,['a','b'],'hist'),{ids:['b'],value:.01}); // smallest |nMBE|, sign ignored
 assert.deepEqual(P.ranking(h,[],'sc'),{ids:[],value:null});
});
test('bias flag is strict above 0.05 for any model; advice is limited to the approved fits',()=>{
 const mods=Object.fromEntries(['ar','par','complexar','elmglm','elmlogmse','elmboxcox'].map(id=>[id,model({score:{nmbe:-.051}})]));
 const h=horizon(mods),ids=Object.keys(mods),cfg={prep:'none',annual:false,inputSelection:{method:'none'}};
 let b=P.bias(h,ids,cfg);assert.equal(b.length,6);assert.deepEqual(b.filter(r=>r.suggest).map(r=>r.id),['par','complexar']);
 for(const prep of ['center','standard','profile'])assert.ok(P.bias(h,ids,{...cfg,prep}).every(r=>!r.suggest));
 assert.equal(P.bias(h,['par'],{...cfg,annual:true})[0].suggest,false);
 assert.equal(P.bias(h,['complexar'],{...cfg,pca:true})[0].suggest,false);
 assert.equal(P.bias(h,['complexar'],{...cfg,inputSelection:{method:'pca'}})[0].suggest,false);
 h.models.complexar.fitted={complexRow:{P:[[1]]}};assert.equal(P.bias(h,['complexar'],cfg)[0].suggest,false);
 for(const v of [-.05,.05,NaN]){h.models.ar.score.nmbe=v;assert.deepEqual(P.bias(h,['ar'],cfg),[]);}
});
test('KDE and violin share signed errors on the scored mask, the sample sd and Silverman bandwidth',()=>{
 const errors=[-3,-1,0,2,7],y=Array(7).fill(10),pred=[7,999,9,10,12,17,-999],h=horizon({a:model({pred})},{y,scored:[0,2,3,4,5]});
 const saved=structuredClone(h),out=P.errorDistributions(h,['a'],D),r=out.items[0];
 assert.deepEqual(r.values,errors);near(r.mean,1);
 const sampleSD=Math.sqrt(errors.reduce((s,x)=>s+(x-1)**2,0)/4),bw=.9*Math.min(sampleSD,3/1.34)*5**(-.2);
 near(r.bandwidth,bw);assert.equal(out.grid.length,240);assert.equal(r.density.length,240);
 for(const i of [0,30,90,120,190,239]){
  const expected=errors.reduce((s,x)=>s+Math.exp(-.5*((out.grid[i]-x)/bw)**2),0)/(5*bw*Math.sqrt(2*Math.PI));
  near(r.density[i],expected,1e-14);
 }
 assert.deepEqual(h,saved);assert.equal(out.reason,null);
});
test('constant errors have no invented density; non-finite drawn errors are counted',()=>{
 const h=horizon({a:model({pred:[3,3,3]}),b:model({pred:[0,Infinity,NaN]})});
 const out=P.errorDistributions(h,['a','b'],D);
 assert.equal(out.items[0].constant,true);assert.equal(out.items[0].density,null);near(out.items[0].mean,3);
 assert.equal(out.items[1].excluded,2);assert.equal(out.items[1].n,1);
 assert.ok(out.lo<=0&&out.hi>=3);assert.ok(out.grid.every(Number.isFinite));
});
test('empty scored errors and unplottable numeric ranges give an explicit result',()=>{
 assert.match(P.errorDistributions(horizon({a:model()},{scored:[]}),['a'],D).reason,/No finite/);
 const wide=P.errorDistributions(horizon({a:model({pred:[-1e308,0,1e308]})}),['a'],D);
 assert.match(wide.reason,/too wide/);assert.deepEqual(wide.grid,[]);
 const tiny=P.errorDistributions(horizon({a:model({pred:[0,Number.MIN_VALUE,2*Number.MIN_VALUE]})}),['a'],D);
 assert.equal(tiny.items[0].density,null);assert.match(tiny.items[0].reason,/unavailable/);
});
test('violin verdict uses the existing Wilcoxon with the same solar mask and h-spaced targets',()=>{
 const n=50,y=Array(n).fill(100),h=horizon({a:model({pred:Array(n).fill(101)}),b:model({pred:Array(n).fill(102)})},{h:6,y,scored:[0,1,7,9,15,16,23,24,31,32,39,40,47]});
 const idx=E.spacedTargets(h.scored,h.h),w=E.wilcoxon(idx.map(i=>y[i]-h.models.a.pred[i]),idx.map(i=>y[i]-h.models.b.pred[i])),r=P.paired(h,['a','b'],E);
 assert.deepEqual(idx,[0,7,15,23,31,39,47]);assert.equal(r.targets,7);
 assert.deepEqual(r.pairs,[{a:'a',b:'b',p:w.p,n:w.n,zeros:w.zeros,significant:true,better:'a'}]);near(w.p,1/64);
 assert.deepEqual(P.paired(h,['a'],E).pairs,[]);
});
test('equal absolute errors are reported as no Wilcoxon evidence, with no fabricated p-value',()=>{
 const h=horizon({a:model({pred:[1,-1,1]}),b:model({pred:[-1,1,-1]})});
 const r=P.paired(h,['a','b'],E).pairs[0];assert.equal(r.n,0);assert.equal(r.zeros,3);assert.ok(Number.isNaN(r.p));assert.equal(r.significant,false);assert.equal(r.better,null);
});
test('legacy export diagnostics remain available while all six new plot choices are present',()=>{
 const app=fs.readFileSync(path.join(SITE,'app.js'),'utf8'),html=fs.readFileSync(path.join(SITE,'index.html'),'utf8');
 assert.match(app,/function plotTests\(h\)/);assert.match(html,/src="diagnostic-tests\.js/);
 // 2.0 (Cyril 2026-12-20): the fan chart on top, then a 2 x 2 grid: Coverage and width, reliability, forecast against observed, violin
 for(const kind of ['fan','cov','rel','sc','violin'])assert.match(html,new RegExp('class="dx" value="'+kind+'" checked'));
 for(const kind of ['pit','qq','hist'])assert.match(html,new RegExp('class="dx" value="'+kind+'">'));
 assert.ok(html.indexOf('plot-diagnostics.js')<html.indexOf('src="app.js'));
});
test('small KDE densities retain distinct readable axis labels',()=>{
 const vm=require('node:vm'),app=fs.readFileSync(path.join(SITE,'app.js'),'utf8'),labels=[];
 const start=app.indexOf('  function yAxis('),end=app.indexOf('  function xAxis(',start),formatter=app.match(/  const plotNumber = [^\r\n]+/)[0];
 const g={beginPath(){},moveTo(){},lineTo(){},stroke(){},fillText(s){labels.push(s);}};
 const ctx=vm.createContext({g,GRID:'#eee',MUTED:'#444',self:{FrugalCastPlotDiagnostics:P}});
 vm.runInContext(formatter+'\n'+app.slice(start,end)+'\nyAxis(g,52,10,300,250,0,.00672,4,plotNumber);',ctx);
 assert.deepEqual(labels,['0','0.002','0.004','0.006']);
});
