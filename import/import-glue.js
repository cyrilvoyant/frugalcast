/* FrugalCast 1.8.0 — import window and shared filling rule.
 *
 * Reading, aggregation, checks and filling come unchanged from Codex's prototype (2026-12-04):
 * import-core.mjs (rule RULE_VERSION), csv-reader.mjs, reader-worker.js (NetCDF-3 via netcdfjs,
 * NetCDF-4/HDF5 via h5wasm, in a worker). Third-party notices: import/NOTICE.txt and import/vendor/.
 *
 * ---------------------------------------------------------------------------------------------
 * CONTRACT 1 — window.FCFill (synchronous; window.FCFillReady = true and a 'fcfill-ready' event
 * on window once this module has run; module scripts run after app.js)
 *
 *   FCFill.fillDated(datesISO, values, options) -> result      (throws Error with a readable message)
 *     datesISO : string[] | null   ISO 8601 dates as accepted by the page (2026-06-01, 2026-06-01T10:00,
 *                                  2026-06-01 10:00+02:00, +0200, 2026-06 for months, end of month, ms).
 *                                  No zone = UTC. 1.9.0: when every date has the same offset, the grid and
 *                                  the calendar (weekday, day of the year) are read on that written clock.
 *                                  null = no dates: persistence only (a missing row cannot be detected).
 *     values   : number[]          NaN (or any non-number) = missing. Same length as datesISO.
 *   At least two values (one with options.allowSingle). Dates must increase strictly and lie on one
 *   regular grid (or calendar months); otherwise it throws. options.gridFrom (the gridFrom of an earlier
 *   result): the dates must lie on that grid (same step and phase: instants for steps under a day,
 *   the instants or the written clocks for a day or more; months: the same months, day and time as
 *   written in the test) and keep its kind (a separate test read on the learning grid).
 *   Business days (1.9.0, import-core businessDays): no date is inserted, persistence only.
 *   Time steps absent from the dates are INSERTED as missing slots, so the returned arrays can be
 *   longer than the input. Missing slots at the start are CUT (counts.leadingRemoved), so index 0 of
 *   the result is the first measured value. At most 50,000 grid slots.
 *   result = {
 *     rule      : 'frugalcast-import/2026-12-09' (RULE_VERSION),
 *     datesISO  : string[] | null   grid dates (formatDate): 'YYYY-MM-DD' at UTC midnight for daily/weekly/
 *                                   monthly/business grids without offset, else 'YYYY-MM-DDThh:mm:ss' with
 *                                   'Z' or the common written offset (milliseconds if any),
 *     times     : number[] | null   the same grid as UTC instants (ms); offsetMs: the written offset used,
 *     values    : number[]          full precision; filled slots hold the copied measured value;
 *                                   unresolved slots stay NaN,
 *     filled    : boolean[]         true where a value was copied,
 *     inserted  : boolean[]         true where the time step was absent from the input dates,
 *     unresolved: number[]          indices (in the result) left NaN: no measured donor,
 *     donor     : (number|null)[]   index of the measured value copied, method: (string|null)[],
 *     frequency : {kind:'intraday'|'daily'|'business'|'weekly'|'monthly'|'other'|'single'|'none', label, stepMs|stepMonths},
 *     gridFrom  : {frequency, originClockMs, originMs} | null   the grid, to read a separate test on it,
 *     businessLongJumps: [{from, to, days}]   business-day interruptions longer than five days (kept, reported),
 *     counts    : {input, slots, inserted, missingBefore, missingPercent, leadingRemoved, retained,
 *                  filled, filledPercent, unresolved}   (percentages = 100 × n / slots, slots = grid
 *                  slots before the initial cut)
 *   }
 *   Rule (Cyril): gap < 3 steps -> last measured value; >= 3 -> intraday: same UTC time on a previous
 *   day; daily/weekly/monthly: same date / ISO week+weekday / month of a previous year, further back
 *   if needed; 29 Feb -> 28 Feb of a previous year; only measured values are donors; no donor ->
 *   unresolved. The gap length is that of the whole original block.
 *   Also: FCFill.formatDate(ms, kind, offsetMs), FCFill.rule, FCFill.maxSlots.
 *
 * CONTRACT 2 — window.FC_IMPORT, set by Apply in the import window (null before; edits are reconciled
 * when the user types in #learn or #fore):
 *   { rule, filledLearn: number[] (0-based value indices in #learn), filledTest: number[] (0-based in
 *     #fore; to exclude from every score), source: {name, url|null, sha256|null, variable, unit,
 *     licence, attribution, format, title}, counts: {rawValues, rawInvalid, slots, invalidBefore,
 *     invalidPercent, leadingRemoved, omittedByLimit, retained, filled, filledPercent, learning, test,
 *     filledLearn, filledTest}, frequency, aggregation, firstTestDate, appliedPeriod (string|null),
 *     isCurrent() -> boolean (non-enumerable: both boxes match the last reconciled snapshot) }
 *   app.js reconciles value edits, keeps unchanged cells excluded, and records manualEdits.
 *   Undated insertions/deletions keep identifiable positions; lost tracking is shown explicitly.
 *   FCFill.fillDated also accepts {filledMask} (one flag per input row): existing copies are not measured donors.
 *   A 'fc-import-applied' event is dispatched on window after Apply.
 * Apply writes "date;value" lines (dates as formatDate writes them, values in full precision), dispatches untrusted
 * input events on #learn and #fore, sets #T to the default of the step (1.9.0, U1: intraday one day = 86,400 s / step
 * when it is a whole number up to 10,000, daily 365 and weekly 52 when long enough, monthly 12 / months per step,
 * business days and other steps none) and writes #exlabel. Dates are written on the clock of the source (1.9.0).
 * ---------------------------------------------------------------------------------------------
 */
