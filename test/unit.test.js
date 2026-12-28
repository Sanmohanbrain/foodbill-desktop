'use strict';
const test = require('node:test');
const assert = require('node:assert');
const net = require('node:net');
const { printTarget, sameSite, kotsToPrint } = require('../src/site');
const escpos = require('../src/escpos');
const SITE = 'https://fb.ttechnology.in';

test('only print addresses of FoodBill are caught', () => {
  assert.deepEqual(printTarget(`${SITE}/orders/7/invoice?print=1`, SITE), { kind: 'bill', id: 7, url: `${SITE}/orders/7/invoice` });
  assert.equal(printTarget(`${SITE}/kots/9/print?print=1`, SITE).kind, 'kot');
  assert.equal(printTarget(`${SITE}/orders/7/invoice?size=a4&print=1`, SITE).url, `${SITE}/orders/7/invoice?size=a4`);
  assert.equal(printTarget(`${SITE}/orders/7/invoice`, SITE), null);
  assert.equal(printTarget('https://evil.test/orders/7/invoice?print=1', SITE), null);
  assert.equal(sameSite('https://fb.ttechnology.in.evil.test/', SITE), false);
});

test('a KOT prints once, and old ones stay quiet', () => {
  const now = Date.now();
  const at = (min) => new Date(now - min * 60000).toISOString();
  const active = [{ id: 1, printed: false, created_at: at(1) }, { id: 2, printed: true, created_at: at(1) }, { id: 3, printed: false, created_at: at(60) }, { id: 4, printed: false, created_at: at(1) }];
  assert.deepEqual(kotsToPrint({ print_enabled: true, active }, new Set([4]), null, now).map((k) => k.id), [1]);
  assert.deepEqual(kotsToPrint({ print_enabled: true, active }, new Set([4]), new Set([1]), now).map((k) => k.id), [1, 3]); // 3 came late from a phone
  assert.deepEqual(kotsToPrint({ print_enabled: false, active }, new Set(), null, now), []);
  assert.deepEqual(kotsToPrint(null, new Set()), []);
});

test('picture to ESC/POS: strips, no blank tail, cut', () => {
  const w = 16; const h = 200;
  const px = Buffer.alloc(w * h * 4, 255);
  px.fill(0, 0, 3); px[3] = 255; // first dot black
  const last = (149 * w + 15) * 4;
  px.fill(0, last, last + 3);
  const out = escpos.encode(px, w, h);
  assert.deepEqual([...out.subarray(0, 13)], [0x1b, 0x40, 0x1d, 0x76, 0x30, 0, 2, 0, 128, 0, 0x80, 0, 0]);
  const second = 2 + 8 + 256;
  assert.deepEqual([...out.subarray(second, second + 8)], [0x1d, 0x76, 0x30, 0, 2, 0, 22, 0]);
  assert.equal(out.length, second + 8 + 44 + 7);
});

test('a printer that is off gives a clear message', async () => {
  const s = net.createServer().listen(0, '127.0.0.1');
  await new Promise((r) => s.once('listening', r));
  const { port } = s.address();
  await new Promise((r) => s.close(r));
  await assert.rejects(escpos.send('127.0.0.1', port, Buffer.from('x')), /Check that it is on/);
});
