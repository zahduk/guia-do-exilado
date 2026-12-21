// Usage: npm run test:rewards-scan (experimental Ritual / Well of Souls reading: switch file, OCR answer, screen type, icon search, GGG rules)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { Worker } from 'node:worker_threads';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..');
const dir = path.join(root, 'main/src/rewards-scan');
const { readExperimental } = require(path.join(dir, 'experimental.cjs'));
const { parseOcrOutput } = require(path.join(dir, 'ocr.cjs'));
const { classifyScreen, ritualRegion, cellSizes, rewardsPayload } = require(path.join(dir, 'scan-parse.cjs'));
const { findIcons, iconFeature, keepBest } = require(path.join(dir, 'icon-match.cjs'));

let errors = 0;
let checked = 0;
const ok = (cond, msg) => {
  checked++;
  if (!cond && ++errors <= 30) console.log('ERRO: ' + msg);
};
const same = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);

// --- experimental.json: off unless it says exactly true ---
const fakeFs = (text, size = text?.length ?? 0) => ({
  statSync: () => {
    if (text === null) throw new Error('ENOENT');
    return { isFile: () => true, size };
  },
  readFileSync: () => text,
});
same(readExperimental('x', fakeFs(null)).rewardsScan, false, 'sem arquivo: desligado');
same(readExperimental('x', fakeFs('{"rewardsScan": true}')).rewardsScan, true, 'arquivo com true: ligado');
same(readExperimental('x', fakeFs('\uFEFF{"rewardsScan": true}')).rewardsScan, true, 'arquivo com BOM do Bloco de Notas');
same(readExperimental('x', fakeFs('{"rewardsScan": "true"}')).rewardsScan, false, 'texto "true" não liga');
same(readExperimental('x', fakeFs('{"rewardsScan": true}', 10_000)).rewardsScan, false, 'arquivo grande demais');
same(readExperimental('x', fakeFs('not json')).rewardsScan, false, 'arquivo quebrado');
same(readExperimental('x', fakeFs('[true]')).rewardsScan, false, 'lista não vale');
same(readExperimental('x', fakeFs('{"rewardsScan":true,"ritualGrid":{"cellFrac":0.04,"top":2,"left":"x"}}')).ritualGrid, { cellFrac: 0.04 }, 'grade: só números entre 0 e 1');

// --- OCR helper answer ---
const good = parseOcrOutput('{"lang":"en-US","lines":[{"t":" +92 to maximum Life ","x":10.4,"y":-3,"w":100,"h":20},{"t":""},{"x":1}]}');
same(good.ok, true, 'ocr: resposta boa');
same(good.lines, [{ t: '+92 to maximum Life', x: 10, y: 0, w: 100, h: 20 }], 'ocr: linhas limpas');
same(parseOcrOutput('{"lines":{"t":"Only","x":1,"y":2,"w":3,"h":4}}').lines.length, 1, 'ocr: uma linha só (PowerShell não faz lista)');
same(parseOcrOutput('{"error":"no-engine"}').error, 'no-engine', 'ocr: sem idioma instalado');
same(parseOcrOutput('garbage').ok, false, 'ocr: resposta quebrada');
same(parseOcrOutput(JSON.stringify({ lines: Array.from({ length: 900 }, () => ({ t: 'x'.repeat(999), x: 0, y: 0, w: 1, h: 1 })) })).lines.length, 400, 'ocr: limite de linhas');

