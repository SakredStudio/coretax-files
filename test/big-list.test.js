// D14 A2 (review finding B4, the rest): a big file must not be checked again on every key press,
// and a list of up to 300,000 findings must not be drawn in full. The re-check waits until typing
// has paused (about 300 ms), and the page draws at most the first 500 findings plus one line that
// says how many more there are. The page is run against a small stand-in for the browser's document.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildFromCsv, text, MESSAGES } from '../src/index.js';

const SELLER = { sellerTin: '0123456789012345', sellerIdtku: '0123456789012345000000' };
// \r\n is accepted: a Windows checkout may hand the sample over with Windows line endings.
const sampleLines = (await readFile(new URL('../samples/faktur-keluaran-contoh.csv', import.meta.url), 'utf8')).split(/\r?\n/).filter(Boolean);
const [heading, firstRow] = sampleLines;
const columns = heading.replace(/^\uFEFF/, '').split(';');
/** A made-up file whose every row has exactly one mistake (a transaction code that does not exist). */
function fileWithMistakes(n) {
  const rows = [];
  for (let i = 0; i < n; i += 1) {
    const cells = firstRow.split(';');
    cells[columns.indexOf('Ref')] = `INV-${i}`;
    cells[columns.indexOf('TrxCode')] = '99';
    rows.push(cells.join(';'));
  }
  return [heading, ...rows].join('\n');
}

function node() {
  return {
    hidden: false, textContent: '', className: '', value: '', disabled: false, dataset: {}, children: [], listeners: {},
    classList: { add() {}, remove() {} },
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren(...nodes) { this.children = nodes; },
    setAttribute() {},
  };
}
const byId = {};
globalThis.document = {
  documentElement: node(),
  getElementById: (id) => (byId[id] ||= node()),
  querySelectorAll: () => [],
  createElement: () => node(),
};
await import('../web/app.js');
const fire = async (id, type, event) => { for (const fn of byId[id].listeners[type]) await fn(event); };
const listed = () => byId.findings.children.map((li) => li.children.map((c) => c.textContent).join(' | ') || li.textContent);
const open = (csv, name = 'faktur.csv') => fire('file', 'change', { target: { files: [{ name, size: csv.length, text: async () => csv }] } });
// Every check of the file ends with one redraw of the findings list, so redraws count the checks.
let checks = 0;
const findingsList = document.getElementById('findings');
const draw = findingsList.replaceChildren;
findingsList.replaceChildren = function replaceChildren(...nodes) { checks += 1; return draw.apply(this, nodes); };

test('typing in the tax number boxes checks the file once, after typing has paused for about 300 ms', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  Object.assign(byId.sellerTin, { value: SELLER.sellerTin });
  Object.assign(byId.sellerIdtku, { value: SELLER.sellerIdtku });
  await open(sampleLines.join('\n'));
  assert.equal(checks, 1, 'opening a file checks it at once');
  assert.match(byId.verdict.className, /ok/);

  // Sixteen key presses, 50 ms apart: no check while the typing goes on.
  byId.sellerTin.value = '';
  for (const digit of '0123456789012345') {
    byId.sellerTin.value += digit;
    await fire('sellerTin', 'input', {});
    t.mock.timers.tick(50);
  }
  assert.equal(checks, 1, 'not one check per key press');
  t.mock.timers.tick(249);
  assert.equal(checks, 1, 'still waiting just before 300 ms');
  t.mock.timers.tick(1);
  assert.equal(checks, 2, 'one check after the pause');
  t.mock.timers.tick(5000);
  assert.equal(checks, 2, 'and no second one');

  // The check that runs after the pause sees what is in the boxes at that moment, in both boxes.
  byId.sellerTin.value = '123';
  await fire('sellerTin', 'input', {});
  t.mock.timers.tick(200);
  await fire('sellerIdtku', 'input', {});
  t.mock.timers.tick(299);
  assert.match(byId.verdict.className, /ok/, 'the old result stays on screen while typing');
  t.mock.timers.tick(1);
  assert.equal(checks, 3);
  assert.match(byId.verdict.className, /error/, 'a 3-digit tax number is an error');
  assert.equal(byId.download.disabled, true);

  // Opening another file does not wait, and a pause that was still running does not check a second time.
  byId.sellerTin.value = SELLER.sellerTin;
  await fire('sellerTin', 'input', {});
  await open(sampleLines.join('\n'));
  assert.equal(checks, 4, 'a new file is checked at once');
  assert.match(byId.verdict.className, /ok/);
  t.mock.timers.tick(1000);
  assert.equal(checks, 4, 'the pending re-check was dropped');
});

