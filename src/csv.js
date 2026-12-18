// Small CSV reader. Indonesian Excel saves CSV with ";" between cells and "," as the decimal mark,
// so the separator is detected from the heading line and reported back to the caller.

function detectDelimiter(line) {
  const counts = { ',': 0, ';': 0, '\t': 0 };
  let quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && ch in counts) counts[ch] += 1;
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][1] === 0
    ? ','
    : Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
}

// A quote mark opens a quoted cell only as the first thing in a cell (spaces before it are fine).
// Anywhere else it is ordinary text, so an inch mark (Pipa 2" galvanis) cannot swallow the rows
// after it. `bad` holds the numbers of the records (1 = the heading row) whose quote marks cannot
// be read safely; `spill[i]` is set when record i has a quoted cell with a line break in it, and
// counts the separators inside that cell.
function splitRecords(text, delimiter) {
  const records = [];
  const bad = new Set();
  const spill = [];
  let cell = '';
  let row = [];
  let quoted = false;
  let closed = false; // this cell was quoted and its closing quote mark has been read
  let inner = 0;
  let broken = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i += 1; }
      else if (ch === '"') {
        quoted = false; closed = true;
        if (broken) spill[records.length] = Math.max(spill[records.length] ?? 0, inner);
      } else {
        cell += ch;
        if (ch === delimiter) inner += 1;
        else if (ch === '\n' || ch === '\r') broken = true;
      }
    } else if (ch === '"' && !closed && cell.trim() === '') { quoted = true; inner = 0; broken = false; }
    else if (ch === delimiter) { row.push(cell); cell = ''; closed = false; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell); cell = ''; closed = false;
      records.push(row); row = [];
    } else {
      // Text after a closing quote mark ("Super" selang): the cell cannot be told from one cut short.
      if (closed && ch !== ' ' && ch !== '\t') bad.add(records.length + 1);
      cell += ch;
    }
  }
  if (quoted) bad.add(records.length + 1); // opened and never closed
  if (cell !== '' || row.length) { row.push(cell); records.push(row); }
  return { records, bad, spill };
}

// Returns { headers, rows, delimiter, findings }. Each row is { line, cells: { heading: text } };
// `line` is the line number in the file (the heading is line 1). Blank lines are skipped.
// `findings` lists the rows that cannot be read cell for cell (an unpaired quote mark, or more
// cells than the heading row). When there is one, `rows` is empty: a file that may have rows
// merged or cells in the wrong columns is never handed on to be built. A row with fewer cells is
// read as before (Excel can leave empty cells off the end of a row); nothing can be lost that way.
export function parseCsv(input) {
  const text = String(input).replace(/^﻿/, '');
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  const delimiter = detectDelimiter(firstLine);
  const { records, bad, spill } = splitRecords(text, delimiter);
  if (records.length === 0) return { headers: [], rows: [], delimiter, findings: [] };
  const headers = records[0].map((h) => h.trim());
  const width = headers.length;
  const findings = [];
  // Some exporters end EVERY data row with one extra separator (`1;2;3;` under `a;b;c`). That is read as a file
  // whose rows all carry the same empty extra cells; a separator inside a cell is not that, because it hits only
  // the rows that hold one. With one data row the two cannot be told apart, so it stays refused.
  const data = records.slice(1).filter((r) => r.some((c) => c.trim() !== ''));
  const extra = data.length > 1 ? data[0].length - width : 0;
  const trailing = extra > 0 && data.every((r) => r.length === width + extra && r.slice(width).every((c) => c.trim() === ''));
  records.forEach((record, i) => {
    // A line break inside quotes is fine (Alt+Enter in Excel) unless the row then has the wrong
    // number of cells or the cell holds a whole row's worth of separators: then it swallowed rows.
    const swallowed = spill[i] !== undefined && (record.length !== width || spill[i] >= Math.max(width - 1, 1));
    if (bad.has(i + 1) || swallowed) findings.push({ level: 'error', code: 'CSV_QUOTE', line: i + 1 });
    else if (record.length > width && !trailing && record.some((c) => c.trim() !== '')) {
      findings.push({ level: 'error', code: 'CSV_CELLS', line: i + 1, params: { got: record.length, expected: width, delimiter: delimiter === '\t' ? 'Tab' : delimiter } });
    }
  });
  if (findings.length) return { headers, rows: [], delimiter, findings };
  const rows = [];
  records.slice(1).forEach((record, i) => {
    if (record.every((c) => c.trim() === '')) return;
    const cells = {};
    headers.forEach((h, c) => { if (h) cells[h] = (record[c] ?? '').trim(); });
    rows.push({ line: i + 2, cells });
  });
  return { headers, rows, delimiter, findings };
}
