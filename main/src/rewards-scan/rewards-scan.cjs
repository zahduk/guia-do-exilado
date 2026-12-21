'use strict';
// Experimental (experimental.json): one key press = one picture of the game window, read once and only shown to the player.
// No click, no key sent, no timer reading the screen again.
const fs = require('node:fs');
const path = require('node:path');
const { app, desktopCapturer, ipcMain, screen } = require('electron');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { RENDERER_DIR } = require('../app/constants.cjs');
const { foregroundInfo, gameClientRect } = require('../app/win32.cjs');
const { experimental, rewardsScanAvailable } = require('./experimental.cjs');
const { recognize } = require('./ocr.cjs');
const { findIconsOffThread, stopIconWorker } = require('./icon-search.cjs');
const { classifyScreen, ritualRegion, cellSizes, rewardsPayload } = require('./scan-parse.cjs');
const rewardsWindow = require('./rewards-window.cjs');

// The hidden overlay needs a frame to leave the screen before the picture.
const HIDE_SETTLE_MS = 60;
const KEEP_CAPTURES = 5;

let busy = false;
let step = 'read';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Physical pixels of the game's inside, cut from a picture of its screen.
async function captureGame() {
  const px = gameClientRect();
  if (!px) return null;
  const dip = screen.screenToDipRect(null, px);
  const display = screen.getDisplayMatching(dip);
  const sf = display.scaleFactor || 1;
  const size = { width: Math.round(display.bounds.width * sf), height: Math.round(display.bounds.height * sf) };
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size, fetchWindowIcons: false });
  const src = sources.find((s) => String(s.display_id) === String(display.id)) || (sources.length === 1 ? sources[0] : null);
  if (!src || src.thumbnail.isEmpty()) return null;
  const full = src.thumbnail.getSize();
  const k = full.width / display.bounds.width;
  const x = Math.max(0, Math.round((dip.x - display.bounds.x) * k));
  const y = Math.max(0, Math.round((dip.y - display.bounds.y) * k));
  const rect = { x, y, width: Math.min(full.width - x, Math.round(dip.width * k)), height: Math.min(full.height - y, Math.round(dip.height * k)) };
  if (rect.width < 100 || rect.height < 100) return null;
  return src.thumbnail.crop(rect);
}

async function ritualItems(img, imgW, imgH, header) {
  const grid = experimental().ritualGrid;
  try {
    const found = await findIconsOffThread({
      bitmap: img.toBitmap(),
      imgW,
      imgH,
      region: ritualRegion(header, imgW, imgH, grid),
      cellSizes: cellSizes(imgH, grid),
      rendererDir: RENDERER_DIR,
      log: dlog,
    });
    return found.items;
  } catch (err) {
    dlog('recompensas: ícones não lidos', { msg: err.message });
    return [];
  }
}

function saveCapture(png, result) {
  try {
    const dir = path.join(app.getPath('userData'), 'rewards-scan');
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    fs.writeFileSync(path.join(dir, `scan-${stamp}.png`), png);
    fs.writeFileSync(path.join(dir, `scan-${stamp}.json`), JSON.stringify(result));
    const old = fs.readdirSync(dir).filter((f) => /^scan-.*\.(png|json)$/.test(f)).sort().reverse().slice(KEEP_CAPTURES * 2);
    for (const f of old) fs.rmSync(path.join(dir, f), { force: true });
  } catch (err) {
    dlog('recompensas: captura não salva', { msg: err.message });
  }
}

function showStep(next) {
  step = next;
  return rewardsWindow.showRewards(rewardsPayload({ kind: 'progress', step }));
}

async function scanOnce() {
  if (busy) {
    // Only when the pill is already up: never shown while the picture is being taken.
    if (rewardsWindow.isRewardsOpen()) void rewardsWindow.showRewards(rewardsPayload({ kind: 'progress', step, busy: true }));
    return dlog('recompensas: tecla ignorada', { motivo: 'lendo' });
  }
  if (!foregroundInfo().poeFocused) return dlog('recompensas: tecla ignorada', { motivo: 'jogo sem foco' });
  busy = true;
  const t0 = Date.now();
  try {
    rewardsWindow.hideRewards();
    const warm = rewardsWindow.warmRewards();
    await sleep(HIDE_SETTLE_MS);
    const img = await captureGame();
    await warm;
    if (!img) {
      await rewardsWindow.showRewards(rewardsPayload({ error: 'capture' }));
      return dlog('recompensas: captura falhou');
    }
    await showStep('read');
    const { width: imgW, height: imgH } = img.getSize();
    const png = img.toPNG();
    const lang = shared.config?.ui?.gameNames === 'pt' ? 'pt' : 'en';
    const ocr = await recognize(png, lang, app.getPath('temp'));
    const screenKind = ocr.ok ? classifyScreen(ocr.lines) : { kind: 'error', header: null };
    if (screenKind.kind === 'ritual') await showStep('items');
    const items = screenKind.kind === 'ritual' ? await ritualItems(img, imgW, imgH, screenKind.header) : [];
    const payload = rewardsPayload({ kind: screenKind.kind, error: ocr.ok ? '' : ocr.error, imgW, imgH, lines: ocr.lines, items });
    if (experimental().saveCaptures) saveCapture(png, payload);
    await rewardsWindow.showRewards(payload);
    dlog('recompensas: leitura', { tipo: payload.kind, linhas: ocr.lines.length, itens: items.length, ms: Date.now() - t0, erro: payload.error || '-' });
  } catch (err) {
    dlog('recompensas: erro', { msg: err.message });
    await rewardsWindow.showRewards(rewardsPayload({ error: 'failed' })).catch(() => undefined);
  } finally {
    busy = false;
  }
}

function registerRewardsIpc() {
  ipcMain.handle('rscan:available', () => rewardsScanAvailable());
  // The page closes its own error pill after a few seconds; a reading in progress keeps the window.
  ipcMain.on('rscan:close', () => {
    if (!busy) rewardsWindow.hideRewards();
  });
}

// Read by hotkeys.cjs: no file, no key.
const rewardsScanOn = () => rewardsScanAvailable() && shared.config?.rewardsScan?.enabled !== false;

module.exports = { scanOnce, registerRewardsIpc, rewardsScanOn, stopRewardsScan: stopIconWorker };