// --- which panel ---
same(classifyScreen([{ t: 'Choose a Modifier', x: 0, y: 0, w: 1, h: 1 }]).kind, 'text', 'sem cabeçalho do Ritual: texto');
const rit = classifyScreen([
  { t: 'Tribute: 1,240', x: 500, y: 300, w: 100, h: 20 },
  { t: 'Favours', x: 520, y: 120, w: 140, h: 30 },
]);
same(rit.kind, 'ritual', 'cabeçalho do Ritual');
same(rit.header.t, 'Favours', 'o cabeçalho mais alto vale');
const reg = ritualRegion(rit.header, 1920, 1080, null);
ok(reg.y > rit.header.y && reg.x < 590 && reg.x + reg.w > 590, 'área do Ritual abaixo do cabeçalho');
same(ritualRegion(null, 1000, 1000, { top: 0.2, height: 0.5, left: 0.1, width: 0.3 }), { x: 100, y: 200, w: 300, h: 500 }, 'área calibrada');
same(cellSizes(1000, { cellFrac: 0.05 }), [50], 'tamanho de célula calibrado');
same(cellSizes(1000, null).length, 4, 'tamanhos tentados sem calibração');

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
const templates = Object.entries(shapes).map(([name, fn]) => ({ name, cat: 'currency', ...iconFeature(makeIcon(fn), ICON, ICON) }));
ok(templates.every((t) => t.fine && t.coarse), 'molde de cada ícone');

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
paste(img, shapes['divine orb'], 96, 80, 48);
paste(img, shapes['chaos orb'], 241, 130, 48);
const region = { x: 0, y: 0, w: W, h: H };
const t0 = Date.now();
const hits = findIcons(img, W, H, region, [48], templates);
const ms = Date.now() - t0;
const near = (h, x, y) => Math.abs(h.x - x) <= 8 && Math.abs(h.y - y) <= 8;
ok(hits.some((h) => h.name === 'divine orb' && near(h, 96, 80)), `acha o Divine no lugar: ${JSON.stringify(hits)}`);
ok(hits.some((h) => h.name === 'chaos orb' && near(h, 241, 130)), 'acha o Chaos fora do alinhamento');
same(hits.length, 2, 'só os dois itens (fundo vazio não vira item)');
same(findIcons(scene(), W, H, region, [48], templates), [], 'tela vazia: nada');
same(findIcons(img, W, H, { x: 0, y: 0, w: 5, h: 5 }, [48], templates), [], 'área pequena demais');
same(keepBest([{ name: 'a', score: 0.9, x: 0, y: 0, size: 40 }, { name: 'b', score: 0.95, x: 5, y: 5, size: 40 }]).map((h) => h.name), ['b'], 'dois achados no mesmo lugar: fica o melhor');
ok(ms < 3000, `busca rápida (${ms} ms)`);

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
same(Array.from(iconFeature(decodePng(encodePng(solid, ICON, ICON)).bgra, ICON, ICON, false).fine), Array.from(iconFeature(solid, ICON, ICON).fine), 'molde igual ao do Electron (ícone opaco)');

// --- the search runs in a worker thread with the icons decoded there ---
const workerIcons = Object.entries(shapes).map(([name, fn]) => ({ name, cat: 'currency', png: new Uint8Array(encodePng(makeIcon(fn), ICON, ICON)) }));
const worker = new Worker(path.join(dir, 'icon-worker.cjs'));
const askWorker = (msg) => new Promise((resolve) => {
  worker.once('message', resolve);
  const bgra = new Uint8Array(msg.bitmap).buffer;
  worker.postMessage({ ...msg, bitmap: undefined, bgra }, [bgra]);
});
const w1 = await askWorker({ id: 1, bitmap: img, imgW: W, imgH: H, region, cellSizes: [48], icons: workerIcons });
same(w1.templates, 3, 'worker: três moldes');
same(w1.items, hits, 'worker: mesmo resultado da busca direta');
const w2 = await askWorker({ id: 2, bitmap: scene(), imgW: W, imgH: H, region, cellSizes: [48], icons: null });
same([w2.id, w2.items, w2.templates], [2, [], 3], 'worker: moldes guardados entre leituras');
await worker.terminate();

// --- OCR temp folder: leftovers of a killed app are removed ---
const { clearLeftovers } = require(path.join(dir, 'ocr.cjs'));
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-ocr-test-'));
fs.mkdirSync(path.join(tmpRoot, 'scan-old'));
fs.writeFileSync(path.join(tmpRoot, 'scan-old', 'screen.png'), 'x');
fs.writeFileSync(path.join(tmpRoot, 'scan-1.png'), 'x');
await clearLeftovers(tmpRoot);
same(fs.readdirSync(tmpRoot), [], 'sobras de leitura apagadas');
fs.rmSync(tmpRoot, { recursive: true, force: true });

