'use strict';
const to = new URLSearchParams(location.search).get('to');
const go = () => { location.href = to; };
document.getElementById('go').onclick = go;
window.addEventListener('online', go);
setInterval(go, 15000);
