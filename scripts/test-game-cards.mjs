// Usage: npm run test:game-cards
// The cards over the game that show prices or send chat lines: Runeshape comparison, rewards read from the screen and
// purchase requests. Prices of the right league, late answers, no internet, and clicks that must not reach the wrong player.
import fs from 'node:fs';
import path from 'node:path';
import { mock } from 'node:test';
import { useAngularSignals } from './fixtures/angular-signals.mjs';
import { ROOT, collector, installTsHarness, provide } from './fixtures/test-harness.mjs';

const { same, done } = collector('cards por cima do jogo');
mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.UTC(2026, 0, 1) });
const names = (...list) => Object.fromEntries(list.map((n) => [n, class {}]));
const tokens = names('ConfigService', 'DataService', 'IconsService', 'I18n', 'TPipe', 'FollowArtService', 'GameTextService');
globalThis.document = { body: { classList: { add() {} } } };
globalThis.location = { hash: '#/runes' };
globalThis.window = { addEventListener: (type, fn) => type === 'mousemove' && (window.move = fn), removeEventListener() {} };
globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 16);

// Local files; the class list is cut short to keep the test fast.
const localFile = (url) => {
  const json = JSON.parse(fs.readFileSync(path.join(ROOT, 'renderer/public', url), 'utf8'));
  return url.endsWith('index.json') ? { ...json, classes: json.classes.filter((c) => ['Helmets_int', 'Rings', 'Quivers', 'Diamond'].includes(c.slug)) } : json;
};
// One unique, two cells wide and tall, stands for the app's art list. RGBA at 14 pixels per cell, as the page draws it.
const drawing = Array.from({ length: 28 * 28 }, (_, k) => [37, 91, 53].map((n) => 60 + ((n * ((k >> 1) % 14) * ((k / 56) | 0)) % 180)).concat(255)).flat();
globalThis.createImageBitmap = async () => ({ width: 212, height: 212, close() {} });
globalThis.OffscreenCanvas = class { getContext = () => ({ drawImage() {}, getImageData: () => ({ data: drawing }) }); };
globalThis.fetch = async (url) => ({ ok: true, blob: async () => url, json: async () => (url === 'data/unique-icons.json' ? { names: { "obern's bastion": 'obern.webp' } } : localFile(url)) });

// ---------- poe.ninja ----------
// In Divine. Rates: how many of each currency a Divine is worth.
const market = {
  Aldur: { exalted: 300, vaal: 0.5, 'Adaptive Alloy': 2, "Arcanist's Etcher": 0.01, "Armourer's Scrap": 0.02, 'Rune of Tomorrow': 0.05 },
  Standard: { exalted: 1000, vaal: 1.5, 'Adaptive Alloy': 0.001, "Arcanist's Etcher": 3 },
  'Minha Liga (PL123)': { exalted: 100, vaal: 7 },
};
// The same unique on its plain base and on the one a rune improves, as poe.ninja lists them.
const boots = [['Stacked Sabatons', 0.003], ['Runemastered Stacked Sabatons', 0.28]].map(([base, value]) => [base, { name: "Obern's Bastion", base, value, image: '' }]);
const net = { online: true, list: true, broken: [], waiting: [], hold: false };
const page = (league, cat) => {
  if (!net.online || net.broken.includes(cat)) return { ok: false, error: 'sem internet' };
  const { exalted, ...lines } = market[league];
  const list = cat === 'Currency' ? Object.entries(lines).map(([name, value]) => [name, { name, value, image: '' }]) : cat === 'UniqueArmours' ? boots : [];
  return { ok: true, data: { rates: { exalted }, lines: Object.fromEntries(list) } };
};
const calls = [];
// Trade site listings of a gem, in Divine.
const gems = { asked: [], opts: [], price: {}, hold: false, waiting: [], refuse: null, noNames: false };
const on = {};
const listen = (name) => (fn) => ((on[name] = fn), () => delete on[name]);
const tell = (name, value) => (...args) => (calls.push([name, ...args]), value);
const bridge = {
  price: {
    leagues: async () => (net.online && net.list ? { ok: true, data: { suggested: net.suggested ?? 'Aldur', list: [{ id: 'Aldur', text: 'Runes of Aldur' }, { id: 'Standard', text: 'Standard' }] } } : { ok: false, error: 'sem internet' }),
    ninja: async (league, cat) => {
      if (net.hold) await new Promise((r) => net.waiting.push(r));
      return page(league, cat);
    },
    data: async () => ({ ok: !gems.noNames, data: { static: [{ entries: [{ id: 'vaal', text: 'Vaal' }] }] } }),
    search: async (league, { query }, opts) => {
      gems.asked.push(query.type);
      gems.opts.push(opts?.background);
      if (gems.refuse) return { ok: false, error: 'x', ...gems.refuse };
      if (gems.hold) await new Promise((r) => gems.waiting.push(r));
      return { ok: true, data: { id: 'q', result: query.type in gems.price ? [query.type] : [] } };
    },
    fetch: async ([type], _id, opts) => (gems.opts.push(opts?.background), { ok: true, data: [{ listing: { price: gems.price[type] } }] }),
  },
  runes: { onShow: listen('runes'), focus: async () => bridge.keyboard, blur: tell('blur'), close: tell('close'), pin: tell('pin'), size() {} },
  rewardsScan: { onShow: listen('scan'), onClosed: listen('scanClosed'), painted() {}, close: tell('close') },
  stash: { onShow: listen('stash') },
  live: { onCard: listen('live'), stop: async (id) => (calls.push(['stop', id]), { ok: true }), tip() {} },
  treq: { onCard: listen('card'), act: (id, action) => (calls.push(['act', id, action]), bridge.answer()), item: (id) => (calls.push(['item', id]), bridge.item()), tip: tell('tip'), pin: tell('pin'), close: tell('close') },
};
const took = () => calls.splice(0);

