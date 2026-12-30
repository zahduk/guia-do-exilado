'use strict';
// Talks to the Discord app open on this PC through its local pipe (Discord's RPC protocol): no internet request
// is made here, Discord is the one that shows the activity to other people.
const net = require('node:net');

const OP = { HANDSHAKE: 0, FRAME: 1, CLOSE: 2, PING: 3, PONG: 4 };
const HEADER = 8;
// Discord's replies are small; anything bigger is not Discord.
const MAX_FRAME = 64 * 1024;
const READY_TIMEOUT_MS = 5000;

// Discord listens on the first free one of ten (stable, PTB and Canary may run together).
function discordPipes() {
  return Array.from({ length: 10 }, (_, i) => `\\\\?\\pipe\\discord-ipc-${i}`);
}

function encode(op, data) {
  const body = Buffer.from(JSON.stringify(data), 'utf8');
  const head = Buffer.alloc(HEADER);
  head.writeInt32LE(op, 0);
  head.writeInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}

// Returns a function fed with socket chunks; a frame may come split or several together.
function decoder(onFrame, onBroken) {
  let buf = Buffer.alloc(0);
  return (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= HEADER) {
      const len = buf.readInt32LE(4);
      if (len < 0 || len > MAX_FRAME) return onBroken();
      if (buf.length < HEADER + len) return;
      const op = buf.readInt32LE(0);
      const text = buf.toString('utf8', HEADER, HEADER + len);
      buf = buf.subarray(HEADER + len);
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        return onBroken();
      }
      if (!data || typeof data !== 'object') return onBroken();
      onFrame(op, data);
    }
  };
}

// One pipe: resolves with a connection once Discord answers the handshake.
function open(path, appId, { onClose, onError, timeoutMs = READY_TIMEOUT_MS }) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(path);
    let ready = false;
    let closeInfo = null;
    let nonce = 0;
    const timer = setTimeout(() => socket.destroy(), timeoutMs);
    const connection = {
      setActivity(activity) {
        const args = activity ? { pid: process.pid, activity } : { pid: process.pid };
        socket.write(encode(OP.FRAME, { cmd: 'SET_ACTIVITY', args, nonce: String(++nonce) }));
      },
      close() {
        socket.end();
        socket.destroySoon?.();
      },
    };
    const onFrame = (op, data) => {
      if (op === OP.PING) return void socket.write(encode(OP.PONG, data));
      if (op === OP.CLOSE) {
        closeInfo = data;
        return void socket.destroy();
      }
      if (op !== OP.FRAME) return;
      if (data.evt === 'READY' && !ready) {
        ready = true;
        clearTimeout(timer);
        resolve(connection);
      } else if (data.evt === 'ERROR') onError?.(data.data);
    };
    socket.on('connect', () => socket.write(encode(OP.HANDSHAKE, { v: 1, client_id: appId })));
    socket.on('data', decoder(onFrame, () => socket.destroy()));
    // 'close' always follows and handles it.
    socket.on('error', () => undefined);
    socket.on('close', () => {
      clearTimeout(timer);
      if (ready) return onClose?.(closeInfo);
      const err = new Error(typeof closeInfo?.message === 'string' ? closeInfo.message : 'discord: no answer');
      err.code = closeInfo?.code;
      reject(err);
    });
  });
}

// Tries each pipe in order. A refusal from Discord itself (it has a code) ends the search.
async function connectDiscord(appId, handlers, paths = discordPipes()) {
  let last = new Error('discord: not running');
  for (const path of paths) {
    try {
      return await open(path, appId, handlers);
    } catch (err) {
      last = err;
      if (err.code !== undefined) break;
    }
  }
  throw last;
}

module.exports = { OP, encode, decoder, discordPipes, connectDiscord };
