'use strict';
// Only this repo's release files; size and GitHub's SHA-256 are checked (no SHA-256 = refused).
const { app, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { tr } = require('./lang.cjs');

const REPO = 'zahduk/guia-do-exilado';
/** Longest wait for the release check, and longest time the installer download may go without receiving any data. */
const CHECK_TIMEOUT_MS = 15000;
const DOWNLOAD_STALL_MS = 60 * 1000;
const HEADERS = { 'User-Agent': 'guia-do-exilado-updater', Accept: 'application/vnd.github+json' };

// Semver-like "1.2.3" or "1.2" with optional "v" and "-pre.release"; anything else (release-2026, nightly) is not a version.
function parseVersion(v) {
  const m = /^v?(\d+)\.(\d+)(?:\.(\d+))?(?:-([0-9a-z.-]+))?(?:\+[0-9a-z.-]+)?$/i.exec(String(v ?? '').trim());
  if (!m) return null;
  return { nums: [m[1], m[2], m[3] || '0'].map(Number), pre: m[4] ? m[4].split('.') : [] };
}

function comparePre(a, b) {
  // No pre-release ranks above any pre-release of the same version (0.9.0-beta < 0.9.0).
  if (!a.length || !b.length) return b.length - a.length;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] === b[i]) continue;
    const na = /^\d+$/.test(a[i]);
    const nb = /^\d+$/.test(b[i]);
    if (na && nb) return Number(a[i]) - Number(b[i]);
    if (na !== nb) return na ? -1 : 1;
    return a[i] < b[i] ? -1 : 1;
  }
  return a.length - b.length;
}

function isNewer(latest, current) {
  const a = parseVersion(latest);
  if (!a) return false;
  const b = parseVersion(current) || { nums: [0, 0, 0], pre: [] };
  for (let i = 0; i < 3; i++) {
    if (a.nums[i] !== b.nums[i]) return a.nums[i] > b.nums[i];
  }
  return comparePre(a.pre, b.pre) > 0;
}

/**
 * Chooses the asset a given platform installs from.
 * Windows keeps the exact historical rule (portable vs. installer EXE); macOS prefers the
 * arch-matched .dmg, then any .dmg, then the arch-matched .zip, then any .zip.
 */
function pickAssetForPlatform(assets, opts = {}) {
  const { platform = process.platform, arch = process.arch, kind = 'installed' } = opts;
  const list = Array.isArray(assets) ? assets : [];
  const name = (a) => String(a?.name || '');
  const isexe = (a) => /\.exe$/i.test(name(a));

  if (platform === 'win32') {
    return list.find((a) => (kind === 'portable' ? /portatil\.exe$/i : /instalador\.exe$/i).test(name(a)));
  }

  if (platform === 'darwin') {
    const archTokens = {
      arm64: /arm64|aarch64/i,
      x64: /x64|x86_64|amd64|intel/i,
    };
    const want = archTokens[String(arch).toLowerCase()] || null;
    const isDmg = (a) => /\.dmg$/i.test(name(a));
    const isZip = (a) => /\.zip$/i.test(name(a));
    const archMatch = (a) => (want ? want.test(name(a)) : true);
    // Arch-matched .dmg -> any .dmg (e.g. universal) -> arch-matched .zip -> any .zip.
    return (
      list.find((a) => isDmg(a) && archMatch(a)) ||
      list.find((a) => isDmg(a)) ||
      list.find((a) => isZip(a) && archMatch(a)) ||
      list.find((a) => isZip(a))
    );
  }

  // Anything else (linux, ...) keeps the historical Windows rule so behavior never changes silently.
  return list.find((a) => isexe(a) && (kind === 'portable' ? /portatil\.exe$/i : /instalador\.exe$/i).test(name(a)));
}

class Updater {
  constructor(emit, log) {
    this.emit = emit;
    this.log = log || (() => {});
    this.current = process.env.GDE_FAKE_VERSION || app.getVersion();
    this.portableFile = process.env.PORTABLE_EXECUTABLE_FILE || null;
    this.kind = !app.isPackaged ? 'dev' : this.portableFile ? 'portable' : 'installed';
    this.status = { state: 'idle', current: this.current, kind: this.kind };
    this.release = null;
    this.busy = false;
  }

  set(patch) {
    this.status = { ...this.status, ...patch };
    this.emit(this.status);
  }

