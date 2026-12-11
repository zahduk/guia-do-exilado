// Usage: npm run test:copy-x11
// Same scenarios as test:copy, against the Linux backend (main/src/app/x11.cjs) with a fake X server: what the game
// receives (XTest) for each player press, and which keys XQueryKeymap reports as held.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
process.env.DISPLAY ||= ':fake';
const kb = { down: new Set(), sent: [] };
// Windows VK (what the app speaks) <-> fake X keycode (low byte of the keysym).
const VK_TO_CODE = { 0x11: 0xe3, 0x12: 0xe9, 0x10: 0xe1, 0x43: 0x63, 0x44: 0x64 };
const CODE_TO_VK = { 0xe3: 0x11, 0xe4: 0x11, 0xe9: 0x12, 0xea: 0x12, 0x03: 0x12, 0xe1: 0x10, 0xe2: 0x10, 0x63: 0x43, 0x64: 0x44 };
const fakeKoffi = {
  load: () => ({
    func(sig) {
      const name = /\s\*?(\w+)\(/.exec(sig)[1];
      if (name === 'XOpenDisplay') return () => ({});
      if (name === 'XKeysymToKeycode') return (_d, sym) => Number(sym) & 0xff;
      if (name === 'XQueryKeymap')
        return (_d, map) => {
          map.fill(0);
          for (const vk of kb.down) {
            const c = VK_TO_CODE[vk];
            if (c) map[c >> 3] |= 1 << (c & 7);
          }
        };
      if (name === 'XTestFakeKeyEvent')
        return (_d, code, press) => {
          const vk = CODE_TO_VK[code];
          kb.sent.push(`${press ? '+' : '-'}${vk}`);
          if (press) kb.down.add(vk);
          else kb.down.delete(vk);
        };
      if (name === 'XSetErrorHandler') return () => null;
      if (name === 'XFixesQueryExtension') return () => 0;
      return () => 0;
    },
  }),
  struct: () => ({}),
  array: () => ({}),
  proto: () => ({}),
  pointer: () => ({}),
  register: () => ({}),
  decode: () => [],
  address: () => 0n,
};
const koffiPath = require.resolve('koffi');
require.cache[koffiPath] = { id: koffiPath, filename: koffiPath, loaded: true, exports: fakeKoffi };
const win32 = require('../main/src/app/x11.cjs');

const CTRL = 0x11;
const ALT = 0x12;
const SHIFT = 0x10;
const C = 0x43;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const copies = () => kb.sent.filter((e) => e === `+${C}`).length;

let passed = 0;
async function test(name, fn) {
  await sleep(300); // lets the previous copy's busy flag clear
  kb.down.clear();
  kb.sent.length = 0;
  await fn();
  passed++;
  console.log('ok -', name);
}

await test('compare: no copy while the letter is held, one clean Ctrl+Alt+C after release', async () => {
  for (const k of [CTRL, SHIFT, C]) kb.down.add(k);
  let sent = 0;
  win32.copyItemAfterRelease('Ctrl+Shift+C', () => sent++, () => true);
  await sleep(60);
  assert.equal(copies(), 0);
  kb.down.delete(C);
  await sleep(60);
  assert.equal(copies(), 1);
  assert.equal(sent, 1);
  assert.ok(kb.sent.indexOf(`-${SHIFT}`) < kb.sent.indexOf(`+${C}`), 'Shift lifted before the copy');
  await sleep(200);
  assert.ok(!kb.down.has(ALT), 'Alt not left down');
});

await test('compare: game lost focus before the release, nothing is sent', async () => {
  for (const k of [CTRL, SHIFT, C]) kb.down.add(k);
  let focused = true;
  let sent = 0;
  win32.copyItemAfterRelease('Ctrl+Shift+C', () => sent++, () => focused);
  await sleep(30);
  focused = false;
  kb.down.delete(C);
  await sleep(60);
  assert.equal(kb.sent.length, 0);
  assert.equal(sent, 0);
});

await test('compare: cancelled wait sends nothing on release', async () => {
  kb.down.add(C);
  win32.copyItemAfterRelease('Ctrl+Shift+C', () => {}, () => true);
  await sleep(30);
  win32.cancelCopyAfterRelease();
  kb.down.delete(C);
  await sleep(60);
  assert.equal(copies(), 0);
});

await test("price expiring does not cancel compare's wait", async () => {
  kb.down.add(C);
  const id = win32.copyItemAfterRelease('Ctrl+Shift+C', () => {}, () => true);
  win32.cancelCopyAfterRelease(id + 1);
  win32.cancelCopyAfterRelease(-1);
  kb.down.delete(C);
  await sleep(60);
  assert.equal(copies(), 1);
});

await test('compare right after another copy: still copies once the first one finishes', async () => {
  win32.sendAdvancedCopy();
  let sent = 0;
  win32.copyItemAfterRelease('Ctrl+Shift+C', () => sent++, () => true);
  await sleep(450);
  assert.equal(copies(), 2);
  assert.equal(sent, 1);
});

await test('price with Ctrl+Alt held: only C is tapped', async () => {
  kb.down.add(CTRL);
  kb.down.add(ALT);
  win32.copyItemForPrice('Ctrl+Alt+D');
  assert.deepEqual(kb.sent, ['-68', `+${C}`, `-${C}`]);
  await sleep(80);
  assert.ok(kb.down.has(CTRL) && kb.down.has(ALT), 'player keys untouched');
});

await test('price with only Ctrl held: Alt pressed for the copy and let go', async () => {
  kb.down.add(CTRL);
  win32.copyItemForPrice('Ctrl+D');
  assert.ok(kb.down.has(ALT));
  await sleep(80);
  assert.ok(!kb.down.has(ALT));
  assert.equal(copies(), 1);
});

await test('price with a held Shift: Shift is lifted and never pressed back', async () => {
  for (const k of [CTRL, SHIFT]) kb.down.add(k);
  win32.copyItemForPrice('Ctrl+Shift+D');
  await sleep(80);
  assert.ok(kb.sent.indexOf(`-${SHIFT}`) < kb.sent.indexOf(`+${C}`), 'Shift lifted before the copy');
  assert.ok(!kb.sent.includes(`+${SHIFT}`));
  assert.equal(copies(), 1);
});

console.log(`\n${passed} testes ok`);
