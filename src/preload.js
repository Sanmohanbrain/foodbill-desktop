'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// What the FoodBill pages may ask of this PC.
contextBridge.exposeInMainWorld('foodbillDesktop', {
  version: process.argv.find((a) => a.startsWith('--foodbill-version='))?.split('=')[1] || '',
  /** { html, kind: 'bill' | 'kot', widthMm? } → { ok, error? } */
  print: (job) => ipcRenderer.invoke('print-html', { html: String(job?.html || ''), kind: job?.kind === 'kot' ? 'kot' : 'bill', widthMm: Number(job?.widthMm) || null }),
  printThisPage: () => ipcRenderer.invoke('print-page'),
  printerSettings: () => ipcRenderer.invoke('open-settings'),
});
