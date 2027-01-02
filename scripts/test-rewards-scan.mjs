// Usage: npm run test:rewards-scan (Ritual / Well of Souls reading: switch, OCR answer, screen type, icon search, GGG rules)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { Worker } from 'node:worker_threads';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..');
const dir = path.join(root, 'main/src/rewards-scan');
const { readExperimental, isRewardsScanOn } = require(path.join(dir, 'experimental.cjs'));
const { parseOcrOutput } = require(path.join(dir, 'ocr.cjs'));
const { panelRegion, namesRegion, namesZoom, toPicture, classifyScreen, betterList, ritualGrid, wellSlot, overWellSlot, isUnrevealed, rewardsPayload } = require(path.join(dir, 'scan-parse.cjs'));
const { findInGrid, iconFeature } = require(path.join(dir, 'icon-match.cjs'));

let errors = 0;
let checked = 0;
const ok = (cond, msg) => {
  checked++;
  if (!cond && ++errors <= 30) console.log('ERRO: ' + msg);
};
const same = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);

// --- experimental.json: only calibration, never the feature itself ---
const fakeFs = (text, size = text?.length ?? 0) => ({
  statSync: () => {
    if (text === null) throw new Error('ENOENT');
    return { isFile: () => true, size };
  },
  readFileSync: () => text,
});
const OFF = { saveCaptures: false, ritualGrid: null };
same(readExperimental('x', fakeFs(null)), OFF, 'sem arquivo: nada salvo');
same(readExperimental('x', fakeFs('{"rewardsScan": true}')), OFF, 'o arquivo não liga a leitura');
same(readExperimental('x', fakeFs('\uFEFF{"saveCaptures": true}')).saveCaptures, true, 'arquivo com BOM do Bloco de Notas');
same(readExperimental('x', fakeFs('{"saveCaptures": "true"}')).saveCaptures, false, 'texto "true" não liga');
same(readExperimental('x', fakeFs('{"saveCaptures": true}', 10_000)), OFF, 'arquivo grande demais');
same(readExperimental('x', fakeFs('not json')), OFF, 'arquivo quebrado');
same(readExperimental('x', fakeFs('[true]')), OFF, 'lista não vale');
same(readExperimental('x', fakeFs('{"ritualGrid":{"cellFrac":0.04,"top":2,"left":"x"}}')).ritualGrid, { cellFrac: 0.04 }, 'grade: só números entre 0 e 1');

// --- the switch in the settings: only an explicit true turns the key on ---
for (const [cfg, want] of [[undefined, false], [{}, false], [{ enabled: false }, false], [{ enabled: 'true' }, false], [{ enabled: true }, true]]) same(isRewardsScanOn({ rewardsScan: cfg }), want, `leitura com ${JSON.stringify(cfg)}`);
same(isRewardsScanOn(null), false, 'sem configuração: desligada');

// --- OCR helper answer ---
const good = parseOcrOutput('{"lang":"en-US","lines":[{"t":" +92 to maximum Life ","x":10.4,"y":-3,"w":100,"h":20},{"t":""},{"x":1}]}');
same(good.ok, true, 'ocr: resposta boa');
same(good.lines, [{ t: '+92 to maximum Life', x: 10, y: 0, w: 100, h: 20 }], 'ocr: linhas limpas');
same(parseOcrOutput('{"lines":{"t":"Only","x":1,"y":2,"w":3,"h":4}}').lines.length, 1, 'ocr: uma linha só (PowerShell não faz lista)');
same(parseOcrOutput('{"error":"no-engine"}').error, 'no-engine', 'ocr: sem idioma instalado');
same(parseOcrOutput('garbage').ok, false, 'ocr: resposta quebrada');
same(parseOcrOutput(JSON.stringify({ lines: Array.from({ length: 900 }, () => ({ t: 'x'.repeat(999), x: 0, y: 0, w: 1, h: 1 })) })).lines.length, 400, 'ocr: limite de linhas');

