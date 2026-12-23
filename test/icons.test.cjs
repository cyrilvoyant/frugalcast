const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('path');
const S=process.env.FRUGALCAST_SITE||path.resolve(__dirname,'..'),I=require(path.join(S,'icons.js')),E=require(path.join(S,'engine.js'));
test('every model has a drawing and a short caption',()=>{
 for(const id of [...Object.keys(E.MODELS),'yours']){const s=I.svg(id);assert.match(s,/^<svg[^>]+aria-hidden="true">.+<\/svg>$/,id);assert.doesNotMatch(s,/NaN|undefined/,id);assert.ok(I.label(id).length>5&&I.label(id).length<=40,id);
  const n=I.level(id);assert.ok(n>=1&&n<=5,id);assert.equal(I.gauge(id).split('class="on"').length-1,n,id);}
});
