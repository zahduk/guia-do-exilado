// Usage: npm run test:regex-menu
// The saved searches screen and the F6 menu, up to the text the game gets: the page of the menu and the main process
// (regex-menu.cjs) work together here.
import { createRequire } from 'node:module';
import { bridge, clipboard, config, desk, dialog, page, saved, setRegex, state, trade } from './fixtures/regex-screens.mjs';
import { collector, requireMain } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('regex: buscas salvas e F6');
const require = createRequire(import.meta.url);
const web = '../renderer/src/web/stash-search/';
const { RegexLibraryComponent } = await import(web + 'regex-library.component.ts');
const { RegexLibraryDialogComponent } = await import(web + 'regex-library-dialog.component.ts');
const { QuickRegexComponent } = await import(web + 'quick-regex.component.ts');

// ---------- Saved searches ----------
const search = (id, name, variants, fav = false) => ({ id, name, category: '', variants, fav });
const listed = [
  search('long', 'Longa', ['x'.repeat(251)]),
  search('empty', 'Sem texto', ['', '']),
  search('boots', 'Botas', ['"s: boots"'], true),
  search('two', 'Duas', ['', '"um"', '"dois"'], true),
  search('gems', 'Gemas', ['"s: gem"']),
];
setRegex({ saved: listed });
{
  const lib = new RegexLibraryComponent();
  const shown = () => lib.boxes().flatMap((b) => b.groups.flatMap((g) => g.parts.flat()));
  const row = (id) => shown().find((r) => r.id === id);
  clipboard.text = '';
  await lib.copy(row('long'));
  same([clipboard.text, lib.copied(), state.toast()], ['', null, 'regex.saved.tooLong 250'], 'copiar uma busca grande demais: não copia e avisa');
  await lib.copy(row('boots'));
  same([clipboard.text, lib.copied()], ['"s: boots"', 'boots'], 'copiar: marca a linha copiada');
  lib.query.set('S: GEM');
  same(shown().map((r) => r.name), ['Gemas'], 'procurar também acha pelo texto da busca');
  setRegex({ saved: [...listed, search('mace', 'Maças da campanha', ['"dano fís"'])] });
  for (const typed of ['macas', 'MAÇAS', 'dano fis']) {
    lib.query.set(typed);
    same(shown().map((r) => [r.name, r.variants]), [['Maças da campanha', ['"dano fís"']]], `procurar com ou sem acento: "${typed}"`);
  }
  setRegex({ saved: listed });
  lib.query.set('');

  lib.startRename('boots');
  lib.renaming.set(null);
  lib.rename('boots', 'Errado');
  lib.startRename('gems');
  lib.rename('gems', '   ');
  same([row('boots').name, row('gems').name], ['Botas', 'Gemas'], 'renomear: Esc ou nome vazio não muda nada');
  lib.startRename('gems');
  lib.rename('gems', ' Gemas 20% ');
  same([row('gems').name, lib.renaming()], ['Gemas 20%', null], 'renomear: Enter troca o nome e fecha o campo');
  lib.startRename('gems');
  lib.rename('gems', 'Gemas');
  globalThis.confirm = () => false;
  lib.remove('gems');
  ok(row('gems'), 'excluir pede confirmação');

  trade.answer = () => Promise.reject(new Error('offline'));
  await lib.trade({ s: listed[4], trade: { kind: 'base', sel: { cls: 'rings', bases: [], mods: {} } } });
  same([lib.tradeNote(), lib.tradeBusy()], [{ id: 'gems', ok: false, lines: ['erro undefined'] }, null], 'trade que falha: diz o erro e libera o botão');

  const box = new RegexLibraryDialogComponent();
  const open = (d) => (box.dialog.set(d), box.ngOnInit());
  open({ mode: 'text', item: null });
  box.name.set('Nova');
  box.text.set(`"a"\r\n\r\n  "b"  \n${'y'.repeat(251)}`);
  box.save();
  box.backdropClose();
  same([saved().length, dialog.closed], [5, 0], 'texto acima do limite não salva, e um clique fora não joga fora o que foi digitado');
  box.text.set('"a"\r\n\r\n  "b"  ');
  box.save();
  same([saved()[0].name, saved()[0].variants, dialog.closed], ['Nova', ['"a"', '"b"'], 1], 'cada linha escrita é uma busca');
  setRegex({ saved: listed });
}

