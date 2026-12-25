// Usage: npm run test:app-data
// The data files every window waits for before it draws: asked for together, and a missing one only takes its own part away.
import { computed, signal } from '@angular/core';
import { collector, installTsHarness, provide } from './fixtures/test-harness.mjs';

const { same, throwsNot, done } = collector('dados do app');

const FILES = {
  'areas.json': { areas: [{ id: 'g1_2', act: 1, name: 'Clearfell' }] },
  'guide.json': { acts: [{ act: 1, steps: [{ id: 'a1-02', title: 'Fale com Renly', notes: [] }] }] },
  'map-mods.json': { mods: [] },
  'names-pt.json': { areas: { Clearfell: 'Campo Limpo' } },
  'classes.json': { classes: [{ en: 'Witch', pt: 'Bruxa', ascendancies: [] }] },
  'item-icons.json': { items: ['Amber Amulet'] },
  'campaign-bonuses.json': { bonuses: [{ act: 1, cat: 'spirit', title: '30 de Espírito', where: 'Clearfell', area: 'g1_2', how: 'Derrote o chefe.' }] },
  'league-rewards.json': { rewards: [{ act: 1, areas: ['g1_2'], items: 'Regal Orb' }] },
  'en/guide.json': { 'a1-02': { title: 'Talk to Renly' } },
  'en/campaign-bonuses.json': [{ title: '30 Spirit', how: 'Defeat the boss.' }],
};
// `broken`: file -> what is inside it now; undefined = the file is not there and an error page comes instead.
const disk = { broken: {}, asked: [], slow: null };
globalThis.fetch = async (url) => {
  const file = url.replace(/^data\//, '');
  disk.asked.push(file);
  await disk.slow;
  const json = file in disk.broken ? disk.broken[file] : FILES[file];
  return { json: async () => (json === undefined ? JSON.parse('<!doctype html>') : structuredClone(json)) };
};

class ConfigService {}
installTsHarness({ virtual: { './config.service': { ConfigService } } });
// Angular's own signals: what is drawn again when a setting changes is part of the test.
Object.assign(globalThis.__harnessModules['@angular/core'], { signal, computed });
const { DataService } = await import('../renderer/src/web/background/data.service.ts');

const config = signal({});
provide(ConfigService, { config });
async function open(broken = {}, ui = { lang: 'pt-BR', gameNames: 'pt' }) {
  config.set({ ui });
  Object.assign(disk, { broken, asked: [] });
  const data = new DataService();
  await data.load();
  return data;
}
const shown = (data) => ({
  area: data.areaName('g1_2'),
  class: data.gameName('Witch', 'classes'),
  step: data.guide()?.acts[0].steps[0].title,
  bonus: data.bonuses()[0]?.title,
  icon: !!data.itemIcon('Amber Amulet'),
  league: data.leagueRewards().length,
});

const FULL = { area: 'Campo Limpo', class: 'Bruxa', step: 'Fale com Renly', bonus: '30 de Espírito', icon: true, league: 1 };
const normal = await open();
same([normal.loaded(), shown(normal)], [true, FULL], 'com todos os arquivos, tudo aparece em português');

{
  const all = disk.asked.length;
  let release;
  disk.slow = new Promise((resolve) => (release = resolve));
  const opening = open();
  await new Promise(setImmediate);
  same(disk.asked.length, all, 'a janela pede todos os arquivos de uma vez, sem esperar um pelo outro');
  release();
  await opening;
  disk.slow = null;
}

for (const [file, content, change] of [
  ['names-pt.json', 'nomes em português', { area: 'Clearfell' }],
  ['classes.json', 'classes em português', { class: 'Witch' }],
  ['item-icons.json', 'ícones dos itens', { icon: false }],
  ['campaign-bonuses.json', 'bônus da campanha', { bonus: undefined }],
  ['league-rewards.json', 'recompensas da liga', { league: 0 }],
  ['en/guide.json', 'campanha em inglês', {}],
  ['en/campaign-bonuses.json', 'bônus em inglês', {}],
])
  for (const [state, inside] of [
    ['faltando', undefined],
    ['vazio', null],
    ['com outra coisa dentro', {}],
  ]) {
    const data = await throwsNot(() => open({ [file]: inside }), `arquivo de ${content} ${state}: o app abre`);
    if (data) same([data.loaded(), shown(data)], [true, { ...FULL, ...change }], `arquivo de ${content} ${state}: só some a parte dele`);
  }

{
  const english = { lang: 'en', gameNames: 'en' };
  const texts = async (broken) => {
    const { step, bonus } = shown(await open(broken, english));
    return [step, bonus];
  };
  same(await texts(), ['Talk to Renly', '30 Spirit'], 'app em inglês: campanha em inglês');
  for (const [file, missing] of [
    ['en/guide.json', 'a campanha'],
    ['en/campaign-bonuses.json', 'os bônus'],
  ])
    same(await texts({ [file]: undefined }), ['Fale com Renly', '30 de Espírito'], `app em inglês sem ${missing} em inglês: a tela não mistura os dois idiomas`);
}

{
  const data = await open();
  let drawn = 0;
  const line = computed(() => `${++drawn}: ${data.areaName('g1_2')}`);
  line();
  config.update((c) => ({ ...c, hud: { opacity: 0.5 } }));
  same(line(), '1: Campo Limpo', 'mudar outra configuração não refaz as telas com nomes do jogo');
  config.update((c) => ({ ...c, ui: { ...c.ui, gameNames: 'en' } }));
  same(line(), '2: Clearfell', 'mudar o idioma do jogo troca os nomes na hora');
  same(data.term('waystone'), 'Waystone', 'e os termos do jogo nos textos do app também');
}

done();
