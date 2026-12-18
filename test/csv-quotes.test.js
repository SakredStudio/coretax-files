// Review finding B1: a stray quote mark in a cell (an inch mark, `Pipa 2" galvanis`) must never
// swallow or merge rows. Either every row is read as written, or the file is refused with a
// message that names the row. Correctly quoted files must keep reading exactly as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFromCsv, parseCsv, text, MESSAGES } from '../src/index.js';

const SELLER = { sellerTin: '0123456789012345', sellerIdtku: '0123456789012345000000', today: '2026-11-18' };
const HEAD = 'Ref,TaxInvoiceDate,TrxCode,AddInfo,FacilityStamp,BuyerDocument,BuyerTin,BuyerDocumentNumber,BuyerName,BuyerAdress,BuyerEmail,BuyerIDTKU,Opt,Code,Name,Unit,Price,Qty,TotalDiscount,TaxBase,OtherTaxBase,VATRate,VAT';
// One made-up invoice row. `name` and `buyer` are written into the file exactly as given.
const row = (ref, name, price, qty, buyer = 'PT Contoh') => `${ref},2026-11-03,04,,,TIN,0987654321098765,,${buyer},Jl. Contoh 1,,0987654321098765000000,A,,${name},UM.0018,${price},${qty},0,,,,`;
const file = (...rows) => [HEAD, ...rows].join('\n');
const errors = (result) => result.findings.filter((f) => f.level === 'error').map((f) => [f.code, f.line]);
const names = (csv) => parseCsv(csv).rows.map((r) => [r.line, r.cells.Ref, r.cells.Name, r.cells.Price]);

test('B1: inch marks inside cells are kept as text and every row is read (the review file)', () => {
  const csv = file(row('A1', 'Pipa 2" galvanis', 100000, 1), row('A2', 'Kabel', 5000, 2), row('A3', 'Selang 1" karet', 7000, 3));
  assert.deepEqual(names(csv), [[2, 'A1', 'Pipa 2" galvanis', '100000'], [3, 'A2', 'Kabel', '5000'], [4, 'A3', 'Selang 1" karet', '7000']]);
  const result = buildFromCsv(csv, SELLER);
  assert.deepEqual(errors(result), []);
  assert.equal(result.doc.invoices.length, 3, 'three invoices in, three out');
  assert.deepEqual(result.xml.match(/<Name>[^<]*<\/Name>/g), ['<Name>Pipa 2&quot; galvanis</Name>', '<Name>Kabel</Name>', '<Name>Selang 1&quot; karet</Name>']);
  assert.deepEqual(result.xml.match(/<Price>[^<]*<\/Price>/g), ['<Price>100000</Price>', '<Price>5000</Price>', '<Price>7000</Price>']);
});

test('B1: a single stray quote mark (odd count) does not swallow the rest of the file', () => {
  const csv = file(row('A1', 'Pipa 2" galvanis', 100000, 1), row('A2', 'Kabel', 5000, 2), row('A3', 'Selang', 7000, 3));
  assert.deepEqual(names(csv).map((r) => r[2]), ['Pipa 2" galvanis', 'Kabel', 'Selang']);
  assert.equal(buildFromCsv(csv, SELLER).doc.invoices.length, 3);
  // The same at the very end of a cell, and with ";" between cells.
  assert.deepEqual(parseCsv('A;B\nPipa 2";1\nKabel;2\n').rows.map((r) => [r.line, r.cells.A, r.cells.B]), [[2, 'Pipa 2"', '1'], [3, 'Kabel', '2']]);
});

test('B1: a cell that opens with a quote mark that is never closed stops the file and names the row', () => {
  const csv = file(row('A1', 'Kabel', 5000, 2), row('A2', '"Pipa besar', 100000, 1), row('A3', 'Selang', 7000, 3));
  const parsed = parseCsv(csv);
  assert.deepEqual(parsed.findings.map((f) => [f.level, f.code, f.line]), [['error', 'CSV_QUOTE', 3]]);
  assert.deepEqual(parsed.rows, [], 'no rows are handed on from a file that could not be read row for row');
  assert.equal(parsed.headers.length, 23, 'the heading row is still reported');
  const result = buildFromCsv(csv, SELLER);
  assert.deepEqual(errors(result), [['CSV_QUOTE', 3]]);
  assert.equal(result.xml, null);
  assert.equal(result.doc, null);
});

