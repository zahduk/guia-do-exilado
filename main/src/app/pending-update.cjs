'use strict';
// The installer downloaded ahead of time. It only runs with the author's signature, checked again right before running.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const NOTE = 'pending.json';

// The version is part of what is signed: an old signed installer cannot be passed off as a new one.
const signedText = (version, sha256) => `guia-do-exilado instalador\n${version}\n${String(sha256).toLowerCase()}`;

function isSigned(version, sha256, signature, publicKey) {
  try {
    return crypto.verify(null, Buffer.from(signedText(version, sha256)), publicKey, Buffer.from(String(signature), 'base64'));
  } catch {
    return false;
  }
}

class PendingUpdate {
  constructor(dir, publicKey, log) {
    this.dir = dir;
    this.publicKey = publicKey;
    this.log = log;
  }

  // { version, file, sha256, signature, tried, triedAt } or null.
  read() {
    try {
      const note = JSON.parse(fs.readFileSync(path.join(this.dir, NOTE), 'utf8'));
      return note && typeof note.version === 'string' ? note : null;
    } catch {
      return null;
    }
  }

  write(note) {
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(path.join(this.dir, NOTE), JSON.stringify(note));
  }

  clear() {
    try {
      fs.rmSync(this.dir, { recursive: true, force: true });
    } catch (err) {
      this.log('update: pasta não apagada', String(err.message || err));
    }
  }

  // A failed version keeps its note, so it is not downloaded again by itself.
  giveUp(note) {
    this.clear();
    this.write({ version: note.version, tried: true });
  }

  // Windows does not let the file of a running program be opened for writing.
  isRunning(note) {
    try {
      fs.closeSync(fs.openSync(this.path(note.file), 'r+'));
      return false;
    } catch (err) {
      return err.code !== 'ENOENT';
    }
  }

  path(file) {
    return path.join(this.dir, path.basename(String(file)));
  }

  // Full path of the installer of `version`, or null when it is missing, changed or not signed.
  installer(version) {
    const note = this.read();
    if (!note || note.version !== version || !note.file) return null;
    const file = this.path(note.file);
    try {
      const sha256 = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
      if (isSigned(version, sha256, note.signature, this.publicKey)) return file;
      this.log('update: instalador não confere', note.version);
    } catch (err) {
      this.log('update: instalador não lido', String(err.message || err));
    }
    return null;
  }
}

module.exports = { PendingUpdate, isSigned, signedText };
