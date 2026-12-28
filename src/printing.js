'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { BrowserWindow } = require('electron');
const escpos = require('./escpos');

const PX_PER_MM = 96 / 25.4;
// What the print head really reaches: 80 mm paper prints 72 mm, 58 mm paper prints 48 mm.
const HEAD = { 80: { mm: 72, dots: 576 }, 58: { mm: 48, dots: 384 } };

class Printing {
  constructor(store, partition) {
    this.store = store;
    this.partition = partition;
    this.line = Promise.resolve();
  }

  /** The printer for a bill or KOT, or null when nobody has chosen one yet. */
  target(kind) {
    const { bill, kot } = this.store.data;
    return kind === 'kot' && kot.type !== 'same' ? kot : bill;
  }

  /** job: { kind: 'bill' | 'kot', url | html, widthMm? }. One at a time, in order. */
  print(job, target = this.target(job.kind)) {
    const run = this.line.then(() => this.run(job, target));
    this.line = run.catch(() => {});
    return run;
  }

  async run(job, target) {
    if (!target) throw new Error('No printer is chosen.');
    if (target.type === 'none') return;
    const lan = target.type === 'lan';
    const win = new BrowserWindow({
      show: false, width: 800, height: 1000, useContentSize: true, enableLargerThanScreen: true,
      webPreferences: { partition: this.partition, spellcheck: false, sandbox: true, offscreen: lan, backgroundThrottling: false },
    });
    let temp;
    try {
      if (job.html) {
        temp = path.join(os.tmpdir(), `foodbill-${crypto.randomUUID()}.html`);
        fs.writeFileSync(temp, job.html, { mode: 0o600 });
        await limit(win.loadFile(temp), 15000);
      } else {
        await limit(win.loadURL(job.url), 15000);
        // a login page or an error page must never come out of the printer
        if (new URL(win.webContents.getURL()).pathname !== new URL(job.url).pathname) throw new Error('Please log in to FoodBill again.');
        if (await win.webContents.executeJavaScript('performance.getEntriesByType("navigation")[0]?.responseStatus || 200') >= 400) throw new Error('FoodBill could not open this bill.');
      }
      const paper = await this.paper(win, job);
      if (lan) await this.toLan(win, paper || 80, target);
      else await this.toWindows(win, paper, target);
    } finally {
      win.destroy();
      if (temp) fs.rmSync(temp, { force: true });
    }
  }

  /** 80, 58, or null for A4. The pages say it in their @page rule. */
  async paper(win, job) {
    if (job.widthMm) return Number(job.widthMm) <= 58 ? 58 : 80;
    return win.webContents.executeJavaScript(`(() => {
      const css = [...document.querySelectorAll('style')].map((s) => s.textContent).join('');
      const m = /@page\\s*{[^}]*size:\\s*(\\d+)mm/.exec(css);
      return m ? (Number(m[1]) <= 58 ? 58 : 80) : null;
    })()`);
  }

  /** Waits for pictures and lays the receipt out exactly as wide as the print head. Returns its height in CSS pixels. */
  async layout(win, paper, leftMm) {
    await win.webContents.insertCSS(`html { margin: 0 !important; background: #fff !important; }
      body { box-sizing: border-box !important; width: ${HEAD[paper].mm}mm !important; margin: 0 0 0 ${leftMm}mm !important; padding: 1mm !important; }
      .noprint { display: none !important; }`, { cssOrigin: 'author' });
    return win.webContents.executeJavaScript(`(async () => {
      await Promise.race([Promise.all([...document.images].map((i) => i.decode().catch(() => {}))), new Promise((r) => setTimeout(r, 4000))]);
      await document.fonts.ready;
      return Math.ceil(document.body.getBoundingClientRect().bottom);
    })()`);
  }

  async toWindows(win, paper, target) {
    const { copies, driverPaper, leftMm } = this.store.data;
    const ask = target.type === 'ask';
    const options = { silent: !ask, printBackground: true, copies: ask ? 1 : copies, ...(ask ? {} : { deviceName: target.name }) };
    if (!ask) {
      const list = await win.webContents.getPrintersAsync();
      if (!list.some((p) => p.name === target.name)) throw new Error(`The printer "${target.name}" is not on this PC any more.`);
    }
    if (paper) {
      const height = await this.layout(win, paper, leftMm ?? (paper - HEAD[paper].mm) / 2);
      options.margins = { marginType: 'none' };
      if (driverPaper) options.usePrinterDefaultPageSize = true;
      // a page wider than it is tall would be turned sideways
      else options.pageSize = { width: paper * 1000, height: Math.round(Math.max(height / PX_PER_MM + 5, paper + 1) * 1000) };
    } else options.pageSize = 'A4';
    await new Promise((resolve, reject) => {
      win.webContents.print(options, (ok, why) => (ok || /cancel/i.test(why) ? resolve() : reject(new Error(`Windows could not print (${why}).`))));
    });
  }

  async toLan(win, paper, target) {
    const { dots, mm } = HEAD[paper];
    win.setContentSize(dots, 1000);
    const height = await this.layout(win, paper, 0);
    // Not setZoomFactor: Chromium shares that between all windows of a website, so the billing screen would grow with it.
    const scale = dots / (mm * PX_PER_MM);
    await win.webContents.insertCSS(`html { zoom: ${scale / win.webContents.getZoomFactor()} !important; } ::-webkit-scrollbar { display: none; }`);
    const tall = Math.ceil(height * scale * 1.02) + 16; // encode() leaves out the blank end
    const image = await this.picture(win, dots, tall);
    const data = escpos.encode(image.toBitmap(), image.getSize().width, image.getSize().height);
    for (let n = 0; n < this.store.data.copies; n++) await escpos.send(target.ip, target.port || 9100, data);
  }

  async picture(win, width, height) {
    win.setContentSize(width, height);
    for (let n = 0; n < 120; n++) {
      win.webContents.invalidate(); // a hidden window does not always redraw by itself after a new size
      await new Promise((r) => setTimeout(r, 100));
      const image = await win.webContents.capturePage();
      const size = image.getSize();
      if (size.width === width && size.height === height) return image;
      if (size.height >= height && size.width > width) return image.resize({ width, quality: 'best' }); // Windows display scaling
    }
    throw new Error('The bill could not be drawn for the printer.');
  }
}

const limit = (promise, ms) => Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error('FoodBill did not answer in time.')), ms).unref())]);

module.exports = { Printing, HEAD };
