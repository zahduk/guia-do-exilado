'use strict';
// Decides when the activity goes to Discord. No Electron here: tested by `npm run test:discord`.

// Discord takes 5 updates per 20 s.
const MIN_GAP_MS = 4500;
// Checks the game is still open and tries Discord again.
const TICK_MS = 10_000;
// Discord refused the application itself (wrong ID): asking again soon changes nothing.
const REFUSED_WAIT_MS = 5 * 60 * 1000;

// The two logos, or a class art name ("witch", "blood-mage"); Discord takes up to 32 characters.
const IMAGE_KEY = /^(?=.{1,32}$)(app_logo|poe2_logo|[a-z]+(-[a-z]+)*)$/;
// Discord refuses texts shorter than 2 or longer than 128 characters.
function text(v) {
  if (typeof v !== 'string') return undefined;
  const t = v.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').trim().slice(0, 128);
  return t.length >= 2 ? t : undefined;
}
const image = (v) => (typeof v === 'string' && IMAGE_KEY.test(v) ? v : undefined);

// What the page sent, reduced to the fields that may leave the PC.
function cleanPresence(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {
    details: text(raw.details),
    state: text(raw.state),
    largeImage: image(raw.largeImage),
    largeText: text(raw.largeText),
    smallImage: image(raw.smallImage),
    smallText: text(raw.smallText),
  };
  return out.details || out.state ? out : null;
}

// No buttons or links: the official app never shows one, so a button under its name is someone else's.
function toActivity(p, startedAt) {
  const assets = { large_image: p.largeImage, large_text: p.largeText, small_image: p.smallImage, small_text: p.smallText };
  // JSON drops the undefined ones.
  return { details: p.details, state: p.state, timestamps: { start: startedAt }, assets, instance: false };
}

class RichPresence {
  // connect(appId, {onClose, onError}) -> {setActivity, close}; enabled() and gameOpen() are asked every time.
  constructor({ appId, connect, enabled, gameOpen, onStatus = () => undefined, log = () => undefined, now = Date.now, gapMs = MIN_GAP_MS, tickMs = TICK_MS }) {
    Object.assign(this, { appId, connect, enabled, gameOpen, onStatus, log, now, gapMs, tickMs });
    this.wanted = null;
    this.conn = null;
    this.connecting = false;
    this.sent = null;
    this.sentAt = -Infinity;
    this.startedAt = 0;
    this.retryAt = 0;
    this.tick = null;
    this.later = null;
    this.stopped = false;
    this.lastStatus = '';
  }

  status() {
    return { configured: !!this.appId, connected: !!this.conn };
  }

  set(raw) {
    this.wanted = cleanPresence(raw);
    this.update();
  }

  // Also called when the settings change.
  update() {
    if (this.stopped) return;
    if (!this.appId || !this.enabled()) {
      this.retryAt = 0;
      this.drop();
      return;
    }
    if (!this.tick) {
      this.tick = setInterval(() => this.update(), this.tickMs);
      this.tick.unref?.();
    }
    const target = this.wanted && this.gameOpen() ? this.wanted : null;
    // The elapsed time counts from when the activity first showed, not from each change.
    if (!target) this.startedAt = 0;
    else if (!this.startedAt) this.startedAt = this.now();
    if (!this.conn) {
      if (target) void this.open();
      return;
    }
    const key = target ? JSON.stringify(target) : null;
    if (key === this.sent) return;
    const wait = this.sentAt + this.gapMs - this.now();
    if (wait > 0) {
      this.later ??= setTimeout(() => {
        this.later = null;
        this.update();
      }, wait);
      return;
    }
    this.conn.setActivity(target ? toActivity(target, this.startedAt) : null);
    this.sent = key;
    this.sentAt = this.now();
  }

  async open() {
    if (this.connecting || this.now() < this.retryAt) return;
    this.connecting = true;
    try {
      const conn = await this.connect(this.appId, {
        onClose: () => {
          if (this.conn !== conn) return;
          this.conn = null;
          this.sent = null;
          this.report();
        },
        onError: (e) => this.log('discord: recusou a atividade', { code: e?.code }),
      });
      // Turned off or closing while Discord was answering.
      if (this.stopped || !this.enabled()) return conn.close();
      this.conn = conn;
      this.sent = null;
      this.report();
      this.update();
    } catch (err) {
      // Discord closed is the normal case: only a refusal is worth a line in the log.
      if (err?.code !== undefined) {
        this.retryAt = this.now() + REFUSED_WAIT_MS;
        this.log('discord: conexão recusada', { code: err.code });
      }
    } finally {
      this.connecting = false;
    }
  }

  report() {
    const status = this.status();
    const key = JSON.stringify(status);
    if (key === this.lastStatus) return;
    this.lastStatus = key;
    this.onStatus(status);
  }

  // Closing the pipe removes the activity; the empty one first makes it immediate.
  drop() {
    if (this.tick) clearInterval(this.tick);
    if (this.later) clearTimeout(this.later);
    this.tick = this.later = null;
    this.startedAt = 0;
    const conn = this.conn;
    this.conn = null;
    this.sent = null;
    if (!conn) return;
    conn.setActivity(null);
    conn.close();
    this.report();
  }

  stop() {
    this.drop();
    this.stopped = true;
  }
}

module.exports = { RichPresence, cleanPresence, toActivity, MIN_GAP_MS };
