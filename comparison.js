/* Same scored targets as the engine. No forecast or interval is recomputed. */
(function(root){
  function compare(h, key) {
    if (!['niceS','mae','rmse'].includes(key)) throw Error('Unknown comparison metric');
    const n = h.persistence.n;
    if (!n) return {n:0};
    const candidates=Object.keys(h.models).filter(id=>id!=='persistence' &&
      h.models[id].score.n===n && Number.isFinite(h.models[id].score[key]));
    candidates.sort((a,b)=>h.models[a].score[key]-h.models[b].score[key]);
    const reference=key==='niceS' ? 1 : h.persistence[key];
    const id=h.models.yours ? 'yours' : candidates[0];
    if (!id || !candidates.includes(id) || !Number.isFinite(reference)) return {n,unavailable:true};
    const value=h.models[id].score[key];
    const best=candidates.filter(k=>h.models[k].score[key]===h.models[candidates[0]].score[key]);
    const gain=reference>0 ? (reference-value)/reference : null;
    // NICE already encodes the persistence baseline. Compare the next competing method instead.
    if (key==='niceS') {
      const other=candidates.find(k=>k!==id);
      const runner=other ? {id:other,value:h.models[other].score[key]} : null;
      const gap=runner ? Math.abs(value-runner.value) : null;
      return {n,id,value,reference,best,excluded:h.y.length-n,runner,gap};
    }
    return {n,id,value,reference,gain,best,excluded:h.y.length-n};
  }
  if(typeof module==='object'&&module.exports) module.exports=compare;
  else root.compareForecasts=compare;
})(globalThis);
