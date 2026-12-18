import { parseCsv } from './csv.js';
import * as fakturKeluaran from './faktur-keluaran.js';
import * as returMasukan from './retur-masukan.js';
import { bppu, bp21, bpmp } from './bupot.js';

export { parseCsv } from './csv.js';
export { text, MESSAGES } from './messages.js';
export { fixed2 } from './num.js';
export { fakturKeluaran, returMasukan, bppu, bp21, bpmp };

// File types this library can build. Each has id, label, TEMPLATE, COLUMNS, NOTES, OWN, HINT,
// build(rows, options) and totals(doc).
export const fileTypes = [fakturKeluaran, returMasukan, bppu, bp21, bpmp];

// The largest file that is checked, in MB. Coretax takes at most 1,000 invoices per file, which is
// about 2 MB at ten lines per invoice; far larger files only freeze the browser tab.
export const MAX_FILE_MB = 20;

// The result for a file over the limit, or null. `size` is File.size in bytes (so a page can refuse
// a file before reading it) or the length of the text.
export function tooBig(size) {
  if (!(size > MAX_FILE_MB * 1024 * 1024)) return null;
  return { doc: null, xml: null, findings: [{ level: 'error', code: 'FILE_TOO_BIG', params: { mb: MAX_FILE_MB } }] };
}

// CSV text in, findings and (when nothing blocks) XML out.
// Cells with "," as the decimal mark are assumed when the file uses ";" between cells.
export function buildFromCsv(csvText, options = {}, type = fakturKeluaran) {
  const big = tooBig(String(csvText).length);
  if (big) return { ...big, delimiter: null, type: type.id };
  const { rows, delimiter, findings } = parseCsv(csvText);
  // A file that cannot be read row for row (see csv.js) is refused, never built from what is left.
  if (findings.length) return { doc: null, xml: null, findings, delimiter, type: type.id };
  const result = type.build(rows, { decimalComma: delimiter === ';', ...options });
  return { ...result, delimiter, type: type.id };
}
