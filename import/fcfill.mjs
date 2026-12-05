// FCFill: the import window's filling rule, for dated series already on the page.
// Pure and synchronous; it uses exactly prepareSeries + fillSeries of import-core.mjs.
// Contract documented at the top of import-glue.js (window.FCFill.fillDated).
import {RULE_VERSION,prepareSeries,fillSeries,parseDate,detectFrequency} from './import-core.mjs?v=1.8.0';

export const MAX_SLOTS = 50000;

// Page dates follow ISO 8601 as accepted by app.js: 2026-06-01, 2026-06-01T10:00, 2026-06-01 10:00+02:00,
// 2026-06 (months). The core parser needs "+02:00" and at most milliseconds: normalise only those two points.
export function normaliseDate(s) {
  let t = String(s).trim();
  t = t.replace(/\s*([+-]\d{2})(\d{2})$/, '$1:$2').replace(/\s+(Z|[+-]\d{2}:\d{2})$/, '$1');
  t = t.replace(/(:\d{2}\.\d{3})\d+/, '$1');
  return t;
}

// One date written back for the page: a date alone at midnight UTC for daily, weekly and monthly grids
// (app.js reads month grids only without a time), else full UTC time "YYYY-MM-DDTHH:MM:SSZ" (milliseconds if any).
export function formatDate(t, kind) {
  const s = new Date(t).toISOString();
  if (kind !== 'intraday' && s.endsWith('T00:00:00.000Z')) return s.slice(0, 10);
  return s.endsWith('.000Z') ? s.slice(0, 19) + 'Z' : s;
}

export function fillDated(datesISO, values, {maxSlots = MAX_SLOTS} = {}) {
  if (!Array.isArray(values) && !ArrayBuffer.isView(values)) throw Error('FCFill: values must be an array of numbers (NaN = missing).');
  const vals = Array.from(values, v => (typeof v === 'number' ? v : NaN));
  if (vals.length < 2) throw Error('FCFill: at least two values are needed.');
  const dated = Array.isArray(datesISO);
  if (dated && datesISO.length !== vals.length) throw Error('FCFill: dates and values have different lengths.');
  let times = null;
  if (dated) times = datesISO.map((d, i) => {
    try { return parseDate(normaliseDate(d)); } catch (e) { throw Error(`FCFill: line ${i + 1}: ${e.message}`); }
  });
  if (!dated && vals.length > maxSlots) throw Error(`FCFill: more than ${maxSlots.toLocaleString('en')} values.`);
  if (dated) { // count the grid slots first, so that a too long span is reported as such
    const f = detectFrequency(times), first = new Date(times[0]), last = new Date(times.at(-1));
    const slots = f.kind === 'monthly'
      ? ((last.getUTCFullYear() - first.getUTCFullYear()) * 12 + last.getUTCMonth() - first.getUTCMonth()) / f.stepMonths + 1
      : Math.round((times.at(-1) - times[0]) / f.stepMs) + 1;
    if (slots > maxSlots) throw Error(`FCFill: the dates span ${slots.toLocaleString('en')} time steps once the missing steps are inserted (at most ${maxSlots.toLocaleString('en')}).`);
  }
  const p = prepareSeries({values: vals, times, limit: dated ? maxSlots : vals.length, maxLimit: maxSlots});
  if (p.diagnostic.omittedByLimit) throw Error(`FCFill: the dates span more than ${maxSlots.toLocaleString('en')} time steps once the missing steps are inserted.`);
  const r = fillSeries(p), kind = r.frequency.kind, d = r.diagnostic;
  const inserted = r.reasons.map(why => why.includes('missing timestamp'));
  const unresolved = []; r.values.forEach((v, i) => { if (!Number.isFinite(v)) unresolved.push(i); });
  const nInserted = inserted.filter(Boolean).length;
  return {
    rule: RULE_VERSION,
    datesISO: r.times ? r.times.map(t => formatDate(t, kind)) : null,
    values: r.values,
    filled: r.imputed.slice(),
    inserted,
    unresolved,
    donor: r.donor.slice(),
    method: r.method.slice(),
    frequency: {...r.frequency},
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
