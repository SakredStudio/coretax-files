// D12 review: an exporter that ends every data row with one extra separator is read, not refused;
// a separator inside one cell (only some rows longer) is still refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv } from '../src/csv.js';

test('every data row ends with the same empty extra cell: read as normal', () => {
  const r = parseCsv('a;b;c\r\n1;2;3;\r\n4;5;6;\r\n');
  assert.deepEqual(r.findings, []);
  assert.deepEqual(r.rows.map((x) => x.cells), [{ a: '1', b: '2', c: '3' }, { a: '4', b: '5', c: '6' }]);
});

test('only one row is longer (a separator inside a cell): still refused', () => {
  const r = parseCsv('a;b;c\r\n1;2;3\r\nPT A;B;5;\r\n');
  assert.equal(r.findings[0]?.code, 'CSV_CELLS');
  assert.deepEqual(r.rows, []);
});

test('one data row with an extra empty cell cannot be told apart: still refused', () => {
  assert.equal(parseCsv('a;b;c\n1;2;3;\n').findings[0]?.code, 'CSV_CELLS');
});

test('every row has an extra cell but one of them holds text: still refused', () => {
  assert.equal(parseCsv('a;b;c\n1;2;3;\n4;5;6;x\n').findings[0]?.code, 'CSV_CELLS');
});
