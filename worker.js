/* The page starts one coordinator. That worker can run at most four independent
   model workers. Serial fallback uses exactly the same engine and result schema. */
importScripts('boxcox.js?v=1.9.0', 'kalpha.js?v=1.7.1', 'filters.js?v=1.7.1', 'fm.js?v=2.0.0', 'engine.js?v=2.0.0');

/* FrugalCast-FM weights (2.0): downloaded only when the model is in the run, from this website (fm/), checked
   against the SHA-256 of fm/layout.json, then kept in the browser cache (Cache API). The series never leaves the page. */
async function loadFM() {
  if (PredEngine.fmReady()) return;
  const layout = await (await fetch('fm/layout.json?v=2.0.0', { cache: 'no-cache' })).json();
  const names = ['fm-core.bin', 'fm-B1.bin', 'fm-B2.bin'], total = names.reduce((s, n) => s + layout.files[n].bytes, 0);
  // 2.0 (Codex D6): the cache name and the URLs depend on the three SHA-256, so a new file of any of them is never mixed with old ones
  const tag = 'frugalcast-fm-' + names.map(n => layout.files[n].sha256.slice(0, 8)).join('');
  let cache = null;
  try { cache = self.caches ? await caches.open(tag) : null; if (cache) for (const k of await caches.keys()) if (k.startsWith('frugalcast-fm-') && k !== tag) await caches.delete(k); } catch (_) { cache = null; }
  let got = 0;
  const hex = b => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('');
  const one = async name => {
    const want = layout.files[name], url = 'fm/' + name + '?sha=' + want.sha256.slice(0, 16);
    const ok = b => b.byteLength === want.bytes && crypto.subtle.digest('SHA-256', b).then(d => hex(d) === want.sha256);
    let res = cache ? await cache.match(url) : null, buf = null, fromCache = false;
    if (res) { buf = await res.arrayBuffer(); if (await ok(buf)) fromCache = true; else { buf = null; try { await cache.delete(url); } catch (_) {} } } // a bad cached copy: download again now
    if (!buf) {
      res = await fetch(url);
      if (!res.ok) throw new Error(`FrugalCast-FM weights: ${name} could not be downloaded (HTTP ${res.status}).`);
      const reader = res.body.getReader(), out = new Uint8Array(want.bytes); let at = 0, last = 0;
      for (;;) { const { done, value } = await reader.read(); if (done) break; out.set(value, at); at += value.length; got += value.length;
        const now = Date.now(); if (now - last > 150) { last = now; self.postMessage({ type: 'progress', f: 0, text: `Downloading the FrugalCast-FM weights (once): ${(got / 1e6).toFixed(1)} of ${(total / 1e6).toFixed(1)} MB` }); } }
      buf = out.buffer;
    }
    if (!fromCache && !(await ok(buf))) throw new Error(`FrugalCast-FM weights: ${name} does not match its SHA-256; reload the page.`);
    if (!fromCache && cache) { try { await cache.put(url, new Response(buf.slice(0))); } catch (_) { /* private mode or full: kept for this run only */ } }
    else if (fromCache) got += want.bytes;
    return buf;
  };
  self.postMessage({ type: 'progress', f: 0, text: 'Loading the FrugalCast-FM weights' });
  const core = await one('fm-core.bin'), b1 = await one('fm-B1.bin'), b2 = await one('fm-B2.bin');
  const B = new Float64Array(2000 * 2424); B.set(new Float64Array(b1), 0); B.set(new Float64Array(b2), 1000 * 2424);
  PredEngine.setFM(FrugalCastFM.model(core, B), layout.files['fm-B1.bin'].sha256 + layout.files['fm-B2.bin'].sha256 + layout.files['fm-core.bin'].sha256);
}

async function run(job) {
  if (job.models.includes('fm') || job.future) {
    try { await loadFM(); } catch (err) { if (!job.models.some(id => id !== 'fm')) { self.postMessage({ type: 'error', message: err && err.message ? err.message : String(err) }); return; } }
  }
  runJob(job);
}

function runJob(job) {
  let last = 0; const finalInputs = new Map();
  try {
    const out = PredEngine.run(job, {
      capture: ({id,h,r,ctx}) => { finalInputs.set(h+':'+id,PredEngine.inputMetadata(id,r,ctx.cfg,h)); },
      progress: (f, text) => {
        const now = Date.now();
        if (now - last > 120 || f >= 1) {
          last = now;
          self.postMessage({ type: 'progress', f, text });
        }
      },
    });
    for(const horizon of out.horizons)for(const [id,m] of Object.entries(horizon.models)){const info=finalInputs.get(horizon.h+':'+id);if(info)m.finalInputs=info;}
    if (job.future && PredEngine.fmReady()) { // 2.0: FrugalCast-FM, the next 24 steps after the last value (no metric)
      try { out.fmFuture = PredEngine.fmFuture(job, job.future.levels); } catch (e) { out.fmFuture = { error: e.message }; }
    }
    self.postMessage({ type: 'done', out });
  } catch (err) {
    self.postMessage({ type: 'error', message: err && err.message ? err.message : String(err) });
  }
}