test('at most the first 500 findings are drawn, with one line saying how many more there are', async () => {
  byId.sellerTin.value = SELLER.sellerTin;
  byId.sellerIdtku.value = SELLER.sellerIdtku;
  const csv = fileWithMistakes(700);
  const all = buildFromCsv(csv, SELLER).findings;
  const errors = all.filter((f) => f.level === 'error').length;
  assert.ok(errors >= 700 && all.length > 500, 'the made-up file has more than 500 findings');

  await open(csv);
  const lines = listed();
  assert.equal(lines.length, 501, '500 findings and one closing line');
  assert.equal(lines[500], `File | Masih ada ${all.length - 500} temuan lain yang tidak ditampilkan di sini. Perbaiki temuan di atas, lalu periksa file lagi.`);
  assert.equal(byId.findings.children[500].className, 'info');
  // The first 500 are the same ones, in the same order, as before: errors first, by row.
  assert.match(lines[0], /^Baris 2 · INV-0 \| /);
  assert.ok(byId.findings.children.slice(0, 500).every((li) => li.className === 'error'));
  // The numbers above the list still count every finding, shown or not.
  assert.ok(byId.findingsTitle.textContent.includes(`${errors} kesalahan`), byId.findingsTitle.textContent);
  assert.ok(byId.verdict.textContent.includes(String(errors)));

  // The wording sits with the other finding messages, in both languages, with no word about money.
  assert.ok(MESSAGES.MORE_FINDINGS?.id && MESSAGES.MORE_FINDINGS?.en);
  assert.equal(text({ code: 'MORE_FINDINGS', params: { count: 7 } }, 'en'), '7 more findings are not shown here. Fix the ones above, then check the file again.');
  for (const lang of ['id', 'en']) assert.doesNotMatch(MESSAGES.MORE_FINDINGS[lang], /Rp|rupiah|harga|price|pay|bayar|gratis|free/i);
});

test('a list of 500 findings or fewer is drawn in full, with no closing line', async () => {
  byId.sellerTin.value = SELLER.sellerTin;
  byId.sellerIdtku.value = SELLER.sellerIdtku;
  // Find a file with exactly 500 findings, and one with exactly 501, whatever each row yields.
  const perRow = buildFromCsv(fileWithMistakes(10), SELLER).findings.length / 10;
  assert.ok(Number.isInteger(perRow) && 500 % perRow === 0, `each row gives ${perRow} finding(s)`);
  const exact = fileWithMistakes(500 / perRow);
  assert.equal(buildFromCsv(exact, SELLER).findings.length, 500);
  await open(exact);
  assert.equal(listed().length, 500);
  assert.ok(!listed().some((line) => /tidak ditampilkan/.test(line)));

  await open(sampleLines.join('\n'));
  assert.ok(!listed().some((line) => /tidak ditampilkan/.test(line)));
  assert.match(byId.verdict.className, /ok/);
});

test('Download pressed right after typing saves what is in the boxes now, or nothing when that is wrong', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const saved = [];
  t.mock.method(URL, 'createObjectURL', (blob) => { saved.push(blob); return 'blob:test'; });
  t.mock.method(URL, 'revokeObjectURL', () => {});
  t.mock.method(document, 'createElement', () => Object.assign(node(), { click() {} }));
  byId.sellerTin.value = SELLER.sellerTin;
  byId.sellerIdtku.value = SELLER.sellerIdtku;
  await open(sampleLines.join('\n'));

  byId.sellerTin.value = '9876543210987654';
  byId.sellerIdtku.value = '9876543210987654000000';
  await fire('sellerTin', 'input', {});
  await fire('download', 'click', {});
  assert.equal(saved.length, 1);
  const xml = await saved[0].text();
  assert.ok(xml.includes('9876543210987654') && !xml.includes(SELLER.sellerTin), 'the new tax number, not the old one');

  byId.sellerTin.value = '123';
  await fire('sellerTin', 'input', {});
  await fire('download', 'click', {});
  assert.equal(saved.length, 1, 'a wrong tax number saves nothing');
  assert.match(byId.verdict.className, /error/);
});
