/* 2.0 (Cyril 2026-12-20): Your forecasts from a file, in their own import window (like the import of the two series).
   Same reader as the learning and test files (reader-worker.js), same date rules, no filling:
   a missing forecast stays missing. The dated lines go into the "Your forecasts" box, where the
   same check as for typed lines runs (dates of the series, horizon, learning and test counts). */
import {parseDate, iso} from './import-core.mjs?v=1.9.0';
import {formatDate} from './fcfill.mjs?v=1.9.0';

const $ = id => document.getElementById(id);
if ($('yoursImport')) setUp();

function setUp() {
  const dlg = document.createElement('dialog');
  dlg.id = 'yoursDlg'; dlg.setAttribute('aria-labelledby', 'yiTitle');
  dlg.innerHTML = `<form novalidate onsubmit="return false">
  <div class="imp-head"><div><h2 id="yiTitle">Import your forecasts</h2>
    <p class="imp-sub">NetCDF (.nc) or CSV, with a date column. Dates: UTC (or an ISO offset). Read in this browser: the file is never uploaded.</p>
    <p class="imp-sub">One date and one forecast per line, on the learning period (for your interval) and on the test period (scored). The date is that of the forecast value. Missing forecasts are never filled.</p></div>
    <button type="button" class="imp-x" id="yi-close" aria-label="Close the window">&times;</button></div>
  <div class="imp-body">
    <section class="imp-step"><h3><span class="imp-n">1</span>Source</h3>
      <div class="imp-drop" id="yi-drop"><button type="button" class="btn" id="yi-choose">Choose a file on your computer…</button><input id="yi-file" type="file" accept=".csv,.txt,.nc,.nc4,.cdf,.h5,.hdf5" hidden> <span id="yi-name">or drop it here</span></div>
      <div class="yours-row"><label>CSV separator <select id="yi-sep"><option value="auto">Automatic</option><option value=";">Semicolon</option><option value=",">Comma</option><option value="tab">Tab</option></select></label>
      <label class="chk"><input type="checkbox" id="yi-header" checked> CSV has a header</label>
      <label class="chk"><input type="checkbox" id="yi-comma"> decimal comma</label></div>
    </section>
    <section class="imp-step" id="yi-sel" hidden><h3><span class="imp-n">2</span>Forecast and period</h3>
      <div class="yours-row"><label>Date column <select id="yi-clock"></select></label>
      <label>Forecast column <select id="yi-var"></select></label>
      <label>From (UTC) <input id="yi-start"></label><label>To (UTC) <input id="yi-end"></label></div>
    </section>
    <section class="imp-step"><h3><span class="imp-n">3</span>Check</h3><p class="yi-status" id="yi-status" role="status">Open a file to begin.</p></section>
  </div>
  <div class="imp-foot"><span class="imp-hint">The lines go into the Your forecasts box, where they are checked against the dates of the two series.</span>
    <button type="button" class="btn" id="yi-cancel">Cancel</button><button type="button" class="btn primary sm" id="yi-apply" disabled>Apply</button></div></form>`;
  document.body.append(dlg);
  const box = dlg;
  const close = () => { dlg.close(); document.documentElement.style.overflow = ''; $('yoursImport').focus(); };
  $('yoursImport').onclick = () => { if (!dlg.open) dlg.showModal(); document.documentElement.style.overflow = 'hidden'; };
  $('yi-close').onclick = close; $('yi-cancel').onclick = close;
  dlg.addEventListener('close', () => { document.documentElement.style.overflow = ''; });

  let worker = null, serial = 0, file = null, meta = null, ready = null;
  const waiting = new Map();
  const say = t => { $('yi-status').textContent = t; };

  // the reader runs in its own worker, as for the learning and test files
  function startReader() {
    if (worker) worker.terminate();
    worker = new Worker(new URL('./reader-worker.js?v=2.0.0', import.meta.url));
    worker.onmessage = e => {
      if (e.data.progress) { say(e.data.progress); return; }
      const p = waiting.get(e.data.id); if (!p) return;
      waiting.delete(e.data.id); e.data.ok ? p.resolve(e.data.value) : p.reject(Error(e.data.error));
    };
  }
  const ask = (action, args = {}) => new Promise((resolve, reject) => { const id = ++serial; waiting.set(id, {resolve, reject}); worker.postMessage({id, action, ...args}); });

  async function readColumns() {
    meta = await ask('metadata', {timePath: $('yi-clock').value});
    $('yi-var').replaceChildren(...meta.variables.map(v => new Option(v.label + (v.unitLabel || v.unit ? ' — ' + (v.unitLabel || v.unit) : ''), v.path)));
    const guess = meta.variables.find(v => /forecast|pred|yours?/i.test(v.columnName || v.path)) || meta.variables.find(v => v.numeric && !v.calendar);
    if (guess) $('yi-var').value = guess.path;
    $('yi-start').value = meta.first || ''; $('yi-end').value = meta.last || '';
  }

  async function open(f) {
    file = f; meta = null; ready = null; $('yi-apply').disabled = true; $('yi-sel').hidden = true; startReader(); say('Reading locally…');
    try {
      const sep = $('yi-sep').value === 'tab' ? '\t' : $('yi-sep').value;
      const opened = await ask('open', {file, header: $('yi-header').checked, separator: sep});
      $('yi-clock').replaceChildren(...opened.clocks.map(c => new Option(c.label, c.path)));
      await readColumns();
      $('yi-name').textContent = f.name + ' · ' + f.size.toLocaleString('en') + ' bytes';
      if (meta.noDates) { say('🚫 This file has no date column. Your forecasts are used only with their dates.'); return; }
      $('yi-sel').hidden = false; await extract();
    } catch (e) { say(e.message); }
  }

  // read the chosen column between the two dates; missing values stay missing (never filled)
  async function extract() {
    ready = null; $('yi-apply').disabled = true;
    if (!meta || meta.noDates) return;
    try {
      const settings = {variable: $('yi-var').value, aggregationMinutes: 0, decimalComma: $('yi-comma').checked, indices: {}, pairMode: true,
        maxSeries: window.FC_maxSeries || 10000, start: iso(parseDate($('yi-start').value)), end: iso(parseDate($('yi-end').value))};
      const p = await ask('extract', {settings});
      const kind = p.frequency?.kind || 'intraday', lines = [];
      p.values.forEach((v, i) => { if (Number.isFinite(v)) lines.push(formatDate(p.times[i], kind, p.offsetMs || 0) + ';' + v); });
      const missing = p.values.length - lines.length;
      if (!lines.length) { say('No forecast value between these dates.'); return; }
      ready = lines;
      say(`${lines.length.toLocaleString('en')} dated forecasts, from ${lines[0].split(';')[0]} to ${lines.at(-1).split(';')[0]}` +
        (missing ? `; ${missing.toLocaleString('en')} missing (not filled).` : '.') + ' Unit: ' + (meta.variables.find(v => v.path === $('yi-var').value)?.unitLabel || 'not stated') + '.');
      $('yi-apply').disabled = false;
    } catch (e) { say(e.message); }
  }

  $('yi-choose').onclick = () => $('yi-file').click();
  $('yi-file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) open(f); };
  box.addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.stopPropagation(); } });
  box.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); if (e.dataTransfer.files.length === 1) open(e.dataTransfer.files[0]); else say('Drop exactly one file here.'); });
  for (const id of ['yi-sep', 'yi-header']) $(id).onchange = () => { if (file) open(file); };
  $('yi-clock').onchange = async () => { try { await readColumns(); await extract(); } catch (e) { say(e.message); } };
  for (const id of ['yi-var', 'yi-comma', 'yi-start', 'yi-end']) $(id).addEventListener('change', extract);

  $('yi-apply').onclick = () => {
    if (!ready) return;
    $('yours').value = ready.join('\n');
    $('yours').dispatchEvent(new Event('input', {bubbles: true}));
    $('yoursBox').open = true;
    close(); $('yoursBox').scrollIntoView({block: 'start'});
  };
}