installTsHarness({
  virtual: {
    '../background/bridge': { bridge },
    '../background/config.service': tokens,
    '../background/data.service': tokens,
    '../background/icons.service': tokens,
    '../i18n/i18n': tokens,
    '../builds/follow/follow-art.service': tokens,
    '../price-check/game-text.service': tokens,
    '../price-check/trade/item-box.component': names('ItemBoxComponent'),
    '../ui/icon.component': names('IconComponent'),
    '../ui/overlay-hero.component': names('OverlayHeroComponent'),
    '../ui/busy.directive': names('BusyDirective'),
    '../ui/progress-ring.component': names('ProgressRingComponent'),
    '@angular/common': names('NgTemplateOutlet'),
  },
});
const { signal, flush } = useAngularSignals();
Object.assign(globalThis.__harnessModules['@angular/core'], names('OnDestroy', 'AfterViewInit'));
const { ElementRef } = globalThis.__harnessModules['@angular/core'];
const config = signal({ price: { league: 'Aldur', coreCurrency: 'exalted' }, runes: { pinned: false }, stash: { tab: 'currency1', min: 0, offsetX: 0, offsetY: 0 }, hotkeys: {}, ui: { gameNames: 'en' }, rewardsScan: { minExalted: 50 } });
const setLeague = (league) => config.set({ ...config(), price: { ...config().price, league } });
provide(ElementRef, { nativeElement: {} });
provide(tokens.ConfigService, { config });
provide(tokens.DataService, { load: async () => {}, loaded: () => true, gameName: (en) => en, ptName: () => undefined, namesPt: () => ({ uniques: { 'Seed of Cataclysm': 'Semente do Cataclismo' }, bases: {} }) });
provide(tokens.IconsService, { load: async () => {}, get: (n) => n && `${n}.png` });
provide(tokens.I18n, { t: (k, p) => (p ? `${k} ${Object.values(p)}` : k), lang: () => 'en', locale: () => 'en-US' });
provide(tokens.FollowArtService, { load() {}, isUnique: (n) => n === 'Seed of Cataclysm', itemIcon: ({ name }) => name });
let ready = 0;
provide(tokens.GameTextService, { name: (n) => n, tip: (t) => t, keepReady: () => ready++ });
const web = '../renderer/src/web/';
const { RunesOverlayComponent } = await import(web + 'runes/runes-overlay.component.ts');
const { RewardsOverlayComponent } = await import(web + 'rewards-scan/rewards-overlay.component.ts');
const { StashOverlayComponent } = await import(web + 'stash-prices/stash-overlay.component.ts');
const { LiveCardComponent } = await import(web + 'live-search/live-card.component.ts');
const { RequestsCardComponent } = await import(web + 'trade-requests/requests-card.component.ts');

