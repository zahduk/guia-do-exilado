'use strict';
// Runs the icon search off Electron's main thread; the icon moulds stay cached here between scans.
const { parentPort } = require('node:worker_threads');
const { findIcons, iconFeature } = require('./icon-match.cjs');
const { decodePng } = require('./icon-png.cjs');

let templates = [];

function buildTemplates(icons) {
  const out = [];
  for (const icon of Array.isArray(icons) ? icons : []) {
    const png = icon && icon.png ? decodePng(Buffer.from(icon.png.buffer, icon.png.byteOffset, icon.png.byteLength)) : null;
    if (!png) continue;
    const f = iconFeature(png.bgra, png.w, png.h, false);
    if (f) out.push({ name: String(icon.name), cat: String(icon.cat), ...f });
  }
  return out;
}

parentPort.on('message', (msg) => {
  const id = msg && msg.id;
  try {
    if (msg.icons) templates = buildTemplates(msg.icons);
    const bgra = new Uint8Array(msg.bgra);
    const items = findIcons(bgra, msg.imgW, msg.imgH, msg.region, msg.cellSizes, templates);
    parentPort.postMessage({ id, items, templates: templates.length });
  } catch (err) {
    parentPort.postMessage({ id, error: String((err && err.message) || err) });
  }
});
