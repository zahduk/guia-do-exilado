'use strict';
const { foregroundInfo, sendChatPaste, clipboardSequence } = require('../app/win32.cjs');
const { clipboard } = require('electron');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const clipboardWatch = require('./clipboard-watch.cjs');
const { readContents, writeContents, isEmpty } = require('./clip-content.cjs');

// Long enough for a game hitch: a Ctrl+V queued after the restore would paste (and send) the player's old clipboard.
const RESTORE_MS = 1500;
// How long the clipboard watch ignores copies the player did not ask for, such as our own message.
const OWN_COPY_MS = 2500;

let clipRestore = null;

function cancelClipRestore() {
  if (clipRestore) clearTimeout(clipRestore.timer);
  clipRestore = null;
}

// A format Electron cannot read is simply not kept and never blocks the message.
async function saveClipboard() {
  try {
    return (await readContents()).contents;
  } catch (err) {
    dlog('chat: clipboard not saved', { msg: err.message });
    return {};
  }
}

// Noted as our own: an old item put back here is not the one a price check is waiting for.
async function restoreClipboard(saved) {
  const writing = writeContents(saved).then(async () => ({ seq: clipboardSequence(), text: (await saved['text/plain']?.text?.()) ?? '' }));
  try {
    await clipboardWatch.noteOwnWrite(writing);
  } catch (err) {
    dlog('chat: clipboard not restored', { msg: err.message });
  }
}

// What the player had copied, when `text` on the clipboard is a message of ours still waiting to be swapped back.
function savedUnder(text) {
  return clipRestore?.text === text ? clipRestore.saved : null;
}

let sending = Promise.resolve();

// Same queue as the messages: the next one never reads the clipboard, nor writes to it, in the middle of this.
function giveBack(wait) {
  clearTimeout(wait.timer);
  const next = sending.then(async () => {
    const changed = wait.seq !== null ? clipboardSequence() !== wait.seq : (await clipboardWatch.readClipboardText()) !== wait.text;
    if (clipRestore !== wait) return;
    if (!changed && !isEmpty(wait.saved)) await restoreClipboard(wait.saved);
    if (clipRestore === wait) clipRestore = null;
  });
  sending = next.catch(() => {});
  return sending;
}

// The app is closing. Null = nothing to put back.
function giveBackNow() {
  return clipRestore ? giveBack(clipRestore) : null;
}

function sendChatCommand(command) {
  const next = sending.then(() => sendOne(command));
  sending = next.catch(() => {});
  return next;
}

async function sendOne(command) {
  // One key = one message: only the first line counts (a line break in the text would send more than one message).
  const text = String(command || '').split(/[\r\n\v\f\u0085\u2028\u2029]/)[0].trim().slice(0, 256);
  if (!text || !foregroundInfo().poeFocused) return false;
  shared.suppressClipUntil = Date.now() + OWN_COPY_MS;
  // A second message right after another: while the clipboard still holds the first one, keep what was saved before it.
  const last = clipRestore;
  cancelClipRestore();
  const copied = last && (await clipboardWatch.readClipboardText().catch(() => last.text)) !== last.text;
  const saved = last && !copied ? last.saved : await saveClipboard();
  await clipboard.writeText(text);
  const seq = clipboardSequence();
  await clipboardWatch.noteOwnWrite({ seq, text });
  // The clipboard calls above can take a moment: if the game lost focus meanwhile, nothing is typed elsewhere.
  if (!foregroundInfo().poeFocused) {
    await restoreClipboard(saved);
    return false;
  }
  if (!(await sendChatPaste(() => foregroundInfo().poeFocused))) {
    dlog('chat macro cancelada (jogo sem foco)');
    await restoreClipboard(saved);
    return false;
  }
  dlog('chat macro', { command: text.startsWith('@') ? 'whisper' : text.split(' ')[0] });
  const wait = { saved, text, seq };
  wait.timer = setTimeout(() => void giveBack(wait), RESTORE_MS);
  clipRestore = wait;
  return true;
}

Object.assign(exports, { sendChatCommand, cancelClipRestore, giveBackNow, savedUnder });
