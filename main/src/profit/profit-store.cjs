'use strict';
// Local persistence for Profit state and finished session snapshots (last 40 sessions in userData/profit-sessoes/).

const fs = require('node:fs');
const path = require('node:path');
const { app } = require('electron');

const MAX_SESSIONS = 40;
const ID_RE = /^\d{10,15}$/;

const sessionsDir = () => path.join(app.getPath('userData'), 'profit-sessoes');
const stateFile = () => path.join(app.getPath('userData'), 'profit-state.json');

function sessionFile(id) {
  const s = String(id || '');
  return ID_RE.test(s) ? path.join(sessionsDir(), `${s}.json`) : null;
}

function writeAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data), 'utf8');
  fs.renameSync(tmp, file);
}

function readState() {
  try {
    return JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
  } catch {
    return null;
  }
}

function writeState(data) {
  if (!data || typeof data !== 'object') return false;
  try {
    writeAtomic(stateFile(), data);
    return true;
  } catch {
    return false;
  }
}

function saveSession(id, data) {
  const f = sessionFile(id);
  if (!f || !data || typeof data !== 'object') return false;
  try {
    writeAtomic(f, data);
    const all = fs
      .readdirSync(sessionsDir())
      .filter((n) => /^\d+\.json$/.test(n))
      .sort((a, b) => Number(b.split('.')[0]) - Number(a.split('.')[0]));
    for (const old of all.slice(MAX_SESSIONS)) fs.rmSync(path.join(sessionsDir(), old), { force: true });
    return true;
  } catch {
    return false;
  }
}

function loadSession(id) {
  const f = sessionFile(id);
  if (!f) return null;
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return null;
  }
}

function deleteSession(id) {
  const f = sessionFile(id);
  if (!f) return false;
  try {
    fs.rmSync(f, { force: true });
    return true;
  } catch {
    return false;
  }
}

module.exports = { readState, writeState, saveSession, loadSession, deleteSession };
