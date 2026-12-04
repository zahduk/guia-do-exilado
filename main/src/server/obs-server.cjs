'use strict';
/**
 * OBS mirror (Browser Source): shows, on a transparent page, the same Guide windows
 * the player sees over the game (HUD, item/waystone popups, macro menu and the
 * app opened with ESC), each at the right screen position and only while visible.
 *
 * What is mirrored are the APP'S OWN windows, never the screen or the game.
 *
 * Security:
 *  - listens on 127.0.0.1 only (never on the network) and checks the Host header (anti DNS rebinding);
 *  - data only goes out with the right key; read only (OBS sends no commands to the app);
 *  - nothing is sent to the internet.
 */
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { tr } = require('../app/lang.cjs');

const PAGE = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>Guia do Exilado - OBS</title>
<style>
  html, body { margin: 0; background: transparent; overflow: hidden; }
  #screen { position: fixed; left: 0; top: 0; }
  #screen img { position: absolute; display: block; image-rendering: auto; }
  .replayer-mouse, .replayer-mouse-tail { display: none !important; }
  #cur { position: absolute; width: 24px; height: 24px; pointer-events: none; z-index: 9; display: none; will-change: left, top; }
  #cur svg { display: block; filter: drop-shadow(0 1px 1px rgba(0,0,0,.5)); }
  #cur i { position: absolute; left: -14px; top: -14px; width: 28px; height: 28px; border-radius: 50%; background: rgba(255,255,255,.28); display: none; }
  #cur.down i { display: block; }
  .replayer-wrapper, .replayer-wrapper iframe { background: #0c0b0a !important; border: 0 !important; outline: 0 !important; }
  .rec-t .replayer-wrapper, .rec-t .replayer-wrapper iframe { background: transparent !important; }
</style></head>
<body><div id="screen"></div>
<script>
(function () {
  var qs = new URLSearchParams(location.search);
  var key = qs.get('key') || '';
  /* ?only=hud: a source for that overlay alone, at its size (light for OBS and for the game). */
  var only = qs.get('only') || '';
  var screenEl = document.getElementById('screen');
  var layers = {};
  var live = {};
  var size = { w: 16, h: 9 };
  /* "Live" windows (HUD): OBS itself draws the HUD page, no image capture. */
  function placeLive(l) {
    var f = layers[l.name];
    if (!f || !l.zoom) return;
    var sw = screenEl.clientWidth;
    var sc = sw * l.zoom / size.w;
    var rd = recs[l.name] && recs[l.name].dims;
    if (l.route === 'app' && rd) {
      /* recorded window (app, price check): scale comes from the recorded page size (not the zoom), to fill exactly the window */
      sc = (only ? innerWidth : sw * l.w / size.w) / rd.w;
      f.style.width = rd.w + 'px'; f.style.height = rd.h + 'px';
      if (only) { f.style.left = '0px'; f.style.top = '0px'; } else { f.style.left = pct(l.x, size.w); f.style.top = pct(l.y, size.h); }
      f.style.transform = 'scale(' + sc + ')';
      return;
    }
    if (only) {
      sc = innerWidth * l.zoom / l.w;
      f.style.left = '0px'; f.style.top = '0px';
    } else {
      f.style.left = pct(l.x, size.w); f.style.top = pct(l.y, size.h);
    }
    f.style.width = (l.w / l.zoom) + 'px'; f.style.height = (l.h / l.zoom) + 'px';
    f.style.transform = 'scale(' + sc + ')';
  }
  /* Recorded windows (open app, price check and listing preview): replays live the events recorded by the window itself (rrweb), no images. */
  var recs = {}, early = {}, earlyMeta = {}, rrLoading = false, rrQueue = [];
  function loadCss(href) { var c = document.createElement('link'); c.rel = 'stylesheet'; c.href = href; document.head.appendChild(c); }
  function withRr(cb) {
    if (window.rrweb) return cb();
    rrQueue.push(cb);
    if (rrLoading) return;
    rrLoading = true;
    loadCss('obs-api/rrweb.css?key=' + encodeURIComponent(key));
    var sc = document.createElement('script');
    sc.src = 'obs-api/rrweb.js?key=' + encodeURIComponent(key);
    sc.onload = function () { var q = rrQueue; rrQueue = []; q.forEach(function (f) { f(); }); };
    sc.onerror = function () { rrLoading = false; rrQueue = []; };
    document.head.appendChild(sc);
  }
  function ensureApp(l) {
    if (layers[l.name]) return;
    var name = l.name;
    var box = document.createElement('div');
    box.className = name === 'main' ? '' : 'rec-t';
    box.style.cssText = 'position:absolute;transform-origin:0 0;overflow:hidden;pointer-events:none;z-index:' + l.z + (name === 'main' ? ';background:#0c0b0a' : '');
    layers[name] = box;
    screenEl.appendChild(box);
    var rec = recs[name] = { replayer: null, buf: [], ready: false, meta: null, dims: null, cursor: null };
    if (name === 'main') {
      rec.cursor = document.createElement('div');
      rec.cursor.id = 'cur';
      rec.cursor.innerHTML = '<i></i><svg width="24" height="24" viewBox="0 0 12 19"><path d="M0.6 0.6 L0.6 15 L4.2 11.8 L6.7 17.8 L9 16.8 L6.5 10.9 L11.2 10.9 Z" fill="#fff" stroke="#000" stroke-width="1" stroke-linejoin="round"/></svg>';
      box.appendChild(rec.cursor);
    }
    withRr(function () {
      rec.replayer = new rrweb.Replayer([], { root: box, liveMode: true, mouseTail: false, showWarning: false, skipInactive: false });
      rec.replayer.startLive();
      var q = rec.buf; rec.buf = [];
      q.forEach(function (m) { feedApp(name, m); });
    });
    var pend = early[name] || []; early[name] = [];
    pend.forEach(function (m) { feedApp(name, m); });
  }
  function feedApp(name, m) {
    var rec = recs[name];
    if (!rec) {
      if (m.type === 4) earlyMeta[name] = m;
      (early[name] = early[name] || []).push(m);
      if (m.type === 2) early[name] = earlyMeta[name] ? [earlyMeta[name], m] : [m];
      return;
    }
    if (m.type === 4 && m.data) { rec.meta = m; rec.dims = { w: m.data.width, h: m.data.height }; if (live[name]) placeLive(live[name]); }
    if (m.type === 3 && m.data && m.data.source === 4) { rec.dims = { w: m.data.width, h: m.data.height }; if (live[name]) placeLive(live[name]); }
    if (!rec.replayer) { if (m.type === 2) rec.buf = rec.meta ? [rec.meta] : []; rec.buf.push(m); return; }
    if (m.type === 2) rec.ready = true;
    if (!rec.ready && m.type !== 4) return;
    try { rec.replayer.addEvent(m); } catch (err) {}
  }
  function fit() {
    var w = Math.min(innerWidth, innerHeight * size.w / size.h);
    screenEl.style.width = only ? '100%' : w + 'px';
    screenEl.style.height = only ? '100%' : (w * size.h / size.w) + 'px';
    for (var n in live) placeLive(live[n]);
  }
  addEventListener('resize', fit);
  function pct(v, t) { return (v / t * 100) + '%'; }
  var es = new EventSource('obs-api/events?key=' + encodeURIComponent(key));
  es.addEventListener('ver', function (e) { if (e.data !== '6') location.reload(); });
  es.addEventListener('screen', function (e) { size = JSON.parse(e.data); fit(); });
  es.addEventListener('layer', function (e) {
    var l = JSON.parse(e.data);
    if (only && l.name !== only) return;
    if (l.live && l.route === 'app') {
      ensureApp(l);
      live[l.name] = l;
      placeLive(l);
      layers[l.name].style.display = 'block';
      return;
    }
    if (l.live) {
      var fr = layers[l.name];
      if (!fr) {
        fr = layers[l.name] = document.createElement('iframe');
        fr.style.cssText = 'color-scheme:dark;position:absolute;border:0;background:transparent;transform-origin:0 0;pointer-events:none;z-index:' + l.z;
        fr.setAttribute('scrolling', 'no');
        fr.setAttribute('allowtransparency', 'true');
        fr.src = 'app/index.html?key=' + encodeURIComponent(key) + '#/' + (l.route || l.name);
        screenEl.appendChild(fr);
      }
      live[l.name] = l;
      placeLive(l);
      fr.style.display = 'block';
      return;
    }
    var img = layers[l.name];
    if (!img) { img = layers[l.name] = new Image(); img.style.zIndex = l.z; screenEl.appendChild(img); }
    if (only) { img.style.left = '0'; img.style.top = '0'; img.style.width = '100%'; img.style.height = 'auto'; }
    else { img.style.left = pct(l.x, size.w); img.style.top = pct(l.y, size.h); img.style.width = pct(l.w, size.w); img.style.height = pct(l.h, size.h); }
    if (l.v !== img.dataset.v) {
      img.dataset.v = l.v;
      var next = new Image();
      next.onload = function () { img.src = next.src; img.style.display = 'block'; };
      next.src = 'obs-api/layer/' + l.name + '.png?key=' + encodeURIComponent(key) + '&v=' + l.v;
    } else img.style.display = 'block';
  });
  es.addEventListener('app', function (e) { var m = JSON.parse(e.data); feedApp(m.w, m.e); });
  es.addEventListener('cur', function (e) {
    var rm = recs.main;
    if (!rm || !rm.cursor || !rm.dims) return;
    var c = JSON.parse(e.data);
    rm.cursor.style.display = c.i ? 'block' : 'none';
    rm.cursor.style.left = (c.x * rm.dims.w) + 'px';
    rm.cursor.style.top = (c.y * rm.dims.h) + 'px';
    rm.cursor.className = c.d ? 'down' : '';
  });
  es.addEventListener('hide', function (e) {
    var img = layers[JSON.parse(e.data).name];
    if (img) img.style.display = 'none';
  });
  fit();
})();
</script></body></html>`;

/** Makes the app (loaded in OBS) work without Electron: config and HUD state come from the local server. */
const SHIM = `(function () {
  var key = new URLSearchParams(location.search).get('key') || '';
  window.GDE_OBS = true;
  function deep() { return new Proxy(function () {}, { get: function (t, k) { return k === 'then' ? undefined : deep(); }, apply: function () { return deep(); } }); }
  var noop = function () {};
  var subs = {};
  var last = {};
  function on(channel) {
    return function (cb) {
      (subs[channel] = subs[channel] || []).push(cb);
      if (last[channel] !== undefined) cb(last[channel]);
      return function () { subs[channel] = (subs[channel] || []).filter(function (x) { return x !== cb; }); };
    };
  }
  var es = new EventSource('/obs-api/events?key=' + encodeURIComponent(key));
  es.addEventListener('ov', function (e) {
    var m = JSON.parse(e.data);
    if (m.c !== 'regex:key') last[m.c] = m.p;
    (subs[m.c] || []).forEach(function (cb) { cb(m.p); });
  });
  var offs = function () { return noop; };
  var api = {
    hud: { onState: on('hud:state'), ready: noop, sendState: noop, onRequestState: offs, command: noop, onCommand: offs, setRects: noop, dragStart: noop, dragEnd: noop, resetPosition: noop },
    widgets: { onState: on('widgets:state'), ready: noop, sendState: noop, onRequestState: offs, command: noop, onCommand: offs, size: noop, dragStart: noop, dragEnd: noop },
    macros: { onShow: on('macros:show'), run: noop, close: noop, size: noop },
    regex: { onShow: on('regex:show'), onKey: on('regex:key'), pick: noop, close: noop, size: noop },
    item: { onShow: on('item:show'), size: noop, hide: noop, interactive: noop, craftOfExile: noop },
    compare: { onState: on('compare:state'), size: noop, close: noop, pin: noop, openFromItem: noop },
    config: {
      get: function () { return fetch('/obs-api/config?key=' + encodeURIComponent(key)).then(function (r) { return r.json(); }); },
      set: function () { return Promise.resolve(true); },
      onChanged: offs
    }
  };
  window.exilado = new Proxy({}, { get: function (t, k) { return api[k] || deep(); } });
})();`;

/** Sends a file; if reading fails midway, closes the connection instead of leaving the error unhandled. */
function pipeFile(file, res) {
  const stream = fs.createReadStream(file);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

class ObsServer {
  /**
   * @param {() => object} getConfig current app config
   * @param {(msg: string, data?: object) => void} log
   */
  constructor(getConfig, log) {
    this.getConfig = getConfig;
    this.log = log;
    this.server = null;
    this.port = 0;
    this.error = '';
    /** @type {Set<import('http').ServerResponse>} */
    this.clients = new Set();
    this.screen = null;
    /** @type {Map<string, {png: Buffer, v: number, x: number, y: number, w: number, h: number, z: number}>} */
    this.layers = new Map();
    this.hidden = new Set();
    this.keepAlive = null;
    this.last = new Map();
    this.onConnect = null;
    this.rendererDir = '';
  }

  /** Recorded event of the open app (rrweb): local file URLs become paths of the server itself (/app/). */
  publishApp(win, base, event) {
    if (!this.clients.size) return;
    let txt = JSON.stringify(event);
    if (base) txt = txt.split(base).join('/app/');
    this.broadcast('event: app\ndata: {"w":' + JSON.stringify(win) + ',"e":' + txt + '}\n\n');
  }

  /** Cursor position over the open app (fraction of the window); not stored. */
  publishCursor(c) {
    if (this.clients.size) this.broadcast('event: cur\ndata: ' + JSON.stringify(c) + '\n\n');
  }

  /** Data an overlay window received (HUD state, widgets, menus...): each overlay in OBS receives the same. */
  publish(channel, payload) {
    // States and "show" are replayed to whoever connects later; single key presses are not.
    if (channel !== 'regex:key') this.last.set(channel, payload);
    if (this.clients.size) this.broadcast('event: ov\ndata: ' + JSON.stringify({ c: channel, p: payload }) + '\n\n');
  }

  get running() {
    return !!this.server;
  }

  get hasClients() {
    return this.clients.size > 0;
  }

  keyOk(url) {
    const want = String(this.getConfig()?.obs?.key || '');
    const got = String(url.searchParams.get('key') || '');
    if (!want || want.length !== got.length) return false;
    return crypto.timingSafeEqual(Buffer.from(want), Buffer.from(got));
  }

  start(port) {
    this.stop();
    this.error = '';
    this.port = port;
    const server = http.createServer((req, res) => this.handle(req, res));
    server.on('error', (err) => {
      this.error = err.code === 'EADDRINUSE' ? tr('porta em uso', 'port already in use') : String(err.message || err).slice(0, 120);
      this.log?.('obs-server', { error: this.error });
      if (this.server === server) this.server = null;
    });
    server.listen(port, '127.0.0.1', () => this.log?.('obs-server', { listening: port }));
    this.server = server;
    this.keepAlive = setInterval(() => this.broadcast(': ping\n\n'), 15000);
  }

  stop() {
    if (this.keepAlive) clearInterval(this.keepAlive);
    this.keepAlive = null;
    for (const c of this.clients) c.end();
    this.clients.clear();
    if (this.server) this.server.close();
    this.server = null;
  }

  broadcast(text) {
    for (const c of this.clients) c.write(text);
  }

  setScreen(w, h) {
    if (this.screen && this.screen.w === w && this.screen.h === h) return;
    this.screen = { w, h };
    this.broadcast(`event: screen\ndata: ${JSON.stringify(this.screen)}\n\n`);
  }

  /** New image (or new position) of a window. */
  setLayer(name, png, rect, z, extra) {
    const prev = this.layers.get(name);
    const v = png ? (prev?.v || 0) + 1 : prev?.v || 0;
    const layer = { png: png || prev?.png, v, ...rect, z, ...(extra || {}) };
    this.layers.set(name, layer);
    this.hidden.delete(name);
    this.broadcast(`event: layer\ndata: ${JSON.stringify(this.meta(name, layer))}\n\n`);
  }

  hideLayer(name) {
    if (this.hidden.has(name) || !this.layers.has(name)) return;
    this.hidden.add(name);
    this.broadcast(`event: hide\ndata: ${JSON.stringify({ name })}\n\n`);
  }

  meta(name, l) {
    return { name, v: l.v, x: l.x, y: l.y, w: l.w, h: l.h, z: l.z, live: !!l.live, zoom: l.zoom || 0, route: l.route || '' };
  }

  /** App files (for the live HUD): only inside the renderer folder, read only. */
  serveApp(res, pathname, key) {
    const root = this.rendererDir;
    if (!root) return void res.writeHead(404).end();
    let rel;
    try {
      rel = decodeURIComponent(pathname.replace(/^\/app\/?/, '')) || 'index.html';
    } catch {
      return void res.writeHead(400).end(); // address with an invalid %: does not take the app down
    }
    const file = path.normalize(path.join(root, rel));
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return void res.writeHead(404).end();
    const ext = path.extname(file).toLowerCase();
    const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ico': 'image/x-icon' };
    if (rel === 'index.html') {
      // Injects the "shim" before everything: it makes the app believe it is in Electron, reading the HUD from the server.
      const html = fs.readFileSync(file, 'utf8').replace('<head>', '<head><script src="/obs-api/shim.js?key=' + encodeURIComponent(key) + '"></script>');
      return void res.writeHead(200, { 'Content-Type': types['.html'] }).end(html);
    }
    res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream' });
    pipeFile(file, res);
  }

  /** Any error on a connection (odd address, vanished file) becomes an error response, never an app crash. */
  handle(req, res) {
    try {
      this.handleInner(req, res);
    } catch (err) {
      this.log?.('obs-server', { error: String(err?.message || err).slice(0, 120) });
      try {
        if (!res.headersSent) res.writeHead(400);
        res.end();
      } catch {
        /* connection already closed */
      }
    }
  }

  handleInner(req, res) {
    const host = String(req.headers.host || '');
    const okHost = host === `127.0.0.1:${this.port}` || host === `localhost:${this.port}`;
    if (!okHost || (req.method !== 'GET' && req.method !== 'HEAD')) {
      res.writeHead(403).end();
      return;
    }
    const url = new URL(req.url || '/', `http://${host}`);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (url.pathname === '/' || url.pathname === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(PAGE);
      return;
    }
    // App files (open source, read only) for the live HUD; the data still requires the key.
    if (url.pathname.startsWith('/app/') && !url.pathname.includes('..')) return this.serveApp(res, url.pathname, url.searchParams.get('key') || '');
    if (!this.keyOk(url)) return void res.writeHead(401).end();
    if (url.pathname === '/obs-api/shim.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' }).end(SHIM);
      return;
    }
    if (url.pathname === '/obs-api/rrweb.js' || url.pathname === '/obs-api/rrweb.css') {
      const js = url.pathname.endsWith('.js');
      res.writeHead(200, { 'Content-Type': js ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8' });
      pipeFile(path.join(__dirname, 'vendor', js ? 'rrweb.min.js' : 'rrweb.css'), res);
      return;
    }
    if (url.pathname === '/obs-api/config') {
      const c = this.getConfig() || {};
      // Only what the HUD needs (language and appearance); no paths, keys or personal data.
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ui: c.ui, hud: { scale: 1, opacity: c.hud && c.hud.opacity }, guide: c.guide }));
      return;
    }

    if (url.pathname === '/obs-api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', Connection: 'keep-alive' });
      res.write('event: ver\ndata: 6\n\n');
      if (this.screen) res.write(`event: screen\ndata: ${JSON.stringify(this.screen)}\n\n`);
      for (const [name, l] of this.layers) {
        res.write(`event: layer\ndata: ${JSON.stringify(this.meta(name, l))}\n\n`);
        if (this.hidden.has(name)) res.write(`event: hide\ndata: ${JSON.stringify({ name })}\n\n`);
      }
      for (const [c, p] of this.last) res.write('event: ov\ndata: ' + JSON.stringify({ c, p }) + '\n\n');
      this.clients.add(res);
      if (this.onConnect) setTimeout(() => this.onConnect(), 50);
      req.on('close', () => this.clients.delete(res));
      return;
    }
    const m = /^\/obs-api\/layer\/([a-z]+)\.png$/.exec(url.pathname);
    const layer = m && this.layers.get(m[1]);
    if (layer?.png) {
      res.writeHead(200, { 'Content-Type': layer.mime || 'image/png' }).end(layer.png);
      return;
    }
    res.writeHead(404).end();
  }
}

module.exports = { ObsServer };
