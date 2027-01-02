// Test-only stand-in for Electron's windows: monitors, windows whose page loads, hears messages and crashes, the game's
// window, the keyboard and a clock moved by the test. Only what those tests use; a destroyed window throws, as in Electron.
import { EventEmitter } from 'node:events';
import { mock } from 'node:test';

const LOAD_MS = 100;
const TASKBAR_PX = 40;

export const rect = (x, y, width, height) => ({ x, y, width, height });
export const isInside = (r, area) => r.x >= area.x && r.y >= area.y && r.x + r.width <= area.x + area.width && r.y + r.height <= area.y + area.height;

const nothing = () => undefined;
const sharedPx = (a, aSize, b, bSize) => Math.max(0, Math.min(a + aSize, b + bSize) - Math.max(a, b));
const overlap = (a, b) => sharedPx(a.x, a.width, b.x, b.width) * sharedPx(a.y, a.height, b.y, b.height);
const distance = (p, r) => Math.hypot(Math.max(r.x - p.x, 0, p.x - (r.x + r.width - 1)), Math.max(r.y - p.y, 0, p.y - (r.y + r.height - 1)));
const best = (list, score) => list.reduce((a, b) => (score(b) > score(a) ? b : a));

class FakePage extends EventEmitter {
  state = 'empty';
  url = '';
  zoom = 1;
  heard = [];
  setBackgroundThrottling = nothing;
  setWindowOpenHandler = nothing;

  load(url) {
    Object.assign(this, { url, state: 'loading', heard: [] });
    setTimeout(() => {
      if (this.state === 'gone') return;
      this.state = 'ready';
      this.emit('did-finish-load');
    }, LOAD_MS);
    return Promise.resolve();
  }

  crash() {
    this.state = 'crashed';
    this.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 5 });
  }

  // A page still loading or crashed loses the message.
  send(channel, payload) {
    if (this.state === 'ready') this.heard.push([channel, structuredClone(payload)]);
  }

  heardOn(channel) {
    return this.heard.filter(([c]) => c === channel).map(([, payload]) => payload);
  }

  executeJavaScript() {
    return this.state === 'ready' ? Promise.resolve(true) : Promise.reject(new Error('page is not there'));
  }

  isLoading() {
    return this.state === 'loading';
  }

  isDestroyed() {
    return this.state === 'gone';
  }

  getURL() {
    return this.url;
  }

  getZoomFactor() {
    return this.zoom;
  }

  setZoomFactor(z) {
    this.zoom = z;
  }
}

