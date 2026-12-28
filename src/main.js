'use strict';
const path = require('node:path');
const { app, BrowserWindow, Menu, dialog, ipcMain, session, shell } = require('electron');
const { DEFAULT_SITE, sameSite, printTarget, kotsToPrint } = require('./site');
const { Store } = require('./store');
const { Printing } = require('./printing');
const { testPage } = require('./test-page');

if (process.env.FOODBILL_DATA) app.setPath('userData', process.env.FOODBILL_DATA);
app.setAppUserModelId('in.ttechnology.foodbill');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required'); // new-order beep and voice before the first click

const PARTITION = 'persist:foodbill';
const ICON = path.join(__dirname, 'icon.png');
let store;
let site;
let printing;
let main;
let settings;
let waiting = []; // things to print while no printer is chosen yet

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (main) { if (main.isMinimized()) main.restore(); main.focus(); } });
  app.whenReady().then(start);
  app.on('window-all-closed', () => app.quit());
}

function start() {
  store = new Store(app.getPath('userData'));
  site = process.env.FOODBILL_URL || store.data.site || DEFAULT_SITE;
  printing = new Printing(store, PARTITION);

  const ses = session.fromPartition(PARTITION);
  ses.setSpellCheckerEnabled(false);
  ses.setPermissionRequestHandler((wc, permission, done, details) => done(sameSite(details.requestingUrl || wc.getURL(), site) && ['notifications', 'fullscreen', 'clipboard-sanitized-write'].includes(permission)));

  // the login too: written now, not half a minute later
  ses.cookies.on('changed', () => { ses.cookies.flushStore().catch(() => {}); });

  Menu.setApplicationMenu(menu());
  openMain();
  setInterval(autoKot, 5000);
  setInterval(keepSafe, 1000);
}

/* ---------- windows ---------- */

const pageOptions = () => ({ partition: PARTITION, preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true, spellcheck: false, backgroundThrottling: false, additionalArguments: [`--foodbill-version=${app.getVersion()}`] });

function openMain() {
  const { width, height, maximized } = store.data.window;
  main = new BrowserWindow({ width, height, minWidth: 900, minHeight: 600, show: false, icon: ICON, title: 'FoodBill', backgroundColor: '#fafaf9', webPreferences: pageOptions() });
  if (maximized) main.maximize();
  main.once('ready-to-show', () => main?.show());
  setTimeout(() => { if (main && !main.isVisible()) main.show(); }, 2000); // slow internet: an empty window is better than none
  let leaving = false;
  main.on('close', async (e) => {
    if (leaving || main.webContents.isCrashed()) return;
    e.preventDefault();
    const n = await unsent();
    if (n && (await dialog.showMessageBox(main, {
      type: 'info', title: 'FoodBill', message: `${n} ${n === 1 ? 'entry is' : 'entries are'} not sent yet`, noLink: true, defaultId: 0, cancelId: 0,
      detail: 'They are safe on this PC and are sent the next time FoodBill is open with internet.', buttons: ['Stay open', 'Close FoodBill'],
    })).response === 0) return;
    leaving = true;
    main?.close();
  });
  main.on('close', () => store.set({ window: { ...main.getNormalBounds(), maximized: main.isMaximized() }, zoom: main.webContents.getZoomLevel() }));
  main.on('closed', () => { main = null; for (const w of BrowserWindow.getAllWindows()) w.close(); });
  guard(main);
  main.webContents.once('did-finish-load', () => main?.webContents.setZoomLevel(store.data.zoom));
  main.loadURL(site).catch(() => {});
}

/** Bills and orders made without internet that still wait on this PC (the website counts them). */
async function unsent() {
  if (!main) return 0;
  const ask = main.webContents.executeJavaScript('Number(window.foodbillUnsent) || 0').catch(() => 0);
  return Promise.race([ask, new Promise((r) => setTimeout(r, 1500, 0))]); // a frozen page must not keep the window open
}

/* The website keeps unsent bills in localStorage, which Chromium writes to the disk only now and then.
 * A power cut must not lose a bill, so it is written at once when a KOT or bill prints, and within a second otherwise. */
let lastCount = 0;
const writeToDisk = () => session.fromPartition(PARTITION).flushStorageData();
async function keepSafe() {
  if (!main) return;
  const n = await unsent();
  if (n || lastCount) writeToDisk();
  lastCount = n;
}

