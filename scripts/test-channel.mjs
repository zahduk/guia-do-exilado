// Usage: npm run test:channel
import assert from 'node:assert/strict';
import Module, { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
// channel.cjs only needs net.fetch from Electron.
let fetches = 0;
let reply = { live: true, title: 'Campanha', game: 'Path of Exile 2', viewers: 10, updated: new Date().toISOString() };
const electron = { net: { fetch: async () => (fetches++, { ok: true, text: async () => JSON.stringify(reply) }) } };
const load = Module._load;
Module._load = (req, ...rest) => (req === 'electron' ? electron : load(req, ...rest));
const { ChannelWatcher } = require('../main/src/app/channel.cjs');
Module._load = load;
const { sanitizeConfig } = require('../main/src/app/security.cjs');

let checked = 0;
let errors = 0;
const test = async (name, fn) => {
  checked++;
  try {
    await fn();
  } catch (err) {
    errors++;
    console.error(`FALHOU: ${name}\n  ${err.message}`);
  }
};

await test('ligado: consulta o status e mostra a live', async () => {
  fetches = 0;
  const w = new ChannelWatcher(() => {}, () => {}, () => true);
  const st = await w.check();
  assert.equal(fetches, 1);
  assert.equal(st.live, true);
});

await test('desligado: nenhum pedido sai do app', async () => {
  fetches = 0;
  const w = new ChannelWatcher(() => {}, () => {}, () => false);
  await w.check();
  await w.check();
  assert.equal(fetches, 0);
});

await test('desligar com a live no ar volta o selo para offline, sem consultar', async () => {
  let on = true;
  const seen = [];
  const w = new ChannelWatcher((s) => seen.push(s), () => {}, () => on);
  await w.check();
  fetches = 0;
  on = false;
  const st = await w.check();
  assert.equal(fetches, 0);
  assert.equal(st.live, false);
  assert.equal(seen.at(-1).live, false);
});

await test('config: vem ligado; só false desliga', () => {
  assert.equal(sanitizeConfig({ channel: { liveStatus: false } }, {}).channel.liveStatus, false);
  assert.equal(sanitizeConfig({ channel: { liveStatus: 'x' } }, {}).channel.liveStatus, true);
  assert.equal(sanitizeConfig({}, {}).channel, undefined);
});

console.log(`status da live: ${checked - errors}/${checked} testes ok`);
if (errors) process.exit(1);
