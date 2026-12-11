// Trade-site lists for the tests: the copy in scripts/fixtures/trade (same on every machine and in CI),
// or, with GDE_TEST_TRADE=app, the lists the app saved in %APPDATA% (to check against today's site).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const FIXTURES = path.join(import.meta.dirname, 'trade');
const APP_DIR = path.join(process.env.APPDATA ?? '', 'guia-do-exilado', 'price-data');

/** { stats, items, static } of the English ('en') or Portuguese ('pt') site, or null. */
export function readTradeData(lang) {
  try {
    if (process.env.GDE_TEST_TRADE === 'app') return JSON.parse(fs.readFileSync(path.join(APP_DIR, `trade-data-${lang}.json`), 'utf8'));
    return JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(FIXTURES, `trade-data-${lang}.json.gz`))).toString('utf8'));
  } catch {
    return null;
  }
}