// --- which panel: positions read from real 3840x2160 captures (21/12/2026) ---
const L = (t, x, y, w, h) => ({ t, x, y, w, h });
const UHD = [3840, 2160];
const corner = L('The Well of Souls', 2211, 94, 269, 28);
const ritLines = [L('FAVOU RS', 1151, 287, 197, 38), L('4.572 TRIBUTE', 1155, 437, 305, 41), L('INVENTORY', 3054, 125, 241, 34)];
const wellTexts = [L('THV WELL OF SOULS', 1108, 431, 293, 32), L('43% INCREASED CRITICAL HIT CHANCE', 945, 1049, 619, 31), L('10% INCREASED SPIRIT RESERVATION EFFICIENCY OF SKILLS', 790, 1211, 932, 28), L('GAIN 32 MANA PER ENEMY KILLED', 984, 1373, 544, 31), L('CONFIRM', 1176, 1512, 158, 23)];
const chat = [L('Hi, I would like to buy 1x Divine Orb', 390, 1427, 303, 30), L('2.475/2.475', 241, 1637, 162, 36)];
const rit = classifyScreen(ritLines, 2160);
same([rit.kind, rit.header.t], ['ritual', 'FAVOU RS'], 'título do Ritual lido com espaço no meio');
same(classifyScreen(ritLines.slice(1), 2160), { kind: 'ritual', header: null, lines: [] }, 'Ritual só pelo Tribute: sem título');
same(classifyScreen([L('Favours from the king', 1151, 287, 197, 38)], 2160).kind, 'none', 'frase com Favours não é o título');
const well = classifyScreen([corner, ...wellTexts, ...chat], 2160);
same([well.kind, well.lines.length], ['well', 4], 'Well: opções e botão, sem chat nem canto');
same(classifyScreen([corner, ...chat], 2160).kind, 'none', 'só o nome da área no canto: nenhuma janela');
same(classifyScreen(chat, 2160).kind, 'none', 'um pedido de compra no chat não é Remnant');
const list = [L("6x Arcanist's Etcher", 660, 320, 380, 40), L('Ix Divine Orb', 800, 416, 240, 40), L('3x Exalted Orb', 780, 512, 260, 40)];
const rem = classifyScreen([...list, ...chat], 2160);
same([rem.kind, rem.lines.length], ['remnant', 3], 'Remnant: a lista da esquerda');
// Real screen (22/12/2026), names only: the title is not read and a gem comes without its level.
const fire = [["2x Gemcutter's Prism", 355, 164, 180, 15], ["2x Glassblower's Bauble", 334, 211, 202, 16], ["IX Lesser Jeweller's Orb", 338, 259, 198, 18], ['Uncut Spirit Gem', 388, 308, 147, 18], ['2x Orb of Transmutation', 326, 354, 209, 15], ['2x Orb of Augmentation', 330, 401, 204, 20]].map((l) => L(...l));
same([classifyScreen(fire, 1080).kind, classifyScreen(fire, 1080).lines.length], ['remnant', 6], 'Remnant: tela real');
// One numbered reward: only the place where the game ends the names tells it from the chat, unless the title was read.
const single = L('1x Orb of Annulment', 366, 164, 169, 16);
const kindOf = (...ls) => classifyScreen(ls, 1080).kind;
same([kindOf(single), kindOf({ ...single, x: 200 }), kindOf(L('1x Divine Orb please', 200, 690, 150, 15))], ['remnant', 'none', 'none'], 'Remnant sem título: uma recompensa só, no alinhamento da lista');
same(classifyScreen([{ ...single, x: single.x + 320 }], 1080, { left: 320, mid: 640 }).kind, 'remnant', 'Remnant sem título: uma recompensa só no ultrawide');
same([kindOf(L('Runeshape Combinations', 230, 122, 210, 20), L('Uncut Spirit Gem', 388, 164, 147, 18)), kindOf(L('Runeshape Combinations', 230, 122, 210, 20))], ['remnant', 'none'], 'Remnant com título: só gemas também é a janela dele');
// Real list (27/12/2026) with a single "1x" and the rest gems; the title was not read.
const gems = ['IX Thaumaturgic Flux (Level 19)', "' Skill Level 20$ Verisium Manifestations", 'Skill Level 20: Grim Pillars', 'Verisium Pile', 'Support: Scouring Flame', 'Skill: Powered by Verisium'].map((t, i) => L(t, 330, 160 + i * 47, 200, 18));
same([classifyScreen(gems, 1080).kind, classifyScreen(gems, 1080).lines.length], ['remnant', 6], 'Remnant: lista quase só de gemas');
const gemsPt = ['Habilidade Nível 20: Pilares Funestos', 'Reforço: Chama do Expurgo'].map((t, i) => L(t, 330, 160 + i * 47, 200, 18));
same(classifyScreen(gemsPt, 1080).kind, 'remnant', 'Remnant: gemas em português');
same(classifyScreen([L('Support me please', 330, 160, 200, 18), L('Skill issue: lol', 330, 207, 200, 18)], 1080).kind, 'none', 'conversa não é gema');
const nr = namesRegion(1920, 1080);
ok(fire.every((l) => l.x > nr.x && l.x + l.w < nr.x + nr.width && l.y > nr.y && l.y + l.h < nr.y + nr.height), 'Remnant: a segunda leitura cobre todos os nomes');
// Real 1080p screen (29/12/2026) with two rewards: at its own size "1x" was read as "IIX"; as big as in 4K both lines come right.
same([namesZoom(1080), namesZoom(1440), namesZoom(2160), namesZoom(2880), namesZoom(200)], [2, 1.5, 1, 1, 3], 'Remnant: tela menor que 4K é ampliada, com limite');
const short = [['lx Mystic Alloy', 542, 46, 250, 42], ['lx Masterwork Rune', 446, 144, 346, 32]].map((l) => toPicture(L(...l), nr, 2));
same([short[1].x, short[1].y, short[1].w, short[1].h], [nr.x + 223, nr.y + 72, 173, 16], 'Remnant: a leitura ampliada volta para o lugar na tela');
same([classifyScreen(short, 1080).kind, classifyScreen(short, 1080).lines.length], ['remnant', 2], 'Remnant: lista com duas recompensas');
const noisy = { kind: 'remnant', lines: [L('Rumes', 205, 120, 60, 20), L('IX Mystic Alloy', 411, 163, 124, 20), L("'t|IX Masterwork Rune", 361, 211, 175, 16)] };
const clean = { kind: 'remnant', lines: short };
const none = { kind: 'none', lines: [] };
const better = (a, b) => betterList(a, b, nr);
same([better(noisy, clean) === clean, better(clean, noisy) === clean], [true, true], 'Remnant: vale a leitura com mais recompensas, não a com mais linhas');
const dirty = { kind: 'remnant', lines: [L('Rumes', 200, 122, 38, 17), L("IX Mystic Alloy 't", 406, 160, 151, 26), L('IX Masterwork Rune', 356, 211, 175, 16)] };
same(better(dirty, clean) === clean, true, 'Remnant: pedaço do título não conta como recompensa');
// Out of line with the list's names, so only the title tells.
const titled = classifyScreen([L('Runeshape Combinations', 205, 120, 171, 23), L('IIX Masterwork Rune', 330, 211, 175, 16)], 1080);
const alone = [{ ...short[1], x: short[1].x - 31 }];
same([titled.kind, titled.titled, classifyScreen(alone, 1080).kind, classifyScreen(alone, 1080, { titled: titled.titled }).kind], ['none', true, 'none', 'remnant'], 'Remnant: uma recompensa só basta com o título lido');
same([better(noisy, none) === noisy, better(none, clean) === clean, better(none, none).kind], [true, true, 'none'], 'Remnant: uma leitura só já serve');
same(better({ kind: 'remnant', lines: fire.slice(0, 5) }, { kind: 'remnant', lines: fire.filter((l) => l.t !== 'Uncut Spirit Gem').slice(0, 4) }).lines.length, 5, 'Remnant: no empate, a com mais linhas');
same(namesRegion(5120, 2160, 640).x - 640, namesRegion(3840, 2160).x, 'Remnant: ultrawide');
// 5120x2160: the Ritual and Well windows move right with the screen, the Remnant's list stays at the edge.
const wide = (l) => ({ ...l, x: l.x + 640 });
const WIDE = { left: 0, mid: 640 };
same([classifyScreen(ritLines.map(wide), 2160, WIDE).kind, classifyScreen([corner, ...wellTexts].map(wide), 2160, WIDE).kind], ['ritual', 'well'], 'ultrawide: Ritual e Well no meio');
same([classifyScreen([...list, ...chat], 2160, WIDE).lines.length, classifyScreen(list.map(wide), 2160, WIDE).kind], [3, 'none'], 'ultrawide: Remnant na borda');
same(classifyScreen(list.map(wide), 2160, { left: 640, mid: 1280 }).lines.length, 3, 'mais largo que 21:9: Remnant depois da barra preta');
same([panelRegion(5120, 2160, WIDE).x, panelRegion(5120, 2160, WIDE).width, Math.round(ritualGrid(5120, 2160, null, 640).x - 640)], [0, 640 + 2592, 617], 'ultrawide: a área lida vai da borda até as janelas do meio');
const tall = (l) => ({ ...l, x: l.x - 192 });
same([classifyScreen(ritLines.map(tall), 2160, { mid: -192 }).kind, panelRegion(3456, 2160, { mid: -192 }).x], ['ritual', 0], '16:10: Ritual mais à esquerda');
same(classifyScreen(null, 2160).kind, 'none', 'sem texto: nenhuma');
const panel = panelRegion(...UHD);
ok(panel.x === 0 && panel.y === 216 && panel.width === 2592 && panel.y + panel.height < 2160, 'área lida: começa abaixo da pílula');
ok(panelRegion(1024, 768).width <= 1024, 'área lida dentro de uma janela estreita');
// Never from the title: the background behind it drags its box by up to 0.2 cells in real captures, and the icons bear 0.05.
const grid = ritualGrid(...UHD, null);
ok(Math.abs(grid.x - 617) < 4 && Math.abs(grid.y - 534) < 4 && Math.abs(grid.cell - 105.4) < 0.5, `grade medida na foto: ${JSON.stringify(grid)}`);
same(ritualGrid(1000, 1000, { cellFrac: 0.05, top: 0.2, left: 0.1 }), { x: 100, y: 200, cell: 50, cols: 12, rows: 10 }, 'grade calibrada');
same(ritualGrid(5120, 2160, { left: 0.2 }, 640).x, 1024, 'ultrawide: a grade calibrada continua valendo');
const slot = wellSlot(well.header, ...UHD);
ok(slot.x < 1138 && slot.x + slot.width > 1370 && slot.y < 515 && slot.y + slot.height > 940, `lugar do item no Well: ${JSON.stringify(slot)}`);
same(wellSlot(L('x', 0, 0, 10, 10), 200, 200), null, 'lugar do item fora da foto');

