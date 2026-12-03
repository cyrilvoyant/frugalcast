import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire, Module} from 'node:module';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
const require=createRequire(import.meta.url),filename=fileURLToPath(new URL('../engine.js',import.meta.url));
globalThis.self=globalThis;
require('../example.js');
const engine=require('../engine.js'),source=readFileSync(filename,'utf8');
function instrument(text){const m=new Module(filename);m.filename=filename;m.paths=Module._nodeModulePaths(fileURLToPath(new URL('..',import.meta.url)));m._compile(text,filename);return m.exports;}
const uniform=instrument(source.replace('if (!Number.isFinite(hw)) return a.fill(1 / L);','return a.fill(1 / L); // TEST ONLY, never a production option'));
const ex=globalThis.PRED_EXAMPLE,train=ex.learn.slice(-1800),values=ex.forecast.slice(0,120),T=+ex.T;
function config(prep){return {T,gap:false,weekly:false,annual:false,horizons:[3],lbOpts:engine.inputOptions(T),inputSelection:{method:'none',keep:50},opt:{inputs:false,neurons:false,ridge:false,smooth:true},nhOpts:[10],ncand:1,ncandFixed:1,lbFixed:6,nhFixed:10,lamFixed:1e-6,act:'sigmoid',qlo:.1,qhi:.9,bandKind:'conformal',bandAsym:true,bandPhase:true,norm:'sd',prep,clip:false,seed:42,folds:5};}
for(const prep of ['none','center','standard','profile'])test(`uniform lag weights preserve complete forecasts and intervals: ${prep}`,()=>{
 const c=config(prep),a=engine.run({train,test:values,models:Object.keys(engine.MODELS),cfg:structuredClone(c)});c.inputSelection={method:'attention',keep:50};const b=uniform.run({train,test:values,models:Object.keys(engine.MODELS),cfg:c});
 for(const[id,m]of Object.entries(a.horizons[0].models))for(const field of ['pred','lo','hi'])assert.deepEqual(b.horizons[0].models[id][field],m[field],`${id}/${field}`);
});
test('disjoint-series clock origin is independent of the fit cutoff',()=>{
 const E=instrument(source.replace('  E.nwGate = nwGate;','  E.nwGate = nwGate; E.testPreparedContext=preparedContext; E.testClock=timeFeat;'));
 const cfg={T:24,gap:true,gapSameDay:true,weekly:true,annual:true,prep:'standard'},raw=Float64Array.from({length:1400},(_,i)=>10+Math.sin(i/9));
 const full=E.testPreparedContext(raw,1008,cfg),fold=E.testPreparedContext(raw,500,cfg,1008);
 assert.equal(fold.Ntr,500);assert.equal(fold.pos(600),600);assert.equal(fold.pos(1100),92);
 for(const j of [499,500,600,1007,1008,1100])assert.deepEqual(E.testClock(fold,j),E.testClock(full,j));
});