test('B1: text after a closing quote mark stops the file and names the row', () => {
  // `"Super" selang` cannot be told apart from a cell cut short, so it is not guessed.
  const result = buildFromCsv(file(row('A1', 'Kabel', 5000, 2), row('A2', '"Super" selang', 7000, 3)), SELLER);
  assert.deepEqual(errors(result), [['CSV_QUOTE', 3]]);
  assert.equal(result.xml, null);
  // An opening stray quote in one row and another quote mark later: rows in between are not merged.
  const merged = buildFromCsv(file(row('A1', '"Pipa besar', 100000, 1), row('A2', 'Kabel', 5000, 2), row('A3', '"Selang', 7000, 3)), SELLER);
  assert.deepEqual(errors(merged), [['CSV_QUOTE', 2]]);
  assert.equal(merged.xml, null);
});

test('B1: a quoted cell that runs over whole rows is refused, whatever column the quote marks sit in', () => {
  // Same column: the result has the right number of cells, so only the swallowed rows give it away.
  const same = buildFromCsv(file(row('A1', '"Pipa besar', 100000, 1), row('A2', 'Kabel', 5000, 2), row('A3', 'Selang 1"', 7000, 3)), SELLER);
  assert.deepEqual(errors(same), [['CSV_QUOTE', 2]]);
  assert.equal(same.xml, null);
  // Next row, same column (no row in between).
  const next = buildFromCsv(file(row('A1', '"Pipa besar', 100000, 1), row('A2', 'Selang 1"', 7000, 3)), SELLER);
  assert.deepEqual(errors(next), [['CSV_QUOTE', 2]]);
  // Different columns: opens in Name (row 2), closes in BuyerName (row 3), and the other way round.
  const later = buildFromCsv(file(row('A1', '"Pipa besar', 100000, 1), row('A2', 'Kabel', 5000, 2, 'Toko 5"')), SELLER);
  assert.deepEqual(errors(later), [['CSV_QUOTE', 2]]);
  const earlier = buildFromCsv(file(row('A1', 'Kabel', 5000, 2, '"Toko Lima'), row('A2', 'Selang 1"', 7000, 3)), SELLER);
  assert.deepEqual(errors(earlier), [['CSV_QUOTE', 2]]);
  for (const r of [same, next, later, earlier]) assert.equal(r.xml, null);
});

test('B1: a row with more cells than the heading row is an error, not silently cut or shifted', () => {
  // An unquoted comma inside the name pushes every later cell one column to the right. The cell
  // pushed off the end is empty here, so nothing but the count shows it.
  const csv = file(row('A1', 'Kabel', 5000, 2), row('A2', 'Pipa, galvanis', 100000, 1));
  const parsed = parseCsv(csv);
  assert.deepEqual(parsed.findings, [{ level: 'error', code: 'CSV_CELLS', line: 3, params: { got: 24, expected: 23, delimiter: ',' } }]);
  assert.deepEqual(parsed.rows, []);
  const result = buildFromCsv(csv, SELLER);
  assert.deepEqual(errors(result), [['CSV_CELLS', 3]]);
  assert.equal(result.xml, null);
  // A filled cell past the last heading would be dropped: every such row is listed.
  assert.deepEqual(parseCsv('A;B\n1;2;x\n3;4\n5;6;;y\n').findings.map((f) => [f.code, f.line, f.params.got]), [['CSV_CELLS', 2, 3], ['CSV_CELLS', 4, 4]]);
  assert.equal(parseCsv('A\tB\n1\t2\t3\n').findings[0].params.delimiter, 'Tab');
  // Blank lines are still skipped, however many separators they hold.
  assert.deepEqual(parseCsv('A;B\n1;2\n;;;\n3;4\n').rows.map((r) => [r.line, r.cells.A]), [[2, '1'], [4, '3']]);
  // A short row (empty cells left off the end, as Excel can do) is read as before.
  assert.deepEqual(parseCsv('A;B;C\n1;2\n').rows[0].cells, { A: '1', B: '2', C: '' });
  assert.deepEqual(parseCsv('A;B;C\n1;2\n').findings, []);
});