// --- mouse on the item: its tooltip may hide the title, so the options are found by their place ---
const mid = { x: slot.x + slot.width / 2, y: slot.y + slot.height / 2 };
same([overWellSlot(mid, ...UHD), overWellSlot({ x: slot.x - 20, y: mid.y }, ...UHD), overWellSlot({ x: mid.x, y: slot.y + slot.height + 20 }, ...UHD)], [true, false, false], 'mouse no quadradinho do item');
same([overWellSlot({ x: mid.x / 2, y: mid.y / 2 }, 1920, 1080), overWellSlot({ x: mid.x + 640, y: mid.y }, 5120, 2160, 640), overWellSlot(mid, 5120, 2160, 640)], [true, true, false], 'mouse no item: 1080p e ultrawide');
const tip = [L('+61 TO MAXIMUM ENERGY SHIELD', 1000, 700, 510, 31), L('KAMASAN TIARA', 1150, 240, 210, 31)];
const hidden = classifyScreen([...wellTexts.slice(1), ...tip, ...chat], 2160, {}, true);
same([hidden.kind, hidden.lines.map((l) => l.t)], ['well', wellTexts.slice(1, 4).map((l) => l.t)], 'item copiado e título tapado: só as três opções');
same(classifyScreen([...wellTexts.slice(1), ...chat], 2160).kind, 'none', 'sem título e sem item copiado: nenhuma janela');
const file = (n) => fs.readFileSync(path.join(root, 'scripts/fixtures/items', n), 'utf8');
same([isUnrevealed(file('tiara-unrevealed-prefix.txt')), isUnrevealed('a\r\nSufixo Profanado\r\n'), isUnrevealed(file('breach-ring.txt')), isUnrevealed('')], [true, true, false, false], 'item com mod não revelado, em inglês e português');

