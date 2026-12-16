// A number that can be read two ways is never guessed (Duet review 2026-12, coretax-files A1).
// "150.000" in a file with "," between cells can mean 150 or 150000. The tool stops and names the row.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFromCsv, text } from '../src/index.js';
import { parseAmount } from '../src/num.js';

const SELLER = { sellerTin: '0123456789012345', sellerIdtku: '0123456789012345000000', today: '2026-11-18' };
const HEAD = ['Ref', 'TaxInvoiceDate', 'TrxCode', 'BuyerDocument', 'BuyerTin', 'BuyerName', 'BuyerAdress', 'BuyerIDTKU', 'Opt', 'Name', 'Unit', 'Price', 'Qty', 'TaxBase', 'OtherTaxBase', 'VAT'];
// One made-up invoice row; `money` is [Price, Qty, TaxBase, OtherTaxBase, VAT] as written in the file.
function file(delimiter, money) {
  const quote = (cell) => (cell.includes(delimiter) ? `"${cell}"` : cell);
  const cells = ['INV-1', '03/11/2026', '04', 'TIN', '0987654321098765', 'PT Contoh', 'Jl Contoh 1', '0987654321098765000000', 'A', 'Kertas A4', 'UM.0021', ...money];
  return [HEAD.join(delimiter), cells.map(quote).join(delimiter)].join('\n');
}
const errors = (result) => result.findings.filter((f) => f.level === 'error');

test('comma file, thousands written with dots: stops and names the row, builds no XML', () => {
  const result = buildFromCsv(file(',', ['Rp150.000', '2', 'Rp300.000', 'Rp275.000', 'Rp33.000']), SELLER);
  const found = errors(result);
  assert.deepEqual([...new Set(found.map((f) => f.code))], ['AMBIGUOUS_NUMBER']);
  assert.deepEqual(found.map((f) => f.field).sort(), ['OtherTaxBase', 'Price', 'TaxBase', 'VAT']);
  assert.ok(found.every((f) => f.line === 2), 'every finding points at row 2');
  assert.equal(result.xml, null);
  const price = found.find((f) => f.field === 'Price');
  assert.match(text(price, 'en'), /"Price" holds "Rp150\.000", which can mean 150000 or 150\./);
  assert.match(text(price, 'id'), /bisa berarti 150000 atau 150\./);
});

test('semicolon file, thousands written with one comma: also refused, not read as 150', () => {
  const result = buildFromCsv(file(';', ['150,000', '2', '300,000', '275,000', '33,000']), SELLER);
  assert.deepEqual([...new Set(errors(result).map((f) => f.code))], ['AMBIGUOUS_NUMBER']);
  assert.equal(result.xml, null);
});

test('Indonesian style in a semicolon file still builds, with and without decimals', () => {
  const whole = buildFromCsv(file(';', ['150.000', '2', '300.000', '275.000', '33.000']), SELLER);
  assert.deepEqual(errors(whole), []);
  assert.match(whole.xml, /<Price>150000<\/Price>/);
  assert.match(whole.xml, /<VAT>33000<\/VAT>/);
  const cents = buildFromCsv(file(';', ['150.000,50', '2', '300.001,00', '275.000,92', '33.000,11']), SELLER);
  assert.deepEqual(errors(cents), []);
  assert.match(cents.xml, /<Price>150000\.5<\/Price>/);
});

test('English style in a comma file still builds, with and without decimals', () => {
  const whole = buildFromCsv(file(',', ['150,000', '2', '300,000', '275,000', '33,000']), SELLER);
  assert.deepEqual(errors(whole), []);
  assert.match(whole.xml, /<Price>150000<\/Price>/);
  const cents = buildFromCsv(file(',', ['150,000.50', '2', '300,001.00', '275,000.92', '33,000.11']), SELLER);
  assert.deepEqual(errors(cents), []);
  assert.match(cents.xml, /<Price>150000\.5<\/Price>/);
});

test('plain numbers and millions with dots in a comma file are still read', () => {
  const result = buildFromCsv(file(',', ['1.500.000', '2', '3000000', '2750000.00', '330000']), SELLER);
  assert.deepEqual(errors(result), []);
  assert.match(result.xml, /<Price>1500000<\/Price>/);
});

test('parseAmount: what is refused and what is certain', () => {
  // Refused: one mark, 1 to 3 digits before it, exactly 3 after, and it is this file's decimal mark.
  for (const [textIn, comma] of [['150.000', false], ['1.500', false], ['Rp 25.000', false], ['-150.000', false], ['150,000', true], ['2,500', true]]) {
    assert.equal(parseAmount(textIn, comma).ambiguous, true, `${textIn} (decimalComma=${comma})`);
  }
  assert.deepEqual(parseAmount('150.000', false), { ambiguous: true, small: '150', big: '150000' });
  // Certain: the other mark of the same shape is this file's thousands mark.
  assert.equal(parseAmount('150.000', true).cents, 15000000);
  assert.equal(parseAmount('150,000', false).cents, 15000000);
  // Certain: decimals that cannot be a thousands group.
  assert.equal(parseAmount('150.5', false).cents, 15050);
  assert.equal(parseAmount('150.50', false).cents, 15050);
  assert.equal(parseAmount('2,5', true).cents, 250);
  assert.equal(parseAmount('0.125', false).decimals, 3);
  assert.equal(parseAmount('1500.000', false).cents, 150000);
  assert.equal(parseAmount('1.200.000,50', false).cents, 120000050);
  assert.equal(parseAmount('1,200,000.50', true).cents, 120000050);
});
