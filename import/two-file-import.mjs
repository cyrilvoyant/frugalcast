/* Two independent reader workers. No learning/test data are applied before confirmation. */
import {preparePair} from './pair-core.mjs?v=1.9.0';
import {RULE_VERSION,parseDate,iso} from './import-core.mjs?v=1.9.0';
const $=id=>document.getElementById(id),root=$('impPair'),dlg=$('impDlg');
if(root&&dlg)init();
function init(){
 const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const card=(id,title)=>`<section class="pair-source" id="${id}-drop" aria-labelledby="${id}-title"><h3 id="${id}-title">${title}</h3><button type="button" class="btn" id="${id}-choose">Choose ${title.toLowerCase()}…</button><input id="${id}-file" type="file" accept=".csv,.txt,.nc,.nc4,.cdf,.h5,.hdf5" hidden><small id="${id}-name">or drop it here</small><label>CSV separator<select id="${id}-sep"><option value="auto">Automatic</option><option value=";">Semicolon</option><option value=",">Comma</option><option value="tab">Tab</option></select></label><label><input id="${id}-header" type="checkbox" checked> CSV has a header</label><label><input id="${id}-comma" type="checkbox"> Decimal comma in CSV</label><div id="${id}-selection" hidden><label>Time coordinate<select id="${id}-clock"></select></label><label>Variable (unit)<select id="${id}-variable"></select></label><p class="imp-cap" id="${id}-units"></p><label>Time step<select id="${id}-aggregation"><option value="0">Keep the file's step</option><option value="60">Hourly mean (all samples needed)</option><option value="1440">Daily mean (all samples needed)</option></select></label><label>Start, UTC<input id="${id}-start" type="text"></label><label>End, UTC, included<input id="${id}-end" type="text"></label><div id="${id}-points"></div></div><p id="${id}-status" class="imp-cap" role="status"></p></section>`;
 root.innerHTML=`<p>One site, one physical quantity, matching units and time steps. Each file keeps at most <span class="fc-cap${window.FC_maxSeries>10000?' fc-on':''}">${(window.FC_maxSeries||10000).toLocaleString('en')}</span> output values. Dates use UTC (or an ISO offset).</p><label>Learning share<input value="set by the two files" disabled></label><div class="pair-grid">${card('pair-learn','Learning file')}${card('pair-test','Test file')}</div><label class="pair-check"><input type="checkbox" id="pair-different"> The selected columns have different names but measure the same quantity.</label><label class="pair-check"><input type="checkbox" id="pair-unknown"> Where metadata are missing, I confirm the same site, quantity and units. No unit conversion is applied.</label><label class="pair-check"><input type="checkbox" id="pair-gap"> Without dates: Test (observed) starts later, not directly after learning.</label><p class="imp-cap">With dates, the page detects the separation. A later test has its own measured donors; the time between the files is never filled. Without dates, row order is used and the gap cannot be detected.</p><button class="btn" type="button" id="pair-check">Check and fill the two files</button><p class="pair-result" id="pair-result" role="status"></p><button class="btn primary" type="button" id="pair-apply" disabled>Apply both series</button>`;
 let revision=0,prepared=null,busy=false;
 const states=['pair-learn','pair-test'].map(id=>({id,worker:null,pending:new Map(),serial:0,version:0,file:null,opened:null,meta:null}));
 function invalidate(){revision++;prepared=null;$('pair-apply').disabled=true;$('pair-result').textContent='Check both selections before applying.';}
 const get=(s,k)=>$(s.id+'-'+k),say=(s,t)=>get(s,'status').textContent=t;
 function stop(s){s.worker?.terminate();s.worker=null;for(const p of s.pending.values())p.reject(Error('Reading cancelled.'));s.pending.clear();}
 function reader(s){stop(s);const w=new Worker(new URL('./reader-worker.js?v=1.9.0',import.meta.url));s.worker=w;w.onmessage=e=>{if(s.worker!==w)return;if(e.data.progress){say(s,e.data.progress);return;}const p=s.pending.get(e.data.id);if(!p)return;s.pending.delete(e.data.id);e.data.ok?p.resolve(e.data.value):p.reject(Error(e.data.error));};w.onerror=e=>{for(const p of s.pending.values())p.reject(Error(e.message||'File reader failed.'));s.pending.clear();};}
 function request(s,action,args={}){return new Promise((resolve,reject)=>{if(!s.worker)return reject(Error('Choose this file again.'));const id=++s.serial;s.pending.set(id,{resolve,reject});s.worker.postMessage({id,action,...args});});}
 function lock(v){busy=v;root.querySelectorAll('input,select,button').forEach(e=>{if(e.id!=='pair-apply')e.disabled=v||e.value==='set by the two files';});document.querySelectorAll('[name=importFilesMode]').forEach(e=>e.disabled=v);$('pair-apply').disabled=v||!prepared;for(const s of states)if(s.meta)for(const k of ['start','end','aggregation'])get(s,k).disabled=v||!!s.meta.noDates;}
 async function metadata(s){
  const version=s.version;const m=await request(s,'metadata',{timePath:get(s,'clock').value});if(version!==s.version)return;s.meta=m;
  get(s,'variable').replaceChildren(...m.variables.map(v=>new Option(v.label+' — '+(v.unitLabel||v.unit||'unit not stated'),v.path)));
  const other=states[0],name=other.meta?.variables.find(v=>v.path===get(other,'variable').value)?.columnName||get(other,'variable').value;
  const match=s===states[1]?m.variables.find(v=>(v.columnName||v.path)===name):null;
  const chosen=match||m.variables.find(v=>/^(ghi|cnt)$/i.test(v.columnName||v.path))||m.variables.find(v=>v.numeric&&!v.calendar)||m.variables[0];
  if(chosen)get(s,'variable').value=chosen.path;
  get(s,'start').value=m.first||'';get(s,'end').value=m.last||'';get(s,'selection').hidden=false;
  // Keep the original step by default in both files; aggregation is explicit.
  get(s,'aggregation').value='0';showVariable(s);invalidate();
 }
 function showVariable(s){
  const v=s.meta?.variables.find(v=>v.path===get(s,'variable').value);get(s,'units').textContent=v?`${v.label}: ${v.unitLabel||v.unit||'unit not stated'}. ${v.description||''}`:'';
  get(s,'points').replaceChildren();v?.shape?.forEach((n,axis)=>{if(axis===v.timeAxis||n===1)return;const l=document.createElement('label'),i=document.createElement('input');l.textContent='Point index, dimension '+(axis+1)+' (0–'+(n-1)+')';i.type='number';i.value='0';i.min='0';i.max=String(n-1);i.dataset.axis=axis;i.addEventListener('change',invalidate);l.append(i);get(s,'points').append(l);});
 }
 async function load(s,file){
  if(busy)return;invalidate();s.version++;s.file=file;s.meta=null;s.opened=null;get(s,'selection').hidden=true;lock(true);reader(s);say(s,'Reading locally…');
  try{s.opened=await request(s,'open',{file,header:get(s,'header').checked,separator:get(s,'sep').value==='tab'?'\t':get(s,'sep').value});get(s,'clock').replaceChildren(...s.opened.clocks.map(v=>new Option(v.label,v.path)));await metadata(s);get(s,'name').textContent=file.name+' · '+file.size.toLocaleString('en')+' bytes';say(s,'File read. Choose its variable and period.');}
  catch(e){say(s,e.message);}finally{lock(false);}
 }
 const selected=s=>{
  if(!s.meta)throw Error((s===states[0]?'Learning':'Test')+' file has not been read.');
  const indices={};for(const e of get(s,'points').querySelectorAll('input')){const n=Number(e.value);if(!Number.isInteger(n)||n<0||n>+e.max)throw Error('Choose a valid point index.');indices[e.dataset.axis]=n;}
  const settings={variable:get(s,'variable').value,aggregationMinutes:+get(s,'aggregation').value,decimalComma:get(s,'comma').checked,indices,pairMode:true,maxSeries:window.FC_maxSeries||10000};
  if(!s.meta.noDates){settings.start=iso(parseDate(get(s,'start').value));settings.end=iso(parseDate(get(s,'end').value));}
  return settings;
 };
 for(const s of states){
  get(s,'choose').onclick=()=>get(s,'file').click();get(s,'file').onchange=e=>{const f=e.target.files[0];e.target.value='';if(f)load(s,f);};
  const d=get(s,'drop');for(const type of ['dragenter','dragover'])d.addEventListener(type,e=>{if([...e.dataTransfer.types].includes('Files')){e.preventDefault();e.stopPropagation();d.classList.add('dragging');}});
  d.addEventListener('dragleave',()=>d.classList.remove('dragging'));d.addEventListener('drop',e=>{e.preventDefault();e.stopPropagation();d.classList.remove('dragging');if(e.dataTransfer.files.length!==1){say(s,'Drop exactly one file into this zone.');return;}load(s,e.dataTransfer.files[0]);});
  for(const k of ['sep','header'])get(s,k).onchange=()=>{if(s.file)load(s,s.file);};
  get(s,'clock').onchange=async()=>{if(busy)return;invalidate();lock(true);try{await metadata(s);}catch(e){say(s,e.message);}finally{lock(false);}};
  get(s,'variable').onchange=()=>{showVariable(s);invalidate();if(s===states[0]&&states[1].meta){const name=s.meta.variables.find(v=>v.path===get(s,'variable').value)?.columnName||get(s,'variable').value,match=states[1].meta.variables.find(v=>(v.columnName||v.path)===name);if(match){get(states[1],'variable').value=match.path;showVariable(states[1]);}}};
  for(const k of ['comma','aggregation','start','end'])get(s,k).addEventListener('change',invalidate);
 }
 for(const id of ['pair-different','pair-unknown','pair-gap'])$(id).onchange=invalidate;
 $('pair-check').onclick=async()=>{
  if(busy)return;invalidate();const token=revision;lock(true);
  try{
   const first=await request(states[0],'extract',{settings:selected(states[0])});first.position=states[0].opened.position||null;
   const gridFrom=first.times?{frequency:first.rawFrequency,originMs:first.times[0],originClockMs:first.times[0]+(first.offsetMs||0)}:null;
   const second=await request(states[1],'extract',{settings:{...selected(states[1]),gridFrom}});second.position=states[1].opened.position||null;
   const p=preparePair(first,second,{pageCheck:window.FC_pairCheck,undatedGap:$('pair-gap').checked,allowDifferentColumns:$('pair-different').checked,confirmUnknown:$('pair-unknown').checked});
   if(token!==revision)return;prepared=p;
   const percent=(n,d)=>(d?100*n/d:0).toFixed(2)+' %';
   $('pair-result').textContent=`Learning: ${p.counts.learning.toLocaleString('en')} values; ${p.counts.filledLearn} filled (${percent(p.counts.filledLearn,p.counts.learning)}).\nTest (observed): ${p.counts.test.toLocaleString('en')} values; ${p.counts.filledTest} filled (${percent(p.counts.filledTest,p.counts.test)}), excluded from scores.\n${p.gap?'Separate test: no data inserted between the files.':'Test follows learning; filling uses one continuous history.'}\n${p.unresolved?p.unresolved+' unresolved values: Apply is blocked.':'No unresolved values.'}`;
   if(p.unresolved)prepared=null;
  }catch(e){$('pair-result').textContent=String(e.message).replace(/^FCFill: /,'');prepared=null;}finally{lock(false);}
 };
 $('pair-apply').onclick=()=>{
  if(!prepared||busy)return;const p=prepared,lines=s=>s.values.map((v,i)=>(s.dates?s.dates[i]+';':'')+String(v)).join('\n');
  window.FC_IMPORT=null;$('learn').value=lines(p.learning);$('fore').value=lines(p.test);
  $('gap').checked=p.gap;$('learn').dispatchEvent(new Event('input',{bubbles:true}));$('fore').dispatchEvent(new Event('input',{bubbles:true}));
  if(!p.learning.dates){$('gap').checked=p.gap;$('gap').dispatchEvent(new Event('change',{bubbles:true}));}
  const f=p.frequency,n=p.counts.retained,year=f.kind==='daily'?365:f.kind==='weekly'?52:null;
  // 1.9.0 (final review M1): the same period rule as the one-file import (import-glue.js period())
  const Td=86400000/f.stepMs,T=f.kind==='intraday'?(Number.isInteger(Td)&&Td>=2&&Td<=10000?String(Td):'none'):f.kind==='monthly'?(12%f.stepMonths===0&&f.stepMonths<12?String(12/f.stepMonths):'none'):year&&n-(window.FC_learnNeed?.(year)||0)>=year?String(year):'none';
  if(p.learning.dates&&!$('T').disabled){$('T').value=T;$('T').dispatchEvent(new Event('input',{bubbles:true}));$('T').dispatchEvent(new Event('change',{bubbles:true}));}
  const source={...p.sources[0],name:p.sources.map(s=>s.fileName).join(' + '),licence:p.sources.map(s=>s.licence||'not stated').join(' / ')};
  const imp={rule:RULE_VERSION,filledLearn:p.learning.filled,filledTest:p.test.filled,source,sourceDetails:p.sources[0],inputFiles:p.sources,counts:p.counts,frequency:f,aggregation:p.aggregation,position:p.position,provenance:p.provenance,provenanceCoordinates:'current-series',firstTestDate:p.test.dates?.[0]||null};
  // 1.9.0 (final review M2): the Solar fields are set as in the one-file import (events, minute format, stamp of aggregated means)
  const setv=(id,v)=>{const e=$(id);if(!e)return;e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));},minute=d=>new Date(Date.parse(d)).toISOString().slice(0,16)+'Z';
  if(p.position){setv('solLat',String(p.position.lat));setv('solLon',String(p.position.lon));}
  if(p.learning.dates&&f.kind==='intraday'){setv('solStart',minute(p.learning.dates[0]));setv('solStartTest',p.gap?minute(p.test.dates[0]):'');}
  if((p.aggregation||[]).some(a=>a?.minutes)&&$('solStamp'))setv('solStamp','start');
  const irradiance=/^(ghi|gti|dhi|dni|bni|poa)$/i.test(String(source.variable).split('/').pop())&&/w\s*(m-?2|\/\s*m)/i.test(source.unit||'')&&f.kind==='intraday';
  if($('solar').checked!==!!(irradiance&&p.position))$('solar').click();
  window.FC_IMPORT=imp;$('exlabel').textContent='Imported: '+source.name+' · '+source.variable+' · one site';
  window.dispatchEvent(new CustomEvent('fc-import-applied',{detail:imp}));dlg.close();document.documentElement.style.overflow='';$('importBtn').focus();
 };
 function mode(){const two=document.querySelector('[name=importFilesMode]:checked').value==='two';root.hidden=!two;$('impOne').hidden=two;$('impApply').hidden=two;}
 document.querySelectorAll('[name=importFilesMode]').forEach(e=>e.addEventListener('change',mode));mode();
 dlg.addEventListener('close',()=>{if(busy){revision++;prepared=null;for(const s of states){stop(s);s.meta=null;s.opened=null;get(s,'selection').hidden=true;say(s,'Cancelled. Choose the file again.');}lock(false);}});
}
