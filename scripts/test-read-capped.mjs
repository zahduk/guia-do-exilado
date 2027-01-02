// Usage: npm run test:read-capped
// The one reader of replies from the internet with a size limit (castles, services, guides of creators, economy history, build import).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { readCapped } = createRequire(import.meta.url)('../main/src/app/read-capped.cjs');
const tooBig = () => new Error('grande demais');
// A reply that arrives in these pieces; `state.cancelled` says that the download was cut.
function reply(pieces, headers = {}) {
  const state = { cancelled: false, read: 0 };
  const body = new ReadableStream(
    {
      pull(c) {
        if (state.read === pieces.length) return c.close();
        c.enqueue(pieces[state.read++]);
      },
      cancel: () => void (state.cancelled = true),
    },
    { highWaterMark: 0 },
  );
  return { res: new Response(body, { headers }), state };
}

const text = 'ação 🙂 日本';
const bytes = new TextEncoder().encode(text);
for (let cut = 0; cut <= bytes.length; cut++) {
  const { res } = reply([bytes.slice(0, cut), bytes.slice(cut)]);
  assert.equal(await readCapped(res, bytes.length, tooBig), text, `letra cortada no byte ${cut}`);
}

const endless = reply(Array.from({ length: 50 }, () => new Uint8Array(100)));
await assert.rejects(readCapped(endless.res, 250, tooBig), /grande demais/);
assert.ok(endless.state.cancelled && endless.state.read < 5, 'o resto do que passou do limite não é baixado');

const declared = reply([bytes], { 'content-length': '9999' });
await assert.rejects(readCapped(declared.res, 250, tooBig), /grande demais/);
assert.equal(declared.state.read, 0, 'tamanho declarado acima do limite: nada é lido');
console.log('leitura com limite: ok');