// --- icon search on a synthetic picture ---
const ICON = 64;
const makeIcon = (fn) => {
  const b = Buffer.alloc(ICON * ICON * 4);
  for (let y = 0; y < ICON; y++)
    for (let x = 0; x < ICON; x++) {
      const [r, g, bl] = fn(x / ICON, y / ICON);
      const i = (y * ICON + x) * 4;
      b[i] = bl;
      b[i + 1] = g;
      b[i + 2] = r;
      b[i + 3] = 255;
    }
  return b;
};
const shapes = {
  'divine orb': (x, y) => [230 * x, 200 * (1 - y), 60],
  'chaos orb': (x, y) => ((x - 0.5) ** 2 + (y - 0.5) ** 2 < 0.12 ? [200, 120, 30] : [30, 20, 15]),
  'omen of light': (x, y) => [80, 220 * y, 220 * x],
};
const templates = Object.entries(shapes).map(([name, fn]) => ({ name, cat: 'ritual', ...iconFeature(makeIcon(fn), ICON, ICON) }));
ok(templates.every((t) => t.at?.length && t.val?.length), 'molde de cada ícone');

const W = 480;
const H = 320;
const scene = () => {
  const b = Buffer.alloc(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const n = (i * 7919) % 5;
    b[i * 4] = 16 + n;
    b[i * 4 + 1] = 18 + n;
    b[i * 4 + 2] = 22 + n;
    b[i * 4 + 3] = 255;
  }
  return b;
};
const paste = (img, fn, x0, y0, size) => {
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const [r, g, bl] = fn(x / size, y / size);
      const i = ((y0 + y) * W + x0 + x) * 4;
      img[i] = bl;
      img[i + 1] = g;
      img[i + 2] = r;
    }
};
const img = scene();
const cells = { x: 20, y: 10, cell: 48, cols: 9, rows: 6 };
paste(img, shapes['divine orb'], 20 + 48, 10 + 48, 48);
paste(img, shapes['chaos orb'], 20 + 48 * 4 + 1, 10 + 48 * 2, 48);
const hits = findInGrid(img, W, H, cells, templates);
same(hits.map((h) => [h.name, h.x, h.y]), [['divine orb', 68, 58], ['chaos orb', 212, 106]], 'os dois itens, nas células deles');
same(findInGrid(scene(), W, H, cells, templates), [], 'grade vazia: nada');
same(findInGrid(img, W, H, { ...cells, cols: 1 }, templates), [], 'item fora da grade não conta');
same(findInGrid(img, W, H, { ...cells, x: -900 }, templates), [], 'grade fora da foto: nada');
same(findInGrid(img, W, H, cells, [...templates, { ...templates[0], name: 'greater divine orb' }]).map((h) => h.name), ['chaos orb'], 'mesma arte em dois itens: não chuta');

// --- icon PNGs decoded without Electron (8-bit RGBA, every row filter) ---
const crc = (buf) => {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crc(body));
  return Buffer.concat([len, body, sum]);
};
const paeth = (a, b, c) => {
  const p = a + b - c;
  const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};
