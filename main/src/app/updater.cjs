'use strict';
// Only this repo's release files, signed by the author; size and SHA-256 are checked too.
const { app } = require('electron');
// The plain fs: Electron's own takes an .asar file for a folder and cannot delete it.
const plainFs = require('original-fs').promises;
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync, spawn } = require('node:child_process');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { tr } = require('./lang.cjs');
const { PendingUpdate, isSigned } = require('./pending-update.cjs');
const { PUBLIC_KEY } = require('./update-key.cjs');

const REPO = 'zahduk/guia-do-exilado';
/** Longest wait for the release check, and longest time the installer download may go without receiving any data. */
const CHECK_TIMEOUT_MS = 15000;
const DOWNLOAD_STALL_MS = 60 * 1000;
/** Longest the app waits for GitHub before it opens. */
const START_CHECK_MS = 3000;
/** The installer this app downloads (GitHub may change the spaces of the name), whole or cut in the middle of the download. */
const INSTALLER = /^Guia[ .-]do[ .-]Exilado-(\d+\.\d+\.\d+(?:-[0-9a-z.]+)?)-instalador\.exe(?:\.part)?$/i;
/** The temporary folder of a portable launcher: it holds the unpacked app in "app" and goes when the launcher ends by itself. */
const LAUNCHER_DIR = /^ns[a-z][0-9a-f]{1,4}\.tmp$/i;
/** A younger folder may belong to a second launcher that is still unpacking. */
const DEAD_COPY_MS = 24 * 60 * 60 * 1000;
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

// A reason already written for the player.
class UpdateError extends Error {}

// Why an install failed, in the player's language: the system's own text goes only to the log.
function installReason(err, opening) {
  if (err instanceof UpdateError) return err.message;
  if (opening) return tr('O Windows não deixou abrir o instalador.', 'Windows did not let the installer open.');
  // Only file errors carry a system call; a lost connection does not.
  if (err?.syscall) return tr('Não foi possível salvar o arquivo no computador.', 'Could not save the file on this computer.');
  return tr('O download foi interrompido.', 'The download was interrupted.');
}

// Where the installer notes itself in the registry: made from build.appId by electron-builder.
const INSTALL_GUID = '35810698-fd39-5815-9fa7-cad732da1eaa';
// Longest time an installer is waited for; past it, it is taken as stuck.
const INSTALL_MAX_MS = 3 * 60 * 1000;