/** `monitors`: rectangles, the first one is the main monitor. `userData`: the app's data folder. */
export function fakeDesktop({ monitors, userData = '' }) {
  // front: who has the keyboard ('game', the name of another program or a window of the app). keysDown: Windows key codes.
  const desk = { cursor: { x: 0, y: 0 }, gameWindow: null, front: 'game', focusRefused: false, keysDown: new Set() };
  const windows = new Set();
  // Windows of the app from the top down.
  let stack = [];
  const raise = (w) => void (stack = [w, ...stack.filter((x) => x !== w)]);
  const below = (w) => stack.slice(stack.indexOf(w) + 1).find((x) => windows.has(x) && x.shown);
  const handlers = new Map();
  const listeners = new EventEmitter();
  const app = Object.assign(new EventEmitter(), {
    commandLine: { appendSwitch: nothing },
    requestSingleInstanceLock: () => true,
    whenReady: () => Promise.resolve(),
    getPath: () => userData,
    getVersion: () => '0.0.0',
  });

  let displays = [];
  const setDisplays = (list) => {
    displays = list.map((bounds, i) => ({ id: i + 1, scaleFactor: 1, bounds, workArea: i ? bounds : { ...bounds, height: bounds.height - TASKBAR_PX } }));
  };
  setDisplays(monitors);
  const screen = Object.assign(new EventEmitter(), {
    getPrimaryDisplay: () => displays[0],
    getAllDisplays: () => displays,
    getDisplayNearestPoint: (p) => best(displays, (d) => -distance(p, d.bounds)),
    getDisplayMatching: (r) => best(displays, (d) => overlap(r, d.bounds)),
    getCursorScreenPoint: () => ({ ...desk.cursor }),
    screenToDipRect: (_win, r) => r,
  });

  class BrowserWindow extends EventEmitter {
    constructor(opts) {
      super();
      this.at = rect(opts.x ?? 0, opts.y ?? 0, opts.width ?? 800, opts.height ?? 600);
      this.shown = opts.show !== false;
      this.focusable = opts.focusable !== false;
      this.webContents = new FakePage();
      this.webContents.on('did-finish-load', () => this.emit('ready-to-show'));
      windows.add(this);
      raise(this);
      app.emit('browser-window-created', {}, this);
    }

    static getAllWindows = () => [...windows];
    static getFocusedWindow = () => (windows.has(desk.front) ? desk.front : null);

    isDestroyed() {
      return !windows.has(this);
    }
  }
  const bringToFront = (next) => {
    const before = desk.front;
    desk.front = next;
    if (windows.has(next)) raise(next);
    if (before !== next && windows.has(before)) before.emit('blur');
  };
  // As on Windows: the keyboard does not go back to the game by itself.
  const letGo = (w) => desk.front === w && bringToFront('taskbar');
  const askFront = (next) => !desk.focusRefused && (bringToFront(next), true);
  const methods = {
    loadURL: (w, url) => w.webContents.load(url),
    getBounds: (w) => ({ ...w.at }),
    getPosition: (w) => [w.at.x, w.at.y],
    setBounds: (w, b) => void Object.assign(w.at, b),
    getNormalBounds: (w) => ({ ...w.at }),
    isMaximized: (w) => !!w.maximized,
    // As in Electron: it also shows the window.
    maximize: (w) => void Object.assign(w, { maximized: true, shown: true }),
    isMinimized: () => false,
    show(w) {
      w.shown = true;
      if (w.focusable) askFront(w);
    },
    isVisible: (w) => w.shown,
    isMinimized: () => false,
    show(w) {
      w.shown = true;
      askFront(w);
    },
    // A window shown again keeps its old place.
    showInactive: (w) => void (w.shown = true),
    moveTop: raise,
    getNativeWindowHandle: (w) => w,
    hide(w) {
      w.shown = false;
      letGo(w);
    },
    isFocused: (w) => desk.front === w,
    isFocusable: (w) => w.focusable,
    // Electron deactivates a window on screen, and the next one below (of the app, or the taskbar) takes the keyboard and comes up, even over the game.
    setFocusable(w, on) {
      w.focusable = on;
      if (!on && w.shown) bringToFront(below(w) ?? 'taskbar');
    },
    focus: (w) => void (w.focusable && askFront(w)),
    blur: letGo,
    setIgnoreMouseEvents: (w, on) => void (w.clickThrough = on),
    destroy(w) {
      letGo(w);
      windows.delete(w);
      w.webContents.state = 'gone';
      w.emit('closed');
    },
  };
  for (const name of ['setAlwaysOnTop', 'setVisibleOnAllWorkspaces']) methods[name] = nothing;
  for (const [name, run] of Object.entries(methods)) {
    BrowserWindow.prototype[name] = function (...args) {
      if (this.isDestroyed()) throw new TypeError('Object has been destroyed');
      return run(this, ...args);
    };
  }

  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.UTC(2026, 0, 1) });

  return Object.assign(desk, {
    electron: {
      app,
      screen,
      BrowserWindow,
      ipcMain: { handle: (channel, fn) => void handlers.set(channel, fn), on: (channel, fn) => void listeners.on(channel, fn) },
      protocol: { registerSchemesAsPrivileged: nothing, handle: nothing },
    },
    // For the stub of app/win32.cjs.
    win32: {
      foregroundInfo: () => ({ available: true, poeFocused: desk.front === 'game' }),
      gameClientRect: () => desk.gameWindow,
      windowZOrder: (list) => list.map((w) => stack.filter((x) => list.includes(x)).indexOf(w)),
      foregroundHandle: () => desk.front,
      sameWindow: (a, b) => a === b,
      restoreForeground: askFront,
      focusGameWindow: () => askFront('game'),
      isKeyDown: (vk) => desk.keysDown.has(vk),
    },
    // A message from the page of `win`, as its preload sends it.
    say: (win, channel, ...args) => void listeners.emit(channel, { sender: win?.webContents }, ...args),
    ask: (win, channel, ...args) => handlers.get(channel)({ sender: win?.webContents }, ...args),
    async wait(ms, step = 20) {
      for (let left = ms; left > 0; left -= step) {
        mock.timers.tick(Math.min(step, left));
        await new Promise((r) => setImmediate(r));
      }
    },
    // The clock goes on until `promise` settles: a save waits a moment and tries again when the file is locked.
    async until(promise) {
      let settled = false;
      const end = () => (settled = true);
      Promise.resolve(promise).then(end, end);
      while (!settled) await desk.wait(20);
      return promise;
    },
    changeResolution(list) {
      setDisplays(list);
      screen.emit('display-metrics-changed', {}, displays[0], ['bounds', 'workArea']);
    },
    unplugMonitor(list) {
      setDisplays(list);
      screen.emit('display-removed', {}, {});
    },
    plugMonitor(list) {
      setDisplays(list);
      screen.emit('display-added', {}, displays.at(-1));
    },
    // Takes `win` by the mouse `by` that many pixels away; `start` and `end` are the page's messages.
    async drag(win, by, [start, end]) {
      const b = win.getBounds();
      desk.cursor = { x: b.x + 10, y: b.y + 10 };
      desk.say(win, start);
      desk.cursor = { x: desk.cursor.x + by.x, y: desk.cursor.y + by.y };
      await desk.wait(40);
      desk.say(win, end);
      await desk.wait(40);
    },
  });
}