import {RULE_VERSION,fillSeries,exportPreview,iso,parseDate} from './import-core.mjs?v=1.9.0';
import {fillDated,formatDate,MAX_SLOTS} from './fcfill.mjs?v=1.9.0';

// 1.8.0: example files in the public repository at a fixed commit (exact bytes, CORS open). See data/import/README.md there.
export const EXAMPLE_NC_URL = 'https://raw.githubusercontent.com/cyrilvoyant/frugalcast/1b92090a1bec1a5e89527071980677ef5355d04f/data/import/ESMAP-QUE.nc';
export const EXAMPLE_CSV_URL = 'https://raw.githubusercontent.com/cyrilvoyant/frugalcast/1b92090a1bec1a5e89527071980677ef5355d04f/data/import/bike-day.csv';

window.FCFill = Object.freeze({fillDated, formatDate, rule: RULE_VERSION, maxSlots: MAX_SLOTS});
window.FCFillReady = true;
window.FC_IMPORT = window.FC_IMPORT || null;
const VF=window.FrugalCastVariables;
window.dispatchEvent(new Event('fcfill-ready'));

const $ = id => document.getElementById(id);
const dlg = $('impDlg'), btn = $('importBtn');
if (dlg && btn) initDialog();

function initDialog() {
  const fmt = n => n.toLocaleString('en'), pct = n => (n < 0.01 && n > 0 ? n.toFixed(3) : n.toFixed(2)) + ' %';
  const ncURL = new URL(EXAMPLE_NC_URL, document.baseURI).href, csvURL = new URL(EXAMPLE_CSV_URL, document.baseURI).href;
  const showDate = s => s.replace('T', ' ').replace(/\.000Z$/, '').replace(/Z$/, '');
  const readDate = s => { const t = String(s).trim().replace(' ', 'T').replace(/Z$/i, ''); if (/^[+-]\d{6}-/.test(t)) { const v = Date.parse(t + 'Z'); if (Number.isFinite(v)) return v; } return parseDate(t + 'Z'); }; // years beyond 0000-9999 as iso writes them (-000001, +010000)
  let worker = null, pending = new Map(), seq = 0, op = 0, opened = null, meta = null, plan = null, busy = false,
    curFile = null, curURL = null, controller = null, adjustedCut = null, adjustedFrom = 0, cutTouched = false;

  $('impUrl').value = ''; $('impCsvUrl').textContent = csvURL; $('impNcUrl').textContent = ncURL; // empty field, two examples below (Cyril, 2026-12-05)

  // ---------- status ----------
  function status(text, bad = false) { $('impStatus').textContent = text; $('impStatus').classList.toggle('imp-bad', bad); }
  function progress(text, ratio = null) {
    status(text); const p = $('impProg'); p.hidden = false;
    if (ratio === null) p.removeAttribute('value'); else { p.max = 1; p.value = ratio; }
  }
  function sizeWarn(bytes) {
    const big = bytes > 50 * 1024 * 1024; $('impSize').hidden = !big;
    if (big) $('impSize').textContent = `Large file: ${(bytes / 1048576).toFixed(0)} MB. Reading it in a browser is slow and needs memory; a reduced extract (one variable, the period you need) is better.`;
  }
  const locks = ['impUrl', 'impOpen', 'impCsvEx', 'impNcEx', 'impPick', 'impSep', 'impHeader', 'impDecComma', 'impClock', 'impVar', 'impAgg', 'impStart', 'impEnd', 'impCheck', 'impFill', 'impMode', 'impShare', 'impShareSlider', 'impCut', 'impAdjust'];
  function setBusy(v) {
    busy = v; for (const id of locks) $(id).disabled = v; $('impProg').hidden = !v;
    if (!v) {
      $('impCheck').disabled = !meta; $('impVar').disabled = !meta;
      for (const id of ['impStart', 'impEnd', 'impAgg']) $(id).disabled = !meta || !!meta.noDates;
      if (meta) $('impMode').options[1].disabled = !!meta.noDates;
      $('impFill').disabled = !plan || !plan.diagnostic.invalidRemaining;
    }
    if (v) $('impApply').disabled = true;
  }

  // ---------- worker ----------
  function stopWork() {
    controller?.abort(); controller = null; if (worker) worker.terminate(); worker = null;
    for (const p of pending.values()) p.reject(Error('Import cancelled.')); pending.clear();
  }
  function startWorker() {
    stopWork(); const w = new Worker(new URL('./reader-worker.js?v=1.9.0', import.meta.url)); worker = w;
    w.onmessage = e => {
      if (worker !== w) return; if (e.data.progress) { progress(e.data.progress); return; }
      const p = pending.get(e.data.id); if (!p) return; pending.delete(e.data.id);
      e.data.ok ? p.resolve(e.data.value) : p.reject(Error(e.data.error));
    };
    w.onerror = e => { if (worker !== w) return; status(e.message || 'The file reader could not start.', true); for (const p of pending.values()) p.reject(Error(e.message || 'Reader error')); pending.clear(); };
  }
  const request = (action, args = {}) => new Promise((resolve, reject) => {
    if (!worker) { reject(Error('Choose the file again.')); return; }
    const id = ++seq; pending.set(id, {resolve, reject}); worker.postMessage({id, action, ...args});
  });

  // ---------- step visibility ----------
  function dirty() {
    plan = null; adjustedCut = null, adjustedFrom = 0; $('impRev').hidden = true; $('impSplit').hidden = !meta; $('impApply').disabled = true;
    splitControls();
    $('impAdjust').hidden = true; hint(meta ? 'Check the data to continue.' : 'Open a file to begin.');
  }
  const hint = t => { $('impHint').textContent = t; };
  function resetSource() { shareTouched = false; cutTouched=false; $('impCut').value=''; $('impShare').value = '50'; $('impShareSlider').value='50'; opened = null; meta = null; $('impSel').hidden = true; $('impRemote').hidden = true; $('impSize').hidden = true; dirty(); }

  // ---------- open ----------
  async function load(file, sourceURL = null, keepCSV = false) {
    const token = ++op; stopWork(); resetSource(); curFile = file; curURL = sourceURL; sizeWarn(file.size);
    startWorker(); setBusy(true); progress('Reading the file in this browser…');
    if (!keepCSV) { $('impHeader').checked = true; $('impSep').value = 'auto'; $('impDecComma').checked = false; }
    try {
      const v = await request('open', {file, header: $('impHeader').checked, separator: $('impSep').value === 'tab' ? '\t' : $('impSep').value, sourceURL});
      if (token !== op) return; opened = v;
      $('impClock').replaceChildren(...opened.clocks.map(c => new Option(c.label, c.path)));
      $('impCsvOpts').hidden = opened.format !== 'CSV';
      const g = opened.global, lic = licence(g.license);
      $('impFileInfo').replaceChildren(document.createTextNode(`${file.name} · ${fmt(file.size)} bytes · ${opened.format}`),
        Object.assign(document.createElement('small'), {textContent: `${g.title && g.title !== file.name ? g.title + ' · ' : ''}Licence: ${lic || 'not stated in the file'}${g.publisher_institution ? ' · ' + g.publisher_institution : ''}`}));
      await loadMeta(token); if (token !== op) return;
      $('impSel').hidden = false; status('File read. Choose the variable and the period, then check the data.');
      $('impPicked').textContent = sourceURL ? 'or drop it here' : file.name;
    } catch (e) { if (token === op) status(e.message, true); }
    finally { if (token === op) setBusy(false); }
  }
  async function loadMeta(token = op) {
    meta = null; $('impVar').replaceChildren(); $('impStart').value = ''; $('impEnd').value = '';
    const v = await request('metadata', {timePath: $('impClock').value}); if (token !== op) return; meta = v;
    $('impVar').replaceChildren(...meta.variables.map(x => new Option(`${x.label} — ${x.unitLabel || VF.unitText(x.unit)}`, x.path)));
    const pref = meta.variables.find(x => x.path === 'GHI' || (opened.global.id === 'uci-bike-day' && (x.columnName || x.label) === 'cnt')) || meta.variables.find(x => x.numeric && !x.calendar);
    if (pref) $('impVar').value = pref.path; showVariable();
    $('impStart').value = meta.noDates ? '' : showDate(meta.first); $('impEnd').value = meta.noDates ? '' : showDate(meta.last);
    $('impNoDates').hidden = !meta.noDates; $('impDates').hidden = !!meta.noDates;
    $('impAgg').value = defaultAggregationMinutes(meta);
    if (meta.noDates) $('impMode').value = 'share';
    points(); dirty();
  }
  function defaultAggregationMinutes(m) {
    if (m.noDates || !(m.stepMs > 0 && m.stepMs < 3600000) || 3600000 % m.stepMs) return '0'; // the mean needs whole source steps per hour
    // hourly means are taken over whole hours of the written clock (import-core), so count them on that clock
    const off = m.offsetMs || 0, instant = v => (typeof v === 'number' ? v : Date.parse(v)) + off, hour = 3600000;
    const first = Math.ceil(instant(m.first) / hour) * hour, end = instant(m.last) + m.stepMs;
    // A short, high-frequency record must not become an empty hourly series before the user has done anything.
    return Number.isFinite(first) && Number.isFinite(end) && Math.floor((end - first) / hour + 1e-12) >= 2 ? '60' : '0';
  }
  function showVariable() {
    const v=meta?.variables.find(x=>x.path===$('impVar').value),line=$('impVariableInfo');
    if(!line)return; line.hidden=!v; line.textContent=v?'Unit: '+(v.unitLabel || VF.unitText(v.unit))+'. '+(v.description || ''):'';
  }
  function points() {
    $('impPoints').replaceChildren(); const v = meta?.variables.find(x => x.path === $('impVar').value); if (!v) return;
    v.shape.forEach((size, axis) => {
      if (axis === v.timeAxis || size === 1) return;
      const l = document.createElement('label'), i = document.createElement('input');
      l.textContent = `Point index, dimension ${axis + 1} (0–${size - 1})`;
      Object.assign(i, {type: 'text', inputMode: 'numeric', value: '0', autocomplete: 'off'}); i.dataset.axis = axis; i.dataset.max = size - 1;
      i.addEventListener('change', dirty); l.append(i); $('impPoints').append(l);
    });
  }
  async function openURL(value) {
    let url;
    if (!String(value).trim()) { status('Paste a file address, or click an example below.', true); return; }
    try { url = new URL(value, document.baseURI); if (!['http:', 'https:'].includes(url.protocol)) throw Error('Use an http or https address.'); }
    catch (e) { status(e.message.startsWith('Use') ? e.message : 'This is not a valid web address.', true); return; }
    const token = ++op; stopWork(); resetSource(); setBusy(true); progress('Downloading the file…');
    const c = new AbortController(); controller = c;
    try {
      let response;
      try { response = await fetch(url.href, {signal: c.signal, credentials: 'omit', referrerPolicy: 'no-referrer'}); }
      catch (e) { if (e.name === 'AbortError') throw e; throw Object.assign(Error('The server does not let a web page read this file (CORS), or it could not be reached.'), {remote: true}); }
      if (!response.ok) throw Object.assign(Error(response.status===401||response.status===403?`The server refused access to the file (HTTP ${response.status}).`:`The server did not return the file (HTTP ${response.status}).`), {remote: true});
      const size = Number(response.headers.get('Content-Length')) || 0; if (size) sizeWarn(size);
      const parts = [], reader = response.body?.getReader(); let got = 0;
      if (reader) for (;;) {
        const {done, value: chunk} = await reader.read(); if (done) break; if (token !== op) return;
        parts.push(chunk); got += chunk.byteLength; sizeWarn(Math.max(size, got));
        progress(`Downloading: ${(got / 1048576).toFixed(1)} MB${size ? ' of ' + (size / 1048576).toFixed(1) + ' MB' : ''}`, size ? Math.min(got / size, 1) : null);
      } else parts.push(await response.arrayBuffer());
      if (token !== op) return; controller = null;
      const segs = url.pathname.split('/').filter(Boolean), cd = /filename\*?=(?:UTF-8'')?"?([^";]+)/i.exec(response.headers.get('Content-Disposition') || '');
      const name = decodeURIComponent(cd?.[1] || (segs.at(-1) === 'content' && segs.length > 1 ? segs.at(-2) : segs.at(-1)) || 'download.nc');
      setBusy(false); await load(new File(parts, name), url.href);
    } catch (e) {
      if (token !== op) return;
      if (e.name === 'AbortError') { status('Download cancelled.', true); return; }
      status(e.remote ? '' : e.message, !e.remote);
      if (e.remote) {
        const r = $('impRemote'), a = Object.assign(document.createElement('a'), {href: url.href, target: '_blank', rel: 'noopener noreferrer', textContent: 'Download the file'});
        r.replaceChildren(document.createTextNode(e.message + ' '), a, document.createTextNode(', then choose it on your computer.')); r.hidden = false;
      }
    } finally { if (token === op) setBusy(false); }
  }

  // ---------- check, fill, split ----------
  const cap = () => window.FC_maxSeries || 10000; // 1.9.0: page limit per series (50,000 after the hidden unlock in app.js)
  function settings() {
    const s = {maxSeries: cap(), variable: $('impVar').value, aggregationMinutes: Number($('impAgg').value), decimalComma: $('impDecComma').checked, start: null, end: null, indices: {}};
    if (!meta.noDates) {
      try { s.start = iso(readDate($('impStart').value)); s.end = iso(readDate($('impEnd').value)); }
      catch { throw Error('Write the start and end as YYYY-MM-DD hh:mm:ss (UTC).'); }
    }
    for (const i of $('impPoints').querySelectorAll('input')) {
      const n = Number(i.value); if (!Number.isInteger(n) || n < 0 || n > Number(i.dataset.max)) throw Error(`Point index: a whole number from 0 to ${i.dataset.max}.`);
      s.indices[i.dataset.axis] = n;
    }
    return s;
  }
  // 1.8.0 (Cyril, 2026-12-05): with hourly or finer dates, the test series starts a day at midnight UTC,
  // the midnight nearest to the share asked (searched between lo and hi); otherwise the cut is kept.
  // 1.9.0 (R6): midnight of the written dates when they all carry the same offset (UTC otherwise).
  function midnight(cut, lo = 1, hi = plan.values.length - 1) {
    const f = plan.frequency, DAY = 86400000;
    if (!plan.times || f.kind !== 'intraday' || !(f.stepMs > 0) || DAY % f.stepMs) return cut;
    let best = -1;
    for (let i = lo; i <= hi; i++) if ((plan.times[i] + (plan.offsetMs || 0)) % DAY === 0 && (best < 0 || Math.abs(i - cut) < Math.abs(best - cut))) best = i;
    return best < 0 ? cut : best;
  }
  function split() {
    if ($('impMode').value !== 'date') {
      const share = Number(String($('impShare').value).replace(',', '.'));
      if (!(share > 0 && share < 100)) throw Error('The learning share is a number between 0 and 100.');
      const n = plan.values.length, cut = adjustedCut ?? midnight(Math.max(1, Math.min(n - 1, Math.floor(n * share / 100))));
      return exportPreview(plan, share / 100, cut, adjustedCut === null ? 0 : adjustedFrom, cap());
    }
    if (!plan.times) throw Error('A split by date needs dates.');
    let date; try { date = readDate($('impCut').value); } catch { throw Error('Write the first test date as YYYY-MM-DD hh:mm:ss (UTC).'); }
    const cut = plan.times.findIndex(t => t >= date);
    if (cut < 1) throw Error('Choose a first test date inside the kept period, after its first value.');
    return exportPreview(plan, .7, cut, 0, cap());
  }
  function stat(value, label, bad = false) {
    const d = document.createElement('div'); d.className = 'imp-stat' + (bad ? ' bad' : '');
    d.append(Object.assign(document.createElement('strong'), {textContent: value}), Object.assign(document.createElement('span'), {textContent: label})); return d;
  }
  let lastSplit = null;
  function splitControls() {
    const dated=$('impMode').value==='date';$('impShareL').hidden=dated;$('impCutL').hidden=!dated;
    const share=Number(String($('impShare').value).replace(',','.'));if(share>0&&share<100)$('impShareSlider').value=String(share);
    if(meta&&!plan){$('impSplit').hidden=false;$('impSplitInfo').textContent='Choose the split now. Check data will calculate the retained learning and test counts.';}
  }
  function render() {
    splitControls();
    if (!plan) return; const d = plan.diagnostic;
    $('impRev').hidden = false; $('impSplit').hidden = false;
    $('impStats').replaceChildren(stat(fmt(d.retained), 'values kept'), stat(pct(d.invalidPercent), 'invalid or missing'),
      stat(fmt(d.filled || 0), `filled (${pct(d.filledPercent || 0)})`), stat(fmt(d.invalidRemaining), 'unresolved', d.invalidRemaining > 0));
    const from = plan.times ? showDate(iso(plan.times[0])) : 'first row', to = plan.times ? showDate(iso(plan.times.at(-1))) : 'last row';
    $('impSum').textContent = `${plan.source.variableLabel || plan.source.variable} — ${plan.source.unitLabel || VF.unitText(plan.source.unit)}, ${from} to ${to} UTC, ${stepLabel(plan.frequency)}.` +
      (d.leadingRemoved ? ` ${fmt(d.leadingRemoved)} missing value${d.leadingRemoved === 1 ? '' : 's'} at the start cut.` : '') +
      (d.omittedByLimit ? ` ${fmt(d.omittedByLimit)} earlier time steps left out (last ${(2 * cap()).toLocaleString('en')} kept).` : '');
    const missingT = d.reasonCounts['missing timestamp'] || 0;
    const timeCheck = !plan.times ? 'No dates: the order of the rows is used, gaps cannot be seen.'
      : plan.aggregation.minutes ? `Time stamps: strictly increasing, no duplicate, all on the source grid; ${fmt(d.selectedSlots)} output steps expected from first to last, incomplete ones marked missing.`
      : `Time stamps: ${fmt(d.rawValues)} read, ${fmt(d.selectedSlots)} expected from the first to the last (${stepLabel(plan.frequency)}): ${missingT ? fmt(missingT) + ' missing (found row by row, marked missing)' : 'none missing'}; no duplicate, none out of order.`;
    const defects = Object.entries(d.rawReasonCounts).map(([k, n]) => `${k}: ${fmt(n)}`).join('; ') || 'none';
    const grid = Object.entries(d.reasonCounts).map(([k, n]) => `${k}: ${fmt(n)}`).join('; ') || 'none';
    $('impQual').textContent = timeCheck + ' ' + `${fmt(d.rawValues)} values read; invalid: ${fmt(d.rawInvalid)} (${defects}). On the kept time grid: ${grid}. ` +
      `Checks: _FillValue and missing_value markers, valid_min, valid_max and valid_range (before scale and offset), non-numeric or non-finite values, dates valid, strictly increasing and on one time grid, means over complete periods only. No statistical outlier threshold. ` +
      `The percentages use the ${fmt(d.denominator)} time steps of the grid before the start cut.`;
    const notes = [];
    if (d.businessLongJumps?.length) notes.push(`${fmt(d.businessLongJumps.length)} business-calendar interruption(s) longer than five days: dates kept as supplied; no date inserted. Check the source calendar.`);
    if (d.constant) notes.push('All measured values are equal: nothing to forecast.');
    if (d.invalidRemaining && d.filled) notes.push(`${fmt(d.invalidRemaining)} value${d.invalidRemaining === 1 ? '' : 's'} have no measured donor. Choose another period or variable.`);
    if (!plan.source.licence || plan.source.licence === 'not specified') notes.push('No licence is stated in the file: check the producer’s terms before sharing results.');
    $('impWarn').hidden = !notes.length; $('impWarn').textContent = notes.join(' ');
    $('impFill').disabled = busy || !d.invalidRemaining;
    $('impFillRes').textContent = d.filled ? `${fmt(d.filled)} values filled (${pct(d.filledPercent)}).` : d.invalidRemaining ? `${fmt(d.invalidRemaining)} values to fill.` : 'Nothing to fill.';
    const byDate = $('impMode').value === 'date'; $('impShareL').hidden = byDate; $('impCutL').hidden = !byDate;
    $('impApply').disabled = true; $('impAdjust').hidden = true; lastSplit = null;
    if (d.invalidRemaining) { hint(d.filled ? 'Unresolved values: Apply is blocked.' : 'Fill the missing values, then apply.'); $('impSplitInfo').textContent = ''; }
    else try {
      // default share (50 %) raised to the page's minimum learning length when 50 % is too short; shown, never over a typed share
      let raised = '';
      if (!shareTouched && adjustedCut === null && $('impMode').value !== 'date' && window.FC_learnNeed) {
        const nAll = plan.values.length, needL = window.FC_learnNeed(Number(plan.times ? period(plan.frequency) : 0) || 0);
        const cur = Number(String($('impShare').value).replace(',', '.')), minShare = Math.ceil(100 * needL / nAll);
        if (cur === 50 && minShare > 50 && minShare < 100 && nAll - Math.floor(nAll * minShare / 100) >= 1) { $('impShare').value = String(minShare); splitControls(); raised = ` Learning share raised from 50 % to ${minShare} % so that the page can run (at least ${fmt(needL)} learning values).`; }
      }
      const p = split(), n = p.split.testTargetsExcluded; lastSplit = p; $('impApply').disabled = busy;
      // the page's minimum learning length for this period and the current horizon: warn, keep the share chosen (Cyril: 50 % by default)
      const Tn = Number(plan.times ? period(plan.frequency) : 0) || 0, need = window.FC_learnNeed ? window.FC_learnNeed(Tn) : 0;
      const short = need && p.split.learning < need ? ` The page needs at least ${fmt(need)} learning values here (200, and 3 times the longest input window + horizon + 50): raise the learning share to ${Math.ceil(100 * (need + (p.split.droppedOldest || 0)) / plan.values.length)} % or more.` : '';
      hint(`${fmt(p.split.learning)} learning · ${fmt(p.split.test)} test values${n ? ` · ${fmt(n)} filled test value${n === 1 ? '' : 's'} left out of the scores` : ''}.`);
      $('impSplitInfo').textContent = (p.split.firstTestDate ? `First test value: ${showDate(p.split.firstTestDate)} UTC${$('impMode').value !== 'date' && plan.frequency.kind === 'intraday' && (Date.parse(p.split.firstTestDate) + (plan.offsetMs || 0)) % 86400000 === 0 ? ` (the test series starts a day at midnight${plan.offsetMs ? ' of the dates as written' : ' UTC'}, the nearest to the share chosen)` : $('impMode').value !== 'date' && plan.frequency.kind === 'intraday' ? ' (no midnight on this time grid within the limits: the split stays at the share chosen, dates unchanged)' : ''}.` : 'The row order is kept.') + (p.split.droppedOldest ? ` The ${fmt(p.split.droppedOldest)} oldest value${p.split.droppedOldest === 1 ? ' is' : 's are'} left out so that the learning series keeps 10,000 values.` : '');
      if (raised) $('impSplitInfo').textContent += raised;
      if (short) { $('impSplitInfo').textContent += short; $('impSplitInfo').classList.add('imp-warn'); } else $('impSplitInfo').classList.remove('imp-warn');
    } catch (e) { hint(e.message); $('impSplitInfo').textContent = ''; $('impAdjust').hidden = !/^At most [\d,]+ values are allowed/.test(e.message); }
    draw();
  }
  function stepLabel(f) {
    const names = {3600000: 'hourly', 1800000: 'every 30 minutes', 900000: 'every 15 minutes', 600000: 'every 10 minutes', 300000: 'every 5 minutes', 60000: 'every minute'};
    return f.kind === 'intraday' ? names[f.stepMs] || `every ${f.stepMs / 60000} minutes` : String(f.label).toLowerCase();
  }
  function draw() {
    const svg = $('impPlot'), NS = 'http://www.w3.org/2000/svg'; svg.replaceChildren();
    const make = (n, a, cls) => { const e = document.createElementNS(NS, n); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); if (cls) e.setAttribute('class', cls); return e; };
    let lo = Infinity, hi = -Infinity; for (const v of plan.values) if (Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    if (lo === hi) { lo -= 1; hi += 1; }
    const sc = Math.max(Math.abs(lo), Math.abs(hi), Number.MIN_VALUE), low = lo / sc, span = hi / sc - low, n = plan.values.length;
    const x = i => 60 + i * 890 / Math.max(1, n - 1), y = v => 150 - ((v / sc - low) / (span || 1)) * 135;
    for (let k = 0; k < 4; k++) {
      const val = (low + span * k / 3) * sc, at = 150 - k * 45;
      svg.append(make('line', {x1: 60, x2: 950, y1: at, y2: at}, 'g'));
      const t = make('text', {x: 52, y: at + 4, 'text-anchor': 'end'}, 't'); t.textContent = Number(val.toPrecision(3)).toLocaleString('en'); svg.append(t);
    }
    let seg = []; const flush = () => { if (seg.length) svg.append(make('polyline', {points: seg.join(' ')}, 'm')); seg = []; };
    const stride = Math.max(1, Math.floor(n / 1200));
    for (let i = 0; i < n; i++) {
      const v = plan.values[i]; if (!Number.isFinite(v)) { flush(); continue; }
      if (i % stride === 0 || i === n - 1) seg.push(`${x(i).toFixed(1)},${y(v).toFixed(1)}`);
      if (plan.imputed[i]) svg.append(make('circle', {cx: x(i).toFixed(1), cy: y(v).toFixed(1), r: 2.5}, 'f'));
    }
    flush();
  }

  // ---------- apply ----------
  function period(f) { // 1.9.0 (U1): the same defaults as the page (app.js presetsFromDates)
    if (f.kind === 'intraday') { const T = 86400000 / f.stepMs; return Number.isInteger(T) && T >= 2 && T <= 10000 ? String(T) : 'none'; }
    if (f.kind === 'business') return 'none'; // about 252 business days a year, not 365: no default cycle
    if (f.kind === 'daily' || f.kind === 'weekly') { // Cyril, 2026-12-05: the year (365 or 52) when the series is long enough, otherwise no period
      const T = f.kind === 'daily' ? 365 : 52, n = plan ? plan.values.length : 0, need = window.FC_learnNeed ? window.FC_learnNeed(T) : 0;
      return n - need >= T ? String(T) : 'none'; // a yearly period needs its learning minimum and still one year of test
    }
    if (f.kind === 'monthly') return 12 % f.stepMonths === 0 && f.stepMonths < 12 ? String(12 / f.stepMonths) : 'none'; // quarterly: 4
    return 'none';
  }
  function licence(s) {
    s = String(s ?? '').trim(); if (!s || s === '-') return '';
    if (/creativecommons\.org\/licenses\/by\/4\.0|\bCC[- ]?BY[- ]4\.0\b|Creative Commons Attribution 4\.0/i.test(s)) return 'CC BY 4.0';
    return s.length > 60 ? s.slice(0, 57) + '…' : s;
  }
  function fingerprint(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return s.length + ':' + (h >>> 0); }
  function apply() {
    let p; try { p = split(); } catch (e) { hint(e.message); return; }
    const kind = plan.frequency.kind;
    const lines = part => part.values.map((v, i) => (part.dates ? formatDate(Date.parse(part.dates[i]), kind, plan.offsetMs || 0) + ';' : '') + String(v)).join('\n');
    const learnTxt = lines(p.series.learning), testTxt = lines(p.series.test);
    const T = plan.times ? period(plan.frequency) : null;
    window.FC_IMPORT = null; applying = true;
    try {
      $('learn').value = learnTxt; $('learn').dispatchEvent(new Event('input', {bubbles: true}));
      $('fore').value = testTxt; $('fore').dispatchEvent(new Event('input', {bubbles: true}));
    } finally { applying = false; }
    // the period after the boxes, so that the page reads it with the imported dates (1.9.0); the page keeps it as a choice
    if (T !== null && $('T') && !$('T').disabled) { $('T').value = T; $('T').dispatchEvent(new Event('input', {bubbles: true})); $('T').dispatchEvent(new Event('change', {bubbles: true})); }
    const src = plan.source, lic = licence(src.licence), d = plan.diagnostic;
    const idx = mask => mask.flatMap((m, i) => m ? [i] : []);
    const filledLearn = idx(p.series.learning.imputedMask), filledTest = idx(p.series.test.imputedMask);
    $('exlabel').textContent = `Imported: ${src.fileName} · ${src.variable}${src.unit && src.unit !== 'not specified' && src.unit !== 'source units' ? ' (' + src.unit + ')' : ''} · ${lic || 'licence not stated'} · ${pct(d.filledPercent || 0)} filled`;
    const imp = {
      rule: RULE_VERSION, filledLearn, filledTest,
      source: {name: src.fileName, url: src.sourceURL || null, sha256: src.sha256 || null, variable: src.variable, variableLabel: src.variableLabel, unit: src.unit, unitLabel: src.unitLabel, description: src.description,
        licence: lic || null, attribution: src.attribution || null, format: src.format, title: src.title || null},
      counts: {rawValues: d.rawValues, rawInvalid: d.rawInvalid, slots: d.denominator, invalidBefore: d.invalidBefore, invalidPercent: d.invalidPercent,
        leadingRemoved: d.leadingRemoved, omittedByLimit: d.omittedByLimit, retained: d.retained, filled: d.filled || 0, filledPercent: d.filledPercent || 0,
        learning: p.split.learning, test: p.split.test, filledLearn: filledLearn.length, filledTest: filledTest.length},
      frequency: {...plan.frequency}, aggregation: {...plan.aggregation}, firstTestDate: p.split.firstTestDate, appliedPeriod: T,
      provenance:p.provenance,sourceDetails:{...p.source},diagnostic:{...p.diagnostic},
    };
    const fp = [fingerprint(learnTxt), fingerprint(testTxt)];
    Object.defineProperty(imp, 'isCurrent', {value: () => fingerprint($('learn').value) === fp[0] && fingerprint($('fore').value) === fp[1]});
    // 1.8.0 (Cyril, 2026-12-05): station position and first learning time go to the Solar fields at every import;
    // they change nothing unless "Solar series" is ticked
    const pos = opened && opened.position, setv = (id, v) => { const e = $(id); if (!e) return; e.value = v; e.dispatchEvent(new Event('input', {bubbles: true})); e.dispatchEvent(new Event('change', {bubbles: true})); };
    if (pos) { setv('solLat', String(pos.lat)); setv('solLon', String(pos.lon)); imp.position = {...pos}; }
    if (p.series.learning.dates && kind === 'intraday') setv('solStart', p.series.learning.dates[0].slice(0, 16) + 'Z');
    if (plan.aggregation.minutes && $('solStamp')) setv('solStamp', 'start');
    // Irradiance variable (GHI, GTI, DHI, DNI/BNI, POA in W m-2) with a site position in the file: Solar series is ticked,
    // which ticks the clip box too; any other variable unticks both. The user can change them afterwards (Cyril, 2026-12-05).
    const vname = String(plan.source.variable || '').split('/').pop(), unit = String(plan.source.unit || '');
    const irradiance = /^(ghi|gti|dhi|dni|bni|poa)$/i.test(vname) && /w\s*(m-?2|\/\s*m)/i.test(unit) && kind === 'intraday';
    if ($('solar').checked !== !!(irradiance && pos)) $('solar').click(); // Solar follows the imported variable at every import
    if (pos) $('exlabel').textContent += ` · site ${Math.abs(pos.lat)}° ${pos.lat >= 0 ? 'N' : 'S'}, ${Math.abs(pos.lon)}° ${pos.lon >= 0 ? 'E' : 'W'}` + (irradiance ? ' (Solar series ticked: irradiance)' : ' (used if Solar series is ticked)');
    else $('exlabel').textContent += ' · no site position in the file: if Solar series is ticked, check its latitude and longitude' + (irradiance ? ' (irradiance: tick Solar series yourself)' : '');
    window.FC_IMPORT = imp;
    window.dispatchEvent(new CustomEvent('fc-import-applied', {detail: imp}));
    close();
  }
  let applying = false;
  // app.js owns edits: keep the filled positions of unchanged cells. Clearing
  // FC_IMPORT here would silently restore those copies to every test score.

  // ---------- open / close ----------
  function open() {
    if (!dlg.open) dlg.showModal(); document.documentElement.style.overflow = 'hidden';
    if (!opened && !busy) status(''); setTimeout(() => $('impUrl').focus(), 0);
  }
  function close() {
    if (busy) { op++; stopWork(); setBusy(false); status('Cancelled.'); if (!opened) resetSource(); }
    dlg.classList.remove('dragging'); if (dlg.open) dlg.close(); document.documentElement.style.overflow = ''; btn.focus();
  }
  btn.addEventListener('click', open);
  $('impClose').onclick = close; $('impCancel').onclick = close;
  dlg.addEventListener('cancel', e => { e.preventDefault(); close(); });
  dlg.addEventListener('close', () => { document.documentElement.style.overflow = ''; });
  $('impForm').addEventListener('submit', e => { e.preventDefault(); if (!busy && document.activeElement === $('impUrl')) openURL($('impUrl').value); });
  dlg.addEventListener('mousedown', e => { if (e.target === dlg) { const r = dlg.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close(); } });

  // ---------- source controls ----------
  $('impOpen').onclick = () => openURL($('impUrl').value);
  for (const [id, u] of [['impCsvEx', csvURL], ['impNcEx', ncURL]]) $(id).onclick = () => { if (busy) return; $('impUrl').value = u; openURL(u); }; // click to test
  $('impPick').onclick = () => $('impFile').click();
  $('impFile').onchange = e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) load(f); };
  const hasFile = e => document.querySelector('input[name=importFilesMode]:checked')?.value!=='two' && [...(e.dataTransfer?.types || [])].includes('Files');
  for (const n of ['dragenter', 'dragover']) dlg.addEventListener(n, e => { if (!hasFile(e)) return; e.preventDefault(); e.stopPropagation(); if (!busy) dlg.classList.add('dragging'); });
  dlg.addEventListener('dragleave', e => { e.stopPropagation(); if (!e.relatedTarget || !dlg.contains(e.relatedTarget)) dlg.classList.remove('dragging'); });
  dlg.addEventListener('drop', e => { if (!hasFile(e)) return; e.preventDefault(); e.stopPropagation(); dlg.classList.remove('dragging'); const f = e.dataTransfer.files[0]; if (f && !busy) load(f); });
  $('impHeader').onchange = $('impSep').onchange = () => { if (curFile) load(curFile, curURL, true); };
  $('impDecComma').onchange = dirty;

  // ---------- selection controls ----------
  $('impClock').onchange = async () => { const t = op; setBusy(true); try { await loadMeta(t); } catch (e) { if (t === op) status(e.message, true); } finally { if (t === op) setBusy(false); } };
  $('impVar').onchange = () => { showVariable(); points(); dirty(); };
  for (const id of ['impAgg', 'impStart', 'impEnd']) $(id).addEventListener('change', dirty);
  $('impCheck').onclick = async () => {
    if (busy) return; let s; try { s = settings(); } catch (e) { status(e.message, true); return; }
    const t = op; setBusy(true); progress('Checking the selected data…');
    try {
      const v = await request('extract', {settings: s}); if (t !== op) return; plan = v; adjustedCut = null, adjustedFrom = 0;
      if (plan.times && !cutTouched) $('impCut').value = showDate(iso(plan.times[Math.floor(plan.times.length * .5)]));
      status(plan.diagnostic.invalidRemaining ? 'Data checked. Fill the missing values, then set the split.' : 'Data checked. Set the split, then apply.');
    } catch (e) { if (t === op) { dirty(); status(e.message, true); } }
    finally { if (t === op) { setBusy(false); render(); } }
  };
  $('impFill').onclick = () => { if (!plan || busy) return; plan = fillSeries(plan); status(plan.diagnostic.invalidRemaining ? 'Filled where a measured donor exists; some values remain unresolved.' : 'Filled. Measured values are unchanged; filled test values will be left out of the scores.'); render(); };
  let shareTouched = false; // a share typed by the user is never changed
  $('impShare').addEventListener('input', e => { if (e.isTrusted) shareTouched = true; });
  $('impCut').addEventListener('input',()=>{cutTouched=true;});
  $('impShareSlider').addEventListener('input',()=>{shareTouched=true;$('impShare').value=$('impShareSlider').value;adjustedCut=null;adjustedFrom=0;render();});
  for (const id of ['impShare', 'impCut']) $(id).addEventListener('input', () => { adjustedCut = null, adjustedFrom = 0; render(); });
  $('impMode').onchange = () => { adjustedCut = null, adjustedFrom = 0; render(); };
  $('impAdjust').onclick = () => {
    const n = plan.values.length, lo = Math.max(1, n - cap()), hi = Math.min(n - 1, cap()), byDate = $('impMode').value === 'date';
    let want; try { want = byDate ? plan.times.findIndex(t => t >= readDate($('impCut').value)) : Math.floor(n * Number(String($('impShare').value).replace(',', '.')) / 100); } catch { want = Math.floor(n * .5); }
    want = midnight(Math.max(lo, Math.min(hi, want < 0 ? hi : want)), lo, hi);
    // No midnight between n-10,000 and 10,000 (series near 20,000 values): the test starts at the first midnight after n-10,000
    // and the oldest learning values are left out so that learning keeps 10,000 values (Cyril, 2026-12-05: start at midnight when possible).
    let from = 0;
    if (!byDate && plan.times && plan.frequency.kind === 'intraday' && (plan.times[want] + (plan.offsetMs || 0)) % 86400000) {
      const m = midnight(lo, lo, n - 1);
      if (m >= lo && (plan.times[m] + (plan.offsetMs || 0)) % 86400000 === 0) { want = m; from = Math.max(0, m - cap()); }
    }
    if (byDate) $('impCut').value = showDate(iso(plan.times[want])); else { adjustedCut = want; adjustedFrom = from; $('impShare').value = String(+(100 * want / n).toFixed(4)); }
    render();
  };
  $('impApply').onclick = apply;
  hint('Open a file to begin.');
}
