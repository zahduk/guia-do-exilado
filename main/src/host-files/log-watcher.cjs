'use strict';
// Only reads the Client.txt the game writes to disk; no interaction with the game process.
const fs = require('node:fs');
const { StringDecoder } = require('node:string_decoder');

const BACKSCAN_BYTES = 3 * 1024 * 1024;
const POLL_MS = 500;
// A one-off EBUSY (antivirus scan, log rotation) is not reported; only a read that keeps failing.
const FAILS_TO_REPORT = 6;

// Anchored on the "] " of system lines, so a chat message quoting the same text does not count.
const RE_AREA = /\] Generating level (\d+) area "([^"]+)"(?: with seed (\d+))?/;
// The level-up line follows the game language; the area line is always in English.
const LEVEL_TAILS = [
  ' is now level (\\d+)',
  ' chegou ao nível (\\d+)',
  ' es ahora nivel (\\d+)',
  ' ist jetzt Stufe (\\d+)',
  ' vient de passer au niveau (\\d+)',
  ' достигает (\\d+) уровня',
  'は現在レベル(\\d+)です',
  '의 레벨이 (\\d+)이\\(가\\) 되었습니다',
  ' 現在等級 (\\d+)',
  ' ?(?:已达到|现已达到|现在等级|现在是) ?(\\d+) ?级?',
  ' ?(?:ตอนนี้เลเวล|ถึงเลเวล|มีเลเวล|เลเวล) ?(\\d+)',
];
const RE_LEVEL = new RegExp(`\\] : ([^\\s:]+) \\(([^)]+)\\)(?:${LEVEL_TAILS.join('|')})`);
// Login screen, game start (log opening) and character death lines.
// Character names have no spaces or colons, so a chat line ("#Name: ... morreu.") never matches.
const DEATH_TAILS_SPACED = [
  'has been slain',
  'has committed suicide',
  'morreu',
  'foi derrotado',
  'cometeu suicídio',
  'ha sido asesinado',
  'ha muerto',
  'se ha suicidado',
  'wurde getötet',
  'ist gestorben',
  'hat Selbstmord begangen',
  'a été tuée?',
  'est morte?',
  "s'est suicidée?",
  'убита?',
  'погиб(?:ла)?',
  'совершает самоубийство',
];
// Languages whose death marker may be glued straight to the character name (no separating space).
const DEATH_TAILS_ATTACHED = [
  ' ?は(?:殺された|倒された|自殺した)',
  ' ?이\\(가\\) (?:사망했습니다|처치되었습니다|자살했습니다)',
  ' ?(?:已被击杀|已被擊殺|被杀死了|被殺死了|已死亡|自杀了|自殺了)',
  ' ?(?:ถูกสังหารแล้ว|ถูกสังหาร|เสียชีวิตแล้ว|เสียชีวิต|ฆ่าตัวตาย)',
];
const RE_DEATH = new RegExp(`\\] : ([^\\s:]+?)(?: (?:${DEATH_TAILS_SPACED.join('|')})|(?:${DEATH_TAILS_ATTACHED.join('|')}))[.。]?$`);
const RE_LOGIN = /\] connected to [^ ]*\.login\.|^[\d/: ]*\*{5} LOG FILE OPENING/i;
const RE_TIME = /^(\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2})/;

// Bugged area IDs in PoE2.
const BUGGED_IDS = { c_g2_9_2_: 'c_g2_9_2', c_g3_16_: 'c_g3_16' };

function parseLine(line) {
  const time = (RE_TIME.exec(line) || [])[1] || null;
  let m = RE_AREA.exec(line);
  if (m) {
    let areaId = m[2].toLowerCase();
    if (BUGGED_IDS[areaId]) areaId = BUGGED_IDS[areaId];
    // Some areas show up with a "c_" prefix in the log; the data uses the ID without it.
    areaId = areaId.replace(/^c_(?=(g|p)\d)/, '');
    return { type: 'area', areaId, areaLevel: Number(m[1]), seed: m[3] || null, time };
  }
  m = RE_LEVEL.exec(line);
  if (m) {
    const level = Number(m.slice(3).find((g) => g != null));
    return { type: 'level', character: m[1].trim(), className: m[2].trim(), level, time };
  }
  m = RE_DEATH.exec(line);
  if (m) return { type: 'death', character: m[1].trim(), time };
  if (RE_LOGIN.test(line)) return { type: 'login', time };
  return null;
}

