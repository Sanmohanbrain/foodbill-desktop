'use strict';
const $ = (id) => document.getElementById(id);
const say = (text, good) => { $('say').textContent = text; $('say').className = good ? 'good' : 'bad'; };
const pick = {};

function picker(kind, printers, now) {
  const box = document.querySelector(`[data-printer=${kind}]`);
  const select = document.createElement('select');
  select.setAttribute('aria-label', kind === 'kot' ? 'Kitchen printer' : 'Bill printer');
  const option = (value, text) => select.add(new Option(text, value));
  if (kind === 'kot') option('same', 'Same as the bill printer');
  else if (!now) option('', 'Choose a printer');
  for (const p of printers) option(`windows:${p.name}`, p.label);
  if (now?.type === 'windows' && !printers.some((p) => p.name === now.name)) option(`windows:${now.name}`, `${now.name} (not connected)`);
  option('lan', 'Network printer (IP address)');
  option('ask', 'Ask every time');
  option('none', 'Do not print');
  select.value = !now ? '' : now.type === 'windows' ? `windows:${now.name}` : now.type;
  const row = document.createElement('div');
  row.className = 'row';
  const input = (label, value, holder) => {
    const wrap = document.createElement('label');
    const i = Object.assign(document.createElement('input'), { type: 'text', value, placeholder: holder });
    wrap.append(label, i);
    row.append(wrap);
    return i;
  };
  const ip = input('Printer IP', now?.ip || '', '192.168.1.50');
  const port = input('Port', now?.port || 9100, '9100');
  const show = () => { row.hidden = select.value !== 'lan'; };
  select.onchange = show;
  show();
  box.append(select, row);
  pick[kind] = () => (select.value.startsWith('windows:') ? { type: 'windows', name: select.value.slice(8) } : select.value === 'lan' ? { type: 'lan', ip: ip.value.trim(), port: port.value } : { type: select.value });
}

const values = () => ({ bill: pick.bill(), kot: pick.kot(), copies: $('copies').value, leftMm: $('leftMm').value, driverPaper: $('driverPaper').checked, autoKot: $('autoKot').checked, testWidth: Number($('testWidth').value) });

pc.load().then((s) => {
  picker('bill', s.printers, s.bill);
  picker('kot', s.printers, s.kot);
  $('copies').value = s.copies;
  $('leftMm').value = s.leftMm ?? '';
  $('driverPaper').checked = s.driverPaper;
  $('autoKot').checked = s.autoKot;
  $('waiting').hidden = !s.waiting;
});
$('f').onsubmit = async (e) => {
  e.preventDefault();
  const r = await pc.save(values());
  if (r && !r.ok) say(r.error);
};
for (const b of document.querySelectorAll('[data-test]')) {
  b.onclick = async () => {
    b.disabled = true;
    say('Printing…', true);
    const r = await pc.test(values(), b.dataset.test);
    say(r.ok ? 'Sent to the printer.' : r.error, r.ok);
    b.disabled = false;
  };
}
