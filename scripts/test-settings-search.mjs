// Usage: node --no-warnings scripts/test-settings-search.mjs
// Settings search: everyday words, in both languages, find the row that has the option (the page itself is not drawn).
import fs from 'node:fs';
import path from 'node:path';
import { collector, installTsHarness } from './fixtures/test-harness.mjs';

const WEB = path.resolve(import.meta.dirname, '../renderer/src/web');
installTsHarness();
const { searchWords, textMatches } = await import('../renderer/src/web/settings/settings-search.ts');
const { PT_BR } = await import('../renderer/src/web/i18n/pt-BR.ts');
const { EN } = await import('../renderer/src/web/i18n/en.ts');
const { ok, same, done } = collector('busca das configurações');

// Each row of the templates: the keys of its label and its extra words.
const rows = fs
  .readdirSync(path.join(WEB, 'settings'))
  .filter((f) => f.endsWith('.component.html'))
  .flatMap((f) =>
    fs
      .readFileSync(path.join(WEB, 'settings', f), 'utf8')
      .split(/(?=<(?:div|label) class="set-row")/)
      .slice(1)
      .map((html) => {
        const label = html.split('class="set-ctrl"')[0];
        return { extra: /data-sr-words="([^"]*)"/.exec(html.split('\n')[0])?.[1] ?? '', keys: [...label.matchAll(/'([\w.]+)' \| t/g)].map((m) => m[1]) };
      }),
  );
ok(rows.length > 50, `linhas lidas dos templates (${rows.length})`);

const found = (dict, query) => rows.filter((r) => textMatches(r.keys.map((k) => dict[k] ?? '').join(' '), r.extra, searchWords(query))).map((r) => r.keys[0]);

// Regression: these answered "nothing found", although the option exists.
for (const [query, want, dicts = [PT_BR, EN]] of [
  ['atualizar', 'set.upd.mode'],
  ['atualização', 'set.upd.mode'],
  ['client.txt', 'set.log'],
  ['log', 'set.log'],
  ['inglês', 'set.uiLang'],
  ['português', 'set.gameLang'],
  ['língua', 'set.uiLang'],
  ['letra', 'set.appScale'],
  ['tamanho da letra', 'set.appScale'],
  ['fonte', 'set.appScale'],
  ['font size', 'set.appScale'],
  ['placa de vídeo', 'set.noGpu'],
  ['gpu', 'set.noGpu'],
  ['travando', 'set.noGpu'],
  ['lag', 'set.noGpu'],
  ['caps lock', 'settings.itemInfoEnabled'],
  ['notificação', 'treq.set.notify'],
  ['notification', 'castles.set.notifyAttack'],
  ['idioma', 'set.uiLang'],
  ['bandeja', 'set.tray', [PT_BR]],
  ['tray', 'set.tray', [EN]],
]) {
  for (const dict of dicts) ok(found(dict, query).includes(want), `${dict === EN ? 'en' : 'pt'}: "${query}" acha ${want} (${found(dict, query).join(', ')})`);
}
for (const query of ['steam', 'xyz', 'tesoura do dragão']) same(found(PT_BR, query), [], `"${query}" não tem opção`);
same([searchWords('Tamanho da  Letra'), searchWords('de')], [['tamanho', 'letra'], ['de']], 'palavras de ligação ficam de fora, menos quando são a busca toda');
done();
