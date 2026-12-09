/* Two files, one site. Reader plans are unfilled; FCFill is also used by the page. */
import {fillDated,formatDate} from './fcfill.mjs?v=1.9.0';
const finite=Number.isFinite,idx=a=>a.flatMap((v,i)=>v?[i]:[]);
export const textOf=(p,original=false)=>{
 const times=original?(p.pairOriginalTimes||p.times):p.times,values=original&&p.pairOriginalTimes?times.map(()=>1):p.values;
 return values.map((v,i)=>(times?formatDate(times[i],p.frequency.kind,p.offsetMs||0)+';':'')+(finite(v)?String(v):'NaN')).join('\n');
};
const unit=s=>String(s||'').trim().toLowerCase().replace(/\s+/g,' ').replace(/²/g,'2');
const known=u=>u&&!['source units','not specified','unknown','unit not stated'].includes(u);
export function checkIdentity(a,b,{allowDifferentColumns=false,confirmUnknown=false}={}){
 const sa=a.source,sb=b.source,ua=unit(sa.unit),ub=unit(sb.unit),notes=[];
 if(sa.variable!==sb.variable&&!allowDifferentColumns)throw Error('Different column names. Select the same variable in both files, or confirm that the selected columns measure the same quantity.');
 if(known(ua)&&known(ub)&&ua!==ub)throw Error(`Different units (${sa.unit} / ${sb.unit}). Convert the source files to the same units first; no conversion is applied here.`);
 const A=a.position,B=b.position;
 if(A&&B&&(!finite(A.lat)||!finite(A.lon)||!finite(B.lat)||!finite(B.lon)||Math.abs(A.lat-B.lat)>1e-6||Math.abs(A.lon-B.lon)>1e-6))throw Error('The files have different site positions. Two-file import uses one site only.');
 if(!known(ua)||!known(ub))notes.push('At least one file does not state its units.');
 if(!A||!B)notes.push('At least one file does not state its site position.');
 if(notes.length&&!confirmUnknown)throw Error(notes.join(' ')+' Confirm the same site, quantity and units before applying.');
 return {notes,position:A||B||null};
}
const CAP=()=>globalThis.FC_maxSeries||10000; // 1.9.0: values per file, 50,000 after the hidden unlock in app.js
export function preparePair(a,b,{pageCheck,undatedGap=false,...identity}={}){
 const checked=checkIdentity(a,b,identity);
 if(!!a.times!==!!b.times)throw Error('Both files need dates, or neither file does. Select the same time-coordinate convention.');
 for(const [p,label]of [[a,'Learning file'],[b,'Test file']]){
  if(p.diagnostic.omittedByLimit||p.source.readerSkippedRawRows)throw Error(label+': selection too long. Choose a smaller period; two-file import never silently removes earlier values.');
 }
 if(typeof pageCheck!=='function')throw Error('The shared page checks are not ready.');
 const check=pageCheck(textOf(a,true),textOf(b,true));
 if(check.error)throw Error(check.error);
 // The checked learning grid includes its missing slots. A missing slot inside
 // that file must not make an equally long separation between files look contiguous.
 const gridCheck=a.times?pageCheck(textOf(a),textOf(b)):check;
 if(gridCheck.error)throw Error(gridCheck.error);
 const gap=a.times?!gridCheck.follows:!!undatedGap;
 if(a.times&&b.times[0]<=a.times.at(-1))throw Error('Test (observed) must start strictly after the learning series. The files overlap.');
 const dates=p=>p.times?p.times.map(t=>formatDate(t,p.frequency.kind,p.offsetMs||0)):null;
 const call=(p,gridFrom=null,allowSingle=false)=>fillDated(dates(p),p.values,{maxSlots:CAP()+(p.times?0:p.values.findIndex(finite)),gridFrom,allowSingle});
 let parts,nL;
 if(gap){
  if(!finite(b.values[0]))throw Error('The separate test starts with a missing value and has no earlier test measurement to copy. Its origin is kept; correct its source.');
  const A=call(a);parts=[A,call(b,A.gridFrom,!!b.times)];nL=A.values.length;
 }else{
  const all={values:a.values.concat(b.values),times:a.times?a.times.concat(b.times):null,frequency:a.frequency,offsetMs:a.offsetMs||0};
  const r=fillDated(dates(all),all.values,{maxSlots:4*CAP()+(all.times?0:Math.max(0,all.values.findIndex(finite)))});
  let last=-1;r.row.forEach((v,i)=>{if(v>=0&&v<a.values.length)last=i;});nL=last+1;parts=[r];
 }
 const values=parts.flatMap(p=>p.values),filled=parts.flatMap(p=>p.filled),times=a.times?parts.flatMap(p=>p.times):null;
 if(nL<1||values.length<=nL)throw Error('Both files must keep at least one value.');
 if(nL>CAP()||values.length-nL>CAP())throw Error(`At most ${CAP().toLocaleString('en')} retained values per file after filling. Choose a smaller period.`);
 const unresolved=values.filter(v=>!finite(v)).length;
 const slice=(lo,hi)=>({values:values.slice(lo,hi),dates:times?times.slice(lo,hi).map(t=>formatDate(t,(lo?b:a).frequency.kind,(lo?b:a).offsetMs||0)):null,filled:idx(filled.slice(lo,hi))});
 const provenance=[];let shift=0;
 for(const p of parts){p.filled.forEach((f,i)=>{if(f)provenance.push({index:shift+i,donorIndex:p.donor[i]===null?null:shift+p.donor[i],method:p.method[i],date:times?new Date(times[shift+i]).toISOString():null,donorDate:times&&p.donor[i]!==null?new Date(times[shift+p.donor[i]]).toISOString():null});});shift+=p.values.length;}
 return {learning:slice(0,nL),test:slice(nL,values.length),gap,unresolved,frequency:parts[0].frequency,position:checked.position,notes:checked.notes,provenance,
  counts:{learning:nL,test:values.length-nL,retained:values.length,rawValues:a.diagnostic.rawValues+b.diagnostic.rawValues,rawInvalid:a.diagnostic.rawInvalid+b.diagnostic.rawInvalid,
   filled:filled.filter(Boolean).length,filledLearn:filled.slice(0,nL).filter(Boolean).length,filledTest:filled.slice(nL).filter(Boolean).length,unresolved,
   inserted:parts.reduce((n,p)=>n+p.counts.inserted,0),cutAtStart:parts.reduce((n,p)=>n+p.counts.leadingRemoved,0)},
  sources:[a.source,b.source],aggregation:[a.aggregation,b.aggregation]};
}