function merge(results) {
  const out = results[0];
  out.skipped = results.flatMap(result => result.skipped);
  for (const k of ['fm', 'fmFuture', 'fmCache']) { const r = results.find(result => result[k]); if (r) out[k] = r[k]; else delete out[k]; } // 2.0: FrugalCast-FM runs in one of the workers
  const warnings=results.flatMap(result=>result.modelWarnings||[]);
  if(warnings.length)out.modelWarnings=[...new Map(warnings.map(w=>[w.model+':'+w.code,w])).values()];
  const migrations=results.flatMap(result=>result.migrationNotes||[]);
  if(migrations.length)out.migrationNotes=[...new Set(migrations)];
  for (const [i, horizon] of out.horizons.entries()) {
    // every worker must have scored the same horizon on the same targets (Codex D3)
    for (const result of results) { const o = result.horizons[i]; if (!o || o.h !== horizon.h || o.t.length !== horizon.t.length || o.t.some((v, j) => v !== horizon.t[j])) throw new Error(`Parallel run: the models were not scored on the same targets at horizon ${horizon.h}; run again without the multi-core mode.`); }
    horizon.models = Object.assign({}, ...results.map(result => result.horizons[i].models));
  }
  return out;
}

function parallel(job, limit) {
  const tasks = job.models;
  const slots = [], progress = new Float64Array(tasks.length), results = new Array(tasks.length);
  let next = 0, finished = 0, closed = false;
  const close = () => {
    closed = true;
    for (const worker of slots) worker.terminate();
  };
  const fail = message => {
    if (closed) return;
    close();
    self.postMessage({ type: 'error', message });
  };
  const launch = worker => {
    const index = next++;
    worker.onerror = event => fail(event.message || 'A model worker stopped unexpectedly.');
    worker.onmessage = ({ data }) => {
      if (closed) return;
      if (data.type === 'error') return fail(data.message);
      if (data.type === 'progress') {
        progress[index] = data.f;
        const f = progress.reduce((sum, value) => sum + value, 0) / tasks.length;
        self.postMessage({ type: 'progress', f, text: data.text });
        return;
      }
      if (data.type !== 'done') return;
      progress[index] = 1;
      results[index] = data.out;
      if (++finished === tasks.length) {
        close();
        let merged; try { merged = merge(results); } catch (e) { self.postMessage({ type: 'error', message: e.message }); return; }
        self.postMessage({ type: 'done', out: merged });
      } else if (next < tasks.length) {
        launch(worker);
      }
    };
    worker.postMessage({ singleModel: true, job: { ...job, models: [tasks[index]], future: tasks[index] === 'fm' ? job.future : undefined, fmCache: tasks[index] === 'fm' ? job.fmCache : undefined } });
  };
  try {
    for (let i = 0; i < limit; i++) slots.push(new Worker(self.location.href));
  } catch (_) {
    close();
    run(job);
    return;
  }
  for (const worker of slots) launch(worker);
}

/* 2.0: the FrugalCast-FM panel of the page (slider): one worker kept while the panel is used, same engine and weights */
let panelJob = null;
async function fmPanel(d) {
  try { if (d.job) panelJob = d.job; await loadFM(); self.postMessage({ type: 'fmAt', id: d.id, out: d.kind === 'inspect' ? PredEngine.fmInspect(panelJob, d.t, d.h, d.levels) : PredEngine.fmFuture(panelJob, d.levels, d.t) }); }
  catch (e) { self.postMessage({ type: 'fmAt', id: d.id, out: { error: e && e.message ? e.message : String(e) } }); }
}

self.onmessage = ({ data }) => {
  if (data.fmPanel) return fmPanel(data);
  if (data.singleModel) return run(data.job);
  const limit = Math.min(4, data.models.length, self.navigator.hardwareConcurrency || 1);
  // Keep the experimental coordinator opt-in until numerical review is complete.
  // 2.0 (Codex D3): with FrugalCast-FM in the run, every model must be scored on the targets of its 96-value window;
  // separate workers would not know it, so such a run stays serial
  if (data.cfg.parallelWorkers === true && limit > 1 && typeof Worker === 'function' && !data.models.includes('fm')) return parallel(data, limit);
  run(data);
};
