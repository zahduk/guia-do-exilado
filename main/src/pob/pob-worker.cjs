'use strict';
/**
 * Manager for the headless Python PoB2 sidecar (ExileLens / PathOfBuilding-PoE2).
 *
 * Communicates via JSON-lines over stdin/stdout with a serialized request queue,
 * per-operation timeouts, automatic restart on failure, and managed storage for
 * builds imported via Base64 code or pobb.in link.
 */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_TIMEOUT_MS = 45_000;
const HEAVY_TIMEOUT_MS = 240_000;
const SHUTDOWN_TIMEOUT_MS = 3_000;
const HEAVY_METHODS = new Set([
  'load_build',
  'set_preset',
  'evaluate_item',
  'trader_get_meta',
  'trader_detect_slot',
  'trader_list_slot_mods',
  'trader_generate_query',
  'trader_evaluate_results',
  'trader_parse_url',
]);
const STDERR_TAIL_LIMIT = 50;

class PobWorker {
  /**
   * @param {string} userDataDir base userData directory
   * @param {(...args: any[]) => void} [log] optional logger
   * @param {(status: object) => void} [onStatus] status change callback
   */
  constructor(userDataDir, log = () => {}, onStatus = () => {}) {
    this.userDataDir = String(userDataDir || '');
    this.log = typeof log === 'function' ? log : () => {};
    this.onStatus = typeof onStatus === 'function' ? onStatus : () => {};
    this.proc = null;
    this.reqId = 0;
    this.stdoutBuf = '';
    this.stderrTail = [];
    this.pending = new Map();
    this.queue = Promise.resolve();
    this.state = 'idle';
    this.pobPath = '';
    this.buildPath = '';
    this.lastError = '';
    this.shuttingDown = false;
  }

  buildsDir() {
    return path.join(this.userDataDir, 'pob-builds');
  }

  getStatus() {
    return {
      state: this.state,
      running: !!(this.proc && !this.proc.killed && this.proc.exitCode === null),
      pid: this.proc?.pid ?? null,
      pobPath: this.pobPath,
      buildPath: this.buildPath,
      lastError: this.lastError,
    };
  }

  _emitStatus(nextState, error = '') {
    this.state = nextState;
    if (error !== undefined) this.lastError = String(error || '');
    try {
      this.onStatus(this.getStatus());
    } catch {
      /* ignore */
    }
  }

  _resolveCommand() {
    const devSidecarDir = path.join(__dirname, '..', '..', 'pob-sidecar');
    if (process.env.GDE_POB_DEV_PYTHON !== '1') {
      const candidates = [
        process.resourcesPath ? path.join(process.resourcesPath, 'pob-sidecar', 'pob-sidecar.exe') : '',
        path.join(devSidecarDir, 'dist', 'pob-sidecar', 'pob-sidecar.exe'),
        path.join(devSidecarDir, 'dist', 'pob-sidecar.exe'),
      ].filter(Boolean);

      for (const exe of candidates) {
        if (fs.existsSync(exe)) {
          const cleanEnv = { ...process.env, PYTHONUTF8: '1' };
          delete cleanEnv.PYTHONHOME;
          delete cleanEnv.PYTHONPATH;
          delete cleanEnv.PYTHONSTARTUP;
          delete cleanEnv.PYTHONUSERBASE;
          return {
            cmd: exe,
            args: [],
            cwd: path.dirname(exe),
            env: cleanEnv,
          };
        }
      }
    }

    const script = path.join(devSidecarDir, 'bridge_server.py');
    const venvPython = path.join(devSidecarDir, '.venv', 'Scripts', 'python.exe');
    const pythonCmd = (process.env.GDE_PYTHON || (fs.existsSync(venvPython) ? venvPython : 'python')).trim() || 'python';
    return {
      cmd: pythonCmd,
      args: ['-X', 'utf8', script],
      env: { ...process.env, PYTHONUTF8: '1' },
    };
  }

