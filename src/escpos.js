'use strict';
const net = require('node:net');

/* Pictures of bills for LAN thermal printers (port 9100). A picture prints ₹ and Indian languages, which the printers' own letters do not have. */

const INIT = Buffer.from([0x1b, 0x40]);
const FEED_CUT = Buffer.from([0x1b, 0x64, 4, 0x1d, 0x56, 0x42, 0]);
const BAND = 128; // cheap printers have little memory, so the picture goes in strips

/** BGRA pixels → ESC/POS. Blank paper below the last printed line is left out. */
function encode(bgra, width, height) {
  const stride = Math.ceil(width / 8);
  const rows = Buffer.alloc(stride * height);
  let last = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const light = bgra[i + 3] === 0 ? 255 : 0.114 * bgra[i] + 0.587 * bgra[i + 1] + 0.299 * bgra[i + 2];
      if (light < 160) { rows[y * stride + (x >> 3)] |= 0x80 >> (x & 7); last = y; }
    }
  }
  const out = [INIT];
  for (let y = 0; y <= last; y += BAND) {
    const h = Math.min(BAND, last + 1 - y);
    out.push(Buffer.from([0x1d, 0x76, 0x30, 0, stride & 255, stride >> 8, h, 0]), rows.subarray(y * stride, (y + h) * stride));
  }
  out.push(FEED_CUT);
  return Buffer.concat(out);
}

function send(ip, port, data) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: ip, port });
    const stop = (why) => { socket.destroy(); reject(new Error(`No answer from the printer at ${ip} (${why}). Check that it is on and connected to the same network.`)); };
    socket.setTimeout(6000, () => stop('timeout'));
    socket.on('error', (e) => stop(e.code || e.message));
    socket.on('connect', () => socket.end(data, resolve));
  });
}

module.exports = { encode, send };