// ---------- F6 in the game ----------
const keys = new Map();
// `leaves`: the player switches to another program right after this key.
const game = { inFront: true, clipboard: '', busy: false, pressed: [], leaves: '', held: false };
// Ctrl+V gives what the clipboard has at that moment.
// The first one is slow with a modifier held: it has to go up before.
const pressCtrl = async (vk) => {
  if (game.held) await new Promise((r) => setTimeout(r, 100, (game.held = false)));
  const key = String.fromCharCode(vk);
  game.pressed.push(key === 'V' ? game.clipboard : `Ctrl+${key}`);
  if (key === game.leaves) game.inFront = false;
};
const FIND = 'Ctrl+F';
let chatRestore = null;
const disk = { regex: null };
const { openRegexMenu, regexItems, registerRegexIpc } = requireMain('windowing/regex-menu.cjs', {
  electron: { ...desk.electron, globalShortcut: { register: (k, run) => !!keys.set(k, run), unregister: (k) => keys.delete(k) }, clipboard: { writeText: async (t) => (game.busy ? Promise.reject(new Error('clipboard busy')) : (game.clipboard = t)) } },
  real: ['app/shared.cjs', 'shortcuts/one-press.cjs'],
  stubs: {
    'app/constants.cjs': { PRELOAD: '' },
    'app/win32.cjs': { foregroundInfo: () => ({ poeFocused: game.inFront }), sendCtrlTap: pressCtrl, isKeyDown: () => false, keyRepeatDelayMs: () => 500, vkOf: (k) => k.charCodeAt(0) },
    'windowing/overlays.cjs': { overlayUrl: (hash) => hash, whenOverlayReady: async (win) => (win.__ready = true), send: (_win, channel, payload) => (channel === 'regex:show' ? page.show(payload) : page.key(payload)) },
    'shortcuts/chat.cjs': { cancelClipRestore: () => clearTimeout(chatRestore) },
    'windowing/zoom.cjs': { menuWidth: () => 300, menuZoom: () => 1 },
  },
});
const shared = require('../main/src/app/shared.cjs');
shared.configStore = { write: (c) => (disk.regex = structuredClone(c.regex)) };
registerRegexIpc();
bridge.regex.pick = (id, variant) => desk.say(null, 'regex:pick', id, variant);
{
  const same9 = (label) => {
    shared.config = config();
    same(state.f6List().slice(0, 9).map((s) => s.id), regexItems().map((s) => s.id), `F6 ${label}: a ordem mostrada nas buscas salvas é a do menu`);
  };
  const many = Array.from({ length: 12 }, (_, i) => search(`n${i}`, `Busca ${i}`, ['x'], i % 3 === 0));
  for (const quick of [{}, { onlyFavorites: false }, { onlyFavorites: true }])
    for (const [label, list] of [['com favoritas', [...listed, ...many]], ['sem favoritas', [listed[0], listed[1], listed[4]]]]) {
      setRegex({ saved: list, quick });
      same9(`${label} ${JSON.stringify(quick)}`);
    }
  setRegex({ saved: listed, quick: {} });
  const order = new RegexLibraryDialogComponent();
  order.dialog.set({ mode: 'order' });
  const moved = [];
  for (const dir of [1, -1, 1]) {
    order.move('boots', dir);
    same9('com a ordem mudada');
    moved.push(regexItems().map((s) => s.name).join());
  }
  same(moved, ['Duas,Botas', 'Botas,Duas', 'Duas,Botas'], 'F6: descer e subir na lista muda o menu, só com as favoritas');
  const names = (regexMenu) => (config.set({ ...config(), hotkeys: { regexMenu } }), [state.starTitle(), state.orderTitle(), order.title()]);
  same([names('F4'), names('')], [['rxl.star F4', 'rxl.f6.order F4', 'rxl.f6.order F4'], ['rxl.starNoKey', 'rxl.f6.orderNoKey', 'rxl.f6.orderNoKey']], 'estrela e ordem dizem a tecla que o jogador escolheu, ou nenhuma');

  const menu = new QuickRegexComponent();
  const press = async (...list) => {
    Object.assign(game, { clipboard: 'do jogador', pressed: [] });
    void openRegexMenu();
    await desk.wait(40);
    for (const k of list) {
      keys.get(k)?.();
      await desk.wait(100);
    }
    const got = game.pressed;
    await desk.wait(1000);
    return got;
  };
  same(await press('2'), [FIND, '"s: boots"'], 'F6 e 2: cola a segunda busca com Ctrl+F e Ctrl+V');
  same([keys.size, disk.regex?.quick.lastId], [0, 'boots'], 'depois de escolher as teclas voltam para o jogo e a busca fica lembrada no arquivo');
  same(await press('Return'), [FIND, '"s: boots"'], 'F6 abre na última usada: Enter repete');
  same(await press('Up', 'Return'), [], 'busca com dois textos: primeiro mostra os dois');
  same(menu.rows().map((r) => r.name), ['"um"', '"dois"'], 'sem o texto vazio');
  same(await press('1', '2'), [FIND, '"dois"'], 'e cola o texto escolhido');
  same([await press('9'), await press('1', '9')], [[], []], 'número sem busca não faz nada, nem na lista dos dois textos');

  setRegex({ quick: { closeAfter: false } });
  shared.config = config();
  same(await press('2', '2'), [FIND, '"s: boots"'], 'menu que fica aberto: escolher duas vezes seguidas cola uma vez só');
  same([keys.size > 0, await press('2')], [true, [FIND, '"s: boots"']], 'e continua aberto para a próxima');
  setRegex({ quick: {} });
  shared.config = config();

  const before = saved();
  setRegex({ saved: [search('long', 'Longa', ['x'.repeat(251)]), search('half', 'Meia', ['x'.repeat(251), '"curta"'])] });
  shared.config = config();
  same([await press('1'), menu.rows().map((r) => r.long)], [[], [true, false]], 'busca com mais de 250 letras: aparece apagada e não cola, porque o jogo cortaria no meio');
  same([await press('2', '1'), menu.rows().map((r) => r.long)], [[], [true, false]], 'e na lista dos textos dela também');
  same(await press('2', '2'), [FIND, '"curta"'], 'o texto que cabe continua valendo');
  // The page already refuses it; the app must too.
  setRegex({ saved: [search('fits', 'Cabe', ['x'.repeat(250)]), search('long', 'Longa', ['x'.repeat(251)])] });
  shared.config = config();
  const asked = async (id) => {
    Object.assign(game, { clipboard: 'do jogador', pressed: [] });
    bridge.regex.pick(id, 0);
    await desk.wait(1000);
    return [game.clipboard, game.pressed];
  };
  same([await asked('long'), await asked('fits')], [['do jogador', []], ['x'.repeat(250), [FIND, 'x'.repeat(250)]]], 'pedida direto ao app: 251 letras não vão para a área de transferência nem para o jogo, 250 vão');
  setRegex({ saved: before });
  shared.config = config();

  // A chat message puts the player's clipboard back a moment later: never between the copy and the Ctrl+V.
  chatRestore = setTimeout(() => (game.clipboard = 'do jogador'), 90);
  same(await press('2'), [FIND, '"s: boots"'], 'logo depois de uma mensagem no chat, cola a busca e não o que estava copiado');
  game.held = true;
  void openRegexMenu();
  await desk.wait(40);
  same(await asked('boots'), ['"s: boots"', [FIND, '"s: boots"']], 'clicar numa busca com Alt segurado: o texto só é colado depois de a busca do jogo abrir');
  game.busy = true;
  same(await press('2'), [], 'área de transferência ocupada: não digita nada no jogo');
  game.busy = false;
  game.leaves = 'F';
  same(await press('2'), [FIND], 'o jogador troca de programa no meio: o Ctrl+V não vai para o outro');
  Object.assign(game, { inFront: true, leaves: '' });
  setTimeout(() => (game.inFront = false), 65);
  same(await press('2'), [], 'ou logo depois de escolher: nem o Ctrl+F');
  keys.clear();
  same([await press('2'), keys.size, game.clipboard], [[], 0, 'do jogador'], 'fora do jogo o F6 não abre, não digita e não mexe no que estava copiado');
}

done();
