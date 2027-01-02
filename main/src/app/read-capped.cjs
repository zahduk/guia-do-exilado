'use strict';
// Reads a reply and stops as soon as it passes the cap, so a huge one never sits whole in memory.
async function readBytesCapped(res, max, tooBig) {
  if (Number(res.headers?.get?.('content-length')) > max) throw tooBig();
  const reader = res.body?.getReader?.();
  if (!reader) {
    const bytes = Buffer.from(await res.text());
    if (bytes.length > max) throw tooBig();
    return bytes;
  }
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      reader.cancel().catch(() => {});
      throw tooBig();
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

const readCapped = async (...args) => (await readBytesCapped(...args)).toString('utf8');

module.exports = { readBytesCapped, readCapped };