/** Rules for every window that shows the website. */
function guard(win) {
  const wc = win.webContents;
  // The website prints by opening the bill in a hidden frame. That frame is stopped here and the bill goes straight to the printer.
  // (Caught as a navigation, not as a network request: the website's offline worker answers before the network does.)
  wc.on('will-frame-navigate', (e) => {
    const target = e.isMainFrame ? null : printTarget(e.url, site);
    if (target) { e.preventDefault(); printJob(target); }
  });
  wc.on('will-navigate', (e) => { if (!sameSite(e.url, site)) { e.preventDefault(); outside(e.url); } });
  wc.setWindowOpenHandler(({ url }) => {
    if (sameSite(url, site)) return { action: 'allow', overrideBrowserWindowOptions: { width: 1000, height: 800, icon: ICON, webPreferences: pageOptions() } };
    outside(url);
    return { action: 'deny' };
  });
  wc.on('did-create-window', guard);
  // no internet and no saved copy of the page: say so, and come back alone when the internet does
  wc.on('did-fail-load', (e, code, text, url, isMainFrame) => {
    if (isMainFrame && code !== -3 && sameSite(url, site)) win.loadFile(path.join(__dirname, 'offline.html'), { query: { to: url } });
  });
  wc.on('render-process-gone', (e, { reason }) => { if (reason !== 'clean-exit') setTimeout(() => { if (!win.isDestroyed()) win.loadURL(site).catch(() => {}); }, 1000); });
  // the Print button on an opened thermal bill uses the bill printer too; A4 keeps the Windows dialog
  wc.on('dom-ready', () => {
    const u = URL.parse(wc.getURL());
    if (u && sameSite(u.href, site) && /^\/orders\/\d+\/invoice$/.test(u.pathname) && u.searchParams.get('size') !== 'a4') wc.executeJavaScript('window.print = () => { window.foodbillDesktop.printThisPage(); }; 0').catch(() => {});
  });
}

const outside = (url) => { if (/^(https?|mailto|tel):/i.test(url)) shell.openExternal(url); };

function openSettings() {
  if (settings) return settings.focus();
  settings = new BrowserWindow({
    parent: main || undefined, width: 640, height: 760, minimizable: false, icon: ICON, title: 'Printers', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'settings-preload.js'), spellcheck: false, sandbox: true, contextIsolation: true },
  });
  settings.setMenu(null);
  settings.loadFile(path.join(__dirname, 'settings.html'));
  settings.on('closed', () => { settings = null; waiting = []; });
  return undefined;
}

function menu() {
  const go = (label, url, accelerator) => ({ label, accelerator, click: () => main?.loadURL(new URL(url, site).href).catch(() => {}) });
  return Menu.buildFromTemplate([
    { label: 'FoodBill', submenu: [
      go('Billing', '/pos', 'F2'), go('Kitchen', '/kitchen', 'F3'), go('Orders', '/orders', 'F4'), { type: 'separator' },
      { label: 'Kitchen in a second window', click: () => main?.webContents.executeJavaScript("window.open('/kitchen'); 0", true).catch(() => {}) }, { type: 'separator' },
      { label: 'Printers…', accelerator: 'Ctrl+P', click: openSettings },
      { label: 'Start with Windows', type: 'checkbox', checked: app.getLoginItemSettings().openAtLogin, click: (i) => app.setLoginItemSettings({ openAtLogin: i.checked }) },
      { type: 'separator' }, { role: 'quit', label: 'Exit' },
    ] },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [
      { role: 'reload', label: 'Refresh', accelerator: 'F5' }, { type: 'separator' },
      { role: 'zoomIn', label: 'Bigger', accelerator: 'Ctrl+=' }, { role: 'zoomOut', label: 'Smaller', accelerator: 'Ctrl+-' }, { role: 'resetZoom', label: 'Normal size', accelerator: 'Ctrl+0' }, { type: 'separator' },
      { role: 'togglefullscreen', label: 'Full screen', accelerator: 'F11' },
    ] },
    { label: 'Help', submenu: [{ label: `FoodBill for Windows ${app.getVersion()}`, enabled: false }, { label: 'by TTechnology', enabled: false }] },
  ]);
}

/* ---------- printing ---------- */

const recentKots = new Map(); // the kitchen screen and automatic printing can both ask for the same new KOT

async function printJob(job) {
  if (job.kind === 'kot' && job.id) {
    if (Date.now() - (recentKots.get(job.id) || 0) < 15000) return { ok: true };
    recentKots.set(job.id, Date.now());
  }
  if (!printing.target(job.kind)) {
    waiting.push(job);
    openSettings();
    return { ok: false, error: 'Choose a printer first.' };
  }
  try {
    await printing.print(job);
    return { ok: true };
  } catch (e) {
    recentKots.delete(job.id);
    console.error('Print failed:', job.kind, e.message);
    failed(job, e.message);
    return { ok: false, error: e.message };
  }
}

let failure = null;
/** One message for all failures at that moment: a dead printer must not cover the billing screen in windows. */
async function failed(job, error) {
  if (failure) { failure.push(job); return; }
  failure = [job];
  const { response } = await dialog.showMessageBox(main, {
    type: 'warning', title: 'FoodBill', message: job.kind === 'kot' ? 'The KOT did not print' : 'The bill did not print',
    detail: `${error}\n\nThe order itself is saved.`, buttons: ['Try again', 'Printers…', 'Close'], defaultId: 0, cancelId: 2, noLink: true,
  });
  const jobs = failure;
  failure = null;
  if (response === 0) jobs.forEach(printJob);
  if (response === 1) { openSettings(); waiting.push(...jobs); }
}

