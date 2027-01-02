'use strict';
// Guides and builds of creators, read from a public GitHub repository: no server of ours is asked. Everything is checked against the
// author's signature and kept on this computer, so what was opened once also opens without internet.
const fs = require('node:fs');
const path = require('node:path');
const { readBytesCapped } = require('../app/read-capped.cjs');
const { readIndex, readGuide, isImage } = require('./content-model.cjs');
const { HASH_RE, MAX_IMAGE, CONTENT_MAX, imagesOf } = require('./content-rules.cjs');

const BASE_URL = 'https://raw.githubusercontent.com/zahduk/guia-do-exilado-conteudo/main/';
// GitHub itself keeps each file for 5 minutes.
const FRESH_MS = 10 * 60_000;
const TIMEOUT_MS = 15_000;
// With a saved list to show, a slow network is not waited for: the new one appears the next time.
const PATIENCE_MS = 2_500;
const MAX_INDEX = 3 * 1024 * 1024;

const none = () => ({ seq: 0, creators: [], gone: [], guides: [], builds: [] });

class ContentFeed {
  // fetch: (url, init) => Response; log: (msg, info) => void.
  constructor({ dir, publicKey, fetch, log = () => {}, now = Date.now }) {
    Object.assign(this, { dir, publicKey, fetch, log, now });
    this.index = null;
    this.checkedAt = 0;
    this.loading = null;
  }

  get enabled() {
    return !!this.publicKey;
  }

  fileOf(name) {
    return path.join(this.dir, name);
  }

  readFile(name) {
    try {
      return fs.readFileSync(this.fileOf(name));
    } catch {
      return null;
    }
  }

  // Without space or permission the content still shows; it is only downloaded again next time.
  saveFile(name, buf) {
    try {
      const file = this.fileOf(name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + '.tmp', buf);
      fs.renameSync(file + '.tmp', file);
    } catch (err) {
      this.log('conteúdo: arquivo não gravado', { code: err?.code || '' });
    }
  }

  async download(name, max) {
    const res = await this.fetch(BASE_URL + name, { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'error', cache: 'no-cache' });
    if (!res.ok) throw Object.assign(new Error('HTTP ' + res.status), { status: res.status });
    return readBytesCapped(res, max, () => new Error('too big'));
  }

  // → { index, offline }. offline: the list is the last one saved here.
  async list(force = false) {
    if (!this.enabled) return { index: none(), offline: false };
    if (!this.index) {
      const saved = this.readFile('index.json');
      this.index = saved ? readIndex(saved.toString('utf8'), this.publicKey) : null;
    }
    if (!force && this.index && Math.abs(this.now() - this.checkedAt) < FRESH_MS) return { index: this.index, offline: false };
    this.loading ??= this.refresh().finally(() => (this.loading = null));
    const ok = await (force || !this.index ? this.loading : Promise.race([this.loading, new Promise((r) => setTimeout(r, PATIENCE_MS, false))]));
    return { index: this.index ?? none(), offline: !ok };
  }

  async refresh() {
    try {
      const buf = await this.download('index.json', MAX_INDEX);
      const next = readIndex(buf.toString('utf8'), this.publicKey);
      if (!next) throw new Error('assinatura não confere');
      this.checkedAt = this.now();
      // An older list, even if signed, could bring back something taken down.
      if (this.index && next.seq < this.index.seq) return true;
      const changed = next.seq !== this.index?.seq;
      this.index = next;
      if (changed) {
        this.saveFile('index.json', buf);
        this.prune();
      }
      return true;
    } catch (err) {
      this.log('conteúdo: lista não atualizada', { msg: String(err?.message || err).slice(0, 80) });
      return false;
    }
  }

  // Saved copy when it is still the right file, else downloaded and checked. null = this file does not exist any more.
  async file(name, max, read) {
    const saved = this.readFile(name);
    const kept = saved && read(saved);
    if (kept) return kept;
    let buf;
    try {
      buf = await this.download(name, max);
    } catch (err) {
      if (err?.status === 404) return null;
      throw err;
    }
    const value = read(buf);
    if (!value) throw new Error('arquivo não confere');
    this.saveFile(name, buf);
    return value;
  }

  // → the guide; null when it changed or left the air after the list was read.
  async guide(hash) {
    if (!this.enabled || !HASH_RE.test(hash)) return null;
    return this.file(`guides/${hash}.json`, CONTENT_MAX.bytes, (buf) => readGuide(buf, hash));
  }

  // → data URL (the page may not load outside images).
  async image(hash) {
    if (!this.enabled || !HASH_RE.test(hash)) return null;
    const buf = await this.file(`images/${hash}.webp`, MAX_IMAGE, (b) => (isImage(b, hash) ? b : null));
    return buf && `data:image/webp;base64,${buf.toString('base64')}`;
  }

  // Deletes the copies of what is not in the list any more.
  prune() {
    const guides = new Set(this.index.guides.map((g) => g.hash));
    const images = new Set(this.index.guides.map((g) => g.cover));
    const each = (dir, ext, run) => {
      let names = [];
      try {
        names = fs.readdirSync(this.fileOf(dir));
      } catch {
        return;
      }
      for (const name of names) if (!run(name.replace(ext, ''))) fs.rmSync(this.fileOf(`${dir}/${name}`), { force: true });
    };
    try {
      each('guides', '.json', (hash) => {
        if (!guides.has(hash)) return false;
        const body = readGuide(this.readFile(`guides/${hash}.json`) ?? Buffer.alloc(0), hash);
        for (const i of body ? imagesOf(body) : []) images.add(i);
        return !!body;
      });
      each('images', '.webp', (hash) => images.has(hash));
    } catch (err) {
      this.log('conteúdo: limpeza não terminou', { code: err?.code || '' });
    }
  }
}

module.exports = { ContentFeed, BASE_URL };
