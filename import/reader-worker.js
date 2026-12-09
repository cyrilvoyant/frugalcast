if(typeof self.FrugalCastVariables==='undefined')importScripts('../variables.js?v=1.9.0');
const VF=self.FrugalCastVariables;
let state=null,core=null;
const plain=v=>{
  if(typeof v==='bigint')return Number.isSafeInteger(Number(v))?Number(v):String(v);
  if(ArrayBuffer.isView(v)||Array.isArray(v))return Array.from(v,plain);
  return v;
};
const wantedAttrs=['units','standard_name','long_name','axis','calendar','_FillValue','missing_value','scale_factor','add_offset','valid_min','valid_max','valid_range','_Netcdf4Dimid','_Netcdf4Coordinates'];
function hAttrs(object,names=wantedAttrs){const result={};for(const name of names)if(object.attrs[name])result[name]=plain(object.attrs[name].value);return result;}
function notify(text){postMessage({progress:text});}
async function smallHash(file){if(file.size>2000000)return null;const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());return Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');}
async function openCSV(file,header,separator){
  if(file.size>32*1024*1024)throw Error('CSV files above 32 MiB are outside this prototype. Keep only the columns and period needed.');
  const {parseCSV}=await import('./csv-reader.mjs'),csv=parseCSV(await file.text(),{header,separator}),sha256=await smallHash(file);
  const clocks=csv.names.flatMap((name,index)=>csv.rows.slice(0,100).some(row=>/^\d{4}-\d{2}(?:-\d{2}|\s*(?:Z|[+-]\d{2}:?\d{2})?$)/i.test(row[index]?.trim()))?[{path:'csv:'+index,label:name,index}]:[]);
  clocks.push({path:'__none',label:'No dates · row order only'});
  const bike=sha256==='a6bcf826782d3c0fbfdcbeead17cd0884185a0dafe8ff10cd48a874ee7ba18be';
  state={file,format:'CSV',csv,sha256,clocks,global:bike?{id:'uci-bike-day',title:'Capital Bikeshare daily rentals',license:'https://creativecommons.org/licenses/by/4.0/',publisher_institution:'UCI Machine Learning Repository',metadata_link:'https://archive.ics.uci.edu/dataset/275/bike+sharing+dataset'}:{title:file.name}};
  return {format:state.format,file:{name:file.name,size:file.size},global:state.global,clocks,separator:csv.separator,header};
}
// 1.8.0 (Cyril, 2026-12-05): the station position is read at every import (a one-value latitude/longitude variable,
// else equal geospatial_*_min/max global attributes); the page uses it only when "Solar series" is ticked.
function stationPosition(variables,global,readOne){
  const num=x=>{const v=Number(Array.isArray(x)?x[0]:x);return Number.isFinite(v)?v:null;};
  const fromVar=(names,standard)=>{const v=variables.find(x=>(names.test(x.path.split('/').pop())||String(core.scalar(x.attrs.standard_name)||'')===standard)&&x.shape.reduce((a,b)=>a*b,1)===1);
    if(!v)return null;try{return num(readOne(v));}catch{return null;}};
  const fromGlobal=k=>{const a=num(global[`geospatial_${k}_min`]),b=global[`geospatial_${k}_max`]===undefined?a:num(global[`geospatial_${k}_max`]);return a!==null&&a===b?a:null;};
  let lat=fromVar(/^(lat|latitude)$/i,'latitude'),lon=fromVar(/^(lon|long|longitude)$/i,'longitude'),from='a latitude/longitude variable of the file';
  if(lat===null||lon===null){lat=fromGlobal('lat');lon=fromGlobal('lon');from='the geospatial attributes of the file';}
  if(lat===null||lon===null||Math.abs(lat)>90||lon<-180||lon>360)return null;
  if(lon>180)lon-=360;
  const r4=x=>Math.round(x*1e4)/1e4; // float32 noise: 4 decimals = about 10 m
  return {lat:r4(lat),lon:r4(lon),from};
}
async function openFile(file,header=true,separator='auto'){
  core ||= await import('./import-core.mjs?v=1.9.0');
  if(/\.(csv|txt)$/i.test(file.name))return openCSV(file,header,separator);
  const magic=new Uint8Array(await file.slice(0,8).arrayBuffer());
  const hdf=magic[0]===137&&String.fromCharCode(...magic.slice(1,4))==='HDF';
  const classic=String.fromCharCode(...magic.slice(0,3))==='CDF';
  // A web address may not end in .csv (for example …/files/NAME/content): plain text is read as CSV.
  if(!hdf&&!classic){const head=new Uint8Array(await file.slice(0,4096).arrayBuffer());if(head.length&&head.every(b=>b===9||b===10||b===13||b>=32))return openCSV(file,header,separator);}
  if(!hdf&&!classic)throw Error('This prototype accepts NetCDF classic/64-bit offset and NetCDF-4/HDF5 files. The file signature is different.');
  notify('Reading the file header locally…');
  const variables=[];
  if(hdf){
    if(typeof h5wasm==='undefined')importScripts('./vendor/h5wasm/dist/iife/h5wasm.js');
    const {FS}=await h5wasm.ready;
    try{FS.mkdir('/import');}catch{}
    const safeName=file.name.replace(/[\\/]/g,'_');
    const local=new File([file],safeName,{lastModified:file.lastModified});
    FS.mount(FS.filesystems.WORKERFS,{files:[local]},'/import');
    const handle=new h5wasm.File('/import/'+safeName,'r');
    function walk(group,prefix='',depth=0){
      if(depth>8)throw Error('Groups deeper than eight levels are outside this prototype.');
      for(const name of group.keys()){
        const path=prefix+name,object=handle.get(path);
        if(typeof object.keys==='function')walk(object,path+'/',depth+1);
        else if(object.shape){
          if(variables.length>=500)throw Error('More than 500 datasets: select a smaller file for this prototype.');
          variables.push({path,shape:Array.from(object.shape),attrs:hAttrs(object),dtype:String(object.dtype)});
        }
      }
    }
    walk(handle);
    const global=hAttrs(handle,['id','title','license','publisher_name','publisher_institution','references','metadata_link','geospatial_lat_min','geospatial_lon_min','geospatial_lat_max','geospatial_lon_max']);
    state={file,format:'NetCDF-4 / HDF5',variables,global,handle,
      scalar(v){const x=handle.get(v.path).value;return ArrayBuffer.isView(x)||Array.isArray(x)?Array.from(x):[x];},
      read(v,start,stop,timeAxis=0,indices={}){
        const slices=v.shape.map((size,axis)=>axis===timeAxis?[start,stop]:[Number(indices[axis]||0),Number(indices[axis]||0)+1]);
        return Array.from(handle.get(v.path).slice(slices));
      }};
  }else{
    if(file.size>32*1024*1024)throw Error('The classic reader in this prototype buffers files up to 32 MiB. NetCDF-4 uses partial file reads. Choose a smaller classic file.');
    notify('Loading the classic reader…');
    const {NetCDFReader}=await import('./vendor/netcdfjs/lib/index.js');
    const reader=new NetCDFReader(await file.arrayBuffer());
    const dimensions=reader.dimensions.map((d,i)=>({...d,size:i===reader.recordDimension.id?reader.recordDimension.length:d.size}));
    for(const variable of reader.variables){
      const attrs=Object.fromEntries(variable.attributes.map(a=>[a.name,a.value]));
      variables.push({path:variable.name,shape:variable.dimensions.map(i=>dimensions[i].size),dimensionIds:variable.dimensions,attrs,dtype:variable.type});
    }
    const cached=new Map();
    function flatData(v){
      if(cached.has(v.path))return cached.get(v.path);
      const raw=reader.getDataVariable(v.path),original=reader.variables.find(item=>item.name===v.path),flatten=value=>Array.isArray(value)?value.flat(Infinity):[value];
      // Record variables contain one row per record, possibly with padding.
      const width=v.shape.slice(1).reduce((a,b)=>a*b,1),count=v.shape.reduce((a,b)=>a*b,1);
      const flat=original.record?raw.flatMap(row=>flatten(row).slice(0,width)):flatten(raw).slice(0,count);
      cached.set(v.path,flat);return flat;
    }
    state={file,format:'NetCDF-3 '+reader.version,variables,global:Object.fromEntries(reader.globalAttributes.map(a=>[a.name,a.value])),
      read(v,start,stop,timeAxis=0,indices={}){
        const all=flatData(v),out=[];
        for(let i=start;i<stop;i++){
          const coords=v.shape.map((_,axis)=>axis===timeAxis?i:Number(indices[axis]||0));
          let offset=0;for(let axis=0;axis<coords.length;axis++)offset=offset*v.shape[axis]+coords[axis];
          out.push(all[offset]);
        }
        return out;
      }};
  }
  const clocks=variables.filter(v=>v.shape.length===1&&(/\bsince\b/i.test(String(core.scalar(v.attrs.units)||''))||String(core.scalar(v.attrs.axis)||'').toUpperCase()==='T'));
  if(!clocks.length)throw Error('No one-dimensional CF time coordinate was found. No time axis was invented.');
  state.clocks=clocks;
  state.sha256=await smallHash(file);
  state.position=stationPosition(variables,state.global,v=>state.scalar?state.scalar(v):state.read(v,0,1,-1));
  return {format:state.format,file:{name:file.name,size:file.size},global:state.global,position:state.position,
    clocks:clocks.map(v=>({path:v.path,label:v.path,units:core.scalar(v.attrs.units)}))};
}
function metadata(timePath){
  if(state.format==='CSV')return csvMetadata(timePath);
  const time=state.clocks.find(v=>v.path===timePath)||state.clocks[0],clock=core.cfClock(time.attrs),n=time.shape[0];
  if((time.attrs.scale_factor!==undefined&&core.numeric(core.scalar(time.attrs.scale_factor))!==1)||
     (time.attrs.add_offset!==undefined&&core.numeric(core.scalar(time.attrs.add_offset))!==0))throw Error('Packed time coordinates (scale_factor, add_offset on time) are not supported. Use an unpacked CF time coordinate.');
  if(n<2)throw Error('The time coordinate has fewer than two values.');
  const first=state.read(time,0,Math.min(8,n)).map(clock.toUTC),last=state.read(time,Math.max(0,n-2),n).map(clock.toUTC);
  const firstDate=core.iso(first[0]),lastDate=core.iso(last.at(-1));
  if(last.at(-1)<=first[0])throw Error('Time is not increasing in this prototype.');
  const timeId=core.scalar(time.attrs._Netcdf4Dimid),classicDimension=time.dimensionIds?.[0];
  const data=[];
  for(const v of state.variables){
    if(v.path===time.path||!v.shape.length||/^S|char|string/i.test(v.dtype))continue;
    const coordinates=v.attrs._Netcdf4Coordinates,ids=Array.isArray(coordinates)?coordinates:[coordinates];
    let axis=timeId!==undefined?ids.indexOf(timeId):-1;
    if(axis<0&&classicDimension!==undefined)axis=v.dimensionIds?.indexOf(classicDimension)??-1;
    if(axis<0){const matching=v.shape.map((size,index)=>size===n?index:-1).filter(i=>i>=0);if(matching.length===1)axis=matching[0];}
    if(axis<0||v.shape[axis]!==n)continue;
    const info=VF.netcdfField(v.path,{units:core.scalar(v.attrs.units),longName:core.scalar(v.attrs.long_name),standardName:core.scalar(v.attrs.standard_name)});
    data.push({...v,timeAxis:axis,...info});
  }
  if(!data.length)throw Error('No numeric variable sharing this time coordinate was found.');
  state.selection={time,clock,n,data};
  return {timePath:time.path,first:firstDate,last:lastDate,count:n,stepMs:first[1]-first[0],variables:data};
}
function csvMetadata(timePath){
  const selected=state.clocks.find(v=>v.path===timePath)||state.clocks[0],hasDates=selected.path!=='__none';
  // An entirely blank dated row has no date to align. Neighbouring timestamps
  // reveal any missing grid slots; an undated blank remains an explicit slot.
  const rows=hasDates?state.csv.rows.filter(row=>row.some(value=>value.trim())):state.csv.rows;
  const times=hasDates?rows.map(row=>core.parseDate(row[selected.index])):null;
  const offsetMs=hasDates?core.commonOffsetMs(rows.map(row=>row[selected.index])):0; // 1.9.0 (R6): calendar on the written dates
  const frequency=times?core.detectFrequency(times.map(t=>t+offsetMs),offsetMs):{kind:'none'};
  const variables=state.csv.names.flatMap((name,index)=>index===selected.index?[]:[{path:String(index),...VF.csvField(name,state.global.id),columnName:name,shape:[rows.length],timeAxis:0,index,
    // Used only to propose a first variable: a numeric column that is not a station code or a calendar part.
    numeric:rows.slice(0,200).filter(row=>row[index]?.trim()).every(row=>Number.isFinite(Number(row[index].trim().replace(',','.'))))&&rows.slice(0,200).some(row=>row[index]?.trim()),
    calendar:/^(year|yr|month|mo|mnth|day|dy|day_of_month|doy|hour|hr|minute|min|second|sec|date|time|from|to|instant|index|id)$/i.test(name.trim())}]);
  state.selection={rows,times,data:variables,clock:selected,n:rows.length,offsetMs};
  return {timePath:selected.path,noDates:!hasDates,first:times?core.iso(times[0]):'',last:times?core.iso(times.at(-1)):'',
    count:rows.length,stepMs:frequency.stepMs||0,offsetMs,variables};
}
function bound(target,upper){
  const {time,clock,n}=state.selection;let lo=0,hi=n;
  while(lo<hi){const mid=(lo+hi)>>1,t=clock.toUTC(state.read(time,mid,mid+1)[0]);
    if(!Number.isFinite(t))throw Error('Non-finite time coordinate.');
    if(t<target||(upper&&t===target))lo=mid+1;else hi=mid;
  }return lo;
}
// start and end as the window sends them (core.iso): years beyond 0000-9999 are written -000001 or +010000
const readBound=s=>{const t=String(s);if(/^[+-]\d{6}-/.test(t)){const v=Date.parse(t);if(Number.isFinite(v))return v;}return core.parseDate(t);};
function extract(settings){
  const keep=2*(settings.maxSeries||10000); // 1.9.0: twice the page limit per series (10,000, or 50,000 after the hidden unlock)
  // Pair mode keeps the start until the shared Fill decides whether the files follow.
  // The one-file path calls exactly the original prepareSeries, with unchanged options.
  const prepare=data=>{
    if(!settings.pairMode)return core.prepareSeries(data);
    const p=core.prepareSeries({...data,gridFrom:settings.gridFrom||null,keepLeading:true,allowSingle:true});
    p.pairOriginalTimes=data.aggregationMinutes?p.times:data.times;
    p.position=state.position||null;return p;
  };
  if(state.format==='CSV'){
    const {rows,times,data}=state.selection,v=data.find(v=>v.path===settings.variable);if(!v)throw Error('Choose a CSV value column.');
    let indices=rows.map((_,i)=>i);
    if(times){const from=readBound(settings.start),to=readBound(settings.end);if(to<from)throw Error('End date is earlier than start date.');indices=indices.filter(i=>times[i]>=from&&times[i]<=to);}
    if(indices.length>2000000)throw Error('More than two million raw CSV rows selected. Choose a smaller file.');
    const values=indices.map(i=>{const cell=rows[i][v.index];return settings.decimalComma?cell.replace(',', '.'):cell;});
    return prepare({values,times:times?indices.map(i=>times[i]):null,aggregationMinutes:times?settings.aggregationMinutes:0,limit:keep,maxLimit:keep,offsetMs:times?state.selection.offsetMs:0,
      source:{fileName:state.file.name,fileBytes:state.file.size,sourceURL:state.sourceURL,format:'CSV',variable:v.columnName||v.name||v.label,variableLabel:v.label,unit:v.unit,unitLabel:v.unitLabel,description:v.description,sha256:state.sha256,
        licence:state.global.license||'not specified',attribution:state.global.publisher_institution||'',metadataLink:state.global.metadata_link||'',
        header:state.csv.header,separator:state.csv.separator,decimal:settings.decimalComma?',':'.',clockColumn:state.selection.clock.label}});
  }
  const {time,clock,data}=state.selection,v=data.find(v=>v.path===settings.variable);
  if(!v)throw Error('Select a variable from this file.');
  const begin=readBound(settings.start),end=readBound(settings.end);
  if(end<begin)throw Error('End date is earlier than start date.');
  let first=bound(begin,false),stop=bound(end,true);const selectedRawStart=first;
  if(stop-first<2)throw Error('At least two source values are needed in this interval.');
  for(const [axis,index]of Object.entries(settings.indices||{})){
    if(!Number.isInteger(index)||index<0||index>=v.shape[Number(axis)])throw Error('Point index is outside the selected dimension.');
  }
  // Avoid reading the entire time series just to discard all but the last output slots.
  if(settings.aggregationMinutes){
    const last=clock.toUTC(state.read(time,stop-1,stop)[0]);
    const cutoff=last-(keep+1)*settings.aggregationMinutes*60000;
    if(cutoff>begin)first=Math.max(first,bound(cutoff,false));
  }else first=Math.max(first,stop-(keep+1));
  if(stop-first>2000000)throw Error('This selection needs more than two million raw values. Choose a shorter interval or a finer output step for this prototype.');
  notify(`Reading ${(stop-first).toLocaleString('en')} selected values locally…`);
  const times=state.read(time,first,stop).map(clock.toUTC),values=state.read(v,first,stop,v.timeAxis,settings.indices);
  const t0=first>selectedRawStart?clock.toUTC(state.read(time,selectedRawStart,selectedRawStart+1)[0]):null;
  return countSkipped(prepare({values,times,attrs:v.attrs,aggregationMinutes:settings.aggregationMinutes,limit:keep,maxLimit:keep,
    source:{fileName:state.file.name,fileBytes:state.file.size,sourceURL:state.sourceURL,format:state.format,variable:v.path,variableLabel:v.label,unit:v.unit,unitLabel:v.unitLabel,description:v.description,
      title:state.global.title||state.file.name,licence:state.global.license||'not specified',
      attribution:state.global.publisher_name||state.global.publisher_institution||'',metadataLink:state.global.metadata_link||'',
      sha256:state.sha256||null,hashNote:state.sha256?'Full small-file SHA-256':'Not computed: avoid buffering a large file in this prototype',
      timeUnits:core.scalar(time.attrs.units),calendar:core.scalar(time.attrs.calendar)||'standard',
      timeCoordinate:time.path,sourcePointIndices:settings.indices||{},rawStartIndex:first,rawStopIndexExclusive:stop,
      sourceValues:state.selection.n,selectedRawStartIndex:selectedRawStart,readerSkippedRawRows:first-selectedRawStart,
      variableAttributes:v.attrs,reader:state.format.startsWith('NetCDF-4')?'h5wasm 0.10.3':'netcdfjs 4.0.0',
      originalStart:settings.start,originalEnd:settings.end,
      notes:'Actual selected time values checked. Global coverage attributes were not used as a clock.'}}),t0,settings.aggregationMinutes);
}
// The reader skips the oldest raw values before prepareSeries: count the left-out output steps from the first selected date.
function countSkipped(r,t0,agg){
  const S=agg?agg*60000:r.rawFrequency?.stepMs,d=r.diagnostic;if(t0==null||!r.times?.length||!(S>0))return r;
  const firstOut=r.times[0]-d.leadingRemoved*S,total=Math.max(0,Math.floor(firstOut/S)-Math.floor(t0/S));
  if(total>d.omittedByLimit){d.selectedSlots+=total-d.omittedByLimit;d.omittedByLimit=total;}return r;
}
onmessage=async event=>{
  const {id,action,...args}=event.data;
  try{
    let value;
    if(action==='open'){value=await openFile(args.file,args.header!==false,args.separator||'auto');state.sourceURL=args.sourceURL||null;}
    else if(action==='metadata')value=metadata(args.timePath);
    else if(action==='extract')value=extract(args.settings);
    else throw Error('Unknown import request.');
    postMessage({id,ok:true,value});
  }catch(error){postMessage({id,ok:false,error:error.message||String(error)});}
};
