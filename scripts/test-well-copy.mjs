// Usage: npm run test:well-copy (Well of Souls: one copy of the item per key press, only with the mouse on it)
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let errors = 0;
let checked = 0;
const same = (a, b, msg) => {
  checked++;
  if (JSON.stringify(a) === JSON.stringify(b)) return;
  errors++;
  console.log(`ERRO: ${msg}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stub = (id, exports) => {
  const file = require.resolve(id);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};

// A 1920x1080 game at 100, 50 of the screen; the slot's middle is near 627, 365 of the game.
const ON = { x: 727, y: 415 };
const game = { mouse: ON, focus: true, copies: [], released: 0, cancelled: 0, ended: 0, onCopy: () => undefined };
stub('electron', { screen: { getCursorScreenPoint: () => game.mouse, dipToScreenPoint: (p) => p } });
stub('../main/src/app/win32.cjs', {
  COPY_WAIT_MS: 1500,
  modifiersOf: (a) => a.toLowerCase().split('+').filter((k) => ['ctrl', 'alt', 'shift'].includes(k)),
  foregroundInfo: () => ({ poeFocused: game.focus }),
  gameClientRect: () => ({ x: 100, y: 50, width: 1920, height: 1080 }),
  copyItemForPrice: (accel, keep, report, canSend) => {
    if (!canSend()) return report({ cancelled: true });
    game.copies.push(accel);
    report({});
    game.onCopy();
  },
  copyItemAfterRelease: () => ++game.released,
  cancelCopyAfterRelease: () => game.cancelled++,
  copyDeadline: (p) => p.until,
});
const shared = require('../main/src/app/shared.cjs');
stub('../main/src/app/debug-log.cjs', { dlog: () => undefined });
stub('../main/src/shortcuts/clip-restore.cjs', { copySaved: (send, wanted) => setTimeout(() => wanted() && send(), 5) });
stub('../main/src/shortcuts/clipboard-watch.cjs', { clipboardTick: () => undefined, copyWaitEnded: () => game.ended++ });
const well = require('../main/src/rewards-scan/well-copy.cjs');

shared.config = {};
shared.game = { area: null };
const TEXT = 'Item Class: Helmets';

game.onCopy = () => setTimeout(() => same(well.takeWellCopy(TEXT), true, 'a cópia é entregue a quem pediu'), 5);
const first = well.copyWellItem('F9');
same([well.hasPendingWell(), well.wellRequestAge() >= 0], [true, true], 'esperando a cópia');
const again = well.copyWellItem('F9');
same([await first, await again, game.copies], [TEXT, TEXT, ['F9']], 'mouse no item: um Ctrl+C só, também com a tecla de novo enquanto espera');
same([well.hasPendingWell(), well.wellRequestAge(), well.takeWellCopy('x')], [false, -1, false], 'depois disso uma cópia qualquer não é tomada');

game.mouse = { x: 1200, y: 415 };
same([await well.copyWellItem('F9'), game.copies.length], [null, 1], 'mouse fora do item: nenhuma tecla mandada');
game.mouse = ON;
shared.game = { area: { areaId: 'mapbackwash' } };
same([await well.copyWellItem('F9'), game.copies.length], [null, 1], 'fora do Abyss (Ritual, Remnant): nenhuma tecla mandada');
shared.game = { area: { areaId: 'abyss_hub' } };

game.onCopy = () => undefined;
const t0 = Date.now();
same([await well.copyWellItem('F9'), game.ended], ['', 1], 'o jogo não copiou: resposta vazia e a espera termina');
same(Date.now() - t0 < 1900, true, 'a espera é curta');

game.focus = false;
const copies = game.copies.length;
same([await well.copyWellItem('F9'), game.copies.length], ['', copies], 'o jogo perdeu o foco antes: nada mandado');
game.focus = true;

const shift = well.copyWellItem('Shift+F9');
await sleep(20);
same([game.released, game.copies.length], [1, copies], 'tecla com Shift: copia quando soltar');
well.takeWellCopy('');
same(await shift, '', 'cópia sem item');

console.log(errors ? `${errors} erro(s)` : `cópia no Well: ${checked} conferências OK`);
process.exit(errors ? 1 : 0);
