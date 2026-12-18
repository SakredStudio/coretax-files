// Review finding B4: a very large file must be refused with a plain message instead of freezing
// the tab. The limit lives in the engine (src/index.js); the page refuses by the file's size
// before it reads a single byte.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as engine from '../src/index.js';

const { buildFromCsv, text, MESSAGES } = engine;
const SELLER = { sellerTin: '0123456789012345', sellerIdtku: '0123456789012345000000', today: '2026-11-18' };
const sample = await readFile(new URL('../samples/faktur-keluaran-contoh.csv', import.meta.url), 'utf8');
const LIMIT_MB = 20;
const OVER = LIMIT_MB * 1024 * 1024 + 1;

test('B4 engine: a file over the limit is refused with one plain finding and nothing is built', () => {
  const result = buildFromCsv(`${sample}\n${' '.repeat(OVER)}`, SELLER);
  assert.deepEqual(result.findings, [{ level: 'error', code: 'FILE_TOO_BIG', params: { mb: LIMIT_MB } }]);
  assert.equal(result.xml, null);
  assert.equal(result.doc, null);
  assert.ok(MESSAGES.FILE_TOO_BIG?.id && MESSAGES.FILE_TOO_BIG?.en);
  assert.match(text(result.findings[0], 'id'), /lebih dari 20 MB/);
  assert.match(text(result.findings[0], 'en'), /over 20 MB/);
});

test('B4 engine: the limit is a size in bytes; a file at or under it is checked as before', () => {
  assert.equal(engine.MAX_FILE_MB, LIMIT_MB);
  assert.equal(engine.tooBig(OVER - 1), null);
  assert.equal(engine.tooBig(0), null);
  assert.equal(engine.tooBig(undefined), null);
  assert.deepEqual(engine.tooBig(OVER).findings.map((f) => f.code), ['FILE_TOO_BIG']);
  const result = buildFromCsv(sample, SELLER);
  assert.deepEqual(result.findings.filter((f) => f.level === 'error'), []);
  assert.ok(result.xml.startsWith('<?xml'));
});

// ---- The page itself, run against a small stand-in for the browser's document. ----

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

test('B4 page: a file over the limit is not read at all, and the page says why', async () => {
  byId.sellerTin.value = SELLER.sellerTin;
  byId.sellerIdtku.value = SELLER.sellerIdtku;
  let read = 0;
  const big = { name: 'besar.csv', size: OVER, text: async () => { read += 1; return sample; } };
  await fire('file', 'change', { target: { files: [big] } });
  assert.equal(read, 0, 'a file over the limit must never be read into memory');
  assert.equal(byId.result.hidden, false);
  assert.equal(byId.download.disabled, true);
  assert.match(byId.verdict.className, /error/);
  assert.equal(listed().length, 1);
  assert.match(listed()[0], /^File \| File ini lebih dari 20 MB/);

  // Dropping the file on the page goes the same way.
  await fire('drop', 'drop', { preventDefault() {}, dataTransfer: { files: [big] } });
  assert.equal(read, 0);
  assert.match(listed()[0], /lebih dari 20 MB/);

  // Typing in the tax number box afterwards does not start a check of the refused file.
  await fire('sellerTin', 'input', {});
  assert.equal(read, 0);
  assert.match(listed()[0], /lebih dari 20 MB/);
});

test('B4 page: a file of ordinary size is read and checked as before, also right after a refused one', async () => {
  let read = 0;
  const ok = { name: 'faktur.csv', size: sample.length, text: async () => { read += 1; return sample; } };
  await fire('file', 'change', { target: { files: [ok] } });
  assert.equal(read, 1);
  assert.equal(byId.download.disabled, false);
  assert.match(byId.verdict.className, /ok/);
  assert.ok(!listed().some((line) => /20 MB/.test(line)), 'the refusal is gone from the list');
  // A file exactly at the limit is still read.
  let edge = 0;
  await fire('file', 'change', { target: { files: [{ name: 'batas.csv', size: OVER - 1, text: async () => { edge += 1; return sample; } }] } });
  assert.equal(edge, 1);
  assert.equal(byId.download.disabled, false);
});
