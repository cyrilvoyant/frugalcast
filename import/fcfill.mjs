// FCFill: the import window's filling rule, for dated series already on the page.
// Pure and synchronous; it uses exactly prepareSeries + fillSeries of import-core.mjs.
// Contract documented at the top of import-glue.js (window.FCFill.fillDated).
import {RULE_VERSION,prepareSeries,fillSeries,parseDate,normaliseDate,detectFrequency,commonOffsetMs,businessDays,gridFrequency} from './import-core.mjs?v=1.9.0';

export const MAX_SLOTS = 50000;

// Page dates follow ISO 8601 as accepted by app.js: 2026-06-01, 2026-06-01T10:00, 2026-06-01 10:00+02:00,
// 2026-06 (months). The core parser needs "T", "+02:00", at most milliseconds and a time before a zone: normalise those.
export {normaliseDate}; // one reader for the page and the import window (import-core)

// One date written back (import window, Apply): a date alone at UTC midnight (no offset) for daily, weekly, monthly and
// business-day grids, else full UTC time "YYYY-MM-DDTHH:MM:SSZ" (milliseconds if any). The page writes its own inserted
// dates like the first row of each part (app.js fmtLike).
// 1.9.0 (R6): with an offset common to every source date, the date is written on that clock (2024-01-08T09:00:00+02:00).
export function formatDate(t, kind, offsetMs = 0) {
  const s = new Date(t + offsetMs).toISOString();
  if (!offsetMs && kind !== 'intraday' && s.endsWith('T00:00:00.000Z')) return s.slice(0, 10); // shortening must not change the UTC instant
  const z = !offsetMs ? 'Z' : (offsetMs < 0 ? '-' : '+') + new Date(Math.abs(offsetMs)).toISOString().slice(11, 16);
  return (s.endsWith('.000Z') ? s.slice(0, 19) : s.slice(0, 23)) + z;
}

export function fillDated(datesISO, values, {maxSlots = MAX_SLOTS, filledMask = null, gridFrom = null, allowSingle = false} = {}) {
  if (!Array.isArray(values) && !ArrayBuffer.isView(values)) throw Error('FCFill: values must be an array of numbers (NaN = missing).');
  const vals = Array.from(values, v => (typeof v === 'number' ? v : NaN));
  if (vals.length < (allowSingle ? 1 : 2)) throw Error(`FCFill: at least ${allowSingle ? 'one value is' : 'two values are'} needed.`); // the page names the box
  const dated = Array.isArray(datesISO);
  if (dated && datesISO.length !== vals.length) throw Error('FCFill: dates and values have different lengths.');
  let times = null;
  if (dated) times = datesISO.map((d, i) => {
    try { return parseDate(normaliseDate(d)); } catch (e) { throw Error(`FCFill: line ${i + 1}: ${e.message}`); }
  });
  if (!dated && vals.length > maxSlots) throw Error(`FCFill: more than ${maxSlots.toLocaleString('en')} values.`);
  const offsetMs = dated ? commonOffsetMs(datesISO.map(normaliseDate)) : 0;
  if (dated && vals.length > 1) { // count the grid slots first, so that a too long span is reported as such
    const w = times.map(t => t + offsetMs), f = gridFrom?gridFrequency(w,gridFrom,offsetMs):detectFrequency(w, offsetMs), first = new Date(w[0]), last = new Date(w.at(-1));
    const slots = f.kind === 'monthly'
      ? ((last.getUTCFullYear() - first.getUTCFullYear()) * 12 + last.getUTCMonth() - first.getUTCMonth()) / f.stepMonths + 1
      : f.kind === 'business' || !gridFrom && f.kind === 'daily' && businessDays(w) ? vals.length : Math.round((times.at(-1) - times[0]) / f.stepMs) + 1;
    if (slots > maxSlots) throw Error(`FCFill: the dates span ${slots.toLocaleString('en')} time steps once the missing steps are inserted (at most ${maxSlots.toLocaleString('en')}).`);
  }
  const p = prepareSeries({values: vals, times, limit: dated || vals.length===1 ? maxSlots : vals.length, maxLimit: maxSlots, offsetMs,gridFrom,allowSingle});
  if (p.diagnostic.omittedByLimit) throw Error(`FCFill: the dates span more than ${maxSlots.toLocaleString('en')} time steps once the missing steps are inserted.`);
  // The page can repair an edited, already filled series. Cached filled values
  // remain usable as inputs, but must never become measured donors.
  if (filledMask) { // one flag per input row; the rows keep their date (or their rank without dates) on the grid
    if (filledMask.length !== vals.length) throw Error('Previously filled positions do not match the series. Nothing was changed.');
    const at = times ? new Map(p.times.map((t, k) => [t, k])) : null, lead = p.diagnostic.leadingRemoved;
    filledMask.forEach((filled, i) => { if (!filled) return; const k = at ? at.get(times[i]) : i - lead;
      if (k !== undefined && k >= 0 && k < p.values.length) { p.measured[k] = false; p.imputed[k] = Number.isFinite(p.values[k]); } });
  }
  const r = fillSeries(p), kind = r.frequency.kind, d = r.diagnostic;
  const inserted = r.reasons.map(why => why.includes('missing timestamp'));
  const unresolved = []; r.values.forEach((v, i) => { if (!Number.isFinite(v)) unresolved.push(i); });
  const nInserted = inserted.filter(Boolean).length;
  return {
    rule: RULE_VERSION,
    datesISO: r.times ? r.times.map(t => formatDate(t, kind, offsetMs)) : null,
    times: r.times ? r.times.slice() : null,  // UTC instants (ms) of the grid kept
    row: r.times ? (m => r.times.map(t => m.has(t) ? m.get(t) : -1))(new Map(times.map((t, i) => [t, i]))) : r.values.map((_, k) => k + d.leadingRemoved), // input row of each slot (-1: inserted)
    offsetMs,
    values: r.values,
    filled: r.imputed.slice(),
    inserted,
    unresolved,
    donor: r.donor.slice(),
    method: r.method.slice(),
    frequency: {...r.frequency},
    gridFrom: r.times ? {frequency:{...r.frequency},originClockMs:r.times[0]+offsetMs,originMs:r.times[0]} : null,
    businessLongJumps: d.businessLongJumps || [],
    counts: {
      input: vals.length,
      slots: d.denominator,              // grid slots before removing the initial gap (denominator of the %)
      inserted: nInserted,               // time steps absent from the dates and inserted (kept slots only)
      missingBefore: d.invalidBefore,    // missing values on the grid before filling, initial gap included
      missingPercent: d.invalidPercent,
      leadingRemoved: d.leadingRemoved,  // initial missing slots cut
      retained: r.values.length,
      filled: d.filled,
      filledPercent: d.filledPercent,
      unresolved: unresolved.length,
    },
  };
}
