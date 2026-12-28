'use strict';
const fs = require('node:fs');
const path = require('node:path');

/** Settings of this PC (printers, window size) in one small JSON file. */
const DEFAULTS = {
  site: '',
  bill: null, // null = not chosen yet, else { type: 'windows', name } | { type: 'lan', ip, port } | { type: 'ask' } | { type: 'none' }
  kot: { type: 'same' },
  copies: 1,
  leftMm: null, // null = centred on the paper
  driverPaper: false,
  autoKot: false,
  printedKots: [],
  window: { width: 1280, height: 800, maximized: true },
  zoom: 0,
};

class Store {
  constructor(dir) {
    this.file = path.join(dir, 'foodbill-pc.json');
    try { this.data = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(this.file, 'utf8')) }; } catch { this.data = structuredClone(DEFAULTS); }
  }
  set(values) {
    Object.assign(this.data, values);
    // written beside and renamed, so a power cut cannot leave half a file
    fs.writeFileSync(`${this.file}.new`, JSON.stringify(this.data, null, 2));
    fs.renameSync(`${this.file}.new`, this.file);
  }
}

module.exports = { Store };