function hasInstall(hive) {
  try {
    execFileSync('reg.exe', ['query', `${hive}\\Software\\${INSTALL_GUID}`, '/v', 'InstallLocation'], { stdio: 'ignore', windowsHide: true, timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

// An install for every user of the PC asks for the administrator: never by itself.
const isPerUserInstall = () => hasInstall('HKCU') && !hasInstall('HKLM');

/** Up to the running version: a newer one may be on its way in. Never a folder or a link; a file in use goes next time. */
async function removeOldInstallers(current) {
  const dir = app.getPath('temp');
  for (const entry of await fs.promises.readdir(dir, { withFileTypes: true })) {
    const version = INSTALLER.exec(entry.name)?.[1];
    if (version && entry.isFile() && !isNewer(version, current)) await fs.promises.unlink(path.join(dir, entry.name)).catch(() => {});
  }
}

/** Copies of the portable app whose launcher was ended by force. Does nothing unless this copy itself runs from such a folder. */
async function removeDeadCopies() {
  const temp = await plainFs.realpath(app.getPath('temp'));
  const exe = await plainFs.realpath(process.execPath);
  const own = path.dirname(path.dirname(exe));
  const inside = path.relative(own, exe);
  if (path.dirname(own) !== temp || !LAUNCHER_DIR.test(path.basename(own)) || path.dirname(inside) !== 'app') return;
  for (const entry of await plainFs.readdir(temp, { withFileTypes: true })) {
    const dir = path.join(temp, entry.name);
    if (!entry.isDirectory() || !LAUNCHER_DIR.test(entry.name) || dir.toLowerCase() === own.toLowerCase()) continue;
    try {
      if (Date.now() - (await plainFs.lstat(dir)).mtimeMs < DEAD_COPY_MS) continue;
      // A program that is running cannot be opened for writing.
      await (await plainFs.open(path.join(dir, inside), 'r+')).close();
      // Links inside are removed, never followed.
      await plainFs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
    } catch {
      /* not a copy of the app, or in use */
    }
  }
}

class Updater {
  constructor(emit, log, { mode = () => 'check', publicKey = PUBLIC_KEY, perUser = isPerUserInstall, now = Date.now } = {}) {
    this.emit = emit;
    this.log = log || (() => {});
    this.current = process.env.GDE_FAKE_VERSION || app.getVersion();
    this.portableFile = process.env.PORTABLE_EXECUTABLE_FILE || null;
    this.kind = !app.isPackaged ? 'dev' : this.portableFile ? 'portable' : 'installed';
    this.status = { state: 'idle', current: this.current, kind: this.kind };
    this.release = null;
    this.busy = false;
    this.mode = mode;
    this.publicKey = publicKey;
    this.perUser = perUser;
    this.now = now;
    this.pending = new PendingUpdate(path.join(app.getPath('userData'), 'updates'), publicKey, this.log);
  }

  set(patch) {
    this.status = { ...this.status, ...patch };
    this.emit(this.status);
  }

  async check() {
    if (this.busy) return this.status;
    this.set({ state: 'checking', error: undefined, installError: undefined });
    try {
      const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: HEADERS, signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) });
      if (res.status === 404) {
        this.set({ state: 'none', latest: undefined, checkedAt: Date.now() });
        return this.settle(true);
      }
      if (!res.ok) throw new Error(tr('GitHub respondeu ', 'GitHub replied ') + res.status);
      const rel = await res.json();
      this.release = rel;
      const latest = String(rel.tag_name || '').replace(/^v/i, '');
      const available = isNewer(latest, this.current);
      this.set({
        state: available ? 'available' : 'none',
        // Only a newer one: a later failed check still shows what is in here.
        latest: available ? latest : undefined,
        url: rel.html_url,
        notes: String(rel.body || '').slice(0, 4000),
        checkedAt: Date.now(),
      });
      this.log('update check', { current: this.current, latest, available });
    } catch (err) {
      this.set({ state: 'error', error: String(err.message || err) });
      this.log('update erro', String(err.message || err));
      return this.settle(false);
    }
    return this.settle(true);
  }

  isAuto() {
    if (this.mode() !== 'auto' || this.kind !== 'installed' || !this.publicKey) return false;
    this.isPerUser ??= this.perUser();
    return this.isPerUser;
  }

  // What is already downloaded, against what GitHub just said.
  settle(answered) {
    if (this.mode() === 'auto' && this.kind === 'installed' && !this.isAuto()) this.set({ byHand: true });
    const note = this.pending.read();
    if (!note) return this.status;
    // Release taken down, or installer removed by the antivirus.
    if ((answered && note.version !== this.status.latest) || (note.file && !fs.existsSync(this.pending.path(note.file)))) this.pending.clear();
    else if (note.file && !note.tried && note.version === this.status.latest && this.isAuto()) this.set({ state: 'ready', error: undefined });
    return this.status;
  }

  // At start and every few hours.
  async tick() {
    if (this.mode() === 'off') return;
    await this.check();
    await this.downloadAhead();
  }

  async modeChanged() {
    if (this.busy || this.installing) return;
    if (this.status.state === 'ready' && !this.isAuto()) this.set({ state: 'available' });
    else if (this.status.state === 'available') {
      this.settle(false);
      await this.downloadAhead();
    } else if (this.status.state === 'idle') await this.tick();
    else this.settle(false);
  }

  // Any failure here leaves the button of always; the next check tries again.
  async downloadAhead() {
    if (this.busy || this.installing || this.status.state !== 'available' || !this.isAuto()) return;
    const version = this.status.latest;
    if (this.pending.read()?.version === version) return;
    this.busy = true;
    try {
      const asset = this.pickAsset();
      const signed = asset && (await this.signedBy(asset, version));
      if (!signed) {
        this.log('update: versão sem assinatura válida', version);
        return;
      }
      this.pending.clear();
      fs.mkdirSync(this.pending.dir, { recursive: true });
      this.set({ state: 'downloading', progress: 0 });
      await this.download(asset, this.pending.path(asset.name));
      this.pending.write({ version, file: path.basename(asset.name), ...signed });
      this.set({ state: this.isAuto() ? 'ready' : 'available' });
      this.log('update pronta', version);
    } catch (err) {
      this.pending.clear();
      this.set({ state: 'available' });
      this.log('update erro', String(err.message || err));
    } finally {
      this.busy = false;
    }
  }

  // { sha256, signature } when the author signed this file for this version, or null.
  async signedBy(asset, version) {
    const sha256 = String(asset.digest || '').replace(/^sha256:/, '');
    const signature = await this.signatureOf(asset);
    return signature && isSigned(version, sha256, signature, this.publicKey) ? { sha256, signature } : null;
  }

  async signatureOf(asset) {
    const sig = (this.release?.assets || []).find((a) => a.name === asset.name + '.sig');
    if (!sig) return '';
    const url = new URL(sig.browser_download_url);
    if (url.hostname !== 'github.com') return '';
    const res = await fetch(url, { headers: { 'User-Agent': HEADERS['User-Agent'] }, signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) });
    if (!res.ok) throw new UpdateError(tr('Falha no download (', 'Download failed (') + res.status + ')');
    return (await res.text()).trim().slice(0, 200);
  }

  // Runs what is downloaded, once per version. true = the installer started.
  runPending(args) {
    const note = this.pending.read();
    if (!note) return false;
    if (!isNewer(note.version, this.current)) {
      this.pending.clear();
      return false;
    }
    if (this.installing || note.tried || !note.file || !this.isAuto()) return false;
    const file = this.pending.installer(note.version);
    if (!file) {
      this.pending.clear();
      return false;
    }
    // Noted before it runs: an installer that fails does not come back at every start.
    this.pending.write({ ...note, tried: true, triedAt: this.now() });
    const child = spawn(file, args, { detached: true, stdio: 'ignore' });
    child.on('error', (err) => this.log('update erro', String(err.message || err)));
    child.unref();
    this.installing = !!child.pid;
    this.log('update instalando sozinha', { version: note.version, started: this.installing });
    return this.installing;
  }

  installOnQuit() {
    try {
      this.runPending(['/S', '--updated']);
    } catch (err) {
      this.log('update erro', String(err.message || err));
    }
  }

  // Before installOnStart, which may come days after the download: a release taken down meanwhile must not go in.
  // Without an answer it goes in all the same.
  async dropWithdrawn() {
    try {
      const note = this.pending.read();
      if (!note?.file || note.tried || !isNewer(note.version, this.current) || !this.isAuto()) return;
      const res = await fetch(`https://api.github.com/repos/${REPO}/releases/tags/v${note.version}`, { headers: HEADERS, signal: AbortSignal.timeout(START_CHECK_MS) });
      if (res.status !== 404 && !(res.ok && (await res.json()).prerelease)) return;
      this.pending.clear();
      this.log('update: versão tirada do ar', note.version);
    } catch (err) {
      this.log('update erro', String(err.message || err));
    }
  }

  // For who turns the PC off without quitting the app. 'started' (the installer reopens the app) and 'running' (one from the
  // last quit still works): this app must leave.
  installOnStart() {
    try {
      const note = this.pending.read();
      if (note?.tried && note.file && isNewer(note.version, this.current)) {
        const age = this.now() - Number(note.triedAt);
        if (age >= 0 && age < INSTALL_MAX_MS && this.pending.isRunning(note)) return 'running';
        this.pending.giveUp(note);
      }
      return this.runPending(['/S', '--updated', '--force-run']) ? 'started' : '';
    } catch (err) {
      this.log('update erro', String(err.message || err));
      return '';
    }
  }

  pickAsset() {
    const assets = this.release?.assets || [];
    const want = this.kind === 'portable' ? /portatil\.exe$/i : /instalador\.exe$/i;
    return assets.find((a) => want.test(a.name));
  }

  async download(asset, dest) {
    const url = new URL(asset.browser_download_url);
    if (url.hostname !== 'github.com') throw new UpdateError(tr('Endereço de download inesperado', 'Unexpected download address'));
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
      throw new UpdateError(tr('Falha no download (', 'Download failed (') + res.status + ')');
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
      if (asset.size && done !== asset.size) throw new UpdateError(tr('Download incompleto', 'Incomplete download'));
      const digest = String(asset.digest || '');
      if (!digest.startsWith('sha256:')) throw new UpdateError(tr('A Release não informa o SHA-256 do arquivo; atualização recusada por segurança.', 'The release does not provide the file SHA-256; update refused for safety.'));
      if (digest.slice(7).toLowerCase() !== hash.digest('hex')) throw new UpdateError(tr('Arquivo corrompido (SHA-256 diferente)', 'Corrupted file (SHA-256 mismatch)'));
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

  /** What earlier updates, or a portable launcher ended by force, left in the temporary folder. Nothing waits for it, and what fails is tried on the next start. */
  async cleanTemp() {
    try {
      if (this.kind === 'installed') await removeOldInstallers(this.current);
      else if (this.kind === 'portable') await removeDeadCopies();
    } catch (err) {
      this.log('limpeza dos temporários falhou', String(err.message || err));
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
      const version = String(this.release.tag_name || '').replace(/^v/i, '');
      if (!isNewer(version, this.current)) {
        this.set({ state: 'none' });
        return;
      }
      const asset = this.pickAsset();
      if (!asset) throw new UpdateError(tr('A release não tem o EXE esperado.', 'The release does not have the expected EXE.'));
      this.busy = true;
      this.set({ state: 'downloading', progress: 0, error: undefined, installError: undefined });
      const dir = this.kind === 'portable' ? path.dirname(this.portableFile) : app.getPath('temp');
      const ready = this.kind === 'installed' && this.pending.installer(version);
      // basename: the file always lands in dir, whatever the release lists as its name.
      const dest = ready || path.join(dir, path.basename(asset.name));
      if (!ready) {
        if (!(await this.signedBy(asset, version))) throw new UpdateError(tr('Esta versão não tem a assinatura do autor e não foi instalada.', 'This version is not signed by the author and was not installed.'));
        await this.download(asset, dest);
      }
      this.set({ state: 'installing' });
      this.log('update instalando', { kind: this.kind, file: asset.name });
      // --updated: the shortcuts stay as the player left them.
      const args = this.kind === 'installed' ? ['/S', '--updated', '--force-run'] : [];
      const child = spawn(dest, args, { detached: true, stdio: 'ignore' });
      // Only closes the app once the new EXE really started (a blocked or removed file fails here).
      await new Promise((resolve, reject) => child.once('spawn', resolve).once('error', reject));
      child.unref();
      // Stays locked until the app closes: a click in these 600 ms must not start a second install.
      spawned = true;
      setTimeout(() => app.quit(), 600);
    } catch (err) {
      this.set({ state: 'error', installError: installReason(err, this.status.state === 'installing') });
      this.log('update erro', String(err.message || err));
    } finally {
      this.busy = false;
      this.installing = spawned;
    }
  }
}

module.exports = { Updater, INSTALL_GUID };