const wait = async (ms = 0) => {
  for (let left = ms; left >= 0; left -= 50) {
    flush();
    mock.timers.tick(Math.min(50, left));
    for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r));
  }
  flush();
};
const release = async (list) => {
  list.splice(0).forEach((r) => r());
  await wait();
};

// ---------- Runeshape: which reward is worth more ----------
{
  const c = new RunesOverlayComponent();
  const open = async () => (on.runes(), await wait(100));
  const row = (name) => c.visible().find((r) => r.name === name);
  const money = (name) => {
    const v = c.price(row(name)?.div ?? null);
    return v && `${v.text} ${v.cur}`;
  };
  await wait();
  await open();
  same([c.league(), money('Adaptive Alloy'), money("Armourer's Scrap")], ['Runes of Aldur', '2 Divine Orb', '6 Exalted Orb'], 'runas: preço da liga escolhida, em Divine só quando passa de 1');
  same(c.visible()[0].name, 'Adaptive Alloy', 'runas: o mais caro primeiro');
  c.query.set("3x armourer's scrap");
  const input = { value: c.query(), readOnly: false, blur() {}, focus() {} };
  c.enter({ target: input });
  c.query.set('orb');
  c.enter({ target: input });
  c.query.set('');
  c.add(row("Arcanist's Etcher"));
  same([c.picks(), c.best(), c.price(c.lead()).text], [[{ name: "Armourer's Scrap", qty: 3 }, { name: "Arcanist's Etcher", qty: 1 }], "Armourer's Scrap", '15'], 'runas: compara pela quantidade; Enter com vários nomes possíveis não escolhe nada');

  // Regression: the new league's name showed over the old league's prices until the new ones arrived.
  net.hold = true;
  setLeague('Standard');
  await open();
  same([c.league(), money('Adaptive Alloy'), c.waiting(), c.picks()], ['Standard', null, true, []], 'runas: ao trocar de liga não mostra o preço da outra enquanto espera');
  const late = net.waiting.splice(0);
  setLeague('Aldur');
  await open();
  await release(net.waiting);
  await release(late);
  same([c.league(), money('Adaptive Alloy'), c.busy()], ['Runes of Aldur', '2 Divine Orb', false], 'runas: a resposta atrasada da outra liga não troca os preços');
  await open();
  same([money('Adaptive Alloy'), c.waiting()], ['2 Divine Orb', false], 'runas: abrir de novo na mesma liga já mostra os preços que tinha');
  await release(net.waiting);
  net.hold = false;
  setLeague('Liga que acabou');
  await open();
  same([c.league(), money('Adaptive Alloy')], ['Runes of Aldur', '2 Divine Orb'], 'runas: liga escolhida que acabou, usa a atual');

  net.broken = ['Runes'];
  await open();
  same([money('Adaptive Alloy'), c.error()], ['2 Divine Orb', ''], 'runas: uma página do poe.ninja fora do ar não apaga as outras');
  net.broken = [];
  net.online = false;
  await open();
  same([c.error(), c.busy(), money('Adaptive Alloy')], ['sem internet', false, '2 Divine Orb'], 'runas: sem internet avisa e mantém os preços que tinha');
  net.online = true;
  await open();
  same(c.error(), '', 'runas: o aviso some quando a internet volta');

  took();
  input.readOnly = true;
  bridge.keyboard = false;
  await c.startTyping({ target: input });
  same([input.readOnly, c.typing()], [true, false], 'runas: sem o teclado do Windows a busca não finge que digita');
  bridge.keyboard = true;
  await c.startTyping({ target: input });
  c.query.set('orb');
  const esc = () => (c.escape({ target: input, preventDefault() {} }), took());
  same([input.readOnly, esc(), esc()], [false, [], [['blur'], ['close']]], 'runas: Esc limpa a busca, depois devolve o teclado ao jogo e fecha');
  c.setPinned(true);
  await c.startTyping({ target: input });
  same(esc(), [['pin', true], ['blur']], 'runas: fixado, Esc só devolve o teclado');
  c.ngOnDestroy();
}