// BGRA (straight alpha) → PNG bytes; row y uses filter y % 5.
const encodePng = (bgra, w, h) => {
  const stride = w * 4;
  const rgba = Buffer.from(bgra);
  for (let i = 0; i < rgba.length; i += 4) [rgba[i], rgba[i + 2]] = [rgba[i + 2], rgba[i]];
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    const f = y % 5;
    raw[y * (stride + 1)] = f;
    for (let x = 0; x < stride; x++) {
      const v = rgba[y * stride + x];
      const a = x >= 4 ? rgba[y * stride + x - 4] : 0;
      const b = y ? rgba[(y - 1) * stride + x] : 0;
      const c = x >= 4 && y ? rgba[(y - 1) * stride + x - 4] : 0;
      const pred = [0, a, b, (a + b) >> 1, paeth(a, b, c)][f];
      raw[y * (stride + 1) + 1 + x] = (v - pred) & 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
};
const { decodePng } = require(path.join(dir, 'icon-png.cjs'));
const iconPx = makeIcon(shapes['omen of light']);
for (let i = 3; i < iconPx.length; i += 16) iconPx[i] = 128;
const decoded = decodePng(encodePng(iconPx, ICON, ICON));
ok(decoded && decoded.w === ICON && decoded.h === ICON && decoded.bgra.equals(iconPx), 'PNG lido igual ao original (cores e transparência)');
same(decodePng(Buffer.from('not a png')), null, 'arquivo que não é PNG');
const solid = makeIcon(shapes['divine orb']);
same(iconFeature(decodePng(encodePng(solid, ICON, ICON)).bgra, ICON, ICON), iconFeature(solid, ICON, ICON), 'molde igual ao da imagem original');

// --- real capture (3840x2160): three Omens and two dimmed uniques, with the app's own icons ---
const pub = path.join(root, 'renderer/public');
const ninja = Object.entries(JSON.parse(fs.readFileSync(path.join(pub, 'data/icons.json'), 'utf8')).names).filter(([, rel]) => rel.startsWith('icons/ninja/'));
const real = ninja.flatMap(([name, rel]) => {
  const png = decodePng(fs.readFileSync(path.join(pub, rel)));
  const f = png && iconFeature(png.bgra, png.w, png.h);
  return f ? [{ name, cat: '', ...f }] : [];
});
const shot = decodePng(fs.readFileSync(path.join(root, 'scripts/fixtures/rewards/ritual-4k.png')));
const found = findInGrid(shot.bgra, shot.w, shot.h, { x: 10, y: 10, cell: 105.4, cols: 2, rows: 5 }, real);
same(found.map((h) => h.name), ['omen of dextral crystallisation', 'omen of sinistral crystallisation', 'omen of gambling'], 'foto real: os três Omens e nada nos únicos apagados');
// The same capture at 1080p, with the cells starting at each half pixel.
for (const [ox, oy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
  const [w, h] = [(shot.w >> 1) - 1, (shot.h >> 1) - 1];
  const small = Buffer.alloc(w * h * 4, 255);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let c = 0; c < 3; c++) {
        const at = (dx, dy) => shot.bgra[((y * 2 + oy + dy) * shot.w + x * 2 + ox + dx) * 4 + c];
        small[(y * w + x) * 4 + c] = (at(0, 0) + at(1, 0) + at(0, 1) + at(1, 1)) / 4;
      }
  same(findInGrid(small, w, h, { x: 5 - ox / 2, y: 5 - oy / 2, cell: 52.7, cols: 2, rows: 5 }, real).map((h) => h.name), found.map((h) => h.name), `foto real em 1080p (${ox}, ${oy}): os mesmos três Omens`);
}
// The whole reward grids of two captures, made small. The margin stands for the rest of the window.
for (const [n, want] of [[1, ['omen of dextral crystallisation', 'omen of sinistral crystallisation', 'omen of gambling', 'omen of the ancients']], [2, ['omen of the ancients']]]) {
  const pic = decodePng(fs.readFileSync(path.join(root, `scripts/fixtures/rewards/ritual-uniques-${n}.png`)));
  const [w, h] = [pic.w + 16, pic.h + 16];
  const wide = Buffer.alloc(w * h * 4, 10);
  for (let y = 0; y < pic.h; y++) pic.bgra.copy(wide, ((y + 8) * w + 8) * 4, y * pic.w * 4, (y + 1) * pic.w * 4);
  same(findInGrid(wide, w, h, { x: 8, y: 8, cell: pic.w / 12, cols: 12, rows: 10 }, real).map((h) => h.name), want, `foto real ${n} inteira: os Omens, e nada nos pedaços dos únicos`);
}

// Set-aside rewards that cannot be paid for lose their colour and get darker.
const dull = Buffer.from(shot.bgra);
for (let i = 0; i < dull.length; i += 4) dull[i] = dull[i + 1] = dull[i + 2] = 0.6 * (0.114 * dull[i] + 0.587 * dull[i + 1] + 0.299 * dull[i + 2]);
same(findInGrid(dull, shot.w, shot.h, { x: 10, y: 10, cell: 105.4, cols: 2, rows: 5 }, real).map((h) => h.name), found.map((h) => h.name), 'foto sem cor: os mesmos três Omens');

// Pieces of uniques look like orbs, runes and idols: only what the Ritual sells is compared.
const sold = ninja.filter(([, rel]) => /^icons\/ninja\/(ritual|currency|idols)-/.test(rel));
{
  const { findIconsOffThread, stopIconWorker } = require(path.join(dir, 'icon-search.cjs'));
  // Items drawn as the game does in the free column of the real capture, 3 pixels off as a title can be.
  const withMore = (...names) => {
    const more = Buffer.from(shot.bgra);
    names.forEach((name, r) => {
      const icon = decodePng(fs.readFileSync(path.join(pub, Object.fromEntries(ninja)[name])));
      const [x0, y0] = [Math.round(10 + 0.975 * 105.4) + 3, Math.round(10 + (r + 0.005) * 105.4)];
      for (let y = 0; y < 101; y++)
        for (let x = 0; x < 101; x++) {
          const i = (((y * icon.h) / 101 | 0) * icon.w + ((x * icon.w) / 101 | 0)) * 4;
          const a = icon.bgra[i + 3] / 255;
          for (let c = 0; c < 3; c++) more[((y0 + y) * shot.w + x0 + x) * 4 + c] = icon.bgra[i + c] * a + [40, 4, 4][c] * (1 - a);
        }
    });
    return more;
  };
  const search = (bitmap) => findIconsOffThread({ bitmap, imgW: shot.w, imgH: shot.h, grid: { x: 10, y: 10, cell: 105.4, cols: 2, rows: 5 }, rendererDir: pub, log: () => undefined });
  const r = await search(withMore('divine orb', 'idol of eeshta', 'warding rune of hollowing'));
  ok(r.templates > 100 && r.templates <= sold.length, `só os itens do Ritual são comparados: ${r.templates} de ${ninja.length}`);
  same(r.items.map((h) => [h.name, h.cat]), found.map((h) => [h.name, 'ritual']), 'moeda, ídolo e runa ao lado dos Omens da foto real: só os Omens ganham nome');
  const set = withMore('idol of alira', "lesser jeweller's orb");
  for (let i = 0; i < set.length; i += 4) set[i] = set[i + 1] = set[i + 2] = 0.6 * (0.114 * set[i] + 0.587 * set[i + 1] + 0.299 * set[i + 2]);
  same((await search(set)).items.map((h) => h.name), found.map((h) => h.name), 'sem cor, ídolo e moeda ficam sem nome em vez de virar um Omen');
  stopIconWorker();
}
// 113 uniques drawn on the slot, in colour and in grey: no piece of them gets a wrong name.
{
  const templates = sold.flatMap(([name, rel]) => {
    const png = decodePng(fs.readFileSync(path.join(pub, rel)));
    const f = png && iconFeature(png.bgra, png.w, png.h);
    return f ? [{ name, cat: rel.slice(12).split('-')[0], ...f }] : [];
  });
  const sheet = decodePng(fs.readFileSync(path.join(root, 'scripts/fixtures/rewards/unique-art.png')));
  const named = (grey) =>
    JSON.parse(fs.readFileSync(path.join(root, 'scripts/fixtures/rewards/unique-art.json'), 'utf8')).flatMap(([unique, sx, sy, cols, rows]) => {
      const [w, h] = [cols * 28 + 8, rows * 28 + 8];
      const px = Buffer.alloc(w * h * 4, 10);
      for (let y = 0; y < rows * 28; y++)
        for (let x = 0; x < cols * 28; x++) {
          const i = ((sy + (y >> 1)) * sheet.w + sx + (x >> 1)) * 4;
          const a = sheet.bgra[i + 3] / 255;
          const over = [40, 4, 4].map((b, c) => sheet.bgra[i + c] * a + b * (1 - a));
          px.set(grey ? over.map(() => 0.114 * over[0] + 0.587 * over[1] + 0.299 * over[2]) : over, ((y + 4) * w + x + 4) * 4);
        }
      return findInGrid(px, w, h, { x: 4, y: 4, cell: 28, cols, rows }, templates).map((hit) => `${unique}: ${hit.cat} ${hit.name} ${hit.score}`);
    });
  same(named(false), [], 'pedaços de únicos: nenhum nome errado');
  same(named(true).filter((n) => !/: ritual /.test(n)), [], 'pedaços de únicos sem cor: nenhuma moeda e nenhum ídolo');
}
// A weak match leaves the cell free for the unique that may be there.
{
  const blend = (k) => { const b = scene(); paste(b, (x, y) => shapes['divine orb'](x, y).map((v, i) => v * (1 - k) + shapes['chaos orb'](x, y)[i] * k), 68, 58, 48); return findInGrid(b, W, H, cells, [templates[0]])[0]?.score ?? 0; };
  const scores = Array.from({ length: 21 }, (_, i) => blend(i / 20));
  ok(scores[0] > 0.95 && scores.every((s) => s === 0 || s >= 0.83), `nota mínima do omen: ${Math.min(...scores.filter(Boolean))}`);
}

// --- the search runs in a worker thread with the icons decoded there ---
const workerIcons = Object.entries(shapes).map(([name, fn]) => ({ name, cat: 'ritual', png: new Uint8Array(encodePng(makeIcon(fn), ICON, ICON)) }));
const worker = new Worker(path.join(dir, 'icon-worker.cjs'));
const askWorker = (msg) => new Promise((resolve) => {
  worker.once('message', resolve);
  const bgra = new Uint8Array(msg.bitmap).buffer;
  worker.postMessage({ ...msg, bitmap: undefined, bgra }, [bgra]);
});
const w1 = await askWorker({ id: 1, bitmap: img, imgW: W, imgH: H, grid: cells, icons: workerIcons });
same(w1.templates, 3, 'worker: três moldes');
same(w1.items, hits, 'worker: mesmo resultado da busca direta');
const w2 = await askWorker({ id: 2, bitmap: scene(), imgW: W, imgH: H, grid: cells, icons: null });
same([w2.id, w2.items, w2.templates], [2, [], 3], 'worker: moldes guardados entre leituras');
worker.postMessage({ id: 3, icons: workerIcons });
same((await new Promise((res) => worker.once('message', res))).templates, 3, 'worker: só preparar os moldes, sem foto');
await worker.terminate();

// --- OCR temp folder: leftovers of a killed app are removed ---
const { clearLeftovers } = require(path.join(dir, 'ocr.cjs'));
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-ocr-test-'));
fs.mkdirSync(path.join(tmpRoot, 'scan-old'));
fs.writeFileSync(path.join(tmpRoot, 'scan-old', 'screen.png'), 'x');
fs.writeFileSync(path.join(tmpRoot, 'scan-1.png'), 'x');
const other = `scan-${process.ppid}-abc`;
fs.mkdirSync(path.join(tmpRoot, other));
fs.mkdirSync(path.join(tmpRoot, 'scan-99999999-abc'));
fs.mkdirSync(path.join(tmpRoot, `scan-${process.pid}-abc`));
await clearLeftovers(tmpRoot);
same(fs.readdirSync(tmpRoot), [other], 'sobras de leitura apagadas; a pasta de outra cópia aberta do app fica');
fs.rmSync(tmpRoot, { recursive: true, force: true });

// --- the reader itself: two readings with the same helper (Windows only) ---
if (process.platform === 'win32') {
  const { recognize, startOcr, stopOcr } = require(path.join(dir, 'ocr.cjs'));
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-ocr-live-'));
  same((await recognize(Buffer.alloc(8), 10, 10, 'en', work)).error, 'no-image', 'ocr: tamanho que não bate com a imagem');
  // On a busy machine, opening the reader for the first time may pass the app's own limit: like a second press of the key, ask again.
  let first = await recognize(shot.bgra, shot.w, shot.h, 'en', work);
  for (let tries = 0; tries < 3 && first.error === 'timeout'; tries++) first = await recognize(shot.bgra, shot.w, shot.h, 'en', work);
  const pid = startOcr(work).child?.pid;
  const second = await recognize(shot.bgra, shot.w, shot.h, 'en', work);
  if (first.error === 'no-engine') console.log('(sem leitor de texto do Windows: leitura pulada)');
  else ok(first.ok && second.ok, `ocr: duas leituras seguidas (${first.error || ''} ${second.error || ''})`);
  same(startOcr(work).child?.pid, pid, 'ocr: o mesmo leitor continua aberto');
  same(fs.readdirSync(startOcr(work).dir), ['ocr.ps1'], 'ocr: foto apagada depois de lida');
  fs.rmSync(startOcr(work).dir, { recursive: true, force: true });
  same((await recognize(shot.bgra, shot.w, shot.h, 'en', work)).error, first.error, 'ocr: pasta temporária apagada com o app aberto');
  const waiting = recognize(shot.bgra, shot.w, shot.h, 'en', work);
  stopOcr();
  same((await waiting).ok, false, 'ocr: parar no meio responde em vez de travar');
  same(fs.readdirSync(path.join(work, 'guia-do-exilado-ocr')), [], 'ocr: pasta apagada ao parar');
  fs.rmSync(work, { recursive: true, force: true });
}

// --- GGG rules in the code: one capture per key press, no timer reading the screen ---
const src = Object.fromEntries(fs.readdirSync(dir).map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]));
for (const [f, text] of Object.entries(src)) {
  // well-copy.cjs only waits for the clipboard, and never sees the screen.
  if (f === 'well-copy.cjs') ok(!/captureGame|desktopCapturer|recognize/.test(text), `${f}: não lê a tela`);
  else ok(!/setInterval\s*\(/.test(text), `${f}: nada de leitura repetida`);
}
same(Object.keys(src).filter((f) => /desktopCapturer\.getSources/.test(src[f])), ['rewards-scan.cjs'], 'captura só num lugar');
ok(!/\b(keybd_event|sendInput|SendInput|sendItemCopy|mouse_event)\b/.test(Object.values(src).join('\n')), 'nenhuma tecla ou clique direto daqui');
same(Object.keys(src).filter((f) => /\bcopyItem\w*\(/.test(src[f])), ['well-copy.cjs'], 'a única tecla mandada é a cópia do item, num lugar só');
ok((src['rewards-scan.cjs'].match(/copyWellItem\(/g) || []).length === 1, 'uma cópia por aperto');
ok(/if \(!foregroundInfo\(\)\.poeFocused\) return/.test(src['rewards-scan.cjs']), 'só com o jogo em foco');
const hotkeys = fs.readFileSync(path.join(root, 'main/src/shortcuts/hotkeys.cjs'), 'utf8');
ok(/if \(rewardsScan\.rewardsScanOn\(\) && hk\.rewardsScan\) \{\s*bindFn\(hk\.rewardsScan/.test(hotkeys), 'tecla só registrada com a opção ligada');
ok(/rewardsScan\.scanOnce\(\), \{ fakesRelease: true \}\)/.test(hotkeys), 'segurar a tecla não manda outra cópia');
ok(hotkeys.indexOf('rewardsScan.stopRewardsScan()') < hotkeys.indexOf('if (!shared.hotkeysActive)'), 'desligar encerra o leitor na hora, mesmo com o jogo fora de foco');
const cfgSrc = fs.readFileSync(path.join(root, 'renderer/src/web/background/config.service.ts'), 'utf8');
ok(/rewardsScan: 'F9' \}/.test(cfgSrc), 'F9 por padrão');
ok(/rewardsScan: \{ enabled: true,/.test(cfgSrc), 'ligada por padrão');
const ipcSrc = fs.readFileSync(path.join(root, 'main/src/app/ipc.cjs'), 'utf8');
ok(/const switched = \[[^\]]*'rewardsScan'/.test(ipcSrc), 'ligar ou desligar registra as teclas de novo na hora');
ok(!/-EncodedCommand/.test(src['ocr.cjs']), 'sem comando codificado (o caminho da imagem vai por variável de ambiente)');
ok(/mkdtemp\(/.test(src['ocr.cjs']) && /clearLeftovers\(root\)/.test(src['ocr.cjs']), 'OCR em pasta própria, sobras apagadas antes');
ok(!/icon-match\.cjs|findInGrid\(|nativeImage/.test(src['rewards-scan.cjs']), 'busca de ícones fora da thread principal');
ok(!/require\('electron'\)/.test(src['icon-worker.cjs'] + src['icon-match.cjs'] + src['icon-png.cjs']), 'worker sem Electron');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
ok(pkg.build.files.includes('main/src/**'), 'worker vai no app empacotado');
ok(pkg.build.asarUnpack.includes('main/src/rewards-scan/{icon-match,icon-png,icon-worker}.cjs'), 'worker fora do app.asar');
ok(/app\.asar\.unpacked/.test(src['icon-search.cjs']), 'worker carregado da pasta desempacotada');
const mainSrc = fs.readFileSync(path.join(root, 'main/src/main.cjs'), 'utf8');
ok(/will-quit[\s\S]*rewardsScan\.stopRewardsScan\(\)/.test(mainSrc), 'worker encerrado ao sair');

// --- progress pill: shown before the picture, above the part that is read ---
const prog = rewardsPayload({ kind: 'progress', step: 'read' });
same([prog.kind, prog.step, prog.lines, prog.items], ['progress', 'read', [], []], 'pílula: passo sem dados da tela');
same(rewardsPayload({ error: 'capture' }).kind, 'error', 'erro por padrão');
const scanFn = src['rewards-scan.cjs'].slice(src['rewards-scan.cjs'].indexOf('async function scanOnce'));
// After the busy check (which only updates a pill already on screen).
const reading = scanFn.slice(scanFn.indexOf('busy = true;'));
const capAt = reading.indexOf('await captureGame()');
const pillAt = reading.indexOf('await pill;');
const paintAt = reading.indexOf('await rewardsWindow.whenPainted()');
ok(/const pill = showStep\('read'\);\s*if \(pageReady\) \{\s*await pill;/.test(reading) && paintAt > pillAt && capAt > paintAt, 'pílula na tela (e resultado antigo fora) antes da foto');
ok(!/toPNG\(/.test(src['rewards-scan.cjs']), 'nada de PNG no caminho da leitura');
ok(/readText\(img, region, \{ zoom: namesZoom\(imgH\) \}\)/.test(src['rewards-scan.cjs']) && /\.resize\(\{ width, height, quality: 'best' \}\)/.test(src['rewards-scan.cjs']), 'Remnant: a segunda leitura usa a foto ampliada');
ok(/toPicture\(l, region, zoom\)/.test(src['rewards-scan.cjs']) && /titled: first\.titled/.test(src['rewards-scan.cjs']), 'Remnant: a segunda leitura volta para o lugar certo e sabe do título');
ok(/setTimeout\(\(\) => state\.onPainted/.test(src['rewards-window.cjs']), 'tela presa não segura a leitura');
ok(/'rscan:close', \(\) => \{\s*if \(!busy\)/.test(src['rewards-scan.cjs']), 'fechar não esconde a leitura em andamento');
ok(/catch \(err\) \{[\s\S]*error: 'failed'/.test(scanFn), 'erro inesperado mostra o motivo');

console.log(errors ? `${errors} erro(s) em ${checked} conferências` : `ok: ${checked} conferências`);
// Not process.exit(): right after a worker thread, Node sometimes never ends (3 in 60 runs).
process.exitCode = errors ? 1 : 0;