test('B1: the new messages are written in both languages and name what to do', () => {
  for (const code of ['CSV_QUOTE', 'CSV_CELLS']) {
    assert.ok(MESSAGES[code]?.id && MESSAGES[code]?.en, code);
  }
  const cells = { level: 'error', code: 'CSV_CELLS', line: 3, params: { got: 24, expected: 23, delimiter: ',' } };
  assert.match(text(cells, 'en'), /24 cells/);
  assert.match(text(cells, 'en'), /23/);
  assert.match(text(cells, 'id'), /24 sel/);
  assert.match(text({ level: 'error', code: 'CSV_QUOTE', line: 2 }, 'en'), /quote mark \("\)/);
  assert.match(text({ level: 'error', code: 'CSV_QUOTE', line: 2 }, 'id'), /tanda kutip \("\)/i);
});

// ---- Files that are quoted correctly must read exactly as they did before the fix. ----

test('correct quoting still reads the same: separators, doubled quotes and line breaks inside quotes', () => {
  // A comma inside quotes, and an inch mark written the CSV way ("" inside a quoted cell).
  const csv = file(row('A1', '"Pipa 2"" galvanis, hitam"', 100000, 1, '"PT Contoh, Tbk"'), row('A2', '"Kabel ""NYM"" 3x2,5"', 5000, 2));
  assert.deepEqual(parseCsv(csv).findings, []);
  assert.deepEqual(parseCsv(csv).rows.map((r) => [r.line, r.cells.BuyerName, r.cells.Name, r.cells.Price]), [
    [2, 'PT Contoh, Tbk', 'Pipa 2" galvanis, hitam', '100000'],
    [3, 'PT Contoh', 'Kabel "NYM" 3x2,5', '5000'],
  ]);
  const result = buildFromCsv(csv, SELLER);
  assert.deepEqual(errors(result), []);
  assert.deepEqual(result.xml.match(/<Name>[^<]*<\/Name>/g), ['<Name>Pipa 2&quot; galvanis, hitam</Name>', '<Name>Kabel &quot;NYM&quot; 3x2,5</Name>']);

  // A real line break inside a quoted cell (Alt+Enter in Excel) stays one cell in one row,
  // and the rows after it keep their own numbers.
  const multi = parseCsv('A;B;C\r\n1;"Jl. Contoh 1\r\nJakarta; Selatan";x\r\n2;"";y\r\n');
  assert.deepEqual(multi.findings, []);
  assert.deepEqual(multi.rows.map((r) => [r.line, r.cells.A, r.cells.B, r.cells.C]), [[2, '1', 'Jl. Contoh 1\r\nJakarta; Selatan', 'x'], [3, '2', '', 'y']]);
  const address = buildFromCsv(file(row('A1', 'Kabel', 5000, 2).replace('Jl. Contoh 1', '"Jl. Contoh 1\nJakarta, 12345"'), row('A2', 'Selang', 7000, 3)), SELLER);
  assert.deepEqual(errors(address), []);
  assert.equal(address.doc.invoices.length, 2);
  assert.match(address.xml, /<BuyerAdress>Jl\. Contoh 1\nJakarta, 12345<\/BuyerAdress>/);

  // Spaces around a quoted cell, an empty quoted cell, a cell that is only a quote mark, a last line
  // without a line break, tabs between cells, and a byte-order mark.
  assert.deepEqual(parseCsv('A,B,C\n "x,1" , "" ,""""').rows[0].cells, { A: 'x,1', B: '', C: '"' });
  assert.deepEqual(parseCsv('\uFEFFA\tB\r\n"x\ty"\t"say ""hi"""\r\n\r\n2\t3').rows.map((r) => [r.line, r.cells.A, r.cells.B]), [[2, 'x\ty', 'say "hi"'], [4, '2', '3']]);
  assert.equal(parseCsv('A\tB\n1\t2').delimiter, '\t');
});

test('correct quoting still reads the same: every made-up sample file has no CSV finding', async () => {
  const { readFile, readdir } = await import('node:fs/promises');
  const dir = new URL('../samples/', import.meta.url);
  for (const name of await readdir(dir)) {
    const parsed = parseCsv(await readFile(new URL(name, dir), 'utf8'));
    assert.deepEqual(parsed.findings, [], name);
    assert.ok(parsed.rows.length > 0, name);
  }
});