const fromSite = (e) => sameSite(e.senderFrame?.url || '', site);
const fromSettings = (e) => settings && e.sender === settings.webContents;

ipcMain.handle('print-html', (e, job) => {
  if (!fromSite(e) || !job.html) return { ok: false, error: 'Nothing to print.' };
  writeToDisk();
  return printJob({ html: job.html, kind: job.kind, widthMm: job.widthMm });
});
ipcMain.handle('print-page', (e) => {
  const u = new URL(e.senderFrame.url);
  u.searchParams.set('print', '1');
  const job = printTarget(u.href, site);
  return job ? printJob(job) : { ok: false };
});
ipcMain.handle('open-settings', (e) => { if (fromSite(e)) openSettings(); });

const IP = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
function cleanTarget(t, allowSame) {
  if (t?.type === 'windows' && typeof t.name === 'string' && t.name) return { type: 'windows', name: t.name };
  if (t?.type === 'lan') {
    if (!IP.test(t.ip) || t.ip.split('.').some((n) => n > 255)) throw new Error('Type the printer IP like 192.168.1.50.');
    const port = Number(t.port) || 9100;
    if (port > 65535) throw new Error('The printer port is usually 9100.');
    return { type: 'lan', ip: t.ip, port };
  }
  if (t?.type === 'ask' || t?.type === 'none') return { type: t.type };
  if (allowSame && t?.type === 'same') return { type: 'same' };
  throw new Error('Choose a bill printer.');
}
const cleanSettings = (v) => ({
  bill: cleanTarget(v.bill), kot: cleanTarget(v.kot, true), copies: Math.min(3, Math.max(1, Math.trunc(Number(v.copies)) || 1)),
  leftMm: v.leftMm === '' || v.leftMm === null || v.leftMm === undefined ? null : Math.min(20, Math.max(0, Number(v.leftMm) || 0)), driverPaper: Boolean(v.driverPaper), autoKot: Boolean(v.autoKot),
});

ipcMain.handle('settings-load', async (e) => {
  if (!fromSettings(e)) return null;
  const { bill, kot, copies, leftMm, driverPaper, autoKot } = store.data;
  return { bill, kot, copies, leftMm, driverPaper, autoKot, printers: (await e.sender.getPrintersAsync()).map((p) => ({ name: p.name, label: p.displayName || p.name })), waiting: waiting.length };
});
ipcMain.handle('settings-save', (e, values) => {
  if (!fromSettings(e)) return null;
  try {
    store.set(cleanSettings(values));
    const jobs = waiting.splice(0);
    settings.close();
    for (const job of jobs) { recentKots.delete(job.id); printJob(job); }
    return { ok: true };
  } catch (err) { return { ok: false, error: err.message }; }
});
ipcMain.handle('settings-test', async (e, values, kind) => {
  if (!fromSettings(e)) return null;
  try {
    const next = cleanSettings(values);
    const width = Number(values.testWidth) === 58 ? 58 : 80;
    const trial = new Printing({ data: { ...store.data, ...next, copies: 1 } }, PARTITION);
    await trial.print({ kind, html: testPage(kind, width), widthMm: width });
    return { ok: true };
  } catch (err) { return { ok: false, error: err.message }; }
});

/* ---------- KOTs without the kitchen screen ---------- */

let checking = false;
let seenKots = null; // on the kitchen's list at the last look
async function autoKot() {
  if (!store.data.autoKot || checking || !main || !sameSite(main.webContents.getURL(), site)) return;
  checking = true;
  try {
    // asked from inside the page, so it uses the login of the person at the counter
    const call = (url, method) => main.webContents.executeJavaScript(`typeof api === 'function' ? api(${JSON.stringify(url)}, ${JSON.stringify(method)}).catch(() => null) : null`);
    const done = new Set(store.data.printedKots);
    if (await unsent()) return; // first tell the server which KOTs are on paper already
    const feed = await call('/kitchen/feed', 'GET');
    if (!feed) return;
    const due = kotsToPrint(feed, done, seenKots);
    seenKots = new Set(feed.active.map((k) => k.id).filter((id) => !due.some((k) => k.id === id)));
    for (const kot of due) {
      if (!(await printJob({ kind: 'kot', id: kot.id, url: new URL(`/kots/${kot.id}/print`, site).href })).ok) break;
      seenKots.add(kot.id);
      store.set({ printedKots: [...store.data.printedKots, kot.id].slice(-500) });
      await call(`/kots/${kot.id}/printed`, 'POST');
    }
  } catch { /* the page was changing; the next round gets it */ } finally { checking = false; }
}