// ---------- Rewards read from the screen ----------
{
  setLeague('Aldur');
  const c = new RewardsOverlayComponent();
  const line = (t, y) => ({ t, x: 900, y, w: 300, h: 30 });
  const scan = (kind, more = {}) => on.scan({ at: Date.now(), kind, error: '', imgW: 1920, imgH: 1080, lines: [], items: [], ...more });
  const ritual = () => scan('ritual', { items: ["arcanist's etcher", 'adaptive alloy'].map((name) => ({ name, cat: 'currency', x: 0, y: 0, size: 50 })) });
  const shown = () => c.rows().map((r) => [r.name, c.price(r.div)?.text ?? null, r.hot]);
  scan('remnant', { lines: [line('6x Adaptive Alloy', 100), line("4x Arcanist's Etcher", 200)] });
  same(c.mode(), 'progress', 'recompensas: mostra que está lendo até a lista carregar');
  await wait(50);
  same([c.mode(), c.remnant().map((r) => [r.name, r.qty, r.div]), c.bestRemnant()?.name], ['remnant', [['Adaptive Alloy', 6, 12], ["Arcanist's Etcher", 4, 0.04]], 'Adaptive Alloy'], 'recompensas: preço pela quantidade e a melhor');
  setLeague('Standard');
  scan('remnant', { lines: [line('1x Rune of Tomorrow', 100)] });
  await wait(50);
  const unlisted = c.mode();
  net.hold = true;
  setLeague('Aldur');
  scan('remnant', { lines: [line('1x Rune of Tomorrow', 100)] });
  await wait(50);
  const early = c.mode();
  net.hold = false;
  await release(net.waiting);
  same([unlisted, early, c.mode(), c.remnant().map((r) => [r.name, r.div])], ['fail', 'progress', 'remnant', [['Rune of Tomorrow', 0.05]]], 'recompensas: runa mais nova que a lista do app vale pelo nome que vem com os preços');
  ritual();
  await wait(50);
  same([shown(), c.topRow()?.name], [[['Adaptive Alloy', '2', true], ["Arcanist's Etcher", '3', false]], 'Adaptive Alloy'], 'ritual: o que vale mais primeiro, com destaque só acima do mínimo');

  // Regression: right after a league change the old prices pointed at the wrong reward.
  net.hold = true;
  setLeague('Standard');
  ritual();
  await wait(50);
  same([shown().map((r) => r[1]), c.topRow(), c.loading()], [[null, null], null, true], 'ritual: ao trocar de liga nada fica marcado como o melhor até os preços novos');
  const late = net.waiting.splice(0);
  net.hold = false;
  setLeague('Liga que acabou');
  ritual();
  await wait(50);
  const now = [c.topRow()?.name, c.loading()];
  await release(late);
  same([now, c.topRow()?.name], [['Adaptive Alloy', false], 'Adaptive Alloy'], 'ritual: liga que acabou usa a atual, e a resposta atrasada da outra não troca os preços');
  setLeague('Standard');
  ritual();
  await wait(50);
  same([c.topRow()?.name, c.loading()], ["Arcanist's Etcher", false], 'ritual: com os preços novos, o melhor é outro');
  net.online = false;
  ritual();
  await wait(50);
  same([shown().length, c.loading()], [2, false], 'ritual: sem internet mostra os itens lidos e para de carregar');
  const said = () => [c.topRow()?.name ?? null, c.noPrices()];
  same(said(), ["Arcanist's Etcher", true], 'ritual: sem internet ficam os preços que tinha, com o aviso');
  net.online = true;
  net.broken = ['Currency'];
  ritual();
  await wait(50);
  same(said(), ["Arcanist's Etcher", true], 'ritual: a página de preços falhou, ficam os da mesma liga');
  setLeague('Aldur');
  ritual();
  await wait(50);
  same(said(), [null, true], 'ritual: a página de preços falhou em outra liga, não ficam os da antiga');
  net.broken = [];
  ritual();
  await wait(50);
  same(said(), ['Adaptive Alloy', false], 'ritual: os preços vieram, o aviso sai');
  net.online = false;
  setLeague('Standard');
  ritual();
  await wait(50);
  same(said(), [null, true], 'ritual: sem internet em outra liga, não ficam os da antiga');
  net.online = true;
  ritual();
  same(c.noPrices(), false, 'ritual: o aviso da leitura anterior não aparece na nova');
  await wait(50);

  // The grid's picture: a named Omen in the first cell and a unique at column 3, row 1.
  setLeague('Aldur');
  const picture = { w: 336, h: 280, cols: 12, rows: 10, bgra: new Uint8Array(336 * 280 * 4).fill(10) };
  const dot = (x, y, bgr) => picture.bgra.set(bgr, (y * picture.w + x) * 4);
  for (let y = 0; y < 28; y++) for (let x = 0; x < 28; x++) dot(x, y, [90, 40, 40]);
  for (let y = 0; y < 56; y++) for (let x = 0; x < 56; x++) dot(84 + x, 28 + y, drawing.slice(((y >> 1) * 28 + (x >> 1)) * 4).slice(0, 3).reverse());
  const omen = { name: 'omen of light', cat: 'ritual', x: 548, y: 267, size: 50 };
  scan('ritual', { items: [omen], picture, grid: { x: 548, y: 267, cell: 50, cols: 12, rows: 10 } });
  await wait(50);
  same(c.rows().map((r) => [r.name, r.item.x, r.item.y, r.div]), [["Obern's Bastion", 698, 317, 0.003], ['Omen of Light', 548, 267, null]], 'ritual: o único achado na foto fica no lugar dele, com o preço da base comum, e o Omen conta uma vez só');

  // Gems have no poe.ninja page: the trade site prices them, one at a time.
  setLeague('Aldur');
  const gemList = () => scan('remnant', { lines: [line('6x Adaptive Alloy', 100), line('Skill Level 20: Grim Pillars', 200), line('Support: Scouring Flame', 300)] });
  const divs = () => c.remnant().map((r) => [r.name, r.div]);
  gems.price = { 'Grim Pillars': { amount: 4, currency: 'vaal' }, 'Scouring Flame': { amount: 15, currency: 'divine' } };
  gems.hold = true;
  gemList();
  await wait(50);
  same([c.bestRemnant(), gems.asked], [null, ['Grim Pillars']], 'gemas: nenhuma é a melhor enquanto falta preço, e só uma busca por vez');
  on.scanClosed();
  await release(gems.waiting);
  await wait(50);
  same(gems.asked, ['Grim Pillars'], 'gemas: fechar o card para as buscas');
  gems.hold = false;
  gems.asked = [];
  gemList();
  await wait(50);
  same([divs(), c.bestRemnant()?.name], [[['Adaptive Alloy', 12], ['Grim Pillars', 2], ['Scouring Flame', 15]], 'Scouring Flame'], 'gemas: preço do trade em Divine e a melhor da lista');
  gems.asked = [];
  gemList();
  await wait(50);
  same([gems.asked, c.bestRemnant()?.name], [[], 'Scouring Flame'], 'gemas: ler a mesma lista de novo não pergunta ao trade');

  same([gems.opts.length > 0, gems.opts.every((b) => b === true)], [true, true], 'gemas: buscam deixando vagas para o price check');
  setLeague('Standard');
  for (const [refuse, asked, msg] of [
    [{ status: 429, retry: 60 }, 1, 'o site pediu para esperar: para todas'],
    [{ status: 403, retry: 0 }, 1, 'o site recusou: para todas'],
    [{ status: 0, retry: 0 }, 1, 'sem internet: para todas'],
    [{ status: 400, retry: 0 }, 2, 'uma gema que o site não conhece não segura a outra'],
  ]) {
    gems.refuse = refuse;
    gems.asked = [];
    gemList();
    await wait(50);
    same([gems.asked.length, c.remnant().map((r) => r.div)], [asked, [0.006, null, null]], `gemas: ${msg}`);
  }
  gems.refuse = null;
  for (const missing of ['nomes das moedas', 'cotação']) {
    gems.noNames = missing === 'nomes das moedas';
    net.broken = gems.noNames ? [] : ['Currency'];
    gems.asked = [];
    gemList();
    await wait(50);
    same([gems.asked, c.gemsLoading()], [[], false], `gemas: sem ${missing} não pergunta nem inventa preço`);
  }
  gems.noNames = false;
  net.broken = [];
  gems.hold = true;
  gemList();
  await wait(50);
  gemList();
  await wait(50);
  same(gems.asked, ['Grim Pillars'], 'gemas: ler de novo no meio não repete a busca');
  gems.hold = false;
  await release(gems.waiting);
  await wait(50);
  same([gems.asked, c.gemsLoading()], [['Grim Pillars', 'Scouring Flame'], false], 'gemas: e a segunda leitura termina a lista');
  setLeague('Aldur');
  net.hold = true;
  gemList();
  await wait(50);
  same(c.remnant().map((r) => r.div), [null, null, null], 'gemas: outra liga não mostra o preço da antiga');
  net.hold = false;
  await release(net.waiting);
  await wait(50);

  // Centred, at the places of the first two options.
  const option = (t, y) => ({ ...line(t, y), x: 478 });
  scan('well', { lines: [option('+58 TO MAXIMUM ENERGY SHIELD', 517), option('37% INCREASED ENERGY SHIELD', 588), option('+28 TO MAXIMUM MANA', 608)] });
  same(c.mode(), 'progress', 'poço: calcula os tiers');
  await wait(50);
  same([c.mode(), c.choices().map((x) => [x.rank, c.tierText(x)])], ['well', [[1, 'T2'], [2, 'T2']]], 'poço: tiers na ordem');
  same([c.highlight(), c.ask()], [null, 'rscan.unread'], 'poço: com uma opção sem leitura, nenhuma é a melhor e o card avisa');
  const quiver = 'Item Class: Quivers\nRarity: Rare\nFoo Bar\nVisceral Quiver\n--------\nItem Level: 81\n--------\nDesecrated Prefix\n';
  scan('well', { item: quiver, lines: [option('+30 TO ACCURACY RATING', 517), option('INCREASES AND REDUCTIONS TO PROJECTILE SPEED ALSO APPLY TO DAMAGE WITH BOWS', 598), option('22% INCREASED PROJECTILE SPEED', 679)] });
  await wait(50);
  same([c.choices().length, c.ask()], [2, ''], 'poço: opção sem número não pede outra leitura');
  // With the mouse on the item only its own class counts: the same three options give other tiers on a ring.
  const tiara = fs.readFileSync(path.join(ROOT, 'scripts/fixtures/items/tiara-unrevealed-prefix.txt'), 'utf8');
  const elmo = 'Classe do Item: Elmos\nRaridade: Raro\nOblívio Guardião\nTiara Kamasana\n--------\nEscudo de Energia: 203 (augmented)\n--------\nNível do Item: 81\n--------\nPrefixo Profanado\n';
  const read = async (item, ...texts) => {
    scan('well', { item, lines: texts.map((t, i) => option(t, [517, 598, 679][i])) });
    await wait(50);
    return [c.choices().map((x) => c.tierText(x)), c.ask(), c.base()];
  };
  const three = ['17% INCREASED RARITY OF ITEMS FOUND', '+28 TO MAXIMUM MANA', '+30 TO ACCURACY RATING'];
  const alone = await read(undefined, ...three);
  same([alone[0].some((t) => t === '?' || t.includes('–')), alone[1]], [true, 'rscan.hover'], 'poço: sem o item a classe fica em dúvida e o card pede o mouse nele');
  same(await read(tiara, ...three), [['T1', 'T8', 'T9'], '', 'Kamasan Tiara'], 'poço: com o item, um tier só para cada opção, os do capacete');
  same(await read(elmo, 'RARIDADE DE ITENS ENCONTRADOS AUMENTADA EM 17%', '+28 DE MANA MÁXIMO', '+30 DE PRECISÃO'), [['T1', 'T8', 'T9'], '', 'Kamasan Tiara'], 'poço: item em português com o app em inglês, os mesmos tiers');
  const heart = fs.readFileSync(path.join(ROOT, 'scripts/fixtures/items/heart-of-the-well-unrevealed.txt'), 'utf8');
  for (const lines of [['5% INCREASED SKILL SPEED', '12% INCREASED MANA COST EFFICIENCY', '12% INCREASED SKILL EFFECT DURATION'], ['4% INCREASED SKILL EFFECT DURATION', '7% INCREASED LIFE REGENERATION RATE', '+1% TO MAXIMUM FIRE RESISTANCE']]) {
    scan('well', { item: heart, lines: lines.map((t, i) => option(t, [517, 598, 679][i])) });
    await wait(50);
    same([c.mode(), c.choices(), c.ask()], ['well', [], 'rscan.unique'], 'poço: Heart of the Well tem mods próprios, sem tier de Diamond nem erro de leitura');
  }
  // The app has no tiers for waystones: pressing again cannot help.
  const waystone = 'Item Class: Waystones\nRarity: Rare\nGrim Path\nWaystone (Tier 15)\n--------\nItem Level: 79\n--------\nDesecrated Prefix\n';
  const fail = async (item, ...texts) => {
    // Centred for any length.
    scan('well', { item, lines: texts.map((t, i) => ({ t, x: 628 - t.length * 4, y: [517, 598, 679][i], w: t.length * 8, h: 30 })) });
    await wait(50);
    return [c.mode(), c.failText()];
  };
  const area = ['AREA CONTAINS 2 ADDITIONAL ABYSSES', 'ABYSSES SPAWN 80% INCREASED MONSTERS', '15% INCREASED RARITY OF ITEMS FOUND'];
  same([await fail(waystone, ...area), await fail(undefined, ...area.slice(0, 2), 'AREA CONTAINS 1 ADDITIONAL INCUBATOR QUEEN')], [['fail', 'rscan.err.noTiers'], ['fail', 'rscan.err.noTiers']], 'poço: waystone lida, com ou sem o mouse nela, avisa que não tem os tiers');
  same([await fail(tiara, ...area.slice(0, 2)), await fail(undefined, area[0]), await fail(waystone)], [['fail', 'rscan.err.failed'], ['fail', 'rscan.err.failed'], ['fail', 'rscan.err.failed']], 'poço: com opções que não deu para ler, continua pedindo outra leitura');
  same((await read(undefined, 'RARIDADE DE ITENS ENCONTRADOS AUMENTADA EM 17%', '+28 DE MANA MÁXIMO', '+30 DE PRECISÃO'))[0].length, 3, 'poço: jogo em português sem o item e com o app em inglês, as três opções');
  scan('well', { lines: [option('+28 TO MAXIMUM MANA', 517)] });
  same(c.mode(), 'progress', 'poço: outra leitura não mostra os tiers da anterior enquanto calcula');

  took();
  scan('error', { error: 'capture' });
  await wait(3000);
  scan('error', { error: 'no-engine' });
  await wait(3000);
  same([c.failText(), took()], ['rscan.err.noOcr', []], 'erro novo começa a contar de novo');
  await wait(1700);
  same(took(), [['close']], 'o aviso de erro fecha sozinho');
  scan('error', { error: 'capture' });
  ritual();
  await wait(6000);
  same([c.mode(), took()], ['ritual', []], 'uma leitura boa logo depois do erro fica na tela');
  c.ngOnDestroy();
}

