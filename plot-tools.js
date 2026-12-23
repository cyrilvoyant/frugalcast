/* UI-only helpers: shared time window and vector capture of the existing canvas renderer. */
(function(root){'use strict';
 const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
 function exportMenu(key){return `<details class="figure-export"><summary aria-label="Export this figure: PNG or SVG" title="Export this figure: PNG or SVG"><svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><path d="M6 8V3h12v5M6 17H3V9h18v8h-3M6 14h12v7H6z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><circle cx="17.5" cy="11" r=".8" fill="currentColor"/></svg></summary><div role="menu" aria-label="Figure format"><button type="button" role="menuitem" data-plot-export="${esc(key)}" data-format="png">PNG</button><button type="button" role="menuitem" data-plot-export="${esc(key)}" data-format="svg">SVG</button></div></details>`;}
 const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
 class Viewport{
  constructor(total,size){this.total=Math.max(0,Math.floor(total));this.defaultSize=clamp(Math.round(size)||1,Math.min(2,this.total),this.total);this.span=this.defaultSize;this.start=Math.max(0,Math.floor((this.total-this.span)/2));}
  pan(start){this.start=clamp(Math.round(start)||0,0,Math.max(0,this.total-this.span));return this;}
  resize(size,anchor=.5){const at=this.start+(this.span-1)*anchor;this.span=clamp(Math.round(size)||1,Math.min(2,this.total),this.total);return this.pan(at-(this.span-1)*anchor);}
  select(a,b){if(this.total<2)return this;const lo=clamp(Math.min(a,b),0,this.total-1),hi=clamp(Math.max(a,b),0,this.total-1);this.span=clamp(Math.round(hi-lo)+1,2,this.total);return this.pan(lo);}
  zoom(factor){return this.resize(this.span*factor);}
  reset(){this.span=this.defaultSize;return this.pan(Math.floor((this.total-this.span)/2));} // middle of the series (Cyril, 2026-12-09)
  get end(){return Math.min(this.total,this.start+this.span);}
  toJSON(){return {first:this.start,last:this.end,total:this.total};}
 }
 function brush(canvas,getView,changed){
  if(!canvas||canvas.dataset.fcBrush)return;canvas.dataset.fcBrush='1';canvas.tabIndex=0;canvas.style.touchAction='pan-y';
  if (!canvas.hasAttribute('aria-label')) canvas.setAttribute('aria-label', 'Time plot');
  canvas.setAttribute('aria-description', 'Drag left or right to zoom. Use plus and minus to zoom, the arrow keys to move, or Home or double-click to reset.');
  let down=null,overlay=null;
  const clean=()=>{if(overlay)overlay.remove();overlay=null;down=null;};
  const frac=x=>{const r=canvas.getBoundingClientRect();return clamp((x-r.left-64)/Math.max(1,r.width-78),0,1);};
  canvas.addEventListener('pointerdown',e=>{if(e.button!==0||getView().total<2)return;down={x:e.clientX,y:e.clientY,a:frac(e.clientX),range:getView().toJSON(),active:false,id:e.pointerId};});
  canvas.addEventListener('pointermove',e=>{
   if(!down)return;const dx=e.clientX-down.x,dy=e.clientY-down.y;
   if(!down.active){if(Math.abs(dy)>8&&Math.abs(dy)>Math.abs(dx)){clean();return;}if(Math.abs(dx)<6)return;down.active=true;canvas.setPointerCapture?.(e.pointerId);
    overlay=document.createElement('div');overlay.className='fc-brush';canvas.parentElement.style.position='relative';canvas.parentElement.append(overlay);}
   e.preventDefault();const r=canvas.getBoundingClientRect(),p=canvas.parentElement.getBoundingClientRect(),a=down.a,b=frac(e.clientX);
   Object.assign(overlay.style,{left:(r.left-p.left+64+Math.min(a,b)*(r.width-78))+'px',top:(r.top-p.top)+'px',width:(Math.abs(a-b)*(r.width-78))+'px',height:r.height+'px'});
  });
  canvas.addEventListener('pointerup',e=>{if(!down)return;const d=down,b=frac(e.clientX);clean();if(d.active){const n=d.range.last-d.range.first;getView().select(d.range.first+Math.round(d.a*(n-1)),d.range.first+Math.round(b*(n-1)));changed();}});
  canvas.addEventListener('pointercancel',clean);canvas.addEventListener('lostpointercapture',clean);
  canvas.addEventListener('dblclick',e=>{e.preventDefault();getView().reset();changed();});
  canvas.addEventListener('keydown',e=>{const v=getView();if(e.key==='Home')v.reset();else if(e.key==='+'||e.key==='=')v.zoom(.5);else if(e.key==='-')v.zoom(2);else if(e.key==='ArrowLeft')v.pan(v.start-Math.max(1,Math.round(v.span*.1)));else if(e.key==='ArrowRight')v.pan(v.start+Math.max(1,Math.round(v.span*.1)));else return;e.preventDefault();changed();});
 }
 const mul=(m,n)=>[m[0]*n[0]+m[2]*n[1],m[1]*n[0]+m[3]*n[1],m[0]*n[2]+m[2]*n[3],m[1]*n[2]+m[3]*n[3],m[0]*n[4]+m[2]*n[5]+m[4],m[1]*n[4]+m[3]*n[5]+m[5]];
 const num=n=>Number.isFinite(n)?String(+n.toPrecision(12)):'0';
 function record(native,width,height,ratio=1){
  let state={transform:[1,0,0,1,0,0],dash:[],clip:null},stack=[],d='',hasPoint=false;const nodes=[],defs=[];
  const props=['fillStyle','strokeStyle','lineWidth','font','textAlign','textBaseline','lineJoin','lineCap','globalAlpha'];for(const k of props)state[k]=native[k];
  const matrix=()=>`matrix(${state.transform.map(num).join(' ')})`;
  const alpha=(color,kind)=>{const s=String(color),m=/^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(s);return m?`${kind}="rgb(${m[1]},${m[2]},${m[3]})" ${kind}-opacity="${m[4]}"`:`${kind}="${esc(s)}"`;};
  const style=(fill,stroke)=>`${fill?alpha(state.fillStyle,'fill'):'fill="none"'} ${stroke?alpha(state.strokeStyle,'stroke'):'stroke="none"'}${stroke?` stroke-width="${num(state.lineWidth)}" stroke-linejoin="${esc(state.lineJoin||'miter')}" stroke-linecap="${esc(state.lineCap||'butt')}"${state.dash.length?` stroke-dasharray="${state.dash.map(num).join(' ')}"`:''}`:''}${state.globalAlpha!==1?` opacity="${num(state.globalAlpha)}"`:''}`;
  const add=html=>nodes.push(state.clip?`<g clip-path="url(#${state.clip})">${html}</g>`:html);
  const methods={
   beginPath(){d='';hasPoint=false;},closePath(){d+=' Z';},moveTo(x,y){if([x,y].every(Number.isFinite)){d+=` M${num(x)} ${num(y)}`;hasPoint=true;}},
   lineTo(x,y){if([x,y].every(Number.isFinite)){d+=` ${hasPoint?'L':'M'}${num(x)} ${num(y)}`;hasPoint=true;}},
   rect(x,y,w,h){d+=` M${num(x)} ${num(y)}h${num(w)}v${num(h)}h${num(-w)}Z`;hasPoint=true;},
   arc(x,y,r,a,b,ccw=false){
    if(![x,y,r,a,b].every(Number.isFinite)||r<0)return;const full=Math.abs(b-a)>=2*Math.PI,delta=ccw?-((a-b)%(2*Math.PI)+2*Math.PI)%(2*Math.PI):((b-a)%(2*Math.PI)+2*Math.PI)%(2*Math.PI);
    const sx=x+r*Math.cos(a),sy=y+r*Math.sin(a);d+=` ${hasPoint?'L':'M'}${num(sx)} ${num(sy)}`;hasPoint=true;
    if(full){const mx=x-r*Math.cos(a),my=y-r*Math.sin(a);d+=` A${num(r)} ${num(r)} 0 1 ${ccw?0:1} ${num(mx)} ${num(my)} A${num(r)} ${num(r)} 0 1 ${ccw?0:1} ${num(sx)} ${num(sy)}`;}
    else d+=` A${num(r)} ${num(r)} 0 ${Math.abs(delta)>Math.PI?1:0} ${ccw?0:1} ${num(x+r*Math.cos(a+delta))} ${num(y+r*Math.sin(a+delta))}`;
   },
   quadraticCurveTo(a,b,x,y){d+=` Q${[a,b,x,y].map(num).join(' ')}`;},bezierCurveTo(...a){d+=' C'+a.map(num).join(' ');},
   stroke(){add(`<path d="${d.trim()}" transform="${matrix()}" ${style(false,true)}/>`);},
   fill(){add(`<path d="${d.trim()}" transform="${matrix()}" ${style(true,false)}/>`);},
   fillRect(x,y,w,h){add(`<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" transform="${matrix()}" ${style(true,false)}/>`);},
   strokeRect(x,y,w,h){add(`<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" transform="${matrix()}" ${style(false,true)}/>`);},
   clearRect(){nodes.length=0;defs.length=0;},
   fillText(text,x,y,maxWidth){const fm=/(\d+(?:\.\d+)?)px\s+(.+)/.exec(state.font||'12px sans-serif'),anchor={center:'middle',right:'end',end:'end'}[state.textAlign]||'start',base={middle:'central',top:'text-before-edge',bottom:'text-after-edge',hanging:'hanging'}[state.textBaseline]||'alphabetic';
    const limited=Number.isFinite(maxWidth)&&native.measureText(String(text)).width>maxWidth?` textLength="${num(maxWidth)}" lengthAdjust="spacingAndGlyphs"`:'';
    add(`<text x="${num(x)}" y="${num(y)}" transform="${matrix()}" ${alpha(state.fillStyle,'fill')} font-family="${esc(fm?.[2]||'sans-serif')}" font-size="${fm?.[1]||12}" font-weight="${/\b(bold|[6-9]00)\b/.test(state.font)?'700':'400'}" text-anchor="${anchor}" dominant-baseline="${base}"${limited}>${esc(text)}</text>`);
   },
   setLineDash(a){state.dash=Array.from(a);},save(){stack.push({...state,transform:state.transform.slice(),dash:state.dash.slice()});},restore(){if(stack.length)state=stack.pop();},
   translate(x,y){state.transform=mul(state.transform,[1,0,0,1,x,y]);},scale(x,y){state.transform=mul(state.transform,[x,0,0,y,0,0]);},rotate(a){state.transform=mul(state.transform,[Math.cos(a),Math.sin(a),-Math.sin(a),Math.cos(a),0,0]);},
   transform(...m){state.transform=mul(state.transform,m);},setTransform(...m){state.transform=m;},
   clip(){const id='fcclip'+defs.length;defs.push(`<clipPath id="${id}"><path d="${d.trim()}" transform="${matrix()}"/></clipPath>`);state.clip=id;}
  };
  const context=new Proxy(native,{get(t,k){if(k in methods)return(...a)=>{methods[k](...a);return typeof t[k]==='function'?t[k](...a):undefined;};const v=t[k];return typeof v==='function'?v.bind(t):v;},set(t,k,v){if(props.includes(k))state[k]=v;t[k]=v;return true;}});
  return {context,toSVG(title='',description=''){return `<svg xmlns="http://www.w3.org/2000/svg" width="${num(width)}" height="${num(height)}" viewBox="0 0 ${num(width)} ${num(height)}" role="img"><title>${esc(title)}</title><desc>${esc(description)}</desc><defs>${defs.join('')}</defs><rect width="100%" height="100%" fill="white"/><g transform="scale(${num(1/ratio)})">${nodes.join('')}</g></svg>`;},operations:()=>nodes.length};
 }
 function download(blob,name){const a=document.createElement('a'),u=URL.createObjectURL(blob);a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),3000);}
 const api={Viewport,brush,record,download,esc,exportMenu};if(typeof module==='object'&&module.exports)module.exports=api;else root.FrugalCastPlots=api;
})(typeof self!=='undefined'?self:this);