// --- GGG rules in the code: one capture per key press, no timer reading the screen ---
const src = Object.fromEntries(fs.readdirSync(dir).map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]));
for (const [f, text] of Object.entries(src)) ok(!/setInterval\s*\(/.test(text), `${f}: nada de leitura repetida`);
same(Object.keys(src).filter((f) => /desktopCapturer\.getSources/.test(src[f])), ['rewards-scan.cjs'], 'captura só num lugar');
ok(!/\b(keybd_event|sendInput|SendInput|sendItemCopy|mouse_event)\b/.test(Object.values(src).join('\n')), 'nenhuma tecla ou clique mandado ao jogo');
ok(/if \(!foregroundInfo\(\)\.poeFocused\) return/.test(src['rewards-scan.cjs']), 'só com o jogo em foco');
const hotkeys = fs.readFileSync(path.join(root, 'main/src/shortcuts/hotkeys.cjs'), 'utf8');
ok(/if \(rewardsScan\.rewardsScanOn\(\)\) bindFn\(hk\.rewardsScan/.test(hotkeys), 'tecla só registrada com o arquivo experimental');
const cfgSrc = fs.readFileSync(path.join(root, 'renderer/src/web/background/config.service.ts'), 'utf8');
ok(/rewardsScan: ''/.test(cfgSrc), 'tecla vazia por padrão');
ok(!/-EncodedCommand/.test(src['ocr.cjs']), 'sem comando codificado (o caminho da imagem vai por variável de ambiente)');
ok(/mkdtemp\(/.test(src['ocr.cjs']) && /clearLeftovers\(root\)/.test(src['ocr.cjs']), 'OCR em pasta própria, sobras apagadas antes');
ok(!/icon-match\.cjs|findIcons\(|nativeImage/.test(src['rewards-scan.cjs']), 'busca de ícones fora da thread principal');
ok(!/require\('electron'\)/.test(src['icon-worker.cjs'] + src['icon-match.cjs'] + src['icon-png.cjs']), 'worker sem Electron');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
ok(pkg.build.files.includes('main/src/**'), 'worker vai no app empacotado');
ok(pkg.build.asarUnpack.includes('main/src/rewards-scan/{icon-match,icon-png,icon-worker}.cjs'), 'worker fora do app.asar');
ok(/app\.asar\.unpacked/.test(src['icon-search.cjs']), 'worker carregado da pasta desempacotada');
const mainSrc = fs.readFileSync(path.join(root, 'main/src/main.cjs'), 'utf8');
ok(/will-quit[\s\S]*rewardsScan\.stopRewardsScan\(\)/.test(mainSrc), 'worker encerrado ao sair');

// --- progress pill: shown only after the picture, closed by the page only when not reading ---
const prog = rewardsPayload({ kind: 'progress', step: 'read' });
same([prog.kind, prog.step, prog.lines, prog.items], ['progress', 'read', [], []], 'pílula: passo sem dados da tela');
same(rewardsPayload({ error: 'capture' }).kind, 'error', 'erro por padrão');
const scanFn = src['rewards-scan.cjs'].slice(src['rewards-scan.cjs'].indexOf('async function scanOnce'));
// After the busy check (which only updates a pill already on screen).
const reading = scanFn.slice(scanFn.indexOf('busy = true;'));
const capAt = reading.indexOf('await captureGame()');
ok(capAt > 0 && reading.indexOf('rewardsWindow.hideRewards()') < capAt, 'janela escondida antes da foto');
ok(reading.indexOf('showStep(') > capAt && reading.indexOf('showRewards(') > capAt, 'pílula só aparece depois da foto');
ok(/if \(rewardsWindow\.isRewardsOpen\(\)\) void rewardsWindow\.showRewards/.test(scanFn), 'tecla durante a leitura não mostra nada escondido');
ok(/'rscan:close', \(\) => \{\s*if \(!busy\)/.test(src['rewards-scan.cjs']), 'fechar não esconde a leitura em andamento');
ok(/catch \(err\) \{[\s\S]*error: 'failed'/.test(scanFn), 'erro inesperado mostra o motivo');

console.log(errors ? `${errors} erro(s) em ${checked} conferências` : `ok: ${checked} conferências`);
process.exit(errors ? 1 : 0);