  _ensureProcess() {
    if (this.proc && !this.proc.killed && this.proc.exitCode === null) {
      return this.proc;
    }
    this.shuttingDown = false;
    this.stdoutBuf = '';
    this._emitStatus('starting', '');

    const { cmd, args, cwd, env } = this._resolveCommand();
    const child = spawn(cmd, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      env,
      ...(cwd ? { cwd } : {}),
    });
    this.proc = child;

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => this._onStdout(chunk));

    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      for (const raw of String(chunk).split(/\r?\n/)) {
        const line = raw.trim();
        if (!line) continue;
        this.stderrTail.push(line);
        if (this.stderrTail.length > STDERR_TAIL_LIMIT) this.stderrTail.shift();
      }
    });

    child.on('error', (err) => {
      const msg = String(err?.message || err);
      this.log('pob-worker spawn error', { error: msg });
      if (this.proc === child) this.proc = null;
      this._rejectAll('WORKER_UNHEALTHY', `Failed to start PoB2 sidecar: ${msg}`);
      this._emitStatus('error', msg);
    });

    child.on('exit', (code, signal) => {
      const expected = this.shuttingDown;
      if (this.proc === child) this.proc = null;
      if (!expected) {
        const tail = this.stderrTail.slice(-5).join(' | ');
        const msg = `PoB2 sidecar exited unexpectedly (code=${code}, signal=${signal || 'none'})${tail ? ': ' + tail : ''}`;
        this.log('pob-worker exit', { code, signal, tail });
        this._rejectAll('WORKER_UNHEALTHY', msg);
        this._emitStatus('error', msg);
      } else {
        this._emitStatus('idle', '');
      }
    });

    return child;
  }

  _onStdout(chunk) {
    this.stdoutBuf += chunk;
    let idx;
    while ((idx = this.stdoutBuf.indexOf('\n')) !== -1) {
      const line = this.stdoutBuf.slice(0, idx).trim();
      this.stdoutBuf = this.stdoutBuf.slice(idx + 1);
      if (!line) continue;
      if (!line.startsWith('{')) {
        this.log('pob-worker stdout', { line: line.slice(0, 200) });
        continue;
      }
      let msg;
      try {
        msg = JSON.parse(line);
      } catch (err) {
        this.log('pob-worker json parse error', { line: line.slice(0, 200), err: String(err?.message || err) });
        continue;
      }
      const id = msg?.id;
      const entry = this.pending.get(id);
      if (!entry) continue;
      this.pending.delete(id);
      clearTimeout(entry.timer);
      if (msg.ok) {
        entry.resolve({ ok: true, data: msg.result });
      } else {
        const errObj = msg.error || {};
        entry.resolve({
          ok: false,
          error: String(errObj.message || 'Unknown error in PoB2 engine.'),
          code: String(errObj.code || 'SIDECAR_ERROR'),
          details: errObj.details ?? null,
        });
      }
    }
  }

  _rejectAll(code, message) {
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      entry.resolve({
        ok: false,
        error: message,
        code,
        details: { stderrTail: this.stderrTail.slice(-10) },
      });
      this.pending.delete(id);
    }
  }

  _killProc() {
    const child = this.proc;
    this.proc = null;
    if (!child) return;
    try {
      child.kill();
    } catch {
      /* ignore */
    }
  }

  /**
   * Queues a JSON-lines call to the sidecar. Never rejects: always resolves with
   * `{ ok: true, data }` or `{ ok: false, error, code, details }`.
   */
  request(method, params = {}, timeoutMs) {
    const run = async () => {
      const effectiveTimeout = timeoutMs || (HEAVY_METHODS.has(method) ? HEAVY_TIMEOUT_MS : DEFAULT_TIMEOUT_MS);
      let child;
      try {
        child = this._ensureProcess();
      } catch (err) {
        const msg = String(err?.message || err);
        this._emitStatus('error', msg);
        return { ok: false, error: msg, code: 'WORKER_UNHEALTHY', details: null };
      }

      const id = ++this.reqId;
      const payload = JSON.stringify({ id, method, params: params || {} }) + '\n';

      const reply = await new Promise((resolve) => {
        const timer = setTimeout(() => {
          this.pending.delete(id);
          const msg = `Timeout (${Math.round(effectiveTimeout / 1000)}s) waiting for PoB2 sidecar response to '${method}'.`;
          this.log('pob-worker timeout', { method, timeoutMs: effectiveTimeout });
          this._killProc();
          this._rejectAll('WORKER_UNHEALTHY', msg);
          this._emitStatus('error', msg);
          resolve({ ok: false, error: msg, code: 'WORKER_UNHEALTHY', details: { method } });
        }, effectiveTimeout);

        this.pending.set(id, { resolve, timer });
        try {
          child.stdin.write(payload, 'utf8');
        } catch (err) {
          clearTimeout(timer);
          this.pending.delete(id);
          const msg = `Failed to send '${method}' to PoB2 sidecar: ${String(err?.message || err)}`;
          this._killProc();
          this._emitStatus('error', msg);
          resolve({ ok: false, error: msg, code: 'WORKER_UNHEALTHY', details: null });
        }
      });

      if (reply.ok && method !== 'shutdown') {
        if (reply.data?.pob_path) this.pobPath = String(reply.data.pob_path);
        if (reply.data?.build?.path) this.buildPath = String(reply.data.build.path);
        this._emitStatus('ready', '');
      }
      return reply;
    };

    const next = this.queue.then(run, run);
    this.queue = next.then(() => undefined, () => undefined);
    return next;
  }

  ping() {
    return this.request('ping');
  }

  discover(savedPath = '') {
    return this.request('discover_pob', { saved_path: String(savedPath || '') });
  }

  validate(pobPath) {
    return this.request('validate_pob', { pob_path: String(pobPath || '') });
  }

  async importCode(input, profileId = '') {
    const dir = this.buildsDir();
    fs.mkdirSync(dir, { recursive: true });
    let safeId = String(profileId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeId) safeId = 'build-' + Date.now();
    const dest = path.join(dir, `${safeId}.xml`);
    if (path.dirname(dest) !== dir) {
      return { ok: false, error: 'Invalid profile name.', code: 'INVALID_INPUT', details: null };
    }
    return this.request('import_pob_code', { input: String(input || ''), dest_path: dest });
  }

  async loadBuild(opts = {}) {
    const params = {
      pob_path: opts.pobPath || undefined,
      build_path: String(opts.buildPath || ''),
      context: opts.context || 'MAP',
      item_set: opts.itemSet || '',
      tree_set: opts.treeSet || '',
      loadout: opts.loadout || '',
    };
    if (opts.pobPath) this.pobPath = String(opts.pobPath);
    const res = await this.request('load_build', params);
    if (res.ok) this.buildPath = String(params.build_path || '');
    return res;
  }

  listPresets() {
    return this.request('list_presets');
  }

  setPreset(opts = {}) {
    const params = {};
    if (opts.context !== undefined) params.context = opts.context;
    if (opts.itemSet !== undefined) params.item_set = opts.itemSet;
    if (opts.treeSet !== undefined) params.tree_set = opts.treeSet;
    if (opts.loadout !== undefined) params.loadout = opts.loadout;
    return this.request('set_preset', params);
  }

  evaluateItem(opts = {}) {
    return this.request('evaluate_item', {
      item_raw: String(opts.itemRaw || ''),
      build_path: opts.buildPath || undefined,
      pob_path: opts.pobPath || undefined,
      context: opts.context || undefined,
      item_set: opts.itemSet ?? undefined,
      tree_set: opts.treeSet ?? undefined,
      loadout: opts.loadout ?? undefined,
      value_profile: opts.valueProfile || undefined,
    });
  }

  traderGetMeta(opts = {}) {
    return this.request('trader_get_meta', {
      build_path: opts.buildPath || undefined,
      pob_path: opts.pobPath || undefined,
      context: opts.context || undefined,
      item_set: opts.itemSet ?? undefined,
      tree_set: opts.treeSet ?? undefined,
      loadout: opts.loadout ?? undefined,
    });
  }

  traderDetectSlot(opts = {}) {
    return this.request('trader_detect_slot', {
      build_path: opts.buildPath || undefined,
      pob_path: opts.pobPath || undefined,
      context: opts.context || undefined,
      item_set: opts.itemSet ?? undefined,
      tree_set: opts.treeSet ?? undefined,
      loadout: opts.loadout ?? undefined,
      item_raw: String(opts.itemRaw || ''),
    });
  }

  traderListSlotMods(opts = {}) {
    return this.request('trader_list_slot_mods', {
      build_path: opts.buildPath || undefined,
      pob_path: opts.pobPath || undefined,
      slot_name: opts.slotName || 'Weapon 1',
      node_id: opts.nodeId ?? undefined,
      jewel_type: opts.jewelType || 'Base',
      baseline_item_raw: opts.baselineItemRaw || undefined,
    });
  }

  traderGenerateQuery(opts = {}) {
    return this.request('trader_generate_query', {
      build_path: opts.buildPath || undefined,
      pob_path: opts.pobPath || undefined,
      context: opts.context || undefined,
      item_set: opts.itemSet ?? undefined,
      tree_set: opts.treeSet ?? undefined,
      loadout: opts.loadout ?? undefined,
      slot_name: opts.slotName || 'Weapon 1',
      node_id: opts.nodeId ?? undefined,
      jewel_type: opts.jewelType || 'Base',
      league: opts.league || 'Standard',
      trade_type: opts.tradeType || 'securable',
      stat_weights: Array.isArray(opts.statWeights) ? opts.statWeights : undefined,
      include_corrupted: opts.includeCorrupted !== false,
      include_mirrored: opts.includeMirrored === true,
      include_runes: opts.includeRunes === true,
      max_price: opts.maxPrice ?? undefined,
      max_price_type: opts.maxPriceType ?? undefined,
      max_level: opts.maxLevel ?? undefined,
      sockets: opts.sockets ?? undefined,
      min_weight: opts.minWeight ?? undefined,
      required_mods: Array.isArray(opts.requiredMods) ? opts.requiredMods : [],
      blocked_mods: Array.isArray(opts.blockedMods) ? opts.blockedMods : [],
      baseline_item_raw: opts.baselineItemRaw || undefined,
    });
  }

  traderEvaluateResults(opts = {}) {
    return this.request('trader_evaluate_results', {
      build_path: opts.buildPath || undefined,
      pob_path: opts.pobPath || undefined,
      context: opts.context || undefined,
      item_set: opts.itemSet ?? undefined,
      tree_set: opts.treeSet ?? undefined,
      loadout: opts.loadout ?? undefined,
      slot_name: opts.slotName || 'Weapon 1',
      node_id: opts.nodeId ?? undefined,
      listings: Array.isArray(opts.listings) ? opts.listings : [],
      stat_weights: Array.isArray(opts.statWeights) ? opts.statWeights : undefined,
      augment_behaviour: opts.augmentBehaviour || 'Copy Current',
      anoint_behaviour: opts.anointBehaviour || 'Copy Current',
      last_query: opts.lastQuery ?? undefined,
      league: opts.league || 'Standard',
      is_anonymous: !!opts.isAnonymous,
      currency_rates: opts.currencyRates ?? undefined,
      baseline_item_raw: opts.baselineItemRaw || undefined,
    });
  }

  traderParseUrl(opts = {}) {
    return this.request('trader_parse_url', {
      build_path: opts.buildPath || undefined,
      pob_path: opts.pobPath || undefined,
      url: String(opts.url || ''),
    });
  }

  deleteManagedXml(filePath) {
    try {
      if (!filePath) return false;
      const dir = path.resolve(this.buildsDir());
      const target = path.resolve(String(filePath));
      if (!target.toLowerCase().endsWith('.xml')) return false;
      if (path.dirname(target).toLowerCase() !== dir.toLowerCase()) return false;
      if (fs.existsSync(target)) fs.unlinkSync(target);
      return true;
    } catch {
      return false;
    }
  }

  async shutdown() {
    const child = this.proc;
    if (!child || child.killed || child.exitCode !== null) {
      this.proc = null;
      this._emitStatus('idle', '');
      return { ok: true, data: { shutting_down: true } };
    }
    this.shuttingDown = true;
    const res = await this.request('shutdown', {}, SHUTDOWN_TIMEOUT_MS);
    if (this.proc === child && child.exitCode === null) {
      this._killProc();
    }
    this._emitStatus('idle', '');
    return res;
  }
}

module.exports = { PobWorker };