// All disk access is async: a sync read on a slow or sleeping drive blocks the main process, and
// Electron's mouse hook then lags the whole system's mouse while it waits.
class LogWatcher {
  constructor(emit) {
    this.emit = emit;
    this.file = null;
    this.offset = 0;
    this.partial = '';
    this.decoder = null;
    this.timer = null;
    this.reading = false;
    this.character = '';
    this.run = 0;
    this.fails = 0;
  }

  setCharacter(name) {
    this.character = (name || '').trim().toLowerCase();
  }

  start(file) {
    this.stop();
    this.file = file;
    this.partial = '';
    this.decoder = null;
    this.fails = 0;
    if (!file) {
      this.emit({ type: 'status', file: null, ok: false, error: 'not-found' });
      return;
    }
    // The history is recovered on the first successful poll; old lines are history, never live events.
    this.offset = null;
    this.timer = setInterval(() => void this.poll(), POLL_MS);
    void this.poll();
  }

  stop() {
    this.run++;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.reading = false;
  }

  async readRange(start, len) {
    const fh = await fs.promises.open(this.file, 'r');
    try {
      const buf = Buffer.alloc(len);
      const { bytesRead } = await fh.read(buf, 0, len, start);
      return buf.subarray(0, bytesRead);
    } finally {
      await fh.close();
    }
  }

  async recover(size, run) {
    const start = Math.max(0, size - BACKSCAN_BYTES);
    const buf = size > start ? await this.readRange(start, size - start) : Buffer.alloc(0);
    if (run !== this.run) return;
    this.offset = size;
    this.emit({ type: 'status', file: this.file, ok: true });
    this.backscan(buf.toString('utf8'));
  }

  backscan(text) {
    let lastArea = null;
    let lastLevel = null;
    let loginAfterArea = false;
    for (const line of text.split(/\r?\n/)) {
      const ev = parseLine(line);
      if (!ev) continue;
      if (ev.type === 'area') {
        lastArea = ev;
        loginAfterArea = false;
      } else if (ev.type === 'login') loginAfterArea = true;
      else if (ev.type === 'level' && (!this.character || ev.character.toLowerCase() === this.character)) lastLevel = ev;
    }
    if (lastLevel) this.emit({ ...lastLevel, initial: true });
    if (lastArea) this.emit({ ...lastArea, initial: true });
    // Last event was a login with no area after it: the player is on the login/character selection screen.
    if (loginAfterArea) this.emit({ type: 'login', time: null, initial: true });
  }

  async poll() {
    if (this.reading || !this.file) return;
    this.reading = true;
    const run = this.run;
    try {
      let st;
      try {
        st = await fs.promises.stat(this.file);
      } catch (err) {
        // Missing for a moment (the game is recreating the log) or not created yet.
        if (this.offset === null) this.fail(err, run);
        return;
      }
      if (run !== this.run) return;
      if (this.offset === null) {
        await this.recover(st.size, run);
      } else {
        await this.readNew(st.size, run);
      }
      if (run === this.run && this.fails >= FAILS_TO_REPORT) this.emit({ type: 'status', file: this.file, ok: true });
      if (run === this.run) this.fails = 0;
    } catch (err) {
      this.fail(err, run);
    } finally {
      if (run === this.run) this.reading = false;
    }
  }

  fail(err, run) {
    if (run !== this.run) return;
    this.fails++;
    if (this.fails === FAILS_TO_REPORT) this.emit({ type: 'status', file: this.file, ok: false, error: err.code || err.message });
  }

  async readNew(size, run) {
    if (size < this.offset) {
      // File was recreated/truncated (e.g. LatestClient.txt in a new session).
      this.offset = 0;
      this.partial = '';
      this.decoder = null;
    }
    if (size === this.offset) return;
    const buf = await this.readRange(this.offset, size - this.offset);
    if (run !== this.run) return;
    this.offset += buf.length;
    // A letter split between two reads (e.g. "ã") is completed on the next read.
    this.decoder ??= new StringDecoder('utf8');
    const lines = (this.partial + this.decoder.write(buf)).split(/\r?\n/);
    this.partial = lines.pop() || '';
    for (const line of lines) {
      const ev = parseLine(line);
      if (!ev) continue;
      if ((ev.type === 'level' || ev.type === 'death') && this.character && ev.character.toLowerCase() !== this.character) continue;
      this.emit({ ...ev, initial: false });
    }
  }
}

module.exports = { LogWatcher, parseLine };