// ---------- Prices over the stash ----------
{
  setLeague('Aldur');
  const c = new StashOverlayComponent();
  const open = async () => (on.stash({ clientW: 1920, clientH: 1080, bandX: 0 }), await wait(50));
  const shown = () => c.tags().map((x) => `${x.key} ${x.n} ${x.unit}`);
  await wait();
  await open();
  same(shown(), ['vaal orb 150 ex'], 'baú: preço da liga escolhida');
  net.hold = true;
  await open();
  same(shown(), ['vaal orb 150 ex'], 'baú: abrir de novo na mesma liga já mostra os preços que tinha');
  await release(net.waiting);
  setLeague('Standard');
  await open();
  same([shown(), c.message()], [[], 'stashov.loading'], 'baú: ao trocar de liga não mostra o preço da outra enquanto espera');
  net.hold = false;
  await release(net.waiting);
  same(shown(), ['vaal orb 1.5 div'], 'baú: e depois mostra os da liga nova');
  setLeague('');
  await open();
  same(shown(), ['vaal orb 150 ex'], 'baú: liga automática');
  net.suggested = 'Standard';
  await open();
  same(shown(), ['vaal orb 1.5 div'], 'baú: a liga automática mudou com o app aberto, e os preços são os da nova');
  delete net.suggested;
  setLeague('Liga que acabou');
  await open();
  same([shown(), c.message()], [['vaal orb 150 ex'], ''], 'baú: liga escolhida que acabou, usa a atual');
  setLeague('Minha Liga (PL123)');
  await open();
  same([shown(), c.message()], [['vaal orb 7 div'], ''], 'baú: liga privada fica, mesmo fora da lista do site');
  net.list = false;
  setLeague('Standard');
  await open();
  same([shown(), c.message()], [['vaal orb 1.5 div'], ''], 'baú: sem a lista de ligas, fica a escolhida');
  net.list = true;
  c.ngOnDestroy();
}

