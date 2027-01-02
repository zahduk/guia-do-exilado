'use strict';
// Meu personagem: a PoB2 code, PoB2 paste link, poe.ninja character or PoB2 file of the player's real character, saved as pob-builds/character.xml.
// main never writes config.character: the renderer keeps the profile and the config entry.
const fs = require('node:fs');
const path = require('node:path');
const { app, dialog, ipcMain } = require('electron');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { tr } = require('../app/lang.cjs');
const { replaceOnDisk } = require('../host-files/store.cjs');
const { parseBuildMeta, isPobXml, MAX_POB_BYTES } = require('../pob/pob-build-data.cjs');
const { classifyInput } = require('../follow/import-input.cjs');
const { pobXmlFromText, xmlFromPaste } = require('../follow/import-paste.cjs');
const { readCharacter } = require('../follow/import-ninja.cjs');
const { FollowError } = require('../follow/follow-errors.cjs');
const { CHARACTER_FILE, characterProfile } = require('./character-profile.cjs');
const { activeStageFromPobXml } = require('../follow/pob-follow.cjs');

const FETCH_CODES = new Set(['network', 'blocked', 'not-found']);
// poe.ninja asks apps not to hammer its character pages: one refresh per click, with a gap.
const REFRESH_GAP_MS = 30000;

let importing = false;
let lastRefresh = 0;

function defaultDeps() {
  const net = require('../follow/import-net.cjs');
  const page = require('../follow/page-window.cjs');
  return { fetchText: net.fetchText, pageFetch: page.pageFetch, pageCopy: page.pageCopy, dir: path.join(app.getPath('userData'), 'pob-builds') };
}

function fromMain(e) {
  return Boolean(
    shared.mainWin &&
      !shared.mainWin.isDestroyed() &&
      e.sender === shared.mainWin.webContents &&
      e.senderFrame === shared.mainWin.webContents.mainFrame,
  );
}

const refuse = (code) => ({ ok: false, code });

// Only a real character: PoB2 codes, paste links and poe.ninja characters. Site planners and guides are someone else's build.
async function xmlFor(input, deps) {
  const target = classifyInput(input);
  if (target.error === 'empty') return refuse('empty');
  if (target.error === 'invalid') return refuse('invalid');
  if (target.error) return refuse('not-pob');
  if (target.kind === 'pob-code') {
    try {
      return { ok: true, xml: pobXmlFromText(target.code) };
    } catch {
      return refuse('invalid');
    }
  }
  const ninja = target.kind === 'ninja';
  if (target.kind !== 'paste' && !ninja) return refuse('not-pob');
  try {
    if (ninja) return { ok: true, xml: pobXmlFromText((await readCharacter(target, deps)).code), link: target.url };
    return { ok: true, xml: await xmlFromPaste(target, deps) };
  } catch (err) {
    const code = err instanceof FollowError ? err.code : '';
    // The player closed the site's check, or the character is missing or private there.
    if (ninja && (code === 'cancelled' || code === 'not-found')) return refuse(code);
    return refuse(code && !FETCH_CODES.has(code) ? 'invalid' : 'fetch');
  }
}

// Written beside and renamed: a failed write never leaves half a file for the comparator.
function writeAtomic(dir, xml) {
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, CHARACTER_FILE);
  replaceOnDisk(target, `${target}.${process.pid}.tmp`, xml);
  return target;
}

async function importCharacter(input, deps = defaultDeps()) {
  const got = await xmlFor(String(input ?? ''), deps);
  return got.ok ? saveCharacter(got.xml, deps.dir, got.link) : got;
}

// Update button: the saved poe.ninja link read again.
async function refreshCharacter(link, deps = defaultDeps()) {
  if (classifyInput(link).kind !== 'ninja') return refuse('not-pob');
  if (Date.now() - lastRefresh < REFRESH_GAP_MS) return refuse('wait');
  lastRefresh = Date.now();
  return importCharacter(link, deps);
}

// The file is copied: moving or deleting the player's own file later changes nothing here.
async function importCharacterFile(file, dir = defaultDeps().dir) {
  try {
    const st = await fs.promises.stat(file);
    if (!st.isFile() || st.size > MAX_POB_BYTES) return refuse('file');
    const xml = await fs.promises.readFile(file, 'utf8');
    return isPobXml(xml) ? saveCharacter(xml, dir) : refuse('file');
  } catch (err) {
    dlog('meu personagem: arquivo não lido', { code: err?.code || 'erro' });
    return refuse('file');
  }
}

async function pickCharacterFile() {
  const res = await dialog.showOpenDialog(shared.mainWin, {
    title: tr('Abra o arquivo do seu personagem', 'Open your character file'),
    filters: [{ name: 'Path of Building 2 (XML)', extensions: ['xml'] }],
    properties: ['openFile'],
  });
  return res.canceled || !res.filePaths[0] ? refuse('cancelled') : importCharacterFile(res.filePaths[0]);
}

function savedXml(dir) {
  try {
    return fs.readFileSync(path.join(dir, CHARACTER_FILE), 'utf8');
  } catch {
    return '';
  }
}

// link = the poe.ninja character it came from; changed = not the character that was already saved.
function saveCharacter(xml, dir, link = '') {
  if (!isPobXml(xml) || Buffer.byteLength(xml, 'utf8') > MAX_POB_BYTES) return refuse('invalid');
  const m = parseBuildMeta(xml);
  const meta = { level: m.level > 0 ? m.level : null, className: m.className, ascendancy: m.ascendClassName };
  try {
    const changed = savedXml(dir) !== xml;
    return { ok: true, xmlPath: writeAtomic(dir, xml), meta, link, changed };
  } catch (err) {
    dlog('meu personagem: arquivo não gravado', { code: err?.code || 'erro' });
    return refuse('disk');
  }
}

async function guarded(run) {
  if (importing) return refuse('fetch');
  importing = true;
  try {
    const res = await run();
    // Only the outcome goes to the log: links can carry account names.
    dlog('meu personagem: importação', res.ok ? { ok: true } : { code: res.code });
    return res;
  } catch {
    return refuse('invalid');
  } finally {
    importing = false;
  }
}

// The pasted character as one stage (items, gems, tree) for the My character page; null when its file is gone or unreadable.
async function characterStage(itemSetId = '', treeSetId = '', config = shared.config) {
  const profile = characterProfile(config);
  if (!profile) return null;
  try {
    const st = await fs.promises.stat(profile.xmlPath);
    if (st.size > MAX_POB_BYTES) return null;
    const xml = await fs.promises.readFile(profile.xmlPath, 'utf8');
    return isPobXml(xml) ? activeStageFromPobXml(xml, String(itemSetId || ''), String(treeSetId || '')) : null;
  } catch (err) {
    dlog('meu personagem: leitura falhou', { code: err?.code || 'erro' });
    return null;
  }
}

function registerCharacterIpc() {
  ipcMain.handle('character:import', (e, input) => (fromMain(e) ? guarded(() => importCharacter(input)) : refuse('invalid')));
  ipcMain.handle('character:refresh', (e) => (fromMain(e) ? guarded(() => refreshCharacter(String(shared.config?.character?.sourceUrl || ''))) : refuse('invalid')));
  ipcMain.handle('character:open-file', (e) => (fromMain(e) ? guarded(pickCharacterFile) : refuse('invalid')));
  ipcMain.handle('character:stage', (e, itemSetId, treeSetId) => (fromMain(e) ? characterStage(itemSetId, treeSetId) : null));
}

Object.assign(exports, { registerCharacterIpc, importCharacter, refreshCharacter, importCharacterFile, characterStage });