  async check() {
    if (this.busy) return this.status;
    this.set({ state: 'checking', error: undefined });
    try {
      const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: HEADERS, signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) });
      if (res.status === 404) {
        this.set({ state: 'none', checkedAt: Date.now() });
        return this.status;
      }
      if (!res.ok) throw new Error(tr('GitHub respondeu ', 'GitHub replied ') + res.status);
      const rel = await res.json();
      this.release = rel;
      const latest = String(rel.tag_name || '').replace(/^v/i, '');
      const available = isNewer(latest, this.current);
      this.set({
        state: available ? 'available' : 'none',
        latest,
        url: rel.html_url,
        notes: String(rel.body || '').slice(0, 4000),
        checkedAt: Date.now(),
      });
      this.log('update check', { current: this.current, latest, available });
    } catch (err) {
      this.set({ state: 'error', error: String(err.message || err) });
      this.log('update erro', String(err.message || err));
    }
    return this.status;
  }

  pickAsset() {
    return pickAssetForPlatform(this.release?.assets || [], { kind: this.kind });
  }

  async download(asset, dest) {
    const url = new URL(asset.browser_download_url);
    if (url.hostname !== 'github.com') throw new Error(tr('Endereço de download inesperado', 'Unexpected download address'));
    // Aborts only a stalled download (no data for a while): a slow connection that keeps progressing is not cut.
    const ctl = new AbortController();
    let stall = setTimeout(() => ctl.abort(), DOWNLOAD_STALL_MS);
    const alive = () => {
      clearTimeout(stall);
      stall = setTimeout(() => ctl.abort(), DOWNLOAD_STALL_MS);
    };
    let res;
    try {
      res = await fetch(url, { headers: { 'User-Agent': HEADERS['User-Agent'] }, redirect: 'follow', signal: ctl.signal });
    } catch (err) {
      clearTimeout(stall);
      throw err;
    }
    if (!res.ok || !res.body) {
      clearTimeout(stall);
      throw new Error(tr('Falha no download (', 'Download failed (') + res.status + ')');
    }
    const total = Number(res.headers.get('content-length')) || asset.size || 0;
    const tmp = dest + '.part';
    const hash = crypto.createHash('sha256');
    let done = 0;
    let lastEmit = 0;
    const meter = new Transform({
      transform: (chunk, _enc, next) => {
        alive();
        hash.update(chunk);
        done += chunk.length;
        if (Date.now() - lastEmit > 250) {
          lastEmit = Date.now();
          this.set({ state: 'downloading', progress: total ? done / total : 0 });
        }
        next(null, chunk);
      },
    });
    try {
      await pipeline(Readable.fromWeb(res.body), meter, fs.createWriteStream(tmp));
      if (asset.size && done !== asset.size) throw new Error(tr('Download incompleto', 'Incomplete download'));
      const digest = String(asset.digest || '');
      if (!digest.startsWith('sha256:')) throw new Error(tr('A Release não informa o SHA-256 do arquivo; atualização recusada por segurança.', 'The release does not provide the file SHA-256; update refused for safety.'));
      if (digest.slice(7).toLowerCase() !== hash.digest('hex')) throw new Error(tr('Arquivo corrompido (SHA-256 diferente)', 'Corrupted file (SHA-256 mismatch)'));
      clearTimeout(stall);
      fs.renameSync(tmp, dest);
    } catch (err) {
      clearTimeout(stall);
      try {
        fs.rmSync(tmp, { force: true });
      } catch {
        /* the partial file stays; the next try overwrites it */
      }
      throw err;
    }
  }

  /** Where a downloaded file lands, per platform: Windows uses temp, macOS prefers Downloads. */
  downloadDir() {
    if (process.platform === 'darwin') {
      try {
        const dir = app.getPath('downloads');
        if (dir) return dir;
      } catch {
        /* fall through to temp */
      }
    }
    return app.getPath('temp');
  }

  /** macOS has no silent installer: the downloaded .dmg/.zip is opened so the user drags it. */
  async installFromDownload(asset) {
    this.busy = true;
    try {
      this.set({ state: 'downloading', progress: 0, error: undefined });
      const dest = path.join(this.downloadDir(), path.basename(asset.name));
      await this.download(asset, dest);
      this.set({ state: 'installing' });
      this.log('update baixando', { platform: process.platform, file: asset.name });
      const opened = await shell.openPath(dest);
      if (opened) throw new Error(tr('Não foi possível abrir o arquivo baixado.', 'Could not open the downloaded file.'));
      this.set({ state: 'idle', error: undefined, progress: undefined });
    } catch (err) {
      this.set({ state: 'error', error: String(err.message || err) });
      this.log('update erro', String(err.message || err));
    } finally {
      this.busy = false;
    }
  }

  async install() {
    if (this.busy || this.installing) return;
    if (this.kind === 'dev') {
      this.set({ state: 'error', error: tr('Atualização automática só funciona no EXE.', 'Automatic update only works in the packaged app.') });
      return;
    }
    // Locked before the check (which has its own busy flag): two quick clicks never download twice.
    this.installing = true;
    let spawned = false;
    try {
      if (!this.release) await this.check();
      // A failed check already shows its own error (offline, GitHub down).
      if (!this.release) return;
      const asset = this.pickAsset();
      if (process.platform === 'darwin') {
        if (!asset) {
          // No macOS asset in this release: point the user at the release page instead of failing.
          if (this.release?.html_url) {
            this.set({ state: 'available', error: undefined });
            await shell.openExternal(this.release.html_url).catch(() => {});
          } else {
            this.set({ state: 'error', error: tr('A release não tem o arquivo esperado.', 'The release does not have the expected file.') });
          }
          return;
        }
        await this.installFromDownload(asset);
        return;
      }
      if (!asset) {
        this.set({ state: 'error', error: tr('A release não tem o EXE esperado.', 'The release does not have the expected EXE.') });
        return;
      }
      this.busy = true;
      this.set({ state: 'downloading', progress: 0, error: undefined });
      const dir = this.kind === 'portable' ? path.dirname(this.portableFile) : app.getPath('temp');
      // basename: the file always lands in dir, whatever the release lists as its name.
      const dest = path.join(dir, path.basename(asset.name));
      await this.download(asset, dest);
      this.set({ state: 'installing' });
      this.log('update instalando', { kind: this.kind, file: asset.name });
      const args = this.kind === 'installed' ? ['/S', '--force-run'] : [];
      const child = spawn(dest, args, { detached: true, stdio: 'ignore' });
      // Only closes the app once the new EXE really started (a blocked or removed file fails here).
      await new Promise((resolve, reject) => child.once('spawn', resolve).once('error', reject));
      child.unref();
      // Stays locked until the app closes: a click in these 600 ms must not start a second install.
      spawned = true;
      setTimeout(() => app.quit(), 600);
    } catch (err) {
      this.set({ state: 'error', error: String(err.message || err) });
      this.log('update erro', String(err.message || err));
    } finally {
      this.busy = false;
      this.installing = spawned;
    }
  }
}

module.exports = { Updater, pickAssetForPlatform };
