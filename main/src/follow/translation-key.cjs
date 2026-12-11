'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const KEY_FILE = 'follow-translation-key.bin';
const validKey = (key) => /^sk-[a-zA-Z0-9_-]{8,509}$/.test(key);

function readEncrypted(file) {
  if (!file) return null;
  try {
    return fs.readFileSync(file);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
    return null;
  }
}

function removeEncrypted(file) {
  if (!file) return;
  fs.rmSync(file + '.tmp', { force: true });
  fs.rmSync(file, { force: true });
}

function translationKeyStore(folder, safeStorage, legacyFolder) {
  const file = folder && path.join(folder, KEY_FILE);
  const legacyFile = legacyFolder && path.join(legacyFolder, KEY_FILE);
  const canEncrypt = () =>
    safeStorage.isEncryptionAvailable() && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text');

  function writeEncrypted(encrypted) {
    fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
    const temp = file + '.tmp';
    fs.rmSync(temp, { force: true });
    try {
      fs.writeFileSync(temp, encrypted, { mode: 0o600, flag: 'wx' });
      fs.renameSync(temp, file);
    } finally {
      fs.rmSync(temp, { force: true });
    }
  }

  function read() {
    try {
      if (!file || !canEncrypt()) return '';
      const local = readEncrypted(file);
      const encrypted = local ?? readEncrypted(legacyFile);
      if (!encrypted) {
        if (legacyFile && legacyFile !== file) fs.rmSync(legacyFile + '.tmp', { force: true });
        return '';
      }
      const key = safeStorage.decryptString(encrypted);
      if (!validKey(key)) return '';
      // Older builds used the roaming profile. Move the encrypted blob before the key can be used.
      if (!local) writeEncrypted(encrypted);
      if (legacyFile !== file) removeEncrypted(legacyFile);
      return key;
    } catch {
      return '';
    }
  }

  function write(value) {
    if (typeof value !== 'string') throw new Error('Invalid OpenAI key');
    const key = value.trim();
    if (!key) {
      removeEncrypted(legacyFile);
      removeEncrypted(file);
      return false;
    }
    if (!file || !validKey(key) || !canEncrypt()) throw new Error('Cannot save OpenAI key');
    writeEncrypted(safeStorage.encryptString(key));
    if (legacyFile !== file) removeEncrypted(legacyFile);
    return true;
  }

  function migrateLegacy() {
    if (legacyFile && legacyFile !== file && (fs.existsSync(legacyFile) || fs.existsSync(legacyFile + '.tmp'))) read();
  }

  return { read, write, migrateLegacy };
}

function appTranslationKeyStore() {
  const { app, safeStorage } = require('electron');
  const userData = app.getPath('userData');
  if (process.platform !== 'win32') return translationKeyStore(userData, safeStorage);

  // Electron's userData can roam on Windows. Keep separate local vaults for distinct userData profiles.
  const localAppData = process.env.LOCALAPPDATA ?? '';
  const profile = createHash('sha256').update(path.resolve(userData).toLowerCase()).digest('hex');
  const folder = /^[a-z]:[\\/]/i.test(localAppData)
    ? path.join(localAppData, 'Guia do Exilado', 'credentials', profile)
    : null;
  return translationKeyStore(folder, safeStorage, userData);
}

Object.assign(exports, { translationKeyStore, appTranslationKeyStore });