// ---------- Purchase requests: one click, one chat line, to the right player ----------
{
  const live = new LiveCardComponent();
  same(ready, 1, 'busca ao vivo: o card deixa prontas as listas em português da caixa do item');
  live.stop('s1', { screenX: 1, screenY: 1 });
  await wait();
  same([took(), typeof live.remove], [[['stop', 's1']], 'undefined'], 'busca ao vivo: no card dá para desligar, apagar só na aba');
  clearInterval(live.timer);
  const c = new RequestsCardComponent();
  same(ready, 2, 'pedidos: o card deixa prontas as listas em português da caixa do item');
  const request = (id, more = {}) => ({ id, kind: 'item', lang: 'en', checked: true, player: `Player${id}`, guild: '', item: 'Grim Reach, Warmonger Bow', priceText: '', price: null, league: '', tab: 'A', left: 1, top: 2, note: '', at: Date.now(), ...more });
  const [a, b] = [request('a'), request('b', { lang: 'pt', item: 'Semente do Cataclismo, Colar Lazuli' })];
  const card = async (list) => (on.card({ requests: list, sound: false, ding: true }), await wait());
  const click = async (r, action, x = 100) => (c.act(r, action, { screenX: x, screenY: 100 }), await wait());
  const el = { getBoundingClientRect: () => ({ top: 40 }) };
  let answer = null;
  bridge.answer = () => new Promise((r) => (answer = r));
  window.move({ screenX: 100, screenY: 100 });
  await card([a, b]);
  await wait(700);
  same([c.rows().map((x) => [x.name, x.kind]), c.open()], [[['Grim Reach', 'rare'], ['Semente do Cataclismo', 'unique']], 'a'], 'pedidos: nome como no sussurro, único reconhecido em português');
  await click(a, 'invite');
  await click(a, 'invite');
  await click(b, 'trade');
  same(took(), [['act', 'a', 'invite']], 'pedidos: clique duplo manda uma linha só');
  answer({ ok: false, error: 'no-game' });
  await wait();
  same([c.note(), c.busy()], [{ id: 'a', text: 'treq.err.noGame' }, ''], 'pedidos: jogo fechado avisa e libera os botões');
  await wait(3000);
  same(c.note(), null, 'pedidos: o aviso some');
  await click(a, 'invite');
  answer({ ok: false, error: 'busy' });
  await wait();
  same([took(), c.note()], [[['act', 'a', 'invite']], null], 'pedidos: outra linha ainda sendo digitada não é erro');

  await card([request('new'), a, b]);
  await wait(300);
  await click(a, 'kick');
  same(took(), [], 'pedidos: a lista andou embaixo do mouse parado: o clique não vale');
  await click(a, 'kick', 140);
  answer({ ok: true });
  await wait();
  same([took(), c.open()], [[['act', 'a', 'kick']], 'a'], 'pedidos: mexeu o mouse e clicou, vale; e a linha usada fica aberta');

  bridge.item = async () => ({ ok: true, item: { name: 'x' } });
  for (const r of [a, b]) {
    c.enter(r, { currentTarget: el });
    await wait(100);
    c.leave();
  }
  same(took().filter(([k]) => k === 'item'), [], 'pedidos: passar o mouse pela lista não lê os anúncios');
  bridge.item = async () => ({ ok: false, error: 'account' });
  c.enter(b, { currentTarget: el });
  await wait(400);
  c.leave();
  c.enter(b, { currentTarget: el });
  await wait(400);
  same(took().filter(([k]) => k === 'item'), [['item', 'b'], ['item', 'b']], 'pedidos: sem a conta ligada, tenta ler de novo na próxima vez');
  await card([a]);
  same(took().at(-1), ['tip', null, 0], 'pedidos: o pedido que sai fecha a caixa do item que estava aberta');
  c.ngOnDestroy();
}

done();
