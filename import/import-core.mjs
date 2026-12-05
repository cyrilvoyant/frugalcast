export const RULE_VERSION = 'frugalcast-import/2026-12-04';
const DAY = 86400000;
const MONTHS = d => d.getUTCFullYear() * 12 + d.getUTCMonth();
const finite = Number.isFinite;
export const scalar = v => (Array.isArray(v) || ArrayBuffer.isView(v)) && v.length === 1 ? v[0] : v;
const list = v => v === undefined ? [] : Array.isArray(v) || ArrayBuffer.isView(v) ? Array.from(v) : [v];
export function numeric(v) {
  if (typeof v === 'number') return v;
  if (typeof v === 'bigint') return Number.isSafeInteger(Number(v)) ? Number(v) : NaN;
  return typeof v === 'string' && /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(v.trim()) ? Number(v.trim()) : NaN;
}
function utc(year, month, day, h = 0, m = 0, s = 0, ms = 0) {
  const d = new Date(0); d.setUTCFullYear(year, month, day); d.setUTCHours(h, m, s, ms); return +d;
}
export function iso(t) { return new Date(t).toISOString(); }
export function parseDate(value) {
  const s = String(value).trim();
  const m = /^(\d{4})-(\d{2})(?:-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})?)?)?$/.exec(s);
  if (!m) throw Error(`Unrecognised date: ${s}`);
  const [y,mo,day,h,mi,se] = [m[1],m[2],m[3] || 1,m[4] || 0,m[5] || 0,m[6] || 0].map(Number);
  const raw=utc(y,mo-1,day,h,mi,se,Number((m[7]||'').padEnd(3,'0'))), d=new Date(raw);
  if(d.getUTCFullYear()!==y||d.getUTCMonth()!==mo-1||d.getUTCDate()!==day||h>23||mi>59||se>59) throw Error(`Invalid calendar date: ${s}`);
  const zone=m[8]; if(!zone||zone==='Z')return raw;
  const zh=Number(zone.slice(1,3)),zm=Number(zone.slice(4));
  if(zh>23||zm>59)throw Error(`Invalid UTC offset: ${s}`);
  return raw-(zone[0]==='+'?1:-1)*(zh*60+zm)*60000;
}
export function cfClock(attrs) {
  const calendar=String(scalar(attrs.calendar)||'standard').toLowerCase();
  if(!['standard','gregorian','proleptic_gregorian'].includes(calendar))throw Error(`Calendar ${calendar} is not supported by this prototype. No UTC conversion was made.`);
  const m=/^(seconds?|secs?|s|minutes?|mins?|hours?|days?|milliseconds?)\s+since\s+(.+)$/i.exec(String(scalar(attrs.units)||''));
  if(!m)throw Error('Time must have supported CF units, such as seconds since 1970-01-01.');
  const unit=m[1].toLowerCase();
  const factor=unit.startsWith('millisecond')?1:unit.startsWith('day')?DAY:unit.startsWith('hour')?3600000:unit.startsWith('min')?60000:1000;
  const base=parseDate(m[2].replace(/\s+(UTC|GMT)$/i,'Z'));
  return {calendar,units:String(scalar(attrs.units)),toUTC:v=>base+numeric(v)*factor};
}
export function decode(values, attrs={}) {
  const missing=[...list(attrs._FillValue),...list(attrs.missing_value)].map(numeric);
  const range=list(attrs.valid_range).map(numeric);
  const lo=attrs.valid_min===undefined?range[0]:numeric(scalar(attrs.valid_min));
  const hi=attrs.valid_max===undefined?range[1]:numeric(scalar(attrs.valid_max));
  const scale=attrs.scale_factor===undefined?1:numeric(scalar(attrs.scale_factor));
  const offset=attrs.add_offset===undefined?0:numeric(scalar(attrs.add_offset));
  if(!finite(scale)||!finite(offset))throw Error('Invalid scale_factor or add_offset.');
  const counts={}, reasons=[], decoded=[];
  for(const raw of values){
    const v=numeric(raw), why=[];
    if(!finite(v))why.push('not numeric or finite');
    else {
      if(missing.includes(v))why.push('missing marker');
      if((finite(lo)&&v<lo)||(finite(hi)&&v>hi))why.push('outside declared range');
    }
    const out=v*scale+offset;
    if(!why.length&&!finite(out))why.push('decoding overflow');
    for(const key of why)counts[key]=(counts[key]||0)+1;
    decoded.push(why.length?NaN:out); reasons.push(why);
  }
  return {values:decoded,reasons,counts};
}
function mode(values){const count=new Map();for(const v of values)count.set(v,(count.get(v)||0)+1);return [...count].sort((a,b)=>b[1]-a[1]||a[0]-b[0])[0]?.[0];}
function monthDate(key, anchor) {
  const y=Math.floor(key/12),m=key-y*12,day=anchor.endOfMonth?new Date(utc(y,m+1,0)).getUTCDate():anchor.day;
  const t=utc(y,m,day,anchor.h,anchor.mi,anchor.s,anchor.ms);
  if(new Date(t).getUTCMonth()!==m)throw Error('Monthly dates do not share a supported calendar anchor.');
  return t;
}
export function detectFrequency(times) {
  if(!times)return {kind:'none',label:'No dates'};
  if(times.length<2)throw Error('At least two dated values are needed.');
  for(let i=0;i<times.length;i++)if(!finite(times[i])||!finite(+new Date(times[i])))throw Error(`Invalid date at row ${i+1}.`);
  // 1.8.0 (Cyril, 2026-12-05): when the dates are not strictly increasing, a line-by-line search names the rows
  const bad=[];for(let i=1;i<times.length;i++)if(times[i]<=times[i-1])bad.push(i);
  if(bad.length){const show=bad.slice(0,5).map(i=>`row ${i+1} (${iso(times[i])}${times[i]===times[i-1]?', same date as the row before':', earlier than the row before'})`).join('; ');
    throw Error(`Dates must increase strictly: ${bad.length.toLocaleString('en')} row(s) are duplicates or out of order, for instance ${show}. Correct the source file first.`);}
  const delta=[];for(let i=1;i<times.length;i++)delta.push(times[i]-times[i-1]);
  const dates=times.map(t=>new Date(t)), a=dates[0];
  const anchor={day:a.getUTCDate(),h:a.getUTCHours(),mi:a.getUTCMinutes(),s:a.getUTCSeconds(),ms:a.getUTCMilliseconds(),
    endOfMonth:dates.every(d=>d.getUTCDate()===new Date(utc(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate())};
  const months=dates.map(MONTHS),monthDeltas=months.slice(1).map((v,i)=>v-months[i]);
  if(delta.every(v=>v>=27*DAY)&&monthDeltas.every(v=>v>0)&&dates.every(d=>
      (anchor.endOfMonth||d.getUTCDate()===anchor.day)&&d.getUTCHours()===anchor.h&&d.getUTCMinutes()===anchor.mi&&d.getUTCSeconds()===anchor.s)){
    const stepMonths=mode(monthDeltas);
    if(monthDeltas.some(v=>v%stepMonths))throw Error('Irregular calendar-month steps.');
    return {kind:'monthly',stepMonths,anchor,label:stepMonths===1?'Monthly':`Every ${stepMonths} months`};
  }
  const stepMs=mode(delta);
  // off-grid rows: dates whose phase (date mod step) differs from the most common phase; one shifted date = one row
  // (counting the step lengths named both neighbours of a single shifted date; Codex review, 2026-12-05)
  const phase=t=>((t%stepMs)+stepMs)%stepMs, ph=mode(times.map(phase));
  const off=[];for(let i=0;i<times.length;i++)if(Math.abs(phase(times[i])-ph)>1e-6&&Math.abs(Math.abs(phase(times[i])-ph)-stepMs)>1e-6)off.push(i);
  if(off.length)throw Error(`Dates are not on one regular time grid (step ${stepMs/60000} min): ${off.length.toLocaleString('en')} row(s) off the grid, for instance ${off.slice(0,5).map(i=>`row ${i+1} (${iso(times[i])})`).join('; ')}. They cannot be repaired by filling values.`);
  const kind=stepMs<DAY?'intraday':stepMs===DAY?'daily':stepMs===7*DAY?'weekly':'other';
  return {kind,stepMs,label:kind==='intraday'?`${stepMs/60000} minutes`:kind==='daily'?'Daily':kind==='weekly'?'Weekly':`${stepMs/DAY} days`};
}
// FrugalCast 1.8.0 integration (2026-12-04): maxLimit added so that FCFill.fillDated can grid page series of up to
// 50,000 slots (job files). The import window keeps the default 20,000; no other change to the prototype logic.
export function prepareSeries({values,times=null,attrs={},aggregationMinutes=0,limit=20000,maxLimit=20000,source={}}) {
  if(!values?.length)throw Error('No values in this selection.');
  if(times&&times.length!==values.length)throw Error('Time and value lengths differ.');
  if(!Number.isInteger(limit)||limit<2||limit>maxLimit)throw Error(`The preview limit must be between 2 and ${maxLimit.toLocaleString('en')} slots.`);
  const raw=decode(values,attrs), rawFrequency=detectFrequency(times);
  let out=[],outTimes=times?[]:null,outReasons=[],frequency=rawFrequency,omitted=0;
  let selectedSlots=0;
  if(!times){
    if(aggregationMinutes)throw Error('Aggregation needs dates.');
    omitted=Math.max(0,values.length-limit);out=raw.values.slice(omitted);outReasons=raw.reasons.slice(omitted);selectedSlots=values.length;
  }else if(rawFrequency.kind==='monthly'){
    if(aggregationMinutes)throw Error('Minute-based aggregation is not defined for monthly observations.');
    const keys=times.map(t=>MONTHS(new Date(t))),step=frequency.stepMonths;
    selectedSlots=Math.round((keys.at(-1)-keys[0])/step)+1;omitted=Math.max(0,selectedSlots-limit);
    const table=new Map(keys.map((key,i)=>[key,i]));
    for(let n=omitted;n<selectedSlots;n++){
      const key=keys[0]+n*step,index=table.get(key);outTimes.push(monthDate(key,frequency.anchor));
      out.push(index===undefined?NaN:raw.values[index]);outReasons.push(index===undefined?['missing timestamp']:raw.reasons[index]);
    }
  }else if(aggregationMinutes){
    const outputMs=aggregationMinutes*60000,step=rawFrequency.stepMs;
    if(!finite(outputMs)||outputMs<step||Math.abs(outputMs/step-Math.round(outputMs/step))>1e-8)throw Error('Choose an aggregation step which is a whole multiple of the source step.');
    const first=Math.floor(times[0]/outputMs)*outputMs,last=Math.floor(times.at(-1)/outputMs)*outputMs;
    selectedSlots=Math.round((last-first)/outputMs)+1;omitted=Math.max(0,selectedSlots-limit);
    const begin=first+omitted*outputMs,bins=new Map(),expected=Math.round(outputMs/step);
    for(let i=0;i<times.length;i++){
      const t=Math.floor(times[i]/outputMs)*outputMs;if(t<begin)continue;
      const bin=bins.get(t)||{count:0,sum:0,rawSum:0,scale:0,valid:0};bin.count++;
      if(finite(raw.values[i])){bin.valid++;const value=raw.values[i],magnitude=Math.abs(value);bin.rawSum+=value;
        if(magnitude>bin.scale){bin.sum=bin.sum*(bin.scale/magnitude)+value/magnitude;bin.scale=magnitude;}
        else if(bin.scale)bin.sum+=value/bin.scale;
      }bins.set(t,bin);
    }
    for(let t=begin;t<=last;t+=outputMs){
      const b=bins.get(t),complete=b?.count===expected&&b.valid===expected&&t>=times[0]&&t+outputMs<=times.at(-1)+step;
      out.push(complete?(finite(b.rawSum)?b.rawSum/expected:b.scale*(b.sum/expected)):NaN);outTimes.push(t);outReasons.push(complete?[]:['incomplete aggregate']);
    }
    frequency=detectFrequency(outTimes);
  }else{
    const step=rawFrequency.stepMs,first=times[0],last=times.at(-1);
    selectedSlots=Math.round((last-first)/step)+1;omitted=Math.max(0,selectedSlots-limit);
    const table=new Map(times.map((t,i)=>[t,i]));
    for(let n=omitted;n<selectedSlots;n++){
      const t=first+n*step,index=table.get(t);outTimes.push(t);out.push(index===undefined?NaN:raw.values[index]);outReasons.push(index===undefined?['missing timestamp']:raw.reasons[index]);
    }
  }
  const denominator=out.length,invalidBefore=out.filter(v=>!finite(v)).length;
  let leadingRemoved=0;while(leadingRemoved<out.length&&!finite(out[leadingRemoved]))leadingRemoved++;
  out=out.slice(leadingRemoved);outReasons=outReasons.slice(leadingRemoved);if(outTimes)outTimes=outTimes.slice(leadingRemoved);
  if(out.length<2)throw Error('Fewer than two usable slots remain after removing the initial missing values.');
  const measured=out.map(finite),reasonCounts={};for(const why of outReasons)for(const reason of why)reasonCounts[reason]=(reasonCounts[reason]||0)+1;
  const real=out.filter(finite);let min=Infinity,max=-Infinity;for(const value of real){min=Math.min(min,value);max=Math.max(max,value);}
  return {ruleVersion:RULE_VERSION,source,values:out,times:outTimes,measured,imputed:out.map(()=>false),
    donor:out.map(()=>null),method:out.map(()=>null),reasons:outReasons,frequency,rawFrequency,
    aggregation:{minutes:aggregationMinutes,method:aggregationMinutes?'mean of every expected valid sample':'none',completeOnly:true},limit,
    diagnostic:{rawValues:values.length,rawInvalid:raw.values.filter(v=>!finite(v)).length,rawReasonCounts:raw.counts,
      selectedSlots,omittedByLimit:omitted,denominator,invalidBefore,invalidPercent:100*invalidBefore/denominator,
      leadingRemoved,retained:out.length,invalidRemaining:out.filter(v=>!finite(v)).length,reasonCounts,constant:min===max}};
}
export function isoWeek(t){
  const d=new Date(t),weekday=d.getUTCDay()||7;
  const thursday=utc(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()+4-weekday),year=new Date(thursday).getUTCFullYear();
  return {year,week:Math.ceil(((thursday-utc(year,0,1))/DAY+1)/7),weekday};
}
function calendarKey(t,kind){const d=new Date(t);
  if(kind==='intraday')return `${d.getUTCHours()}:${d.getUTCMinutes()}:${d.getUTCSeconds()}:${d.getUTCMilliseconds()}`;
  if(kind==='daily')return `${d.getUTCMonth()}-${d.getUTCDate()}`;
  if(kind==='monthly')return String(d.getUTCMonth());
  if(kind==='weekly'){const w=isoWeek(t);return `${w.week}-${w.weekday}`;}
  return null;
}
export function fillSeries(input){
  const output={...input,values:input.values.slice(),imputed:input.imputed.slice(),donor:input.donor.slice(),method:input.method.slice()};
  const {times,measured,frequency}=input,kind=frequency.kind,buckets=new Map();
  if(times)for(let i=0;i<times.length;i++)if(measured[i]){
    const key=calendarKey(times[i],kind);if(key!==null){if(!buckets.has(key))buckets.set(key,[]);buckets.get(key).push(i);}
  }
  let lastMeasured=-1,filled=0;
  for(let start=0;start<input.values.length;){
    if(measured[start]){lastMeasured=start;start++;continue;}
    let end=start+1;while(end<input.values.length&&!measured[end])end++;
    const length=end-start;
    for(let i=start;i<end;i++){
      let donor=-1,method='';
      if(length<3||!times){donor=lastMeasured;method='persistence';}
      else{
        const target=new Date(times[i]);
        const key=kind==='daily'&&target.getUTCMonth()===1&&target.getUTCDate()===29?'1-28':calendarKey(times[i],kind);
        const candidates=buckets.get(key)||[];
        // Binary search the most recent original measurement before this target.
        let lo=0,hi=candidates.length;while(lo<hi){const mid=(lo+hi)>>1;if(candidates[mid]<i)lo=mid+1;else hi=mid;}
        for(let j=lo-1;j>=0;j--){const at=candidates[j];
          const previousYear=kind==='weekly'?isoWeek(times[at]).year:new Date(times[at]).getUTCFullYear();
          const targetYear=kind==='weekly'?isoWeek(times[i]).year:target.getUTCFullYear();
          if(kind==='intraday'||previousYear<targetYear){donor=at;break;}
        }
        method=kind==='intraday'?'previous measured UTC day at this time':`previous measured year (${kind})`;
        if(kind==='daily'&&target.getUTCMonth()===1&&target.getUTCDate()===29)method+='; 29 February → 28 February';
      }
      if(donor>=0&&measured[donor]){output.values[i]=input.values[donor];output.imputed[i]=true;output.donor[i]=donor;output.method[i]=method;filled++;}
    }
    start=end;
  }
  output.diagnostic={...input.diagnostic,filled,filledPercent:100*filled/input.diagnostic.denominator,
    invalidRemaining:output.values.filter(v=>!finite(v)).length};
  return output;
}
export function exportPreview(series,ratio=.7,cutIndex=null,from=0){
  // from (1.8.0): oldest learning values left out, so the test can start at midnight when both series are near 10,000.
  if(!(ratio>0&&ratio<1))throw Error('Learning share must be between 0 and 1.');
  if(series.diagnostic.invalidRemaining)throw Error(`${series.diagnostic.invalidRemaining} value(s) remain unresolved. No series were applied.`);
  if(cutIndex!==null&&(!Number.isInteger(cutIndex)||cutIndex<1||cutIndex>=series.values.length))throw Error('The split must leave at least one learning value and one test value.');
  const cut=cutIndex??Math.max(1,Math.min(series.values.length-1,Math.floor(series.values.length*ratio)));
  if(!Number.isInteger(from)||from<0||from>=cut)throw Error('The learning series must keep at least one value.');
  if(cut-from>10000||series.values.length-cut>10000)throw Error('At most 10,000 values are allowed in each series. Adjust the split before applying.');
  const part=(from,to)=>({values:series.values.slice(from,to),dates:series.times?.slice(from,to).map(iso)||null,
    measuredMask:series.measured.slice(from,to),imputedMask:series.imputed.slice(from,to),
    scoreEligibleMask:series.measured.slice(from,to)});
  return {format:'frugalcast-import-preview/1',ruleVersion:RULE_VERSION,
    note:'Import prototype only. This is not a job for the published forecasting engine. Observed-target masks require integration.',
    source:series.source,frequency:series.frequency,aggregation:series.aggregation,limit:series.limit,
    diagnostic:series.diagnostic,split:{learningShare:(cut-from)/(series.values.length-from),learning:cut-from,droppedOldest:from,test:series.values.length-cut,
      firstTestDate:series.times?iso(series.times[cut]):null,
      testTargetsExcluded:series.imputed.slice(cut).filter(Boolean).length},
    series:{learning:part(from,cut),test:part(cut,series.values.length)},
    provenance:series.imputed.flatMap((imputed,i)=>imputed&&i>=from?[{index:i,donorIndex:series.donor[i],
      date:series.times?iso(series.times[i]):null,donorDate:series.times?iso(series.times[series.donor[i]]):null,
      method:series.method[i],donorAgeSteps:i-series.donor[i]}]:[])};
}
